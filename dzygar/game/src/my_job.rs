//! Your own day job as the screens show it: the contract, the month's pay, holidays, leaving, and the way up.
use serde::Serialize;

use crate::crew::tech_level;
use crate::dayjob::{job_country, owed_notice, probation_end};
use crate::jobhunt::{Step, known, next_step, passes, range_top};
use crate::js::round;
use crate::json::Num;
use crate::living::pay_taxes;
use crate::outsourcing::security_rate;
use crate::severance::{Severance, by_law};
use crate::state::{Employment, GameState};
use crate::vacations::{days_off, job_days};

/// Hours a week in the contract.
const WEEK: f64 = 40.0;

#[derive(Serialize)]
struct Payslip {
    gross: f64,
    ss: f64,
    tax: f64,
    net: f64,
}
#[derive(Serialize)]
struct Holidays {
    total: f64,
    left: f64,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Contract {
    cc: &'static str,
    prob_months: f64,
    on_prob: bool,
    week_hours: f64,
    gross: f64,
    month: Payslip,
    /// what the employer pays on top, a year
    security: f64,
    holidays: Holidays,
    /// days of notice you owe today, and the pay you lose if you don't work them
    notice: f64,
    leave_cost: f64,
    /// what they'd owe you if they let you go
    severance: Option<Severance>,
    /// the most employers pay for your level here
    top: f64,
    next: Step,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MyJob {
    /// the most working days you can take off now
    days_off: f64,
    job: Option<Contract>,
}
fn contract(s: &GameState, e: &Employment) -> Option<Contract> {
    let (cc, y, day) = (job_country(s, e), s.year(), *s.day);
    let (months, end) = probation_end(s, e);
    let on_prob = day < end;
    let gross = *e.salary * 12.0;
    let due = pay_taxes(cc, y, gross);
    let net = round((gross - due.ss - due.tax - due.levy) / 12.0);
    let years = ((day - *e.since) / 365.0).max(0.0);
    let (total, left) = job_days(s, day);
    let notice = owed_notice(s, e);
    let level = e.lvl.map_or(1.0, |v| v.0);
    let (intern, remote) = (e.intern == Some(true), e.remote == Some(true));
    Some(Contract {
        cc,
        prob_months: months,
        on_prob,
        week_hours: WEEK,
        gross,
        month: Payslip {
            gross: *e.salary,
            ss: round(due.ss / 12.0),
            tax: round((due.tax + due.levy) / 12.0),
            net,
        },
        security: round(gross * security_rate(cc, y)),
        holidays: Holidays { total, left },
        notice,
        leave_cost: round((notice * net * 12.0) / 365.0),
        severance: (!on_prob).then(|| by_law(s, cc, *e.salary, years, false)),
        top: range_top(s, level, intern, e.city.as_deref(), remote),
        next: next_step(s, e)?,
    })
}
pub fn my_job(s: &GameState) -> MyJob {
    MyJob {
        days_off: days_off(s),
        job: s.employment.as_ref().and_then(|e| contract(s, e)),
    }
}

/// A job on the board, for you.
#[derive(Serialize)]
pub struct Chance {
    id: String,
    /// the chance of getting it
    odds: f64,
    /// they know your work
    known: bool,
    /// how well you know each tool it uses, out of 100
    techs: Vec<f64>,
}
pub fn chances(s: &GameState) -> Vec<Chance> {
    let Some(me) = s.founder() else {
        return Vec::new();
    };
    let chance = |o: &crate::state::Opening| Chance {
        id: o.id.clone(),
        odds: passes(s, me, o),
        known: known(s, &o.company) > 0.0,
        techs: o
            .techs
            .iter()
            .flatten()
            .map(|t| tech_level(&s.people[me], t))
            .collect(),
    };
    s.job_board.iter().map(chance).collect()
}

/// A public holiday: month, day and the rule it comes from.
pub fn holidays(cc: &str, y: Num) -> Vec<(i64, i64, &'static str)> {
    let all = crate::holidays::holidays_in(cc, *y as i64);
    let mut all: Vec<_> = all.into_iter().map(|((m, d), code)| (m, d, code)).collect();
    all.sort_unstable();
    all
}
