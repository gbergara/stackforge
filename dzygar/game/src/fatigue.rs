//! Port of `fatigueTick` in `src/engine/people.ts`: hours worked, tiredness and sick days.
use std::collections::HashMap;

use crate::data::{MENTOR_TIME, schedule_days};
use crate::feed::{feed, msg};
use crate::holidays::Today;
use crate::js::Date;
use crate::json::Num;
use crate::rng::Rng;
use crate::state::{GameState, Person};
use crate::tables::{HOME_CITY, tables};

/// Days a day's effort takes to wear off (Banister's impulse-response model).
pub const TAU: f64 = 7.0;

/// [M5] Banister (1975): yesterday's load decays, today's is added.
pub fn banister(before: f64, load: f64, tau: f64) -> f64 {
    before * (-1.0 / tau).exp() + load
}

impl GameState {
    pub fn date(&self) -> Option<Date> {
        Date::new(&self.start, *self.day)
    }
    /// Another day of the game, written out.
    pub fn day_text(&self, day: f64) -> String {
        Date::new(&self.start, day).map_or_else(String::new, |d| d.to_string())
    }
    /// The same without the year: "Dec 07".
    pub fn short_date(&self, day: f64) -> String {
        let text = self.day_text(day);
        text.split(',').next().unwrap_or_default().to_owned()
    }
    pub fn workday(&self) -> bool {
        self.date().is_some_and(|d| {
            schedule_days(&self.sched.days).is_some_and(|days| days.contains(&d.weekday()))
        })
    }
    pub fn home_city(&self) -> &str {
        self.home.city.as_deref().unwrap_or(HOME_CITY)
    }
}

/// The country someone works in: their office's, or their own when remote.
pub fn work_country<'a>(s: &'a GameState, p: &'a Person) -> &'a str {
    let city = |id| tables().cities.get(id).map_or("", |c| c.cc.as_str());
    if p.mode.as_deref() == Some("remote") || s.offices.is_empty() {
        return if p.founder == Some(true) {
            city(s.home_city())
        } else {
            &p.cc
        };
    }
    let theirs = s.offices.iter().find(|o| Some(&o.id) == p.office.as_ref());
    let office = theirs.or_else(|| s.offices.iter().find(|o| o.id == s.hq));
    office.map_or("", |o| city(&o.city))
}

pub struct Day {
    works: bool,
    weekday: bool,
    today: Today,
    mentees: HashMap<String, f64>,
}

impl Day {
    /// A public holiday where someone works, on a day their company would.
    pub fn holiday(&mut self, s: &GameState, p: &Person) -> bool {
        p.founder != Some(true) && self.today.holiday(work_country(s, p))
    }
    pub fn new(s: &GameState) -> Option<Self> {
        let date = s.date()?;
        let mut mentees = HashMap::new();
        for m in s.people.iter().filter_map(|p| p.mentor.as_ref()) {
            if !m.is_empty() {
                *mentees.entry(m.clone()).or_insert(0.0) += 1.0;
            }
        }
        Some(Self {
            works: s.workday(),
            weekday: (1..=5).contains(&date.weekday()),
            today: Today::new(date),
            mentees,
        })
    }

    pub fn hours(&mut self, s: &GameState, p: &Person) -> f64 {
        let (day, founder) = (*s.day, p.founder == Some(true));
        let within = |from: Num, to: Num| day >= *from && day <= *to;
        let family = s.family.as_ref().and_then(|f| f.leave.as_ref());
        let off = *p.sick > 0.0
            || p.service.is_some()
            || (founder && family.is_some_and(|l| within(l.from, l.to)))
            || p.vac.as_ref().is_some_and(|v| within(v.from, v.to))
            || p.training
                .as_ref()
                .is_some_and(|t| t.kind != "books" && within(t.from, t.until))
            || (!founder && self.works && self.today.holiday(work_country(s, p)));
        if off {
            return 0.0;
        }
        let job = s.employment.as_ref().filter(|_| founder);
        let mentees = match job {
            Some(_) => 0.0,
            None => self.mentees.get(&p.id).copied().unwrap_or(0.0),
        };
        if mentees > 0.0 && self.works {
            return *s.sched.hours * (1.0 - MENTOR_TIME * mentees);
        }
        if let Some(e) = job {
            let home = tables().cities.get(s.home_city());
            let closed = self.today.holiday(home.map_or("", |c| &c.cc));
            let theirs = if self.weekday && !closed { 8.0 } else { 0.0 };
            return theirs + 10.0 * *e.side_share * if theirs > 0.0 { 1.0 } else { 0.8 };
        }
        if self.works { *s.sched.hours } else { 0.0 }
    }
}

/// How much equipment eases tiredness and sick days.
fn relief(p: &Person) -> (f64, f64) {
    let t = tables();
    let desk = t.gear(&p.gear.desk);
    let kit = [
        t.gear(&p.gear.chair),
        desk,
        t.gear(p.gear.per.as_deref().unwrap_or("nokit")),
    ];
    let ergo = kit.iter().fold(0.0, |a, g| a + g.ergo);
    let stand = if desk.stand { 0.03 } else { 0.0 };
    (1.0 - 0.03 * ergo - stand, 1.0 - 0.08 * ergo)
}

pub fn fatigue(s: &mut GameState) {
    let Some(mut day) = Day::new(s) else { return };
    for i in 0..s.people.len() {
        let hours = day.hours(s, &s.people[i]);
        let GameState {
            people, rng, draws, ..
        } = s;
        let p = &mut people[i];
        let (tiring, sickness) = relief(p);
        p.hours = Num(hours);
        p.fatigue = Num(banister(*p.fatigue, hours * tiring, TAU));
        if *p.sick > 0.0 {
            *p.sick -= 1.0;
            continue;
        }
        if hours <= 0.0 {
            continue;
        }
        let mut r = Rng::of(rng, draws);
        if !r.chance(((*p.fatigue - 60.0).max(0.0) / 10.0) * 0.02 * sickness) {
            continue;
        }
        p.sick = Num(1.0 + r.int(0.0, 3.0));
        let sick = *p.sick;
        let who = if p.founder == Some(true) {
            msg("You", &[]).into()
        } else {
            p.name.clone().into()
        };
        feed(
            s,
            "bad",
            msg("{{v0}} called in sick", &[("v0", who)]),
            msg(
                "Exhausted after weeks of long hours. Out for {{sick}} day{{v1}}.",
                &[
                    ("sick", sick.into()),
                    ("v1", if sick > 1.0 { "s" } else { "" }.into()),
                ],
            ),
            None,
            None,
        );
    }
}
