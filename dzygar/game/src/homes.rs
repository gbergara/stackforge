//! Homes on the market, the homes you let, and what a home is worth (`src/engine/homes.ts`,
//! `src/engine/property.ts`, `homeValue` in `src/engine/valuation.ts`).
use crate::dayjob::{book_kind, note_kind};
use crate::feed::{feed, msg};
use crate::js::{euros, exp, fixed, round, text};
use crate::json::Num;
use crate::offices::{city, cycle, osm};
use crate::property::{Estimate, label, month, part, rooms_of};
use crate::state::{GameState, GameStateHome, HomeListing, Property, PropertyTenant};
use crate::tables::{HOME_CITY, Home, interp, tables};

/// A square metre to buy in Spain, by year.
const SQUARE: [(f64, f64); 7] = [
    (1998.0, 700.0),
    (2003.0, 1_200.0),
    (2007.0, 2_085.0),
    (2013.0, 1_460.0),
    (2019.0, 1_630.0),
    (2022.0, 1_750.0),
    (2025.0, 2_050.0),
];
/// Prices of the neighbourhoods of a city without its own list.
const USUAL: [f64; 4] = [1.2, 1.1, 0.95, 0.75];

/// What a kind of home costs in Spain this year.
pub fn price(s: &GameState, kind: &str) -> f64 {
    let m2 = tables().homes.get(kind).map_or(0.0, |h| h.m2);
    round((m2 * interp(&SQUARE.to_vec(), s.year_part())) / 500.0) * 500.0
}
/// A city's property cycle against the home city's.
pub fn drift(s: &GameState, at: Option<&str>) -> f64 {
    let own = at.filter(|c| !c.is_empty());
    own.map_or(1.0, |c| cycle(s, city(c)) / cycle(s, city(HOME_CITY)))
}
/// What decides the value of a home, yours or let.
pub struct Worth<'a> {
    pub kind: &'a str,
    pub city: Option<&'a str>,
    pub f: Option<Num>,
    pub cyc0: Option<Num>,
    pub since: Option<Num>,
    pub idio: Option<Num>,
    /// whether a tenant lives there, and pays
    pub tenant: Option<bool>,
}
/// Your own home, and one you let.
pub fn worth_of_home(h: &GameStateHome) -> Worth<'_> {
    Worth {
        kind: &h.id,
        city: h.city.as_deref(),
        f: h.f,
        cyc0: h.cyc0,
        since: Some(h.since),
        idio: h.idio,
        tenant: None,
    }
}
pub fn worth_of_let(p: &Property) -> Worth<'_> {
    Worth {
        kind: &p.type_,
        city: p.city.as_deref(),
        f: p.f,
        cyc0: p.cyc0,
        since: Some(p.since),
        idio: p.idio,
        tenant: p.tenant.as_ref().map(|t| *t.arrears == 0.0),
    }
}
pub fn estimate(s: &GameState, h: &Worth) -> Estimate {
    let mut parts = Vec::new();
    let now = drift(s, h.city);
    let then = h.cyc0.map_or(now, |c| c.0);
    if let Some(at) = h.city.filter(|c| !c.is_empty())
        && (now / then - 1.0).abs() > 0.001
    {
        let name = msg(&city(at).l, &[]);
        let why = "the city's property cycle against Spain's since you bought";
        parts.push(part(
            msg("{{city}} market", &[("city", name.into())]),
            now / then,
            msg(why, &[]),
        ));
    }
    let years = ((*s.day - h.since.map_or(*s.day, |d| d.0)) / 365.0).max(0.0);
    if years >= 0.5 {
        parts.push(part(
            msg("Wear and age", &[]),
            (1.0 - 0.01 * years).max(0.85),
            msg(
                "{{v0}} years: ≈1% a year (Harding, Rosenthal & Sirmans 2007)",
                &[("v0", fixed(years, 1).into())],
            ),
        ));
    }
    let tenant = h.tenant.map(|pays| {
        if pays {
            (
                "Sitting tenant",
                0.93,
                "a buyer can't move in until the lease ends",
            )
        } else {
            ("Tenant not paying", 0.85, "buyers price in a slow eviction")
        }
    });
    if let Some((l, f, why)) = tenant {
        parts.push(part(msg(l, &[]), f, msg(why, &[])));
    }
    if let Some(own) = h.idio.filter(|x| **x != 0.0) {
        let why = "its own ups and downs around the index (Case & Shiller 1987)";
        parts.push(part(msg("This street", &[]), exp(*own), msg(why, &[])));
    }
    let base = price(s, h.kind) * h.f.map_or(1.0, |f| f.0);
    Estimate::new(base, parts)
}
pub fn value(s: &GameState, h: &Worth) -> f64 {
    estimate(s, h).value
}

fn areas(at: &str, house: bool) -> Vec<(&'static str, f64)> {
    let t = tables();
    let named = |all: &'static [(String, f64)]| {
        let all = all.iter().map(|(n, f)| (n.as_str(), *f));
        all.collect::<Vec<_>>()
    };
    if let Some(all) = t.house_areas.get(at).filter(|_| house) {
        return named(all);
    }
    if let Some(all) = t.home_areas.get(at) {
        return named(all);
    }
    let usual = t.generic_areas.get(&city(at).cc);
    let usual = usual.into_iter().flatten().map(String::as_str);
    usual.zip(USUAL).collect()
}
/// Cities you look for a home in: yours, the offices' and those you added.
pub fn cities(s: &GameState) -> Vec<String> {
    let offices = s.offices.iter().map(|o| o.city.as_str());
    let own = s.home_look.iter().flatten().map(String::as_str);
    let mut out: Vec<String> = Vec::new();
    for id in std::iter::once(s.home_city()).chain(offices).chain(own) {
        if tables().cities.get(id).is_some() && !out.iter().any(|c| c == id) {
            out.push(id.into());
        }
    }
    out
}
pub fn listing(s: &mut GameState, at: Option<&str>) -> HomeListing {
    let (all, day) = (cities(s), *s.day);
    let home = s.home_city().to_owned();
    let r = &mut s.rng();
    let at = match at {
        Some(c) => c.to_owned(),
        None if r.chance(0.6) => home,
        None => r.pick(&all).cloned().unwrap_or(home),
    };
    let kinds: Vec<&Home> = tables().homes.rows.iter().filter(|h| !h.parents).collect();
    let h = *r.pick(&kinds).unwrap_or(&kinds[0]);
    let areas = areas(&at, h.id == "house");
    let (area, af) = r.pick(&areas).copied().unwrap_or(("", 1.0));
    let m2 = if h.id == "room" {
        h.m2
    } else {
        round(h.m2 * r.range(0.85, 1.2))
    };
    let cond = round(r.range(30.0, 95.0));
    let state = 0.8 + (0.4 * cond) / 100.0;
    let sale = h.buy && r.chance(if h.id == "house" { 0.7 } else { 0.5 });
    // [M122] about 1 listing in 12 is a motivated seller, under the market and gone fast (Campbell, Giglio & Pathak
    // 2011)
    let hot = r.chance(0.08);
    let hot = hot.then(|| round(r.range(0.08, 0.25) * 100.0) / 100.0);
    let lasts = if hot.is_some() {
        (7.0, 18.0)
    } else {
        (21.0, 42.0)
    };
    let lasts = r.int(lasts.0, lasts.1);
    let (c, main) = (city(&at), city(HOME_CITY));
    let size = m2 / if h.m2 == 0.0 { 1.0 } else { h.m2 };
    let mut f = size * af * state * (c.price / main.price);
    let mut fr = size * (0.6 + 0.4 * af) * state * (c.rent / main.rent);
    match hot {
        Some(d) if sale => f *= 1.0 - d,
        Some(d) => fr *= 1.0 - d * 0.6,
        None => {}
    }
    let (rooms, baths) = rooms_of(&h.id, m2);
    let key = format!("{}:{area}:{}:{}", h.id, text(m2), text(cond));
    HomeListing {
        id: s.uid("hl"),
        osm_id: osm(c, &key, true),
        rooms: Some(Num(rooms)),
        baths: Some(Num(baths)),
        type_: h.id.clone(),
        city: at,
        area: area.into(),
        m2: Num(m2),
        cond: Num(cond),
        f: Num(f),
        fr: Num(fr),
        sale,
        expires: Num(day + lasts),
        hot: hot.map(Num),
        since: Some(Num(day)),
        via: None,
        brief: None,
    }
}
/// Homes come and go; every city you look in has at least one.
pub fn home_market(s: &mut GameState) {
    let (all, day) = (cities(s), *s.day);
    let mut kept = s.home_market.take().unwrap_or_default();
    let found = |l: &HomeListing| l.via.as_ref().is_some_and(|v| !v.is_empty());
    kept.retain(|l| *l.expires > day && (all.contains(&l.city) || found(l)));
    let week = day % 7.0 == 0.0;
    if week || kept.len() < 4 {
        let new = if week { s.rng().poisson(3.0) } else { 0.0 };
        let n = new.max(4.0 - kept.len() as f64) as usize;
        for _ in 0..n {
            if kept.len() < 12 {
                kept.push(listing(s, None));
            }
        }
        for c in &all {
            if kept.len() < 14 && !kept.iter().any(|l| l.city == *c) {
                kept.push(listing(s, Some(c)));
            }
        }
    }
    s.home_market = Some(kept);
}

/// The shortest lease a tenant can claim, in years.
fn lease(cc: &str, y: f64) -> f64 {
    match cc {
        "ES" if (2_013.0..2_019.0).contains(&y) => 3.0,
        "ES" => 5.0,
        "FR" => 3.0,
        "DE" | "NL" => 10.0,
        "IT" if y >= 1_999.0 => 8.0,
        "IT" => 4.0,
        "IE" if y >= 2_016.0 => 6.0,
        "IE" if y >= 2_004.0 => 4.0,
        _ => 1.0,
    }
}
fn usual_rent(s: &GameState, p: &Property) -> f64 {
    s.rent_of(&p.type_) * p.fr.map_or(1.0, |f| f.0)
}
/// A day of the homes you let: values, tenants, and on the 1st the rent and the costs.
pub fn lets(s: &mut GameState) {
    let first = s.date().is_some_and(|d| d.parts().2 == 1);
    let Some(mut all) = s.props.take() else {
        return;
    };
    for p in &mut all {
        let now = drift(s, p.city.as_deref());
        p.cyc0.get_or_insert(Num(now));
        p.value = Num(value(s, &worth_of_let(p)));
        if p.tenant.is_some() {
            living_there(s, p);
        } else if p.use_.as_deref().is_none_or(|u| u == "let") && s.rng().chance(1.0 / 25.0) {
            moves_in(s, p);
        }
        if first && *s.day > 0.0 {
            rent_day(s, p);
        }
    }
    s.props = Some(all);
}
fn moves_in(s: &mut GameState, p: &mut Property) {
    let day = *s.day;
    let usual = usual_rent(s, p);
    let rent = round((usual * s.rng().lognormal(1.0, 0.06)) / 5.0) * 5.0;
    let cc = tables().city_country(p.city.as_deref().unwrap_or(HOME_CITY));
    let years = lease(cc, s.year());
    p.tenant = Some(PropertyTenant {
        rent: Num(rent),
        until: Num(day + 365.0 * years),
        arrears: Num(0.0),
        since: Num(day),
        out: None,
    });
    let head = msg("New tenant in your {{v0}}", &[("v0", label(p).into())]);
    let body = msg(
        "{{v0}} a month, after {{v1}} days empty. They can stay up to {{v2}} years.",
        &[
            ("v0", euros(rent).into()),
            ("v1", (day - *p.vacant_since).into()),
            ("v2", years.into()),
        ],
    );
    feed(s, "good", head, body, None, None);
}
/// Tenants leave about every 3 years, and a few stop paying.
fn living_there(s: &mut GameState, p: &mut Property) {
    let day = *s.day;
    let home = label(p);
    let area = || [("area", p.area.as_str().into())];
    let usual = usual_rent(s, p);
    let Some(t) = &mut p.tenant else {
        return;
    };
    let months = round((day - *t.since) / 30.0);
    let mut gone = false;
    if let Some(out) = t.out {
        gone = day >= *out && *t.arrears == 0.0;
        if gone {
            let head = msg("Your tenant in {{area}} moved out", &area());
            let body = msg(
                "The {{v0}} is empty after {{v1}} months. Finding the next tenant usually takes 3–5 weeks.",
                &[("v0", home.into()), ("v1", months.into())],
            );
            feed(s, "", head, body, None, None);
        }
    } else if day - *t.since >= 180.0 {
        // [M120] LAU 29/1994, art. 11: after 6 months, with 30 days' notice
        let odds = if day >= *t.until {
            0.5
        } else {
            1.0 / (3.0 * 365.0)
        };
        if s.rng().chance(odds) {
            t.out = Some(Num(day + 30.0));
            let head = msg("Your tenant in {{area}} gave notice", &area());
            let body = msg(
                "They move out in 30 days, after {{v0}} months. The rent keeps coming until then.",
                &[("v0", months.into())],
            );
            feed(s, "", head, body, None, None);
        }
    }
    if gone {
        p.tenant = None;
        p.vacant_since = Num(day);
        if p.no_renew == Some(true) {
            p.use_ = Some("empty".into());
            p.no_renew = Some(false);
        }
        return;
    }
    if *t.arrears == 0.0 && s.rng().chance(0.02 / 365.0) {
        t.arrears = Num(s.rng().int(3.0, 9.0));
        let head = msg("Your tenant in {{area}} stopped paying", &area());
        let body = msg(
            "Eviction takes months. Expect about {{arrears}} months without rent.",
            &[("arrears", t.arrears.0.into())],
        );
        feed(s, "bad", head, body, None, None);
    }
    if day >= *t.until - 30.0 && t.out.is_none() && p.no_renew == Some(true) {
        let out = t.until.max(day);
        t.out = Some(Num(out));
        let head = msg("Your tenant in {{area}} is moving out", &area());
        let body = msg(
            "You didn't renew the lease: they leave on {{v0}}.",
            &[("v0", s.day_text(out).into())],
        );
        feed(s, "", head, body, None, None);
    }
    if day >= *t.until && t.out.is_none() {
        t.until = Num(day + 365.0);
        t.rent = Num(t.rent.max(round(usual / 5.0) * 5.0));
    }
}
/// The 1st: an eviction gets closer, the mortgage goes down, and each charge is its own line in the account.
fn rent_day(s: &mut GameState, p: &mut Property) {
    let m = month(s, p);
    let home = label(p);
    let area = || [("area", p.area.as_str().into())];
    if let Some(t) = p.tenant.as_mut().filter(|t| *t.arrears != 0.0) {
        *t.arrears -= 1.0;
        if *t.arrears == 0.0 {
            let head = msg("{{area}}: the eviction went through", &area());
            let body = msg("The flat is empty again. The unpaid rent is gone.", &[]);
            feed(s, "", head, body, None, None);
            p.tenant = None;
            p.vacant_since = s.day;
        }
    }
    if let Some(l) = &mut p.loan {
        let interest = (*l.bal * *l.rate) / 12.0;
        *l.left -= 1.0;
        *l.bal = if *l.left <= 0.0 {
            0.0
        } else {
            (*l.bal - (*l.pay - interest)).max(0.0)
        };
        if *l.bal <= 0.0 {
            let head = msg("{{area}}: mortgage paid off", &area());
            let body = msg(
                "Every euro of rent is yours now (after costs and tax).",
                &[],
            );
            feed(s, "good", head, body, None, None);
            p.loan = None;
        }
    }
    let lines = [
        ("rent", m.rent),
        ("pcost", -m.costs),
        ("pmort", -m.pay),
        ("ptax", -m.tax),
    ];
    // [#118] the account you chose for this home, unless it can't cover a charge
    let chosen = s.route.as_ref().and_then(|r| r.props.as_ref()?.get(&p.id));
    let chosen = chosen.filter(|id| !id.is_empty());
    let mut all = s.paccts.take();
    let mut own = all.iter_mut().flatten().find(|a| Some(&a.id) == chosen);
    let mut main = Vec::new();
    for (k, v) in lines.into_iter().filter(|(_, v)| *v != 0.0) {
        match own.as_mut().filter(|a| v > 0.0 || *a.bal >= -v) {
            Some(a) => book_kind(a, *s.day, v, home.clone(), k),
            None => main.push((k, v)),
        }
    }
    s.paccts = all;
    for (k, v) in main {
        *s.savings += v;
        note_kind(s, v, home.clone(), k);
    }
}
