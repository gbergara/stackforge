//! The office market, tenants and empty offices (`officeTick` in `src/engine/offices.ts`).
use serde::Serialize;
use serde_json::json;

use crate::actions::Reply;
use crate::budget::{estimate_error, hash_part};
use crate::desks::{occupants, room, used};
use crate::feed::{Value, feed, msg};
use crate::hr::capacity;
use crate::js::{euros, fixed, pow, round, text};
use crate::json::{Json, Num};
use crate::outsourcing::office_monthly;
use crate::property::condition;
use crate::rng::{Rng, fnv};
use crate::state::{FeedMessage, GameState, Office, OfficeListing, OfficeListingDeal};
use crate::tables::{City, HOME_CITY, interp, tables};

/// Square metres a desk takes.
const DESK: f64 = 10.0;
const KINDS: [&str; 5] = [
    "office floor",
    "loft",
    "studio office",
    "former warehouse",
    "corner office",
];
/// Tenants: what they are, how they're called, and whether they'd take a whole office.
const TENANTS: [(&str, &str, bool); 11] = [
    ("a law firm", "{a} & {b} Legal", true),
    ("an architecture firm", "{a} {b} Architects", true),
    ("an engineering consultancy", "{a} Engineering", true),
    ("an advertising agency", "{a}+{b} Advertising", true),
    ("an accounting firm", "{a} & {b} Accountants", true),
    ("a translation agency", "{a} Translations", false),
    ("a design studio", "Studio {a}", false),
    ("a game studio", "", false),
    ("a fintech startup", "", true),
    ("a health-tech company", "", true),
    ("a video production crew", "{a} Films", false),
];
const BRANDS: [&str; 14] = [
    "Lumen",
    "Kestrel",
    "Parallax",
    "Moss",
    "Tidal",
    "Quill",
    "Ember",
    "Northstar",
    "Fable",
    "Orbit",
    "Cinder",
    "Halcyon",
    "Juniper",
    "Vela",
];

pub fn city(id: &str) -> &'static City {
    let all = &tables().cities;
    let known = all.get(id).or_else(|| all.get(HOME_CITY));
    known.unwrap_or(&all.rows[0])
}
/// Where prices are against 2019.
pub fn cycle(s: &GameState, c: &City) -> f64 {
    interp(&tables().cycles[c.cycle], s.year_part())
}
pub fn desk_rent(s: &GameState, c: &City) -> f64 {
    round((c.desk * cycle(s, c)) / 5.0) * 5.0
}
/// A square metre of office this month, rented and bought.
pub fn city_rent(s: &GameState, c: &City) -> f64 {
    c.rent * cycle(s, c)
}
pub fn city_price(s: &GameState, c: &City) -> f64 {
    c.price * cycle(s, c)
}
/// What an office would let for a month.
pub fn market_rent(s: &GameState, at: &str, m2: f64, cond: f64) -> f64 {
    let c = city(at);
    round((city_rent(s, c) * m2 * condition(cond).1) / 50.0) * 50.0
}
pub fn rent_for(s: &GameState, o: &Office) -> f64 {
    market_rent(s, &o.city, *o.m2, *o.cond)
}
/// Weeks until a tenant comes, asking this much: far longer above the market.
pub fn wait(s: &GameState, o: &Office, ask: f64) -> f64 {
    let hurry = cycle(s, city(&o.city)).min(1.4);
    1.0 / (0.1 * pow(ask / rent_for(s, o), -5.0) * hurry).min(0.6)
}
fn building(s: &GameState, o: &Office) -> bool {
    o.reno_until.is_some_and(|d| *d != 0.0 && *s.day < *d)
}
fn on_site(s: &GameState, o: &Office) -> bool {
    occupants(s, o).any(|p| p.mode.as_deref() != Some("remote"))
}
/// Whether an office could be let whole today.
pub fn can_let(s: &GameState, o: &Office) -> bool {
    let let_out = o.sublet.as_ref();
    let taken = let_out.is_some_and(|x| x.whole == Some(true) || x.flex != Some(true));
    o.kind != "cowork" && !taken && !building(s, o) && !on_site(s, o) && s.hq != o.id
}

/// The neighbourhoods offices are listed in.
fn areas(c: &City) -> &'static [String] {
    let t = tables();
    let own = t.areas.get(&c.id).or_else(|| t.generic_areas.get(&c.cc));
    own.map_or(&[], Vec::as_slice)
}
/// A real building for a listing, always the same for the same text.
pub fn osm(c: &City, key: &str, home: bool) -> Option<String> {
    let t = tables();
    let (all, kind) = if home {
        (&t.osm_homes, "home")
    } else {
        (&t.osm_offices, "office")
    };
    let all = all.get(&c.id).filter(|a| !a.is_empty())?;
    let at = fnv(&format!("{key}:{kind}")) as usize % all.len();
    Some(all[at].clone())
}
/// A city anywhere else, by how many developers its country has.
fn anywhere(r: &mut Rng, not: &str) -> &'static City {
    let t = tables();
    let others: Vec<&City> = t.cities.rows.iter().filter(|c| c.id != not).collect();
    let weights: Vec<f64> = others.iter().map(|c| t.city_weight(&c.cc)).collect();
    let total = weights.iter().fold(0.0, |a, w| a + w);
    let mut x = r.next() * total;
    for (c, w) in others.iter().zip(&weights) {
        x -= w;
        if x <= 0.0 {
            return c;
        }
    }
    others[0]
}
/// An office on the market, mostly near you.
pub fn listing(s: &mut GameState, at: Option<&str>, kind: Option<&str>) -> OfficeListing {
    let mut l = plain_listing(s, at, kind);
    let day = *s.day;
    l.since = Some(s.day);
    let r = &mut s.rng();
    if r.chance(0.08) {
        // [M122] motivated sellers
        let d = round(r.range(0.08, 0.25) * 100.0) / 100.0;
        l.hot = Some(Num(d));
        l.rent = Num(round((*l.rent * (1.0 - d * 0.6)) / 10.0) * 10.0);
        l.price = Num(round((*l.price * (1.0 - d)) / 1_000.0) * 1_000.0);
        l.expires = Num(day + r.int(7.0, 18.0));
    }
    l
}
fn plain_listing(s: &mut GameState, at: Option<&str>, kind: Option<&str>) -> OfficeListing {
    let t = tables();
    let main = s.headquarters().map(|o| o.city.as_str());
    let home = main.unwrap_or_else(|| s.home_city()).to_owned();
    let (few, day) = (s.people.len() < 4, *s.day);
    let r = &mut s.rng();
    let c = match at {
        Some(id) => city(id),
        None if r.chance(0.65) => city(&home),
        None if r.chance(0.5) => {
            let cc = &city(&home).cc;
            let near = t.cities.rows.iter().filter(|c| c.cc == *cc && c.id != home);
            let near: Vec<&City> = near.collect();
            match r.pick(&near) {
                Some(c) => c,
                None => r.pick(&t.cities.rows).unwrap_or(&t.cities.rows[0]),
            }
        }
        None => anywhere(r, &home),
    };
    let shared = match kind {
        Some(k) => k == "cowork",
        None => r.chance(if few { 0.6 } else { 0.3 }),
    };
    let cond = round(r.gauss(62.0, 18.0).clamp(20.0, 98.0));
    let area = r.pick(areas(c)).cloned().unwrap_or_default();
    let state = condition(cond).1;
    let (desks, m2, name, key, last);
    if shared {
        desks = r.int(2.0, 12.0);
        m2 = desks * 6.0;
        key = format!("cowork:{area}:{}", text(cond));
        let names = ["The Hive", "Nest", "Loft", "Hub", "Commons", "Garage"];
        name = format!("{} {area}", r.pick(&names).unwrap_or(&names[0]));
        last = r.int(20.0, 50.0);
    } else {
        desks = *r
            .pick(&[8.0, 12.0, 16.0, 20.0, 30.0, 45.0, 60.0])
            .unwrap_or(&8.0);
        m2 = desks * DESK;
        key = format!("office:{}:{area}", text(m2));
        let what = r.pick(&KINDS).unwrap_or(&KINDS[0]);
        name = format!("{} m² {what}, {area}", text(m2));
        last = r.int(25.0, 70.0);
    }
    let level = cycle(s, c);
    let (rent, price) = if shared {
        (round((desk_rent(s, c) * state) / 5.0) * 5.0, 0.0)
    } else {
        (
            round((m2 * (c.rent * level) * state) / 50.0) * 50.0,
            round((m2 * (c.price * level) * state) / 1_000.0) * 1_000.0,
        )
    };
    OfficeListing {
        url: None,
        osm_id: osm(c, &key, false),
        hot: None,
        since: None,
        id: s.uid("ol"),
        city: c.id.clone(),
        kind: if shared { "cowork" } else { "office" }.into(),
        area: Some(area),
        name,
        m2: Num(m2),
        desks: Num(desks),
        cond: Num(cond),
        rent: Num(rent),
        price: Num(price),
        expires: Num(day + last),
        deal: None,
        agent: None,
        via: None,
        brief: None,
    }
}
/// [#76] Real coworking spaces, from the year they opened.
fn real_listings(s: &mut GameState) {
    let y = s.year();
    for x in &tables().spaces {
        let known = s.office_market.iter().any(|l| l.name == x.name)
            || s.offices.iter().any(|o| o.name == x.name);
        let near = s.home_city() == x.city || s.offices.iter().any(|o| o.city == x.city);
        if y < x.from || !near || known {
            continue;
        }
        let rent = desk_rent(s, city(&x.city));
        let l = OfficeListing {
            url: Some(x.url.clone()),
            osm_id: None,
            hot: None,
            since: None,
            id: s.uid("ol"),
            city: x.city.clone(),
            kind: "cowork".into(),
            area: None,
            name: x.name.clone(),
            m2: Num(x.desks * 6.0),
            desks: Num(x.desks),
            cond: Num(x.cond),
            rent: Num(rent),
            price: Num(0.0),
            expires: Num(*s.day + 35.0),
            deal: None,
            agent: None,
            via: None,
            brief: None,
        };
        s.office_market.push(l);
    }
}
/// [M92] Finance finds an estate or forced sale.
fn deal(s: &mut GameState) {
    let d = capacity(s, "finance");
    let sole = s.company.as_ref().is_none_or(|c| c.form == "sole");
    if d.cap == 0.0 || sole {
        return;
    }
    let r = &mut s.rng();
    if !r.chance((0.1 * d.cap).min(0.45)) {
        return;
    }
    let off = r.range(-0.08, 0.3);
    let est = off + r.gauss(0.0, estimate_error(d.best));
    if est < 0.08 {
        return;
    }
    let est = est.clamp(0.08, 0.45);
    let mut l = listing(s, None, Some("office"));
    let price = round((*l.price * (1.0 - off)) / 1_000.0) * 1_000.0;
    l.price = Num(price);
    l.expires = Num(*s.day + s.rng().int(18.0, 35.0));
    let yearly = market_rent(s, &l.city, *l.m2, *l.cond) * 12.0;
    let gross = yearly / (price * 1.1).max(1.0);
    l.deal = Some(OfficeListingDeal {
        est: Num(est),
        who: d.who.clone(),
        yield_: Num(gross),
    });
    let place = msg(&city(&l.city).l, &[]);
    let head = msg(
        "{{who}} found a property deal in {{l}}",
        &[("who", d.who.as_str().into()), ("l", place.into())],
    );
    let body = msg(
        "{{name}}: {{v1}}, about {{v2}}% under market by {{who}}'s estimate (an estate or forced sale). Let out, it would yield ≈{{v4}}% a year gross. Company → Offices → Listings.",
        &[
            ("name", l.name.as_str().into()),
            ("v1", euros(price).into()),
            ("v2", round(est * 100.0).into()),
            ("who", d.who.into()),
            ("v4", fixed(gross * 100.0, 1).into()),
        ],
    );
    s.office_market.push(l);
    feed(s, "good", head, body, None, None);
}

/// Someone who'd rent: their name and what they do.
fn tenant(r: &mut Rng, cc: &str, whole: bool) -> (String, &'static str) {
    let kinds: Vec<_> = TENANTS.iter().filter(|k| !whole || k.2).collect();
    let (kind, name, _) = r.pick(&kinds).map_or(TENANTS[0], |k| **k);
    let names = &tables().names;
    let last = names.get(cc).or_else(|| names.get("ES"));
    let last = last.map_or(&[][..], |n| n.last.as_slice());
    let a = r.pick(last).cloned().unwrap_or_default();
    let others: Vec<&String> = last.iter().filter(|x| **x != a).collect();
    let b = r.pick(&others).map_or(&a, |b| *b);
    if !name.is_empty() {
        return (name.replace("{a}", &a).replace("{b}", b), kind);
    }
    let end = match kind {
        _ if kind.contains("game") => "Games",
        _ if kind.contains("fintech") => "Pay",
        _ => "Health",
    };
    let brand = r.pick(&BRANDS).unwrap_or(&BRANDS[0]);
    (format!("{brand} {end}"), kind)
}
pub fn name(o: &Office) -> &str {
    let label = o.label.as_deref().filter(|l| !l.is_empty());
    label.unwrap_or(&o.name)
}
fn place(o: &Office) -> FeedMessage {
    let c = city(&o.city);
    msg(
        "{{office}} · {{city}}, {{country}}",
        &[
            ("office", name(o).into()),
            ("city", msg(&c.l, &[]).into()),
            ("country", tables().country_name(&c.cc).into()),
        ],
    )
}
fn noop(label: &str) -> (FeedMessage, Json) {
    (msg(label, &[]), json!({ "t": "noop" }))
}

pub fn offices(s: &mut GameState) {
    let day = *s.day;
    s.office_market.retain(|l| *l.expires > day);
    if day % 7.0 == 0.0 {
        let n = s.rng().poisson(1.5) as usize;
        for _ in 0..n {
            if s.office_market.len() >= 10 {
                break;
            }
            let l = listing(s, None, None);
            s.office_market.push(l);
        }
        real_listings(s);
    }
    if day % 7.0 == 2.0 && s.office_market.iter().all(|l| l.deal.is_none()) {
        deal(s);
    }
    for i in 0..s.offices.len() {
        upkeep(s, i);
        whole_tenant(s, i);
        empty(s, i);
        desk_tenant(s, i);
    }
}
/// Builders finish, offices wear, tenants leave.
fn upkeep(s: &mut GameState, i: usize) {
    let day = *s.day;
    let o = &s.offices[i];
    if o.reno_until.is_some_and(|d| *d != 0.0 && *d == day) {
        let head = msg(
            "{{name}}: renovation finished",
            &[("name", o.name.as_str().into())],
        );
        let body = msg(
            "Condition {{v0}}/100 ({{l}}). The team has its office back.",
            &[
                ("v0", round(*o.cond).into()),
                ("l", msg(condition(*o.cond).0, &[]).into()),
            ],
        );
        feed(s, "good", head, body, None, None);
    }
    let o = &mut s.offices[i];
    if day % 30.0 == 0.0 {
        // wear: about 3 points a year
        *o.cond = (*o.cond - 0.25).max(10.0);
    }
    if o.sublet.as_ref().is_some_and(|x| day >= *x.until)
        && let Some(x) = o.sublet.take()
    {
        let of = ("name", o.name.as_str().into());
        let body = if x.whole == Some(true) {
            msg(
                "{{name}} is empty again: move people in, re-let it, or sell.",
                &[of],
            )
        } else {
            msg(
                "{{desks}} desks at {{name}} are free again.",
                &[("desks", x.desks.0.into()), of],
            )
        };
        let head = msg("{{who}} moved out", &[("who", x.who.into())]);
        feed(s, "", head, body, None, None);
    }
    if s.offices[i].letting.is_some() && !can_let(s, &s.offices[i]) {
        // someone moved in or it became the headquarters
        s.offices[i].letting = None;
    }
}
/// [M90] A whole office listed for rent: tenants come by the week, far fewer when you ask above the market.
fn whole_tenant(s: &mut GameState, i: usize) {
    let day = *s.day;
    let o = &s.offices[i];
    let free = o.sublet.as_ref().is_none_or(|x| x.flex == Some(true));
    let Some(ad) = o.letting.as_ref().filter(|_| free && day % 7.0 == 5.0) else {
        return;
    };
    let (ask, since, own) = (*ad.ask, *ad.since, o.own);
    let about = |a: &Json| a["t"] == "letOffice" && a["id"] == o.id.as_str();
    let asked = s
        .feed
        .iter()
        .any(|f| f.done != Some(true) && f.choices.iter().flatten().any(|c| about(&c.action)));
    if asked {
        return;
    }
    let (market, weeks) = (rent_for(s, o), wait(s, o, ask));
    let (id, at, now, cc) = (o.id.clone(), place(o), *o.rent, &city(&o.city).cc);
    let r = &mut s.rng();
    if !r.chance(1.0 / weeks) {
        return;
    }
    let rent = round((ask * r.range(0.9, 1.0)) / 50.0) * 50.0;
    let years: &[f64] = if own {
        &[3.0, 3.0, 5.0, 5.0, 10.0]
    } else {
        &[1.0, 2.0, 2.0, 3.0]
    };
    let years = r.pick(years).copied().unwrap_or(1.0);
    let (who, kind) = tenant(r, cc, true);
    let at = || -> Value { at.clone().into() };
    let head = msg(
        "{{who}} wants to rent {{name}}",
        &[("who", who.as_str().into()), ("name", at())],
    );
    let (contract, rest): (Value, _) = if own {
        (
            "lease".into(),
            msg(
                "You keep paying the mortgage, property tax and upkeep.",
                &[],
            ),
        )
    } else {
        (
            msg("sublease (your landlord agrees)", &[]).into(),
            msg(
                "You keep paying your own rent of {{v0}}.",
                &[("v0", euros(now).into())],
            ),
        )
    };
    let body = msg(
        "{{name}} ({{kind}}) offers {{v2}} a month for {{place}} (you asked {{v3}}; market ≈ {{v4}}) on a {{years}}-year {{v6}}. {{v7}} Listed {{v8}} weeks ago.",
        &[
            ("name", who.as_str().into()),
            ("kind", kind.into()),
            ("v2", euros(rent).into()),
            ("place", at()),
            ("v3", euros(ask).into()),
            ("v4", euros(market).into()),
            ("years", years.into()),
            ("v6", contract),
            ("v7", rest.into()),
            ("v8", round((day - since) / 7.0).into()),
        ],
    );
    let sign = msg(
        "Sign · {{v0}}/mo for {{years}} years",
        &[("v0", euros(rent).into()), ("years", years.into())],
    );
    let action = json!({
        "t": "letOffice", "id": id, "who": who, "rent": Num(rent), "years": Num(years), "kind": kind
    });
    let choices = vec![(sign, action), noop("Keep looking")];
    feed(s, "decision", head, body, Some(choices), None);
}
/// The rent finance would ask: the best mix of a high rent and a short wait, over a five-year contract.
fn suggest_ask(s: &GameState, o: &Office, market: f64, best: f64) -> f64 {
    let (mut top, mut most) = (market, -1.0);
    let mut f = 0.8;
    while f <= 1.35 {
        let ask = market * f;
        let value = (ask * 5.0) / (5.0 + wait(s, o, ask) / 52.0);
        if value > most {
            most = value;
            top = ask;
        }
        f += 0.01;
    }
    round((top * (1.0 + hash_part(&o.id) * estimate_error(best) * 0.6)) / 50.0) * 50.0
}
/// The rent finance would ask for an office, and who says so.
#[derive(Serialize)]
pub struct Asking {
    ask: f64,
    who: String,
}
pub fn asking(s: &GameState, id: &str) -> Option<Asking> {
    let o = s.offices.iter().find(|o| o.id == id)?;
    let d = capacity(s, "finance");
    (d.cap > 0.0).then(|| Asking {
        ask: suggest_ask(s, o, rent_for(s, o), d.best),
        who: d.who,
    })
}
/// Finance watches empty offices: after a month they bring it up, then every quarter.
fn empty(s: &mut GameState, i: usize) {
    let day = *s.day;
    let o = &s.offices[i];
    let empty = o.kind == "office"
        && o.sublet.is_none()
        && s.hq != o.id
        && !on_site(s, o)
        && !building(s, o);
    let o = &mut s.offices[i];
    if !empty {
        o.idle_since = None;
        return;
    }
    let since = **o.idle_since.get_or_insert(Num(day));
    let quiet = o.idle_asked.is_none_or(|d| day - *d >= 90.0);
    if o.letting.is_some() || day - since < 30.0 || !quiet {
        return;
    }
    let d = capacity(s, "finance");
    if d.cap == 0.0 {
        return;
    }
    s.offices[i].idle_asked = Some(Num(day));
    let o = &s.offices[i];
    let market = rent_for(s, o);
    let ask = suggest_ask(s, o, market, d.best);
    let head = msg(
        "{{who}}: {{name}} has been empty for {{v2}} weeks",
        &[
            ("who", d.who.as_str().into()),
            ("name", o.name.as_str().into()),
            ("v2", round((day - since) / 7.0).into()),
        ],
    );
    let (how, or): (Value, _) = if o.own {
        let owed = o.loan.as_ref().map_or(0.0, |l| *l.bal);
        let left = euros(round(*o.value * 0.95 - owed));
        (
            "".into(),
            msg(
                ", or selling it for about {{v0}} after the mortgage",
                &[("v0", left.into())],
            ),
        )
    } else {
        (
            msg("as a sublease ", &[]).into(),
            msg(", or giving it up", &[]),
        )
    };
    let body = msg(
        "It costs {{v0}} a month and nobody works there. {{who}} suggests letting it {{v2}}at {{v3}} a month (market ≈ {{v4}}; a tenant in ≈{{wk}} weeks){{v6}}.",
        &[
            ("v0", euros(office_monthly(o)).into()),
            ("who", d.who.into()),
            ("v2", how),
            ("v3", euros(ask).into()),
            ("v4", euros(market).into()),
            ("wk", round(wait(s, o, ask)).into()),
            ("v6", or.into()),
        ],
    );
    let leave = if o.own { "Sell it" } else { "Give it up" };
    let choices = vec![
        (
            msg("List it at {{v0}}", &[("v0", euros(ask).into())]),
            json!({ "t": "listForRent", "id": o.id, "ask": Num(ask) }),
        ),
        (msg(leave, &[]), json!({ "t": "leaveOffice", "id": o.id })),
        noop("Keep it empty"),
    ];
    feed(s, "decision", head, body, Some(choices), None);
}
/// [M58] Someone for the spare desks: more of them the more you have, in a decent office.
fn desk_tenant(s: &mut GameState, i: usize) {
    let o = &s.offices[i];
    let spare = (room(s, o) - used(s, o)).floor();
    if o.sublet.is_some() || o.kind != "office" || spare < 4.0 || *s.day % 7.0 != 3.0 {
        return;
    }
    let chance = 0.08 * (spare / 4.0).min(3.0) * (*o.cond / 70.0);
    // listed for a long-term tenant: desks only month to month, a little cheaper
    let flex = o.letting.is_some();
    let (id, at, c) = (o.id.clone(), place(o), city(&o.city));
    let desk = desk_rent(s, c);
    let open = |f: &crate::state::FeedItem| {
        f.choices.is_some() && f.done != Some(true) && f.title.contains("sublet")
    };
    if !s.rng().chance(chance) || s.feed.iter().any(open) {
        return;
    }
    let r = &mut s.rng();
    let desks = r.int(2.0, (spare * 0.8).floor().max(2.0)).min(spare);
    let cheaper = if flex { 0.85 } else { 1.0 };
    let rent = round((desks * desk * r.range(0.55, 0.85) * cheaper) / 10.0) * 10.0;
    let months = if flex {
        36.0
    } else {
        r.pick(&[6.0, 12.0, 24.0]).copied().unwrap_or(6.0)
    };
    let (who, kind) = tenant(r, &c.cc, false);
    let at = || -> Value { at.clone().into() };
    let head = msg(
        "{{who}} wants to sublet {{desks}} desks at {{place}}",
        &[
            ("who", who.as_str().into()),
            ("desks", desks.into()),
            ("place", at()),
        ],
    );
    let mut values = vec![
        ("who", who.as_str().into()),
        ("kind", kind.into()),
        ("v2", euros(rent).into()),
        ("desks", desks.into()),
        ("place", at()),
    ];
    let key = if flex {
        "{{who}} ({{kind}}) offers {{v2}} a month for {{desks}} desks at {{place}}, month to month: they'd leave when you sign a long-term tenant for the whole office, and the search goes on meanwhile."
    } else {
        values.push(("months", months.into()));
        "{{who}} ({{kind}}) offers {{v2}} a month for {{desks}} desks at {{place}}, for {{months}} months."
    };
    let until: Value = if flex {
        msg(", month to month", &[]).into()
    } else {
        "".into()
    };
    let accept = msg(
        "Accept · {{v0}}/mo{{v1}}",
        &[("v0", euros(rent).into()), ("v1", until)],
    );
    let action = json!({
        "t": "sublet", "office": id, "who": who, "desks": Num(desks), "rent": Num(rent),
        "months": Num(months), "kind": kind, "flex": flex
    });
    let choices = vec![(accept, action), noop("No thanks")];
    feed(s, "decision", head, msg(key, &values), Some(choices), None);
}

/// Hires an agent to find offices in a country or a city.
pub fn agent_search(s: &mut GameState, cc: &str, at: Option<&str>, kind: Option<&str>) -> Reply {
    if s.company.is_none() {
        return Some(msg("Register a company first.", &[]));
    }
    if !s.bank {
        return Some(msg("Open a business bank account first.", &[]));
    }
    let all: Vec<&City> = match at.filter(|v| !v.is_empty()) {
        Some(id) => vec![city(id)],
        None => tables().cities.rows.iter().filter(|c| c.cc == cc).collect(),
    };
    let first = all.first()?;
    let rents = all.iter().map(|c| c.rent * cycle(s, c));
    let least = rents.fold(f64::INFINITY, f64::min);
    let fee = (round((50.0 * least) / 50.0) * 50.0).max(150.0);
    let price = ("v0", euros(fee).into());
    if *s.cash < fee {
        return Some(msg("The agent wants {{v0}} upfront.", &[price]));
    }
    let shown = |l: &&OfficeListing| l.agent == Some(true);
    if s.office_market.iter().filter(shown).count() >= 6 {
        let why = "Your agents are still showing you the last ones.";
        return Some(msg(why, &[]));
    }
    let named = at.is_some_and(|v| !v.is_empty());
    let place = if named { &first.l } else { &first.cc };
    let why = format!("Office search in {place}");
    crate::money::spend(s, "Office|Agent fees", fee, why, false);
    for _ in 0..3 {
        let c = s.rng().pick(&all).copied().unwrap_or(first);
        let kind = kind.unwrap_or_else(|| {
            if s.rng().chance(0.8) {
                "office"
            } else {
                "cowork"
            }
        });
        let mut l = listing(s, Some(&c.id), Some(kind));
        l.agent = Some(true);
        l.expires = Num(*s.day + s.rng().int(30.0, 60.0));
        s.office_market.push(l);
    }
    let names: Vec<&str> = all.iter().map(|c| c.l.as_str()).collect();
    Some(msg(
        "The agent found 3 places in {{v0}} for {{v1}}.",
        &[("v0", names.join(", ").into()), ("v1", euros(fee).into())],
    ))
}
