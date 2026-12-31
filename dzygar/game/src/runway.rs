//! How long the money lasts (`src/engine/runway.ts`), and what a month costs (`burn` in `src/engine/ledger.ts`).
use crate::accounts::{
    entities, hosting_now, perks_monthly, providers, rent, self_employed, sublets,
};
use crate::closing::recurring;
use crate::crew::is_founder;
use crate::json::{Map, Num};
use crate::outsourcing::employer_security;
use crate::state::{GameState, MonthClose};

pub const SAFE_MONTHS: f64 = 6.0;
pub const EASY_MONTHS: f64 = 12.0;
const EARNED: [&str; 4] = [
    "Client work|",
    "Sponsorships|",
    "Licence sales|",
    "Subsidiaries|",
];
const RUNNING: [&str; 3] = ["Products|", "Finance|Bank fees", "Legal & admin|Accountant"];

pub struct Pace {
    /// a month from client work, sponsors, licences and companies you own
    pub earned: f64,
    pub cash: f64,
    pub net: f64,
    pub months: f64,
}
/// Pay with the employer's part, the companies that employ people for you, and your companies abroad.
pub fn payroll(s: &GameState) -> f64 {
    let all = s.people.iter().fold(0.0, |a, p| a + cost_of(s, p));
    all + providers(s) + entities(s)
}
/// Someone's pay a month, with the employer's part.
pub fn cost_of(s: &GameState, p: &crate::state::Person) -> f64 {
    let own = is_founder(p);
    if (own && s.company.is_none()) || p.service.is_some() {
        return 0.0;
    }
    let extra = if own { 0.0 } else { employer_security(s, p) };
    *p.salary * (1.0 + extra)
}
pub fn burn(s: &GameState) -> f64 {
    payroll(s) + rent(s) + hosting_now(s) + perks_monthly(s) + self_employed(s) - sublets(s)
}
fn sum_of(all: &Map<Num>, starts: &[&str]) -> f64 {
    let ours = |k: &str| starts.iter().any(|x| k.starts_with(x));
    let kept = all.iter().filter(|(k, _)| ours(k));
    kept.fold(0.0, |a, (_, v)| a + **v)
}
/// What comes in and goes out a month, with something extra to pay.
pub fn pace(s: &GameState, extra: f64) -> Pace {
    let last = &s.monthly[s.monthly.len().saturating_sub(3)..];
    let mean = |f: &dyn Fn(&MonthClose) -> f64| match last.len() {
        0 => 0.0,
        n => last.iter().fold(0.0, |a, m| a + f(m)) / n as f64,
    };
    // [#93] before a company, your money is your own account
    let cash = if s.company.is_some() {
        s.funds()
    } else {
        *s.savings
    };
    let earned = mean(&|m| sum_of(&m.books.rev, &EARNED));
    let costs = burn(s) + mean(&|m| sum_of(&m.books.exp, &RUNNING)) + extra;
    let debt = s.loans.iter().fold(0.0, |a, l| a + *l.pmt);
    let net = recurring(s) + earned - costs - debt;
    let months = if net >= 0.0 {
        f64::INFINITY
    } else {
        cash.max(0.0) / -net
    };
    Pace {
        earned,
        cash,
        net,
        months,
    }
}
