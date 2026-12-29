//! Staff cuts: who suggests them, whom, and what happens (`src/engine/layoffs.ts`, `costCuts` in
//! `src/engine/exec.ts`).
use std::collections::{HashMap, HashSet};

use serde_json::json;

use crate::accounts::{hosting, month_year};
use crate::careers::{probation_days, standings};
use crate::crew::{is_c_level, is_founder};
use crate::desks::occupants;
use crate::feed::{feed, msg};
use crate::js::{euros, fixed, round};
use crate::json::{Map, Num};
use crate::leavers::{Why, expire_decisions, first_word, forget, record};
use crate::money::spend;
use crate::outsourcing::{employer_security, is_outsourcing, office_monthly};
use crate::runway::{EASY_MONTHS, SAFE_MONTHS, pace};
use crate::severance::{employment_country, engaged, severance};
use crate::staff::seat_holder;
use crate::state::{GameState, LayoffRound, Person};
use crate::tables::tables;

/// Months a cut has to buy to be worth suggesting.
const WORTH: f64 = 3.0;
const ROUNDS: usize = 12;

/// Morale points everyone who stays loses.
fn hit(share: f64, care: bool) -> f64 {
    (8.0 + 90.0 * share).min(35.0) * if care { 0.67 } else { 1.0 }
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

/// What the four biggest other savings come to: empty offices, perks and products that lose money.
fn other_cuts(s: &GameState) -> f64 {
    let mut all: Vec<f64> = Vec::new();
    if s.offices.len() > 1 {
        for o in &s.offices {
            let full = occupants(s, o).count() as f64 / o.desks.max(1.0);
            let cost = office_monthly(o);
            if o.id != s.hq && !o.own && full < 0.4 && cost > 0.0 {
                all.push(round(cost));
            } else if o.own && full < 0.25 {
                all.push(round(*o.desks * 150.0));
            }
        }
    }
    let perks = s.perks.iter().filter_map(|id| tables().perks.get(id));
    all.extend(perks.map(|p| p.monthly).filter(|v| *v > 0.0));
    let y = month_year(s);
    for p in s.products.iter().filter(|p| p.stage != "dev") {
        let bill = hosting(p, y);
        if *p.mrr < bill * 0.8 && *p.users < 2_000.0 {
            all.push(round(bill - *p.mrr));
        }
    }
    let losing = s.subs.iter().flatten();
    let losing = losing.filter(|x| !is_outsourcing(x) && *x.margin < 0.0);
    all.extend(losing.map(|x| round((-*x.margin * *x.rev) / 12.0)));
    all.sort_by(|a, b| b.total_cmp(a));
    all.iter().take(4).fold(0.0, |a, v| a + v)
}

/// The fewest people whose leaving makes the money last a year, or as long as it can.
fn suggest(s: &GameState) -> Vec<(usize, f64)> {
    let now = pace(s, 0.0);
    if now.net >= 0.0 {
        return Vec::new();
    }
    let mut all = order(s, true);
    let mut net = now.net + other_cuts(s);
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
fn carry_out(s: &mut GameState) {
    let Some(plan) = s.layoff_notice.take() else {
        return;
    };
    let care = plan.care == Some(true);
    let ids: HashSet<&String> = plan.ids.iter().collect();
    let of = s.people.iter().filter(|p| !is_founder(p)).count() as f64;
    let broke = pace(s, 0.0).net < 0.0;
    let going = s.people.iter().enumerate();
    let going = going.filter(|(_, p)| can_go(p) && ids.contains(&p.id));
    // before anyone leaves: the law looks at today's company
    let going: Vec<(usize, f64)> = going
        .map(|(i, p)| (i, leave_cost(s, p, care, broke)))
        .collect();
    if going.is_empty() {
        return;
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
}

pub fn layoffs(s: &mut GameState) {
    let day = *s.day;
    if s.layoff_notice.as_ref().is_some_and(|x| day >= *x.due) {
        carry_out(s);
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
