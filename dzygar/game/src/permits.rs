//! [#18] Work permits: who needs one, the best way to get it, and starting it (`src/engine/permits.ts`).
use crate::crew::department;
use crate::js::{Date, ln, round, text};
use crate::json::Num;
use crate::living::Place;
use crate::money::spend;
use crate::rng::fnv;
use crate::state::{GameState, PendingHire, Permit};
use crate::tables::{Route, interp, tables};

/// EU citizens could work in Switzerland, then without the quotas.
const SWISS: (f64, f64) = (20_020_601.0, 20_070_601.0);
const NORDIC: [&str; 5] = ["DK", "FI", "IS", "NO", "SE"];
/// Years a new member's workers wait, in the strictest countries and the rest.
const WAIT: (f64, f64) = (7.0, 2.0);

/// Today as a number: 20040501.
pub fn today(s: &GameState) -> f64 {
    let (y, m, d) = s.date().map_or((1996, 1, 1), Date::parts);
    (y * 10_000 + m * 100 + d) as f64
}
/// The day a candidate joins the EU in this game, if it ever does.
fn accession(s: &GameState, cc: &str) -> Option<f64> {
    let (_, rate) = tables().permits.candidates.iter().find(|(c, _)| c == cc)?;
    let u = (f64::from(fnv(&format!("{}:eu:{cc}", text(*s.seed)))) + 0.5) / 4_294_967_296.0;
    let t = 2_027.0 + -ln(1.0 - u) / rate;
    if t >= 2_100.0 {
        return None;
    }
    let y = t.floor();
    Some(if t - y < 0.5 {
        y * 10_000.0 + 701.0
    } else {
        (y + 1.0) * 10_000.0 + 101.0
    })
}
fn in_eea(s: &GameState, cc: &str, d: f64) -> bool {
    let law = &tables().permits;
    let from = law.eea_from.get(cc).copied().or_else(|| accession(s, cc));
    let to = law.eea_to.get(cc).copied().unwrap_or(99_999_999.0);
    from.is_some_and(|from| d >= from) && d < to
}
/// Whether a citizen of one country can work in another without a permit.
pub fn free_to_work(s: &GameState, cc: &str, dest: &str, d: f64) -> bool {
    if cc == dest || (NORDIC.contains(&cc) && NORDIC.contains(&dest)) {
        return true;
    }
    if matches!((cc, dest), ("GB", "IE") | ("IE", "GB")) {
        return true;
    }
    let law = &tables().permits;
    let wait = law
        .transitions
        .iter()
        .find(|x| x.group.iter().any(|c| c == cc));
    if dest == "CH" {
        if d < SWISS.0 || !in_eea(s, cc, d) || !law.eea_from.contains_key(cc) {
            return false;
        }
        return d >= wait.map_or(SWISS.1, |t| t.at.get("CH").copied().unwrap_or(t.dflt));
    }
    if cc == "CH" {
        return d >= SWISS.0 && in_eea(s, dest, d);
    }
    if !in_eea(s, cc, d) || !in_eea(s, dest, d) {
        return false;
    }
    if let Some(t) = wait {
        let shut = |g: &crate::tables::Gap| g.cc == cc && g.dest == dest && d >= g.from && d < g.to;
        return !t.gaps.iter().any(shut) && d >= t.at.get(dest).copied().unwrap_or(t.dflt);
    }
    if law.eea_from.contains_key(cc) || !law.eea_from.contains_key(dest) {
        return true;
    }
    let years = if matches!(dest, "DE" | "AT") {
        WAIT.0
    } else {
        WAIT.1
    };
    accession(s, cc).is_none_or(|from| d >= from + years * 10_000.0)
}
/// The salary an EU Blue Card asks for in a country, a year.
fn blue_card(s: &GameState, dest: &str, y: f64) -> f64 {
    let y = y.clamp(2_012.0, 2_025.0);
    let german = tables().permits.blue.iter().find(|(from, _)| *from == y);
    let level = |cc: &str| s.pay_level(Place::Country(cc));
    let here = (german.map_or(0.0, |x| x.1) * level(dest)) / level("DE").max(0.05);
    round(here / 100.0) * 100.0
}

/// Who asks for a permit.
pub struct Worker<'a> {
    pub cc: &'a str,
    pub role: &'a str,
    pub salary: f64,
    /// days with you
    pub tenure: f64,
}
/// A way to get one: how long it takes and how likely a refusal is.
pub struct Way {
    pub route: &'static Route,
    pub days: f64,
    pub refuse: f64,
}
fn ways(s: &GameState, w: &Worker, dest: &str, moves: bool) -> Vec<Way> {
    let d = today(s);
    let y = (d / 10_000.0).floor();
    let year = w.salary * 12.0;
    let law = &tables().permits;
    let rest = if in_eea(s, dest, d) {
        &law.eu
    } else {
        &law.other
    };
    let mut out = Vec::new();
    for r in law.routes.get(dest).unwrap_or(rest) {
        if r.from.is_some_and(|x| d < x) || r.to.is_some_and(|x| d >= x) {
            continue;
        }
        let open = match r.need.as_deref() {
            Some("ict") => moves && w.tenure >= r.months.unwrap_or(12.0) * 30.4,
            Some("blue") => year >= blue_card(s, dest, y),
            Some("km") => year >= interp(&law.km, y),
            Some("eng") => matches!(department(w.role), "eng" | "ops" | "qa"),
            Some("min") => year >= interp(&r.min, y),
            _ => true,
        };
        if !open {
            continue;
        }
        let (mut days, mut refuse) = (round((r.days.0 + r.days.1) / 2.0), r.refuse);
        if r.need.as_deref() == Some("h1b") {
            // you register in March and start on 1 October; after March you wait for next year's lottery
            let (now, m, day) = s.date().map_or((1996, 1, 1), Date::parts);
            let asked = if m * 100 + day < 401 { now } else { now + 1 };
            let wait = Date::civil(asked, 10, 1).days_since(Date::civil(now, m, day));
            let odds = law.h1b.iter().find(|x| x.0 == asked as f64);
            days = wait.max(30.0);
            refuse = 1.0 - odds.map_or(0.35, |x| x.1);
        }
        out.push(Way {
            route: r,
            days,
            refuse,
        });
    }
    out
}
/// The best way to a permit: the least likely to be refused, then the fastest. Nothing when none is needed.
pub fn needed(s: &GameState, w: &Worker, dest: &str, moves: bool) -> Option<Way> {
    if free_to_work(s, w.cc, dest, today(s)) {
        return None;
    }
    let cost = |x: &Way| x.refuse * 365.0 + x.days;
    let all = ways(s, w, dest, moves).into_iter();
    all.min_by(|a, b| cost(a).total_cmp(&cost(b)))
}
/// Pays the fees and asks for the permit; the hire joins when it's granted.
pub fn start(s: &mut GameState, h: PendingHire, dest: &str, w: &Way) -> Permit {
    let r = w.route;
    let days = if r.need.as_deref() == Some("h1b") {
        w.days
    } else {
        round(s.rng().range(r.days.0, r.days.1))
    };
    let p = Permit {
        id: s.uid("wp"),
        kind: "hire".into(),
        name: h.a.name.clone(),
        cc: h.a.cc.clone(),
        dest: dest.into(),
        route: r.id.clone(),
        route_name: r.name.clone(),
        start: s.day,
        ready: Num(*s.day + days),
        refuse: Num(w.refuse),
        fee: Num(r.fee),
        hire: Some(h),
        ..Permit::default()
    };
    if r.fee > 0.0 {
        let note = format!("{} for {}", r.name, p.name);
        spend(s, "Recruiting|Work permits", r.fee, note, false);
    }
    s.permits.get_or_insert_default().push(p.clone());
    p
}
