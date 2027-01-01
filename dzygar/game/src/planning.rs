//! [#352] Which goals make a plan: what each works on, what the company can pay for, how many fit and whether they're
//! on pace. The screens read it from `Progress`.
use std::collections::HashSet;

use serde::Serialize;

use crate::advisor::{Area, Finding, Report, Severity};
use crate::feed::msg;
use crate::js::{Date, exp, fixed};
use crate::runway::{EASY_MONTHS, SAFE_MONTHS, pace};
use crate::state::{FeedMessage, GameState, Okr};
use crate::strategist::judge;

/// Goals in a plan at most.
pub const MOST: usize = 5;
/// What answers a finding; one that ends in a dash is about a product.
const ANSWERS: [(&str, &[&str]); 14] = [
    ("runway", &["runway", "profit", "raise"]),
    ("no-income", &["rev", "mrr", "clientRev", "launch"]),
    ("one-off-cliff", &["rev", "mrr"]),
    ("organic-stall", &["rev", "mrr", "users", "enter"]),
    ("cash-not-constraint", &["enter", "acquire"]),
    ("portfolio-ceiling", &["enter"]),
    ("no-new-product", &["enter", "launch"]),
    ("no-marketing", &["users"]),
    ("thin-growth", &["users"]),
    ("bugs-", &["bugs"]),
    ("servers-unwatched", &["cover"]),
    ("weak-security", &["security"]),
    ("build-overcapacity", &["enter"]),
    ("retention-risk", &["morale", "pay"]),
];
/// Goals that add spending.
const SPENDS: [&str; 7] = [
    "heads", "desks", "acquire", "enter", "pms", "pay", "legalCov",
];

/// Whether a goal works on a finding.
pub fn solves(o: &Okr, finding: &str, r: &Report) -> bool {
    if o.kind == "advisor" {
        let mut steps = o.steps.iter().flatten();
        return steps.any(|x| r.solved_by(&x.key, finding));
    }
    let rule = ANSWERS.iter().find(|(k, _)| {
        if k.ends_with('-') {
            finding.starts_with(k)
        } else {
            finding == *k
        }
    });
    rule.is_some_and(|(k, kinds)| {
        let product = || o.pid.as_deref() == finding.strip_prefix(k);
        kinds.contains(&o.kind.as_str()) && (!k.ends_with('-') || product())
    })
}
/// Two readings of the same aim count as one.
fn aim(kind: &str) -> &str {
    match kind {
        "mrr" => "rev",
        "runway" => "profit",
        k => k,
    }
}
/// Goals a quarter should carry: fewer when money is short or the last two plans didn't get done.
pub fn size(s: &GameState) -> usize {
    let last = s.exec.iter().flat_map(|e| e.hist.iter().take(2));
    let last: Vec<f64> = last.map(|h| *h.avg).collect();
    let weak = matches!(last[..], [a, b] if (a + b) / 2.0 < 0.55);
    if weak || pace(s, 0.0).months < SAFE_MONTHS {
        3
    } else {
        MOST
    }
}

fn spends(o: &Okr) -> bool {
    SPENDS.contains(&o.kind.as_str())
}
/// Whether a live goal is on pace.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GoalPace {
    /// the grade it should have by now: 70% is a good score for a stretch goal, times the part of the quarter gone
    due: f64,
    days_left: f64,
    k: &'static str,
}
/// How a goal fits the plan.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Fit {
    /// the advisor's urgent findings it works on
    solves: Vec<String>,
    /// it costs money the company doesn't have
    too_dear: bool,
    pace: GoalPace,
}
pub fn fit(s: &GameState, o: &Okr, score: f64, r: &Report) -> Fit {
    let day = *s.day;
    let left = s.date().map_or(0.0, |d| {
        let (y, m, _) = d.parts();
        let next = (m - 1) / 3 * 3 + 4;
        Date::civil(y + (next - 1) / 12, (next - 1) % 12 + 1, 1).days_since(d)
    });
    let start = o.start.or_else(|| s.exec.as_ref().map(|e| e.day));
    let start = start.map_or(day, |d| *d);
    let gone = (day - start) / (day - start + left).max(1.0);
    let due = 0.7 * gone;
    Fit {
        solves: r
            .problems()
            .filter(|f| solves(o, &f.id, r))
            .map(|f| f.id.clone())
            .collect(),
        too_dear: spends(o) && pace(s, 0.0).months < SAFE_MONTHS,
        pace: GoalPace {
            due,
            days_left: left,
            k: if score >= 0.7 {
                "done"
            } else if gone < 0.15 {
                "early"
            } else if score >= due {
                "ok"
            } else {
                "behind"
            },
        },
    }
}
/// The seat that speaks up about a finding.
const VOICE: [(&str, &str); 9] = [
    ("no-marketing", "marketing"),
    ("thin-growth", "marketing"),
    ("low-price-", "marketing"),
    ("ad-rate-", "marketing"),
    ("overdue-invoices", "finance"),
    ("client-work-return", "sales"),
    ("weak-security", "security"),
    ("execution", "exec"),
    ("management-delegation", "exec"),
];
fn voice(f: &Finding) -> &'static str {
    let named = VOICE.iter().find(|(k, _)| {
        if k.ends_with('-') {
            f.id.starts_with(k)
        } else {
            f.id == *k
        }
    });
    named.map_or_else(|| area_seat(f.area), |x| x.1)
}
/// The seat that answers for an area.
pub fn area_seat(a: Area) -> &'static str {
    match a {
        Area::Money => "finance",
        Area::Products => "product",
        Area::Tech => "eng",
        Area::People => "people",
        Area::Services => "coo",
    }
}
/// Each seat's most pressing finding.
pub fn worries(r: &Report) -> Vec<(&'static str, String)> {
    let mut out: Vec<(&'static str, String)> = Vec::new();
    for f in r.problems() {
        if !out.iter().any(|x| x.0 == voice(f)) {
            out.push((voice(f), f.id.clone()));
        }
    }
    out
}

/// Two goals that pull in opposite directions.
#[derive(Serialize)]
pub struct Clash {
    a: String,
    b: String,
    /// the one the strategist would keep, and why
    pick: String,
    why: FeedMessage,
}
/// Goals that save money, against those that spend it.
const SAVES: [&str; 2] = ["runway", "profit"];
/// The pairs that clash, and whether it is about money (or about a product's bugs and features).
fn sides<'a>(all: &'a [Okr], s: &GameState) -> Vec<(&'a Okr, &'a Okr, bool)> {
    let open = || all.iter().filter(|o| o.end.is_none());
    let mut out = Vec::new();
    let save = open().find(|o| SAVES.contains(&o.kind.as_str()));
    let spend = open().find(|o| spends(o) && o.kind != "pay");
    if let (Some(a), Some(b)) = (save, spend) {
        out.push((a, b, true));
    }
    for a in open().filter(|o| o.kind == "bugs" && o.pid.is_some()) {
        let more = open().find(|o| o.kind == "features" && o.pid == a.pid);
        if let Some(b) = more.filter(|_| s.products.iter().any(|p| Some(&p.id) == a.pid.as_ref())) {
            out.push((a, b, false));
        }
    }
    out
}
/// [#374] The strategist says which goal they would keep of two that pull in opposite directions. They read the
/// months of cash, or the bugs, as well as they judge.
pub fn clashes(s: &GameState, all: &[Okr], r: &Report) -> Vec<Clash> {
    let Some(j) = judge(s) else {
        return Vec::new();
    };
    let reads = |v: f64, what: &str, a: Area| {
        let skill = j.skill(a).clamp(0.0, 100.0) / 100.0;
        v * exp(0.3 * (1.0 - skill) * j.slip(what))
    };
    let each = sides(all, s).into_iter().map(|(a, b, money)| {
        let (first, why) = if money {
            let months = reads(pace(s, 0.0).months.min(99.0), "months", Area::Money);
            let urgent = r.critical().any(|f| solves(a, &f.id, r));
            if urgent || months < EASY_MONTHS {
                let n = ("n", fixed(months, 0).into());
                (
                    true,
                    msg(
                        "The money lasts about {{n}} months: spending more comes after that.",
                        &[n],
                    ),
                )
            } else {
                (
                    false,
                    msg(
                        "There is cash for over a year: saving now would only slow us down.",
                        &[],
                    ),
                )
            }
        } else {
            let p = s.products.iter().find(|p| Some(&p.id) == a.pid.as_ref());
            let bugs = reads(p.map_or(0.0, |p| *p.bugs), "bugs", Area::Tech);
            if bugs > 15.0 {
                (
                    true,
                    msg(
                        "New features on top of this many bugs bring users who leave.",
                        &[],
                    ),
                )
            } else {
                (
                    false,
                    msg("The bugs are under control: new features bring more.", &[]),
                )
            }
        };
        Clash {
            a: a.id.clone(),
            b: b.id.clone(),
            pick: if first { a } else { b }.id.clone(),
            why,
        }
    });
    each.collect()
}

/// The plan to propose: the most valuable goals first, counting once what two of them cover (greedy maximum
/// coverage: Nemhauser, Wolsey & Fisher 1978).
pub fn recommended(s: &mut GameState, goals: &[Okr]) -> Vec<Okr> {
    let r = Report::new(s).seen(s, None);
    let tight = pace(s, 0.0).months < SAFE_MONTHS;
    let plan = s.exec.as_ref().and_then(|e| e.strategy.as_ref());
    let fit = |kind: &str| {
        let kinds = plan.iter().flat_map(|p| p.kinds.iter().enumerate());
        let ours = kinds.filter(|(_, k)| aim(k) == aim(kind));
        ours.map(|(i, _)| if i == 0 { 2 } else { 1 }).max()
    };
    let worth = |o: &Okr| {
        let mut all = vec![(format!("say:{}", o.who), 1)];
        if let Some(v) = fit(&o.kind) {
            all.push((format!("fit:{}", aim(&o.kind)), v));
        }
        for f in r.problems().filter(|f| solves(o, &f.id, &r)) {
            let v = if f.severity == Severity::Critical {
                3
            } else {
                1
            };
            all.push((f.id.clone(), v));
        }
        all
    };
    // [#374] of two goals that pull in opposite directions, the one the strategist would keep
    let against = clashes(s, goals, &r);
    let lost = |o: &Okr| {
        let mine = |c: &Clash| (c.a == o.id || c.b == o.id) && c.pick != o.id;
        against.iter().any(mine)
    };
    let can = goals.iter().filter(|o| (!tight || !spends(o)) && !lost(o));
    let mut pool: Vec<(&Okr, Vec<(String, i32)>)> = can.map(|o| (o, worth(o))).collect();
    let (mut out, mut have): (Vec<Okr>, HashSet<String>) = Default::default();
    let most = size(s);
    while out.len() < most && !pool.is_empty() {
        let gain = |x: &(&Okr, Vec<(String, i32)>)| {
            let new = x.1.iter().filter(|(k, _)| !have.contains(k));
            new.map(|(_, v)| v).sum::<i32>()
        };
        let mut best = 0;
        for k in 1..pool.len() {
            if gain(&pool[k]) > gain(&pool[best]) {
                best = k;
            }
        }
        if gain(&pool[best]) < 1 && !out.is_empty() {
            break;
        }
        let (o, covers) = pool.remove(best);
        out.push(o.clone());
        have.extend(covers.into_iter().map(|x| x.0));
    }
    out
}
