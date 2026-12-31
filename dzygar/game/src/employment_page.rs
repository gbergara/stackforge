//! What the screens show about how people are employed: your companies abroad, everyone's contract and its risks, and the
//! companies that employ people for you.
use std::collections::{BTreeMap, BTreeSet};

use serde::Serialize;

use crate::crew::is_founder;
use crate::employment::{
    Contract, RISKY, can_open, exposure, known_entities, setup_cost, setup_days, strictness,
};
use crate::feed::{Value, msg};
use crate::hiring::{covers, fee, invoice_rate, refused};
use crate::hr::legal;
use crate::js::{euros, round};
use crate::outsourcing::{
    employer_security, entity_monthly, security_for, security_rate, ukrainian_minimum,
};
use crate::severance::{employment_country, engaged, has_entity, has_or_awaits};
use crate::state::{FeedMessage, GameState, Person};
use crate::tables::{Provider, tables};

/// A company of yours in a country, its own or one you bought.
#[derive(Serialize)]
struct Entity {
    cc: String,
    kind: String,
    ready: f64,
    /// the company you bought it with
    acq: Option<String>,
    /// your employees there, and what it costs to keep
    staff: usize,
    upkeep: Option<f64>,
}
fn entities(s: &GameState) -> Vec<Entity> {
    let own = s.entities.clone().unwrap_or_else(|| known_entities(s));
    let staff = |cc: &str| {
        let here = |p: &&Person| {
            !is_founder(p) && engaged(s, p) == "employee" && employment_country(s, p) == cc
        };
        s.people.iter().filter(here).count()
    };
    let mut all: Vec<Entity> = own
        .into_iter()
        .map(|e| Entity {
            staff: staff(&e.cc),
            upkeep: (e.kind != "hq").then(|| entity_monthly(&e.cc)),
            acq: None,
            ready: *e.ready,
            kind: e.kind,
            cc: e.cc,
        })
        .collect();
    // a company you bought is a registered company in its own country
    for x in s.subs.iter().flatten() {
        let Some(cc) = x.cc.as_ref().filter(|cc| !cc.is_empty()) else {
            continue;
        };
        if !all.iter().any(|e| e.cc == *cc) {
            all.push(Entity {
                staff: staff(cc),
                upkeep: None,
                acq: Some(x.name.clone()),
                ready: *x.ready.unwrap_or(x.since),
                kind: "sub".into(),
                cc: cc.clone(),
            });
        }
    }
    all
}

/// Someone's contract.
#[derive(Serialize)]
struct Row {
    eng: String,
    /// the country whose labour law applies, and where a new contract would be
    cc: String,
    at: String,
    /// what you pay in social security, as a part of their pay, and what they cost a month
    rate: f64,
    cost: f64,
    /// chance a year of being taken for an employee, whether that is a lot, why, and what it would cost
    risk: f64,
    risky: bool,
    why: Vec<FeedMessage>,
    exposure: f64,
}
fn row(s: &GameState, p: &Person) -> Row {
    let eng = engaged(s, p);
    let contract = Contract::new(s, p);
    let risk = contract.as_ref().map_or(0.0, Contract::risk);
    let rate = employer_security(s, p);
    let by = tables()
        .providers
        .iter()
        .find(|x| eng == "eor" && Some(&x.id) == p.eor.as_ref());
    Row {
        eng: eng.into(),
        cc: employment_country(s, p).into(),
        at: if p.mode.as_deref() == Some("remote") {
            p.cc.clone()
        } else {
            employment_country(s, p).into()
        },
        rate,
        cost: round(*p.salary * (1.0 + rate) + by.map_or(0.0, |x| fee(s, x))),
        risk,
        risky: !is_founder(p) && risk >= RISKY,
        why: contract.as_ref().map(Contract::why).unwrap_or_default(),
        exposure: if contract.is_some() {
            exposure(s, p)
        } else {
            0.0
        },
    }
}
/// A company that employs people for you: how many, for how much a head, and in how many countries.
#[derive(Serialize)]
struct Service {
    id: &'static str,
    on: bool,
    heads: usize,
    fee: f64,
    countries: usize,
}
/// Contracts you can offer in a country.
#[derive(Serialize)]
struct Offered {
    /// your own company can employ people there
    own: bool,
    by: Vec<&'static str>,
    /// what a contractor asks for the same pay
    contractor: f64,
}
#[derive(Serialize)]
pub struct Page {
    entities: Vec<Entity>,
    staff: BTreeMap<String, Row>,
    services: Vec<Service>,
    offered: BTreeMap<String, Offered>,
    /// someone in Legal or People can handle contracts, and how much of the legal work is covered
    handled: bool,
    legal: f64,
    /// Ukraine's minimum wage a month, in euros: what Diia City's contribution goes by
    #[serde(rename = "minimumUA")]
    minimum: f64,
}
fn open_in(s: &GameState, cc: &str) -> impl Iterator<Item = &'static Provider> {
    let (y, cc) = (s.year(), cc.to_owned());
    tables().providers.iter().filter(move |p| covers(p, &cc, y))
}
pub fn page(s: &GameState) -> Page {
    let staff: BTreeMap<String, Row> = s.people.iter().map(|p| (p.id.clone(), row(s, p))).collect();
    let y = s.year();
    let countries: BTreeSet<&str> = tables().cities.rows.iter().map(|c| c.cc.as_str()).collect();
    let services = tables().providers.iter().map(|x| {
        let ours = |p: &&Person| p.eor.as_ref() == Some(&x.id) && engaged(s, p) == "eor";
        Service {
            id: &x.id,
            on: x.from <= y,
            heads: s.people.iter().filter(ours).count(),
            fee: fee(s, x),
            countries: countries.iter().filter(|cc| covers(x, cc, y)).count(),
        }
    });
    let places: BTreeSet<&String> = staff.values().map(|r| &r.at).collect();
    let offered = places.into_iter().map(|cc| {
        let now = Offered {
            own: has_entity(s, cc),
            by: open_in(s, cc).map(|x| x.id.as_str()).collect(),
            contractor: invoice_rate("contractor", cc, y),
        };
        (cc.clone(), now)
    });
    Page {
        entities: entities(s),
        services: services.collect(),
        offered: offered.collect(),
        handled: s
            .people
            .iter()
            .any(|p| p.role == "recruiter" || p.role == "lawyer"),
        legal: legal(s),
        minimum: ukrainian_minimum(s),
        staff,
    }
}

/// Employing people in a country: a company of your own, or someone else's.
#[derive(Serialize)]
pub struct Abroad {
    /// you have a company there, or one on its way; or could register one
    have: bool,
    open: bool,
    cost: f64,
    days: f64,
    upkeep: f64,
    /// employers' social security, as a part of pay
    security: f64,
    probation: f64,
    strict: f64,
    /// what the law's inspectors are like
    called: FeedMessage,
    by: Vec<&'static str>,
    /// what registering each legal form costs: a sole trader, a limited company, a corporation
    forms: [f64; 3],
}
pub fn abroad(s: &GameState, cc: &str) -> Abroad {
    let y = s.year();
    let strict = strictness(cc, y);
    Abroad {
        have: has_or_awaits(s, cc),
        open: can_open(s, cc),
        cost: setup_cost(s, cc),
        days: setup_days(s, cc),
        upkeep: entity_monthly(cc),
        security: security_for(s, cc, 0.0),
        probation: crate::careers::probation_in(cc),
        strict,
        called: called(strict),
        forms: [0, 1, 2].map(|i| crate::registration::fee(i, cc, y)),
        by: open_in(s, cc).map(|x| x.id.as_str()).collect(),
    }
}
fn called(strict: f64) -> FeedMessage {
    let key = match strict {
        0.7.. => "strict",
        0.45.. => "fairly strict",
        _ => "relaxed",
    };
    msg(key, &[])
}

/// A legal way to take someone on, with its monthly cost.
#[derive(Serialize)]
pub struct Way {
    eng: &'static str,
    ok: bool,
    why: Option<FeedMessage>,
    cost: f64,
    provider: Option<&'static str>,
    note: FeedMessage,
}
pub fn ways(s: &GameState, cc: &str, mode: &str, pay: f64, office: Option<&str>) -> Vec<Way> {
    let y = s.year();
    let at = if mode == "remote" {
        cc
    } else {
        office.unwrap_or_else(|| s.head_country())
    };
    let place = || ("v1", Value::from(tables().country_name(at)));
    let (security, strict) = (security_rate(at, y), strictness(at, y));
    let best = open_in(s, at).min_by(|a, b| fee(s, a).total_cmp(&fee(s, b)));
    let invoice = |kind: &str| round(pay * invoice_rate(kind, at, y));
    let office_work = (mode != "remote").then(|| {
        msg(
            "Working in your office like staff: high risk of being ruled a disguised employee. ",
            &[],
        )
    });
    let way = |eng, cost, provider, note| {
        let why = refused(s, eng, at);
        Way {
            eng,
            ok: why.is_none(),
            why: why.filter(|w| !w.key.is_empty()),
            cost,
            provider,
            note,
        }
    };
    vec![
        way(
            "employee",
            round(pay * (1.0 + security)),
            None,
            msg(
                "Employed by your {{v0}} company: {{v1}}% employer social security, {{v2}}-month probation, local notice and severance.",
                &[
                    ("v0", tables().country_name(at).into()),
                    ("v1", round(security * 100.0).into()),
                    ("v2", crate::careers::probation_in(at).into()),
                ],
            ),
        ),
        way(
            "eor",
            best.map_or(0.0, |x| round(pay * (1.0 + security) + fee(s, x))),
            best.map(|x| x.id.as_str()),
            best.map_or_else(
                || msg("", &[]),
                |x| {
                    msg(
                        "{{name}} employs them under {{v1}} law for {{v2}}/month on top of pay and social security. No legal risk for you.",
                        &[
                            ("name", x.name.as_str().into()),
                            place(),
                            ("v2", euros(fee(s, x)).into()),
                        ],
                    )
                },
            ),
        ),
        way(
            "contractor",
            invoice("contractor"),
            None,
            msg(
                "They invoice you; no social security, a month's notice, no severance. {{v0}}{{v1}} is {{v2}} about disguised employment.",
                &[
                    ("v0", office_work.map_or_else(|| "".into(), Value::from)),
                    place(),
                    ("v2", called(strict).into()),
                ],
            ),
        ),
        way(
            "freelance",
            invoice("freelance"),
            None,
            msg(
                "A fixed six-month contract (renewable): low legal risk while it stays short, but they leave when it ends unless you renew.",
                &[],
            ),
        ),
    ]
}
