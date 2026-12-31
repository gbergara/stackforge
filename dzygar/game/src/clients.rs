//! Taking client work: the team's estimate, the sales autopilot and its negotiation (`src/engine/contracts.ts`).
use std::collections::HashSet;

use crate::actions::Reply;
use crate::contracts::{eta, profile, share_of, total_share};
use crate::crew::{Crew, TOP_MANAGER, can_do, department, is_founder, pace_on};
use crate::feed::{Value, feed, msg};
use crate::holidays::{Holidays, holidays_in};
use crate::js::{Date, euros, exp, pow, round, text};
use crate::json::Num;
use crate::leavers::first_word;
use crate::money::earn_from;
use crate::split::{Places, projects, switch_keep};
use crate::state::{
    ActivityTarget, Allocation, Client, ClientPolicy, ClientPolicyNeg, Contract, FeedMessage,
    GameState, GameStateAutoClients, GameStateAutoClientsNeg, Offer, Person, Task, Team,
};
use crate::tables::tables;
use crate::vacations::allowance;

pub fn logistic(x: f64, k: f64, x0: f64) -> f64 {
    1.0 / (1.0 + exp(-k * (x - x0)))
}
/// What a day of a developer costs a client.
pub fn day_rate(y: f64) -> f64 {
    110.0 * pow(1.045, y - 1998.0)
}
pub fn city_price(id: &str) -> f64 {
    tables().cities.get(id).map_or(1.0, |c| c.pay)
}

/// What the estimates need, worked out once a day.
pub struct Desk {
    pub crew: Crew,
    /// people rented out to a client
    pub away: HashSet<String>,
}
impl Desk {
    pub fn new(s: &GameState) -> Self {
        let deals = s
            .subs
            .iter()
            .flatten()
            .flat_map(|x| x.deals.iter().flatten());
        Self {
            crew: Crew::new(s),
            away: deals.flat_map(|a| a.people.iter().cloned()).collect(),
        }
    }
    /// The team's people who are there to do it.
    fn here(&self, s: &GameState, t: usize) -> Vec<usize> {
        let mut all = self.crew.members(&s.teams[t]);
        if s.teams[t].sub.as_deref().is_some_and(|x| !x.is_empty()) {
            all.retain(|i| !self.away.contains(&s.people[*i].id));
        }
        all
    }
    /// How good the best of the team is at the main part of the job.
    pub fn best(&mut self, s: &mut GameState, t: usize, o: &Offer) -> f64 {
        let main = o
            .mix
            .iter()
            .reduce(|a, b| if **b.1 > **a.1 { b } else { a });
        let Some((main, _)) = main else { return 0.0 };
        let mut best = 0.0f64;
        for i in self.here(s, t) {
            best = best.max(self.crew.task_fit(s, i, main, None));
        }
        best
    }
    /// Whether that is good enough.
    pub fn skilled(&mut self, s: &mut GameState, t: usize, o: &Offer) -> bool {
        self.best(s, t, o) >= *o.need * 0.9
    }
    /// Working days a team needs for a job with a share of its time.
    pub fn days(&mut self, s: &mut GameState, o: &Offer, t: usize, share: f64) -> f64 {
        let people = self.here(s, t);
        if people.is_empty() {
            return f64::INFINITY;
        }
        let mut serial = 0.0;
        for (kind, part) in &o.mix {
            let someone = people.iter().any(|i| can_do(self.crew.role(*i), kind));
            let mut best = 0.05f64;
            for i in &people {
                let role = self.crew.role(*i);
                let p = &s.people[*i];
                // [#350] with nobody for it, the developers do it at half pace
                let spare = !someone && (is_founder(p) || department(&p.role) == "eng");
                let pace = match pace_on(p, role, kind) {
                    0.0 if spare => 0.5,
                    v => v,
                };
                let fit = self.crew.task_fit(s, *i, kind, o.tech.as_deref());
                best = best.max(self.crew.rate(s, *i, fit * pace));
            }
            serial += (*o.d * **part) / best;
        }
        let team = &s.teams[t];
        let busy = projects(team.alloc.iter().map(|a| (&a.target, *a.share)));
        let together = people.len().min(o.mix.len()) as f64;
        let pace = (*o.d / serial.max(1e-6)) * together * switch_keep(busy + 1, "eng");
        // a team with other work keeps at least 10% for it
        let share = if busy > 0 && team.manual != Some(true) {
            let product = team.alloc.iter().any(|a| a.target.kind == "product");
            let most = if product {
                1.0 - team.keep.map_or(0.0, |k| k.0)
            } else {
                1.0
            };
            share.min(0.9).min(most)
        } else {
            share
        };
        let there = |i: &usize| {
            let p = &s.people[*i];
            if is_founder(p) {
                return 1.0;
            }
            (1.0 - allowance(s, p) / 252.0).max(0.75)
        };
        let there = people.iter().fold(0.0, |a, i| a + there(i)) / people.len() as f64;
        (*o.d / (pace * share * there).max(0.02)).ceil()
    }
}

/// What a job really pays.
pub fn pay_for(s: &GameState, o: &Offer) -> f64 {
    let known = if s.referral && o.kind == "gig" {
        1.25
    } else {
        1.0
    };
    round(*o.pay * known)
}
/// Whether the jobs a team has stay on time when a new one takes a share of its time.
pub fn others_on_time(s: &GameState, t: usize, share: f64) -> bool {
    s.contracts.iter().all(|c| {
        let Some((_, now)) = share_of(s, &c.id).filter(|(team, _)| *team == t) else {
            return true;
        };
        let left = *c.dl - (*s.day - *c.start);
        eta(s, c, now * (1.0 - share), Some(now)).is_none_or(|after| after <= left)
    })
}
pub fn jobs_of(s: &GameState, t: usize) -> usize {
    let mine = |c: &&Contract| share_of(s, &c.id).is_some_and(|(team, _)| team == t);
    s.contracts.iter().filter(mine).count()
}

fn on_job(a: &Allocation) -> bool {
    a.target.kind == "contract"
}
fn sum<'a>(all: impl Iterator<Item = &'a Allocation>) -> f64 {
    all.fold(0.0, |a, x| a + *x.share)
}
/// The share the next job gets when the player fixed one for client jobs.
pub fn next_share(t: &Team) -> Option<f64> {
    let want = *t.job_share.filter(|_| t.manual == Some(true))?;
    let jobs = t.alloc.iter().filter(|a| on_job(a));
    let (n, used) = (jobs.clone().count(), sum(jobs));
    Some(if want - used >= 0.05 {
        want - used
    } else {
        want / (n + 1) as f64
    })
}
fn part(target: ActivityTarget, share: f64) -> Allocation {
    Allocation {
        target,
        share: Num(share),
        ..Allocation::default()
    }
}
/// [#220] The team's own split for client jobs wins over the usual one.
fn add_fixed(t: &mut Team, target: &ActivityTarget) -> bool {
    let (Some(want), Some(mine)) = (t.job_share, next_share(t)) else {
        return false;
    };
    let (mut jobs, mut other): (Vec<_>, Vec<_>) = t.alloc.iter().cloned().partition(on_job);
    if other.is_empty() {
        return false;
    }
    let (used, rest) = (sum(jobs.iter()), sum(other.iter()));
    for a in &mut jobs {
        a.share = Num(if used > 0.0 {
            (*a.share / used) * (*want - mine)
        } else {
            0.0
        });
    }
    let n = other.len() as f64;
    for a in &mut other {
        a.share = Num(if rest > 0.0 {
            (*a.share / rest) * (1.0 - *want)
        } else {
            (1.0 - *want) / n
        });
    }
    jobs.append(&mut other);
    jobs.push(part(target.clone(), mine));
    t.alloc = jobs;
    true
}
/// Gives a team new work with a share of its time, all the rest keeping its proportions; 1 for an equal part.
pub fn add(t: &mut Team, target: ActivityTarget, share: f64) {
    let mut all = std::mem::take(&mut t.alloc);
    all.retain(|a| a.target != target);
    if all.is_empty() {
        t.alloc.push(part(target, 1.0));
        return;
    }
    let total = sum(all.iter());
    // the rest had no time: the new work gets all of it
    let share = if total <= 0.0 {
        1.0
    } else if share >= 0.999 {
        1.0 / (all.len() + 1) as f64
    } else {
        share
    };
    for a in &mut all {
        a.share = Num(if total > 0.0 {
            (*a.share / total) * (1.0 - share)
        } else {
            0.0
        });
    }
    all.push(part(target, share));
    t.alloc = all;
}

/// Calendar days until some working days have passed in a country.
pub fn calendar_days(s: &GameState, workdays: f64, cc: &str) -> f64 {
    let Some(today) = Date::new(&s.start, *s.day) else {
        return workdays;
    };
    let mut off: Option<(i64, Holidays)> = None;
    let (mut days, mut worked) = (0i64, 0.0);
    while worked < workdays && (days as f64) < workdays * 3.0 + 30.0 {
        days += 1;
        let date = today.plus(days);
        if matches!(date.weekday(), 0 | 6) {
            continue;
        }
        let (y, m, d) = date.parts();
        if off.as_ref().is_none_or(|(year, _)| *year != y) {
            off = Some((y, holidays_in(cc, y)));
        }
        if off
            .as_ref()
            .is_some_and(|(_, all)| !all.contains_key(&(m, d)))
        {
            worked += 1.0;
        }
    }
    days as f64
}
pub fn task_tech(o: &Offer, kind: &str) -> Option<String> {
    let tech = o.tech.clone();
    let named = tech.as_deref().is_some_and(|t| !t.is_empty());
    match kind {
        "Design" | "QA" => None,
        "Ops" if matches!(tech.as_deref(), Some("Linux" | "Cloud VMs" | "Serverless")) => tech,
        "Ops" => named.then(|| "Linux".into()),
        "Frontend" if !named => Some("HTML/CSS".into()),
        _ => tech,
    }
}
/// A client you hadn't worked for.
pub fn know(s: &mut GameState, name: &str, kind: &str, big: bool) {
    if s.clients.contains_key(name) {
        return;
    }
    let client = Client {
        cc: Some(s.head_country().to_owned()),
        city: Some(s.home_city().to_owned()),
        name: name.to_owned(),
        type_: kind.to_owned(),
        big,
        sat: Num(60.0),
        since: s.day,
        last: Num(-99.0),
        last_offer: s.day,
        asked: Num(-999.0),
        courted: Num(-1.0),
        ..Client::default()
    };
    s.clients.insert(name.to_owned(), client);
}

/// Signs an offer for a team, with a share of its time; false when it can't.
pub fn take(s: &mut GameState, desk: &mut Desk, id: &str, t: usize, share: f64) -> bool {
    let Some(at) = s.offers.iter().position(|o| o.id == id) else {
        return false;
    };
    let o = s.offers[at].clone();
    let needs_company = o.kind == "project" || o.big;
    if s.employment.is_some()
        || (needs_company && s.company.is_none())
        || (o.big && !s.bank)
        || !desk.skilled(s, t, &o)
    {
        return false;
    }
    let pay = pay_for(s, &o);
    let id = s.uid("c");
    let points = *o.d * 0.9;
    let mut tasks = Vec::new();
    for (kind, part) in o.mix.iter().filter(|(_, w)| ***w > 0.0) {
        tasks.push(Task {
            id: s.uid("t"),
            kind: kind.clone(),
            tech: task_tech(&o, kind),
            total: Num((round(points * **part * 2.0) / 2.0).max(0.5)),
            ..Task::default()
        });
    }
    let deposit = if *o.dep == 0.0 {
        0.0
    } else {
        round(pay * *o.dep)
    };
    let sub = s.teams[t].sub.clone();
    let c = Contract {
        id: id.clone(),
        big: Some(o.big),
        key: o.key.clone(),
        client: o.client.clone(),
        ctype: o.ctype.clone(),
        kind: o.kind.clone(),
        title: o.title.clone(),
        tech: o.tech.clone(),
        pay: Num(pay),
        tasks,
        start: s.day,
        dl: Num(calendar_days(s, *o.dl, s.head_country())),
        wdl: Some(o.dl),
        dep: o.dep,
        paid_dep: Num(deposit),
        net: o.net,
        rep: o.rep,
        cl: o.cl.clone(),
        sub: sub.clone(),
        ..Contract::default()
    };
    s.contracts.push(c);
    s.offers.remove(at);
    if o.kind == "gig" {
        s.referral = false;
    }
    if *o.dep != 0.0 {
        let why = format!("Deposit ({}%): {}", text(round(*o.dep * 100.0)), o.title);
        let cat = "Client work|Deposits";
        earn_from(s, cat, deposit, &why, sub.as_deref(), &o.client);
    }
    let places = Places::new(s);
    let mut alloc = std::mem::take(&mut s.teams[t].alloc);
    alloc.retain(|a| places.valid(s, &a.target));
    s.teams[t].alloc = alloc;
    let target = ActivityTarget {
        kind: "contract".into(),
        id: Some(id),
    };
    if share < 0.999 || !add_fixed(&mut s.teams[t], &target) {
        add(&mut s.teams[t], target, share);
    }
    know(s, &o.client, &o.ctype, o.big);
    *s.clients[&o.client].paid += deposit;
    true
}

/// The player's rules for client work, with the usual ones where they set nothing.
pub struct Policy {
    pub most_jobs: f64,
    pub most_share: f64,
    /// the least a day
    pub day: f64,
    /// the shortest and longest jobs
    pub days: (f64, f64),
    pub risk: String,
    pub price: bool,
    pub time: bool,
    pub pay: bool,
    pub teams: Vec<String>,
    pub fill: bool,
}
pub fn policy(s: &GameState) -> Policy {
    let p = s.client_policy.clone().unwrap_or_default();
    let a = s.auto_clients.clone().unwrap_or_default();
    let old = s.auto_clients.as_ref();
    let neg = p.neg.map(|n| [n.price, n.time, n.pay]);
    let neg = neg.or(a.neg.map(|n| [n.price, n.time, n.pay]));
    let may = |k: usize| neg.is_none_or(|n| n[k] != Some(false));
    let clients = |id: &String| {
        let on = |t: &Team| t.id == *id && t.focus.as_deref() == Some("clients");
        s.teams.iter().any(on)
    };
    let usual_day = || round((day_rate(s.year()) * city_price(s.home_city())) / 10.0) * 10.0;
    let jobs = p.max_jobs.or(old.map(|a| a.max_jobs));
    let day = p.min_day.or(old.map(|a| a.min_day));
    let longest = p.max_days.filter(|d| **d > 0.0);
    Policy {
        most_jobs: round(jobs.map_or(2.0, |v| v.0)).clamp(0.0, 30.0),
        most_share: p.max_share.map_or(1.0, |v| v.0).clamp(0.1, 1.0),
        day: day.map_or_else(usual_day, |v| v.0).max(0.0),
        days: (
            p.min_days.map_or(0.0, |v| v.0).max(0.0),
            longest.map_or(9_999.0, |d| d.max(1.0)),
        ),
        risk: p.risk.unwrap_or_else(|| "balanced".into()),
        price: may(0),
        time: may(1),
        pay: may(2),
        teams: p
            .teams
            .unwrap_or_default()
            .into_iter()
            .filter(clients)
            .collect(),
        fill: p.spread.as_deref() == Some("fill"),
    }
}
/// The teams chosen to work for clients.
pub fn client_teams(s: &GameState) -> Vec<String> {
    policy(s).teams
}
impl Policy {
    pub fn allows(&self, t: &Team) -> bool {
        self.teams.is_empty() || self.teams.contains(&t.id)
    }
    pub fn limit(&self, t: &Team) -> f64 {
        if self.most_jobs > 0.0 {
            self.most_jobs
        } else {
            (t.members.len() as f64 / 3.0).ceil().max(1.0)
        }
    }
    /// The share of a team's time its next job gets.
    fn share(&self, t: &Team, jobs: usize) -> f64 {
        next_share(t).unwrap_or(1.0 / (jobs + 1) as f64)
    }
    /// Whether a job fits every rule for a team.
    fn accepts(&self, s: &mut GameState, desk: &mut Desk, o: &Offer, t: usize) -> bool {
        self.objections(s, desk, o, t).is_empty()
    }
    /// What the rules have against a team taking a job.
    pub fn objections(
        &self,
        s: &mut GameState,
        desk: &mut Desk,
        o: &Offer,
        t: usize,
    ) -> Vec<FeedMessage> {
        let mut out = Vec::new();
        let a_day = pay_for(s, o) / o.d.max(1.0);
        if a_day < self.day {
            out.push(msg(
                "Day rate {{v0}} is below the {{v1}} floor.",
                &[
                    ("v0", euros(round(a_day)).into()),
                    ("v1", euros(round(self.day)).into()),
                ],
            ));
        }
        let size = |key: &str, limit: f64| msg(key, &[("v0", o.d.0.into()), ("v1", limit.into())]);
        if *o.d < self.days.0 {
            let key = "Job size {{v0}} person-days is below the minimum {{v1}}.";
            out.push(size(key, self.days.0));
        }
        if *o.d > self.days.1 {
            let key = "Job size {{v0}} person-days is above the maximum {{v1}}.";
            out.push(size(key, self.days.1));
        }
        if !s.teams.iter().any(|t| client_team(t) && self.allows(t)) {
            out.push(msg("No client team is allowed by the policy.", &[]));
        }
        let team = &s.teams[t];
        let name = || ("name", Value::from(team.name.as_str()));
        if !self.allows(team) {
            out.push(msg(
                "{{name}} is not allowed client work by the policy.",
                &[name()],
            ));
        }
        let (jobs, limit) = (jobs_of(s, t), self.limit(team));
        if jobs as f64 >= limit {
            out.push(msg(
                "{{name}} already has {{v0}} job{{v1}} (limit {{v2}}).",
                &[
                    name(),
                    ("v0", jobs.into()),
                    ("v1", if jobs == 1 { "" } else { "s" }.into()),
                    ("v2", limit.into()),
                ],
            ));
        }
        let on_jobs = sum(team.alloc.iter().filter(|a| on_job(a)));
        let on_jobs = on_jobs / total_share(&team.alloc);
        let most = self.most_share;
        let next = next_share(team).unwrap_or_else(|| (1.0 / (jobs + 1) as f64).min(most));
        if most < 0.999 && (on_jobs >= most - 0.01 || on_jobs + next > most + 0.05) {
            out.push(msg(
                "{{name}} is committed {{v0}}% to client work (limit {{v1}}%).",
                &[
                    name(),
                    ("v0", round(on_jobs * 100.0).into()),
                    ("v1", round(most * 100.0).into()),
                ],
            ));
        }
        let slack = match self.risk.as_str() {
            "strict" => 1.0,
            "bold" => 2.0,
            _ if self.time => 1.5,
            _ => 1.0,
        };
        let late = msg(
            "{{name}} can't finish {{title}} in time at this risk tolerance.",
            &[name(), ("title", o.title.as_str().into())],
        );
        if desk.days(s, o, t, next) > *o.dl * slack {
            out.push(late);
        }
        let market = (day_rate(s.year()) * city_price(s.home_city())).max(1.0);
        if self.days.0 > 0.0 && 1.0 - market / a_day.max(1.0) < 0.0 {
            out.push(msg("Expected margin is below the market day rate.", &[]));
        }
        out
    }
}

pub fn client_team(t: &Team) -> bool {
    let own = t.sub.as_deref().is_none_or(str::is_empty);
    t.focus.as_deref() == Some("clients") && !t.members.is_empty() && own
}
/// The client team with the most room for another job, and the jobs it has.
pub fn next_team(s: &GameState, pol: &Policy) -> Option<(usize, usize)> {
    let mut best: Option<(usize, usize, f64)> = None;
    for (t, team) in s.teams.iter().enumerate() {
        if !client_team(team) || !pol.allows(team) {
            continue;
        }
        let (jobs, limit) = (jobs_of(s, t), pol.limit(team));
        let load = if pol.fill { 0.0 } else { jobs as f64 / limit };
        if (jobs as f64) < limit && best.is_none_or(|(.., v)| load < v) {
            best = Some((t, jobs, load));
        }
    }
    best.map(|(t, jobs, _)| (t, jobs))
}
/// The job the autopilot would take, and the team for it.
pub fn pick(s: &mut GameState, desk: &mut Desk, pol: &Policy) -> Option<(Offer, usize)> {
    let (t, jobs) = next_team(s, pol)?;
    let share = pol.share(&s.teams[t], jobs).min(pol.most_share);
    if !others_on_time(s, t, share) {
        return None;
    }
    let risk = match pol.risk.as_str() {
        "strict" => 1.0,
        "bold" => 2.0,
        _ => 1.5,
    };
    let mut found: Option<(usize, f64)> = None;
    for i in 0..s.offers.len() {
        let o = &s.offers[i];
        if o.skip == Some(true) {
            continue;
        }
        let o = o.clone();
        // the deadline and the price may be met after negotiating
        let slack = if o.neg.t == Some(true) || !pol.time {
            1.0
        } else {
            risk
        };
        let hope = if o.neg.p == Some(true) || !pol.price {
            1.0
        } else {
            1.25
        };
        let pay = pay_for(s, &o);
        let fits = desk.skilled(s, t, &o)
            && (pay * hope) / o.d.max(1.0) >= pol.day
            && (pol.days.0..=pol.days.1).contains(&*o.d)
            && desk.days(s, &o, t, share) <= *o.dl * slack
            && pol.accepts(s, desk, &o, t);
        if fits && found.is_none_or(|(_, v)| pay / *o.d > v) {
            found = Some((i, pay / *o.d));
        }
    }
    found.map(|(i, _)| (s.offers[i].clone(), t))
}

/// [M108] The salesperson negotiates: they read the client's top price with an error that shrinks with skill, and only
/// push to 95% of it.
fn negotiate(
    s: &mut GameState,
    desk: &mut Desk,
    id: &str,
    t: usize,
    seller: usize,
    pol: &Policy,
) -> Vec<String> {
    let Some(at) = s.offers.iter().position(|o| o.id == id) else {
        return Vec::new();
    };
    let skill = desk.crew.skill(s, seller, "sales") / 100.0;
    let who = first_word(&s.people[seller].name);
    let mut notes: Vec<String> = Vec::new();
    let jobs = jobs_of(s, t);
    let o = s.offers[at].clone();
    let days = desk.days(s, &o, t, 1.0 / (1 + jobs) as f64);
    if pol.time && o.neg.t != Some(true) && days > *o.dl * 0.85 {
        let g = &mut s.offers[at];
        g.patience = Num((*g.patience + skill * 0.15).min(1.0));
        more_time(g);
        notes.push(if *g.dl > *o.dl {
            format!("more time: {} → {} days", text(*o.dl), text(*g.dl))
        } else {
            "asked for more time: no".into()
        });
    }
    let habits = profile(s, &o.client);
    let good = skill > 0.35;
    if pol.pay && o.neg.d != Some(true) && *o.dep < 0.5 && habits.deposit != 2 && good {
        upfront(s, at);
        let dep = *s.offers[at].dep;
        notes.push(if dep > *o.dep {
            format!("deposit {}%", text(round(dep * 100.0)))
        } else {
            "asked for a deposit: no".into()
        });
    }
    if pol.pay && o.neg.n != Some(true) && *o.net != 0.0 && habits.terms != 0 && good {
        sooner(s, at);
        let net = *s.offers[at].net;
        notes.push(
            match net {
                _ if net >= *o.net => "asked for faster payment: no",
                0.0 => "paid on delivery",
                _ => "paid in 15 days",
            }
            .into(),
        );
    }
    if pol.price && o.neg.p != Some(true) {
        price(s, at, skill, &mut notes);
    }
    if let Some(g) = s.offers.iter_mut().find(|g| g.id == id) {
        g.replies
            .push(format!("{who} negotiated: {}.", notes.join("; ")));
    }
    notes
}
/// How a client's opinion of you moves what they accept.
fn mood(s: &GameState, client: &str) -> f64 {
    let c = s.clients.get(client);
    c.map_or(0.0, |c| (*c.sat - 60.0) / 300.0)
}
/// Asks for half the price upfront. Returns what they say.
pub fn upfront(s: &mut GameState, at: usize) -> String {
    s.offers[at].neg.d = Some(true);
    let o = s.offers[at].clone();
    let habit = usize::from(profile(s, &o.client).deposit);
    let p = if habit == 2 {
        0.0
    } else {
        [0.9, 0.35][habit] + mood(s, &o.client)
    };
    let (dep, said) = if s.rng().chance(p) {
        (0.5, "“OK, half upfront.”")
    } else if *o.dep < 0.25 && s.rng().chance([1.0, 0.4, 0.0][habit]) {
        (0.25, "“We can do 25% upfront, not more.”")
    } else if habit == 2 {
        (
            *o.dep,
            "“We never pay before the work is done. Company policy.”",
        )
    } else {
        (*o.dep, "“We'd rather keep the terms as they are.”")
    };
    s.offers[at].dep = Num(dep);
    answered(s, at, said.into())
}
/// Asks to be paid sooner after delivery. Returns what they say.
pub fn sooner(s: &mut GameState, at: usize) -> String {
    s.offers[at].neg.n = Some(true);
    let o = s.offers[at].clone();
    let habit = usize::from(profile(s, &o.client).terms);
    let large = if tables().big_types.contains(&o.ctype) {
        0.1
    } else {
        0.0
    };
    let p = [0.02, 0.3, 0.85][habit] - large + mood(s, &o.client);
    let (net, said) = if s.rng().chance(p) {
        (0.0, "“Fine, we'll pay on delivery.”".into())
    } else if *o.net > 15.0 && s.rng().chance([0.05, 0.4, 1.0][habit]) {
        (15.0, "“Net 15 is the best we can do.”".into())
    } else {
        let said = format!(
            "“Our accounts department pays Net {}. No exceptions.”",
            text(*o.net)
        );
        (*o.net, said)
    };
    s.offers[at].net = Num(net);
    answered(s, at, said)
}
/// Keeps an answer with its offer.
pub fn answered(s: &mut GameState, at: usize, said: String) -> String {
    s.offers[at].replies.push(said.clone());
    said
}
pub fn more_time(g: &mut Offer) -> String {
    g.neg.t = Some(true);
    let extra = (*g.dl * 0.5).ceil();
    let said = if *g.patience > 0.45 {
        *g.dl += extra;
        format!("“Fine, take {} days.”", text(*g.dl))
    } else if *g.patience > 0.2 {
        let some = (extra / 2.0).ceil();
        *g.dl += some;
        format!("“We can give you {} more days, not more.”", text(some))
    } else {
        "“We need it on time, sorry.”".into()
    };
    g.replies.push(said.clone());
    said
}
fn price(s: &mut GameState, at: usize, skill: f64, notes: &mut Vec<String>) {
    let (before, top) = (*s.offers[at].pay, *s.offers[at].res);
    let read = top * exp(s.rng().gauss(0.0, 0.3 * (1.0 - skill)));
    let target = (before * 1.25).min(read * 0.95);
    if target <= before * 1.03 {
        notes.push("price: no room, kept it".into());
        return;
    }
    s.offers[at].neg.p = Some(true);
    let ask = round(target / 10.0) * 10.0;
    if ask <= top {
        let g = &mut s.offers[at];
        g.pay = Num(ask);
        g.replies.push(format!("Accepted {}.", euros(ask)));
        notes.push(format!("price {} → {}", euros(before), euros(ask)));
        return;
    }
    let leaves = logistic(ask / top - 1.0, 12.0, 0.15) * (1.0 - skill * 0.5);
    if s.rng().chance(leaves) {
        let g = s.offers.remove(at);
        notes.push(format!(
            "pushed the price too far: {} walked away",
            g.client
        ));
        return;
    }
    let g = &mut s.offers[at];
    let pay = before.max(round(top / 10.0) * 10.0);
    g.pay = Num(pay);
    g.replies
        .push(format!("Countered: {} is as high as they go.", euros(pay)));
    notes.push(format!(
        "price {} → {} (their top)",
        euros(before),
        euros(pay)
    ));
}

/// Keeps client jobs within the part of a team's time the rules allow.
fn cap_share(t: &mut Team, most: f64) {
    if most >= 0.999 {
        return;
    }
    let (mut jobs, mut other): (Vec<_>, Vec<_>) = t.alloc.iter().cloned().partition(on_job);
    let total = match sum(jobs.iter()) {
        0.0 => 1.0,
        v => v,
    };
    if jobs.is_empty() || total <= most + 0.001 {
        return;
    }
    for a in &mut jobs {
        a.share = Num((*a.share / total) * most);
    }
    let rest = sum(other.iter());
    let sells = |a: &Allocation| a.target.kind == "bizdev";
    if rest > 0.0 {
        for a in &mut other {
            a.share = Num((*a.share / rest) * (1.0 - most));
        }
    } else {
        // [#348] other work with no time: finding clients takes the remainder
        for a in &mut other {
            a.share = Num(0.0);
        }
        match other.iter_mut().find(|a| sells(a)) {
            Some(a) => a.share = Num(1.0 - most),
            None => {
                let target = ActivityTarget {
                    kind: "bizdev".into(),
                    id: None,
                };
                other.push(part(target, 1.0 - most));
            }
        }
    }
    jobs.append(&mut other);
    t.alloc = jobs;
}

pub fn weekend(s: &GameState) -> bool {
    s.date().is_some_and(|d| matches!(d.weekday(), 0 | 6))
}
/// The best at sales.
pub fn seller(s: &mut GameState, crew: &mut Crew) -> Option<usize> {
    let mut best: Option<(usize, f64)> = None;
    for i in 0..s.people.len() {
        if department(&s.people[i].role) != "sales" {
            continue;
        }
        let v = crew.skill(s, i, "sales");
        if best.is_none_or(|(_, b)| v > b) {
            best = Some((i, v));
        }
    }
    best.map(|(i, _)| i)
}

/// The best seller negotiates an offer for a team, as far as they can.
pub fn seller_talks(s: &mut GameState, id: &str, team: Option<&str>) -> Vec<String> {
    let mut desk = Desk::new(s);
    let Some(who) = seller(s, &mut desk.crew) else {
        return Vec::new();
    };
    let own = |t: &Team| t.focus.as_deref() == Some("clients");
    let t = match team {
        Some(id) => s.teams.iter().position(|t| t.id == id),
        None => s.teams.iter().position(own).or(Some(0)),
    };
    let all = Policy {
        price: true,
        time: true,
        pay: true,
        ..policy(s)
    };
    match t.filter(|t| *t < s.teams.len()) {
        Some(t) => negotiate(s, &mut desk, id, t, who, &all),
        None => Vec::new(),
    }
}

/// The sales autopilot: one job a day, by the rules.
pub fn autopilot(s: &mut GameState) {
    let sells = |p: &crate::state::Person| department(&p.role) == "sales";
    let on = s.auto_clients.as_ref().is_some_and(|a| a.on);
    if !on || weekend(s) || s.offers.is_empty() || !s.people.iter().any(sells) {
        return;
    }
    let pol = policy(s);
    let mut desk = Desk::new(s);
    let Some(seller) = seller(s, &mut desk.crew) else {
        return;
    };
    let Some((o, t)) = pick(s, &mut desk, &pol) else {
        return;
    };
    let who = first_word(&s.people[seller].name);
    let notes = negotiate(s, &mut desk, &o.id, t, seller, &pol);
    let Some(at) = s.offers.iter().position(|x| x.id == o.id) else {
        let head = msg("{{client}} walked away", &[("client", o.client.into())]);
        let body = msg(
            "{{v0}} pushed the price too far on {{title}}.",
            &[("v0", who.into()), ("title", o.title.into())],
        );
        feed(s, "", head, body, None, None);
        return;
    };
    // after negotiating: does it still fit the rules?
    let o = s.offers[at].clone();
    let share = pol.share(&s.teams[t], jobs_of(s, t)).min(pol.most_share);
    if !pol.accepts(s, &mut desk, &o, t) || desk.days(s, &o, t, share) > *o.dl {
        s.offers[at].skip = Some(true);
        return;
    }
    let pay = pay_for(s, &o);
    if !take(s, &mut desk, &o.id, t, 1.0) {
        return;
    }
    cap_share(&mut s.teams[t], pol.most_share);
    if let Some(c) = s.contracts.last_mut() {
        c.auto = Some(true);
    }
    signed(s, &o, t, pay, &who, &notes, &pol);
}
fn signed(
    s: &mut GameState,
    o: &Offer,
    t: usize,
    pay: f64,
    who: &str,
    notes: &[String],
    pol: &Policy,
) {
    let negotiated = if notes.is_empty() {
        "".into()
    } else {
        msg(
            "\n\nNegotiated: {{v0}}.",
            &[("v0", notes.join("; ").into())],
        )
        .into()
    };
    let most = match pol.most_jobs {
        0.0 => "auto".into(),
        n => n.into(),
    };
    let head = msg(
        "{{name}} signed {{client}}",
        &[("name", who.into()), ("client", o.client.clone().into())],
    );
    let body = msg(
        "{{title}}: {{v1}} for about {{d}} person-days ({{v3}} a day), due in {{dl}} days. {{name}} is on it.{{v6}}\n\nThe sales autopilot took it: it fits your rules (at least {{v7}} a day, up to {{maxJobs}} jobs at once, on time without delaying other work). Change the rules on Client work.",
        &[
            ("title", o.title.clone().into()),
            ("v1", euros(pay).into()),
            ("d", o.d.0.into()),
            ("v3", euros(round(pay / *o.d)).into()),
            ("dl", o.dl.0.into()),
            ("name", s.teams[t].name.clone().into()),
            ("v6", negotiated),
            ("v7", euros(pol.day).into()),
            ("maxJobs", most),
        ],
    );
    feed(s, "good", head, body, None, None);
}

/// Who decides about client work: its director, the head of sales, or the best seller.
pub fn decides(s: &mut GameState) -> Option<(usize, &'static str)> {
    let org = s.orgs.iter().flatten().find(|o| o.duty == "clients");
    let id = org.and_then(|o| o.director.clone());
    let at = s.people.iter().position(|p| Some(&p.id) == id.as_ref());
    if let Some(i) = at {
        return Some((i, "Client work director"));
    }
    let head = |p: &Person| {
        let manager = p.track == "mgr" && *p.level >= TOP_MANAGER;
        !is_founder(p) && department(&p.role) == "sales" && manager
    };
    let worth = |p: &Person| *p.lead + *p.sk[3];
    let all = s.people.iter().enumerate().filter(|(_, p)| head(p));
    let best = all.reduce(|a, b| if worth(b.1) > worth(a.1) { b } else { a });
    if let Some((i, _)) = best {
        return Some((i, "VP of Sales"));
    }
    let mut crew = Crew::new(s);
    seller(s, &mut crew).map(|i| (i, "Sales lead"))
}
/// Changes the rules for client work.
pub fn set_policy(s: &mut GameState, new: ClientPolicy) -> Reply {
    let now = policy(s);
    let old = s.client_policy.take().unwrap_or_default();
    let auto = s.auto_clients.as_ref().and_then(|a| a.neg.as_ref());
    let auto = auto.map(|n| ClientPolicyNeg {
        price: n.price,
        time: n.time,
        pay: n.pay,
    });
    let mut neg = old.neg.or(auto).unwrap_or(ClientPolicyNeg {
        price: Some(true),
        time: Some(true),
        pay: Some(true),
    });
    if let Some(n) = new.neg {
        neg.price = n.price.or(neg.price);
        neg.time = n.time.or(neg.time);
        neg.pay = n.pay.or(neg.pay);
    }
    let or = |v: Option<Num>, usual: f64| v.map_or(usual, |v| v.0);
    let jobs = round(or(new.max_jobs, now.most_jobs)).clamp(0.0, 30.0);
    let day = or(new.min_day, now.day).max(0.0);
    let shortest = or(new.min_days, now.days.0);
    let longest = or(new.max_days, now.days.1).max(shortest);
    let teams = new.teams.unwrap_or(now.teams).into_iter();
    let clients = |t: &Team, id: &str| t.id == id && t.focus.as_deref() == Some("clients");
    let teams = teams.filter(|id| s.teams.iter().any(|t| clients(t, id)));
    let teams = teams.collect();
    let who = decides(s);
    let role = who.map_or("CEO", |w| w.1);
    let by = who.map(|w| w.0).or_else(|| s.founder());
    let by = by.map(|i| (s.people[i].id.clone(), s.people[i].name.clone()));
    let (id, name) = by.unzip();
    let spread = if now.fill { "fill" } else { "even" };
    let auto = s
        .auto_clients
        .get_or_insert(GameStateAutoClients::default());
    auto.min_day = Num(day);
    auto.max_jobs = Num(jobs);
    auto.neg = Some(GameStateAutoClientsNeg {
        price: neg.price,
        time: neg.time,
        pay: neg.pay,
    });
    s.client_policy = Some(ClientPolicy {
        max_jobs: Some(Num(jobs)),
        max_share: Some(Num(or(new.max_share, now.most_share).clamp(0.1, 1.0))),
        min_day: Some(Num(day)),
        min_days: Some(Num(shortest.max(0.0))),
        max_days: Some(Num(if longest == 0.0 { 9_999.0 } else { longest })),
        risk: Some(new.risk.unwrap_or(now.risk)),
        neg: Some(neg),
        teams: Some(teams),
        spread: Some(new.spread.unwrap_or_else(|| spread.into())),
        set_by: id,
        set_by_name: name,
        set_by_role: Some(role.into()),
        set_day: Some(s.day),
    });
    Some(msg("Client work intake policy updated.", &[]))
}
