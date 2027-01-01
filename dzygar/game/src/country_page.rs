//! What the screens show about a country: its taxes, companies, labour law, permits, homes and offices, this year and how
//! it got there.
use serde::Serialize;

use crate::closing::tax_law;
use crate::data::BAND;
use crate::home_law::{HomeLaw, home_law};
use crate::homes_page::Foreign;
use crate::js::round;
use crate::leavers::noncompete_in;
use crate::life_page::{Taxes, taxes};
use crate::living::{net_monthly, pay_index};
use crate::money::exchange;
use crate::offices::{city_price, city_rent, desk_rent};
use crate::outsourcing::{entity_monthly, security_rate};
use crate::own_life::{Rules, cant_apply, citizenship, means, rules, rules_now, stays};
use crate::permits::{Open, Worker, free_to_settle, in_eea, routes, today};
use crate::registration::since;
use crate::severance::by_law;
use crate::state::{FeedMessage, GameState};
use crate::tables::{BuyPermit, BuyRule, City, Stay, tables};
use crate::unregistered::{contribution, scheme};
use crate::vacations;

/// A country in the table of them all.
#[derive(Serialize)]
pub struct Row {
    cc: &'static str,
    l: &'static str,
    /// tax on profits, in percent, and whether what's kept in the company pays nothing
    cit: f64,
    kept: bool,
    ss: f64,
    /// a regular developer: gross a month, what they cost, and what they take home
    dev: f64,
    cost: f64,
    net: f64,
    /// days to register a company, its cheapest office rent, and paid holidays by law
    setup: f64,
    rent: f64,
    vac: f64,
    eu: bool,
    /// its currency for a euro
    fx: Option<f64>,
}
fn cities(cc: &str) -> impl Iterator<Item = &'static City> {
    let cc = cc.to_owned();
    tables().cities.rows.iter().filter(move |c| c.cc == cc)
}
/// The middle of the year.
fn june(y: f64) -> f64 {
    y * 10_000.0 + 701.0
}
pub fn rows(s: &GameState) -> Vec<Row> {
    let y = s.year();
    let row = |c: &'static crate::tables::EmployerRate| {
        let dev = round(pay_index(&c.cc, y) / 10.0) * 10.0;
        let ss = security_rate(&c.cc, y);
        let rent = cities(&c.cc).map(|x| x.rent).reduce(f64::min);
        Row {
            cc: &c.cc,
            l: &c.l,
            cit: since(&c.cit, y),
            kept: c.kept.is_some_and(|from| y >= from),
            ss: ss * 100.0,
            dev,
            cost: round(dev * (1.0 + ss)),
            net: net_monthly(&c.cc, y, dev),
            setup: since(&c.setup, y),
            rent: rent.map_or(0.0, round),
            vac: vacations::by_law(&c.cc, y, 3.0),
            eu: in_eea(s, &c.cc, june(y)),
            fx: exchange(&c.cc, y),
        }
    };
    tables().employers.rows.iter().map(row).collect()
}

/// A year of a country, for the charts.
#[derive(Serialize)]
pub struct Year {
    y: f64,
    cit: f64,
    ss: f64,
    dev: f64,
    net: f64,
}
pub fn history(s: &GameState, cc: &str) -> Vec<Year> {
    let law = tax_law(cc);
    let all = 1996..=(s.year() as i64);
    all.map(|y| {
        let y = y as f64;
        let dev = pay_index(cc, y);
        Year {
            y,
            cit: since(&law.cit, y),
            ss: security_rate(cc, y) * 100.0,
            dev: round(dev),
            net: net_monthly(cc, y, dev),
        }
    })
    .collect()
}

/// What an employee's gross month leaves.
#[derive(Serialize)]
struct Pay {
    gross: f64,
    net: f64,
    ss: f64,
    tax: f64,
    rate: f64,
    own: bool,
}
#[derive(Serialize)]
struct Dismissal {
    yrs: f64,
    amt: f64,
    /// months of pay
    months: f64,
}
#[derive(Serialize)]
struct Prices {
    id: &'static str,
    l: &'static str,
    rent: f64,
    price: f64,
    desk: f64,
    pay: f64,
}
/// A permit you could ask for to live there.
#[derive(Serialize)]
struct Route {
    #[serde(flatten)]
    stay: Stay,
    /// what you can show, and why you can't ask for it now
    means: f64,
    why: Option<FeedMessage>,
}
#[derive(Serialize)]
struct Moving {
    citizen: String,
    here: bool,
    free: bool,
    /// free thanks to the EU
    eea: bool,
    routes: Vec<Route>,
}
/// Buying a home there: every rule of the day, and what it means for you, by kind of home and whether you'd live in it.
#[derive(Serialize)]
struct Buying {
    rules: Vec<&'static BuyRule>,
    flat: [Foreign; 2],
    house: [Foreign; 2],
    /// the permit you could ask for
    need: Option<&'static BuyPermit>,
}
#[derive(Serialize)]
pub struct Facts {
    cit: f64,
    kept: bool,
    ss: f64,
    pay: Vec<Pay>,
    /// what the self-employed pay a month, and the scheme
    own: Option<(f64, &'static str)>,
    /// registering a sole trader, a limited company and a corporation; days; and a subsidiary's running costs
    forms: [f64; 3],
    setup: f64,
    entity: f64,
    probation: f64,
    vac: f64,
    /// letting a regular developer go after some years
    sev: Vec<Dismissal>,
    /// the longest non-compete in months, and the part of pay it costs
    nc: (f64, f64),
    eu: bool,
    /// work permits for a senior developer from India
    permits: Vec<Open>,
    prices: Vec<Prices>,
    /// a regular developer's pay
    dev: f64,
    fx: Option<f64>,
    moving: Moving,
    buying: Option<Buying>,
    owning: HomeLaw,
}
fn moving(s: &GameState, cc: &str) -> Moving {
    let (me, day) = (citizenship(s), today(s));
    let free = free_to_settle(s, me, cc);
    let all = if free { Vec::new() } else { stays(s, cc) };
    let route = |r: Stay| Route {
        means: means(s, &r.kind),
        why: cant_apply(s, cc, &r),
        stay: r,
    };
    Moving {
        citizen: me.into(),
        here: s.home_country() == cc,
        free,
        eea: free && me != cc && in_eea(s, me, day) && in_eea(s, cc, day),
        routes: all.into_iter().map(route).collect(),
    }
}
fn buying(s: &GameState, cc: &str) -> Option<Buying> {
    let first = cities(cc).next()?;
    let mut all = rules_now(s, &first.id);
    for c in cities(cc).skip(1) {
        all.extend(rules_now(s, &c.id).into_iter().filter(|r| r.city.is_some()));
    }
    let of = |kind: &str| [true, false].map(|live| rules(s, &first.id, kind, live));
    let (flat, house) = (of("flat"), of("house"));
    let asked = |r: &Rules| r.permit.and_then(|x| x.permit.as_ref());
    Some(Buying {
        rules: all,
        need: (!house[1].pending)
            .then(|| asked(&house[1]).or_else(|| asked(&house[0])))
            .flatten(),
        flat: flat.each_ref().map(Foreign::from),
        house: house.each_ref().map(Foreign::from),
    })
}
pub fn facts(s: &GameState, cc: &str) -> Facts {
    let (y, law) = (s.year(), tax_law(cc));
    let dev = pay_index(cc, y);
    let pay = [0.5, 1.0, 2.0].map(|k| {
        let gross = round(dev * k / 50.0) * 50.0;
        let Taxes {
            ss,
            tax,
            levy,
            net,
            rate,
            own,
        } = taxes(cc, y, gross * 12.0);
        Pay {
            gross,
            net: round(net / 12.0),
            ss: round(ss / 12.0),
            tax: round((tax + levy) / 12.0),
            rate,
            own,
        }
    });
    let best = cities(cc).map(|c| c.pay).fold(0.0, f64::max);
    let mut prices: Vec<Prices> = cities(cc)
        .map(|c| Prices {
            id: &c.id,
            l: &c.l,
            rent: round(city_rent(s, c) * 10.0) / 10.0,
            price: round(city_price(s, c) / 10.0) * 10.0,
            desk: desk_rent(s, c),
            pay: round(dev * c.pay / best),
        })
        .collect();
    prices.sort_by(|a, b| b.rent.total_cmp(&a.rent));
    let senior = Worker {
        cc: "IN",
        role: "backend",
        salary: round(dev * BAND[2] / BAND[1]),
        tenure: 0.0,
    };
    let own = scheme(cc, y).filter(|_| cc != "ES");
    Facts {
        cit: since(&law.cit, y),
        kept: law.kept.is_some_and(|from| y >= from),
        ss: security_rate(cc, y) * 100.0,
        pay: pay.into(),
        own: own.map(|(x, _)| (contribution(cc, y, dev), x.name.as_str())),
        forms: [0, 1, 2].map(|i| crate::registration::fee(i, cc, y)),
        setup: since(&law.setup, y),
        entity: entity_monthly(cc),
        probation: crate::careers::probation_in(cc),
        vac: vacations::by_law(cc, y, 3.0),
        sev: [1.0, 3.0, 10.0]
            .map(|yrs| {
                let amt = by_law(s, cc, dev, yrs, false).amt;
                Dismissal {
                    yrs,
                    amt,
                    months: amt / dev,
                }
            })
            .into(),
        nc: noncompete_in(cc).map_or((0.0, 0.0), |l| (l.max, l.pay)),
        eu: in_eea(s, cc, june(y)),
        permits: if cc == "IN" {
            Vec::new()
        } else {
            routes(s, &senior, cc, y)
        },
        prices,
        dev: round(dev / 10.0) * 10.0,
        fx: exchange(cc, y),
        moving: moving(s, cc),
        buying: buying(s, cc),
        owning: home_law(cc, y),
    }
}
