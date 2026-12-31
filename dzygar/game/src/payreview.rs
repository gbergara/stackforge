//! The yearly pay review (`src/engine/payreview.ts`): a merit matrix over where people are in their range.
use core::f64::consts::SQRT_2;
use std::collections::HashMap;

use serde::Serialize;
use serde_json::json;

use crate::careers::{log_career, standings};
use crate::crew::is_founder;
use crate::fatigue::work_country;
use crate::feed::{feed, msg};
use crate::js::{euros, exp, fixed, ln, round, text};
use crate::json::{Json, Num};
use crate::leavers::first_word;
use crate::managers::back_office_lead;
use crate::rng::Rng;
use crate::state::{FeedMessage, GameState, GameStateReview, Person};
use crate::wages::next_year;

/// How much pay varies within each level (log), for experts and for managers.
const SPREAD: [f64; 9] = [0.04, 0.08, 0.2, 0.15, 0.16, 0.18, 0.19, 0.2, 0.22];
const MANAGER_SPREAD: [f64; 8] = [0.04, 0.08, 0.2, 0.15, 0.18, 0.19, 0.2, 0.22];
/// Raise by performance (low, solid, strong, top) and quarter of the pay range.
const MERIT: [[f64; 4]; 4] = [
    [1.0, 0.0, 0.0, 0.0],
    [5.0, 3.0, 2.0, 0.0],
    [8.0, 5.0, 3.0, 1.0],
    [12.0, 8.0, 5.0, 2.0],
];
/// [#216] Above the market median times this, no merit raise.
const TOP_OF_RANGE: f64 = 1.2;

pub fn manages(p: &Person) -> bool {
    p.track == "mgr" && *p.level >= 3.0
}
fn level_spread(level: f64, manager: bool) -> f64 {
    let list: &[f64] = if manager { &MANAGER_SPREAD } else { &SPREAD };
    list[(level.max(0.0) as usize).min(list.len() - 1)]
}
/// Someone's own pay against the median of their level: mostly near it, now and then far.
pub fn pay_draw(r: &mut Rng, level: f64, manager: bool) -> f64 {
    let base = exp(r.gauss(0.0, level_spread(level, manager)));
    base * if r.chance(0.05) {
        r.range(1.25, 1.5)
    } else if r.chance(0.05) {
        r.range(0.7, 0.85)
    } else {
        1.0
    }
}
/// The spread of pay at someone's level, with the noise of any survey on top.
pub fn pay_spread(p: &Person) -> f64 {
    spread(*p.level, manages(p))
}
fn spread(level: f64, manager: bool) -> f64 {
    let sd = level_spread(level, manager);
    (sd * sd + 0.08 * 0.08).sqrt()
}
/// The error function, Abramowitz & Stegun 7.1.26.
fn erf(x: f64) -> f64 {
    let t = 1.0 / (1.0 + 0.327_591_1 * x.abs());
    let sum = (((1.061_405_429 * t - 1.453_152_027) * t + 1.421_413_741) * t - 0.284_496_736) * t
        + 0.254_829_592;
    let y = 1.0 - sum * t * exp(-x * x);
    if x >= 0.0 { y } else { -y }
}
/// Share of the market someone is paid more than, given the median for their job.
pub fn percentile(p: &Person, median: f64) -> f64 {
    below(*p.salary, median, p)
}
fn below(pay: f64, median: f64, p: &Person) -> f64 {
    let z = ln(pay.max(1.0) / median.max(1.0)) / pay_spread(p);
    0.5 * (1.0 + erf(z / SQRT_2))
}
/// The 10th, 25th, 50th, 75th and 90th percentiles of what a job pays: lognormal around the median.
pub fn band(median: f64, level: f64, manager: bool) -> [f64; 5] {
    let sd = spread(level, manager);
    [-1.281_6, -0.674_5, 0.0, 0.674_5, 1.281_6].map(|z| median * exp(sd * z))
}
/// Where someone's pay is in the market today.
pub fn pay_percentile(s: &GameState, p: &Person) -> f64 {
    percentile(p, s.local_market(p, *p.level))
}

fn leaving(p: &Person) -> bool {
    p.notice.is_some_and(|d| *d != 0.0)
}
fn reviewed(p: &Person) -> bool {
    !is_founder(p) && !leaving(p) && p.intern_until.is_none()
}
/// The budget to keep up with the market, plus 1.5% for merit.
pub fn suggested_budget(s: &GameState) -> f64 {
    let staff = || s.people.iter().filter(|p| reviewed(p));
    let pay = staff().fold(0.0, |a, p| a + *p.salary);
    if pay == 0.0 {
        return 3.0;
    }
    let mut known: Vec<(&str, f64)> = Vec::new();
    let mut moves = |cc| match known.iter().find(|k| k.0 == cc) {
        Some(k) => k.1,
        None => {
            known.push((cc, next_year(s, cc)));
            known[known.len() - 1].1
        }
    };
    let moved = staff().fold(0.0, |a, p| {
        a + *p.salary * (moves(work_country(s, p)) - 1.0)
    });
    (round((moved / pay * 100.0 + 1.5) * 2.0) / 2.0).clamp(1.0, 10.0)
}

/// A year's raises on a budget: who gets what, and how the matrix was stretched to fit it.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Plan {
    /// the budget that keeps up with the market, in percent
    suggested: f64,
    /// what everyone reviewed earns a month
    payroll: f64,
    /// what the raises add to it
    cost: f64,
    rows: Vec<Row>,
    /// the matrix times this
    scale: f64,
    /// percent for everyone but low performers, from what the matrix can't use
    across: f64,
    /// raises by performance and quarter of the range, once stretched
    grid: [[f64; 4]; 4],
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Row {
    #[serde(skip)]
    i: usize,
    id: String,
    /// the market median for their job
    med: f64,
    /// share of the market they earn more than
    pc: f64,
    /// performance and quarter of the pay range, as in the matrix
    perf: usize,
    comp: usize,
    /// paid above the top of the range
    red: bool,
    /// the raise, in percent
    pct: f64,
    /// their pay with it, and the share of the market below that
    to: f64,
    to_pc: f64,
}
/// The raises a budget suggests, with your own changes to some of them.
pub fn plan(s: &GameState, budget: f64, edits: &HashMap<String, Num>) -> Plan {
    let peers = standings(s);
    let mut rows = Vec::new();
    for (i, p) in s.people.iter().enumerate().filter(|(_, p)| reviewed(p)) {
        let med = s.local_market(p, *p.level);
        let pc = percentile(p, med);
        let comp = match pc {
            v if v < 0.25 => 0,
            v if v < 0.5 => 1,
            v if v < 0.75 => 2,
            _ => 3,
        };
        let perf = match peers.of(p).map(|x| x.pct) {
            Some(v) if v >= 0.85 => 3,
            Some(v) if v >= 0.55 => 2,
            Some(v) if v < 0.2 => 0,
            _ => 1,
        };
        let red = *p.salary > med * TOP_OF_RANGE;
        rows.push(Row {
            i,
            id: p.id.clone(),
            med,
            pc,
            perf,
            comp,
            red,
            pct: if red { 0.0 } else { MERIT[perf][comp] },
            to: 0.0,
            to_pc: 0.0,
        });
    }
    let pay = |r: &Row| *s.people[r.i].salary;
    let payroll = rows.iter().fold(0.0, |a, r| a + pay(r));
    let want = rows.iter().fold(0.0, |a, r| a + (pay(r) * r.pct) / 100.0);
    let money = (payroll * budget) / 100.0;
    let scale = if want > 0.0 {
        (money / want).min(3.0)
    } else {
        0.0
    };
    // what the matrix can't use goes to everyone but low performers
    let left = money - want * scale;
    let shares = |r: &Row| r.perf > 0 && !r.red;
    let general = rows.iter().filter(|r| shares(r));
    let general = general.fold(0.0, |a, r| a + pay(r));
    let across = if left > 1.0 && general != 0.0 {
        (left / general) * 100.0
    } else {
        0.0
    };
    for r in &mut rows {
        let extra = if shares(r) { across } else { 0.0 };
        let suggested = round((r.pct * scale + extra) * 2.0) / 2.0;
        r.pct = edits.get(&r.id).map_or(suggested, |v| **v);
        let p = &s.people[r.i];
        r.to = raised(*p.salary, r.pct);
        r.to_pc = below(r.to, r.med, p);
    }
    let cost = rows.iter().fold(0.0, |a, r| a + r.to - pay(r));
    Plan {
        suggested: suggested_budget(s),
        payroll,
        cost,
        rows,
        scale,
        across,
        grid: MERIT.map(|r| r.map(|v| round(v * scale * 2.0) / 2.0)),
    }
}
/// Who gets what raise, in percent, on a budget.
pub fn merit_plan(s: &GameState, budget: f64) -> Vec<(usize, f64)> {
    let rows = plan(s, budget, &HashMap::new()).rows;
    rows.iter().map(|r| (r.i, r.pct)).collect()
}
pub fn raised(salary: f64, pct: f64) -> f64 {
    if !pct.is_finite() || pct <= 0.0 {
        return salary;
    }
    let more = (salary * pct) / 100.0;
    salary
        + if more < 50.0 {
            round(more).max(1.0)
        } else {
            round(more / 50.0) * 50.0
        }
}
/// What someone would earn after a raise.
pub fn raise_to(s: &GameState, id: &str, pct: f64) -> Option<f64> {
    let p = s.people.iter().find(|p| p.id == id)?;
    Some(raised(*p.salary, pct))
}
pub fn raise(s: &mut GameState, i: usize, pct: f64) {
    let p = &mut s.people[i];
    if is_founder(p) || !pct.is_finite() || pct <= 0.0 {
        return;
    }
    let before = *p.salary;
    p.salary = Num(raised(before, pct));
    log_career(
        s,
        i,
        "pay",
        format!("Raise of {}%", text(pct)),
        Some(before),
    );
    let p = &mut s.people[i];
    *p.morale = (*p.morale + pct / 2.0).min(100.0);
}

/// Closes the open questions that offer an action.
pub fn close_questions(s: &mut GameState, about: impl Fn(&Json) -> bool) {
    for f in s.feed.iter_mut().filter(|f| f.done != Some(true)) {
        if f.choices.iter().flatten().any(|c| about(&c.action)) {
            f.done = Some(true);
        }
    }
}
/// Carries out the year's review on a budget, 0 for none.
pub fn apply(s: &mut GameState, budget: f64) -> FeedMessage {
    let y = s.year();
    if s.review
        .as_ref()
        .is_some_and(|r| *r.y == y && r.day.is_some())
    {
        return msg(
            "You already ran the {{v0}} pay review.",
            &[("v0", y.into())],
        );
    }
    let mut review = GameStateReview {
        y: Num(y),
        budget: Num(budget),
        done: Some(true),
        day: Some(s.day),
        n: Some(Num(0.0)),
        cost: Some(Num(0.0)),
    };
    close_questions(s, |a| a["t"] == "payReview");
    if budget <= 0.0 {
        s.review = Some(review);
        let under =
            |s: &GameState, p: &Person| !is_founder(p) && !leaving(p) && pay_percentile(s, p) < 0.5;
        let all: Vec<_> = (0..s.people.len())
            .filter(|i| under(s, &s.people[*i]))
            .collect();
        for i in &all {
            let p = &mut s.people[*i];
            *p.morale = (*p.morale - 4.0).clamp(1.0, 100.0);
        }
        return match all.len() {
            0 => msg(
                "No raises this year. Nobody is under the market median, so it passed quietly.",
                &[],
            ),
            1 => msg(
                "No raises this year. The one person paid under the market median noticed.",
                &[],
            ),
            n => msg(
                "No raises this year. {{n}} people paid under the market median noticed.",
                &[("n", (n as f64).into())],
            ),
        };
    }
    let (mut n, mut cost) = (0.0, 0.0);
    for (i, pct) in merit_plan(s, budget) {
        if pct > 0.0 {
            let before = *s.people[i].salary;
            raise(s, i, pct);
            cost += *s.people[i].salary - before;
            n += 1.0;
        }
    }
    review.n = Some(Num(n));
    review.cost = Some(Num(cost));
    s.review = Some(review);
    msg(
        "{{n}} raises applied: +{{v1}} a month.",
        &[("n", n.into()), ("v1", euros(cost).into())],
    )
}

/// Every 15 January: the People team runs the review, or asks you.
pub fn pay_review(s: &mut GameState) {
    let first = s
        .date()
        .is_some_and(|d| (d.parts().1, d.parts().2) == (1, 15));
    if !first || s.company.is_none() {
        return;
    }
    let (day, y) = (*s.day, s.year());
    let old = |p: &&Person| reviewed(p) && day - *p.hired > 120.0;
    let staff = s.people.iter().filter(old).count();
    let done = s
        .review
        .as_ref()
        .is_some_and(|r| *r.y == y || r.day.is_some_and(|d| day - *d < 300.0));
    if staff < 2 || done {
        return;
    }
    let b = suggested_budget(s);
    let cost = merit_plan(s, b).iter().fold(0.0, |a, (i, pct)| {
        let pay = *s.people[*i].salary;
        a + raised(pay, *pct) - pay
    });
    let under = s.people.iter().filter(old);
    let under = under.filter(|p| pay_percentile(s, p) < 0.5).count();
    s.review = Some(GameStateReview {
        y: Num(y),
        budget: Num(b),
        ..GameStateReview::default()
    });
    let lead = if s.delegate.payreview == Some(true) {
        back_office_lead(s, "people").map(|p| first_word(&p.name))
    } else {
        None
    };
    if let Some(lead) = lead {
        let m = apply(s, b);
        let head = msg(
            "{{v0}} ran the {{v1}} pay review",
            &[("v0", lead.into()), ("v1", y.into())],
        );
        let body = msg(
            "A {{b}}% merit budget, as you delegated to the People team. {{m}}",
            &[("b", b.into()), ("m", m.into())],
        );
        feed(s, "", head, body, None, None);
        return;
    }
    let lean = round((b / 2.0) * 2.0) / 2.0;
    let lean = lean.max(1.0);
    let action = |b: f64| json!({ "t": "payReview", "budget": Num(b) });
    let choices = vec![
        (msg("Apply the {{b}}% plan", &[("b", b.into())]), action(b)),
        (
            msg("A lean {{v0}}% plan", &[("v0", lean.into())]),
            action(lean),
        ),
        (msg("Skip this year", &[]), action(0.0)),
    ];
    let head = msg("Annual pay review {{v0}}", &[("v0", y.into())]);
    let body = msg(
        "The market is expected to move about {{v0}}% this year where your people work. A {{b}}% merit budget costs {{v2}} a month: more for strong performers and those low in their range. {{under}} of {{length}} are paid under their market median. Tune it in Team → Job market → Raise planner.",
        &[
            ("v0", fixed(b - 1.5, 1).into()),
            ("b", b.into()),
            ("v2", euros(cost).into()),
            ("under", (under as f64).into()),
            ("length", (staff as f64).into()),
        ],
    );
    feed(s, "decision", head, body, Some(choices), None);
}
