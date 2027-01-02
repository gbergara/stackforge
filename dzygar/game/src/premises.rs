//! Renting, buying, doing up and subletting offices, and estate agencies' searches.
use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::actions::Reply;
use crate::careers::log_career;
use crate::clients::logistic;
use crate::contracts::percent;
use crate::crew::is_founder;
use crate::dayjob::personal;
use crate::desks::{self, NEARLY};
use crate::employment::ensure_entity;
use crate::feed::{FeedText, Value, feed, join, msg, render};
use crate::homes;
use crate::js::{euros, fixed, ln, pow, round};
use crate::json::{Json, Num};
use crate::leases::{cant_let, free, layout, leave};
use crate::living::pay_index;
use crate::money::{financing, reputation, spend};
use crate::office_advice::{annuity, office_rate};
use crate::offices::{city, desk_rent, listing};
use crate::property::condition;
use crate::rng::fnv;
use crate::state::{
    Brief, BriefW, CareerEv, Client, Contract, FeedMessage, GameState, HomeListing, Office,
    OfficeListing, OfficeLoan, OfficeSublet,
};
use crate::tables::{Agency, tables};

const GONE: &str = "That listing is gone.";
/// What a bank lends on an office.
const LENDS: f64 = 0.6;
const EARLY_FEE: f64 = 0.0025;

fn say(key: &str) -> Reply {
    Some(msg(key, &[]))
}
/// Two sentences, the second with its own space.
pub fn also(first: Reply, more: Reply) -> Reply {
    match (first, more) {
        (Some(a), Some(b)) => join("{{a}}{{b}}", vec![a, b]),
        (a, b) => a.or(b),
    }
}
fn or_empty(m: Option<FeedMessage>) -> Value {
    m.map_or_else(|| "".into(), Value::from)
}
fn find(s: &GameState, id: &str) -> Option<usize> {
    s.offices.iter().position(|o| o.id == id)
}
fn main_office(s: &GameState) -> Option<&Office> {
    s.headquarters().or(s.offices.first())
}
/// "3 people", with the rest of the sentence.
fn names(all: &[String]) -> [Value; 2] {
    let more = all.len().saturating_sub(6) as f64;
    let more = (more > 0.0).then(|| msg(" and {{v0}} more", &[("v0", more.into())]));
    [all[..all.len().min(6)].join(", ").into(), or_empty(more)]
}

/// Everyone sits at the first office; those without a desk keep working from home.
fn move_in_first(s: &mut GameState, at: usize) {
    let id = s.offices[at].id.clone();
    let mut order: Vec<usize> = (0..s.people.len()).collect();
    let need = |s: &GameState, i: usize| desks::need(s.people[i].mode.as_deref());
    order.sort_by(|a, b| {
        let first = |i: &usize| !is_founder(&s.people[*i]);
        first(a)
            .cmp(&first(b))
            .then(need(s, *b).total_cmp(&need(s, *a)))
    });
    for p in &mut s.people {
        p.office = None;
    }
    let mut left = Vec::new();
    for i in order {
        s.people[i].office = Some(id.clone());
        if is_founder(&s.people[i]) || free(s, &s.offices[at]) >= -NEARLY {
            continue;
        }
        s.people[i].mode = Some("remote".into());
        let day = s.day;
        let p = &mut s.people[i];
        p.log.get_or_insert_default().push(CareerEv {
            d: day,
            k: "mode".into(),
            t: "Now works remote (no desk for them yet)".into(),
            sal: p.salary,
            was: None,
        });
        left.push(p.name.clone());
    }
    if left.is_empty() {
        return;
    }
    let keep = if left.len() == 1 {
        "person keeps"
    } else {
        "people keep"
    };
    let head = msg(
        "{{length}} {{v1}} working from home",
        &[
            ("length", (left.len() as f64).into()),
            ("v1", msg(keep, &[]).into()),
        ],
    );
    let o = &s.offices[at];
    let [who, more] = names(&left);
    let body = msg(
        "{{name}} has room for {{v1}}. {{v2}}{{v3}} work remote until you have desks for them (their card → Works).",
        &[
            ("name", o.name.as_str().into()),
            ("v1", desks::room(s, o).into()),
            ("v2", who),
            ("v3", more),
        ],
    );
    feed(s, "", head, body, None, None);
}
/// A new office on the list, with its people and the local company it needs.
fn add(s: &mut GameState, o: Office, listing: &str) -> Option<FeedMessage> {
    let (at, cc) = (s.offices.len(), &city(&o.city).cc);
    s.offices.push(o);
    s.office_market.retain(|x| x.id != listing);
    if at == 0 {
        s.hq = s.offices[0].id.clone();
        move_in_first(s, 0);
    }
    layout(s);
    ensure_entity(s, cc)
}
pub fn lease(s: &mut GameState, id: &str, desks: Option<f64>) -> Reply {
    let Some(l) = s.office_market.iter().find(|x| x.id == id).cloned() else {
        return say(GONE);
    };
    if !s.bank {
        return say("Open a business bank account first.");
    }
    let shared = l.kind == "cowork";
    let n = if shared {
        desks.unwrap_or(*l.desks).min(*l.desks).max(1.0)
    } else {
        *l.desks
    };
    let monthly = if shared { n * *l.rent } else { *l.rent };
    // commercial leases: 2 months (LAU art. 36)
    let deposit = if shared { 0.0 } else { monthly * 2.0 };
    if *s.cash < deposit + monthly {
        let two = (deposit != 0.0).then(|| msg("a 2-month deposit and ", &[]));
        return Some(msg(
            "You need {{v0}}: {{v1}}the first month.",
            &[
                ("v0", euros(deposit + monthly).into()),
                ("v1", or_empty(two)),
            ],
        ));
    }
    let note = format!("Deposit: {}", l.name);
    spend(s, "Office|Deposits", deposit, note, true);
    let o = Office {
        id: s.uid("of"),
        max_desks: shared.then(|| Num(l.desks.max(12.0))),
        desks: Num(n),
        rent: l.rent,
        deposit: Num(deposit),
        ..from_listing(s, &l)
    };
    let new = add(s, o, id);
    let more = s.offices.len() > 1;
    let more = more.then(|| msg(" Assign people to it on the Company screen.", &[]));
    let done = msg(
        "{{name}} is yours from today: {{n}} desks, {{v2}} a month.{{v3}}{{ent}}",
        &[
            ("name", l.name.into()),
            ("n", n.into()),
            ("v2", euros(monthly).into()),
            ("v3", or_empty(more)),
            ("ent", "".into()),
        ],
    );
    with_entity(done, new)
}
fn with_entity(done: FeedMessage, new: Option<FeedMessage>) -> Reply {
    join(
        "{{a}} {{b}}",
        [Some(done), new].into_iter().flatten().collect(),
    )
}
fn from_listing(s: &GameState, l: &OfficeListing) -> Office {
    Office {
        osm_id: l.osm_id.clone(),
        city: l.city.clone(),
        kind: l.kind.clone(),
        name: l.name.clone(),
        m2: l.m2,
        desks: l.desks,
        cond: l.cond,
        since: s.day,
        ..Office::default()
    }
}
/// What buying an office at a price means: the loan, its payment, what you pay first, and whether the bank agrees.
#[derive(Serialize)]
pub struct Mortgage {
    pub loan: f64,
    pub rate: f64,
    pub pay: f64,
    pub upfront: f64,
    pub down: f64,
    pub why: Option<FeedMessage>,
}
pub fn mortgage(s: &GameState, price: f64, down: f64, years: f64) -> Mortgage {
    let down = down.clamp(1.0 - LENDS, 1.0);
    let loan = round(price * (1.0 - down));
    let rate = office_rate(s);
    let pay = if loan == 0.0 {
        0.0
    } else {
        round(annuity(loan, rate, years * 12.0))
    };
    let last = &s.monthly[s.monthly.len().saturating_sub(3)..];
    let sales = last.iter().fold(0.0, |a, m| a + *m.rev) / last.len().max(1) as f64;
    let why = (loan != 0.0 && pay > sales * 0.4).then(|| {
        msg(
            "The bank wants the payment ({{v0}}) under 40% of monthly revenue ({{v1}}).",
            &[
                ("v0", euros(pay).into()),
                ("v1", euros(round(sales)).into()),
            ],
        )
    });
    Mortgage {
        loan,
        rate,
        pay,
        // about 10% of taxes and notary
        upfront: round(price * down + price * 0.1),
        down,
        why,
    }
}
pub fn buy(s: &mut GameState, id: &str, down: Option<f64>, years: Option<f64>) -> Reply {
    let l = s.office_market.iter().find(|x| x.id == id).cloned();
    let Some(l) = l.filter(|l| l.kind == "office") else {
        return say(GONE);
    };
    if s.company.as_ref().is_none_or(|c| c.form == "sole") {
        return say("Only a limited company can buy property.");
    }
    let (down, years) = (down.unwrap_or(0.4), years.unwrap_or(15.0));
    let price = *l.price;
    let Mortgage {
        loan,
        rate,
        pay,
        upfront,
        down,
        why,
    } = mortgage(s, price, down, years);
    if why.is_some() {
        return why;
    }
    let part = || ("v1", Value::from(round(down * 100.0)));
    if *s.cash < upfront {
        return Some(msg(
            "You need {{v0}} upfront: {{v1}}% down plus ≈10% taxes and notary.",
            &[("v0", euros(upfront).into()), part()],
        ));
    }
    let note = format!("Bought {}", l.name);
    spend(s, "Office|Property purchase", upfront, note, true);
    let months = Num(years * 12.0);
    let o = Office {
        id: s.uid("of"),
        own: true,
        value: l.price,
        paid: Some(l.price),
        loan: (loan != 0.0).then_some(OfficeLoan {
            bal: Num(loan),
            rate: Num(rate),
            pay: Num(pay),
            left: months,
            months,
            bank: None,
        }),
        ..from_listing(s, &l)
    };
    let (at, cc) = (s.offices.len(), &city(&l.city).cc);
    s.offices.push(o);
    s.office_market.retain(|x| x.id != id);
    if at == 0 {
        s.hq = s.offices[0].id.clone();
        move_in_first(s, 0);
    }
    layout(s);
    let name = || ("name", Value::from(l.name.as_str()));
    let v0 = ("v0", euros(price).into());
    let body = if loan == 0.0 {
        msg("{{v0}}, paid in cash.", &[v0])
    } else {
        msg(
            "{{v0}}: {{v1}}% down and a {{v2}} loan at {{v3}}% over {{years}} years, {{v5}} a month.",
            &[
                v0,
                part(),
                ("v2", euros(loan).into()),
                ("v3", fixed(rate * 100.0, 1).into()),
                ("years", years.into()),
                ("v5", euros(pay).into()),
            ],
        )
    };
    let head = msg("You bought {{name}}", &[name()]);
    feed(s, "good", head, body, None, None);
    let new = ensure_entity(s, cc);
    let done = msg(
        "{{name}} is the company's.{{v1}}",
        &[name(), ("v1", "".into())],
    );
    with_entity(done, new)
}
/// Renting or buying a listing, with the agent's fee when it closes.
pub fn close_deal(
    s: &mut GameState,
    id: &str,
    buying: bool,
    desks: Option<f64>,
    down: Option<f64>,
    years: Option<f64>,
) -> Reply {
    let l = s.office_market.iter().find(|x| x.id == id).cloned();
    let done = if buying {
        buy(s, id, down, years)
    } else {
        lease(s, id, desks)
    };
    let gone = !s.office_market.iter().any(|x| x.id == id);
    let Some(l) = l.filter(|_| gone) else {
        return done;
    };
    let value = match l.kind.as_str() {
        _ if buying => *l.price,
        "cowork" => *l.rent * desks.unwrap_or(*l.desks),
        _ => *l.rent,
    };
    let fee = agent_fee(s, "office", &l.city, l.via.as_deref(), buying, value);
    also(done, fee)
}

/// An agency as it is in a country: its local name, and its fixed fees at the country's pay.
struct Local {
    a: &'static Agency,
    name: String,
    flat: f64,
    retainer: f64,
}
fn agency(s: &GameState, id: &str, cc: &str) -> Option<Local> {
    let t = tables();
    let a = t.agencies.iter().find(|a| a.id == id)?;
    let names = t.agency_names.get(cc);
    let name = names.and_then(|n| n.get(id)).unwrap_or(&a.name).clone();
    let y = s.year();
    let k = pay_index(cc, y) / pay_index("ES", y);
    let money = |v: f64| {
        if v == 0.0 || cc == "ES" {
            v
        } else {
            (round((v * k) / 10.0) * 10.0).max(50.0)
        }
    };
    Some(Local {
        a,
        name,
        flat: money(a.flat),
        retainer: money(a.retainer),
    })
}
/// An agency in a country: its local name, a fixed fee when you close, what it wants upfront, and why it can't search there.
#[derive(Serialize)]
pub struct There {
    name: String,
    flat: f64,
    retainer: f64,
    why: Option<FeedMessage>,
}
pub fn there(s: &GameState, cc: &str, at: Option<&str>) -> BTreeMap<&'static str, There> {
    let all = tables().agencies.iter();
    all.filter_map(|a| {
        let ag = agency(s, &a.id, cc)?;
        let why = cant_search(s, &ag, cc, at);
        let Local {
            name,
            flat,
            retainer,
            ..
        } = ag;
        Some((
            a.id.as_str(),
            There {
                name,
                flat,
                retainer,
                why,
            },
        ))
    })
    .collect()
}
/// What the agency charges when you close.
pub fn agent_fee(
    s: &mut GameState,
    kind: &str,
    at: &str,
    via: Option<&str>,
    buying: bool,
    value: f64,
) -> Reply {
    let cc = &city(at).cc;
    let via = via.filter(|v| !v.is_empty());
    let day = *s.day;
    let bound = |b: &&Brief| {
        b.kind == kind
            && tables()
                .agencies
                .iter()
                .any(|a| a.id == b.ag && a.excl > 0.0)
            && day < *b.until
            && b.cc == *cc
            && Some(b.ag.as_str()) != via
    };
    let ex = s.briefs.iter().flatten().find(bound).map(|b| b.ag.clone());
    let ag = via.and_then(|id| agency(s, id, cc));
    let ag = ag.or_else(|| agency(s, ex.as_deref()?, cc))?;
    let share = if buying { ag.a.buy_fee } else { ag.a.rent_fee };
    let fee = if ag.flat == 0.0 {
        round(value * share)
    } else {
        ag.flat
    };
    let name = ("name", Value::from(ag.name.as_str()));
    if fee == 0.0 {
        return Some(msg(" {{name}}'s fee is paid by the landlord.", &[name]));
    }
    if kind == "home" {
        personal(s, -fee, format!("{}: agency fee", ag.name));
    } else {
        let note = format!("{}: success fee", ag.name);
        spend(s, "Office|Agent fees", fee, note, false);
    }
    let own = via.is_none() && ex.is_some();
    let own = own.then(|| {
        msg(
            " (your exclusive agreement with them covers it, though you found it yourself)",
            &[],
        )
    });
    Some(msg(
        " {{name}}'s fee: {{v1}}{{v2}}.",
        &[name, ("v1", euros(fee).into()), ("v2", or_empty(own))],
    ))
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Search {
    ag: String,
    deal: String,
    cc: String,
    city: Option<String>,
    max: Option<Num>,
    min_size: Option<Num>,
    min_cond: Option<Num>,
    w: BriefW,
}
fn cant_search(s: &GameState, ag: &Local, cc: &str, at: Option<&str>) -> Reply {
    let name = ("name", Value::from(ag.name.as_str()));
    let near =
        |ok: &dyn Fn(&str) -> bool| ok(s.home_city()) || s.offices.iter().any(|o| ok(&o.city));
    match ag.a.reach.as_str() {
        "country" if !near(&|c| city(c).cc == cc) => Some(msg(
            "{{name}} only works in countries where you live or have an office.",
            &[name],
        )),
        "city" if at.is_none_or(|at| !near(&|c| c == at)) => Some(msg(
            "{{name}} only works in a city where you live or have an office: pick one.",
            &[name],
        )),
        _ => None,
    }
}
pub fn search(s: &mut GameState, home: bool, b: Search) -> Reply {
    let kind = if home { "home" } else { "office" };
    let Some(ag) = agency(s, &b.ag, &b.cc).filter(|a| a.a.from <= s.year()) else {
        return say("That agency isn't around yet.");
    };
    let name = || ("name", Value::from(ag.name.as_str()));
    if !ag.a.kinds.iter().any(|k| k == kind) {
        let what = if home { "homes" } else { "offices" };
        return Some(msg(
            "{{name}} doesn't do {{v1}}.",
            &[name(), ("v1", what.into())],
        ));
    }
    if !home && s.company.is_none() {
        return say("Register a company first: offices are leased by the company.");
    }
    let at = b.city.as_deref().filter(|c| !c.is_empty());
    if let Some(why) = cant_search(s, &ag, &b.cc, at) {
        return Some(why);
    }
    let day = *s.day;
    let all = s.briefs.get_or_insert_default();
    let active = |x: &&Brief| x.done != Some(true) && x.kind == kind;
    let excl = |id: &str| {
        tables()
            .agencies
            .iter()
            .find(|a| a.id == id)
            .map_or(0.0, |a| a.excl)
    };
    let other = |x: &&Brief| x.ag != b.ag && excl(&x.ag) > 0.0 && day < *x.until;
    if let Some(x) = all.iter().filter(active).find(other).cloned() {
        let with = agency(s, &x.ag, &x.cc).map_or_else(String::new, |a| a.name);
        return Some(msg(
            "You signed an exclusive search with {{name}} until {{v1}} days from now.",
            &[("name", with.into()), ("v1", (*x.until - day).into())],
        ));
    }
    if all.iter().filter(active).any(|x| x.ag == b.ag) {
        return Some(msg("{{name}} is already searching for you.", &[name()]));
    }
    let money = if home { *s.savings } else { *s.cash };
    if money < ag.retainer {
        return Some(msg(
            "{{name}} wants a {{v1}} retainer upfront.",
            &[name(), ("v1", euros(ag.retainer).into())],
        ));
    }
    if ag.retainer != 0.0 {
        if home {
            let note = format!("{}: home search retainer", ag.name);
            personal(s, -ag.retainer, note);
        } else {
            let note = format!("{}: search retainer", ag.name);
            spend(s, "Office|Agent fees", ag.retainer, note, false);
        }
    }
    let days = s.rng().int(ag.a.days.0, ag.a.days.1);
    let place = at.map_or_else(|| tables().country_name(&b.cc), |c| &city(c).l);
    let new = Brief {
        id: s.uid("br"),
        kind: kind.into(),
        at: s.day,
        due: Num(day + days),
        until: Num(day + ag.a.excl.max(days + 30.0)),
        ag: b.ag,
        deal: b.deal,
        cc: b.cc.clone(),
        city: b.city.clone(),
        max: b.max,
        min_size: b.min_size,
        min_cond: b.min_cond,
        w: b.w,
        done: None,
        found: None,
    };
    s.briefs.get_or_insert_default().push(new);
    let only = (ag.a.excl > 0.0).then(|| {
        msg(
            " Exclusive for {{excl}} days.",
            &[("excl", ag.a.excl.into())],
        )
    });
    Some(msg(
        "{{name}} is searching {{where}} for you: a shortlist in about {{v2}} days.{{v3}}",
        &[
            name(),
            ("where", place.into()),
            ("v2", days.into()),
            ("v3", or_empty(only)),
        ],
    ))
}
pub fn cancel_search(s: &mut GameState, id: &str) -> Reply {
    let day = *s.day;
    let b = s.briefs.iter_mut().flatten().find(|x| x.id == id)?;
    b.done = Some(true);
    let ag = tables().agencies.iter().find(|a| a.id == b.ag);
    // the exclusive period runs out two weeks after you cancel
    let more = if ag.is_some_and(|a| a.excl > 0.0) {
        14.0
    } else {
        0.0
    };
    b.until = Num(b.until.min(day + more));
    let (id, cc) = (b.ag.clone(), b.cc.clone());
    let name = agency(s, &id, &cc).map_or_else(String::new, |a| a.name);
    Some(msg(
        "Search with {{name}} cancelled.",
        &[("name", name.into())],
    ))
}

/// More listings of a place.
pub fn browse(s: &mut GameState, cc: &str, at: Option<&str>, kind: Option<&str>) -> Reply {
    let all = &tables().cities.rows;
    let there: Vec<_> = match at.filter(|c| !c.is_empty()) {
        Some(c) => vec![city(c)],
        None => all.iter().filter(|c| c.cc == cc).collect(),
    };
    let first = there.first()?;
    let here = |l: &&OfficeListing| there.iter().any(|c| c.id == l.city) && l.agent != Some(true);
    let known = s.office_market.iter().filter(here).count();
    if known >= 4 {
        return say("Those are all the listings there right now. New ones come every week.");
    }
    let n = 4 - known;
    for _ in 0..n {
        let c = s.rng().pick(&there).map_or(&first.id, |c| &c.id);
        let l = listing(s, Some(c), kind);
        s.office_market.push(l);
    }
    let place = if there.len() == 1 {
        first.l.clone()
    } else {
        format!("{} cities", there.len())
    };
    Some(msg(
        "{{n}} listings in {{v1}}.",
        &[("n", (n as f64).into()), ("v1", place.into())],
    ))
}
/// Homes of another city join your market.
pub fn look_homes(s: &mut GameState, at: &str) -> Reply {
    tables().cities.get(at)?;
    let had = homes::cities(s).iter().any(|c| c == at);
    let look = s.home_look.get_or_insert_default();
    look.retain(|c| c != at);
    look.push(at.into());
    let extra = look.len().saturating_sub(6);
    look.drain(..extra);
    let here = |l: &HomeListing| l.city == at;
    if !had || !s.home_market.iter().flatten().any(here) {
        s.home_market.get_or_insert_default();
        for _ in 0..6 {
            let l = homes::listing(s, Some(at));
            s.home_market.get_or_insert_default().push(l);
        }
    }
    None
}

pub fn set_desks(s: &mut GameState, id: &str, n: f64) -> Reply {
    let at = find(s, id).filter(|i| s.offices[*i].kind == "cowork")?;
    let o = &s.offices[at];
    // can't give back desks someone sits at, or that a tenant rents from you
    let max = o.max_desks.map_or(12.0, |v| v.0);
    let let_out = o.sublet.as_ref().map_or(0.0, |x| *x.desks);
    let min = (desks::used(s, o).ceil() + let_out).max(1.0);
    let o = &mut s.offices[at];
    o.desks = Num(round(n).min(max).max(min));
    let all = (*o.desks == max).then(|| msg(" That's all they have.", &[]));
    Some(msg(
        "{{desks}} desks at {{name}}: {{v2}} a month.{{v3}}",
        &[
            ("desks", (*o.desks).into()),
            ("name", o.name.as_str().into()),
            ("v2", euros(*o.desks * *o.rent).into()),
            ("v3", or_empty(all)),
        ],
    ))
}
/// Works an office can have done: by square metre at 1998 prices, the days they take and the condition they leave.
pub struct Works {
    pub kind: &'static str,
    pub label: &'static str,
    per: f64,
    pub days: f64,
    pub to: f64,
}
pub const WORKS: [Works; 2] = [
    Works {
        kind: "light",
        label: "Refresh: paint, lights, furniture",
        per: 120.0,
        days: 21.0,
        to: 75.0,
    },
    Works {
        kind: "full",
        label: "Full renovation: floors, AC, acoustics",
        per: 380.0,
        days: 60.0,
        to: 95.0,
    },
];
pub fn works_cost(s: &GameState, o: &Office, w: &Works) -> f64 {
    let prices = pow(1.025, s.year_part() - 1998.0);
    round((*o.m2 * w.per * prices) / 100.0) * 100.0
}
pub fn renovate(s: &mut GameState, id: &str, kind: &str) -> Reply {
    let at = find(s, id).filter(|i| s.offices[*i].kind != "cowork");
    let Some(at) = at else {
        return say("You can't renovate a coworking space.");
    };
    let w = WORKS.iter().find(|w| w.kind == kind)?;
    let (label, days, to) = (w.label, w.days, w.to);
    let o = &s.offices[at];
    if o.reno_until.is_some_and(|d| *d != 0.0 && *s.day < *d) {
        return say("The builders are already in.");
    }
    if *o.cond >= to {
        return say("It's already in better shape than that.");
    }
    let cost = works_cost(s, o, w);
    if *s.cash < cost {
        return Some(msg("It costs {{v0}}.", &[("v0", euros(cost).into())]));
    }
    if !o.own && kind == "full" {
        return say(
            "A full renovation of a rented office needs the landlord: buy it, or settle for a refresh.",
        );
    }
    // the works take half the desks: everyone sitting there must still fit
    let let_out = o.sublet.as_ref().map_or(0.0, |x| *x.desks);
    let half = ((*o.desks - let_out) * 0.5).floor();
    let used = desks::used(s, o);
    if used > half {
        return Some(msg(
            "During the works, desks usable: {{half}}; desks needed: {{used}}. Free up {{v2}} first: move people to another office, or to hybrid or remote.",
            &[
                ("half", half.into()),
                ("used", used.into()),
                ("v2", (used - half).ceil().into()),
            ],
        ));
    }
    let note = format!("{label}: {}", o.name);
    spend(s, "Office|Renovation", cost, note, true);
    let day = *s.day;
    let o = &mut s.offices[at];
    o.reno_until = Some(Num(day + days));
    o.cond = Num(to);
    if o.own {
        o.value = Num(round(*o.value + cost * 0.7));
    }
    Some(msg(
        "Builders start tomorrow: {{days}} days with half the desks, then {{v1}}.",
        &[
            ("days", days.into()),
            ("v1", condition(to).0.to_lowercase().into()),
        ],
    ))
}

#[derive(Clone, Deserialize)]
pub struct Tenancy {
    office: String,
    who: String,
    desks: f64,
    rent: f64,
    months: f64,
    kind: Option<String>,
    flex: Option<bool>,
}
/// Other tenants asking about the office hear it's taken.
fn decline(s: &mut GameState, id: &str, why: &FeedMessage) {
    let about = |a: &Json| {
        (a["t"] == "letOffice" && a["id"] == id) || (a["t"] == "sublet" && a["office"] == id)
    };
    for f in &mut s.feed {
        let asks = f.choices.iter().flatten().any(|c| about(&c.action));
        if f.done == Some(true) || !asks {
            continue;
        }
        f.done = Some(true);
        f.expired = Some(true);
        f.read = Some(true);
        let was = f.text_msg.clone();
        let was = was.map_or_else(|| FeedText::from(f.text.clone()), FeedText::from);
        let now = msg(
            "{{message}} — Declined: {{why}}.",
            &[("message", was.into()), ("why", why.clone().into())],
        );
        f.text = render(&now);
        f.text_msg = Some(now);
    }
}
pub fn sublet(s: &mut GameState, t: Tenancy) -> Reply {
    let at = find(s, &t.office)?;
    let o = &s.offices[at];
    if let Some(x) = &o.sublet {
        return Some(msg(
            "{{name}} already has a tenant ({{who}}).",
            &[
                ("name", o.name.as_str().into()),
                ("who", x.who.as_str().into()),
            ],
        ));
    }
    if o.kind != "office" {
        return say("Coworking desks can't be sublet: the membership is yours alone.");
    }
    if t.desks < 1.0 || free(s, o) < t.desks {
        return say("You no longer have that many spare desks.");
    }
    // a tenant pays at most the city's going rate for a desk
    let most = t.desks * desk_rent(s, city(&o.city));
    let rent = t.rent.min(most).max(0.0);
    let flex = t.flex == Some(true);
    let day = *s.day;
    s.offices[at].sublet = Some(OfficeSublet {
        who: t.who.clone(),
        desks: Num(t.desks),
        rent: Num(rent),
        until: Num(day + round(t.months * 30.4)),
        whole: None,
        kind: t.kind,
        since: Some(Num(day)),
        flex: flex.then_some(true),
    });
    let who = ("who", Value::from(t.who.as_str()));
    if !flex {
        let why = msg(
            "{{who}} took the spare desks",
            &[("who", t.who.as_str().into())],
        );
        decline(s, &t.office, &why);
    }
    let more = flex.then(|| {
        msg(
            " Month to month: they leave when a long-term tenant signs, and the search goes on.",
            &[],
        )
    });
    Some(msg(
        "{{who}} moves in: +{{v1}} a month.{{v2}}",
        &[who, ("v1", euros(rent).into()), ("v2", or_empty(more))],
    ))
}
pub fn end_sublet(s: &mut GameState, id: &str) -> Reply {
    let at = find(s, id)?;
    let x = s.offices[at].sublet.clone()?;
    if x.whole != Some(true) {
        s.offices[at].sublet = None;
        return say("The tenant is out.");
    }
    let fee = *x.rent * 3.0;
    if *s.cash < fee {
        return Some(msg(
            "Breaking the lease costs {{v0}} (three months' rent).",
            &[("v0", euros(fee).into())],
        ));
    }
    let note = format!("Ended {}'s lease early", x.who);
    spend(s, "Office|Lease break", fee, note, false);
    s.offices[at].sublet = None;
    Some(msg(
        "Lease ended: {{v0}} paid to the tenant. {{name}} is yours to use again.",
        &[
            ("v0", euros(fee).into()),
            ("name", s.offices[at].name.as_str().into()),
        ],
    ))
}
/// Lets an office whole.
pub fn let_whole(
    s: &mut GameState,
    id: &str,
    who: String,
    rent: f64,
    years: f64,
    kind: Option<String>,
) -> Reply {
    let at = find(s, id)?;
    let about = |a: &Json| a["t"] == "letOffice" && a["id"] == id;
    for f in &mut s.feed {
        if f.choices.iter().flatten().any(|c| about(&c.action)) {
            f.done = Some(true);
        }
    }
    if let Some(why) = cant_let(s, &s.offices[at]) {
        return Some(why);
    }
    let day = *s.day;
    let o = &mut s.offices[at];
    o.letting = None;
    let old = o.sublet.take().filter(|x| x.flex == Some(true));
    o.sublet = Some(OfficeSublet {
        who: who.clone(),
        desks: o.desks,
        rent: Num(rent),
        until: Num(day + round(years * 365.0)),
        whole: Some(true),
        kind,
        since: Some(Num(day)),
        flex: None,
    });
    let name = o.name.clone();
    let new = || ("who", Value::from(who.as_str()));
    if let Some(x) = old {
        let head = msg("{{who}} moved out", &[("who", x.who.into())]);
        let body = msg(
            "They rented desks at {{name}} month to month while you looked for a tenant. {{who}} takes the whole office now.",
            &[("name", name.as_str().into()), new()],
        );
        feed(s, "", head, body, None, None);
    }
    let why = msg(
        "{{office}} is let whole to {{who}}",
        &[("office", name.as_str().into()), new()],
    );
    decline(s, id, &why);
    Some(msg(
        "{{who}} rents {{name}}: +{{v2}} a month for {{years}} years.",
        &[
            new(),
            ("name", name.into()),
            ("v2", euros(rent).into()),
            ("years", years.into()),
        ],
    ))
}

/// What's left of a loan after paying some of it early.
pub struct Owed<'a> {
    pub bal: &'a mut Num,
    pub rate: f64,
    pub pay: &'a mut Num,
    pub left: &'a mut Num,
}
/// The same payment for fewer months (`term`), or a lower one until the same day.
pub fn prepay(l: Owed, part: f64, fee: f64, term: bool) -> FeedMessage {
    *l.bal = Num(**l.bal - part);
    let paid = ("v0", Value::from(euros(part)));
    let cost = (fee != 0.0).then(|| msg(" ({{v0}} fee)", &[("v0", euros(fee).into())]));
    let cost = ("v1", or_empty(cost));
    if **l.bal <= 1.0 {
        return msg(
            "Mortgage paid off early. {{v0}} fee.",
            &[("v0", euros(fee).into())],
        );
    }
    if !term {
        l.pay.0 = round(annuity(**l.bal, l.rate, **l.left));
        let now = ("v2", euros(**l.pay).into());
        return msg(
            "Paid {{v0}} off{{v1}}. New payment {{v2}}/month until the same end date.",
            &[paid, cost, now],
        );
    }
    // n = −ln(1 − r·B/P) / ln(1 + r)
    let r = l.rate / 12.0;
    let n = if r == 0.0 {
        **l.bal / **l.pay
    } else {
        -ln(1.0 - (r * **l.bal) / **l.pay) / ln(1.0 + r)
    };
    let was = **l.left;
    l.left.0 = n.ceil().max(1.0);
    let left = **l.left;
    let done = if left > 12.0 {
        msg("in {{v0}} years", &[("v0", fixed(left / 12.0, 1).into())])
    } else {
        msg("in {{left}} months", &[("left", left.into())])
    };
    msg(
        "Paid {{v0}} off{{v1}}. Same {{v2}}/month, {{v3}} payments fewer: done {{v4}}.",
        &[
            paid,
            cost,
            ("v2", euros(**l.pay).into()),
            ("v3", (was - left).into()),
            ("v4", done.into()),
        ],
    )
}
/// How much is repaid early: some of it, or all.
pub fn early(bal: Num, amount: Option<f64>) -> f64 {
    round(amount.unwrap_or(*bal)).max(0.0).min(*bal)
}
pub fn pay_loan(s: &mut GameState, id: &str, amount: Option<f64>, mode: Option<&str>) -> Reply {
    let at = find(s, id);
    let owed = at.and_then(|i| Some((i, s.offices[i].loan.as_ref()?.bal)));
    let Some((at, bal)) = owed else {
        return say("No mortgage.");
    };
    let part = early(bal, amount);
    let fee = round(part * EARLY_FEE);
    if part <= 0.0 {
        return None;
    }
    if *s.cash < part + fee {
        return Some(msg(
            "You need {{v0}} in the business account (including a {{v1}} fee).",
            &[("v0", euros(part + fee).into()), ("v1", euros(fee).into())],
        ));
    }
    let name = s.offices[at].name.clone();
    let note = format!("{name}: early repayment");
    financing(s, "Office|Mortgage repaid early", -part, note);
    let note = format!("{name}: early repayment fee");
    spend(s, "Finance|Early repayment fees", fee, note, false);
    let l = s.offices[at].loan.as_mut()?;
    let owed = Owed {
        bal: &mut l.bal,
        rate: *l.rate,
        pay: &mut l.pay,
        left: &mut l.left,
    };
    let done = prepay(owed, part, fee, mode != Some("pay"));
    if *l.bal <= 1.0 {
        s.offices[at].loan = None;
    }
    Some(msg(
        "{{a}}: {{b}}",
        &[("a", name.into()), ("b", done.into())],
    ))
}

fn near(s: &GameState) -> String {
    let at = main_office(s).map(|o| o.city.as_str());
    at.unwrap_or_else(|| s.home_city()).to_owned()
}
/// A desk at the first coworking space around.
pub fn cowork(s: &mut GameState) -> Reply {
    if !s.bank {
        return say("Open a bank account first.");
    }
    let n = s.people.len() as f64;
    let mut l = listing(s, Some(&near(s)), Some("cowork"));
    l.desks = Num(l.desks.max(6.0).max(n));
    let id = l.id.clone();
    s.office_market.push(l);
    lease(s, &id, Some((n + 1.0).max(2.0)))
}
/// From coworking to an office of your own.
pub fn own_office(s: &mut GameState) -> Reply {
    if s.people.len() < 3 {
        return say("A real office makes sense from 3 people.");
    }
    let l = listing(s, Some(&near(s)), Some("office"));
    s.office_market.push(l.clone());
    let shared = s.offices.iter().filter(|o| o.kind == "cowork");
    let old: Vec<String> = shared.map(|o| o.id.clone()).collect();
    let done = lease(s, &l.id, None);
    let Some(at) = s.offices.iter().position(|o| o.name == l.name) else {
        return done;
    };
    let (new, main) = (s.offices[at].id.clone(), s.hq.clone());
    // [M120] only the coworking people move, and only as many as it has desks for
    let from = |i: &usize| old.contains(s.people[*i].office.as_ref().unwrap_or(&main));
    let mut movers: Vec<usize> = (0..s.people.len()).filter(from).collect();
    let need = |s: &GameState, i: usize| desks::need(s.people[i].mode.as_deref());
    movers.sort_by(|a, b| {
        let first = |i: &usize| !is_founder(&s.people[*i]);
        first(a)
            .cmp(&first(b))
            .then(need(s, *b).total_cmp(&need(s, *a)))
    });
    s.hq.clone_from(&new);
    let mut left = Vec::new();
    for i in movers {
        let room = free(s, &s.offices[at]);
        s.people[i].office = Some(new.clone());
        if !is_founder(&s.people[i]) && room < need(s, i) - NEARLY {
            s.people[i].mode = Some("remote".into());
            let note = "Now works remote (no desk for them yet)".into();
            log_career(s, i, "mode", note, None);
            left.push(s.people[i].name.clone());
        }
    }
    let kept = !main.is_empty() && find(s, &main).is_some() && !old.contains(&main);
    let seat = if kept { &main } else { &new };
    for p in &mut s.people {
        if p.office.as_ref().is_none_or(|o| o.is_empty()) {
            p.office = Some(seat.clone());
        }
    }
    for id in &old {
        leave(s, id);
    }
    layout(s);
    let Some(o) = find(s, &new)
        .map(|i| &s.offices[i])
        .filter(|_| !left.is_empty())
    else {
        return done;
    };
    let work = if left.len() == 1 {
        "person works"
    } else {
        "people work"
    };
    let head = msg(
        "{{length}} {{v1}} remote for now",
        &[
            ("length", (left.len() as f64).into()),
            ("v1", msg(work, &[]).into()),
        ],
    );
    let [who, more] = names(&left);
    let body = msg(
        "{{name}} has {{v1}} desks. {{v2}}{{v3}} work from home until there's room.",
        &[
            ("name", o.name.as_str().into()),
            ("v1", desks::room(s, o).into()),
            ("v2", who),
            ("v3", more),
        ],
    );
    feed(s, "", head, body, None, None);
    done
}

/// How readily a kind of client moves a deadline: small owners bend, institutions don't.
pub fn typical_bend(kind: &str, big: bool) -> f64 {
    let strict = ["council", "bank", "ministry", "newspaper", "law"];
    if big || tables().big_types.iter().any(|x| x == kind) {
        0.3
    } else if strict.iter().any(|k| kind.contains(k)) {
        0.35
    } else {
        0.62
    }
}
/// A client's own: their kind's norm, give or take their streak.
pub fn bend(c: &Client) -> f64 {
    let own = f64::from(fnv(&c.name) % 1000) / 1000.0 - 0.5;
    let usual = || (typical_bend(&c.type_, c.big) + own * 0.4).clamp(0.05, 0.95);
    c.flex.map_or_else(usual, |v| v.0)
}
/// The chance that a client gives you some more days, by their goodwill and how the job goes.
pub fn agrees(day: f64, k: &Contract, c: &Client, days: f64) -> f64 {
    let share = days / k.dl.max(5.0);
    let late = *k.dl - (day - *k.start) < 0.0;
    let z = -1.2 + 4.0 * bend(c) + (2.0 * (*c.sat - 60.0)) / 40.0 + 1.5 * (percent(k) / 100.0)
        - 3.0 * share
        - if late { 1.2 } else { 0.0 }
        - 0.9 * k.asks.map_or(0.0, |v| v.0);
    logistic(z, 1.0, 0.0)
}
/// Asks a client for more time.
pub fn more_time(s: &mut GameState, id: &str, days: f64) -> Reply {
    let at = s.contracts.iter().position(|x| x.id == id)?;
    let k = &s.contracts[at];
    let c = s.clients.get_mut(&k.client)?;
    let client = || ("client", Value::from(k.client.as_str()));
    let asks = k.asks.map_or(0.0, |v| v.0);
    if asks >= 2.0 {
        return Some(msg(
            "You've already asked {{client}} twice. Ask again and they'll start looking for someone else.",
            &[client()],
        ));
    }
    let left = *k.dl - (*s.day - *k.start);
    let late = left < 0.0;
    c.flex = Some(Num(bend(c)));
    let p = agrees(*s.day, k, c, days);
    c.flex_known = Some(true);
    let (name, title) = (k.client.clone(), k.title.clone());
    let client = || ("client", Value::from(name.as_str()));
    let title = || ("title", Value::from(title.as_str()));
    let roll = s.rng().next();
    let less = |s: &mut GameState, by: f64| {
        if let Some(c) = s.clients.get_mut(&name) {
            c.sat = Num((*c.sat - by).max(0.0));
        }
    };
    let k = &mut s.contracts[at];
    k.asks = Some(Num(asks + 1.0));
    if roll < p {
        k.dl.0 += days;
        k.ext = Some(Num(k.ext.map_or(0.0, |v| v.0) + days));
        less(s, if late { 4.0 } else { 2.0 });
        let head = msg(
            "{{client}} gave you {{days}} more days",
            &[client(), ("days", days.into())],
        );
        let body = msg(
            "{{title}}: new deadline in {{v1}} days.",
            &[title(), ("v1", (left + days).into())],
        );
        feed(s, "good", head, body, None, None);
        return Some(msg("Granted: +{{days}} days.", &[("days", days.into())]));
    }
    if roll < p + (1.0 - p) * 0.4 && days >= 4.0 {
        let half = round(days / 2.0);
        k.dl.0 += half;
        k.ext = Some(Num(k.ext.map_or(0.0, |v| v.0) + half));
        less(s, if late { 6.0 } else { 4.0 });
        let head = msg("{{client}} met you halfway", &[client()]);
        let both = || [("half", half.into()), ("days", days.into())];
        let [a, b] = both();
        let body = msg(
            "{{half}} more days for {{title}}, not {{days}}.",
            &[a, title(), b],
        );
        feed(s, "", head, body, None, None);
        return Some(msg(
            "They offer {{half}} days instead of {{days}}.",
            &both(),
        ));
    }
    less(s, if late { 12.0 } else { 7.0 });
    if late {
        reputation(s, -0.5, format!("{name} refused more time"));
    }
    let due: Value = if late {
        "now".into()
    } else {
        msg("in {{v0}} days", &[("v0", left.into())]).into()
    };
    let head = msg("{{client}} said no", &[client()]);
    let body = msg(
        "{{title}} stays due {{v1}}. They're a little less happy with you.",
        &[title(), ("v1", due)],
    );
    feed(s, "bad", head, body, None, None);
    say("They said no.")
}
