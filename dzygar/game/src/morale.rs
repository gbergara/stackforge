//! What moves people's morale.
use crate::careers::next_step_ready;
use crate::crew::{Roster, is_founder, lead_share, pc_output, pc_speed};
use crate::events::{EVENTS, Event};
use crate::js::round;
use crate::json::Num;
use crate::meeting::word;
use crate::state::{ExitRecSnapGear, GameState, Office, Person};
use crate::tables::tables;

/// All-hands medals: gold, silver and bronze.
const MEDALS: [(&str, f64); 3] = [("🥇", 6.0), ("🥈", 5.0), ("🥉", 4.0)];
/// The longest an event can matter: its own effect, and people getting used to a repeated one.
const EVENT_MEMORY: f64 = 180.0;

/// What working at an office does: more in your own, by its condition, and less with builders in.
pub fn from_office(s: &GameState, o: &Office) -> f64 {
    let works = o.reno_until.is_some_and(|d| *d != 0.0 && *s.day < *d);
    let usual = if o.kind == "cowork" { 2.0 } else { 4.0 };
    usual + round((*o.cond - 60.0) / 10.0) - if works { 3.0 } else { 0.0 }
}
fn office(s: &GameState, p: &Person) -> f64 {
    let id = p.office.as_ref().unwrap_or(&s.hq);
    let own = s.offices.iter().find(|o| o.id == *id);
    let Some(o) = own.or_else(|| s.main_office()) else {
        return 0.0;
    };
    let mode = p.mode.as_deref();
    if mode == Some("remote") {
        return 0.0;
    }
    let m = from_office(s, o);
    if mode == Some("hybrid") {
        round(m / 2.0)
    } else {
        m
    }
}
/// Points of ergonomics of a chair, a desk and what's on it (Rempel et al. 1999).
pub fn comfort(g: &ExitRecSnapGear) -> f64 {
    let t = tables();
    t.gear(&g.chair).ergo + t.gear(&g.desk).ergo + t.gear(g.per.as_deref().unwrap_or_default()).ergo
}
fn equipment(s: &GameState, p: &Person) -> f64 {
    let g = &p.gear;
    let output = pc_output(pc_speed(s, &g.pc));
    let ergo = comfort(g);
    let screens = if *g.mon_n > 1.0 { 1.0 } else { 0.0 };
    (2.0 * (output - 1.0) * 25.0 + ergo * 0.5 + screens).clamp(-4.0, 4.0)
}
/// The best perk of each group.
pub fn perks(s: &GameState) -> f64 {
    let mut best: Vec<(&str, f64)> = Vec::new();
    for k in s.perks.iter().filter_map(|id| tables().perks.get(id)) {
        match best.iter_mut().find(|(g, _)| *g == k.group) {
            Some((_, v)) => *v = v.max(k.morale),
            None => best.push((&k.group, k.morale.max(0.0))),
        }
    }
    best.iter().fold(0.0, |a, (_, v)| a + v)
}
/// Something lifts or hurts someone, from one day to the next.
pub fn set_morale(p: &mut Person, by: f64) {
    p.morale = Num((*p.morale + by).clamp(1.0, 100.0));
}
pub fn on_holiday(s: &GameState, p: &Person) -> bool {
    p.vac
        .as_ref()
        .is_some_and(|v| (*v.from..=*v.to).contains(&*s.day))
}
fn holidays(s: &GameState, p: &Person) -> f64 {
    if on_holiday(s, p) {
        return 8.0;
    }
    match p.vac_end.map(|end| *s.day - *end) {
        Some(k) if (0.0..30.0).contains(&k) => round(6.0 * (1.0 - k / 30.0)),
        _ => 0.0,
    }
}
/// People were let go, or will be soon: it fades over a year.
pub fn job_cuts(s: &GameState) -> f64 {
    let soon = if s.layoff_notice.is_some() { 15.0 } else { 0.0 };
    let cuts = s.layoffs.iter().flatten().fold(soon, |v, r| {
        let age = *s.day - *r.d;
        if age >= 365.0 {
            return v;
        }
        let care = if r.care == Some(true) { 0.67 } else { 1.0 };
        let hit = (8.0 + 90.0 * (*r.n / r.of.max(1.0))).min(35.0) * care;
        v + hit * (1.0 - age / 365.0)
    });
    -cuts.min(45.0)
}
fn recognition(s: &GameState, p: &Person) -> f64 {
    let stars = p.log.iter().flatten().filter(|e| e.k == "star");
    stars.fold(0.0, |best: f64, e| {
        let age = *s.day - *e.d;
        let medal = MEDALS.iter().find(|(m, _)| e.t.starts_with(m));
        match medal.filter(|_| age < 91.0) {
            Some((_, v)) => best.max(v * (1.0 - age / 91.0)),
            None => best,
        }
    })
}
pub fn event_glow(s: &GameState, p: &Person) -> f64 {
    let went = |e: &&crate::state::CoEvent| {
        let age = *s.day - *e.day;
        if !(0.0..EVENT_MEMORY).contains(&age) {
            return false;
        }
        match (&e.who, e.team.as_ref().filter(|t| !t.is_empty())) {
            (Some(who), _) => who.contains(&p.id),
            (None, None) => true,
            (None, Some(t)) => {
                let team = s.teams.iter().find(|x| x.id == *t);
                team.is_some_and(|x| x.members.contains(&p.id))
            }
        }
    };
    let mine: Vec<_> = s.events.iter().flatten().filter(went).collect();
    let mut v = 0.0;
    for e in &mine {
        let Some(Event { lift, days, .. }) = EVENTS.iter().find(|x| x.k == e.k) else {
            continue;
        };
        let age = *s.day - *e.day;
        if age >= *days || *p.hired > *e.day {
            continue;
        }
        let again = mine
            .iter()
            .any(|x| x.k == e.k && *x.day < *e.day && *e.day - *x.day < 90.0);
        v += e.lift.map_or(*lift, |l| *l) * (1.0 - age / days) * if again { 0.5 } else { 1.0 };
    }
    f64::min(10.0, v)
}
/// The founder's own life: what they take home, their home and their car.
fn own_life(s: &GameState) -> f64 {
    if s.money_stress() {
        return -8.0;
    }
    let pays = s.income().max(1.0) / s.living_cost();
    (4.0 * pays.max(0.25).log2()).clamp(-6.0, 5.0) + home_comfort(s)
}
/// What living in a kind of home does, by its condition.
pub fn from_home(kind: &str, cond: f64) -> f64 {
    let home = tables().homes.get(kind).map_or(0.0, |h| h.mor);
    home + round((cond - 60.0) / 20.0)
}
/// Your home and your car.
pub fn home_comfort(s: &GameState) -> f64 {
    let car = s.car.as_ref().and_then(|c| tables().cars.get(&c.id));
    let owns = if s.home.own { 1.0 } else { 0.0 };
    from_home(&s.home.id, s.home.cond.map_or(60.0, |c| *c)) + car.map_or(0.0, |c| c.mor) + owns
}

impl GameState {
    /// The main office, or the first one.
    pub fn main_office(&self) -> Option<&Office> {
        self.headquarters().or_else(|| self.offices.first())
    }
}

/// Months since someone's last raise or promotion.
pub fn since_raise(s: &GameState, p: &Person) -> f64 {
    let day = *s.day;
    let log = p.log.as_deref().unwrap_or_default();
    let raised = |e: &&crate::state::CareerEv| {
        (e.k == "pay" && *e.sal > e.was.map_or(0.0, |w| *w)) || e.k == "promo"
    };
    let known = if log.is_empty() { day - 365.0 } else { -1e9 };
    let raises = log.iter().filter(raised);
    let last = raises.fold(p.hired.max(known), |a, e| a.max(*e.d));
    (day - last) / 30.4
}

/// Everything that moves someone's morale now, by name. `team` is theirs, from the roster.
pub fn parts(s: &GameState, team: &Roster, i: usize) -> Vec<(&'static str, f64)> {
    let p = &s.people[i];
    let mut out = Vec::with_capacity(12);
    let mut add = |k: &'static str, v: f64| {
        if v.abs() >= 0.05 {
            out.push((k, v));
        }
    };
    let founder = is_founder(p);
    if founder {
        add("Base", 75.0);
        add("Your income and life", own_life(s));
        if s.employment.is_some() {
            add("A day job on the side", -6.0);
        }
    } else {
        add("Base", 70.0);
        let gap = *p.salary / s.local_market(p, *p.level).max(1.0) - 1.0;
        add("Pay vs market", 40.0 * gap);
        // [M85] after 18 months without a raise, each further 6 months costs 2 (Adams 1963, equity theory)
        let stale = since_raise(s, p);
        if stale > 18.0 {
            let costs = (2.0 * ((stale - 18.0) / 6.0).ceil()).min(8.0);
            add(
                "No raise in a while",
                -costs * if gap > 0.1 { 0.5 } else { 1.0 },
            );
        }
        let mut best = 0.0;
        for x in team.mates(i).iter().filter(|m| **m != i) {
            let x = &s.people[*x];
            if *x.lead > best && lead_share(x) > 0.0 {
                best = *x.lead;
            }
        }
        if best > 0.0 {
            add("A good lead", 2.0 + 6.0 * (best / 100.0));
        }
        if next_step_ready(s, p) > 30.0 {
            add("Waiting for a promotion", -20.0);
        }
        let aimless = p
            .activities
            .iter()
            .all(|a| a.target.as_ref().is_none_or(|t| t.kind == "lead"));
        if aimless && *p.hours > 0.0 && lead_share(p) < 0.9 {
            add("Nothing to do", -12.0);
        }
    }
    let remote = p.mode.as_deref() == Some("remote");
    add(
        if remote {
            "Office (remote: none)"
        } else {
            "Office"
        },
        office(s, p),
    );
    add("Equipment", equipment(s, p));
    add("Perks", perks(s));
    add("Fatigue", -(0.6 * (*p.fatigue - 50.0).max(0.0)));
    add("Holidays", holidays(s, p));
    if !founder {
        let late = s.insolv.as_ref().map_or(0.0, |x| *x.late);
        add(
            "Wages paid late",
            match late {
                n if n <= 0.0 => 0.0,
                1.0 => -15.0,
                _ => -25.0,
            },
        );
        if s.layoffs.as_ref().is_some_and(|l| !l.is_empty()) || s.layoff_notice.is_some() {
            add("Job cuts", job_cuts(s));
        }
        add("Recognition", recognition(s, p));
        add("Events", event_glow(s, p));
        add("Promises", word(s, p));
    }
    out
}

/// Where someone's morale is heading.
pub fn target(s: &GameState, team: &Roster, i: usize) -> f64 {
    let sum = parts(s, team, i).iter().fold(0.0, |a, (_, v)| a + v);
    sum.clamp(5.0, 95.0)
}
