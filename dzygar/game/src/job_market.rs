//! What the screens show about pay and hiring: what jobs pay where, now and soon, what a hire costs, and what a
//! candidate would say.
use std::collections::HashMap;

use serde::{Deserialize, Serialize};

use crate::applicants::{hiring_manager, letters, skill_bar};
use crate::crew::is_founder;
use crate::fatigue::work_country;
use crate::feed::msg;
use crate::hiring::{blocked, country, market};
use crate::js::round;
use crate::json::Num;
use crate::living::{Place, role_pay};
use crate::offices::name;
use crate::outsourcing::security_rate;
use crate::payreview::{band, manages, percentile};
use crate::state::{FeedMessage, GameState, JobPost, Office};
use crate::tables::tables;
use crate::wages::{Heat, Outlook, mood, outlook};

/// Where someone's pay is in what the market pays for their job.
#[derive(Serialize)]
struct Paid {
    id: String,
    med: f64,
    /// share of the market they earn more than
    pc: f64,
    /// 10th, 25th, 50th, 75th and 90th percentiles
    band: [f64; 5],
    /// the raise that takes them to the median, in percent
    need: f64,
}
#[derive(Serialize)]
struct Country {
    cc: String,
    /// a year from now
    next: Outlook,
    heat: Heat,
}
impl Country {
    fn new(s: &GameState, cc: &str) -> Self {
        Self {
            cc: cc.to_owned(),
            next: outlook(s, cc, 12.0),
            heat: mood(s, cc),
        }
    }
}
/// Everyone's pay against the market, and where the markets they work in are heading.
#[derive(Serialize)]
pub struct Pay {
    rows: Vec<Paid>,
    places: Vec<Country>,
}
pub fn pay(s: &GameState) -> Pay {
    let mut places: Vec<Country> = Vec::new();
    let mut rows = Vec::new();
    for p in s.people.iter().filter(|p| !is_founder(p)) {
        let med = s.local_market(p, *p.level);
        let cc = work_country(s, p);
        if places.iter().all(|x| x.cc != cc) {
            places.push(Country::new(s, cc));
        }
        rows.push(Paid {
            id: p.id.clone(),
            med,
            pc: percentile(p, med),
            band: band(med, *p.level, manages(p)),
            need: ((med / *p.salary - 1.0) * 100.0).ceil(),
        });
    }
    Pay { rows, places }
}

/// What a job pays: the median and the middle half.
#[derive(Serialize)]
struct Range {
    median: f64,
    p25: f64,
    p75: f64,
}
impl Range {
    fn new(median: f64, level: f64) -> Self {
        let b = band(median, level, false);
        Self {
            median,
            p25: b[1],
            p75: b[3],
        }
    }
}
#[derive(Serialize)]
struct Market {
    #[serde(flatten)]
    place: Country,
    #[serde(flatten)]
    pay: Range,
    /// the median a year ago
    ago: Option<f64>,
}
#[derive(Serialize)]
struct RolePay {
    role: String,
    #[serde(flatten)]
    pay: Range,
}
#[derive(Serialize)]
struct Line {
    cc: String,
    past: Vec<f64>,
    /// month by month, from now to a year ahead
    next: Vec<Outlook>,
}
/// What a job pays in every country, how it got there and where it goes.
#[derive(Serialize)]
pub struct Markets {
    countries: Vec<Market>,
    /// every role in the first country shown
    roles: Vec<RolePay>,
    /// the days of the history
    days: Vec<Num>,
    lines: Vec<Line>,
}
pub fn markets(s: &GameState, role: &str, level: f64, from: f64, shown: &[String]) -> Markets {
    let history = s.wages.iter().flat_map(|w| &w.h);
    let year_ago = (*s.day > 365.0 && history.clone().next().is_some()).then(|| *s.day - 365.0);
    let mut days: Vec<Num> = history.map(|e| e.d).filter(|d| **d >= from).collect();
    days.push(s.day);
    let on = |day: f64, cc: &str| s.market_on(day, Place::Country(cc), role, level, false);
    let country = |cc: &String| Market {
        place: Country::new(s, cc),
        pay: Range::new(on(*s.day, cc), level),
        ago: year_ago.map(|d| on(d, cc)),
    };
    let line = |cc: &String| {
        let now = on(*s.day, cc);
        let ahead = |m| {
            let x = outlook(s, cc, f64::from(m));
            Outlook {
                mid: now * x.mid,
                lo: now * x.lo,
                hi: now * x.hi,
            }
        };
        Line {
            cc: cc.clone(),
            past: days.iter().map(|d| on(**d, cc)).collect(),
            next: (0..=12).map(ahead).collect(),
        }
    };
    let first = Place::Country(shown.first().map_or("ES", String::as_str));
    let role = |id: &String| {
        let median = s.market_exact(first, id, level, false);
        RolePay {
            role: id.clone(),
            pay: Range::new(median, level),
        }
    };
    let t = tables();
    Markets {
        countries: t.wages.rows.iter().map(|c| country(&c.cc)).collect(),
        roles: t.roles.rows.iter().map(|r| role(&r.id)).collect(),
        lines: shown.iter().map(line).collect(),
        days,
    }
}

/// A month of someone new in a country.
#[derive(Serialize)]
pub struct HireCost {
    cc: String,
    pay: f64,
    /// the employer's social security, as a part of the pay
    ss: f64,
    total: f64,
    how: FeedMessage,
    heat: Heat,
}
/// The cheapest country first: your employees where you have an office, or contractors who work from home.
pub fn hire_costs(s: &GameState, role: &str, level: f64) -> Vec<HireCost> {
    let (t, home, y) = (tables(), s.home_country(), s.year());
    let cost = |cc: &String| {
        let here = |o: &&Office| t.city_country(&o.city) == cc;
        let office = s.offices.iter().find(here);
        let place = office.map_or(Place::Country(cc), |o| Place::City(&o.city));
        let pay = s.market_role(place, role, level, false);
        let employed = office.is_some() || cc == home;
        let ss = if employed { security_rate(cc, y) } else { 0.0 };
        HireCost {
            cc: cc.clone(),
            pay,
            ss,
            total: round(pay * (1.0 + ss)),
            how: match office {
                Some(o) => msg("employee at {{n}}", &[("n", name(o).into())]),
                None if cc == home && s.offices.is_empty() => msg("employee", &[]),
                None => msg("remote contractor", &[]),
            },
            heat: mood(s, cc),
        }
    };
    let mut all: Vec<_> = t.wages.rows.iter().map(|c| cost(&c.cc)).collect();
    all.sort_by(|a, b| a.total.total_cmp(&b.total));
    all
}

/// A post as it is being written.
#[derive(Deserialize)]
pub struct Draft {
    role: String,
    lvl: Num,
    remote: String,
    from: Option<String>,
    office: Option<String>,
    mgr: Option<bool>,
}
/// What a post would pay at the market's median, where it hires, and the skill it asks for.
#[derive(Serialize)]
pub struct Terms {
    pay: f64,
    cc: String,
    bar: f64,
}
pub fn terms(s: &GameState, d: Draft) -> Terms {
    let j = JobPost {
        role: d.role,
        lvl: d.lvl,
        remote: d.remote,
        from: d.from,
        office: d.office,
        mgr: d.mgr,
        ..JobPost::default()
    };
    Terms {
        pay: market(s, &j, &j.remote, j.from.as_deref()),
        cc: country(s, &j).to_owned(),
        bar: skill_bar(&j),
    }
}
/// Whether you can hire, and who does it for you.
#[derive(Serialize)]
pub struct Hiring {
    /// why not, on-site and remotely
    onsite: Option<FeedMessage>,
    remote: Option<FeedMessage>,
    /// who decides on each post, where it isn't you
    deciders: HashMap<String, String>,
    /// how many people write to you a weekday, for a job and for an internship
    letters: [f64; 2],
}
pub fn hiring(s: &GameState) -> Hiring {
    let decider = |j: &JobPost| Some((j.id.clone(), s.people[hiring_manager(s, j)?].id.clone()));
    Hiring {
        onsite: blocked(s, "onsite"),
        remote: blocked(s, "remote"),
        deciders: s.jobs.iter().filter_map(decider).collect(),
        letters: letters(s),
    }
}

/// What each role earns against a back-end developer in a year.
pub fn role_pays(y: f64) -> Vec<(&'static str, f64)> {
    let all = tables().roles.rows.iter();
    all.map(|r| (r.id.as_str(), role_pay(&r.id, y))).collect()
}
/// What someone's job paid at a level on some days, for the chart of their career.
pub fn past_pay(s: &GameState, id: &str, at: &[(Num, Num)]) -> Vec<f64> {
    let Some(p) = s.people.iter().find(|p| p.id == id) else {
        return Vec::new();
    };
    let on = |(day, level): &(Num, Num)| {
        let manages = p.track == "mgr" && **level >= 3.0;
        let v = s.market_on(**day, s.pay_place(p), &p.role, **level, manages);
        round(v / 50.0) * 50.0
    };
    at.iter().map(on).collect()
}
/// Pay in a city against the founder's.
pub fn city_pay(s: &GameState, city: &str) -> f64 {
    s.pay_level(Place::City(city)) / s.pay_level(Place::City(s.home_city()))
}
