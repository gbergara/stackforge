//! What the player decides about people: training, mentors, holidays, new teams, replacements
//! (`src/engine/people.ts`, `src/engine/vacation.ts`, `src/engine/leadership.ts`, `src/engine/payreview.ts`).
use serde::Deserialize;

use crate::actions::Reply;
use crate::careers::{craft, log_career};
use crate::crew::{TOP_MANAGER, is_founder};
use crate::deals::COLORS;
use crate::feed::{Value, feed, msg};
use crate::js::{euros, round};
use crate::json::Num;
use crate::money::spend;
use crate::orgs;
use crate::payreview::{close_questions, raise};
use crate::posting::{Post, post_job, replaced};
use crate::state::{ExitRecSnapTraining, ExitRecSnapVac, GameState, GameStateReview, Person, Team};
use crate::tables::tables;
use crate::vacations::{self, first_name};

/// How many people someone can mentor at once.
const MENTEES: usize = 2;
const TOP_EXPERT: f64 = 8.0;

fn person(s: &GameState, id: &str) -> Option<usize> {
    s.people.iter().position(|p| p.id == id)
}

/// Books, a course or a conference on a skill, or on a tool.
pub fn train(s: &mut GameState, id: &str, kind: &str, sk: f64, tech: Option<String>) -> Reply {
    let i = person(s, id)?;
    let (label, cost, days, away) = match kind {
        "books" => ("Books and tutorials", 150.0, 30.0, 0.0),
        "course" => ("A training course", 1_200.0, 5.0, 5.0),
        "conf" => ("A conference", 1_500.0, 3.0, 3.0),
        _ => return None,
    };
    let p = &s.people[i];
    let tool = tech.as_deref().filter(|t| !t.is_empty());
    let known = |t: &str| {
        let from = tables().tech_years.get(t);
        from.is_some_and(|y| *y <= s.year())
    };
    if tool.is_some_and(|t| !known(t)) {
        return Some(msg("That tool is unavailable this year.", &[]));
    }
    let first = first_name(p);
    if p.training.as_ref().is_some_and(|t| s.day <= t.until) {
        return Some(msg("{{v0}} is already training.", &[("v0", first.into())]));
    }
    let cost = round((cost * (1.0 + (s.year() - 1_998.0).max(0.0) * 0.02)) / 50.0) * 50.0;
    let own = is_founder(p) && s.company.is_none();
    let money = if own { *s.savings } else { *s.cash };
    if money < cost {
        return Some(msg(
            "{{l}} costs {{v1}}. Not enough money.",
            &[("l", label.into()), ("v1", euros(cost).into())],
        ));
    }
    let founder = is_founder(p);
    let whose = if founder { "you" } else { &p.name };
    let note = format!("{label} for {whose}");
    if own {
        *s.savings -= cost;
    } else {
        spend(s, "Training|Courses", cost, note, false);
    }
    let from = *s.day + if kind == "books" { 0.0 } else { 7.0 };
    let length = if kind == "books" {
        days
    } else {
        ((away * 7.0) / 5.0_f64).ceil() - 1.0
    };
    let p = &mut s.people[i];
    p.training = Some(ExitRecSnapTraining {
        kind: kind.into(),
        sk: Num(sk),
        from: Num(from),
        until: Num(from + length),
        tech,
    });
    let glad = match kind {
        "conf" => 8.0,
        "course" => 3.0,
        _ => 0.0,
    };
    if glad > 0.0 {
        *p.morale = (*p.morale + glad).clamp(1.0, 100.0);
    }
    if kind == "books" {
        let who = if founder { "you".into() } else { first };
        return Some(msg(
            "Bought books and tutorials for {{v0}}: 25% faster learning for a month.",
            &[("v0", who.into())],
        ));
    }
    let who = if founder { "You".into() } else { first };
    Some(msg(
        "{{v0}} will be away at {{v1}} from {{v2}}, {{away}} working days.",
        &[
            ("v0", who.into()),
            ("v1", label.to_lowercase().into()),
            ("v2", s.day_text(from).into()),
            ("away", away.into()),
        ],
    ))
}
pub fn mentor(s: &mut GameState, id: &str, by: &str) -> Reply {
    let i = person(s, id)?;
    let named = |p: &Person| first_name(p);
    let name = named(&s.people[i]);
    if by.is_empty() {
        let old = s.people[i].mentor.take()?;
        let was = person(s, &old).map(|m| named(&s.people[m]))?;
        return Some(msg(
            "{{v0}} no longer mentors {{v1}}.",
            &[("v0", was.into()), ("v1", name.into())],
        ));
    }
    let m = person(s, by).filter(|m| *m != i)?;
    let (p, who) = (&s.people[i], &s.people[m]);
    let you = is_founder(who);
    if craft(who).1 < craft(p).1 + 15.0 {
        let v1 = ("v1", name.into());
        return Some(if you {
            msg("You aren't far enough ahead to mentor {{v1}}.", &[v1])
        } else {
            let v0 = ("v0", named(who).into());
            msg("{{v0}} isn't far enough ahead to mentor {{v1}}.", &[v0, v1])
        });
    }
    let taught = |x: &&Person| x.mentor.as_deref() == Some(by) && x.id != p.id;
    if s.people.iter().filter(taught).count() >= MENTEES {
        let n = ("n", (MENTEES as f64).into());
        return Some(if you {
            msg("You already mentor {{n}} people.", &[n])
        } else {
            let who = ("mentor", named(who).into());
            msg("{{mentor}} already mentors {{n}} people.", &[who, n])
        });
    }
    let (full, old) = (p.name.clone(), who.name.clone());
    let short = named(who);
    let p = &mut s.people[i];
    p.mentor = Some(by.to_owned());
    *p.morale = (*p.morale + 3.0).clamp(1.0, 100.0);
    let note = format!("{} started mentoring them", if you { "You" } else { &old });
    log_career(s, i, "mentor", note, None);
    if you {
        return Some(msg(
            "You now mentor {{name}}. {{name}} learns 60% faster; mentoring takes 10% of your time.",
            &[("name", name.into())],
        ));
    }
    // two people with the same first name: full names, or nobody can tell them apart
    let (who, whom) = if short == name {
        (old, full)
    } else {
        (short, name)
    };
    Some(msg(
        "{{mentor}} now mentors {{name}}. {{name}} learns 60% faster; mentoring takes 10% of {{mentor}}'s time.",
        &[("mentor", who.into()), ("name", whom.into())],
    ))
}
/// An intern who stays for good.
pub fn keep_intern(s: &mut GameState, id: &str, salary: f64) -> Reply {
    let i = person(s, id)?;
    let day = *s.day;
    if !crate::staff::intern_accepts_offer(&s.people[i]) {
        let name = s.people[i].name.clone();
        feed(
            s,
            "bad",
            msg("{{name}} turned down your offer", &[("name", name.into())]),
            msg("They chose to move on after the internship.", &[]),
            None,
            Some(msg("People team", &[])),
        );
        crate::leavers::let_go(s, id);
        return None;
    }
    let p = &mut s.people[i];
    p.intern_until = None;
    p.intern_ask = None;
    let before = *p.salary;
    p.salary = Num(salary);
    let note = "Internship turned into a permanent job".into();
    log_career(s, i, "intern", note, Some(before));
    let p = &mut s.people[i];
    // no second probation
    p.hired = Num(day - 90.0);
    p.morale = Num((*p.morale + 15.0).min(100.0));
    let head = msg(
        "{{name}} accepted a permanent job",
        &[("name", p.name.as_str().into())],
    );
    let body = msg("From intern to employee.", &[]);
    feed(s, "good", head, body, None, None);
    None
}
pub fn interview_visitor(s: &mut GameState, id: &str) -> Reply {
    let at = s.inbound.iter().position(|x| x.id == id && !x.iv)?;
    let x = &s.inbound[at];
    let (signal, potential) = (x.signal, x.potential.map_or(1.0, |v| v.0));
    let signal = signal.unwrap_or_else(|| {
        let seen = potential + s.rng().gauss(0.0, 0.25);
        Num(seen.clamp(0.4, 2.8))
    });
    let x = &mut s.inbound[at];
    (x.iv, x.signal) = (true, Some(signal));
    let note = format!("Interview: {}", x.name);
    spend(s, "Recruiting|Interviews", 50.0, note, false);
    None
}

#[derive(Clone, Deserialize)]
pub struct Raise {
    id: String,
    pct: f64,
}
/// The year's raises, one by one.
pub fn raises(s: &mut GameState, rows: &[Raise], budget: f64) -> Reply {
    let y = s.year();
    let ran = |r: &GameStateReview| *r.y == y && r.done == Some(true) && r.day.is_some();
    if s.review.as_ref().is_some_and(ran) {
        return Some(msg(
            "You already ran the {{y}} pay review. Off-cycle raises: from each person's card.",
            &[("y", y.into())],
        ));
    }
    let (mut n, mut cost) = (0.0, 0.0);
    for r in rows.iter().filter(|r| r.pct > 0.0) {
        let Some(i) = person(s, &r.id).filter(|i| !is_founder(&s.people[*i])) else {
            continue;
        };
        let before = *s.people[i].salary;
        raise(s, i, r.pct);
        cost += *s.people[i].salary - before;
        n += 1.0;
    }
    s.review = Some(GameStateReview {
        y: Num(y),
        budget: Num(budget),
        done: Some(true),
        day: Some(s.day),
        n: Some(Num(n)),
        cost: Some(Num(cost)),
    });
    close_questions(s, |a| a["t"] == "payReview");
    Some(msg(
        "Pay review {{y}} done: {{n}} raises, +{{v2}} a month.",
        &[("y", y.into()), ("n", n.into()), ("v2", euros(cost).into())],
    ))
}

fn off(from: f64, to: f64, days: f64) -> Option<ExitRecSnapVac> {
    Some(ExitRecSnapVac {
        from: Num(from),
        to: Num(to),
        days: Num(days),
    })
}
/// Your own time off, from tomorrow.
pub fn my_holiday(s: &mut GameState, days: f64) -> Reply {
    let me = s.founder()?;
    if s.people[me].vac.is_some() {
        return Some(msg("You already have time off booked.", &[]));
    }
    let max = tables().days_off_max;
    if !days.is_finite() || days.fract() != 0.0 || !(1.0..=max).contains(&days) {
        return Some(msg(
            "Between 1 and {{max}} working days.",
            &[("max", max.into())],
        ));
    }
    let plural: Value = if days == 1.0 { "" } else { "s" }.into();
    let reply = if let Some(e) = &s.employment {
        let left = vacations::job_holidays(s, *s.day);
        if days > left && left == 0.0 {
            return Some(msg("No holidays left this year.", &[]));
        }
        if days > left {
            let more = if left == 1.0 { "" } else { "s" };
            return Some(msg(
                "You have {{left}} day{{v1}} of holiday left this year.",
                &[("left", left.into()), ("v1", more.into())],
            ));
        }
        msg(
            "{{client}} approved {{days}} day{{v2}} off from tomorrow. Paid, as always.",
            &[
                ("client", e.client.as_str().into()),
                ("days", days.into()),
                ("v2", plural),
            ],
        )
    } else {
        msg(
            "Out of office from tomorrow for {{days}} working days. Client deadlines still run.",
            &[("days", days.into())],
        )
    };
    let day = *s.day;
    s.people[me].vac = off(day + 1.0, day + vacations::calendar(days), days);
    Some(reply)
}
/// Everyone off on the same days.
pub fn closure(s: &mut GameState, from: f64, days: f64) -> Reply {
    if from <= *s.day {
        return Some(msg("Pick a date in the future.", &[]));
    }
    if !(1.0..=15.0).contains(&days) {
        return Some(msg("Between 1 and 15 working days.", &[]));
    }
    let to = from + vacations::calendar(days) - 1.0;
    let (mut n, mut short) = (0.0, Vec::new());
    for i in 0..s.people.len() {
        let p = &s.people[i];
        if p.notice.is_some_and(|d| *d != 0.0 && *d <= to) {
            continue;
        }
        if is_founder(p) {
            if p.vac.is_none() && s.employment.is_none() {
                s.people[i].vac = off(from, to, days);
                n += 1.0;
            }
            continue;
        }
        if p.vac
            .as_ref()
            .is_some_and(|v| *v.to >= from && *v.from <= to)
        {
            continue;
        }
        let asked = p.vac_req.as_ref();
        if asked.is_some_and(|q| *q.from >= from && *q.from <= to) {
            let id = p.id.clone();
            s.people[i].vac_req = None;
            vacations::close(s, &id);
        }
        let p = &s.people[i];
        let d = days.min(vacations::left(s, p));
        let name = first_name(p);
        if d <= 0.0 {
            short.push(name);
            continue;
        }
        if p.vac.is_some() {
            continue;
        }
        let p = &mut s.people[i];
        p.vac = off(from, from + vacations::calendar(d) - 1.0, d);
        *p.morale = (*p.morale + 2.0).clamp(1.0, 100.0);
        n += 1.0;
        if d < days {
            short.push(name);
        }
    }
    let early: Value = if short.is_empty() {
        "".into()
    } else {
        msg(
            " {{v0}} didn't have enough days left and will be back earlier.",
            &[("v0", short.join(", ").into())],
        )
        .into()
    };
    Some(msg(
        "Company closed {{v0}} – {{v1}}: {{n}} {{v3}} off.{{v4}} Client deadlines still run.",
        &[
            ("v0", s.day_text(from).into()),
            ("v1", s.day_text(to).into()),
            ("n", n.into()),
            ("v3", if n == 1.0 { "person" } else { "people" }.into()),
            ("v4", early),
        ],
    ))
}

/// [M118] Of several posts for the same job, the one with most applicants stays: these are the others.
pub fn duplicates(s: &GameState) -> Vec<String> {
    let same = |a: usize, b: usize| {
        let (a, b) = (&s.jobs[a], &s.jobs[b]);
        let manages = |m: Option<bool>| m == Some(true);
        a.team == b.team && a.role == b.role && manages(a.mgr) == manages(b.mgr)
    };
    let better = |a: usize, b: usize| {
        let (a, b) = (&s.jobs[a], &s.jobs[b]);
        let (x, y) = (a.apps.len(), b.apps.len());
        x > y || (x == y && a.posted < b.posted)
    };
    let n = s.jobs.len();
    let best = |i: usize| {
        let all = (0..n).filter(|k| same(i, *k));
        all.reduce(|a, b| if better(b, a) { b } else { a })
    };
    (0..n)
        .filter(|i| best(*i) != Some(*i))
        .map(|i| s.jobs[i].id.clone())
        .collect()
}
pub fn close_duplicates(s: &mut GameState) -> Reply {
    let drop = duplicates(s);
    if drop.is_empty() {
        return Some(msg("No duplicate posts.", &[]));
    }
    s.jobs.retain(|j| !drop.contains(&j.id));
    let n = drop.len() as f64;
    Some(msg(
        "Closed {{size}} duplicate post{{v1}}; kept the one with the most applicants for each role and team.",
        &[
            ("size", n.into()),
            ("v1", if n == 1.0 { "" } else { "s" }.into()),
        ],
    ))
}
/// A new team with some people of another, for the same work or for one duty.
pub fn team_for(
    s: &mut GameState,
    name: String,
    mut people: Vec<String>,
    from: &str,
    duty: Option<String>,
) -> Reply {
    people.retain(|id| person(s, id).is_some());
    if people.is_empty() {
        return Some(msg(
            "Everyone that team was for has left: no team created.",
            &[],
        ));
    }
    let src = s.teams.iter().position(|t| t.id == from);
    let mut t = Team {
        id: s.uid("tm"),
        name: name.clone(),
        color: COLORS[s.teams.len() % COLORS.len()].into(),
        ..Team::default()
    };
    if let Some(x) = src.map(|i| &s.teams[i]) {
        t.sub.clone_from(&x.sub);
        t.alloc.clone_from(&x.alloc);
        t.alloc.retain(|a| a.target.kind == "product");
        // [#148] only the product work is copied: the split still adds up to 100%
        let total = t.alloc.iter().fold(0.0, |a, x| a + *x.share);
        for a in t.alloc.iter_mut().filter(|_| total > 0.0) {
            *a.share /= total;
        }
        if duty.is_none() {
            t.duties.clone_from(&x.duties);
            t.focus = x.focus.clone().filter(|f| !f.is_empty());
            t.scope.clone_from(&x.scope);
        }
    }
    if let Some(d) = duty {
        t.focus = (d == "clients").then(|| "clients".into());
        t.duties = Some(vec![d]);
    }
    for x in &mut s.teams {
        x.members.retain(|m| !people.contains(m));
    }
    let day = s.day;
    for p in s.people.iter_mut().filter(|p| people.contains(&p.id)) {
        p.team_day = Some(day);
    }
    let n = people.len() as f64;
    t.members = people;
    s.teams.push(t);
    let org = orgs::adopt_team(s, s.teams.len() - 1, src);
    let works = match org {
        Some(org) => msg(
            "It joins {{name}}, which shares out the work.",
            &[("name", org.into())],
        ),
        None => msg("It works on the same products.", &[]),
    };
    Some(msg(
        "{{name}} created with {{length}} people. {{v2}}",
        &[
            ("name", name.into()),
            ("length", n.into()),
            ("v2", works.into()),
        ],
    ))
}
/// A post for the job of someone on their way out.
pub fn replace(s: &mut GameState, id: &str, team: Option<&str>) -> Reply {
    let Some(p) = person(s, id)
        .map(|i| &s.people[i])
        .filter(|p| !is_founder(p))
    else {
        return Some(msg("They are no longer on the team.", &[]));
    };
    let by = |id: Option<&str>| s.teams.iter().find(|t| Some(t.id.as_str()) == id);
    let own = || s.teams.iter().find(|t| t.members.contains(&p.id));
    let Some(t) = by(team).or_else(own).or(s.teams.first()) else {
        return Some(msg("You have no team to hire into.", &[]));
    };
    let manages = p.track == "mgr";
    let level = if *p.level == 0.0 { 1.0 } else { *p.level };
    let top = if manages {
        TOP_MANAGER - 1.0
    } else {
        TOP_EXPERT
    };
    let year = s.year();
    let known = |t: &&String| {
        let from = tables().tech_years.get(*t);
        from.is_some_and(|y| *y <= year)
    };
    let seat = p
        .office
        .as_ref()
        .filter(|o| s.offices.iter().any(|x| x.id == **o));
    let main = Some(&s.hq).filter(|h| !h.is_empty());
    let first = s.offices.first().map(|o| &o.id);
    let post = Post {
        role: p.role.clone(),
        lvl: level.clamp(1.0, top),
        mgr: Some(manages && (3.0..TOP_MANAGER).contains(&*p.level)),
        remote: p.mode.clone().unwrap_or_else(|| "hybrid".into()),
        lang: p.techs.iter().find(known).cloned().unwrap_or_default(),
        chan: "board".into(),
        team: t.id.clone(),
        office: seat.or(main).or(first).cloned(),
        auto: true,
        ..Post::default()
    };
    let gone = p
        .notice
        .map(|d| format!("{}@{}", p.id, crate::js::text(*d)));
    if let Err(why) = post_job(s, post) {
        return Some(why);
    }
    if let Some(key) = gone {
        replaced(s, &key);
    } else if let Some(i) = person(s, id) {
        s.people[i].replacing = Some(true);
    }
    Some(msg(
        "Job posted. Applicants arrive over the next days.",
        &[],
    ))
}
