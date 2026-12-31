//! What the finance screens show of the books: a month's running costs, what the company owns, its tax so far this year and
//! why the last months made or lost money.
use std::collections::{BTreeMap, HashMap};

use serde::Serialize;

use crate::accounts::{
    entities, hosting, hosting_now, month_year, perks_monthly, providers, rent, self_employed,
    sublets,
};
use crate::closing::{before_tax, tax_law, tax_rate};
use crate::goals::good_months;
use crate::js::round;
use crate::json::{Map, Num};
use crate::runway::{burn, cost_of, payroll};
use crate::state::{GameState, MonthClose};
use crate::world::{Assets, owned};

/// Costs that don't come back every month (they aren't part of what a month costs).
const ONE_OFF: [&str; 11] = [
    "Recruiting|",
    "Salaries|Severance",
    "Office|Lease break",
    "Office|Agent fees",
    "Professional services|",
    "Legal & admin|",
    "Taxes|Back",
    "Finance|Early repayment",
    "Finance|Late fees",
    "Finance|Loan fees",
    "Products|SLA",
];

/// Corporate tax if the year ended today.
#[derive(Serialize)]
struct Tax {
    yr: f64,
    profit: f64,
    rate: f64,
    tax: f64,
    country: &'static str,
    /// nothing is due until profits are paid out
    kept: bool,
    /// losses of other years taken off
    loss: f64,
}
/// Why a month made or lost money, before tax: without its one-off costs, and the biggest of those.
#[derive(Serialize)]
struct Month {
    label: String,
    profit: f64,
    #[serde(rename = "oneOff")]
    one_off: f64,
    without: f64,
    top: Vec<(String, f64)>,
}
#[derive(Serialize)]
pub struct Page {
    /// a month's costs today; people with the employer's part, and in it what others charge for employing them and what
    /// your companies abroad cost
    payroll: f64,
    providers: f64,
    entities: f64,
    rent: f64,
    sublets: f64,
    hosting: f64,
    /// each product's hosting, and the pay of the teams on it, by the part of their time they give it
    hosts: BTreeMap<String, f64>,
    crews: BTreeMap<String, f64>,
    perks: f64,
    /// your own social security
    own: f64,
    burn: f64,
    assets: Assets,
    tax: Tax,
    /// closed months in profit up to the last one, three at most; and the last three, newest first
    streak: f64,
    months: Vec<Month>,
}
fn sum(all: &Map<Num>) -> f64 {
    all.values().fold(0.0, |a, v| a + **v)
}
/// What each product's teams cost a month, employer's part included.
fn crews(s: &GameState) -> BTreeMap<String, f64> {
    let staff = s.people.iter().map(|p| (p.id.as_str(), cost_of(s, p)));
    let pay: HashMap<&str, f64> = staff.collect();
    let mut all: BTreeMap<String, f64> = s.products.iter().map(|p| (p.id.clone(), 0.0)).collect();
    for t in &s.teams {
        let pay = t.members.iter().filter_map(|id| pay.get(id.as_str()));
        let pay: f64 = pay.sum();
        let time = t.alloc.iter().fold(0.0, |a, x| a + *x.share);
        for a in t.alloc.iter().filter(|a| a.target.kind == "product") {
            if let Some(sum) = a.target.id.as_ref().and_then(|id| all.get_mut(id)) {
                *sum += pay * *a.share / if time > 0.0 { time } else { 1.0 };
            }
        }
    }
    all
}
fn tax(s: &GameState) -> Tax {
    let (yr, cc) = (s.year(), s.head_country());
    let this = format!(" {yr}");
    let closed = s.monthly.iter().filter(|m| m.label.ends_with(&this));
    let loss = s.tax_loss.map_or(0.0, |v| v.0);
    let profit = closed.fold(0.0, |a, m| a + *m.rev - *m.cost) + sum(&s.books.rev)
        - sum(&s.books.exp)
        - loss;
    let rate = tax_rate(s, yr, s.profit_years.map_or(0.0, |v| v.0));
    let part = rate.unwrap_or(0.0);
    Tax {
        yr,
        profit,
        rate: part,
        tax: round(profit.max(0.0) * part),
        country: &tax_law(cc).l,
        kept: rate.is_none(),
        loss,
    }
}
fn why(m: &MonthClose) -> Month {
    let mut one: Vec<(String, f64)> = Vec::new();
    for (k, v) in m.books.exp.iter().filter(|(_, v)| ***v > 0.0) {
        let Some(kind) = ONE_OFF.iter().find(|x| k.starts_with(**x)) else {
            continue;
        };
        let name = kind.trim_end_matches('|').replace('|', ": ").to_lowercase();
        match one.iter_mut().find(|x| x.0 == name) {
            Some(x) => x.1 += **v,
            None => one.push((name, **v)),
        }
    }
    let one_off = one.iter().fold(0.0, |a, x| a + x.1);
    one.sort_by(|a, b| b.1.total_cmp(&a.1));
    one.truncate(3);
    let profit = before_tax(m);
    Month {
        label: m.label.clone(),
        profit,
        one_off,
        without: profit + one_off,
        top: one,
    }
}
pub fn page(s: &GameState) -> Page {
    let y = month_year(s);
    let host = |p: &crate::state::Product| (p.id.clone(), hosting(p, y));
    Page {
        payroll: payroll(s),
        providers: providers(s),
        entities: entities(s),
        rent: rent(s),
        sublets: sublets(s),
        hosting: hosting_now(s),
        hosts: s.products.iter().map(host).collect(),
        crews: crews(s),
        perks: perks_monthly(s),
        own: self_employed(s),
        burn: burn(s),
        assets: owned(s),
        tax: tax(s),
        streak: good_months(s),
        months: s.monthly.iter().rev().take(3).map(why).collect(),
    }
}
