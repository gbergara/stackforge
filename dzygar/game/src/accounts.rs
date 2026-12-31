//! A day's income and costs, by category (`accrueDay` in `src/engine/ledger.ts`, `src/engine/hosting.ts`,
//! `src/engine/tax.ts`).
use std::collections::HashMap;

use serde::Serialize;

use crate::careers::log_career;
use crate::crew::{is_c_level, is_founder};
use crate::dayjob::pending;
use crate::hiring::fee;
use crate::js::{Date, pow, round};
use crate::json::{Map, Num};
use crate::market::{channel, geometric, in_app_store, needs_servers};
use crate::money::informal_income;
use crate::outsourcing::{employer_security, entity_monthly, is_outsourcing, office_monthly};
use crate::severance::engaged;
use crate::state::{GameState, Product};
use crate::tables::{interp, tables};
use crate::unregistered::{contribution, scheme};

/// A day's part of a month.
const DAY: f64 = 12.0 / 365.0;
/// Users a server carried in 1995; twice as many every three years.
const SERVER: f64 = 5_000.0;
/// What running code on demand costs per user.
const ON_DEMAND: f64 = 0.002;

fn add(all: &mut Map<Num>, k: &str, v: f64) {
    if v != 0.0 {
        **all.entry(k.into()).or_default() += v;
    }
}
/// The company's account pays and is paid when the month is booked; until then it's pending.
fn moves(s: &mut GameState, cat: &str, v: f64) {
    if s.company.is_some() {
        add(s.cash_acc.get_or_insert_default(), cat, v);
    } else {
        *s.cash += v;
    }
}
fn earned(s: &mut GameState, cat: &str, v: f64) {
    if v != 0.0 {
        add(&mut s.books.rev, cat, v * DAY);
        moves(s, cat, v * DAY);
    }
}
fn cost(s: &mut GameState, cat: &str, v: f64) {
    if v != 0.0 {
        add(&mut s.books.exp, cat, v * DAY);
        moves(s, cat, -v * DAY);
    }
}

/// What running a product costs a month.
#[derive(Clone, Default, Serialize)]
pub struct Bill {
    /// "hosted" on servers, only a "distribution" site for downloads, or "none"
    pub mode: &'static str,
    pub servers: f64,
    pub base: f64,
    pub traffic: f64,
    pub gb: f64,
    pub licence: f64,
    pub ai: f64,
    pub requests: f64,
    /// running code on demand
    pub serverless: f64,
    pub total: f64,
}
/// What a product's hosting costs a month: servers, traffic, licences, AI and requests.
pub fn hosting(p: &Product, y: f64) -> f64 {
    if p.stage == "dev" {
        return 0.0;
    }
    bill(p, y).total
}
/// The same, line by line, for one that isn't out yet too.
pub fn bill(p: &Product, y: f64) -> Bill {
    let h = &tables().hosting;
    let users = p.users.max(0.0);
    let kind = p.stack.host.as_deref().filter(|k| h.base.contains_key(*k));
    let kind = kind.unwrap_or("shared");
    let (base, gigabyte) = (geometric(&h.base[kind], y), geometric(&h.gb[kind], y));
    let cat = p.cat.as_str();
    let boxes = &tables().boxes;
    let boxed = match cat {
        "desktop" => Some(&boxes.desktop),
        "game" if !in_app_store(p, y) => Some(&boxes.game),
        _ => None,
    };
    let downloads = boxed.map_or(0.0, |boxed| {
        let size = geometric(&h.download[cat], y);
        (users * size * (1.0 - interp(boxed, y))) / 1_024.0
    });
    if !needs_servers(p) {
        if in_app_store(p, y) {
            return Bill {
                mode: "none",
                ..Bill::default()
            };
        }
        let traffic = downloads * gigabyte;
        return Bill {
            mode: "distribution",
            base,
            traffic,
            gb: downloads,
            total: round(base + traffic),
            ..Bill::default()
        };
    }
    let pages = match cat {
        "desktop" => 30.0,
        _ => h.pages.get(cat).copied().unwrap_or(30.0),
    };
    let gb = (users * pages * geometric(&h.page, y)) / 1_024.0 + downloads;
    let mut servers = (users / (SERVER * pow(2.0, (y - 1_995.0) / 3.0)))
        .ceil()
        .max(1.0);
    if kind == "closet" {
        // more lines into the office
        servers = servers.max((gb / geometric(&h.line, y)).ceil());
    }
    let demand = kind == "serverless";
    let base = if demand { base } else { servers * base };
    let licences = [&p.stack.backend, &p.stack.db].into_iter().flatten();
    let licences = licences.filter_map(|v| h.licence.get(v));
    let licence = licences.fold(0.0, |a, t| a + geometric(t, y) * servers);
    let ai = if cat == "ai" && y >= 2_023.0 {
        users * geometric(&h.ai, y)
    } else {
        0.0
    };
    let calls = h.calls.get(cat);
    let requests = calls.map_or(0.0, |n| (users * n * geometric(&h.request, y)) / 1e6);
    let serverless = if demand { users * ON_DEMAND } else { 0.0 };
    let traffic = gb * gigabyte;
    Bill {
        mode: "hosted",
        servers,
        base,
        traffic,
        gb,
        licence,
        ai,
        requests,
        serverless,
        total: round(base + traffic + licence + (ai + requests + serverless)),
    }
}

/// The part stores and shops keep of what a product earns.
pub fn commission(p: &Product, y: f64, annual: f64) -> f64 {
    let (once, ads) = (p.model == "once", p.model == "ads");
    if ads && (p.cat == "game" || in_app_store(p, y)) {
        return 0.0;
    }
    match p.cat.as_str() {
        _ if in_app_store(p, y) || once => channel(p, y, annual).fee,
        "game" if y >= 2_003.0 => 0.3,
        _ => 0.0,
    }
}
/// What a product sells in a year: twelve times this month, or the last twelve in the books if that's more.
pub fn yearly_sales(s: &GameState, p: &Product) -> f64 {
    let last = &s.monthly[s.monthly.len().saturating_sub(12)..];
    let all = last.iter().map(|m| &m.books.rev).chain([&s.books.rev]);
    let own = |k: &str| k.split('|').nth(1) == Some(&p.name);
    let sold = all.flat_map(|rev| rev.iter()).filter(|(k, _)| own(k));
    sold.fold(0.0, |a, (_, v)| a + **v).max(*p.mrr * 12.0)
}

/// What new self-employed pay a month in Spain, and for how many months: Ley 11/2013, Ley 6/2017, RDL 13/2022.
pub fn flat_start(y: f64) -> Option<(f64, f64)> {
    match y {
        2023.0.. => Some((80.0, 12.0)),
        2019.0.. => Some((60.0, 12.0)),
        2018.0.. => Some((50.0, 12.0)),
        2013.0.. => Some((50.0, 6.0)),
        _ => None,
    }
}
/// The cheaper start you're on, with the months left.
pub fn starting(s: &GameState) -> Option<(f64, f64)> {
    let day = s
        .reg_day
        .filter(|_| !s.no_plana && s.home_country() == "ES")?;
    let (flat, most) = flat_start(Date::new(&s.start, *day)?.year() as f64)?;
    let left = most - (*s.day - *day) / 30.4;
    (left > 0.0).then_some((flat, left))
}
/// What the self-employed pay a month, with the cheaper start of new ones.
pub fn self_employed(s: &GameState) -> f64 {
    if s.company.is_none() {
        return 0.0;
    }
    let (cc, y) = (s.home_country(), s.year());
    let new = s.reg_day.filter(|_| !s.no_plana);
    let months = new.map_or(f64::INFINITY, |d| (*s.day - *d) / 30.4);
    if let Some((flat, _)) = starting(s) {
        return flat;
    } else if let Some((x, k)) = scheme(cc, y)
        && let Some((most, flat)) = x.start
        && months < most
    {
        return round(flat * k);
    }
    let pay = s.founder().map_or(0.0, |i| *s.people[i].salary);
    contribution(cc, y, pay)
}
/// Fees of the companies that employ people for you, or run contractors' contracts.
pub fn providers(s: &GameState) -> f64 {
    let mut total = 0.0;
    for by in &tables().providers {
        let kind = |k: &str| {
            let ours = s.people.iter().filter(|p| p.eor.as_ref() == Some(&by.id));
            ours.filter(|p| engaged(s, p) == k).count() as f64
        };
        let heads = kind("eor");
        let plan = s.eor_acc.as_ref().and_then(|a| a.get(&by.id));
        let seats = match plan.filter(|a| a.plan == "annual") {
            Some(a) => heads.max(a.seats.map_or(0.0, |n| n.0)),
            None => heads,
        };
        total += fee(s, by) * seats;
        let run = s.people.iter().filter(|p| p.cman.as_ref() == Some(&by.id));
        let run = run.filter(|p| matches!(engaged(s, p), "contractor" | "freelance"));
        total += run.count() as f64 * by.cm;
    }
    total
}
/// What your companies abroad cost to keep, outsourcing companies included.
pub fn entities(s: &GameState) -> f64 {
    let subs = s.entities.iter().flatten().filter(|e| e.kind == "sub");
    let subs = subs.fold(0.0, |a, e| a + entity_monthly(&e.cc));
    let owned = s.subs.iter().flatten().filter(|x| is_outsourcing(x));
    let owned = owned.filter_map(|x| x.cc.as_ref());
    let owned = owned.filter(|cc| !cc.is_empty());
    subs + owned.fold(0.0, |a, cc| a + entity_monthly(cc))
}
pub fn rent(s: &GameState) -> f64 {
    s.offices.iter().fold(0.0, |a, o| a + office_monthly(o))
}
pub fn sublets(s: &GameState) -> f64 {
    let all = s.offices.iter().filter_map(|o| o.sublet.as_ref());
    all.fold(0.0, |a, x| a + *x.rent)
}
pub fn hosting_now(s: &GameState) -> f64 {
    let y = month_year(s);
    s.products.iter().fold(0.0, |a, p| a + hosting(p, y))
}
pub fn perks_monthly(s: &GameState) -> f64 {
    let all = s.perks.iter().filter_map(|id| tables().perks.get(id));
    all.fold(0.0, |a, p| a + p.monthly)
}
/// The year with its month as a fraction: what prices of the month go by.
pub fn month_year(s: &GameState) -> f64 {
    s.date().map_or(0.0, |d| {
        let (y, m, _) = d.parts();
        y as f64 + (m - 1) as f64 / 12.0
    })
}
pub fn accrue(s: &mut GameState) {
    let (till, mut named) = (*s.cash, 0.0);
    let y = month_year(s);
    let business = s.company.is_some();
    for i in 0..s.products.len() {
        let p = &s.products[i];
        let (mrr, name) = (*p.mrr, p.name.clone());
        let ads = p.model == "ads";
        if mrr != 0.0 {
            let kind = if ads { "Advertising" } else { "Subscriptions" };
            earned(s, &format!("{kind}|{name}"), mrr);
            if !business {
                informal_income(s, format!("online:{name}"), mrr * DAY);
            }
            let p = &s.products[i];
            let kept = if mrr > 0.0 {
                mrr * commission(p, y, yearly_sales(s, p))
            } else {
                0.0
            };
            if kept > 0.0 {
                cost(s, "Products|Store and platform fees", kept);
            }
        }
        if !business {
            // [#98] it all lands in your own account, so name it on your statement
            let kind = if ads { "ads" } else { "sub" };
            pending(s, &format!("{kind}|{name}"), mrr * DAY);
            let bill = hosting(&s.products[i], y);
            pending(s, &format!("host|{name}"), -bill * DAY);
            named += (mrr - bill) * DAY;
        }
    }
    // an empty work account can't pay you
    let wanted = match s.founder() {
        Some(i) if !business => *s.people[i].salary * DAY,
        _ => 0.0,
    };
    let drawn = wanted.min(s.cash.max(0.0));
    s.today.drawn = Some(Num(drawn.max(0.0)));
    if drawn > 0.0 {
        *s.cash -= drawn;
        *s.books.fin -= drawn;
    }
    pay(s);
    let fees = providers(s);
    cost(s, "People|EOR and contractor fees", fees);
    let all = entities(s);
    cost(s, "Admin|Local entities", all);
    let all = rent(s);
    cost(s, "Office|Rent", all);
    let all = sublets(s);
    earned(s, "Office|Sublet income", all);
    let all = hosting_now(s);
    cost(s, "Infrastructure|Hosting", all);
    let all = perks_monthly(s);
    cost(s, "Office|Perks running costs", all);
    let own = self_employed(s);
    cost(s, "Taxes|Social security (RETA)", own);
    if !business {
        // [#405] none of it moves your account until the month is booked
        let rest = *s.cash - till - named;
        if rest.abs() > 1e-9 {
            pending(s, "other", rest);
        }
        s.cash = Num(till);
    }
    let day = *s.day;
    let worn = s.assets.iter().fold(0.0, |a, x| {
        a + if day - *x.day < *x.life {
            (*x.cost / *x.life) * 30.0
        } else {
            0.0
        }
    });
    add(
        &mut s.books.exp,
        "Office|Depreciation (non-cash)",
        worn * DAY,
    );
    *s.books.days += 1.0;
    let sells = s.products.iter().fold(0.0, |a, p| a + *p.mrr) > 0.0;
    if s.first_rev_day.is_none() && (sells || s.employment.is_some()) {
        s.first_rev_day = Some(s.day);
    }
}

/// Everyone's pay for the day, by team, and what the employer adds.
fn pay(s: &mut GameState) {
    let mut teams: HashMap<&str, &str> = HashMap::new();
    for t in &s.teams {
        for id in &t.members {
            teams.entry(id).or_insert(&t.name);
        }
    }
    let under = |p: &crate::state::Person| {
        let other = || {
            if is_c_level(p) {
                "Leadership"
            } else {
                "Unassigned"
            }
        };
        let team = teams.get(p.id.as_str()).copied();
        format!("Salaries|{}", team.unwrap_or_else(other))
    };
    let cats: Vec<String> = s.people.iter().map(under).collect();
    let business = s.company.is_some();
    for (i, cat) in cats.iter().enumerate() {
        let p = &mut s.people[i];
        let salary = p.salary;
        let was = *p.log_sal.get_or_insert(salary);
        if was != salary {
            let what = if *salary > *was {
                "Pay rise"
            } else {
                "Pay cut"
            };
            log_career(s, i, "pay", what.into(), Some(*was));
        }
        let p = &mut s.people[i];
        let founder = is_founder(p);
        // [#80] people serving in the armed forces aren't paid
        if (founder && !business) || p.service.is_some() {
            continue;
        }
        **p.paid.get_or_insert_default() += *salary * DAY;
        cost(s, cat, *salary);
        if !founder {
            let security = *salary * employer_security(s, &s.people[i]);
            cost(s, "Salaries|Employer social security", security);
        }
    }
}
