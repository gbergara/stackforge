//! [M64] [M65] Invoices: payments, reminders, formal demands, court and agencies (`src/engine/collections.ts`,
//! `src/engine/collectionsPolicy.ts`, `receivablesTick` in `src/engine/contracts.ts`).
use std::collections::HashMap;

use serde::{Deserialize, Serialize};

use crate::actions::Reply;
use crate::careers::role_label;
use crate::crew::department;
use crate::feed::{feed, join, msg};
use crate::hr::legal;
use crate::js::{euros, round};
use crate::json::Num;
use crate::leavers::first_word;
use crate::money::{earn_from, log, of_year, spend};
use crate::staff::{seat_holder, seat_title};
use crate::state::{CollectionEvent, CollectionsPolicy, GameState, Person, Receivable};
use crate::tables::tables;

const LETTER_COST: f64 = 25.0;
const AGENCY_FEE: f64 = 0.2;
/// Events kept for each client.
const TIMELINE: usize = 120;
const COSTS: &str = "Legal & admin|Collections";
const INVOICES: &str = "Client work|Invoices";

/// The rules the player set, with safe limits.
struct Policy {
    enabled: bool,
    remind: f64,
    demand: f64,
    escalate: f64,
    court: bool,
    least: f64,
    write_off: f64,
}
fn policy(s: &GameState) -> Policy {
    let p = s.collections.clone().unwrap_or_default();
    let or = |v: Option<Num>, usual: f64| v.map_or(usual, |v| v.0);
    let within = |v: f64, a: f64, b: f64| round(v).clamp(a, b);
    let on = |v: f64, a: f64, b: f64| if v > 0.0 { within(v, a, b) } else { 0.0 };
    Policy {
        enabled: p.enabled != Some(false),
        remind: within(or(p.remind_after, 7.0), 0.0, 90.0),
        demand: on(or(p.demand_after, 0.0), 7.0, 180.0),
        escalate: on(or(p.escalate_after, 0.0), 30.0, 365.0),
        court: p.escalate_to.as_deref() == Some("court"),
        least: within(or(p.min_amount, 100.0), 0.0, 1_000_000.0),
        write_off: on(or(p.write_off_after, 120.0), 30.0, 730.0),
    }
}

/// Who took a step.
#[derive(Clone, Default)]
struct Actor {
    by: Option<String>,
    name: Option<String>,
    role: Option<String>,
    auto: Option<bool>,
}
fn rule() -> Actor {
    Actor {
        role: Some("rule".into()),
        auto: Some(true),
        ..Actor::default()
    }
}
fn event(result: &str) -> CollectionEvent {
    CollectionEvent {
        result: Some(result.into()),
        ..CollectionEvent::default()
    }
}
/// Adds a step to the client's timeline.
fn note(s: &mut GameState, inv: &Receivable, kind: &str, by: Actor, e: CollectionEvent) {
    if !s.clients.contains_key(&inv.client) {
        return;
    }
    let (id, day) = (s.uid("cl"), s.day);
    let all = s.clients[&inv.client].dunning.get_or_insert_default();
    all.push(CollectionEvent {
        id,
        day,
        inv_id: inv.id.clone(),
        kind: kind.into(),
        title: Some(inv.title.clone()),
        by: by.by,
        by_name: by.name,
        by_role: by.role,
        auto: by.auto,
        ..e
    });
    let extra = all.len().saturating_sub(TIMELINE);
    all.drain(..extra);
}

/// The law's interest for paying late, and €40 from 2013.
fn late_extra(s: &GameState, inv: &Receivable) -> f64 {
    if s.company.is_none() {
        return 0.0;
    }
    let y = s.year();
    let rate = if y < 2005.0 {
        4.25
    } else {
        of_year(&tables().base, y) + if y >= 2013.0 { 8.0 } else { 7.0 }
    };
    let days = (*s.day - *inv.due).max(0.0);
    round(*inv.amt * (rate / 100.0) * (days / 365.0) + if y >= 2013.0 { 40.0 } else { 0.0 })
}
fn court_cost(s: &GameState, inv: &Receivable, legal: f64) -> f64 {
    let discount = 1.0 - 0.4 * legal;
    if s.year() < 2001.0 {
        round((300.0 + *inv.amt * 0.15) * discount)
    } else if *inv.amt < 2_000.0 {
        0.0
    } else {
        round(150.0 * discount)
    }
}

#[derive(Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Stage {
    Letter,
    Court,
    Agency,
}
impl Stage {
    fn of(inv: &Receivable) -> Option<Self> {
        Some(match inv.stage.as_deref()? {
            "letter" => Self::Letter,
            "court" => Self::Court,
            "agency" => Self::Agency,
            _ => return None,
        })
    }
    fn id(self) -> &'static str {
        match self {
            Self::Letter => "letter",
            Self::Court => "court",
            Self::Agency => "agency",
        }
    }
}
fn can_chase(s: &GameState, inv: &Receivable, to: Stage, legal: f64) -> bool {
    refusal(s, inv, to, legal).is_none()
}
/// Why a step can't be taken yet.
fn refusal(s: &GameState, inv: &Receivable, to: Stage, legal: f64) -> Reply {
    let days = *s.day - *inv.due;
    let say = |key: &str| Some(msg(key, &[]));
    let now = Stage::of(inv);
    let cost = match (now, to) {
        _ if days <= 0.0 => return say("It isn't due yet."),
        (Some(Stage::Court), _) => return say("The court claim is under way."),
        (Some(Stage::Agency), _) => return say("The agency is on it."),
        (Some(Stage::Letter), Stage::Letter) => return say("You already sent a formal demand."),
        (_, Stage::Letter) if days < 7.0 => {
            return say("Give them a week past the due date first.");
        }
        (_, Stage::Letter) => LETTER_COST,
        _ if days < 30.0 => {
            return say("Usually after 30 days overdue, and after a formal demand.");
        }
        (_, Stage::Court) => court_cost(s, inv, legal),
        (_, Stage::Agency) => 0.0,
    };
    let own = s.cash.max(0.0) + s.savings.max(0.0);
    let funds = if s.company.is_some() { *s.cash } else { own };
    (cost > funds).then(|| msg("It costs {{v0}}.", &[("v0", euros(cost).into())]))
}

/// You, when you chase an invoice yourself.
fn you(s: &GameState) -> Actor {
    let me = s.founder().map(|i| &s.people[i]);
    Actor {
        by: me.map(|p| p.id.clone()),
        name: me.map(|p| p.name.clone()),
        role: None,
        auto: Some(false),
    }
}
pub fn remind_now(s: &mut GameState, id: &str) -> Reply {
    let i = s.receivables.iter().position(|x| x.id == id)?;
    let inv = &s.receivables[i];
    if *s.day <= *inv.due {
        return Some(msg("It isn't due yet.", &[]));
    }
    if inv.reminded.is_some_and(|d| *s.day - *d < 14.0) {
        let wait = "You reminded them recently. Give it two weeks.";
        return Some(msg(wait, &[]));
    }
    let (client, bad, me) = (inv.client.clone(), inv.bad, you(s));
    let said = match (bad, remind(s, i, me)) {
        (true, true) => "{{client}} apologised: payment in a few days.",
        (true, false) => "{{client}} doesn't answer.",
        (false, true) => "{{client}} says the payment is on its way.",
        (false, false) => "{{client}} says they'll look into it.",
    };
    Some(msg(said, &[("client", client.into())]))
}
pub fn chase_now(s: &mut GameState, id: &str, to: Stage) -> Reply {
    let i = s.receivables.iter().position(|x| x.id == id)?;
    let (inv, cover) = (s.receivables[i].clone(), legal(s));
    let why = refusal(s, &inv, to, cover);
    if why.is_some() {
        return why;
    }
    let (extra, me) = (late_extra(s, &inv), you(s));
    chase(s, i, to, me, cover);
    let client = ("client", inv.client.into());
    Some(match to {
        Stage::Letter => {
            let claim = euros(*inv.amt + extra);
            let claim = match extra {
                0.0 => "".into(),
                _ => msg(
                    ", claiming {{v0}} with late interest",
                    &[("v0", claim.into())],
                )
                .into(),
            };
            msg(
                "Formal demand sent to {{client}} by burofax{{v1}}.",
                &[client, ("v1", claim)],
            )
        }
        Stage::Agency => msg(
            "A collections agency is chasing {{client}}. They keep {{v1}}% of what they recover.",
            &[client, ("v1", (AGENCY_FEE * 100.0).into())],
        ),
        Stage::Court if s.year() < 2001.0 => msg(
            "You sued {{client}}. A judgment takes six months to a year.",
            &[client],
        ),
        Stage::Court => msg(
            "Claim filed against {{client}}. The court gives them 20 days to pay or object.",
            &[client],
        ),
    })
}
/// Changes some of the rules for overdue invoices.
pub fn set_policy(s: &mut GameState, new: CollectionsPolicy) -> Reply {
    let old = policy(s);
    let or = |v: Option<Num>, old: f64| Some(v.unwrap_or(Num(old)));
    let place = |v: Option<String>| v.filter(|v| v == "court" || v == "agency");
    s.collections = Some(CollectionsPolicy {
        enabled: new.enabled.or(Some(old.enabled)),
        remind_after: or(new.remind_after, old.remind),
        demand_after: or(new.demand_after, old.demand),
        escalate_after: or(new.escalate_after, old.escalate),
        escalate_to: place(new.escalate_to)
            .or_else(|| Some(if old.court { "court" } else { "agency" }.into())),
        min_amount: or(new.min_amount, old.least),
        write_off_after: or(new.write_off_after, old.write_off),
    });
    // within safe limits
    let p = policy(s);
    if let Some(c) = &mut s.collections {
        c.remind_after = Some(Num(p.remind));
        c.demand_after = Some(Num(p.demand));
        c.escalate_after = Some(Num(p.escalate));
        c.min_amount = Some(Num(p.least));
        c.write_off_after = Some(Num(p.write_off));
    }
    None
}
/// What a client owes you past its date.
pub fn owed(s: &GameState, client: &str) -> Vec<Receivable> {
    let far = |i: &Receivable| matches!(Stage::of(i), Some(Stage::Court | Stage::Agency));
    let late = |i: &&Receivable| i.client == client && *s.day > *i.due && !far(i);
    s.receivables.iter().filter(late).cloned().collect()
}
/// They pay what they owed before giving you more work. Returns the amount.
pub fn settled(s: &mut GameState, all: &[Receivable]) -> f64 {
    for inv in all {
        let what = if inv.note.is_empty() {
            &inv.title
        } else {
            &inv.note
        };
        let what = format!("{what} · paid before the new job");
        let sub = inv.sub.as_deref();
        earn_from(s, INVOICES, *inv.amt, &what, sub, &inv.client);
        if let Some(c) = s.clients.get_mut(&inv.client) {
            *c.paid += *inv.amt;
        }
    }
    s.receivables.retain(|i| all.iter().all(|x| x.id != i.id));
    all.iter().fold(0.0, |a, i| a + *i.amt)
}

/// Starts a step; how it ends is drawn now and shows on its date.
fn chase(s: &mut GameState, i: usize, to: Stage, by: Actor, legal: f64) {
    let inv = s.receivables[i].clone();
    let clauses = inv.cl.clone().unwrap_or_default();
    let late = clauses.late == Some(true);
    let keep = if clauses.keep == Some(true) { 0.1 } else { 0.0 };
    let (day, extra) = (*s.day, late_extra(s, &inv));
    let set = |s: &mut GameState, win: bool, days: f64| {
        let inv = &mut s.receivables[i];
        inv.win = Some(win);
        inv.resolve = Some(Num(day + days));
    };
    {
        let inv = &mut s.receivables[i];
        inv.stage = Some(to.id().into());
        inv.stage_day = Some(Num(day));
        inv.extra = Some(Num(extra));
    }
    if to == Stage::Letter {
        let why = format!("Burofax to {}", inv.client);
        spend(s, COSTS, LETTER_COST, why, false);
        if let Some(c) = s.clients.get_mut(&inv.client) {
            c.sat = Num((*c.sat - 15.0).max(0.0));
        }
        let p =
            if inv.bad { 0.3 } else { 0.75 } + if late { 0.1 } else { 0.0 } + keep + 0.15 * legal;
        let win = s.rng().chance(p.min(0.95));
        let days = s.rng().int(3.0, 10.0);
        set(s, win, days);
        let e = CollectionEvent {
            cost: Some(Num(LETTER_COST)),
            extra: Some(Num(extra)),
            ..event("sent")
        };
        return note(s, &inv, to.id(), by, e);
    }
    if let Some(c) = s.clients.get_mut(&inv.client) {
        c.sat = Num(0.0);
        c.sued = Some(true);
    }
    s.receivables[i].pays = Num(1e9);
    s.receivables[i].bad = false;
    if to == Stage::Agency {
        let win = s.rng().chance(if inv.bad { 0.4 } else { 0.65 } + keep);
        let days = s.rng().int(30.0, 90.0);
        set(s, win, days);
        return note(s, &inv, to.id(), by, event("sent"));
    }
    let cost = court_cost(s, &inv, legal);
    if cost != 0.0 {
        let why = format!("Court claim against {}", inv.client);
        spend(s, COSTS, cost, why, false);
    }
    let e = CollectionEvent {
        cost: Some(Num(cost)),
        ..event("filed")
    };
    note(s, &inv, to.id(), by, e);
    let late = if late { 0.05 } else { 0.0 };
    if s.year() < 2001.0 {
        let win = s.rng().chance((0.7 + late + 0.15 * legal).min(0.95));
        let days = s.rng().int(180.0, 360.0);
        return set(s, win, days);
    }
    // the debtor pays (45%), ignores it and gets enforced (35%), or objects and goes to trial (20%)
    let u = s.rng().next();
    let (win, from, to) = if u < 0.45 {
        (true, 20.0, 40.0)
    } else if u < 0.8 {
        let win = s.rng().chance((0.65 + 0.1 * legal).min(0.95));
        (win, 60.0, 180.0)
    } else {
        let win = s.rng().chance((0.75 + late + 0.15 * legal).min(0.95));
        (win, 150.0, 300.0)
    };
    let days = s.rng().int(from, to);
    set(s, win, days);
}

/// Asks for the money; true when they say it's coming.
fn remind(s: &mut GameState, i: usize, by: Actor) -> bool {
    let day = *s.day;
    s.receivables[i].reminded = Some(Num(day));
    let inv = s.receivables[i].clone();
    let client = s.clients.get_mut(&inv.client);
    let mood = client.map(|c| {
        c.sat = Num((*c.sat - 1.0).max(0.0));
        *c.sat
    });
    if inv.bad {
        let sorry = s.rng().chance(0.15);
        if sorry {
            let days = s.rng().int(3.0, 10.0);
            s.receivables[i].bad = false;
            s.receivables[i].pays = Num(day + days);
        }
        let result = if sorry { "paidSoon" } else { "ignored" };
        note(s, &inv, "remind", by, event(result));
        return sorry;
    }
    let late = inv.cl.as_ref().is_some_and(|c| c.late == Some(true));
    let p = 0.6 * mood.map_or(0.75, |v| 0.5 + v / 200.0) + if late { 0.15 } else { 0.0 };
    let soon = s.rng().chance(p);
    if soon {
        let days = s.rng().int(2.0, 7.0);
        s.receivables[i].pays = Num(inv.pays.min(day + days));
    }
    let result = if soon { "paidSoon" } else { "willCheck" };
    note(s, &inv, "remind", by, event(result));
    soon
}

/// Settles the steps that reached their date.
fn settle(s: &mut GameState) {
    let all = std::mem::take(&mut s.receivables);
    let mut open = Vec::with_capacity(all.len());
    for mut inv in all {
        let due = inv.resolve.is_some_and(|d| *s.day >= *d);
        let Some(stage) = Stage::of(&inv).filter(|_| due) else {
            open.push(inv);
            continue;
        };
        inv.resolve = None;
        if outcome(s, &inv, stage) {
            open.push(inv);
        }
    }
    s.receivables = open;
}
/// How a step ended; true while the invoice stays open.
fn outcome(s: &mut GameState, inv: &Receivable, stage: Stage) -> bool {
    let before = s.clients.get(&inv.client).and_then(|c| {
        let all = c.dunning.iter().flatten().rev();
        all.into_iter()
            .find(|e| e.inv_id == inv.id && e.kind == stage.id())
    });
    let by = before.map_or_else(rule, |e| Actor {
        by: e.by.clone(),
        name: e.by_name.clone(),
        role: e.by_role.clone(),
        auto: e.auto,
    });
    let who = [("client", inv.client.clone().into())];
    if inv.win == Some(true) {
        recovered(s, inv, stage, by);
        return false;
    }
    if stage == Stage::Letter {
        note(s, inv, stage.id(), by, event("failed"));
        let head = msg("{{client}} ignored your burofax", &who);
        let body = msg("Next step: a court claim or a collections agency.", &[]);
        feed(s, "bad", head, body, None, None);
        return true;
    }
    if stage == Stage::Court && s.year() >= 2001.0 && *inv.amt >= 2_000.0 {
        let fee = round(400.0 * (1.0 - 0.4 * legal(s)));
        spend(s, COSTS, fee, "Lawyer for the trial".into(), false);
    }
    let e = CollectionEvent {
        amount: Some(inv.amt),
        ..event("failed")
    };
    note(s, inv, stage.id(), by, e);
    let amount = [("v0", euros(*inv.amt).into())];
    let body = if stage == Stage::Court {
        msg(
            "The court couldn't recover {{v0}}: the client has nothing to seize.",
            &amount,
        )
    } else {
        msg("The agency gave up on {{v0}}.", &amount)
    };
    feed(
        s,
        "bad",
        msg("{{client}} never paid", &who),
        body,
        None,
        None,
    );
    if let Some(c) = s.clients.get_mut(&inv.client) {
        c.unpaid = Some(Num(c.unpaid.map_or(0.0, |v| v.0) + 1.0));
    }
    false
}
fn recovered(s: &mut GameState, inv: &Receivable, stage: Stage, by: Actor) {
    let extra = inv.extra.map_or(0.0, |v| v.0);
    let total = *inv.amt + extra;
    let how = match stage {
        Stage::Court => "through the court",
        Stage::Agency => "by the agency",
        Stage::Letter => "after a burofax",
    };
    let what = if inv.note.is_empty() {
        &inv.title
    } else {
        &inv.note
    };
    let what = format!("{what} · recovered {how}");
    earn_from(s, INVOICES, total, &what, inv.sub.as_deref(), &inv.client);
    let agency = stage == Stage::Agency;
    let fee = if agency {
        round(total * AGENCY_FEE)
    } else {
        0.0
    };
    if agency {
        spend(s, COSTS, fee, "Agency fee (20%)".into(), false);
    }
    let e = CollectionEvent {
        amount: Some(Num(total)),
        extra: Some(Num(extra)),
        cost: Some(Num(fee)),
        ..event("recovered")
    };
    note(s, inv, stage.id(), by, e);
    let interest = if extra == 0.0 {
        "".into()
    } else {
        msg(
            " including {{v0}} of late interest",
            &[("v0", euros(extra).into())],
        )
        .into()
    };
    let minus = if agency {
        msg(", minus the agency's {{v0}}", &[("v0", euros(fee).into())]).into()
    } else {
        "".into()
    };
    let head = msg("{{client}} paid", &[("client", inv.client.clone().into())]);
    let body = msg(
        "{{v0}}{{v1}}{{v2}}.",
        &[("v0", euros(total).into()), ("v1", interest), ("v2", minus)],
    );
    feed(s, "good", head, body, None, None);
    if let Some(c) = s.clients.get_mut(&inv.client) {
        *c.late_pay += 1.0;
        *c.paid += total;
    }
}

/// Who chases for a department: the seat's holder, else the best of its people.
fn actor(s: &GameState, dept: &str, title: &str, team: &str) -> Option<Actor> {
    let here = |p: &&Person| p.notice.is_none_or(|d| *d == 0.0);
    let best = || {
        let all = s.people.iter().filter(here);
        all.filter(|p| department(&p.role) == dept).reduce(|a, b| {
            let order = b
                .level
                .total_cmp(&a.level)
                .then(b.lead.total_cmp(&a.lead))
                .then(b.sk[3].total_cmp(&a.sk[3]));
            if order.is_gt() { b } else { a }
        })
    };
    let (p, usual) = match seat_holder(s, dept).filter(here) {
        Some(p) => (p, title),
        None => (best()?, team),
    };
    let role = seat_title(s, p).unwrap_or_else(|| match role_label(&p.role) {
        "" => usual.into(),
        l => l.into(),
    });
    Some(Actor {
        by: Some(p.id.clone()),
        name: Some(p.name.clone()),
        role: Some(role),
        auto: Some(true),
    })
}

/// Whether what a step should bring back beats its cost.
fn worth_it(s: &GameState, inv: &Receivable, to: Stage, legal: f64) -> bool {
    let has = |v: Option<bool>, p: f64| if v == Some(true) { p } else { 0.0 };
    let (late, keep) = inv.cl.as_ref().map_or((None, None), |c| (c.late, c.keep));
    let amount = *inv.amt;
    match to {
        Stage::Letter => {
            let base = if inv.bad { 0.3 } else { 0.75 };
            (base + has(late, 0.1) + has(keep, 0.1) + 0.15 * legal).min(0.95) * amount > LETTER_COST
        }
        Stage::Agency => {
            let base = if inv.bad { 0.4 } else { 0.65 };
            (base + has(keep, 0.1)).min(1.0) * amount * 0.8 > 25.0
        }
        Stage::Court => {
            let p = if s.year() < 2001.0 {
                (0.7 + has(late, 0.05) + 0.15 * legal).min(0.95)
            } else {
                let enforced = (0.65 + 0.1 * legal).min(0.95);
                let trial = (0.75 + has(late, 0.05) + 0.15 * legal).min(0.95);
                0.45 + 0.35 * enforced + 0.2 * trial
            };
            p * amount > court_cost(s, inv, legal).max(25.0)
        }
    }
}

/// [#278] Finance and legal chase overdue invoices by the player's rules.
fn by_the_rules(s: &mut GameState, pol: &Policy) {
    if s.company.is_none() || !pol.enabled {
        return;
    }
    let day = *s.day;
    if !s.receivables.iter().any(|inv| day > *inv.due) {
        return;
    }
    let finance = actor(s, "finance", "CFO", "Finance team");
    let lawyer = actor(s, "legal", "General Counsel", "Legal counsel");
    let Some(reminds) = finance.clone().or_else(|| lawyer.clone()) else {
        return;
    };
    let escalates = lawyer.or(finance).unwrap_or_default();
    let legal = legal(s);
    let mut done: Vec<(&str, String)> = Vec::new();
    for i in 0..s.receivables.len() {
        let inv = &s.receivables[i];
        let over = day - *inv.due;
        let hopeless = inv.bad && pol.write_off > 0.0 && over >= pol.write_off;
        if over <= 0.0 || (pol.least > 0.0 && *inv.amt < pol.least) || hopeless {
            continue;
        }
        let mood = s.clients.get(&inv.client).map(|c| *c.sat);
        let named = |a: &Actor| a.name.clone().unwrap_or_default();
        match Stage::of(inv) {
            Some(Stage::Court | Stage::Agency) => continue,
            Some(Stage::Letter) => {
                let to = if pol.court {
                    Stage::Court
                } else {
                    Stage::Agency
                };
                let friends = !inv.bad && mood.is_some_and(|v| v >= 65.0);
                let wait = inv.resolve.is_some() || pol.escalate <= 0.0 || over < pol.escalate;
                if wait || friends || !worth_it(s, inv, to, legal) || !can_chase(s, inv, to, legal)
                {
                    continue;
                }
                chase(s, i, to, escalates.clone(), legal);
                done.push((to.id(), named(&escalates)));
                continue;
            }
            None => {}
        }
        let to = Stage::Letter;
        let demand = pol.demand > 0.0 && over >= pol.demand;
        if demand && can_chase(s, inv, to, legal) && worth_it(s, inv, to, legal) {
            chase(s, i, to, escalates.clone(), legal);
            done.push((to.id(), named(&escalates)));
            continue;
        }
        let rested = inv.reminded.is_none_or(|d| day - *d >= 14.0);
        if over >= pol.remind && rested && (inv.bad || mood.is_none_or(|v| v > 5.0)) {
            remind(s, i, reminds.clone());
            done.push(("remind", named(&reminds)));
        }
    }
    report(s, &done);
}
fn report(s: &mut GameState, done: &[(&str, String)]) {
    if done.is_empty() {
        return;
    }
    let plural = |n: usize| if n == 1 { "" } else { "s" };
    let mut names: Vec<&String> = Vec::new();
    for (_, n) in done {
        if !names.contains(&n) {
            names.push(n);
        }
    }
    let names: Vec<String> = names.into_iter().map(|n| first_word(n)).collect();
    let parts = [
        ("remind", "{{n}} reminder{{v1}}"),
        ("letter", "{{n}} formal demand{{v1}}"),
        ("court", "{{n}} court claim{{v1}}"),
        ("agency", "{{n}} agency handoff{{v1}}"),
    ];
    let parts = parts.into_iter().filter_map(|(kind, text)| {
        let n = done.iter().filter(|(k, _)| *k == kind).count();
        (n > 0).then(|| msg(text, &[("n", (n as f64).into()), ("v1", plural(n).into())]))
    });
    let Some(list) = join("{{a}}, {{b}}", parts.collect()) else {
        return;
    };
    let head = msg("Collections policy: {{list}}", &[("list", list.into())]);
    let body = msg(
        "{{who}} worked {{n}} overdue invoice{{v1}} automatically. See Finance → Invoices for the timeline and policy.",
        &[
            ("who", names.join(" & ").into()),
            ("n", (done.len() as f64).into()),
            ("v1", plural(done.len()).into()),
        ],
    );
    feed(s, "", head, body, None, None);
}

/// A day of the invoices.
pub fn receivables(s: &mut GameState) {
    settle(s);
    let pol = policy(s);
    by_the_rules(s, &pol);
    let all = std::mem::take(&mut s.receivables);
    let mut open = Vec::with_capacity(all.len());
    for mut inv in all {
        if stays(s, &mut inv, &pol) {
            open.push(inv);
        }
    }
    s.receivables = open;
}
fn stays(s: &mut GameState, inv: &mut Receivable, pol: &Policy) -> bool {
    let day = *s.day;
    let over = day - *inv.due;
    let who = [("client", inv.client.clone().into())];
    let amount = || euros(*inv.amt);
    if inv.bad && pol.write_off > 0.0 && over >= pol.write_off {
        let why = format!("Written off: {} never paid {}", inv.client, amount());
        log(s, "Client work|Bad debts", 0.0, why, "");
        if let Some(c) = s.clients.get_mut(&inv.client) {
            *c.late_pay += 1.0;
            c.sat = Num((*c.sat - 20.0).max(0.0));
        }
        let e = CollectionEvent {
            amount: Some(inv.amt),
            ..event("writtenOff")
        };
        note(s, inv, "writeOff", rule(), e);
        let body = msg(
            "{{v0}} written off after {{days}} days. Next time, ask for money upfront.",
            &[("v0", amount().into()), ("days", over.into())],
        );
        feed(
            s,
            "bad",
            msg("{{client}} never paid", &who),
            body,
            None,
            None,
        );
        return false;
    }
    if !inv.bad && day >= *inv.pays {
        let late = over > 0.0;
        let what = if late {
            format!("{} · paid {} days late", inv.note, crate::js::text(over))
        } else {
            inv.note.clone()
        };
        earn_from(
            s,
            INVOICES,
            *inv.amt,
            &what,
            inv.sub.as_deref(),
            &inv.client,
        );
        if let Some(c) = s.clients.get_mut(&inv.client) {
            *c.paid += *inv.amt;
            *c.late_pay += if late { 1.0 } else { 0.0 };
        }
        let e = CollectionEvent {
            amount: Some(inv.amt),
            ..event("paid")
        };
        note(s, inv, "paid", Actor::default(), e);
        let [client] = who;
        let head = if late {
            msg(
                "{{client}} paid {{v1}} days late",
                &[client, ("v1", over.into())],
            )
        } else {
            msg("{{client}} paid their invoice", &[client])
        };
        let body = msg(
            "{{v0}} for {{title}}.",
            &[("v0", amount().into()), ("title", inv.title.clone().into())],
        );
        feed(s, if late { "bad" } else { "good" }, head, body, None, None);
        return false;
    }
    // someone in finance chasing it brings the payment forward
    let chased = *s.today.finance;
    if over > 0.0 && !inv.bad && chased > 0.0 && s.rng().chance((0.12 * chased).min(0.5)) {
        inv.pays = Num(inv.pays.min(day + 1.0));
    }
    if over == 1.0 {
        let head = msg("{{client}}'s invoice is overdue", &who);
        let body = msg(
            "{{v0}} was due yesterday.",
            &[("v0", euros(*inv.amt).into())],
        );
        feed(s, "bad", head, body, None, None);
    }
    true
}

/// An overdue invoice: why each step can't be taken yet, and what court would cost.
#[derive(Serialize)]
struct Chase {
    letter: Reply,
    court: Reply,
    agency: Reply,
    cost: f64,
}
/// What the screens show about collecting invoices.
#[derive(Serialize)]
pub struct Page {
    /// who sends reminders, and who takes the harder steps
    reminder: Option<(Option<String>, Option<String>)>,
    escalation: Option<(Option<String>, Option<String>)>,
    invoices: HashMap<String, Chase>,
}
pub fn page(s: &GameState) -> Page {
    let legal = legal(s);
    let finance = || actor(s, "finance", "CFO", "Finance team");
    let lawyer = || actor(s, "legal", "General Counsel", "Legal counsel");
    let shown = |a: Actor| (a.by, a.role);
    let invoices = s.receivables.iter().map(|inv| {
        let why = |to| refusal(s, inv, to, legal);
        let chase = Chase {
            letter: why(Stage::Letter),
            court: why(Stage::Court),
            agency: why(Stage::Agency),
            cost: court_cost(s, inv, legal),
        };
        (inv.id.clone(), chase)
    });
    Page {
        reminder: finance().or_else(lawyer).map(shown),
        escalation: lawyer().or_else(finance).map(shown),
        invoices: invoices.collect(),
    }
}
