//! Keeping products running: outages, error budgets, on-call and service credits (`src/engine/reliability.ts`).
use serde::Serialize;
use serde_json::json;

use crate::crew::{department, is_founder};
use crate::feed::{feed, msg};
use crate::js::{euros, fixed, grouped, pow, round, text, to_places};
use crate::json::Num;
use crate::market::needs_servers;
use crate::money::{reputation, spend};
use crate::privacy::{days_to_contain, security};
use crate::rng::fnv;
use crate::state::{FeedMessage, GameState, Incident, Person, Product};
use crate::tables::tables;

/// The promises on uptime a product can make; the first is none.
const PROMISES: [f64; 5] = [0.0, 0.99, 0.995, 0.999, 0.9995];
/// Share of the week outside office hours.
const OFF_HOURS: f64 = 128.0 / 168.0;
/// Changes that fail with no reliability work, and with plenty (DORA's low and elite teams).
const FAILS_LOW: f64 = 0.53;
const FAILS_ELITE: f64 = 0.075;
const MONTHS: [&str; 12] = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

fn promise(p: &Product) -> f64 {
    let usual = if p.category().b2b { 0.995 } else { 0.0 };
    p.slo.map_or(usual, |v| *v)
}
/// Businesses pay for a promise: each step up sells more.
pub fn promise_sells(p: &Product) -> f64 {
    if !p.category().b2b {
        return 1.0;
    }
    let slo = promise(p);
    let step = PROMISES.iter().position(|v| *v == slo).unwrap_or(0);
    1.0 + 0.08 * step as f64 - if slo == 0.0 { 0.1 } else { 0.0 }
}

pub fn ops_needed(p: &Product) -> f64 {
    0.2 + 0.15 * (1.0 + *p.users / 2_000.0).log10()
}
fn ops_effort(p: &Product) -> f64 {
    *p.ops_avg.unwrap_or(p.gtm.ops)
}
/// How much of the time it needs from operations it gets, from 0 to 1.
pub fn coverage(p: &Product) -> f64 {
    (ops_effort(p) / ops_needed(p)).min(1.0)
}
/// Median hours to restore service.
fn restore_time(p: &Product) -> f64 {
    0.6 + 8.5 * pow(1.0 - coverage(p), 1.5)
}
/// How much of the reliability work it needs gets done, from 0 to 1.
fn sre(p: &Product) -> f64 {
    (p.sre_avg.map_or(0.0, |v| *v) / ops_needed(p)).min(1.0)
}
/// Share of releases that cause trouble.
fn releases_fail(p: &Product) -> f64 {
    FAILS_LOW - (FAILS_LOW - FAILS_ELITE) * sre(p)
}
/// Chance of an outage today: load on the servers (a queue, M/M/1), debt and fresh releases.
fn fail_rate(s: &GameState, p: &Product, host: Option<&str>) -> f64 {
    if !needs_servers(p) {
        return 0.0;
    }
    let host = tables().stack("host", host).map_or(5.0, |o| o.rl);
    let load = ((*p.users / 15_000.0 + 0.05) / (0.25 + *p.gtm.ops + host / 20.0)).min(0.95);
    let just = |f: &crate::state::Feature| {
        f.status == "done" && f.shipped.is_some_and(|d| *s.day - *d <= 3.0)
    };
    let release = if p.features.iter().any(just) {
        1.0 + (0.5 * releases_fail(p)) / FAILS_LOW
    } else {
        1.0
    };
    0.002 * (1.0 + load / (1.0 - load)) * (1.0 + *p.debt / 200.0) * release
}

fn hours_down(s: &GameState, p: &Product, days: f64) -> f64 {
    let all = p.incidents.iter().flatten();
    all.filter(|i| *s.day - *i.d < days)
        .fold(0.0, |a, i| a + *i.h)
}
pub fn availability(s: &GameState, p: &Product, days: f64) -> f64 {
    let since = p.launch_day.map_or(days, |d| *s.day - *d);
    let live = days.min(since).max(1.0);
    1.0 - hours_down(s, p, live) / (live * 24.0)
}
#[derive(Serialize)]
struct Budget {
    hours: f64,
    used: f64,
    left: f64,
}
/// Hours a month it may be down and still keep its promise.
fn error_budget(s: &GameState, p: &Product) -> Option<Budget> {
    let slo = promise(p);
    if slo == 0.0 {
        return None;
    }
    let hours = (1.0 - slo) * 30.0 * 24.0;
    let used = hours_down(s, p, 30.0);
    Some(Budget {
        hours,
        used,
        left: hours - used,
    })
}

fn hours(h: f64) -> String {
    if h < 1.0 {
        format!("{} min", text(round(h * 60.0)))
    } else if h < 48.0 {
        format!("{} h", text(to_places(h, 1)))
    } else {
        format!("{} days", fixed(h / 24.0, 1))
    }
}
fn percent(v: f64) -> String {
    if v == 0.0 {
        "none".into()
    } else {
        format!("{}%", text(to_places(v * 100.0, 2)))
    }
}
fn first_name(p: &Person) -> &str {
    p.name.split(' ').next().unwrap_or_default()
}

/// [#36] Out of error budget, releases stop until it's back within its promise (Google's SRE workbook).
fn budget_policy(s: &mut GameState, at: usize) {
    let p = &s.products[at];
    let spent = error_budget(s, p).filter(|b| b.left < 0.0);
    let on = p.eb_policy != Some(false) && p.stage != "dev";
    let name = p.name.clone();
    match (spent.filter(|_| on), p.eb_halt) {
        (Some(b), None) => {
            s.products[at].eb_halt = Some(s.day);
            feed(
                s,
                "bad",
                msg("{{name}}: feature releases stop", &[("name", name.into())]),
                msg(
                    "It has used its whole error budget ({{v0}} down in 30 days, {{v1}} allowed). Under the error-budget policy the team fixes bugs, pays down debt and keeps it running until it's back within its SLA. Turn the policy off under Products → Reliability.",
                    &[("v0", hours(b.used).into()), ("v1", hours(b.hours).into())],
                ),
                None,
                None,
            );
        }
        (None, Some(since)) => {
            s.products[at].eb_halt = None;
            let days = *s.day - *since;
            feed(
                s,
                "good",
                msg(
                    "{{name}}: back within its error budget",
                    &[("name", name.into())],
                ),
                msg(
                    "After {{v0}} days of reliability work, feature releases start again.",
                    &[("v0", days.into())],
                ),
                None,
                None,
            );
        }
        _ => {}
    }
}

/// People who keep this product running, by id.
fn rota(s: &GameState, p: &Product) -> Vec<usize> {
    let keeps = |x: &Person| {
        x.activities.iter().any(|a| {
            let here = a
                .target
                .as_ref()
                .is_some_and(|t| t.kind == "product" && t.id.as_ref() == Some(&p.id));
            here && (a.task.as_deref() == Some("Run")
                || a.detail.as_ref().is_some_and(|d| d.kind == "ops"))
        })
    };
    let mut all: Vec<usize> = (0..s.people.len())
        .filter(|&i| keeps(&s.people[i]))
        .collect();
    all.sort_by(|&a, &b| s.people[a].id.cmp(&s.people[b].id));
    all
}
/// An outage of this product on a day falls out of office hours: always the same answer.
fn at_night(id: &str, day: f64) -> bool {
    f64::from(fnv(&format!("{id}:{}:night", text(day)))) / 4_294_967_296.0 < OFF_HOURS
}
/// How much of a database outage's usual length is left, with the best database skill on call.
fn database_help(s: &GameState, p: &Product) -> f64 {
    let skill = rota(s, p).into_iter();
    let skill = skill.map(|i| s.people[i].db.map_or(0.0, |v| *v));
    ((0.3 + 0.15) / (0.3 + skill.fold(0.0, f64::max) / 100.0)).min(1.0)
}
/// Out of hours, whoever is on call this week is woken up and gets tired.
fn page_at_night(s: &mut GameState, at: usize, h: f64) -> Option<usize> {
    let p = &s.products[at];
    if !at_night(&p.id, *s.day) {
        return None;
    }
    let on_call = rota(s, p);
    let week = (*s.day / 7.0).floor() as usize;
    let who = *on_call.get(week % on_call.len().max(1))?;
    *s.people[who].fatigue += h.min(12.0);
    Some(who)
}

/// Why this product needs more people on operations, if it does.
pub fn ops_need(s: &GameState, p: &Product) -> Option<FeedMessage> {
    if p.stage == "dev" || !needs_servers(p) {
        return None;
    }
    let cover = coverage(p);
    if cover >= 0.7 {
        return None;
    }
    let is_ops = |x: &&Person| department(&x.role) == "ops";
    let ops: Vec<&Person> = s.people.iter().filter(is_ops).collect();
    if ops.iter().any(|x| *s.day - *x.hired < 30.0) {
        return None;
    }
    let down = hours_down(s, p, 30.0);
    let credited = |i: &&Incident| i.credit.is_some_and(|c| *c != 0.0) && *s.day - *i.d < 90.0;
    let missed = p.incidents.iter().flatten().any(|i| credited(&i));
    let idle = if !ops.is_empty() && ops_effort(p) < 0.05 {
        msg("; none of your {{n}} ops engineers works on it (put them in a team responsible for Ops on it, e.g. a Platform team)", &[("n", (ops.len() as f64).into())]).into()
    } else {
        "".into()
    };
    let nums = msg(
        "on-call coverage {{v0}}%: ops effort {{v1}} of {{v2}} needed{{v3}}",
        &[
            ("v0", round(cover * 100.0).into()),
            ("v1", fixed(ops_effort(p), 2).into()),
            ("v2", fixed(ops_needed(p), 2).into()),
            ("v3", idle),
        ],
    );
    let name = || ("name", p.name.clone().into());
    let nums = ("nums", nums.into());
    if missed {
        return Some(msg(
            "{{name}} missed its SLA recently and paid service credits ({{nums}})",
            &[name(), nums],
        ));
    }
    if error_budget(s, p).is_some_and(|b| b.left < 0.0) {
        return Some(msg(
            "{{name}} used its whole error budget: {{v1}} down in 30 days ({{nums}})",
            &[name(), ("v1", hours(down).into()), nums],
        ));
    }
    if down >= 4.0 {
        return Some(msg(
            "{{name}} was down {{v1}} in the last 30 days; it takes ≈{{v2}} to restore ({{nums}})",
            &[
                name(),
                ("v1", hours(down).into()),
                ("v2", hours(restore_time(p)).into()),
                nums,
            ],
        ));
    }
    (*p.users > 5_000.0 && cover < 0.4).then(|| {
        msg(
            "{{name}} has {{v1}}k users ({{nums}})",
            &[name(), ("v1", round(*p.users / 1_000.0).into()), nums],
        )
    })
}

/// How reliable and how safe a product is, for the screens.
#[derive(Serialize)]
pub struct Report<'a> {
    id: &'a str,
    /// the uptime it promises, 0 for none
    promise: f64,
    /// uptime in the last 30 days and 12 months, and hours down in the year
    month: f64,
    year: f64,
    down: f64,
    budget: Option<Budget>,
    /// days between outages
    between: Option<f64>,
    /// typical hours to restore it now
    restore: f64,
    /// outages expected a month, where it is and on each host
    risk: f64,
    hosts: Vec<(&'static str, f64)>,
    /// effort from operations, what it needs, and how much of it that covers
    effort: f64,
    needed: f64,
    cover: f64,
    /// why it needs more people on operations
    need: Option<FeedMessage>,
    sre: f64,
    fails: f64,
    /// who is on call, by id, and their pages at night in 30 days
    rota: Vec<&'a str>,
    nights: Vec<(&'a str, f64)>,
    /// security maturity, and days to find and contain a breach
    security: f64,
    contain: f64,
}
pub fn reports(s: &GameState) -> Vec<Report<'_>> {
    s.products.iter().map(|p| report(s, p)).collect()
}
fn report<'a>(s: &'a GameState, p: &'a Product) -> Report<'a> {
    let all = p.incidents.as_deref().unwrap_or_default();
    let between = match all {
        [first, .., last] => Some((*last.d - *first.d) / (all.len() - 1) as f64),
        _ => None,
    };
    let mut nights: Vec<(&str, f64)> = Vec::new();
    for i in all.iter().filter(|i| *s.day - *i.d < 30.0) {
        let Some(who) = i.night.as_deref() else {
            continue;
        };
        match nights.iter_mut().find(|x| x.0 == who) {
            Some(x) => x.1 += 1.0,
            None => nights.push((who, 1.0)),
        }
    }
    let month = |host: Option<&str>| fail_rate(s, p, host) * 30.0;
    let hosts = tables().stacks.iter().filter(|o| o.g == "host");
    let on_call = rota(s, p).into_iter();
    Report {
        id: &p.id,
        promise: promise(p),
        month: availability(s, p, 30.0),
        year: availability(s, p, 365.0),
        down: hours_down(s, p, 365.0),
        budget: error_budget(s, p),
        between,
        restore: restore_time(p),
        risk: month(p.stack.part("host")),
        hosts: hosts.map(|o| (o.v.as_str(), month(Some(&o.v)))).collect(),
        effort: ops_effort(p),
        needed: ops_needed(p),
        cover: coverage(p),
        need: ops_need(s, p),
        sre: sre(p),
        fails: releases_fail(p),
        rota: on_call.map(|i| s.people[i].id.as_str()).collect(),
        nights,
        security: security(p),
        contain: days_to_contain(p),
    }
}

/// Who speaks for engineering: the most senior engineer, or all of them.
fn engineers_voice(s: &GameState) -> String {
    let engineers = s
        .people
        .iter()
        .filter(|x| !is_founder(x) && matches!(department(&x.role), "eng" | "ops"));
    let above = |a: &Person, b: &Person| {
        *a.level > *b.level || (*a.level == *b.level && *a.sk[2] > *b.sk[2])
    };
    let top = engineers.reduce(|best, x| if above(x, best) { x } else { best });
    top.filter(|x| *x.level >= 3.0)
        .map_or_else(|| "Your engineers".into(), |x| first_name(x).to_owned())
}

/// After an outage that hurt, engineering asks for someone on call.
fn suggest_ops(s: &mut GameState, at: usize, h: f64) {
    let p = &s.products[at];
    if s.company.is_none() || (h < 2.0 && *p.users < 2_000.0) {
        return;
    }
    let cover = coverage(p);
    let thin = || {
        let who = if cover < 0.2 {
            "nobody"
        } else {
            "too few people"
        };
        (cover < 0.5).then(|| {
            msg(
                "{{v0}} was just down {{v1}} and {{v2}} watch the servers",
                &[
                    ("v0", p.name.clone().into()),
                    ("v1", hours(h).into()),
                    ("v2", msg(who, &[]).into()),
                ],
            )
        })
    };
    let Some(why) = ops_need(s, p).or_else(thin) else {
        return;
    };
    let asked = s.ops_asked.is_some_and(|d| *s.day - *d < 60.0);
    if asked || s.jobs.iter().any(|j| j.role == "ops") {
        return;
    }
    let duty = |t: &&crate::state::Team| t.duties.iter().flatten().any(|d| d == "ops");
    let platform = s.teams.iter().find(duty);
    let on_it = |t: &&crate::state::Team| {
        t.alloc
            .iter()
            .any(|a| a.target.kind == "product" && a.target.id.as_ref() == Some(&p.id))
    };
    let team = platform
        .or_else(|| s.teams.iter().find(on_it))
        .or(s.teams.first());
    let team = team.map_or("", |t| t.id.as_str());
    let pay = s.job_market("ops", 2.0);
    let title = msg(
        "{{who}}: we need someone on call for {{name}}",
        &[
            ("who", engineers_voice(s).into()),
            ("name", p.name.clone().into()),
        ],
    );
    let joins = match platform {
        Some(t) => msg(
            " They'd join {{name}}, your Platform team.",
            &[("name", t.name.clone().into())],
        ),
        None => msg(
            " With two or more, a Platform team (Team → Teams, Responsible for: Ops) covers every product.",
            &[],
        ),
    };
    let body = msg(
        "{{why}}. An ops engineer watches the servers, restores service in minutes instead of hours and prevents outages as load grows.{{v1}} Market rate ≈ {{v2}}/month.",
        &[
            ("why", why.into()),
            ("v1", joins.into()),
            ("v2", euros(pay).into()),
        ],
    );
    let post = json!({
        "t": "postJob", "role": "ops", "lvl": 2, "sal": Num(pay), "remote": "hybrid", "lang": "",
        "chan": "board", "team": team,
    });
    let choices = vec![
        (
            msg(
                "Post a job: Ops engineer · {{v0}}/mo",
                &[("v0", euros(pay).into())],
            ),
            post,
        ),
        (msg("Not now", &[]), json!({ "t": "noop" })),
    ];
    s.ops_asked = Some(s.day);
    feed(s, "decision", title, body, Some(choices), None);
}

/// A day of a product's servers.
pub fn reliability(s: &mut GameState, at: usize) {
    budget_policy(s, at);
    let weekday = s.date().is_some_and(|d| (1..=5).contains(&d.weekday()));
    let p = &mut s.products[at];
    if weekday {
        // about two working weeks
        let mean =
            |old: f64, new: Option<Num>| Some(Num(old * 0.85 + new.map_or(0.0, |v| *v) * 0.15));
        let before = |v: Option<Num>| v.map_or(0.0, |v| *v);
        p.ops_avg = match p.ops_avg {
            None => Some(p.gtm.ops),
            Some(old) => mean(*old, Some(p.gtm.ops)),
        };
        p.sre_avg = mean(before(p.sre_avg), p.gtm.sre);
        p.sec_avg = mean(before(p.sec_avg), p.gtm.sec);
    }
    if *p.outage_days > 0.0 {
        *p.outage_days -= 1.0;
    }
    let chance = fail_rate(s, &s.products[at], s.products[at].stack.part("host"));
    if s.rng().chance(chance) {
        outage(s, at);
    }
}

fn outage(s: &mut GameState, at: usize) {
    const DATABASE: &str = "a database overload";
    let p = &s.products[at];
    let (median, indebted) = (restore_time(p), *p.debt > 40.0);
    let causes: &[&str] = if indebted {
        &[
            DATABASE,
            "a bad deploy",
            "a memory leak in old code",
            "a full disk",
        ]
    } else {
        &[
            "a bad deploy",
            "a traffic spike",
            "the hosting provider",
            "an expired certificate",
            DATABASE,
        ]
    };
    let mut h = s.rng().lognormal(median, 0.8).clamp(0.1, 72.0);
    let cause = causes[s.rng().index(causes.len())];
    if cause == DATABASE {
        h = (h * database_help(s, &s.products[at])).max(0.1);
    }
    let day = s.day;
    let night = page_at_night(s, at, h);
    let paged = night.map(|i| first_name(&s.people[i]).to_owned());
    let woken = night.map(|i| s.people[i].id.clone());
    let p = &mut s.products[at];
    let hit = round(*p.users);
    let all = p.incidents.get_or_insert_default();
    all.push(Incident {
        d: day,
        h: Num(to_places(h, 1)),
        users: Num(hit),
        cause: cause.to_owned(),
        night: woken,
        ..Default::default()
    });
    if all.len() > 80 {
        all.remove(0);
    }
    p.outage_days = Num((h / 24.0).ceil());
    *p.users *= 1.0 - (0.002 * h).min(0.05);
    let angry = *p.users * 0.0004 * (1.0 + h).min(12.0) * 1.5;
    *p.votes += angry;
    *p.rsum += angry * 1.3;
    let noticed = if p.category().b2b { 0.5 } else { 0.3 };
    let seen = (*p.users / 20_000.0).min(1.0) * (h / 4.0).min(3.0) * noticed;
    let (name, cover) = (p.name.clone(), coverage(p));
    if seen >= 0.05 {
        reputation(s, -seen, format!("{name} outage ({})", hours(h)));
    }
    suggest_ops(s, at, h);
    let covered = ("v0", round(cover * 100.0).into());
    let who = if cover < 0.3 {
        msg(
            " Nobody was on call: it took until someone noticed. An ops engineer (or a Platform team) restores service much faster.",
            &[],
        )
    } else if let Some(who) = paged {
        msg(
            " It happened out of hours: {{who}} was paged and fixed it at night (coverage {{v0}}%).",
            &[("who", who.into()), covered],
        )
    } else {
        msg(" The ops team restored it (coverage {{v0}}%).", &[covered])
    };
    feed(
        s,
        "bad",
        msg(
            "{{name}} was down for {{v1}}",
            &[("name", name.into()), ("v1", hours(h).into())],
        ),
        msg(
            "Cause: {{cause}}. {{v1}} users affected; angry reviews came in.{{v2}}",
            &[
                ("cause", cause.into()),
                ("v1", grouped(hit).into()),
                ("v2", who.into()),
            ],
        ),
        None,
        None,
    );
}

/// On the 1st: customers get part of the month back if last month broke the promise.
pub fn service_credits(s: &mut GameState, at: usize) {
    let p = &s.products[at];
    let slo = promise(p);
    let Some(last) = s
        .date()
        .map(|d| d.plus(-1))
        .filter(|_| slo != 0.0 && *p.mrr != 0.0)
    else {
        return;
    };
    let (_, month, days) = last.parts();
    let (month, days) = (MONTHS[month as usize - 1], days as f64);
    let today = *s.day;
    let live = days.min(today - p.launch_day.map_or(0.0, |d| *d));
    if live < 7.0 {
        return;
    }
    let in_month = |i: &&Incident| *i.d >= today - days && *i.d < today;
    let down = p
        .incidents
        .iter()
        .flatten()
        .filter(in_month)
        .fold(0.0, |a, i| a + *i.h);
    let up = 1.0 - down / (live * 24.0);
    if up >= slo {
        return;
    }
    let part = if up < 0.95 {
        0.5
    } else if up < 0.99 {
        0.25
    } else {
        0.1
    };
    let credit = round(*p.mrr * part);
    let (name, shown) = (p.name.clone(), fixed(up * 100.0, 2));
    let note = format!("{name}: {month} availability {shown}% < {}", percent(slo));
    spend(s, "Products|SLA service credits", credit, note, false);
    let p = &mut s.products[at];
    if let Some(i) = p.incidents.as_mut().and_then(|l| l.last_mut()) {
        **i.credit.get_or_insert_default() += credit;
    }
    p.sla_miss = Some(Num(p.sla_miss.map_or(0.0, |n| *n) + 1.0));
    feed(
        s,
        "bad",
        msg("{{name}} missed its SLA", &[("name", name.into())]),
        msg(
            "{{v0}}: {{v1}}% up against the {{v2}} you promise. Customers get {{v3}}% of the month back as service credits: {{v4}}. Lower the promise or invest in operations.",
            &[
                ("v0", month.into()),
                ("v1", shown.into()),
                ("v2", percent(slo).into()),
                ("v3", round(part * 100.0).into()),
                ("v4", euros(credit).into()),
            ],
        ),
        None,
        None,
    );
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::state::{Activity, ActivityTarget};

    #[test]
    fn three_in_four_outages_are_out_of_hours() {
        let nights = (0..2_000).filter(|d| at_night("p1", f64::from(*d))).count();
        assert!((nights as f64 / 2_000.0 - OFF_HOURS).abs() < 0.05);
    }

    #[test]
    fn a_database_expert_on_call_shortens_its_outages() {
        let mut s = GameState::default();
        let p = Product {
            id: "p1".into(),
            ..Default::default()
        };
        assert_eq!(database_help(&s, &p), 1.0);
        s.people.push(Person {
            db: Some(Num(80.0)),
            activities: vec![Activity {
                target: Some(ActivityTarget {
                    kind: "product".into(),
                    id: Some("p1".into()),
                }),
                task: Some("Run".into()),
                ..Default::default()
            }],
            ..Default::default()
        });
        assert!((database_help(&s, &p) - 0.45 / 1.1).abs() < 1e-9);
    }
}
