//! What everybody works on today, and how far it gets.
use std::collections::{HashMap, HashSet};

use crate::activity::{activity, detail, general, record_line};
use crate::assign::{Matrix, hungarian, slots};
use crate::crew::{Crew, can_do, family, is_c_level, is_founder, lead_share, pace_on, tech_mult};
use crate::data::{JOB_W, duty_skills};
use crate::json::Num;
use crate::research;
use crate::rng::Rng;
use crate::split::{
    Places, Projects, by_workload, due, follow_products, mobile_work, projects, shares, switch_keep,
};
use crate::stack::migration;
use crate::state::{
    Activity, ActivityTarget, ExitRecSnapSkills, GameState, GameStateToday, ProductGtm, Task,
    TaskContext, Team,
};
use crate::tables::tables;

/// [M12] Output lost for each point of technical debt.
/// The smallest fit that takes a task: for one's own work, and for anything else.
pub const OWN_FIT: f64 = 4.0;
pub const SIDE_FIT: f64 = 1.0;
const DEBT_DRAG: f64 = 0.008;
/// Above this many people on one job, places are filled task by task.
const CROWD: usize = 32;

struct Worker {
    person: usize,
    share: f64,
}

/// Runs the day's work. Returns the points done on each product, in order.
pub fn work(s: &mut GameState) -> Vec<f64> {
    s.today = GameStateToday::default();
    let mut crew = Crew::new(s);
    let at = Places::new(s);
    for t in 0..s.teams.len() {
        follow_products(s, &crew, t);
    }
    for t in 0..s.teams.len() {
        if due(s, &crew, &at, &s.teams[t]) {
            by_workload(s, &mut crew, &at, t);
            let day = s.day;
            let team = &mut s.teams[t];
            team.balanced = Some(day);
            team.bal_n = Some(Num(team.alloc.len() as f64));
        }
    }
    // the heads of the company and its departments aren't in teams
    for t in 0..s.teams.len() {
        let mut members = core::mem::take(&mut s.teams[t].members);
        members.retain(|m| crew.person(m).is_none_or(|i| !is_c_level(&s.people[i])));
        s.teams[t].members = members;
    }
    crew.teams_changed(s);
    if researching(s) {
        research::next(s);
    }
    let mut day = Day::new(s, crew, at);
    for i in 0..s.people.len() {
        s.people[i].activities = Vec::new();
        if *s.people[i].hours != 0.0 {
            day.person(s, i);
        }
    }
    day.crew.teams_changed(s); // the projects each person looks after are known now
    let points = (0..s.products.len()).map(|p| day.product(s, p)).collect();
    for c in 0..s.contracts.len() {
        day.contract(s, c);
    }
    record(s);
    points
}

fn researching(s: &GameState) -> bool {
    let on_it = || s.people.iter().any(|p| p.rd == Some(true));
    s.research.as_ref().map_or_else(on_it, |r| {
        r.cur.as_deref().is_some_and(|c| !c.is_empty())
            || r.queue.as_ref().is_some_and(|q| !q.is_empty())
            || (r.auto != Some(false) && (r.time.is_some_and(|t| *t != 0.0) || on_it()))
    })
}

/// Adds the day to everybody's work record.
fn record(s: &mut GameState) {
    for p in s.people.iter_mut().filter(|p| *p.hours != 0.0) {
        *p.work_days += 1.0;
        for a in &p.activities {
            if let Some(line) = record_line(a) {
                let done = a.output.unwrap_or(a.share);
                **p.rec.entry(line.to_owned()).or_default() += *done;
            }
        }
    }
}

/// [#266] What people rented to a client do there.
fn client_task(role: &str) -> Option<&'static str> {
    Some(match role {
        "backend" | "fullstack" => "Backend",
        "frontend" => "Frontend",
        "mobile" => "Mobile",
        "designer" => "Design",
        "qa" => "QA",
        "ops" => "Ops",
        _ => return None,
    })
}

fn weights(duty: &str) -> &'static [(usize, f64)] {
    duty_skills(duty).unwrap_or_default()
}
/// The skills a duty trains, as an activity stores them.
fn trains(duty: &str) -> Option<ExitRecSnapSkills> {
    let mut out = ExitRecSnapSkills::default();
    for (k, w) in weights(duty) {
        let v = Some(Num(*w));
        match *k {
            0 => out.prog = v,
            1 => out.test = v,
            2 => out.design = v,
            3 => out.ops = v,
            4 => out.rel = v,
            5 => out.db = v,
            6 => out.sec = v,
            7 => out.sales = v,
            8 => out.mkt = v,
            9 => out.serv = v,
            10 => out.mgmt = v,
            11 => out.fin = v,
            _ => out.law = v,
        }
    }
    Some(out)
}

/// The technology a day job mostly uses that year.
fn job_tech(track: usize, year: f64, company: &str) -> Option<&'static str> {
    let options: &[&str] = match track {
        0 if year < 2004.0 => &["PHP", "Java", "Visual Basic", "Perl"],
        0 if year < 2012.0 => &["Java", "PHP", "C#", "JavaScript"],
        0 => &["JavaScript", "Java", "Python", "C#"],
        1 => &["HTML/CSS"],
        2 | 4 | 5 => &["Linux"],
        6 if year < 2012.0 => &["Oracle", "MySQL"],
        6 => &["PostgreSQL", "MySQL", "Oracle"],
        _ => &[],
    };
    let mut unit = [0; 2];
    let hash = company.chars().fold(0u32, |h, c| {
        h.wrapping_mul(31)
            .wrapping_add(u32::from(c.encode_utf16(&mut unit)[0]))
    });
    options
        .get((hash as usize).checked_rem(options.len())?)
        .copied()
}

pub struct Day {
    pub crew: Crew,
    at: Places,
    given: Projects,
    /// the client of everybody rented out by an outsourcing company
    placed: HashMap<String, String>,
    /// who works on each product and client job today
    products: Vec<Vec<Worker>>,
    contracts: Vec<Vec<Worker>>,
}

impl Day {
    pub fn new(s: &GameState, crew: Crew, at: Places) -> Self {
        let deals = s
            .subs
            .iter()
            .flatten()
            .flat_map(|x| x.deals.iter().flatten());
        let placed = deals
            .flat_map(|a| a.people.iter().map(|id| (id.clone(), a.client.clone())))
            .collect();
        Self {
            crew,
            at,
            given: Projects::default(),
            placed,
            products: s.products.iter().map(|_| Vec::new()).collect(),
            contracts: s.contracts.iter().map(|_| Vec::new()).collect(),
        }
    }

    fn person(&mut self, s: &mut GameState, i: usize) {
        if let Some(a) = self.whole_day(s, i) {
            s.people[i].activities.push(a);
            return;
        }
        let founder = is_founder(&s.people[i]);
        let role = self.crew.role(i);
        let team = self.crew.team(i);
        let mut parts = shares(s, &self.crew, &self.at, &mut self.given, i);
        let project = |t: &ActivityTarget| t.kind == "product" || t.kind == "contract";
        // [M69] switching between projects takes time
        let n = projects(parts.iter().map(|(t, v)| (t, *v)));
        let keep = switch_keep(n, role.dept);
        if keep < 1.0 {
            let mut left = 0.0;
            for (t, v) in &mut parts {
                if project(t) {
                    *v *= keep;
                    left += *v;
                }
            }
            let mut d = detail("switch");
            d.count = Some(Num(n as f64));
            s.people[i]
                .activities
                .push(activity(None, d, left * (1.0 / keep - 1.0)));
        }
        let leads = lead_share(&s.people[i]);
        if let Some(t) = team.filter(|_| leads > 0.0) {
            let mut d = detail("lead");
            d.team = Some(s.teams[t].name.clone());
            s.people[i]
                .activities
                .push(activity(Some(general("lead")), d, leads));
            for x in &mut parts {
                x.1 *= 1.0 - leads;
            }
            if parts.is_empty() {
                return;
            }
        }
        let own = research::own_time(s, &s.people[i], role.dept);
        if own > 0.0 && !parts.is_empty() {
            let topic = research::current(s);
            let done = research::study(s, &self.crew, i, own);
            for a in &mut s.people[i].activities {
                *a.share *= 1.0 - own;
            }
            let mut d = detail("innovation");
            d.topic = topic.map(str::to_owned);
            let mut a = activity(Some(general("bizdev")), d, own);
            a.w = Some([1.0, 0.0, 0.0, 0.0].map(Num));
            a.output = Some(Num(done));
            s.people[i].activities.push(a);
            for x in &mut parts {
                x.1 *= 1.0 - own;
            }
        }
        if parts.is_empty() {
            let mobile = team.is_some_and(|t| s.teams[t].mobile_only == Some(true));
            if founder && s.employment.is_none() && !mobile {
                // a founder with nothing assigned goes looking for work
                let done = self.crew.labor(i) * (0.3 + self.crew.skill(s, i, "sales") / 100.0);
                *s.today.bizdev += done;
                let mut a = activity(Some(general("bizdev")), detail("prospecting"), 1.0);
                a.output = Some(Num(done));
                s.people[i].activities.push(a);
            }
            return;
        }
        for (target, share) in parts {
            if let Some(p) = self.at.product(&target) {
                self.products[p].push(Worker { person: i, share });
            } else if let Some(c) = self.at.contract(&target) {
                self.contracts[c].push(Worker { person: i, share });
            } else {
                let a = match target.kind.as_str() {
                    "employer" => day_job(s, target, share),
                    "bizdev" => self.find_clients(s, i, target, share),
                    _ => continue,
                };
                s.people[i].activities.push(a);
            }
        }
    }

    /// Work that takes someone's whole day, outside any team.
    fn whole_day(&mut self, s: &mut GameState, i: usize) -> Option<Activity> {
        let role = self.crew.role(i);
        let p = &s.people[i];
        let company = |d, w: [f64; 4]| {
            let mut a = activity(Some(general("bizdev")), d, 1.0);
            a.w = Some(w.map(Num));
            a
        };
        if let Some(client) = self.placed.get(&p.id) {
            let mut d = detail("placed");
            d.client = Some(client.clone());
            let mut a = company(d, role.w);
            a.task = client_task(&p.role).map(str::to_owned);
            return Some(a);
        }
        if is_founder(p) && s.paper_until.is_some_and(|until| *s.day < *until) {
            return Some(company(detail("paperwork"), [0.0, 0.0, 0.3, 0.7]));
        }
        let c = &self.crew;
        if role.dept == "people" {
            let mut d = detail("hr");
            d.openings = Some(Num(s.jobs.len() as f64));
            let mut a = company(d, [0.0, 0.0, 0.3, 0.7]);
            a.output = Some(Num(c.labor(i) * c.boost(i)));
            return Some(a);
        }
        if let Some(topic) = research::current(s).filter(|_| p.rd == Some(true)) {
            let mut d = detail("research");
            d.topic = Some(topic.to_owned());
            let mut a = company(d, [1.0, 0.0, 0.0, 0.0]);
            a.output = Some(Num(research::study(s, c, i, 1.0)));
            return Some(a);
        }
        match role.dept {
            "exec" => {
                let mut d = detail("strategy");
                let plan = s.exec.as_ref().and_then(|e| e.strategy.as_ref());
                d.title = plan.map(|p| p.title.clone());
                let mut a = company(d, [0.0, 0.1, 0.3, 0.6]);
                a.sk = trains("strategy");
                Some(a)
            }
            "legal" => {
                let skill = self.crew.skill_mix(s, i, weights("legal"));
                let c = &self.crew;
                let done = c.labor(i) * c.mood(i) * (0.3 + skill / 100.0) * c.boost(i);
                let mut a = company(legal(s), [0.0, 0.0, 0.4, 0.6]);
                a.sk = trains("legal");
                a.output = Some(Num(done));
                Some(a)
            }
            "finance" => {
                let skill = 0.7 * *p.sk[3] + 0.3 * *p.sk[2];
                let done = c.labor(i) * c.mood(i) * (0.3 + skill / 100.0) * c.boost(i);
                *s.today.finance += done;
                let mut a = company(detail("finance"), [0.0, 0.0, 0.3, 0.7]);
                a.output = Some(Num(done));
                Some(a)
            }
            dept if is_c_level(p) => Some(self.head(s, i, dept)),
            _ => None,
        }
    }

    /// [M116] The head of a department runs it: no team, no project work.
    fn head(&self, s: &GameState, i: usize, dept: &str) -> Activity {
        let role = self.crew.role(i);
        let theirs = |j: &usize| {
            *j != i && !is_founder(&s.people[*j]) && family(self.crew.role(*j).dept) == family(dept)
        };
        let mut d = detail("department");
        d.count = Some(Num((0..s.people.len()).filter(theirs).count() as f64));
        let name = match dept {
            "eng" => "engineering",
            "ops" => "infrastructure",
            "qa" => "quality",
            "support" => "customer success",
            other => other,
        };
        d.department = Some(name.to_owned());
        let mut a = activity(Some(general("lead")), d, 1.0);
        a.w = Some(role.w.map(|x| Num(x * 0.6)));
        a
    }

    fn find_clients(
        &mut self,
        s: &mut GameState,
        i: usize,
        target: ActivityTarget,
        share: f64,
    ) -> Activity {
        let c = &self.crew;
        let (dept, effort) = (c.role(i).dept, c.labor(i) * share * c.mood(i) * c.boost(i));
        if dept == "marketing" {
            let skill = self.crew.skill_mix(s, i, weights("marketing"));
            *s.today.brand += effort * (0.3 + skill / 100.0);
            let mut a = activity(Some(target), detail("brand"), share);
            a.output = Some(Num(effort));
            return a;
        }
        let own = if dept == "sales" || dept == "founder" {
            1.0
        } else {
            0.3
        };
        let done = effort * (0.3 + self.crew.skill(s, i, "sales") / 100.0) * own;
        *s.today.bizdev += done;
        let mut a = activity(Some(target), detail("bizdev"), share);
        a.output = Some(Num(done));
        a
    }

    fn mobile_only(&self, s: &GameState, i: usize) -> bool {
        let team = self.crew.team(i);
        s.people[i].role == "mobile" || team.is_some_and(|t| s.teams[t].mobile_only == Some(true))
    }

    /// A day on one product: features, bugs, debt, servers and finding users.
    fn product(&mut self, s: &mut GameState, at: usize) -> f64 {
        let pr = &mut s.products[at];
        pr.gtm = ProductGtm {
            sre: Some(Num(0.0)),
            sec: Some(Num(0.0)),
            ..Default::default()
        };
        let drag = (-DEBT_DRAG * *pr.debt).exp();
        let drag = drag * research::speed(s, &s.products[at]);
        let target = ActivityTarget {
            kind: "product".into(),
            id: Some(s.products[at].id.clone()),
        };
        let (mut build, mut moving, mut points) = (Vec::new(), Vec::new(), 0.0);
        for w in core::mem::take(&mut self.products[at]) {
            let i = w.person;
            let duties = self.crew.team(i).and_then(|t| s.teams[t].duties.clone());
            let split = if self.mobile_only(s, i) {
                self.mobile_split(s, at, i)
            } else {
                by_duty(self.split(s, at, i), duties.as_deref().unwrap_or_default())
            };
            for (job, part) in split {
                let share = w.share * part;
                match job {
                    Job::Features => build.push(Worker { person: i, share }),
                    Job::Move => moving.push(Worker { person: i, share }),
                    job => points += self.upkeep(s, at, &target, i, job, share, drag),
                }
            }
        }
        points += self.move_stack(s, at, &moving, &target, drag);
        if let Some(mut tasks) = s.products[at].tasks.take() {
            let pr = &s.products[at];
            let feature = pr.features.iter().find(|f| f.status == "wip");
            let context = TaskContext {
                product: Some(pr.name.clone()),
                feature: feature.map(|f| f.name.clone()),
                ..Default::default()
            };
            let all: Vec<usize> = (0..tasks.len()).collect();
            let job = Work {
                target: &target,
                context: &context,
                drag,
                product: Some(at),
            };
            points += self.tasks(s, &mut tasks, &all, &build, &job);
            s.products[at].tasks = Some(tasks);
        }
        points
    }

    /// Moving part of the product to another technology; tests come last.
    fn move_stack(
        &mut self,
        s: &mut GameState,
        at: usize,
        who: &[Worker],
        target: &ActivityTarget,
        drag: f64,
    ) -> f64 {
        let day = s.day;
        let pr = &mut s.products[at];
        let name = pr.name.clone();
        let Some(m) = &mut pr.mig else { return 0.0 };
        let to = tables().stack(&m.g, Some(&m.to)).map_or("", |o| &o.short);
        let mut tasks = core::mem::take(&mut m.tasks);
        let built = tasks.iter().all(|t| t.kind == "QA" || *t.done >= *t.total);
        let mut now = Vec::with_capacity(tasks.len());
        for (k, t) in tasks.iter_mut().enumerate() {
            if built || t.kind != "QA" {
                now.push(k);
            } else {
                t.who.clear();
            }
        }
        let context = TaskContext {
            product: Some(name),
            migration: Some(to.to_owned()),
            ..Default::default()
        };
        let job = Work {
            target,
            context: &context,
            drag,
            product: None,
        };
        let done = self.tasks(s, &mut tasks, &now, who, &job);
        if let Some(m) = &mut s.products[at].mig {
            m.tasks = tasks;
            if done > 0.0 {
                m.moved = Some(day);
            }
        }
        migration(s, at);
        done
    }

    /// Whether someone would work on a product's move to another technology with a part of their time.
    pub fn would_move(&self, s: &GameState, at: usize, i: usize, team: &Team, share: f64) -> bool {
        let only = s.people[i].role == "mobile" || team.mobile_only == Some(true);
        let all = if only {
            self.mobile_split(s, at, i)
        } else {
            by_duty(self.split(s, at, i), crate::split::duties(team))
        };
        all.iter()
            .any(|(k, w)| *k == Job::Move && w * share > 0.001)
    }

    fn mobile_split(&self, s: &GameState, at: usize, i: usize) -> Vec<(Job, f64)> {
        let pr = &s.products[at];
        if pace_on(&s.people[i], self.crew.role(i), "Mobile") == 0.0 || pr.frozen.is_some() {
            return Vec::new();
        }
        let (feature, moving) = mobile_work(pr);
        let mut out = Vec::new();
        if feature && *pr.priorities.features > 0.0 {
            out.push((Job::Features, *pr.priorities.features));
        }
        let to_move = pr.priorities.mig.map_or(0.5, |v| v.0);
        if moving && to_move > 0.0 {
            out.push((Job::Move, to_move));
        }
        normal(out)
    }

    /// How someone splits their time on a product, by its priorities and what their role can do.
    fn split(&self, s: &GameState, at: usize, i: usize) -> Vec<(Job, f64)> {
        let (pr, role) = (&s.products[at], self.crew.role(i));
        let live = pr.stage != "dev";
        let first = |job: Job, w: f64| {
            let rest = self.usual_split(s, at, i);
            if rest.is_empty() {
                return vec![(job, 1.0)];
            }
            let rest = rest.into_iter().map(|(k, v)| (k, v * (1.0 - w)));
            core::iter::once((job, 1.0 * w)).chain(rest).collect()
        };
        if role.dept == "security" {
            return first(Job::Security, 0.6);
        }
        if s.people[i].role == "sre" && live {
            return first(Job::Reliability, 0.5);
        }
        let tests = |t: &Task| *t.done < *t.total && t.kind == "QA";
        if role.dept == "support" && live && pr.tasks.iter().flatten().any(tests) {
            return vec![(Job::Support, 0.85), (Job::Features, 0.15)];
        }
        self.usual_split(s, at, i)
    }

    fn usual_split(&self, s: &GameState, at: usize, i: usize) -> Vec<(Job, f64)> {
        let (pr, p, role) = (&s.products[at], &s.people[i], self.crew.role(i));
        let live = pr.stage != "dev";
        match role.dept {
            "sales" => return vec![(Job::Sales, 1.0)],
            "marketing" => return vec![(Job::Marketing, 1.0)],
            "support" if live => return vec![(Job::Support, 1.0)],
            "support" => return vec![(Job::Marketing, 1.0)],
            _ => {}
        }
        let can = |task: &str| pace_on(p, role, task) > 0.0;
        let left = |t: &Task| *t.done < *t.total;
        let open = pr.tasks.iter().flatten().any(|t| left(t) && can(&t.kind));
        let halted = pr.eb_halt.is_some();
        let first = &pr.priorities;
        let moving = |f: &dyn Fn(&Task) -> bool| {
            pr.mig
                .as_ref()
                .is_some_and(|m| m.tasks.iter().any(|t| left(t) && f(t)))
        };
        let (founder, data) = (is_founder(p), |t: &Task| t.db == Some(true));
        let mut b = Vec::new();
        if role.dept == "ops" {
            if open && pr.frozen.is_none() && !halted {
                b.push((Job::Features, 0.6));
            }
            if p.role == "dba" && moving(&data) {
                b.push((Job::Move, 2.0));
            }
            if live {
                b.push((Job::Servers, 1.0));
            }
            if halted && live {
                b.push((Job::Reliability, 0.5));
            }
            if *pr.debt > 0.5 && pr.frozen.is_none() && can("Refactor") {
                b.push((Job::Refactor, *first.debt * 0.5));
            }
            if *pr.bugs >= 0.5 && can("Bugfix") {
                b.push((Job::Bugs, *first.bugs * 0.5));
            }
            return normal(b);
        }
        if open && !halted {
            b.push((Job::Features, *first.features));
        }
        if moving(&|t| can(&t.kind) || (data(t) && p.role == "dba")) {
            b.push((Job::Move, first.mig.map_or(0.5, |v| v.0)));
        }
        let urgent = |v: f64| if halted { v.max(1.0) } else { v };
        if *pr.bugs >= 0.5 && can("Bugfix") {
            b.push((Job::Bugs, urgent(*first.bugs)));
        }
        if *pr.debt > 0.5 && can("Refactor") {
            b.push((Job::Refactor, urgent(*first.debt)));
        }
        if halted && live {
            b.push((Job::Reliability, 0.5));
        }
        let servers = first.ops.map_or(if founder { 0.08 } else { 0.0 }, |v| v.0);
        if live && servers > 0.0 && can("Ops") {
            b.push((Job::Servers, servers));
        }
        if founder && live {
            b.push((Job::Support, 0.12));
        }
        let free = (!open || halted) && live && !moving(&|t| can(&t.kind));
        if free && matches!(role.dept, "eng" | "qa" | "design" | "founder") {
            let design = role.dept == "design";
            if *pr.fx.backlog > 0.5 {
                b.push((Job::Support, 0.6));
            }
            b.push((Job::Servers, if design { 0.1 } else { 0.4 }));
            if design {
                b.push((Job::Marketing, 0.5));
            }
        }
        normal(b)
    }

    /// Everything on a product that isn't a task: returns the points it counts for.
    #[allow(clippy::too_many_arguments)]
    fn upkeep(
        &mut self,
        s: &mut GameState,
        at: usize,
        target: &ActivityTarget,
        i: usize,
        job: Job,
        share: f64,
        drag: f64,
    ) -> f64 {
        let crew = &mut self.crew;
        let effort = crew.labor(i) * share * crew.mood(i) * crew.boost(i);
        let (host, backend) = {
            let tech = &s.products[at].tech;
            (tech.host.clone(), tech.backend.clone())
        };
        let sk = s.people[i].sk.map(|v| v.0);
        let mut points = 0.0;
        let own = |v: Option<Num>| v.map_or(0.0, |v| v.0);
        let (kind, task, tech, done) = match job {
            Job::Sales => ("sales", None, None, effort * (0.3 + sk[3] / 100.0)),
            Job::Marketing => {
                let skill = 0.6 * sk[3] + 0.4 * sk[1];
                ("marketing", None, None, effort * (0.3 + skill / 100.0))
            }
            Job::Support => {
                let care = own(s.people[i].care);
                ("support", None, None, effort * support_quality(care, sk))
            }
            Job::Security => {
                let fit = own(s.people[i].sec);
                ("sec", None, None, crew.rate(s, i, fit) * share)
            }
            Job::Reliability => {
                let fit = own(s.people[i].rel);
                ("sre", None, None, crew.rate(s, i, fit) * share)
            }
            Job::Servers => {
                let fit = crew.task_fit(s, i, "Run", host.as_deref());
                ("ops", Some("Run"), host, crew.rate(s, i, fit) * share)
            }
            Job::Bugs | Job::Refactor => {
                let bugs = job == Job::Bugs;
                let (kind, task) = if bugs {
                    ("bugs", "Bugfix")
                } else {
                    ("refactor", "Refactor")
                };
                let pace = pace_on(&s.people[i], crew.role(i), task);
                let fit = crew.task_fit(s, i, task, backend.as_deref()) * pace;
                let mut done = crew.rate(s, i, fit) * share;
                let (pr, p) = (&mut s.products[at], &mut s.people[i]);
                if bugs {
                    done *= drag;
                    let fixed = pr.bugs.min(done / (0.35 * (1.0 + *pr.debt / 100.0)));
                    *pr.bugs -= fixed;
                    **p.rec.entry("Bugs fixed".into()).or_default() += fixed;
                    *pr.bugs_fixed += fixed;
                    pr.debt = Num((*pr.debt + fixed * 0.05).min(100.0)); // quick fixes add a little
                } else {
                    pr.debt = Num((*pr.debt - done * 1.2).max(0.0));
                }
                points = done;
                (kind, Some(task), backend, done)
            }
            Job::Features | Job::Move => return 0.0,
        };
        let pr = &mut s.products[at];
        let into = match job {
            Job::Sales => Some(&mut pr.gtm.sales),
            Job::Marketing => Some(&mut pr.gtm.marketing),
            Job::Support => Some(&mut pr.gtm.support),
            Job::Servers => Some(&mut pr.gtm.ops),
            Job::Security => pr.gtm.sec.as_mut(),
            Job::Reliability => pr.gtm.sre.as_mut(),
            _ => None,
        };
        if let Some(v) = into {
            **v += done;
        }
        let mut d = detail(kind);
        d.product = Some(pr.name.clone());
        let mut a = activity(Some(target.clone()), d, share);
        a.task = task.map(str::to_owned);
        a.tech = Some(tech);
        a.output = Some(Num(done));
        s.people[i].activities.push(a);
        points
    }

    /// A day on a client's job.
    fn contract(&mut self, s: &mut GameState, at: usize) {
        let c = &s.contracts[at];
        let (client, id) = (c.client.clone(), c.id.clone());
        let target = ActivityTarget {
            kind: "contract".into(),
            id: Some(id),
        };
        let mut delivery = Vec::new();
        for w in core::mem::take(&mut self.contracts[at]) {
            let (i, role) = (w.person, self.crew.role(w.person));
            if self.mobile_only(s, i) && pace_on(&s.people[i], role, "Mobile") == 0.0 {
                continue;
            }
            if role.can.contains(&true) {
                delivery.push(w);
                continue;
            }
            let skill = 0.3 + *s.people[i].sk[3] / 100.0;
            let done = self.crew.labor(i) * w.share * skill * self.crew.boost(i);
            *s.today.bizdev += done * 0.5;
            let mut d = detail("account");
            d.client = Some(client.clone());
            let mut a = activity(Some(target.clone()), d, w.share);
            a.output = Some(Num(done));
            s.people[i].activities.push(a);
        }
        let context = TaskContext {
            client: Some(client),
            ..Default::default()
        };
        let mut tasks = core::mem::take(&mut s.contracts[at].tasks);
        let all: Vec<usize> = (0..tasks.len()).collect();
        let job = Work {
            target: &target,
            context: &context,
            drag: 1.0,
            product: None,
        };
        self.tasks(s, &mut tasks, &all, &delivery, &job);
        s.contracts[at].tasks = tasks;
    }

    /// [M16] Matches people to the open tasks of one job and moves them forward. Returns the points done.
    fn tasks(
        &mut self,
        s: &mut GameState,
        tasks: &mut [Task],
        now: &[usize],
        pool: &[Worker],
        job: &Work,
    ) -> f64 {
        for k in now {
            tasks[*k].who.clear();
        }
        let open: Vec<usize> = now
            .iter()
            .copied()
            .filter(|k| *tasks[*k].done < *tasks[*k].total)
            .collect();
        let people: Vec<&Worker> = pool
            .iter()
            .filter(|w| w.share > 0.001 && *s.people[w.person].hours > 0.0)
            .collect();
        if open.is_empty() || people.is_empty() {
            return 0.0;
        }
        // up to three people on a task, each adding less
        let mut places: Vec<(usize, f64)> = Vec::new();
        for k in &open {
            let n = ((*tasks[*k].total - *tasks[*k].done) / 3.0).ceil().min(3.0) as usize;
            places.extend([1.0, 0.8, 0.6][..n].iter().map(|f| (*k, *f)));
        }
        let mobile: Vec<bool> = people
            .iter()
            .map(|w| self.mobile_only(s, w.person))
            .collect();
        let eligible = |w: usize, kind: &str| !mobile[w] || kind == "Mobile";
        let kinds: HashSet<String> = open.iter().map(|k| tasks[*k].kind.clone()).collect();
        let nobodys = |kind: &str| {
            let theirs = |(n, w): (usize, &&Worker)| {
                eligible(n, kind) && can_do(self.crew.role(w.person), kind)
            };
            !people.iter().enumerate().any(theirs)
        };
        // work nobody's role covers: the founder and engineers take it, at half speed
        let orphan: HashSet<String> = kinds.into_iter().filter(|k| nobodys(k)).collect();
        let may = |s: &GameState, crew: &Crew, n: usize, kind: &str| {
            let i = people[n].person;
            let (p, role) = (&s.people[i], crew.role(i));
            eligible(n, kind)
                && (pace_on(p, role, kind) > 0.0
                    || (orphan.contains(kind) && (is_founder(p) || role.dept == "eng")))
        };
        let pace = |s: &GameState, crew: &Crew, i: usize, kind: &str| {
            let v = pace_on(&s.people[i], crew.role(i), kind);
            if v == 0.0 { 0.5 } else { v }
        };
        let may_take = |s: &GameState, crew: &Crew, n: usize, t: &Task| {
            let dba = s.people[people[n].person].role == "dba";
            may(s, crew, n, &t.kind) || (!mobile[n] && t.db == Some(true) && dba)
        };
        let fit = |s: &mut GameState, crew: &mut Crew, i: usize, t: &Task| {
            if t.db == Some(true) {
                let p = &s.people[i];
                let own = if p.role == "dba" { 1.0 } else { 0.5 };
                return p.db.map_or(0.0, |v| v.0) * tech_mult(p, t.tech.as_deref()) * own;
            }
            crew.task_fit(s, i, &t.kind, t.tech.as_deref()) * pace(s, crew, i, &t.kind)
        };
        let (n, width) = (people.len(), places.len());
        let mut gain = vec![0.0; n * width];
        for (w, x) in people.iter().enumerate() {
            for (at, (k, f)) in places.iter().enumerate() {
                if may_take(s, &self.crew, w, &tasks[*k]) {
                    gain[w * width + at] = fit(s, &mut self.crew, x.person, &tasks[*k]) * f;
                }
            }
        }
        let pick = if n > CROWD {
            slots(&gain, n)
        } else {
            let mut costs = Matrix::new(n, width + n);
            for (at, g) in gain.iter().enumerate() {
                costs.set(at / width, at % width, -g);
            }
            hungarian(&costs)
        };
        let mut total = 0.0;
        let mut busy = vec![false; n];
        for (w, place) in pick.into_iter().enumerate() {
            let Some((k, f)) = place.and_then(|j| places.get(j)).copied() else {
                continue;
            };
            let (i, share) = (people[w].person, people[w].share);
            let t = &mut tasks[k];
            let fits = fit(s, &mut self.crew, i, t);
            let own = can_do(self.crew.role(i), &t.kind);
            let least = if own && t.db != Some(true) {
                OWN_FIT
            } else {
                SIDE_FIT
            };
            if !may_take(s, &self.crew, w, t) || fits < least {
                continue;
            }
            let rate = self.crew.rate(s, i, fits) * share * f * job.drag;
            let done = rate * Rng::of(&mut s.rng, &mut s.draws).gauss(1.0, 0.2).max(0.0);
            t.who.push(s.people[i].id.clone());
            busy[w] = true;
            t.done = Num((*t.done + done).min(*t.total));
            total += done;
            if let Some(pr) = job
                .product
                .filter(|_| t.kind == "QA")
                .map(|p| &mut s.products[p])
            {
                pr.latent = Num((*pr.latent - done * 0.6).max(0.0));
                pr.bugs = Num((*pr.bugs - done * 0.3).max(0.0));
            }
            let mut d = detail("task");
            d.context = Some(job.context.clone());
            d.task = Some(t.kind.clone());
            d.tech = Some(t.tech.clone());
            if !own && !is_founder(&s.people[i]) {
                d.pace = Some(Num(crate::js::round(
                    pace(s, &self.crew, i, &t.kind) * 100.0,
                )));
            }
            let mut a = activity(Some(job.target.clone()), d, share);
            a.task = Some(t.kind.clone());
            a.tech = Some(t.tech.clone());
            a.output = Some(Num(done));
            s.people[i].activities.push(a);
        }
        let mut left: Vec<String> = Vec::new();
        for k in &open {
            if !left.contains(&tasks[*k].kind) {
                left.push(tasks[*k].kind.clone());
            }
        }
        for (w, x) in people.iter().enumerate().filter(|(w, _)| !busy[*w]) {
            let theirs: Vec<String> = left
                .iter()
                .filter(|k| may(s, &self.crew, w, k))
                .cloned()
                .collect();
            let mut d = detail("waiting");
            d.context = Some(job.context.clone());
            d.busy = Some(!theirs.is_empty());
            d.tasks = Some(if theirs.is_empty() {
                left.clone()
            } else {
                theirs
            });
            s.people[x.person]
                .activities
                .push(activity(None, d, x.share));
        }
        total
    }
}

/// One job's tasks: whose they are, how they're described and what slows them.
struct Work<'a> {
    target: &'a ActivityTarget,
    context: &'a TaskContext,
    drag: f64,
    /// the product whose bugs testing finds
    product: Option<usize>,
}

/// What time on a product goes to.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Job {
    Features,
    Move,
    Bugs,
    Refactor,
    Support,
    Sales,
    Marketing,
    Servers,
    Reliability,
    Security,
}

impl Job {
    /// The team duty it belongs to.
    fn duty(self) -> &'static str {
        match self {
            Self::Features | Self::Move | Self::Bugs | Self::Refactor => "build",
            Self::Support => "support",
            Self::Sales | Self::Marketing => "growth",
            Self::Servers => "ops",
            Self::Reliability => "sre",
            Self::Security => "security",
        }
    }
}

fn normal(b: Vec<(Job, f64)>) -> Vec<(Job, f64)> {
    let total = b.iter().fold(0.0, |a, (_, w)| a + w);
    if total <= 0.0 {
        return Vec::new();
    }
    b.into_iter().map(|(k, w)| (k, w / total)).collect()
}

/// [M120] Only what the team is there for, when it has set duties.
fn by_duty(mut b: Vec<(Job, f64)>, duties: &[String]) -> Vec<(Job, f64)> {
    let has = |d: &str| duties.iter().any(|x| x == d);
    if duties.is_empty() {
        return b;
    }
    for (duty, job) in [("sre", Job::Reliability), ("security", Job::Security)] {
        if has(duty) && !b.iter().any(|(k, _)| *k == job) {
            b.push((job, 1.0));
        }
    }
    let ours = normal(b.iter().copied().filter(|(k, _)| has(k.duty())).collect());
    if ours.is_empty() { b } else { ours }
}

/// [M67] How good a support answer is: mostly customer care, then the rest.
pub fn support_quality(care: f64, sk: [f64; 4]) -> f64 {
    let skill = 0.7 * care + 0.15 * sk[3] + 0.075 * sk[0] + 0.075 * sk[2];
    0.3 + 0.7 * (skill / 100.0).min(1.0)
}

fn day_job(s: &GameState, target: ActivityTarget, share: f64) -> Activity {
    let Some(e) = &s.employment else {
        return activity(Some(target), detail("employer"), share);
    };
    let mut d = detail("employer");
    d.client = Some(e.client.clone());
    let mut a = activity(Some(target), d, share);
    let track = e.track.map_or(0, |t| *t as usize);
    let more = if e.intern == Some(true) { 1.25 } else { 1.0 };
    a.w = Some(JOB_W[track.min(JOB_W.len() - 1)].map(|x| Num(x * more)));
    a.tech = Some(match e.techs.as_deref() {
        Some(t) if !t.is_empty() => Some(t[*s.day as usize % t.len()].clone()),
        _ => job_tech(track, s.year(), &e.client).map(str::to_owned),
    });
    a
}

/// [M124] The legal team's day: subsidiaries being registered, contractor agreements, compliance.
fn legal(s: &GameState) -> crate::state::ActivityDetail {
    let country = |id: Option<&String>| {
        let o = id.and_then(|id| s.offices.iter().find(|o| o.id == *id));
        o.map(|o| tables().city_country(&o.city))
    };
    let main = country(Some(&s.hq)).unwrap_or_else(|| s.home_country());
    let contractor = |p: &&crate::state::Person| match p.eng.as_deref().filter(|e| !e.is_empty()) {
        Some(eng) => eng == "contractor" || eng == "freelance",
        None => {
            !is_founder(p)
                && p.mode.as_deref() == Some("remote")
                && !p.cc.is_empty()
                && p.cc != country(p.office.as_ref()).unwrap_or(main)
        }
    };
    let mut d = detail("legal");
    d.contractors = Some(Num(s.people.iter().filter(contractor).count() as f64));
    let waiting = s.entities.iter().flatten().filter(|e| *e.ready > *s.day);
    d.pending = Some(Num(waiting.count() as f64));
    d
}
