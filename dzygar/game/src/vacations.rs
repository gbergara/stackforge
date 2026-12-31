//! Holidays: asked for, answered, taken or lost (`src/engine/vacation.ts`).
use serde_json::json;

use crate::crew::is_founder;
use crate::fatigue::work_country;
use crate::feed::{feed, msg};
use crate::ids::{Places, places};
use crate::json::Num;
use crate::leavers::first_word;
use crate::managers::{back_office_lead, judgement, manager};
use crate::payreview::close_questions;
use crate::state::{ExitRecSnapVac, ExitRecSnapVacReq, FeedMessage, GameState, Person};
use crate::tables::tables;

/// A day job's holidays a year, and everyone's where the law isn't known.
const DAYS: f64 = 22.0;
/// [#407] The most working days you can take off at once: two weeks.
pub const DAYS_OFF: f64 = 10.0;
/// About three requests a year.
const REQUESTS: f64 = 3.2 / 250.0;
/// How much more or less people ask each month.
const SEASON: [f64; 12] = [0.5, 0.5, 0.8, 1.0, 0.8, 1.2, 2.2, 3.5, 0.9, 0.7, 0.6, 2.0];
/// A company this big gets its routine news together.
const BIG: usize = 25;

pub fn first_name(p: &Person) -> String {
    if is_founder(p) {
        "You".into()
    } else {
        first_word(&p.name)
    }
}
/// Paid holidays a year by law where someone works, in working days.
pub fn allowance(s: &GameState, p: &Person) -> f64 {
    by_law(work_country(s, p), s.year(), (*s.day - *p.hired) / 365.0)
}
pub fn by_law(cc: &str, y: f64, years: f64) -> f64 {
    match cc {
        "ES" | "PT" | "BR" => 22.0,
        "FR" => 25.0,
        "GB" if y < 1999.0 => 15.0,
        "PL" if years >= 10.0 => 26.0,
        "DE" | "GB" | "IT" | "PL" | "EE" | "RO" => 20.0,
        "UA" => 17.0,
        "IN" => 15.0,
        "MX" if y >= 2023.0 => 12.0,
        "MX" | "NG" => 6.0,
        "AR" => 10.0,
        _ => {
            let law = tables().holidays.get(cc);
            let now = law.and_then(|l| l.days.iter().rev().find(|(from, _)| y >= *from));
            now.map_or(DAYS, |(_, d)| *d)
        }
    }
}
fn zero(v: Option<Num>) -> f64 {
    v.map_or(0.0, |v| v.0)
}
pub fn left(s: &GameState, p: &Person) -> f64 {
    allowance(s, p)
        - zero(p.vac_used)
        - p.vac.as_ref().map_or(0.0, |v| *v.days)
        - p.vac_req.as_ref().map_or(0.0, |v| *v.days)
}
/// Calendar days for some working days.
pub fn calendar(work: f64) -> f64 {
    ((work * 7.0) / 5.0).ceil()
}
/// The day job's holidays still left this year, as of `day`.
pub fn job_holidays(s: &GameState, day: f64) -> f64 {
    job_days(s, day).1
}
/// The most working days you can take off at once now.
pub fn days_off(s: &GameState) -> f64 {
    let max = DAYS_OFF;
    match s.employment {
        Some(_) => max.min(job_holidays(s, *s.day).floor()),
        None => max,
    }
}
/// The day job's holidays, this year and still left.
pub fn job_days(s: &GameState, day: f64) -> (f64, f64) {
    let (Some(e), Some(me)) = (&s.employment, s.founder()) else {
        return (0.0, 0.0);
    };
    let p = &s.people[me];
    let date = crate::js::Date::new(&s.start, day);
    let new_year = date.map_or(0.0, |d| {
        day - d.days_since(crate::js::Date::civil(d.year(), 1, 1))
    });
    let days = new_year + 365.0 - e.since.max(new_year);
    let total = crate::js::round((DAYS * days) / 365.0);
    let left = total - zero(p.vac_used) - p.vac.as_ref().map_or(0.0, |v| *v.days);
    (total, left.max(0.0))
}

pub fn close(s: &mut GameState, id: &str) {
    // a few fields in a row: quicker than looking each up
    let is = |a: &crate::json::Json, k: &str, v: &str| {
        let mut all = a.as_object().into_iter().flatten();
        all.any(|(x, y)| x == k && y == v)
    };
    close_questions(s, |a| is(a, "id", id) && is(a, "t", "vacation"));
}
/// Answers a request: `ok`, `move` (two weeks later) or `no`. Returns what comes of it.
pub fn answer(s: &mut GameState, i: usize, choice: &str) -> Option<FeedMessage> {
    let p = &mut s.people[i];
    let mut q = p.vac_req.take()?;
    let (id, name) = (p.id.clone(), first_name(p));
    let mut mood = |by: f64| *p.morale = (*p.morale + by).clamp(1.0, 100.0);
    match choice {
        "no" => mood(-6.0),
        "move" => {
            *q.from += 14.0;
            mood(-2.0);
        }
        _ => {}
    }
    if choice == "no" {
        close(s, &id);
        return Some(msg("{{v0}} isn't happy about it.", &[("v0", name.into())]));
    }
    let to = *q.from + calendar(*q.days) - 1.0;
    p.vac = Some(ExitRecSnapVac {
        from: q.from,
        to: Num(to),
        days: q.days,
    });
    close(s, &id);
    Some(msg(
        "{{v0}} is off {{v1}} – {{v2}}.",
        &[
            ("v0", name.into()),
            ("v1", s.day_text(*q.from).into()),
            ("v2", s.day_text(to).into()),
        ],
    ))
}
/// Team mates away between two days.
fn away(s: &GameState, at: &Places, team: usize, id: &str, from: f64, to: f64) -> usize {
    let off = |m: &&String| {
        let p = at.get(*m).map(|i| &s.people[*i]);
        let v = p.filter(|p| p.id != id).and_then(|p| p.vac.as_ref());
        v.is_some_and(|v| *v.from <= to && *v.to >= from)
    };
    s.teams[team].members.iter().filter(off).count()
}
/// Their manager answers for you.
fn delegated(
    s: &mut GameState,
    at: &Places,
    i: usize,
    team: Option<usize>,
    req: &ExitRecSnapVacReq,
) -> bool {
    let p = &s.people[i];
    if !s.delegate.vacation || is_founder(p) {
        return false;
    }
    let who = manager(s, p).or_else(|| back_office_lead(s, "people"));
    let who = match who {
        Some(m) if m.id == p.id => s.people.iter().find(|x| x.role == "ceo" && !is_founder(x)),
        w => w,
    };
    let Some(m) = who.filter(|m| m.id != p.id) else {
        return false;
    };
    let (boss, lead) = (first_word(&m.name), *m.lead);
    let (id, name) = (p.id.clone(), first_word(&p.name));
    let crowded = team.is_some_and(|t| {
        let to = *req.from + calendar(*req.days);
        let n = away(s, at, t, &id, *req.from, to) as f64;
        let mates = (s.teams[t].members.len() as f64 - 1.0).max(1.0);
        n / mates + judgement(s, lead) > 0.34
    });
    let Some(text) = answer(s, i, if crowded { "move" } else { "ok" }) else {
        return false;
    };
    let names = [("manager", boss.into()), ("person", name.into())];
    let (head, body) = if crowded {
        let body = "{{message}} Too many people away at once.";
        (
            msg("{{manager}} moved {{person}}'s holiday", &names),
            msg(body, &[("message", text.into())]),
        )
    } else {
        (
            msg("{{manager}} approved {{person}}'s holiday", &names),
            text,
        )
    };
    feed(s, "", head, body, None, None);
    true
}

/// Somebody's request goes to whoever answers for you. Says whether they did.
pub fn asked(s: &mut GameState, i: usize) -> bool {
    let Some(req) = s.people[i].vac_req.clone() else {
        return false;
    };
    let id = &s.people[i].id;
    let team = s.teams.iter().position(|t| t.members.contains(id));
    let at = places(&s.people);
    delegated(s, &at, i, team, &req)
}

/// On 1 January, holidays start again; those not taken are lost.
fn new_year(s: &mut GameState) {
    if s.employment.is_some() {
        let lost = job_holidays(s, *s.day - 1.0);
        if lost > 0.0 {
            let plural = if lost == 1.0 { "" } else { "s" };
            let head = msg(
                "You lost {{lost}} day{{v1}} of holiday",
                &[("lost", lost.into()), ("v1", plural.into())],
            );
            let body = msg(
                "You didn't take them in {{v0}}. This year you get {{VAC_DAYS}} again: book some early.",
                &[("v0", (s.year() - 1.0).into()), ("VAC_DAYS", DAYS.into())],
            );
            feed(s, "bad", head, body, None, None);
        }
    }
    for i in 0..s.people.len() {
        let p = &s.people[i];
        let unused = allowance(s, p) - zero(p.vac_used);
        if !is_founder(p) && unused > 6.0 {
            let p = &mut s.people[i];
            *p.morale = (*p.morale - 5.0).clamp(1.0, 100.0);
            let head = msg(
                "{{v0}} never took {{unused}} days of holiday",
                &[("v0", first_name(p).into()), ("unused", unused.into())],
            );
            let body = msg(
                "People who don't rest burn out. Encourage them to book time off.",
                &[],
            );
            feed(s, "bad", head, body, None, None);
        }
        s.people[i].vac_used = Some(Num(0.0));
    }
}

/// Today's chance that someone asks for time off.
fn wants(s: &GameState, p: &Person, month: usize) -> f64 {
    let busy = p.vac.is_some() || p.vac_req.is_some() || p.notice.is_some_and(|d| *d != 0.0);
    if is_founder(p) || p.intern_until.is_some() || busy {
        return 0.0;
    }
    let left = left(s, p);
    if left < 3.0 {
        return 0.0;
    }
    let tired = if *p.fatigue > 60.0 { 2.0 } else { 1.0 };
    REQUESTS * SEASON[month] * (left / allowance(s, p)) * tired
}

pub fn vacations(s: &mut GameState) {
    let Some(date) = s.date() else { return };
    let (_, month, day_of_month) = date.parts();
    if (month, day_of_month) == (1, 1) {
        new_year(s);
    }
    let month = month as usize - 1;
    let day = *s.day;
    let weekday = (1..=5).contains(&date.weekday());
    let mut at: Option<Places> = None;
    for i in 0..s.people.len() {
        let p = &mut s.people[i];
        if let Some(v) = p.vac.take_if(|v| day > *v.to) {
            p.vac_used = Some(Num(zero(p.vac_used) + *v.days));
            p.vac_end = Some(Num(day));
            *p.morale = (*p.morale + 4.0).clamp(1.0, 100.0);
        }
        if p.vac_req.take_if(|q| day >= *q.from).is_some() {
            *p.morale = (*p.morale - 3.0).clamp(1.0, 100.0);
            let (id, name) = (p.id.clone(), first_name(p));
            close(s, &id);
            let head = msg("{{v0}}'s holiday request lapsed", &[("v0", name.into())]);
            let body = msg(
                "Nobody answered before the start date, so they stayed at work. Answer requests or delegate them to team leads.",
                &[],
            );
            feed(s, "bad", head, body, None, None);
        }
        if !weekday {
            continue;
        }
        let odds = wants(s, &s.people[i], month);
        if !s.rng().chance(odds) {
            continue;
        }
        let most = left(s, &s.people[i]);
        let days = most.min(if s.rng().chance(0.55) { 5.0 } else { 10.0 });
        let req = ExitRecSnapVacReq {
            from: Num(day + s.rng().int(10.0, 35.0)),
            days: Num(days),
        };
        s.people[i].vac_req = Some(req.clone());
        let id = &s.people[i].id;
        let team = s.teams.iter().position(|t| t.members.contains(id));
        let at = at.get_or_insert_with(|| places(&s.people));
        if !delegated(s, at, i, team, &req) {
            ask(s, at, i, team, &req, (5..=7).contains(&month));
        }
    }
}
fn ask(
    s: &mut GameState,
    at: &Places,
    i: usize,
    team: Option<usize>,
    req: &ExitRecSnapVacReq,
    summer: bool,
) {
    let p = &s.people[i];
    let (from, days) = (*req.from, *req.days);
    let others = team.map(|t| (t, away(s, at, t, &p.id, from, from + calendar(days))));
    let others = match others {
        Some((t, n)) if n > 0 => msg(
            " {{away}} other{{v1}} on {{name}} will be away then too.",
            &[
                ("away", (n as f64).into()),
                ("v1", if n > 1 { "s" } else { "" }.into()),
                ("name", s.teams[t].name.clone().into()),
            ],
        )
        .into(),
        _ => "".into(),
    };
    let summer = if summer {
        msg(" for the summer", &[]).into()
    } else {
        "".into()
    };
    let head = msg(
        "{{v0}} asks for {{days}} days off",
        &[("v0", first_name(p).into()), ("days", days.into())],
    );
    let body = msg(
        "From {{v0}}{{v1}}. {{v2}} days of holiday left this year.{{v3}}",
        &[
            ("v0", s.day_text(from).into()),
            ("v1", summer),
            ("v2", (left(s, p) + days).into()),
            ("v3", others),
        ],
    );
    let action = |choice: &str| json!({ "t": "vacation", "id": p.id, "choice": choice });
    let choices = vec![
        (msg("Approve", &[]), action("ok")),
        (msg("Ask for two weeks later", &[]), action("move")),
        (msg("Refuse", &[]), action("no")),
    ];
    feed(s, "decision", head, body, Some(choices), None);
    // [#31] in a big company, suggest once that team leads answer
    if s.vac_nudged == Some(true) || s.people.len() < BIG {
        return;
    }
    let waiting = s.people.iter().filter(|x| x.vac_req.is_some()).count();
    if waiting >= 4 {
        s.vac_nudged = Some(true);
        let body = msg(
            "{{n}} people are waiting for an answer. Team leads can answer holiday requests for you: Team → Organization → Delegate to managers.",
            &[("n", (waiting as f64).into())],
        );
        feed(
            s,
            "",
            msg("Holiday requests are piling up", &[]),
            body,
            None,
            None,
        );
    }
}
