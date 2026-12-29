//! Who each team is missing, and which team a new hire belongs in (`teamNeeds` and `teamForRole` in
//! `src/engine/leadership.ts`).
use std::collections::HashMap;

use crate::clients::{Desk, pay_for, policy};
use crate::contracts::total_share;
use crate::crew::{department, is_c_level, is_founder, role_of};
use crate::feed::{Value, msg};
use crate::hr;
use crate::js::{fixed, round};
use crate::market::category;
use crate::reliability::ops_need;
use crate::split::{Places, Projects, all_products, covers, duties, shares, ticket_rate};
use crate::state::{ActivityTarget, FeedMessage, GameState, Product, Team};
use crate::work::support_quality;

/// Tickets a good full-time agent closes a day.
pub const TICKETS_A_DAY: f64 = 40.0;
/// Where a product with a full market stops gaining from more features.
const GOOD_ENOUGH: f64 = 4.3;

/// Someone a team is missing.
pub struct Need {
    pub role: String,
    pub weight: f64,
    /// how many; one when not said
    pub n: Option<f64>,
    pub why: FeedMessage,
    /// the product, or `clients:` and the team
    pub on: Option<String>,
}
impl Need {
    fn new(role: &str, weight: f64, why: FeedMessage) -> Self {
        Self {
            role: role.into(),
            weight,
            n: None,
            why,
            on: None,
        }
    }
    fn times(mut self, n: f64) -> Self {
        self.n = Some(n);
        self
    }
}

pub struct Load {
    /// tickets a day the team can close, and that come in
    pub capacity: f64,
    pub demand: f64,
    pub ratio: f64,
    /// agents needed
    pub need: f64,
}

/// What is worked out once for all the teams looked at in one go.
pub struct Needs {
    desk: Desk,
    at: Places,
    given: Projects,
    /// teams with a duty on a product
    on: HashMap<(String, &'static str), Vec<usize>>,
    /// there are more than enough support people
    over: Option<bool>,
    /// also ask for support people when only their split is wrong
    pub rebalance: bool,
}

fn is_product(t: &ActivityTarget, id: &str) -> bool {
    t.kind == "product" && t.id.as_deref() == Some(id)
}
fn works_on(t: &Team, id: &str) -> bool {
    t.alloc.iter().any(|a| is_product(&a.target, id))
}
/// Square-root staffing (Halfin & Whitt 1981): the load, and a margin for busy days.
pub fn support_need(p: &Product) -> f64 {
    let load = (ticket_rate(p) * 7.0) / 5.0 / TICKETS_A_DAY;
    load + 0.5 * load.sqrt()
}
/// Built well enough for a market that is already full.
fn saturated(s: &GameState, p: &Product) -> bool {
    p.stage != "dev"
        && p.frozen.is_none()
        && *p.users >= p.market_size(s)
        && *p.rating >= GOOD_ENOUGH
}
fn plural(n: f64) -> Value {
    if n == 1.0 { "" } else { "s" }.into()
}
/// The role that does a kind of client task.
fn role_for(task: &str) -> Option<&'static str> {
    Some(match task {
        "Backend" | "Bugfix" | "Refactor" => "backend",
        "Frontend" => "frontend",
        "Mobile" => "mobile",
        "Design" => "designer",
        "QA" => "qa",
        "Ops" | "Run" => "ops",
        _ => return None,
    })
}
/// The one with most, the first of equals.
fn most<K>(all: &[(K, f64)]) -> Option<&K> {
    let best = all.iter().reduce(|a, b| if b.1 > a.1 { b } else { a });
    best.map(|x| &x.0)
}
fn count<K: PartialEq>(all: &mut Vec<(K, f64)>, k: K, v: f64) {
    match all.iter_mut().find(|x| x.0 == k) {
        Some(x) => x.1 += v,
        None => all.push((k, v)),
    }
}

impl Needs {
    pub fn new(s: &GameState) -> Self {
        Self {
            desk: Desk::new(s),
            at: Places::new(s),
            given: Projects::default(),
            on: HashMap::new(),
            over: None,
            rebalance: false,
        }
    }
    /// Support people working on a product, in good full-timers.
    pub fn support_have(&mut self, s: &mut GameState, p: usize) -> f64 {
        if *s.products[p].gtm.support > 0.0 {
            return *s.products[p].gtm.support;
        }
        let id = s.products[p].id.clone();
        let mut n = 0.0;
        for i in 0..s.people.len() {
            let x = &s.people[i];
            if is_founder(x) || department(&x.role) != "support" {
                continue;
            }
            let quality = support_quality(x.care.map_or(0.0, |v| v.0), x.sk.map(|v| v.0));
            let all = shares(s, &self.desk.crew, &self.at, &mut self.given, i);
            let mine = all.iter().find(|(t, _)| is_product(t, &id));
            let share = mine.map_or(0.0, |x| x.1);
            if share > 0.0 {
                n += share * quality * (*s.people[i].morale / 75.0).min(1.15);
            }
        }
        n
    }
    pub fn support_load(&mut self, s: &mut GameState) -> Load {
        let (mut capacity, mut demand, mut need) = (0.0, 0.0, 0.0);
        for p in 0..s.products.len() {
            if s.products[p].stage == "dev" {
                continue;
            }
            let rate = ticket_rate(&s.products[p]);
            demand += rate;
            capacity += self.support_have(s, p) * TICKETS_A_DAY * (5.0 / 7.0);
            if rate > 0.8 {
                need += support_need(&s.products[p]);
            }
        }
        Load {
            capacity,
            demand,
            ratio: if demand > 0.0 { capacity / demand } else { 0.0 },
            need,
        }
    }
    fn enough_support(&mut self, s: &mut GameState) -> bool {
        if let Some(v) = self.over {
            return v;
        }
        let l = self.support_load(s);
        let v = l.demand > 0.0 && l.capacity >= l.demand;
        self.over = Some(v);
        v
    }
    fn on(&mut self, s: &GameState, p: &str, duty: &'static str) -> &[usize] {
        self.on.entry((p.to_owned(), duty)).or_insert_with(|| {
            let does = |(_, t): &(usize, &Team)| covers(t, duty) && works_on(t, p);
            let all = s.teams.iter().enumerate();
            all.filter(does).map(|(i, _)| i).collect()
        })
    }
    /// [M83] People of a department with this duty on the product, in every team.
    fn has(&mut self, s: &GameState, p: &str, duty: &'static str, dept: &str) -> f64 {
        let teams = self.on(s, p, duty).to_vec();
        let of = |t: usize| {
            let all = self.desk.crew.members(&s.teams[t]);
            all.into_iter()
                .filter(|i| department(&s.people[*i].role) == dept)
                .count()
        };
        teams.into_iter().map(of).sum::<usize>() as f64
    }
    /// Whether this team is the one to ask: teams with the duty by name come first.
    fn asks(&mut self, s: &GameState, t: usize, p: &str, duty: &'static str) -> bool {
        if !covers(&s.teams[t], duty) {
            return false;
        }
        let named = |i: &&usize| duties(&s.teams[**i]).iter().any(|d| d == duty);
        let mut any = false;
        for i in self.on(s, p, duty).iter().filter(named) {
            if *i == t {
                return true;
            }
            any = true;
        }
        !any
    }

    /// The people a team is missing, the most needed first and each role once.
    pub fn of(&mut self, s: &mut GameState, t: usize) -> Vec<Need> {
        let mut out = Vec::new();
        self.back_office(s, t, &mut out);
        self.client_work(s, t, &mut out);
        let jobs = s.teams[t].alloc.iter();
        let jobs: Vec<usize> = jobs.filter_map(|a| self.at.product(&a.target)).collect();
        for p in jobs {
            let from = out.len();
            self.running(s, t, p, &mut out);
            self.building(s, t, p, &mut out);
            for n in &mut out[from..] {
                n.on = Some(s.products[p].id.clone());
            }
        }
        out.sort_by(|a, b| b.weight.total_cmp(&a.weight));
        let mut seen: Vec<String> = Vec::new();
        out.retain(|n| {
            let new = !seen.contains(&n.role);
            seen.push(n.role.clone());
            new
        });
        out
    }

    /// [M91] Finance and People ask for more when the company outgrows them.
    fn back_office(&self, s: &GameState, t: usize, out: &mut Vec<Need>) {
        let has = |d: &str| duties(&s.teams[t]).iter().any(|x| x == d);
        let staff = s.people.iter().filter(|p| !is_founder(p)).count() as f64;
        if has("people") {
            let cap = hr::capacity(s, "people").cap;
            let covered = if staff == 0.0 {
                0.0
            } else {
                ((cap * 60.0) / staff).clamp(0.0, 1.0)
            };
            let hiring = Hiring::new(s, cap);
            if staff >= 25.0 && covered < 0.6 {
                let why = msg(
                    "{{staff}} staff and HR covers {{v1}}% of them (about one HR person per 60 is usual)",
                    &[
                        ("staff", staff.into()),
                        ("v1", round(covered * 100.0).into()),
                    ],
                );
                let n = (((0.8 - covered) * staff) / 60.0).ceil().max(1.0);
                out.push(Need::new("recruiter", 3.0, why).times(n));
            } else if hiring.short() {
                let why = msg(
                    "{{openings}} open position{{v1}} with {{recruiters}} recruiter{{v3}} (one runs about a dozen at a time); recruiting coverage is {{v2}}%",
                    &[
                        ("openings", hiring.openings.into()),
                        ("v1", plural(hiring.openings)),
                        ("recruiters", hiring.recruiters.into()),
                        ("v3", plural(hiring.recruiters)),
                        ("v2", round(hiring.coverage * 100.0).into()),
                    ],
                );
                out.push(Need::new("recruiter", 2.5, why));
            }
        }
        if has("finance") {
            let cap = hr::capacity(s, "finance").cap;
            let unpaid = s.receivables.len() as f64;
            if staff > 40.0 * cap.max(0.5) {
                let why = msg(
                    "{{staff}} staff for {{v1}} accountants' worth of capacity (payroll, budgets, taxes)",
                    &[("staff", staff.into()), ("v1", fixed(cap, 1).into())],
                );
                let n = (staff / 40.0 - cap).ceil().max(1.0);
                out.push(Need::new("accountant", 2.5, why).times(n));
            } else if unpaid > 10.0 * cap.max(0.5) {
                let why = msg(
                    "{{length}} unpaid invoices to chase",
                    &[("length", unpaid.into())],
                );
                out.push(Need::new("accountant", 2.0, why));
            }
        }
    }

    /// Client teams at their limit of jobs or time, with offers they could take waiting.
    fn client_work(&mut self, s: &mut GameState, t: usize, out: &mut Vec<Need>) {
        let team = &s.teams[t];
        let clients =
            team.focus.as_deref() == Some("clients") || duties(team).iter().any(|d| d == "clients");
        if !clients {
            return;
        }
        let has = |id: &str| {
            team.alloc.iter().any(|a| {
                a.target.kind == "contract" && a.target.id.as_deref() == Some(id) && *a.share > 0.0
            })
        };
        let mine = s.contracts.iter().enumerate().filter(|(_, c)| has(&c.id));
        let mine: Vec<usize> = mine.map(|(i, _)| i).collect();
        if mine.is_empty() {
            return;
        }
        let pol = policy(s);
        let active = mine.len() as f64;
        let limit = pol.limit(team);
        let on_jobs = team.alloc.iter().filter(|a| a.target.kind == "contract");
        let busy = on_jobs.fold(0.0, |a, x| a + *x.share) / total_share(&team.alloc);
        let at_jobs = active >= limit;
        if !at_jobs && busy < pol.most_share - 0.05 {
            return;
        }
        let mut waiting = 0.0;
        for o in s.offers.clone().iter().filter(|o| o.skip != Some(true)) {
            let fits = pay_for(s, o) / o.d.max(1.0) >= pol.day
                && (pol.days.0..=pol.days.1).contains(&*o.d);
            if fits && self.desk.skilled(s, t, o) {
                waiting += 1.0;
            }
        }
        if waiting == 0.0 {
            return;
        }
        let mut left: Vec<(String, f64)> = Vec::new();
        for k in mine.iter().flat_map(|c| &s.contracts[*c].tasks) {
            let rest = (*k.total - *k.done).max(0.0);
            if rest > 0.01 {
                count(&mut left, k.kind.clone(), rest);
            }
        }
        let mut roles: Vec<(String, f64)> = Vec::new();
        for i in self.desk.crew.members(&s.teams[t]) {
            let p = &s.people[i];
            let makes = matches!(department(&p.role), "eng" | "qa" | "design" | "ops");
            if !is_founder(p) && makes {
                count(&mut roles, p.role.clone(), 1.0);
            }
        }
        let role = most(&left).and_then(|k| role_for(k));
        let role = role.or(most(&roles).map(String::as_str));
        let role = role.unwrap_or("fullstack").to_owned();
        let offers = msg(
            " and {{n}} open offer{{v2}} waiting",
            &[("n", waiting.into()), ("v2", plural(waiting))],
        );
        let why = msg(
            "{{active}} active client job{{v1}} for {{members}} people at a limit of {{lim}}{{waiting}}: another {{role}} adds capacity.",
            &[
                ("active", active.into()),
                ("v1", plural(active)),
                ("members", (s.teams[t].members.len() as f64).into()),
                ("lim", limit.into()),
                ("waiting", offers.into()),
                (
                    "role",
                    crate::careers::role_label(&role).to_lowercase().into(),
                ),
            ],
        );
        let weight = 3.5 + if at_jobs { 0.5 } else { 0.0 } + (waiting / 2.0).min(1.5);
        let mut n = Need::new(&role, weight, why).times(1.0);
        n.on = Some(format!("clients:{}", s.teams[t].id));
        out.push(n);
    }

    /// Support, sales, marketing, servers and tests of a product people already use.
    fn running(&mut self, s: &mut GameState, t: usize, at: usize, out: &mut Vec<Need>) {
        if s.products[at].stage == "dev" {
            return;
        }
        let need = support_need(&s.products[at]);
        let have = self.support_have(s, at);
        let over = self.enough_support(s);
        let p = &s.products[at];
        let name = || ("name", Value::from(p.name.as_str()));
        let (id, rate, users) = (p.id.as_str(), ticket_rate(p), *p.users);
        if (!over || self.rebalance)
            && need > have + 0.4
            && rate > 0.8
            && self.asks(s, t, id, "support")
        {
            let now = if have == 0.0 {
                msg("there are none", &[])
            } else {
                msg("{{n}} answer now", &[("n", fixed(have, 1).into())])
            };
            let why = msg(
                "{{name}} gets {{v1}} support tickets a day; square-root staffing needs {{v2}} effective agents, {{v3}}",
                &[
                    name(),
                    ("v1", fixed(rate, 1).into()),
                    ("v2", fixed(need, 1).into()),
                    ("v3", now.into()),
                ],
            );
            let n = (need - have).ceil().max(1.0);
            out.push(Need::new("support", 3.0 + need - have, why).times(n));
        }
        let c = category(&p.cat);
        if self.asks(s, t, id, "growth") {
            if users < c.size * 0.2 && self.has(s, id, "growth", "marketing") == 0.0 {
                let why = "nobody markets {{name}}; users only come by word of mouth";
                out.push(Need::new("marketer", 2.0, msg(why, &[name()])));
            }
            if p.stage == "live" && c.b2b && self.has(s, id, "growth", "sales") == 0.0 {
                let why = "{{name}} sells to businesses and nobody is selling it";
                out.push(Need::new("sales", 2.0, msg(why, &[name()])));
            }
        }
        if self.asks(s, t, id, "ops") {
            if let Some(why) = ops_need(s, p) {
                out.push(Need::new("ops", 3.0, why));
            } else if users > 5_000.0 && self.has(s, id, "ops", "ops") == 0.0 {
                let why = msg(
                    "{{name}} has {{v1}}k users and no one runs the servers",
                    &[name(), ("v1", round(users / 1_000.0).into())],
                );
                out.push(Need::new("ops", 2.5, why));
            }
        }
        if p.frozen.is_none()
            && *p.bugs > 15.0 + users / 1_000.0
            && self.asks(s, t, id, "build")
            && self.has(s, id, "build", "qa") == 0.0
        {
            let why = msg(
                "{{v0}} open bugs on {{name}} and no QA",
                &[("v0", round(*p.bugs).into()), name()],
            );
            out.push(Need::new("qa", 1.5, why));
        }
    }

    /// Developers and designers for what is still to build.
    fn building(&mut self, s: &GameState, t: usize, at: usize, out: &mut Vec<Need>) {
        let p = &s.products[at];
        let id = p.id.as_str();
        if p.frozen.is_some() || !self.asks(s, t, id, "build") || saturated(s, p) {
            return;
        }
        let name = || ("name", Value::from(p.name.as_str()));
        let asked = |f: &&crate::state::Feature| f.status == "todo" && f.origin == "request";
        let asked = p.features.iter().filter(asked).count() as f64;
        let eng = self.has(s, id, "build", "eng") + self.has(s, id, "build", "founder");
        if asked >= 3.0 && eng < 6.0 {
            let part = |g| p.tech.part(g).is_some_and(|v| !v.is_empty());
            let role = if part("client") {
                "mobile"
            } else if part("frontend") {
                "fullstack"
            } else {
                "backend"
            };
            let why = msg(
                "{{req}} feature requests are waiting on {{name}}",
                &[("req", asked.into()), name()],
            );
            let n = (6.0 - eng).min((asked / 3.0).ceil()).max(1.0);
            out.push(Need::new(role, 1.0 + asked / 3.0, why).times(n));
        }
        let mut stuck = p.tasks.iter().flatten();
        let stuck = stuck.any(|k| k.kind == "Design" && *k.done < *k.total && k.who.is_empty());
        if stuck && self.has(s, id, "build", "design") == 0.0 {
            let why = "design work on {{name}} is waiting and nobody designs for it";
            out.push(Need::new("designer", 1.5, msg(why, &[name()])));
        }
    }
}

/// How well recruiters keep up with the open positions.
pub struct Hiring {
    pub openings: f64,
    pub recruiters: f64,
    pub coverage: f64,
}
impl Hiring {
    pub fn new(s: &GameState, people_cap: f64) -> Self {
        let posts = s.jobs.len() as f64;
        let recruits = |p: &&crate::state::Person| {
            department(&p.role) == "people"
                && !is_founder(p)
                && !is_c_level(p)
                && p.notice.is_none_or(|n| *n == 0.0 || *n > *s.day)
        };
        Self {
            openings: s
                .jobs
                .iter()
                .fold(0.0, |a, j| a + j.count.map_or(1.0, |n| n.0)),
            recruiters: s.people.iter().filter(recruits).count() as f64,
            coverage: if posts == 0.0 {
                0.0
            } else {
                ((people_cap * 12.0) / posts).clamp(0.0, 1.0)
            },
        }
    }
    pub fn short(&self) -> bool {
        self.openings >= 4.0 && (self.coverage < 0.85 || self.recruiters <= 1.0)
    }
}

/// [M118] The duty a role's work belongs to.
pub fn duty_of(role: &str) -> &'static str {
    if role == "sre" {
        return "sre";
    }
    match role_of(role).dept {
        "product" => "product",
        "support" => "support",
        "sales" | "marketing" => "growth",
        "ops" => "ops",
        "security" => "security",
        "finance" => "finance",
        "people" => "people",
        "legal" => "legal",
        _ => "build",
    }
}
/// The team a new hire fits best.
pub fn team_for(s: &mut GameState, role: &str, product: Option<&str>, clients: bool) -> String {
    let (dept, duty) = (role_of(role).dept, duty_of(role));
    let mut needs = Needs::new(s);
    let mut best: Option<(usize, f64)> = None;
    for t in 0..s.teams.len() {
        let team = &s.teams[t];
        let has = |d: &str| duties(team).iter().any(|x| x == d);
        let mut v = 0.0;
        if !duties(team).is_empty() {
            v += if has(duty) { 6.0 } else { -6.0 };
        } else if duty == "build" {
            v += 2.0;
        }
        if team.focus.as_deref() == Some("clients") || has("clients") {
            v += if clients {
                8.0
            } else if duty == "build" || dept == "sales" {
                -1.0
            } else {
                -4.0
            };
        } else if clients {
            v -= 2.0;
        }
        if product.is_some_and(|p| works_on(team, p) || all_products(team)) {
            v += 3.0;
        }
        if needs.of(s, t).iter().any(|n| n.role == role) {
            v += 4.0;
        }
        v -= s.teams[t].members.len() as f64 * 0.05;
        if best.is_none_or(|(_, b)| v > b) {
            best = Some((t, v));
        }
    }
    best.map_or_else(String::new, |(t, _)| s.teams[t].id.clone())
}
