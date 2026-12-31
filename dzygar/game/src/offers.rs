//! New client work: how many offers arrive, who sends them and on what terms (`offerMarket` in
//! `src/engine/contracts.ts`).
use serde::Serialize;

use crate::clients::{city_price, day_rate, weekend};
use crate::contracts::profile;
use crate::feed::{feed, msg};
use crate::js::{euros, exp, ln, pow, round};
use crate::json::Num;
use crate::money::{demand, reputation};
use crate::state::{Client, GameState, Offer};
use crate::tables::{Gig, tables};

/// ADBUDG (Little 1970): what effort brings, from nothing to a ceiling.
pub fn adbudg(x: f64, least: f64, most: f64, shape: f64, half: f64) -> f64 {
    let effort = pow(x.max(0.0), shape);
    least + ((most - least) * effort) / (half + effort)
}

/// A client: its type and name.
type Named = (String, String);
fn known(s: &GameState, name: &str) -> bool {
    s.clients.contains_key(name) || s.offers.iter().any(|o| o.client == name)
}
fn pick(s: &mut GameState, all: &[(&str, &str)]) -> Named {
    let i = s.rng().index(all.len());
    (all[i].0.to_owned(), all[i].1.to_owned())
}
/// The clients of the country the company is run from.
fn around(s: &GameState, big: bool) -> Vec<(&'static str, &'static str)> {
    let firms = &tables().firms;
    let cc = s.head_country();
    let Some(local) = firms.local.iter().find(|x| x.cc == cc) else {
        let all = if big { &firms.big } else { &firms.small };
        return all.iter().map(|(t, n)| (t.as_str(), n.as_str())).collect();
    };
    let all = if big { &local.big } else { &local.small };
    let of = |(t, names): &'static (String, Vec<String>)| {
        names.iter().map(move |n| (t.as_str(), n.as_str()))
    };
    all.iter().flat_map(of).collect()
}
/// A client nobody has heard of yet.
fn new_client(s: &mut GameState) -> Named {
    let all = around(s, false);
    if s.head_country() != "ES" {
        let fresh: Vec<_> = all.iter().copied().filter(|(_, n)| !known(s, n)).collect();
        return pick(s, if fresh.is_empty() { &all } else { &fresh });
    }
    let f = &tables().firms;
    for _ in 0..20 {
        let r = &mut s.rng();
        let kind = r.index(8);
        let mut one = |list: &'static [String]| list[r.index(list.len())].as_str();
        let (kind, name) = match kind {
            0 => ("café", format!("Café {}", one(&f.place))),
            1 => (
                "law firm",
                format!("{} & {} Advocats", one(&f.last), one(&f.last)),
            ),
            2 => ("bakery", format!("Forn {}", one(&f.first))),
            3 => ("architect", format!("{} Arquitectes", one(&f.last))),
            4 => ("shop", format!("Botiga {}", one(&f.first))),
            5 => ("consultancy", format!("{} Consulting", one(&f.last))),
            6 => ("hotel", format!("Hotel {}", one(&f.place))),
            _ => ("accountant", format!("Gestoria {}", one(&f.last))),
        };
        if !known(s, &name) {
            return (kind.into(), name);
        }
    }
    pick(s, &all)
}
/// How likely a client you know is to call again.
fn returns(day: f64, c: &Client) -> f64 {
    (1.0 + ln(1.0 + *c.gigs))
        * pow(*c.sat / 100.0, 2.0)
        * if day < *c.courted { 3.0 } else { 1.0 }
        * if day - *c.last < 21.0 { 0.15 } else { 1.0 }
        * if day - *c.last_offer < 14.0 { 0.2 } else { 1.0 }
}
/// Who calls: a client you know, or a new one.
pub fn client(s: &mut GameState, big: bool) -> Named {
    let day = *s.day;
    let back = |(_, c): &(&String, &Client)| c.big == big && c.sued != Some(true);
    let all: Vec<_> = s.clients.iter().filter(back).collect();
    let weights: Vec<f64> = all.iter().map(|(_, c)| returns(day, c)).collect();
    let names: Vec<Named> = all
        .iter()
        .map(|(n, c)| (c.type_.clone(), (*n).clone()))
        .collect();
    let sum = weights.iter().fold(0.0, |a, w| a + w);
    if !names.is_empty() && s.rng().chance((sum / (sum + 8.0)).min(0.35)) {
        let i = s.rng().weighted(&weights);
        return names[i].clone();
    }
    let all = around(s, big);
    let fresh: Vec<_> = all.iter().copied().filter(|(_, n)| !known(s, n)).collect();
    if big {
        return pick(s, if fresh.is_empty() { &all } else { &fresh });
    }
    if !fresh.is_empty() && s.rng().chance(0.6) {
        return pick(s, &fresh);
    }
    new_client(s)
}

/// The technology a job asks for, among those of its time.
fn technology(s: &mut GameState, k: &Gig, y: f64) -> Option<String> {
    let kind = k.tech.as_deref().filter(|t| !t.is_empty())?;
    let all: Vec<&str> = if kind == "lang" {
        let all = tables().languages.iter().filter(|(_, from)| *from <= y);
        all.map(|(l, _)| l.as_str()).collect()
    } else {
        let all = tables().stacks.iter().filter(|x| x.g == kind);
        let all = all.filter(|x| x.v != "none" && x.yr <= y);
        all.map(|x| x.skill.as_str()).collect()
    };
    if all.is_empty() {
        return None;
    }
    let i = s.rng().index(all.len());
    Some(all[i].to_owned())
}

/// A new offer, from a client in particular or whoever calls.
pub fn offer(s: &mut GameState, project: bool, from: Option<&str>) -> Option<Offer> {
    let y = s.year();
    let gigs = &tables().gigs;
    let all = if project { &gigs.project } else { &gigs.gig };
    let rep = *s.rep;
    let need = |k: &Gig| if project { k.rep * 0.5 } else { k.rep };
    let open = |k: &&Gig| y >= k.from && y < k.to && rep >= need(k);
    let list: Vec<&Gig> = all.iter().filter(open).collect();
    if list.is_empty() {
        return None;
    }
    // [M14] alone, clients mostly come with work you can do
    let alone = !project && s.people.len() == 1;
    let me = s.founder().map_or(0.0, |i| {
        s.people[i].sk.iter().fold(f64::MIN, |a, v| a.max(v.0))
    });
    let weight = |k: &&Gig| {
        k.w * if !alone || me >= k.need * 0.9 {
            1.0
        } else {
            0.25
        }
    };
    let weights: Vec<f64> = list.iter().map(weight).collect();
    let k = list[s.rng().weighted(&weights)];
    let known = from.and_then(|n| s.clients.get(n));
    let big = project || known.is_some_and(|c| c.big);
    let (kind, name) = match known {
        Some(c) => (c.type_.clone(), c.name.clone()),
        None => client(s, big),
    };
    let habits = profile(s, &name);
    let d = round(s.rng().lognormal((k.d.0 + k.d.1) / 2.0, 0.25)).clamp(k.d.0, k.d.1);
    let mood = s.clients.get(&name).map(|c| *c.sat);
    let loyal = mood.map_or(1.0, |v| 1.0 + (v - 60.0) / 200.0);
    let markup = if project { 1.35 } else { 1.0 };
    // half the work is priced locally, half on the Spanish market
    let place = 0.5 + 0.5 * city_price(s.home_city());
    let hard = 1.0 + (k.need - 20.0) / 80.0;
    let pay = day_rate(y) * place * d * hard * markup * s.rng().lognormal(1.0, 0.2) * loyal;
    let pay = round(pay / 10.0) * 10.0;
    let dep = if habits.deposit == 2 {
        0.0
    } else {
        let more = if pay > 1_500.0 { 1.5 } else { 1.0 };
        let odds = if habits.deposit == 0 {
            [1.0, 2.0, 3.0]
        } else {
            [6.0, 3.0, 1.5]
        };
        let i = s.rng().weighted(&[odds[0], odds[1] * more, odds[2] * more]);
        [0.0, 0.25, 0.5][i]
    };
    let odds = match habits.terms {
        2 => [6.0, 3.0, 1.0, 0.2],
        0 => [0.5, 2.0, 4.0, 2.5],
        _ if tables().big_types.contains(&kind) => [0.5, 2.0, 4.0, 2.5],
        _ => [5.0, 3.0, 2.0, 0.5],
    };
    let net = [0.0, 15.0, 30.0, 60.0][s.rng().weighted(&odds)];
    let day = s.day;
    if let Some(c) = s.clients.get_mut(&name) {
        c.last_offer = day;
    }
    let id = s.uid("o");
    let title = match s.rng().index(k.alt.len() + 1) {
        0 => format!("{} {name}{}", k.t, k.tail),
        i => k.alt[i - 1].replacen("{c}", &name, 1),
    };
    let tech = technology(s, k, y);
    let premium = [0.03, 0.15, 0.3][usize::from(habits.price)];
    let top = pay * exp(s.rng().gauss(premium, 0.06));
    let top = top * mood.map_or(1.0, |v| 1.0 + (v - 60.0) / 300.0);
    let calm = [0.1, 0.45, 0.85][usize::from(habits.patience)];
    let patience = (calm + s.rng().gauss(0.0, 0.1)).clamp(0.0, 1.0);
    let expires = *day + 7.0 + s.rng().int(0.0, 7.0) + if project { 10.0 } else { 0.0 };
    let crew = if project { 3.0 } else { 1.0 };
    let slack = [1.25, 1.6, 2.1][usize::from(habits.patience)];
    let easy = if k.need <= 2.0 { 2.5 } else { 1.0 };
    Some(Offer {
        id,
        key: format!("{}|{name}", k.t),
        client: name,
        ctype: kind,
        big,
        kind: if project { "project" } else { "gig" }.into(),
        title,
        desc: k.desc.clone(),
        d: Num(d),
        need: Num(k.need),
        tech,
        mix: k.mix.iter().map(|(t, v)| (t.clone(), Num(*v))).collect(),
        pay: Num(pay),
        res: Num(top),
        patience: Num(patience),
        exp: Num(expires),
        dl: Num(((d / crew) * 1.2 * slack * easy).ceil() + 2.0),
        dep: Num(dep),
        net: Num(net),
        rep: Num(k.rep),
        arr: day,
        ..Offer::default()
    })
}

/// How many offers come on a weekday: small jobs, projects, and what finding clients multiplies the small ones by.
#[derive(Serialize)]
pub struct Arrivals {
    gigs: f64,
    projects: f64,
    effort: f64,
}
pub fn arrivals(s: &GameState) -> Arrivals {
    let (day, busy) = (*s.day, *s.today.bizdev);
    let mood = demand(s.year());
    let effort = 1.0 + adbudg(busy, 0.0, 1.5, 1.2, 0.6);
    let employed = s.employment.is_some();
    Arrivals {
        gigs: if employed {
            0.0
        } else {
            mood * (0.3 + *s.rep / 100.0).min(0.9)
                * if *s.prospect_until > day { 3.0 } else { 1.0 }
                * effort
        },
        projects: if s.company.is_none() || s.people.len() < 3 || employed {
            0.0
        } else {
            mood * (0.015 + adbudg(busy, 0.0, 0.25, 1.3, 1.0) + *s.rep / 4_000.0)
        },
        effort,
    }
}
/// Today's new offers, and what brand marketing does for the company's name.
pub fn offers(s: &mut GameState) {
    let day = *s.day;
    s.offers.retain(|o| *o.exp > day);
    let part = if weekend(s) { 0.1 } else { 1.0 };
    let gigs = arrivals(s).gigs;
    let count = |s: &GameState, kind: &str| s.offers.iter().filter(|o| o.kind == kind).count();
    let mut k = s.rng().poisson(gigs * part);
    while k > 0.0 && count(s, "gig") < 6 {
        let o = offer(s, false, None);
        s.offers.extend(o);
        k -= 1.0;
    }
    let projects = arrivals(s).projects;
    let mut k = s.rng().poisson(projects * part);
    while k > 0.0 && count(s, "project") < 3 {
        k -= 1.0;
        let Some(o) = offer(s, true, None) else {
            continue;
        };
        let head = msg(
            "{{client}} sent a request for proposal",
            &[("client", o.client.clone().into())],
        );
        let body = msg(
            "{{title}}: about {{d}} person-days, {{v2}}. See Client work.",
            &[
                ("title", o.title.clone().into()),
                ("d", o.d.0.into()),
                ("v2", euros(*o.pay).into()),
            ],
        );
        s.offers.push(o);
        feed(s, "", head, body, None, None);
    }
    let brand = *s.today.brand;
    if brand > 0.0 {
        let gain = 0.04 * brand * (1.0 - *s.rep / 120.0);
        reputation(s, gain, "Brand marketing".into());
    }
}
