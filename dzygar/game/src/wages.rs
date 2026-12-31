//! Pay moves with demand for software (`wageTick` in `src/engine/wages.ts`).
use serde::Serialize;

use crate::crew::is_founder;
use crate::feed::msg;
use crate::js::{exp, ln, pow, round};
use crate::json::Num;
use crate::living::OTHER_COUNTRY;
use crate::money::demand;
use crate::state::{FeedMessage, GameState, GameStateWagesH};
use crate::tables::{interp, tables};

/// [#91] An Ornstein–Uhlenbeck process around the technology cycle: pull, noise and how much demand counts.
const PULL: f64 = 1.2;
const NOISE: f64 = 0.05;
const DEMAND: f64 = 0.18;

/// Where pay is heading: above normal while software is in demand.
fn normal(s: &GameState) -> f64 {
    DEMAND * ln(demand(s.year()).max(0.3))
}
/// How far a country's pay is from its trend: people are easier to poach where it is above.
pub fn heat(s: &GameState, cc: &str) -> f64 {
    let now = s.wages.as_ref().and_then(|w| w.x.get(cc));
    now.map_or_else(|| normal(s), |v| **v)
}
/// Today's pay times this, some months from now: most likely, and four times in five between the other two.
#[derive(Clone, Copy, Serialize)]
pub struct Outlook {
    pub mid: f64,
    pub lo: f64,
    pub hi: f64,
}
/// The country's own path, Spanish pay growth, and the process above given where it is now (Vasicek 1977).
pub fn outlook(s: &GameState, cc: &str, months: f64) -> Outlook {
    let t = months / 12.0;
    let now = s.wages.as_ref().and_then(|w| w.x.get(cc));
    let (now, to) = (now.map_or(0.0, |v| **v), normal(s));
    let then = to + (now - to) * exp(-PULL * t);
    let month = s.date().map_or(1, |d| d.parts().1);
    let y = s.year() + (month - 1) as f64 / 12.0;
    let path = tables().wages.get(cc);
    let at = |y: f64| path.map_or(OTHER_COUNTRY, |p| interp(&p.path, y));
    let mid = (at(y + t) / at(y)) * pow(1.018, t) * exp(then - now);
    let sd = (NOISE * NOISE * (1.0 - exp(-2.0 * PULL * t)) / (2.0 * PULL)).sqrt();
    Outlook {
        mid,
        lo: mid * exp(-1.281_6 * sd),
        hi: mid * exp(1.281_6 * sd),
    }
}
/// How many times today's pay a year from now, most likely.
pub fn next_year(s: &GameState, cc: &str) -> f64 {
    outlook(s, cc, 12.0).mid
}
/// How tight a country's job market is, in a word, and whether that is good for you.
#[derive(Clone, Serialize)]
pub struct Heat {
    l: FeedMessage,
    k: &'static str,
}
pub fn mood(s: &GameState, cc: &str) -> Heat {
    let (l, k) = match heat(s, cc) {
        v if v > 0.05 => (msg("Hot", &[]), "bad"),
        v if v > 0.015 => (msg("Warm", &[]), "warn"),
        v if v < -0.05 => (msg("Cold", &[]), "good"),
        v if v < -0.015 => (msg("Cool", &[]), "good"),
        _ => (msg("Balanced", &[]), ""),
    };
    Heat { l, k }
}
/// Points of history kept, one every four weeks.
const HISTORY: usize = 420;

pub fn wages(s: &mut GameState) {
    if *s.day % 7.0 != 0.0 {
        return;
    }
    let mut w = s.wages.take().unwrap_or_default();
    let dt = 7.0 / 365.0;
    let target = normal(s);
    for c in tables().wages.rows.iter().filter(|c| c.now.is_some()) {
        let x = w.x.get(&c.cc).map_or(target, |v| **v);
        let next = x + PULL * (target - x) * dt + NOISE * dt.sqrt() * s.rng().gauss(0.0, 1.0);
        w.x.insert(c.cc.clone(), Num(next));
    }
    s.wages = Some(w);
    if *s.day % 28.0 != 0.0 {
        return;
    }
    let staff: Vec<_> = s.people.iter().filter(|p| !is_founder(p)).collect();
    let against = |p: &crate::state::Person| {
        let manages = p.track == "mgr" && *p.level >= 3.0;
        *p.salary
            / s.market_role(s.pay_place(p), &p.role, *p.level, manages)
                .max(1.0)
    };
    let mean = staff.iter().fold(0.0, |a, p| a + against(p)) / staff.len() as f64;
    let short = |v: f64| Num(round(v * 1e4) / 1e4);
    let compa = (!staff.is_empty()).then(|| short(mean));
    let d = s.day;
    if let Some(w) = &mut s.wages {
        let x = w.x.iter().map(|(cc, v)| (cc.clone(), short(**v))).collect();
        w.h.push(GameStateWagesH { d, x, compa });
        if w.h.len() > HISTORY {
            w.h.remove(0);
        }
    }
}
