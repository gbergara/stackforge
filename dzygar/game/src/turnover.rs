//! Who left: how many a year, why, and who still has to be replaced (`leavers.rs` writes the records).
use std::collections::BTreeMap;

use serde::Serialize;

use crate::crew::is_founder;
use crate::js::Date;
use crate::leavers::file_of;
use crate::state::{ExitRec, GameState};

/// People who left in a year against how many worked for you on average (the BLS JOLTS definition).
#[derive(Serialize)]
struct Year {
    y: i32,
    left: usize,
    quit: usize,
    avg: f64,
    rate: f64,
}
/// Something several leavers have in common.
#[derive(Serialize)]
struct Reason {
    k: String,
    n: usize,
    avg: f64,
}
/// Those who quit or were hired away.
#[derive(Serialize)]
struct Quits {
    quits: usize,
    /// how many said why, and what they said
    told: usize,
    reasons: Vec<Reason>,
    /// where they went
    to: Vec<(String, usize)>,
    underpaid: usize,
    regret: usize,
    /// days they stayed, on average
    tenure: f64,
}
#[derive(Serialize)]
pub struct Page {
    years: Vec<Year>,
    why: Quits,
    /// people serving their notice, soonest first; then, newest first, which leavers of the last year haven't been replaced
    soon: Vec<ExitRec>,
    open: Vec<usize>,
}
fn quit(x: &ExitRec) -> bool {
    matches!(x.kind.as_str(), "resigned" | "poached")
}
fn years(s: &GameState) -> Vec<Year> {
    let mut all: BTreeMap<i32, (usize, usize, Vec<f64>)> = BTreeMap::new();
    for m in &s.monthly {
        let y = m.label.rsplit(' ').next().and_then(|y| y.parse().ok());
        let e = all.entry(y.unwrap_or_default()).or_default();
        e.2.extend(m.heads.map(|h| *h));
    }
    // [#356] those who went with a company you sold aren't turnover
    for x in s.exits.iter().flatten().filter(|x| x.kind != "sold") {
        let Some(d) = Date::new(&s.start, *x.d) else {
            continue;
        };
        let e = all.entry(d.year() as i32).or_default();
        e.0 += 1;
        e.1 += usize::from(quit(x));
    }
    let heads = s.people.iter().filter(|p| !is_founder(p)).count() as f64;
    let (now, month) = s.date().map_or((0, 12), |d| {
        let (y, m, _) = d.parts();
        (y as i32, m)
    });
    let year = |(y, (left, quit, hs)): (i32, (usize, usize, Vec<f64>))| {
        let avg = if hs.is_empty() {
            heads
        } else {
            hs.iter().sum::<f64>() / hs.len() as f64
        };
        // this year so far, as if it went on like this
        let part = if y == now { month as f64 / 12.0 } else { 1.0 };
        let rate = if avg > 0.0 {
            left as f64 / avg / part
        } else {
            0.0
        };
        Year {
            y,
            left,
            quit,
            avg,
            rate,
        }
    };
    let all = all.into_iter().map(year);
    all.filter(|r| r.left > 0 || r.avg > 0.0).collect()
}
fn why(s: &GameState) -> Quits {
    let quits: Vec<&ExitRec> = s.exits.iter().flatten().filter(|x| quit(x)).collect();
    let mut told = 0;
    let mut reasons: Vec<(String, usize, f64)> = Vec::new();
    let mut to: Vec<(String, usize)> = Vec::new();
    for x in &quits {
        let said = x.reasons.as_deref().unwrap_or_default();
        told += usize::from(!said.is_empty());
        for r in said {
            match reasons.iter_mut().find(|t| t.0 == r.k) {
                Some(t) => (t.1, t.2) = (t.1 + 1, t.2 + *r.v),
                None => reasons.push((r.k.clone(), 1, *r.v)),
            }
        }
        if let Some(at) = x.to.as_ref().filter(|t| !t.is_empty()) {
            match to.iter_mut().find(|t| t.0 == *at) {
                Some(t) => t.1 += 1,
                None => to.push((at.clone(), 1)),
            }
        }
    }
    reasons.sort_by_key(|r| std::cmp::Reverse(r.1));
    to.sort_by_key(|r| std::cmp::Reverse(r.1));
    let days = quits.iter().fold(0.0, |a, x| a + *x.days);
    let reason = |(k, n, v): (String, usize, f64)| Reason {
        k,
        n,
        avg: v / n as f64,
    };
    Quits {
        told,
        reasons: reasons.into_iter().map(reason).collect(),
        to,
        underpaid: quits.iter().filter(|x| *x.pay < 0.9).count(),
        regret: quits.iter().filter(|x| x.regret == Some(true)).count(),
        tenure: days / quits.len().max(1) as f64,
        quits: quits.len(),
    }
}
pub fn page(s: &GameState) -> Page {
    let mut soon: Vec<ExitRec> = Vec::new();
    for p in s.people.iter().filter(|p| !is_founder(p)) {
        let Some(last) = p.notice.filter(|d| **d >= *s.day) else {
            continue;
        };
        if p.replacing != Some(true) {
            soon.push(ExitRec {
                d: last,
                kind: "resigned".into(),
                ..file_of(s, p)
            });
        }
    }
    soon.sort_by(|a, b| a.d.total_cmp(&b.d));
    let open = s.exits.iter().flatten().enumerate();
    let open = open.filter(|(_, e)| {
        e.replaced != Some(true) && e.kind != "probation" && *s.day - *e.d <= 365.0
    });
    let mut open: Vec<usize> = open.map(|(i, _)| i).collect();
    open.reverse();
    Page {
        years: years(s),
        why: why(s),
        soon,
        open,
    }
}
