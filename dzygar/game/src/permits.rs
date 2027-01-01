//! [#18] Work permits: who needs one, the best way to get it, and starting it.
use serde::Serialize;

use crate::careers::log_career;
use crate::crew::department;
use crate::feed::{feed, msg};
use crate::hiring::admit;
use crate::js::{Date, euros, ln, round, text};
use crate::json::Num;
use crate::leavers::first_word;
use crate::living::Place;
use crate::money::spend;
use crate::relocation::granted;
use crate::rng::fnv;
use crate::state::{FeedMessage, GameState, GameStateResidence, Permit, PermitLog};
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
pub fn accession(s: &GameState, cc: &str) -> Option<f64> {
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
pub fn in_eea(s: &GameState, cc: &str, d: f64) -> bool {
    let law = &tables().permits;
    let from = law.eea_from.get(cc).copied().or_else(|| accession(s, cc));
    let to = law.eea_to.get(cc).copied().unwrap_or(99_999_999.0);
    from.is_some_and(|from| d >= from) && d < to
}
/// Whether a citizen of one country can live and set up a business in another.
pub fn free_to_settle(s: &GameState, cc: &str, dest: &str) -> bool {
    let d = today(s);
    let union = dest != "CH" && cc != "CH" && in_eea(s, cc, d) && in_eea(s, dest, d);
    union || free_to_work(s, cc, dest, d)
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
pub fn ways(s: &GameState, w: &Worker, dest: &str, moves: bool, d: f64) -> Vec<Way> {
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
            let date = d as i64;
            let (now, m, day) = (date / 10_000, date / 100 % 100, date % 100);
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
/// A way to a permit, for the page about a country.
#[derive(Serialize)]
pub struct Open {
    name: &'static str,
    days: f64,
    refuse: f64,
    fee: f64,
}
/// The ways open to a newcomer in the middle of a year.
pub fn routes(s: &GameState, w: &Worker, dest: &str, y: f64) -> Vec<Open> {
    let all = ways(s, w, dest, false, y * 10_000.0 + 701.0).into_iter();
    all.map(|x| Open {
        name: &x.route.name,
        days: x.days,
        refuse: x.refuse,
        fee: x.route.fee,
    })
    .collect()
}
/// The best way to a permit: the least likely to be refused, then the fastest. Nothing when none is needed.
pub fn needed(s: &GameState, w: &Worker, dest: &str, moves: bool) -> Option<Way> {
    if free_to_work(s, w.cc, dest, today(s)) {
        return None;
    }
    let cost = |x: &Way| x.refuse * 365.0 + x.days;
    let all = ways(s, w, dest, moves, today(s)).into_iter();
    all.min_by(|a, b| cost(a).total_cmp(&cost(b)))
}
/// What asking for it means, in a line.
pub fn line(w: &Way, dest: &str) -> FeedMessage {
    msg(
        "Needs a work permit in {{country}}: {{route}}, about {{days}} days, {{fee}} in fees, {{refused}}% refused.",
        &[
            ("country", tables().country_name(dest).into()),
            ("route", msg(&w.route.name, &[]).into()),
            ("days", w.days.into()),
            ("fee", euros(w.route.fee).into()),
            ("refused", round(w.refuse * 100.0).into()),
        ],
    )
}
/// Pays the fees and asks for the permit; who it's for joins or moves when it's granted.
pub fn start(s: &mut GameState, x: Permit, dest: &str, w: &Way) -> Permit {
    let r = w.route;
    let days = if r.need.as_deref() == Some("h1b") {
        w.days
    } else {
        round(s.rng().range(r.days.0, r.days.1))
    };
    let p = Permit {
        id: s.uid("wp"),
        dest: dest.into(),
        route: r.id.clone(),
        route_name: r.name.clone(),
        start: s.day,
        ready: Num(*s.day + days),
        refuse: Num(w.refuse),
        fee: Num(r.fee),
        ..x
    };
    if r.fee > 0.0 {
        let note = format!("{} for {}", r.name, p.name);
        spend(s, "Recruiting|Work permits", r.fee, note, false);
    }
    s.permits.get_or_insert_default().push(p.clone());
    p
}

/// [#104] What an authority decided, kept for Countries.
fn log(s: &mut GameState, x: &Permit, ok: bool) {
    let all = s.permit_log.get_or_insert_default();
    all.push(PermitLog {
        kind: x.kind.clone(),
        dest: x.dest.clone(),
        route_name: x.route_name.clone(),
        start: x.start,
        ready: x.ready,
        ok,
        decided: s.day,
    });
    if all.len() > 30 {
        all.remove(0);
    }
}
/// Your own permit to buy a home or to live in a country.
fn yours(s: &mut GameState, x: &Permit, ok: bool) {
    log(s, x, ok);
    let stay = x.kind == "stay";
    let v = [
        ("country", tables().country_name(&x.dest).into()),
        ("route", msg(&x.route_name, &[]).into()),
    ];
    let office = if stay {
        "Immigration office"
    } else {
        "Government office"
    };
    let from = Some(msg(office, &[]));
    if !ok {
        let head = if stay {
            "Your residence permit for {{country}} was refused"
        } else {
            "Your permit to buy in {{country}} was refused"
        };
        let body = "The {{route}} was turned down. The fees aren't refunded; you can apply again from Countries.";
        let (head, body) = (msg(head, &v[..1]), msg(body, &v[1..]));
        return feed(s, "bad", head, body, None, from);
    }
    let (head, body) = if stay {
        let kind = x.stay.clone().unwrap_or_else(|| "self".into());
        let nomad = kind == "nomad";
        let right = GameStateResidence {
            name: x.route_name.clone(),
            kind,
            since: s.day,
        };
        let all = s.residence.get_or_insert_default();
        all.insert(x.dest.clone(), right);
        (
            "Your residence permit for {{country}} came through",
            if nomad {
                "{{route}}: you can move there now and work for employers and clients abroad, but not run a company there."
            } else {
                "{{route}}: you can move there now, freelance and register a company there."
            },
        )
    } else {
        let until = Num(*s.day + 365.0);
        let all = s.buy_permits.get_or_insert_default();
        all.insert(x.dest.clone(), until);
        (
            "Your permit to buy in {{country}} came through",
            "{{route}}: you can buy a home there in the next 12 months.",
        )
    };
    let (head, body) = (msg(head, &v[..1]), msg(body, &v[1..]));
    feed(s, "good", head, body, None, from);
}
/// Work permits decided today: hires join, moves happen, refusals are explained. And countries joining the EU.
pub fn decided(s: &mut GameState) {
    let now = today(s);
    for (cc, _) in &tables().permits.candidates {
        if accession(s, cc) == Some(now) {
            let head = msg(
                "{{country}} joins the EU",
                &[("country", tables().country_name(cc).into())],
            );
            let body = msg(
                "Its citizens can work in most member states without a permit in {{years}} years (Germany and Austria after 7), and EU citizens can work there from today.",
                &[("years", WAIT.1.into())],
            );
            feed(s, "", head, body, None, None);
        }
    }
    let day = s.day;
    let Some(all) = &mut s.permits else { return };
    let due: Vec<_> = all.extract_if(.., |x| *x.ready <= *day).collect();
    for x in due {
        let yes = |s: &mut GameState| s.rng().chance(1.0 - *x.refuse);
        if x.kind == "prop" || x.kind == "stay" {
            let ok = yes(s);
            yours(s, &x, ok);
            continue;
        }
        let country = tables().country_name(&x.dest);
        let route = || ("route", msg(&x.route_name, &[]).into());
        let refused = |s: &mut GameState, name: &str, body| {
            let v = [("name", name.into())];
            let head = msg("{{name}}'s work permit was refused", &v);
            feed(s, "bad", head, body, None, None);
        };
        if x.kind == "move" {
            let i = s.people.iter().position(|p| Some(&p.id) == x.pid.as_ref());
            let o = s.offices.iter().find(|o| Some(&o.id) == x.office.as_ref());
            // they left, or the office is gone: nothing to do
            let (Some(i), Some(office)) = (i, o.map(|o| o.id.clone())) else {
                continue;
            };
            if yes(s) {
                let pay = x.salary.unwrap_or(s.people[i].salary);
                granted(s, i, &office, *pay, true);
                continue;
            }
            let note = format!("Work permit for {country} refused");
            log_career(s, i, "no", note, None);
            let name = s.people[i].name.clone();
            let v = [
                route(),
                ("country", country.into()),
                ("first", first_word(&name).into()),
            ];
            let body = "The {{route}} for {{country}} was turned down, so {{first}} stays where they are. You paid the fees; you can try again from their card.";
            refused(s, &name, msg(body, &v));
            continue;
        }
        let Some(h) = x.hire.clone() else { continue };
        if yes(s) {
            admit(s, h, 0.0);
            continue;
        }
        let v = [route(), ("country", country.into())];
        let body = "The {{route}} for {{country}} was turned down, so they can't join. You could still hire them remote, from where they live.";
        refused(s, &x.name, msg(body, &v));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn game(seed: f64) -> GameState {
        GameState {
            seed: Num(seed),
            ..GameState::default()
        }
    }
    #[test]
    fn free_movement_follows_the_real_dates() {
        let s = game(7.0);
        let cases = [
            ("FR", "ES", 19_900_101.0, false), // Spain joined in 1986; workers free from 1992
            ("FR", "ES", 19_960_101.0, true),
            ("NO", "SE", 19_700_101.0, true), // Nordic passport union
            ("IE", "GB", 20_250_101.0, true), // Common Travel Area
            ("PL", "GB", 20_040_601.0, true), // the 2004, 2007 and 2013 enlargements, country by country
            ("PL", "ES", 20_050_601.0, false),
            ("PL", "ES", 20_060_601.0, true),
            ("PL", "DE", 20_100_101.0, false),
            ("PL", "DE", 20_110_601.0, true),
            ("RO", "ES", 20_100_101.0, true),
            ("RO", "ES", 20_120_101.0, false), // Spain asked Romanians for permits again, 2011–2013
            ("BG", "ES", 20_120_101.0, true),
            ("HR", "DE", 20_140_101.0, false),
            ("HR", "DE", 20_160_101.0, true),
            ("ES", "GB", 20_201_201.0, true), // Brexit
            ("ES", "GB", 20_210_201.0, false),
            ("GB", "ES", 20_210_201.0, false),
            ("DE", "CH", 20_000_101.0, false),
            ("DE", "CH", 20_080_101.0, true),
            ("PL", "CH", 20_080_101.0, false),
        ];
        for (cc, dest, day, free) in cases {
            assert_eq!(free_to_work(&s, cc, dest, day), free, "{cc} {dest} {day}");
        }
        assert!(!in_eea(&s, "PL", 20_030_101.0) && in_eea(&s, "PL", 20_040_501.0));
    }
    #[test]
    fn new_members_join_after_2026_and_differ_by_game() {
        let all = &tables().permits.candidates;
        let days = |seed: f64| -> Vec<Option<f64>> {
            let s = game(seed);
            all.iter().map(|(cc, _)| accession(&s, cc)).collect()
        };
        assert!(all.iter().all(|(cc, _)| cc != "RU"));
        assert!(days(7.0).iter().flatten().all(|d| *d > 20_270_000.0));
        assert_eq!(days(7.0), days(7.0));
        assert_ne!(days(7.0), days(8.0));
        // workers of a new member are free in Spain after 2 years and in Germany after 7
        let s = game(7.0);
        let from = accession(&s, "ME").expect("Montenegro joins in this game");
        let free =
            |cc: &str, dest: &str, years: f64| free_to_work(&s, cc, dest, from + years * 10_000.0);
        assert!(free("ES", "ME", 0.0));
        assert!(!free("ME", "ES", 1.0) && free("ME", "ES", 2.0));
        assert!(!free("ME", "DE", 5.0) && free("ME", "DE", 7.0));
    }
}
