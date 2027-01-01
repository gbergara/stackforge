//! [#374] What the strategist expects of the numbers, what they see coming, and how often they were right.
use serde::Serialize;

use crate::advisor::{Area, OPEN_ENDED, Report, done, full, live};
use crate::closing::recurring;
use crate::exec::goals;
use crate::feed::{feed, msg};
use crate::forecast::{ahead, cash_ahead, monthly};
use crate::goals::normal_at;
use crate::js::{euros, exp, grouped, pow, round, text};
use crate::json::Num;
use crate::planning::solves;
use crate::runway::{EASY_MONTHS, pace};
use crate::state::{
    FeedMessage, GameState, GameStateStratCall, GameStateStratTold, Person, Product,
};
use crate::strategist::{Judge, judge, strategist};

/// A followed piece of advice is judged after this many days.
const QUARTER: f64 = 90.0;
/// Calls kept, newest first.
const KEPT: usize = 40;
/// How much the weakest misreads a number (one standard deviation of its logarithm), as in the market advice.
const MISREAD: f64 = 0.3;
/// An 80% range ends this many standard deviations from the middle.
const Z80: f64 = 1.28;
/// The narrowest range anyone gives: this share to each side.
const NARROW: f64 = 0.02;
/// Days a piece of advice waits before it counts as ignored.
const PATIENCE: f64 = 60.0;
/// Morale from advice followed, and from a quarter of being ignored.
const HEARD: f64 = 1.0;
const IGNORED: f64 = 3.0;
/// A warning a month ahead is a bit harder to see than an ordinary problem; each month more adds this.
const FIRST_MONTH: f64 = 55.0;
const EACH_MONTH: f64 = 15.0;
const FAR: usize = 3;

/// The number a problem is judged by, in which area. One that ends in a dash is about a product.
const JUDGED: [(&str, &str, Area); 15] = [
    ("runway", "cash", Area::Money),
    ("no-income", "cash", Area::Money),
    ("overdue-invoices", "cash", Area::Money),
    ("one-off-cliff", "mrr", Area::Money),
    ("organic-stall", "mrr", Area::Money),
    ("cash-not-constraint", "cash", Area::Money),
    ("portfolio-ceiling", "mrr", Area::Products),
    ("industry-locks", "mrr", Area::Products),
    ("no-marketing", "mrr", Area::Products),
    ("no-new-product", "mrr", Area::Products),
    ("thin-growth", "mrr", Area::People),
    ("low-price-", "mrr", Area::Products),
    ("ad-rate-", "mrr", Area::Products),
    ("bugs-", "users", Area::Tech),
    ("debt-", "users", Area::Tech),
];

/// Where the number behind a problem stands and where the strategist expects it in three months, 8 times in 10.
#[derive(Clone, Serialize)]
pub struct Outlook {
    what: &'static str,
    /// the product, when it is about one
    pid: Option<String>,
    now: f64,
    lo: f64,
    hi: f64,
}
fn product<'a>(s: &'a GameState, id: &str) -> Option<&'a Product> {
    s.products.iter().find(|p| p.id == id)
}
/// What a number is today.
fn now(s: &GameState, what: &str, pid: Option<&str>) -> Option<f64> {
    Some(match (what, pid) {
        ("cash", _) => s.funds(),
        ("users", Some(id)) => *product(s, id)?.users,
        ("mrr", Some(id)) => *product(s, id)?.mrr,
        _ => recurring(s),
    })
}
/// Every fourth week of a product, ending with the last.
fn weeks(p: &Product, of: impl Fn(&crate::state::ProductHist) -> f64) -> Vec<f64> {
    let mut all: Vec<f64> = p.hist.iter().rev().step_by(4).map(of).collect();
    all.reverse();
    all
}
/// Where a number will really be in some months as far as its past tells, and how far off that may be.
fn path(s: &GameState, what: &str, pid: Option<&str>, months: f64) -> Option<(f64, f64)> {
    match (what, pid) {
        ("cash", _) => cash_ahead(s, months as usize).pop(),
        ("users", Some(id)) => ahead(&weeks(product(s, id)?, |h| *h.users), months),
        (_, Some(id)) => ahead(&weeks(product(s, id)?, |h| *h.mrr), months),
        _ => ahead(&monthly(&s.hist.mrr), months),
    }
}
/// Two significant figures, outwards: nobody forecasts to the cent.
fn rough(v: f64, to: fn(f64) -> f64) -> f64 {
    if v == 0.0 {
        return 0.0;
    }
    let unit = pow(10.0, v.abs().log10().floor() - 1.0);
    round(to(round(v / unit * 1e6) / 1e6) * unit)
}
/// Their range for a number. They misread it by how little they know, and are too sure of it: the ranges people call
/// 80% sure hold the truth much less often (Soll & Klayman 2004), here from half the times up to 80% for the best.
fn range(at: f64, off: f64, base: f64, skill: f64, slip: f64) -> (f64, f64) {
    let skill = skill.clamp(0.0, 100.0) / 100.0;
    let miss = MISREAD * (1.0 - skill);
    let middle = at + base * (exp(miss * slip) - 1.0);
    let wide = Z80 * (off * off + (miss * base) * (miss * base)).sqrt();
    let holds = 0.5 + 0.3 * skill;
    let sure = normal_at((1.0 + holds) / 2.0) / Z80;
    let half = (wide * sure).max(base * NARROW);
    (
        rough(middle - half, f64::floor),
        rough(middle + half, f64::ceil),
    )
}
fn outlook(s: &GameState, j: &Judge, problem: &str) -> Option<Outlook> {
    let rule = JUDGED.iter().find(|(k, ..)| {
        if k.ends_with('-') {
            problem.starts_with(k)
        } else {
            problem == *k
        }
    });
    let (k, what, area) = *rule?;
    let pid = k.ends_with('-').then(|| &problem[k.len()..]);
    s.company.as_ref()?;
    let today = now(s, what, pid)?;
    let (at, off) = path(s, what, pid, 3.0)?;
    let base = today.abs().max(at.abs());
    let slip = j.slip(&format!("{what}:{}", pid.unwrap_or_default()));
    let (lo, hi) = range(at, off, base, j.skill(area), slip);
    let floor = if what == "cash" { f64::MIN } else { 0.0 };
    Some(Outlook {
        what,
        pid: pid.map(str::to_owned),
        now: today,
        lo: lo.max(floor),
        hi: hi.max(floor),
    })
}
/// One for each problem that has a number with a past.
pub fn all<'a>(s: &GameState, j: &Judge, r: &'a Report) -> Vec<(&'a str, Outlook)> {
    let each = r.findings.iter();
    each.filter_map(|f| Some((f.id.as_str(), outlook(s, j, &f.id)?)))
        .collect()
}

/// A problem that isn't here yet.
#[derive(Serialize)]
pub struct Soon {
    pub id: String,
    area: Area,
    /// how many months away
    months: f64,
    pub title: FeedMessage,
    detail: FeedMessage,
    /// screen and tab
    go: &'static str,
}
/// The problems on their way that this strategist sees: the better they are, the earlier.
pub fn soon(s: &GameState, j: &Judge, r: &Report) -> Vec<Soon> {
    let mut out = Vec::new();
    let mut add = |id: String, area, months: usize, title, detail, go| {
        let hard = FIRST_MONTH + EACH_MONTH * (months as f64 - 1.0);
        if j.spots(&id, hard, area) {
            out.push(Soon {
                id,
                area,
                months: months as f64,
                title,
                detail,
                go,
            });
        }
    };
    if s.company.is_none() {
        return out;
    }
    let easy = EASY_MONTHS as usize;
    if pace(s, 0.0).months >= EASY_MONTHS {
        let gone = cash_ahead(s, easy + FAR);
        if let Some(k) = gone.iter().position(|x| x.0 < 0.0) {
            add(
                "soon-cash".into(),
                Area::Money,
                (k + 1).saturating_sub(easy).max(1),
                msg("Less than a year of cash", &[]),
                msg(
                    "Today's pace looks safe, but the taxes, raises and jobs that end in the coming months take more than comes in.",
                    &[],
                ),
                "finance",
            );
        }
    }
    let falls = |k: &usize| {
        let at = path(s, "mrr", None, *k as f64).map(|x| x.0);
        at.is_some_and(|v| v < recurring(s) * 0.95)
    };
    let falling = (1..=FAR).find(falls);
    if let Some(k) = falling.filter(|_| !r.has("organic-stall")) {
        add(
            "soon-mrr".into(),
            Area::Money,
            k,
            msg("Subscriptions down by more than 5%", &[]),
            msg(
                "The last months point down: find out which product loses customers before it shows in the accounts.",
                &[],
            ),
            "products",
        );
    }
    for p in live(s).filter(|p| !full(s, p)) {
        let most = p.market_size(s);
        let fills = |k: &usize| {
            let at = path(s, "users", Some(&p.id), *k as f64).map(|x| x.0);
            at.is_some_and(|v| v >= most)
        };
        if let Some(k) = (1..=FAR).find(fills) {
            add(
                format!("soon-full-{}", p.id),
                Area::Products,
                k,
                msg(
                    "The market for {{name}} will be full",
                    &[("name", p.name.clone().into())],
                ),
                msg(
                    "At this pace everyone who would use it will have it. Plan the next product or a wider market now.",
                    &[],
                ),
                "products",
            );
        }
    }
    out
}

/// How the advice you followed turned out.
#[derive(Serialize)]
pub struct Record<'a> {
    /// inside their range, out of those already judged
    right: usize,
    judged: usize,
    calls: &'a [GameStateStratCall],
    /// advice still waiting for you
    waiting: &'a [GameStateStratTold],
}
fn inside(c: &GameStateStratCall) -> Option<bool> {
    let (lo, hi, end) = (c.lo?, c.hi?, c.end?);
    Some(*end >= *lo && *end <= *hi)
}
pub fn record(s: &GameState) -> Record<'_> {
    let strat = s.strat.as_ref();
    let calls = strat.and_then(|x| x.calls.as_deref()).unwrap_or_default();
    let who = strategist(s).map(|p| &p.id);
    let theirs = || {
        calls
            .iter()
            .filter(|c| who.is_none_or(|w| c.by == *w))
            .filter_map(inside)
    };
    Record {
        right: theirs().filter(|ok| *ok).count(),
        judged: theirs().count(),
        calls,
        waiting: strat.and_then(|x| x.told.as_deref()).unwrap_or_default(),
    }
}

/// Every Monday: what came of advice followed a quarter ago, what you followed since, and what matters most now.
pub fn week(s: &mut GameState) {
    let Some(date) = s.date().filter(|d| d.weekday() == 1) else {
        return;
    };
    settle(s);
    let Some(who) = strategist(s).map(|p| p.id.clone()) else {
        if let Some(x) = &mut s.strat {
            (x.told, x.said) = (None, None);
        }
        return;
    };
    let all = Report::new(s);
    let mut open = goals(s).iter();
    let open = open.rfind(|o| o.kind == "advisor" && o.end.is_none());
    let seen = all.clone().seen(s, open);
    follow(s, &who, &all, &seen);
    let (_, month, day) = date.parts();
    if (month - 1) % 3 == 0 && day <= 7 {
        unheard(s, &who);
    }
    monday(s, &seen);
}
/// Judges the calls made a quarter ago.
fn settle(s: &mut GameState) {
    let Some(mut calls) = s.strat.as_mut().and_then(|x| x.calls.take()) else {
        return;
    };
    for c in &mut calls {
        if let Some(what) = c.what.clone().filter(|_| c.end.is_none()) {
            if *s.day - *c.day < QUARTER {
                continue;
            }
            match now(s, &what, c.pid.as_deref()) {
                Some(v) => c.end = Some(Num(round(v))),
                // the product is gone: nobody will ever know
                None => (c.what, c.lo, c.hi) = (None, None, None),
            }
        }
    }
    s.strat.get_or_insert_default().calls = Some(calls);
}
/// Writes down the advice followed since last week, and the advice given for the first time.
fn follow(s: &mut GameState, who: &str, all: &Report, seen: &Report) {
    let strat = s.strat.get_or_insert_default();
    let told = strat.told.take().unwrap_or_default();
    let (day, mut left, mut new) = (s.day, Vec::new(), Vec::new());
    for t in told.into_iter().filter(|t| t.by == who) {
        if done(s, &t.id) {
            new.push(t);
        } else if all.has(&t.f) {
            left.push(t);
        }
    }
    let heard = new.len() as f64;
    let new: Vec<GameStateStratCall> = new
        .into_iter()
        .map(|t| {
            let at = judge(s).and_then(|j| outlook(s, &j, &t.f));
            GameStateStratCall {
                id: t.id,
                f: t.f,
                by: t.by,
                day,
                l: t.l,
                what: at.as_ref().map(|o| o.what.to_owned()),
                from: at.as_ref().map(|o| Num(round(o.now))),
                lo: at.as_ref().map(|o| Num(o.lo)),
                hi: at.as_ref().map(|o| Num(o.hi)),
                pid: at.and_then(|o| o.pid),
                end: None,
            }
        })
        .collect();
    let mut calls = new;
    let old = s.strat.as_mut().and_then(|x| x.calls.take());
    calls.extend(old.into_iter().flatten());
    calls.truncate(KEPT);
    let fixes = seen.advice().filter(|(id, ..)| !OPEN_ENDED.contains(id));
    for (id, f, title) in fixes {
        let recent = |c: &GameStateStratCall| c.id == id && *day - *c.day <= QUARTER;
        if left.iter().any(|t| t.id == id) || calls.iter().any(recent) || done(s, id) {
            continue;
        }
        left.push(GameStateStratTold {
            id: id.to_owned(),
            f: f.to_owned(),
            by: who.to_owned(),
            day,
            l: title.clone().into(),
        });
    }
    let strat = s.strat.get_or_insert_default();
    strat.calls = (!calls.is_empty()).then_some(calls);
    strat.told = (!left.is_empty()).then_some(left);
    if heard > 0.0 {
        cheer(s, who, heard.min(3.0) * HEARD);
    }
}
fn cheer(s: &mut GameState, who: &str, by: f64) {
    if let Some(p) = s.people.iter_mut().find(|p| p.id == who) {
        p.morale = Num((*p.morale + by).clamp(0.0, 100.0));
    }
}
/// A quarter with advice waiting and none of it followed: people back decisions they had a say in (#352).
fn unheard(s: &mut GameState, who: &str) {
    let Some(x) = &s.strat else { return };
    let waits = |t: &GameStateStratTold| *s.day - *t.day >= PATIENCE;
    let heard = |c: &GameStateStratCall| c.by == who && *s.day - *c.day <= QUARTER + 7.0;
    let old = x.told.iter().flatten().filter(|t| waits(t)).count();
    if old == 0 || x.calls.iter().flatten().any(heard) {
        return;
    }
    let name = s.people.iter().find(|p| p.id == who);
    let name = name.map_or_else(String::new, |p| p.name.clone());
    cheer(s, who, -IGNORED);
    let head = msg(
        "{{name}} (CSO) feels ignored",
        &[("name", name.as_str().into())],
    );
    let body = msg(
        "You followed none of their advice this quarter. Still waiting: {{n}}. Their morale drops.",
        &[("n", (old as f64).into())],
    );
    feed(s, "", head, body, None, None);
}
fn away(s: &GameState, p: &Person) -> bool {
    let off = p.vac.as_ref();
    *p.sick > 0.0 || off.is_some_and(|v| *v.from <= *s.day && *v.to >= *s.day)
}
/// A number in words: money or people.
fn amount(what: &str, v: f64) -> String {
    if what == "users" {
        grouped(v)
    } else {
        euros(v)
    }
}
/// Their forecast in a sentence.
fn expects(o: &Outlook) -> FeedMessage {
    let v = [
        ("lo", amount(o.what, o.lo).into()),
        ("hi", amount(o.what, o.hi).into()),
    ];
    match o.what {
        "cash" => msg(
            "I expect between {{lo}} and {{hi}} in the bank in three months.",
            &v,
        ),
        "users" => msg(
            "I expect between {{lo}} and {{hi}} users in three months.",
            &v,
        ),
        _ => msg(
            "I expect between {{lo}} and {{hi}} a month from subscriptions in three months.",
            &v,
        ),
    }
}
/// Monday's mail: their most important point, when it has changed.
fn monday(s: &mut GameState, seen: &Report) {
    let Some(j) = judge(s).filter(|j| !away(s, j.who)) else {
        return;
    };
    let picked = s.exec.iter().filter(|e| e.held);
    let picked = picked.flat_map(|e| e.props.iter().filter(|o| e.picked.contains(&o.id)));
    let picked: Vec<_> = picked.filter(|o| o.end.is_none()).collect();
    let planned = |f: &str| picked.iter().any(|o| solves(o, f, seen));
    let point = seen.problems().find(|f| !planned(&f.id));
    let (id, title, body) = if let Some(f) = point {
        let detail = f.detail.clone();
        let body = match outlook(s, &j, &f.id) {
            Some(o) => {
                let v = [("detail", detail.into()), ("more", expects(&o).into())];
                msg("{{detail}} {{more}}", &v)
            }
            None => detail,
        };
        (f.id.clone(), f.title.clone(), body)
    } else if let Some(x) = soon(s, &j, seen).into_iter().next() {
        let v = [("detail", x.detail.into()), ("n", text(x.months).into())];
        let body = msg("{{detail}} Months away, as I see it: {{n}}.", &v);
        (x.id, x.title, body)
    } else {
        return;
    };
    let name = j.who.name.clone();
    let strat = s.strat.get_or_insert_default();
    if strat.said.as_ref() == Some(&id) {
        return;
    }
    strat.said = Some(id);
    let from = msg("{{name}}, CSO", &[("name", name.into())]);
    feed(s, "", title, body, None, Some(from));
}
