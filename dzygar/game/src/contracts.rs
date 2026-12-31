//! Client jobs: the pace, late warnings, delivery, cancellations and job offers (`src/engine/contracts.ts`).
use std::collections::HashSet;

use serde_json::json;

use crate::crew::Crew;
use crate::dayjob::pay_text;
use crate::feed::{ask_by, feed, msg};
use crate::js::{euros, pow, round};
use crate::json::Num;
use crate::living::market_pay;
use crate::money::{informal_income, reputation};
use crate::payreview::pay_draw;
use crate::rng::fnv;
use crate::split::{Places, by_workload};
use crate::state::Receivable;
use crate::state::{ActivityTarget, Allocation, Contract, GameState, GameStateGigHist, JobOffer};
use crate::tables::tables;

/// The most a client takes off for being late.
const PENALTY_CAP: f64 = 0.25;
/// Working days the pace is smoothed over.
const PACE_DAYS: f64 = 10.0;
/// Jobs kept in the history.
const HISTORY: usize = 600;
/// Skill needed for each level of a job.
const NEED: [f64; 9] = [15.0, 40.0, 60.0, 80.0, 85.0, 90.0, 94.0, 97.0, 99.0];

/// How a client behaves, from their name: each trait is 0, 1 (the usual) or 2.
pub struct Profile {
    pub deposit: u8,
    pub terms: u8,
    pays: u8,
    /// how much over the offer they would go, and how long they wait
    pub price: u8,
    pub patience: u8,
}
fn hash(s: &GameState, before: &str) -> u32 {
    fnv(&format!("{before}{}", crate::js::text(*s.seed)))
}
pub fn profile(s: &GameState, client: &str) -> Profile {
    let h = hash(s, &format!("{client}|"));
    let of = |i: u32| [0, 1, 1, 2][(h >> (i * 5)) as usize % 4];
    Profile {
        deposit: of(2),
        terms: of(3),
        pays: of(4),
        price: of(0),
        patience: of(1),
    }
}
/// What stands out in how a client behaves, and whether it's good for you.
pub fn traits(s: &GameState, client: &str) -> Vec<(&'static str, bool)> {
    let p = profile(s, client);
    let all = [
        (p.price, "Tough negotiator", "Generous budget"),
        (p.patience, "Always in a hurry", "Very patient"),
        (p.deposit, "Happy to pay upfront", "Never pays upfront"),
        (p.terms, "Strict payment terms", "Flexible about payment"),
        (p.pays, "Pays like clockwork", "Slow payer"),
    ];
    let good = ["Happy to pay upfront", "Pays like clockwork"];
    let shown = all.into_iter().filter_map(|(v, first, last)| match v {
        0 => Some((first, good.contains(&first))),
        2 => Some((last, !good.contains(&first))),
        _ => None,
    });
    shown.collect()
}
/// The chance that a client pays on time.
pub fn reliability(s: &GameState, client: &str) -> f64 {
    let usual = [0.98, 0.85, 0.6][usize::from(profile(s, client).pays)];
    let own = f64::from(hash(s, &format!("{client}r")) % 100) / 100.0 - 0.5;
    (usual + own * 0.06).clamp(0.5, 0.99)
}

pub fn is_contract(t: &ActivityTarget, id: &str) -> bool {
    t.kind == "contract" && t.id.as_deref() == Some(id)
}
/// The team on a job and the part of its time the job gets.
pub fn share_of(s: &GameState, id: &str) -> Option<(usize, f64)> {
    s.teams.iter().enumerate().find_map(|(t, team)| {
        let on = team.alloc.iter().find(|a| is_contract(&a.target, id))?;
        Some((t, *on.share / total_share(&team.alloc)))
    })
}
pub fn total_share(all: &[Allocation]) -> f64 {
    match all.iter().fold(0.0, |a, x| a + *x.share) {
        0.0 => 1.0,
        v => v,
    }
}
/// How much of a job is done, in percent.
pub fn percent(c: &Contract) -> f64 {
    (100.0 * done(c)) / total(c).max(0.01)
}
fn done(c: &Contract) -> f64 {
    c.tasks.iter().fold(0.0, |a, t| a + *t.done)
}
fn total(c: &Contract) -> f64 {
    c.tasks.iter().fold(0.0, |a, t| a + *t.total)
}
/// Days until a job is done at a share of the team's time, from its smoothed pace once it has three days of it.
pub fn eta(s: &GameState, c: &Contract, share: f64, now: Option<f64>) -> Option<f64> {
    let left = |k: f64, t: &crate::state::Task| k + (*t.total - *t.done).max(0.0);
    let left = c.tasks.iter().fold(0.0, left);
    let pace = c.pace.map_or(0.0, |p| p.0);
    if pace != 0.0 && c.pace_n.is_some_and(|n| *n >= 3.0) {
        let days = left / (pace * share).max(1e-3);
        let week = crate::data::schedule_days(&s.sched.days).map_or(5, <[u32]>::len);
        return Some(((days * 7.0) / week as f64).ceil());
    }
    let (elapsed, done) = (*s.day - *c.start, done(c));
    if elapsed < 3.0 || done <= 0.0 {
        return None;
    }
    let pace = done / elapsed / now?.max(0.05);
    Some((left / (pace * share).max(1e-3)).ceil())
}

/// Today's pace: work done against the share of the team's time.
fn pace_day(s: &mut GameState, i: usize, share: Option<f64>) {
    let workday = s.workday();
    let c = &mut s.contracts[i];
    let now = done(c);
    let before = c.done_y.replace(Num(now));
    let (Some(before), Some(share), true) = (before, share, workday) else {
        return;
    };
    let seen = (now - *before) / share.max(0.05);
    let a = 2.0 / (PACE_DAYS + 1.0);
    c.pace = Some(Num(c.pace.map_or(seen, |p| *p + a * (seen - *p))));
    c.pace_n = Some(Num(c.pace_n.map_or(0.0, |n| n.0) + 1.0));
}
/// Once a week: a job that won't make its deadline.
fn late_ahead(s: &mut GameState, i: usize, share: Option<f64>) {
    let c = &s.contracts[i];
    if c.late_warned.is_some_and(|d| *d != 0.0) || *s.day % 7.0 != 0.0 {
        return;
    }
    let left = *c.dl - (*s.day - *c.start);
    let Some(eta) = share.and_then(|x| eta(s, c, x, share)) else {
        return;
    };
    if left < 5.0 || eta <= left {
        return;
    }
    let (title, client) = (c.title.clone(), c.client.clone());
    s.contracts[i].late_warned = Some(s.day);
    let head = msg(
        "{{title}} is heading for a late delivery",
        &[("title", title.clone().into())],
    );
    let body = msg(
        "At its current pace {{title}} for {{client}} needs about {{eta}} more days, and its deadline is in {{left}}. Give it more of its team's time (high priority), put more people on it, or ask the client for more time.",
        &[
            ("title", title.into()),
            ("client", client.into()),
            ("eta", eta.into()),
            ("left", left.into()),
        ],
    );
    feed(s, "bad", head, body, None, None);
}

/// Takes a finished or cancelled job off its teams.
pub fn release(s: &mut GameState, id: &str) {
    let at = Places::new(s);
    let mut crew = None;
    for t in 0..s.teams.len() {
        let on = |a: &Allocation| is_contract(&a.target, id);
        if !s.teams[t].alloc.iter().any(on) {
            continue;
        }
        let mut alloc = std::mem::take(&mut s.teams[t].alloc);
        alloc.retain(|a| !on(a) && at.valid(s, &a.target));
        let to = |kind: &str, id: Option<String>, share: f64| Allocation {
            target: ActivityTarget {
                kind: kind.into(),
                id,
            },
            share: Num(share),
            ..Allocation::default()
        };
        let sells = alloc.iter().any(|a| a.target.kind == "bizdev");
        if s.teams[t].focus.as_deref() == Some("clients") && !sells {
            alloc.push(to("bizdev", None, 0.0));
        }
        if alloc.is_empty() {
            let each = 1.0 / s.products.len() as f64;
            let all = s.products.iter();
            alloc = all
                .map(|p| to("product", Some(p.id.clone()), each))
                .collect();
        }
        if alloc.is_empty() {
            alloc.push(to("bizdev", None, 1.0));
        }
        let sum = alloc.iter().fold(0.0, |a, x| a + *x.share);
        let even = 1.0 / alloc.len() as f64;
        for a in &mut alloc {
            a.share = Num(if sum > 0.0 { *a.share / sum } else { even });
        }
        s.teams[t].alloc = alloc;
        if s.teams[t].manual != Some(true) {
            let crew = crew.get_or_insert_with(|| Crew::new(s));
            by_workload(s, crew, &at, t);
        }
    }
}

/// The part of the pay a client takes off for each day late: big ones write stricter contracts.
pub fn penalty(big: Option<bool>, client: &str) -> f64 {
    let known = || tables().big_types.iter().any(|x| x == client);
    if big.unwrap_or_else(known) {
        0.02
    } else {
        0.01
    }
}

/// [M78] Good work moves reputation toward a ceiling set by the size of the work.
fn known_for(s: &mut GameState, c: &Contract, pay: f64, late: Option<f64>) {
    let project = c.kind == "project";
    if let Some(days) = late {
        let why = format!("Delivered late to {}", c.client);
        reputation(s, -(0.3 + days / 14.0).min(2.0), why);
        return;
    }
    let (ceiling, gain) = match (project, pay >= 2_000.0) {
        (true, _) => (if c.big == Some(true) { 85.0 } else { 65.0 }, 4.0),
        (_, true) => (45.0, 2.0),
        _ => (35.0, 1.0),
    };
    let gain = gain * ((ceiling - *s.rep) / ceiling).max(0.0);
    let what = if project { "a project" } else { "a gig" };
    let why = format!("Delivered {what} on time for {}", c.client);
    reputation(s, gain, why);
}

fn invoice(s: &mut GameState, c: &Contract, amount: f64, late: Option<f64>, cut: f64) {
    let reliable = reliability(s, &c.client);
    let clauses = c.cl.clone().unwrap_or_default();
    let (fees, keeps) = (clauses.late == Some(true), clauses.keep == Some(true));
    // [M18]; late fees make them pay sooner [M65]
    let r = &mut s.rng();
    let delay = if r.chance(reliable) {
        0.0
    } else {
        round(r.exponential(20.0) * if fees { 0.6 } else { 1.0 }) + 3.0
    };
    let unpaid = |v: &Option<Num>| v.is_some_and(|n| *n > 0.0);
    let owes = s.clients.get(&c.client).is_some_and(|x| unpaid(&x.unpaid));
    let bad = (1.0 - reliable) * 0.15 * if owes { 2.0 } else { 1.0 };
    let bad = bad * if keeps { 0.3 } else { 1.0 } * if fees { 0.7 } else { 1.0 };
    if amount <= 0.0 {
        return;
    }
    let penalty = match late {
        Some(_) => format!(" · {}% late penalty", crate::js::text(round(cut * 100.0))),
        None => String::new(),
    };
    let id = s.uid("inv");
    let bad = s.rng().chance(bad);
    let due = *s.day + *c.net;
    s.receivables.push(Receivable {
        id,
        client: c.client.clone(),
        title: c.title.clone(),
        amt: Num(amount),
        issued: s.day,
        due: Num(due),
        pays: Num(due + delay),
        bad,
        cl: c.cl.clone(),
        note: format!("{}{penalty}", c.title),
        sub: c.sub.clone(),
        ..Receivable::default()
    });
}

/// What the people and the client remember of a finished job.
fn remember(s: &mut GameState, c: &Contract, pay: f64, took: f64) {
    let day = s.day;
    let days_late = (took - *c.dl).max(0.0);
    let late = took > *c.dl;
    *s.gigs_done += 1.0;
    for p in &mut s.people {
        let on =
            |a: &crate::state::Activity| a.target.as_ref().is_some_and(|t| is_contract(t, &c.id));
        if p.activities.iter().any(on) {
            **p.rec.entry("Contracts delivered".into()).or_default() += 1.0;
        }
    }
    if let Some(x) = s.clients.get_mut(&c.client) {
        *x.gigs += 1.0;
        *x.days += took.max(1.0);
        **if late { &mut x.late } else { &mut x.on_time } += 1.0;
        let mood = if late {
            (55.0 - days_late * 3.0).max(10.0)
        } else {
            85.0
        };
        x.sat = Num((*x.sat + 0.4 * (mood - *x.sat)).clamp(0.0, 100.0));
        x.last = day;
    }
    let team = share_of(s, &c.id).map_or_else(String::new, |(t, _)| s.teams[t].name.clone());
    s.gig_hist.push(GameStateGigHist {
        title: c.title.clone(),
        client: c.client.clone(),
        pay: Num(pay),
        penalty: Some(Num(round(*c.pay) - pay)),
        late,
        day,
        team,
        kind: Some(c.kind.clone()),
        ctype: Some(c.ctype.clone()),
        big: Some(c.big == Some(true)),
        took: Some(Num(took.max(1.0))),
        pd: Some(Num(round(total(c)))),
        auto: c.auto,
        tech: c.tech.clone(),
        sub: c.sub.clone(),
    });
    if s.gig_hist.len() > HISTORY {
        s.gig_hist.remove(0);
    }
    // a job can teach the people who did it the technology
    let Some(tech) = c.tech.as_ref().filter(|t| !t.is_empty()) else {
        return;
    };
    for t in &c.tasks {
        let mut seen = HashSet::new();
        for id in t.who.iter().filter(|id| seen.insert(id.as_str())) {
            let Some(i) = s.people.iter().position(|p| p.id == *id) else {
                continue;
            };
            if !s.people[i].techs.contains(tech) && s.rng().chance(0.5) {
                s.people[i].techs.push(tech.clone());
            }
        }
    }
}

fn deliver(s: &mut GameState, i: usize) {
    let c = s.contracts[i].clone();
    let took = *s.day - *c.start;
    let days_late = (took - *c.dl).max(0.0);
    let late = (took > *c.dl).then_some(days_late);
    let cut = (penalty(c.big, &c.client) * days_late).min(PENALTY_CAP);
    let pay = round(*c.pay * (1.0 - cut));
    informal_income(s, c.client.clone(), pay);
    invoice(s, &c, (pay - *c.paid_dep).max(0.0), late, cut);
    known_for(s, &c, pay, late);
    remember(s, &c, pay, took);
    s.contracts.retain(|x| x.id != c.id);
    release(s, &c.id);
    let when = match late {
        Some(days) => msg(
            " ({{daysLate}} days late: −{{v1}}% penalty)",
            &[("daysLate", days.into()), ("v1", round(cut * 100.0).into())],
        ),
        None => msg(
            " ({{took}} of {{dl}} days)",
            &[("took", took.into()), ("dl", c.dl.0.into())],
        ),
    };
    let terms = if *c.net == 0.0 {
        "".into()
    } else {
        msg(", Net {{net}}", &[("net", c.net.0.into())]).into()
    };
    let head = msg("Delivered: {{title}}", &[("title", c.title.into())]);
    let body = msg(
        "{{client}} will pay {{v1}}{{v2}}{{v3}}.",
        &[
            ("client", c.client.clone().into()),
            ("v1", euros(pay).into()),
            ("v2", when.into()),
            ("v3", terms),
        ],
    );
    feed(s, "good", head, body, None, None);
    job_offer(s, &c.client);
}

/// The best level someone's skill reaches; none is an internship.
pub fn level_in(skill: f64) -> f64 {
    NEED.iter()
        .rposition(|need| skill >= *need)
        .map_or(-1.0, |i| i as f64)
}
pub fn job_title(track: usize, level: f64, intern: bool, y: f64) -> String {
    let all = &tables().jobs;
    let now = all.iter().rev().find(|j| y >= j.from).unwrap_or(&all[0]);
    if intern {
        now.intern[track].clone()
    } else {
        now.titles[track][(level as usize).min(8)].clone()
    }
}
/// A happy client may want you for themselves.
fn job_offer(s: &mut GameState, client: &str) {
    let Some(c) = s.clients.get(client) else {
        return;
    };
    let free = s.people.len() == 1 && s.employment.is_none() && s.job_offer.is_none();
    let chance = if !free || c.offered_job.is_some() || *c.gigs < 2.0 || *c.sat < 70.0 {
        0.0
    } else {
        let keen = 0.035 * if c.big { 2.5 } else { 1.0 };
        keen * pow(*c.sat / 100.0, 2.0) * (*c.gigs / 4.0).min(1.0)
    };
    let (name, kind, big) = (c.name.clone(), c.type_.clone(), c.big);
    if !s.rng().chance(chance) {
        return;
    }
    let day = *s.day;
    if let Some(c) = s.clients.get_mut(client) {
        c.offered_job = Some(Num(day));
    }
    let Some(me) = s.founder() else { return };
    let sk = s.people[me].sk;
    let best = sk.iter().fold(f64::MIN, |a, v| a.max(v.0));
    let track = sk.iter().position(|v| v.0 == best).unwrap_or(0);
    let raw = level_in(best).min(4.0);
    let (intern, level) = (raw < 0.0, raw.max(0.0));
    let price = tables().cities.get(s.home_city()).map_or(1.0, |c| c.pay);
    let y = s.year();
    let part = if intern { 0.5 } else { 1.0 };
    let going = market_pay(level, y, false) * price * part;
    let going = going * pay_draw(&mut s.rng(), level, false) * if big { 1.1 } else { 1.0 };
    let salary = round(going / 50.0) * 50.0;
    let id = s.uid("jo");
    s.job_offer = Some(JobOffer {
        id,
        client: name.clone(),
        ctype: kind,
        salary: Num(salary),
        expires: Num(day + 10.0),
        side_share: Num(0.15),
        lvl: Some(Num(level)),
        intern: Some(intern),
        track: Some(Num(track as f64)),
        role: Some(job_title(track, level, intern, y)),
        ..JobOffer::default()
    });
    let head = msg(
        "{{name}} wants to hire you full time",
        &[("name", name.clone().into())],
    );
    let body = msg(
        "They loved your work and offer a permanent job: {{v0}}, steady, no invoices to chase. You'd stop freelancing; your own products only get your evenings.",
        &[("v0", pay_text(s, salary).into())],
    );
    let accept = msg("Accept ({{v0}}/yr)", &[("v0", euros(salary * 12.0).into())]);
    let choices = vec![
        (accept, json!({ "t": "acceptJob" })),
        (msg("Ask for 15% more", &[]), json!({ "t": "counterJob" })),
        (msg("Decline", &[]), json!({ "t": "declineJob" })),
    ];
    ask_by(s, head, body, choices, &name);
}

/// A day past the deadline, and the day the client walks away.
fn overdue(s: &mut GameState, id: &str) {
    let Some(c) = s.contracts.iter().find(|c| c.id == id).cloned() else {
        return;
    };
    let over = *s.day - *c.start - *c.dl;
    if over == 1.0 {
        let head = msg("{{title}} is late", &[("title", c.title.clone().into())]);
        let body = msg(
            "{{client}} expected it by now. The penalty clause costs {{v1}}% of the fee per day, up to {{v2}}%.",
            &[
                ("client", c.client.clone().into()),
                ("v1", round(penalty(c.big, &c.client) * 100.0).into()),
                ("v2", round(PENALTY_CAP * 100.0).into()),
            ],
        );
        feed(s, "bad", head, body, None, None);
    }
    if over <= (*c.dl * 0.5).max(10.0) {
        return;
    }
    // very late: they leave and pay half of what was done
    let part = (100.0 * done(&c)) / total(&c).max(0.01) / 100.0;
    let pay = round(*c.pay * part * 0.5);
    s.contracts.retain(|x| x.id != c.id);
    release(s, &c.id);
    if pay > *c.paid_dep {
        let id = s.uid("inv");
        s.receivables.push(Receivable {
            id,
            client: c.client.clone(),
            title: c.title.clone(),
            amt: Num(pay - *c.paid_dep),
            issued: s.day,
            due: Num(*s.day + 30.0),
            pays: Num(*s.day + 45.0),
            note: format!("{} · cancelled, partial payment", c.title),
            sub: c.sub.clone(),
            ..Receivable::default()
        });
    }
    if let Some(x) = s.clients.get_mut(&c.client) {
        x.sat = Num((*x.sat - 40.0).max(0.0));
        x.cancelled = Some(Num(x.cancelled.map_or(0.0, |v| v.0) + 1.0));
    }
    reputation(s, -3.0, format!("{} cancelled a late job", c.client));
    // the title often names the client already: say it once
    let head = if c.title.contains(&c.client) {
        msg("Cancelled: {{title}}", &[("title", c.title.into())])
    } else {
        msg(
            "{{client}} cancelled: {{title}}",
            &[("client", c.client.into()), ("title", c.title.into())],
        )
    };
    let deposit = if *c.paid_dep == 0.0 {
        "".into()
    } else {
        msg(", minus the deposit", &[]).into()
    };
    let body = msg(
        "{{over}} days past the deadline. They'll pay half of the {{v1}}% that was done{{v2}}.",
        &[
            ("over", over.into()),
            ("v1", round(part * 100.0).into()),
            ("v2", deposit),
        ],
    );
    feed(s, "bad", head, body, None, None);
}

/// A day of the client jobs.
pub fn contracts(s: &mut GameState) {
    let ids = |s: &GameState| -> Vec<String> { s.contracts.iter().map(|c| c.id.clone()).collect() };
    for id in ids(s) {
        let Some(i) = s.contracts.iter().position(|c| c.id == id) else {
            continue;
        };
        if s.contracts[i].tasks.iter().all(|t| *t.done >= *t.total) {
            deliver(s, i);
        } else {
            let share = share_of(s, &id).map(|(_, v)| v);
            pace_day(s, i, share);
            late_ahead(s, i, share);
        }
    }
    for id in ids(s) {
        overdue(s, &id);
    }
}
