//! Staff cuts: who suggests them, whom, and what happens (`src/engine/layoffs.ts`).
use std::collections::{HashMap, HashSet};

use indexmap::IndexMap;
use serde_json::json;

use crate::actions::Reply;
use crate::careers::{probation_days, standings};
use crate::crew::{is_c_level, is_founder};
use crate::cuts::could_save;
use crate::feed::{feed, msg};
use crate::js::{euros, fixed, pow, round};
use crate::json::{Map, Num};
use crate::leavers::{Why, expire_decisions, first_word, forget, record};
use crate::money::spend;
use crate::outsourcing::employer_security;
use crate::permits::today;
use crate::runway::{EASY_MONTHS, SAFE_MONTHS, pace};
use crate::severance::{employment_country, engaged, severance};
use crate::staff::seat_holder;
use crate::state::{GameState, LayoffNotice, LayoffRound, Person};
use crate::tables::tables;

/// Months a cut has to buy to be worth suggesting.
const WORTH: f64 = 3.0;
const ROUNDS: usize = 12;

/// Morale points everyone who stays loses.
fn hit(share: f64, care: bool) -> f64 {
    (8.0 + 90.0 * share).min(35.0) * if care { 0.67 } else { 1.0 }
}
/// [#361] Extra annual voluntary turnover among survivors (Trevor & Nyberg 2008): 13.0% after 0.5% cut, 14.1% at
/// 2%, 14.9% at 5%, 15.5% at 10%, against 10.4% for non-downsizers; elasticity 0.058, care is a game setting.
fn quit_rate(share: f64, care: bool) -> f64 {
    if share <= 0.0 {
        return 0.0;
    }
    (0.13 * pow(share / 0.005, 0.058) - 0.104).max(0.0) * if care { 0.67 } else { 1.0 }
}
/// Annual extra quit risk from rounds still in their 12-month memory.
pub fn quit_extra(s: &GameState) -> f64 {
    let mut survive = 1.0;
    for r in s.layoffs.iter().flatten() {
        if *s.day - *r.d >= 365.0 {
            continue;
        }
        survive *= 1.0 - quit_rate(*r.n / r.of.max(1.0), r.care == Some(true));
    }
    1.0 - survive
}
/// Raise a monthly hazard so its 12-month probability rises by `extra` over the base.
pub fn quit_risk(base: f64, extra: f64) -> f64 {
    if extra <= 0.0 {
        return base;
    }
    (1.0 - pow((pow(1.0 - base, 12.0) - extra).max(0.0), 1.0 / 12.0)).min(0.99)
}
pub fn hiring_freeze(s: &GameState) -> bool {
    let recent = |r: &LayoffRound| *s.day - *r.d < 90.0;
    s.layoff_notice.is_some() || s.layoffs.iter().flatten().any(recent)
}
fn can_go(p: &Person) -> bool {
    let leaving = p.notice.is_some_and(|d| *d != 0.0);
    !is_founder(p) && !is_c_level(p) && !leaving && p.service.is_none() && p.intern_until.is_none()
}
fn saves(s: &GameState, p: &Person) -> f64 {
    *p.salary * (1.0 + employer_security(s, p))
}
/// What it costs to let someone go today; economic reasons count when the company loses money.
fn leave_cost(s: &GameState, p: &Person, care: bool, broke: bool) -> f64 {
    let probation = p.intern_until.is_some() || *s.day - *p.hired < probation_days(s, p);
    severance(s, p, probation, broke) + if care { *p.salary } else { 0.0 }
}

/// Who would go first: the least useful for what they cost, and never lightly the last one of a role.
fn order(s: &GameState, broke: bool) -> Vec<(usize, f64)> {
    struct Row {
        i: usize,
        keep: f64,
        cost: f64,
        month: f64,
    }
    let mut left: HashMap<&str, usize> = HashMap::new();
    for p in s.people.iter().filter(|p| !is_founder(p)) {
        *left.entry(&p.role).or_default() += 1;
    }
    let peers = standings(s);
    let row = |(i, p): (usize, &Person)| {
        let worth = match peers.of(p).map_or(0.5, |x| x.pct) {
            v if v >= 0.8 => 2.0,
            v if v >= 0.5 => 1.2,
            v if v < 0.25 => 0.3,
            _ => 0.8,
        };
        Row {
            i,
            keep: *p.salary * 12.0 * 0.21 * worth,
            cost: leave_cost(s, p, false, broke),
            month: saves(s, p).max(1.0),
        }
    };
    let all = s.people.iter().enumerate().filter(|(_, p)| can_go(p));
    let mut pool: Vec<Row> = all.map(row).collect();
    let mut out = Vec::with_capacity(pool.len());
    while !pool.is_empty() {
        let role = |x: &Row| s.people[x.i].role.as_str();
        let last = |x: &Row| left.get(role(x)).is_none_or(|n| *n <= 1);
        let cost = |x: &Row| (x.keep * if last(x) { 3.0 } else { 1.0 } + x.cost) / x.month;
        let mut best = 0;
        for k in 1..pool.len() {
            if cost(&pool[k]) < cost(&pool[best]) {
                best = k;
            }
        }
        let gone = pool.remove(best);
        if let Some(n) = left.get_mut(s.people[gone.i].role.as_str()) {
            *n = n.saturating_sub(1);
        }
        out.push((gone.i, gone.cost));
    }
    out
}

/// The fewest people whose leaving makes the money last a year, or as long as it can.
fn suggest(s: &GameState) -> Vec<(usize, f64)> {
    let now = pace(s, 0.0);
    if now.net >= 0.0 {
        return Vec::new();
    }
    let mut all = order(s, true);
    let mut net = now.net + could_save(s);
    let mut cash = now.cash;
    let start = cash.max(0.0) / -net.min(-1e-9);
    let (mut best, mut k) = (start, 0);
    for (n, (i, cost)) in all.iter().take(all.len() / 2).enumerate() {
        if best >= EASY_MONTHS || net >= 0.0 {
            break;
        }
        net += saves(s, &s.people[*i]);
        cash -= cost;
        if cash < 0.0 {
            break;
        }
        let m = if net >= 0.0 {
            f64::INFINITY
        } else {
            cash / -net
        };
        if m > best {
            best = m;
            k = n + 1;
        }
    }
    if best < EASY_MONTHS.min(start + WORTH) {
        return Vec::new();
    }
    all.truncate(k);
    all
}

/// The day the notice ends: they leave, with their severance, and the rest are shaken.
fn carry_out(s: &mut GameState, ids: &[String], care: bool) -> Reply {
    s.layoff_notice = None;
    let prev_cuts = crate::morale::job_cuts(s);
    let ids: HashSet<&String> = ids.iter().collect();
    let of = s.people.iter().filter(|p| !is_founder(p)).count() as f64;
    let broke = pace(s, 0.0).net < 0.0;
    let going = s.people.iter().enumerate();
    let going = going.filter(|(_, p)| can_go(p) && ids.contains(&p.id));
    // before anyone leaves: the law looks at today's company
    let going: Vec<(usize, f64)> = going
        .map(|(i, p)| (i, leave_cost(s, p, care, broke)))
        .collect();
    if going.is_empty() {
        return None;
    }
    let total = going.iter().fold(0.0, |a, (_, v)| a + v);
    let mut by: Map<Num> = Map::new();
    let mut mates: HashSet<String> = HashSet::new();
    for (i, cost) in &going {
        let p = &s.people[*i];
        for t in s.teams.iter().filter(|t| t.members.contains(&p.id)) {
            mates.extend(t.members.iter().cloned());
        }
        if !matches!(engaged(s, p), "contractor" | "freelance") {
            let cc = employment_country(s, p).to_owned();
            **by.entry(cc).or_default() += 1.0;
        }
        let pay = *p.salary / s.local_market(p, *p.level).max(1.0);
        let note = format!("Severance for {}", p.name);
        spend(s, "Salaries|Severance", *cost, note, false);
        let why = Why {
            kind: "let go",
            pay,
            ..Why::default()
        };
        record(s, *i, why);
        // the job is gone: nothing to replace
        if let Some(x) = s.exits.iter_mut().flatten().last() {
            x.replaced = Some(true);
        }
    }
    let mut gone = Vec::with_capacity(going.len());
    for (i, _) in going.iter().rev() {
        gone.push(s.people.remove(*i));
    }
    gone.reverse();
    for p in &gone {
        forget(s, p);
    }
    expire_decisions(s);
    let n = gone.len() as f64;
    let hit = hit(n / of.max(1.0), care);
    for p in s.people.iter_mut().filter(|p| !is_founder(p)) {
        let close = if mates.contains(&p.id) { 5.0 } else { 0.0 };
        *p.morale = (*p.morale - hit * 0.6 - close).clamp(1.0, 100.0);
        let before = p.cut.map_or(prev_cuts, |v| v.0);
        p.cut = Some(Num(before - hit * 0.6 - close));
    }
    let day = s.day;
    let rounds = s.layoffs.get_or_insert_default();
    rounds.push(LayoffRound {
        d: day,
        n: Num(n),
        of: Num(of),
        care: care.then_some(true),
        by: Some(by),
    });
    if rounds.len() > ROUNDS {
        rounds.remove(0);
    }
    let names: Vec<&str> = gone.iter().map(|p| p.name.as_str()).collect();
    let body = msg(
        "{{names}}. Severance: {{v0}}. The people who stay are shaken: expect slower work and some to leave for good.",
        &[
            ("names", names.join(", ").into()),
            ("v0", euros(total).into()),
        ],
    );
    let head = msg("{{n}} people let go", &[("n", n.into())]);
    feed(s, "bad", head, body, None, None);
    Some(msg("{{n}} people have left.", &[("n", n.into())]))
}
/// Days of consultation the law asks for, for the staff cuts of a country together. Rules outside the EU/EEA, UK
/// and US come from `tables().dismissals` (`src/engine/data/dismissals.ts`).
fn consultation(s: &GameState, going: &[&Person]) -> Option<f64> {
    let own = |p: &&&Person| !matches!(engaged(s, p), "contractor" | "freelance");
    let mut by: IndexMap<&str, f64> = IndexMap::new();
    for p in going.iter().filter(own) {
        *by.entry(employment_country(s, p)).or_default() += 1.0;
    }
    let from = &tables().permits.eea_from;
    let day = today(s);
    let mut days: Option<f64> = None;
    for (cc, now) in by {
        let past = |within: f64| {
            let recent = s
                .layoffs
                .iter()
                .flatten()
                .filter(|r| *s.day - *r.d < within);
            let there = |r: &LayoffRound| r.by.as_ref()?.get(cc).map(|v| v.0);
            recent.fold(0.0, |a, r| a + there(r).unwrap_or(0.0))
        };
        let staff = s.people.iter().filter(|p| !is_founder(p));
        let mut here = 0.0;
        for p in staff {
            if own(&&p) && employment_country(s, p) == cc {
                here += 1.0;
            }
        }
        if cc == "US" {
            let (n, all) = (now + past(30.0), here + past(30.0));
            if all >= 100.0 && n >= 50.0 && (n >= all / 3.0 || n >= 500.0) {
                days = Some(60.0);
            }
            continue;
        }
        if cc == "GB" {
            let n = now + past(90.0);
            if n >= 20.0 {
                let wait = if n >= 100.0 {
                    if day >= 20_130_406.0 { 45.0 } else { 90.0 }
                } else {
                    30.0
                };
                days = Some(days.unwrap_or(0.0).max(wait));
            }
            continue;
        }
        if from.get(cc).is_some_and(|d| day >= *d) {
            let within = if cc == "ES" { 90.0 } else { 30.0 };
            let (n, all) = (now + past(within), here + past(within));
            let least = if all >= 300.0 {
                30.0
            } else if all >= 100.0 {
                (all / 10.0).ceil()
            } else if cc == "ES" || all > 20.0 {
                10.0
            } else {
                f64::INFINITY
            };
            if n >= least {
                days = Some(days.unwrap_or(0.0).max(30.0));
            }
            continue;
        }
        for r in tables()
            .dismissals
            .iter()
            .filter(|r| r.cc == cc && day >= r.from && r.to.is_none_or(|to| day < to))
        {
            let (n, all) = (now + past(r.window), here + past(r.window));
            if r.staff_min.is_some_and(|m| all < m) {
                continue;
            }
            let hit = match r.tiers.as_deref() {
                Some(tiers) => tiers.iter().any(|(w, min)| now + past(*w) >= *min),
                None => {
                    let least = r
                        .min
                        .unwrap_or(f64::INFINITY)
                        .min(r.share.map_or(f64::INFINITY, |share| (share * all).ceil()));
                    n >= least
                }
            };
            if hit {
                days = Some(days.unwrap_or(0.0).max(r.days));
            }
        }
    }
    days
}
/// You announce staff cuts: they happen at once, or after the consultation the law asks for.
pub fn announce(s: &mut GameState, ids: &[String], care: bool) -> Reply {
    if s.layoff_notice.is_some() {
        return Some(msg("Job cuts are already announced.", &[]));
    }
    let broke = pace(s, 0.0).net < 0.0;
    let all = s.people.iter().filter(|p| can_go(p) && ids.contains(&p.id));
    let going: Vec<&Person> = all.collect();
    if going.is_empty() {
        return Some(msg("Choose who goes first.", &[]));
    }
    let costs = going.iter().map(|p| leave_cost(s, p, care, broke));
    let cost = round(costs.fold(0.0, |a, v| a + v));
    if *s.cash < cost {
        return Some(msg(
            "Severance would cost {{v0}}. Your business has {{v1}}.",
            &[("v0", euros(cost).into()), ("v1", euros(*s.cash).into())],
        ));
    }
    let days = consultation(s, &going);
    let list: Vec<String> = going.iter().map(|p| p.id.clone()).collect();
    s.jobs.clear(); // nobody hires and lets go at the same time
    let Some(days) = days else {
        return carry_out(s, &list, care);
    };
    let n = list.len() as f64;
    s.layoff_notice = Some(LayoffNotice {
        ids: list,
        care: care.then_some(true),
        day: s.day,
        due: Num(*s.day + days),
    });
    let wait = [("days", days.into())];
    let head = msg("Job cuts announced: {{n}} people", &[("n", n.into())]);
    let body = msg(
        "The law asks for {{days}} days of consultation first. Everyone is waiting to hear who goes, and morale falls meanwhile.",
        &wait,
    );
    feed(s, "bad", head, body, None, None);
    Some(msg(
        "Announced. They leave in {{days}} days, unless you call it off.",
        &wait,
    ))
}
pub fn call_off(s: &mut GameState) -> Reply {
    s.layoff_notice.take()?;
    let body = "Everyone keeps their job. It will take a while before they stop worrying.";
    let head = msg("Job cuts called off", &[]);
    feed(s, "good", head, msg(body, &[]), None, None);
    Some(msg("Called off.", &[]))
}

pub fn layoffs(s: &mut GameState) {
    let day = *s.day;
    if let Some(x) = s.layoff_notice.take_if(|x| day >= *x.due) {
        carry_out(s, &x.ids, x.care == Some(true));
    }
    let asked = s.layoff_ask.map_or(-999.0, |d| d.0);
    if day % 30.0 != 20.0 || day - asked < 90.0 || hiring_freeze(s) {
        return;
    }
    let cfo = seat_holder(s, "finance").filter(|p| !is_founder(p));
    let ceo = || s.people.iter().find(|p| p.role == "ceo" && !is_founder(p));
    let Some(by) = cfo.or_else(ceo).map(|p| first_word(&p.name)) else {
        return;
    };
    let now = pace(s, 0.0);
    let staff = s.people.iter().filter(|p| can_go(p)).count();
    if s.company.is_none() || now.net >= 0.0 || now.months >= SAFE_MONTHS || staff < 2 {
        return;
    }
    let who = suggest(s);
    if who.is_empty() {
        return;
    }
    s.layoff_ask = Some(s.day);
    // in the order of the staff list, as the plan adds them up
    let mut who = who;
    who.sort_by_key(|x| x.0);
    let saved = who.iter().fold(0.0, |a, x| a + saves(s, &s.people[x.0]));
    let cost = who.iter().fold(0.0, |a, x| a + x.1);
    let n = who.len() as f64;
    let of = s.people.iter().filter(|p| !is_founder(p)).count() as f64;
    let head = msg(
        "{{v0}}: we need to talk about staff cuts",
        &[("v0", by.into())],
    );
    let body = msg(
        "The money lasts {{now}} months. Letting {{n}} people go saves {{save}} a month and costs {{cost}} once. It would hit morale hard: about {{hit}} points for everyone who stays. More income or a funding round would avoid it. Nothing happens unless you decide it (Company → Leadership).",
        &[
            ("now", fixed(now.months, 1).into()),
            ("n", n.into()),
            ("save", euros(round(saved)).into()),
            ("cost", euros(round(cost)).into()),
            ("hit", round(hit(n / of.max(1.0), false)).into()),
        ],
    );
    let mut choices = Vec::new();
    if !s.jobs.is_empty() {
        let ids: Vec<&String> = s.jobs.iter().map(|j| &j.id).collect();
        choices.push((
            msg("Close the open posts first", &[]),
            json!({ "t": "closeJobs", "ids": ids }),
        ));
    }
    choices.push((msg("Not now", &[]), json!({ "t": "noop" })));
    feed(s, "decision", head, body, Some(choices), None);
}
