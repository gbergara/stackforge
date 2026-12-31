//! How a team's time is split between its work, and which projects each member takes (`src/engine/work.ts`).
use std::collections::HashMap;

use crate::assign::{Matrix, greedy, hungarian};
use crate::crew::{Crew, is_founder, lead_share};
use crate::feed::msg;
use crate::js::round;
use crate::json::{Map, Num};
use crate::state::{
    ActivityTarget, Allocation, FeedMessage, GameState, Person, Product, Task, Team, TeamAssign,
};
use crate::tables::tables;

/// [M119] Projects one person looks after at most.
const PER_PERSON: usize = 2;
/// Teams larger than this many slots are assigned cheapest first.
const EXACT_SLOTS: usize = 80;
/// Departments that keep working on a frozen product.
pub fn keeps_frozen(dept: &str) -> bool {
    matches!(dept, "ops" | "support" | "sales" | "marketing")
}

/// Where each product and client job is, by id.
pub struct Places {
    products: HashMap<String, usize>,
    contracts: HashMap<String, usize>,
}
impl Places {
    pub fn new(s: &GameState) -> Self {
        let mut places = Self {
            products: HashMap::new(),
            contracts: HashMap::new(),
        };
        for (i, p) in s.products.iter().enumerate() {
            places.products.entry(p.id.clone()).or_insert(i);
        }
        for (i, c) in s.contracts.iter().enumerate() {
            places.contracts.entry(c.id.clone()).or_insert(i);
        }
        places
    }
    pub fn product(&self, t: &ActivityTarget) -> Option<usize> {
        let id = t.id.as_ref().filter(|_| t.kind == "product")?;
        self.products.get(id).copied()
    }
    pub fn contract(&self, t: &ActivityTarget) -> Option<usize> {
        let id = t.id.as_ref().filter(|_| t.kind == "contract")?;
        self.contracts.get(id).copied()
    }
    pub fn valid(&self, s: &GameState, t: &ActivityTarget) -> bool {
        match t.kind.as_str() {
            "product" => self.product(t).is_some(),
            "contract" => self.contract(t).is_some(),
            "employer" => s.employment.is_some(),
            _ => true,
        }
    }
    fn frozen(&self, s: &GameState, t: &ActivityTarget) -> bool {
        self.product(t)
            .is_some_and(|i| s.products[i].frozen.is_some())
    }
}

pub fn is_project(t: &ActivityTarget) -> bool {
    t.kind == "product" || t.kind == "contract"
}
pub fn key(t: &ActivityTarget) -> String {
    match &t.id {
        Some(id) if is_project(t) => format!("{}:{id}", t.kind),
        _ => t.kind.clone(),
    }
}
/// Projects that take a real share of someone's time.
pub fn projects<'a>(shares: impl Iterator<Item = (&'a ActivityTarget, f64)>) -> usize {
    shares
        .filter(|(t, share)| is_project(t) && *share > 0.02)
        .count()
}
/// [M69] Weinberg (1992): time left for real work with n projects; pooled queues lose less.
pub fn switch_keep(n: usize, dept: &str) -> f64 {
    let w = [1.0, 1.0, 0.8, 0.6, 0.4, 0.25][n.min(5)];
    match dept {
        "ops" => 1.0 - (1.0 - w) / 4.0,
        "support" | "sales" | "marketing" => 1.0 - (1.0 - w) / 2.0,
        _ => w,
    }
}

fn open_mobile(tasks: &[Task]) -> bool {
    tasks
        .iter()
        .any(|t| t.kind == "Mobile" && *t.done < *t.total)
}
fn phone(client: Option<&str>) -> bool {
    let mobile = tables().cats.get("mobile");
    client.is_some_and(|c| mobile.is_some_and(|m| m.any.iter().any(|x| x == c)))
}
/// Work for mobile developers on a product: features, and moving its app.
pub fn mobile_work(p: &Product) -> (bool, bool) {
    let feature = phone(p.stack.part("client"))
        && p.eb_halt.is_none()
        && p.tasks.as_deref().is_some_and(open_mobile);
    let moving = p
        .mig
        .as_ref()
        .is_some_and(|m| m.g == "client" && phone(Some(&m.to)) && open_mobile(&m.tasks));
    (feature, moving)
}
fn has_mobile(s: &GameState, at: &Places, t: &ActivityTarget) -> bool {
    if let Some(i) = at.contract(t) {
        return open_mobile(&s.contracts[i].tasks);
    }
    at.product(t).is_some_and(|i| {
        let p = &s.products[i];
        let (feature, moving) = mobile_work(p);
        p.frozen.is_none() && (feature || moving)
    })
}

pub fn duties(t: &Team) -> &[String] {
    t.duties.as_deref().unwrap_or_default()
}
pub fn covers(t: &Team, d: &str) -> bool {
    duties(t).is_empty() || duties(t).iter().any(|x| x == d)
}
pub fn back_office(t: &Team) -> bool {
    let office = |d: &String| matches!(d.as_str(), "finance" | "people" | "legal");
    !duties(t).is_empty() && duties(t).iter().all(office)
}
/// Teams that follow every product rather than a list of them.
pub fn all_products(t: &Team) -> bool {
    let scope = t.scope.as_deref();
    !back_office(t)
        && (scope == Some("all")
            || (scope.is_none()
                && !duties(t).is_empty()
                && !covers(t, "build")
                && !covers(t, "clients")))
}
pub fn builds_only(s: &GameState, crew: &Crew, t: &Team) -> bool {
    if back_office(t) || t.focus.as_deref() == Some("clients") {
        return false;
    }
    if !duties(t).is_empty() {
        return duties(t).iter().all(|d| d == "build");
    }
    let members = crew.members(t);
    let builds = |i: &usize| is_founder(&s.people[*i]) || !keeps_frozen(crew.role(*i).dept);
    !members.is_empty() && members.iter().all(builds)
}

/// Teams that cover every product take new ones on; an organization decides for its own teams.
pub fn follow_products(s: &mut GameState, crew: &Crew, t: usize) {
    let team = &s.teams[t];
    let in_org = || s.orgs.iter().flatten().any(|o| o.teams.contains(&team.id));
    if !all_products(team) || in_org() {
        return;
    }
    let from_start = covers(team, "build") || covers(team, "product");
    let builders = builds_only(s, crew, team);
    let taken = |p: &&Product| {
        (p.stage != "dev" || from_start)
            && !(p.frozen.is_some() && builders)
            && !team
                .alloc
                .iter()
                .any(|a| a.target.kind == "product" && a.target.id.as_ref() == Some(&p.id))
    };
    let mut new: Vec<String> = Vec::new();
    for p in s.products.iter().filter(taken) {
        if !new.contains(&p.id) {
            new.push(p.id.clone());
        }
    }
    let team = &mut s.teams[t];
    let changed = !new.is_empty();
    team.alloc.extend(new.into_iter().map(|id| Allocation {
        target: ActivityTarget {
            kind: "product".into(),
            id: Some(id),
        },
        ..Default::default()
    }));
    if changed && team.manual == Some(true) {
        give_share(&mut team.alloc);
    }
}
/// Work left at nothing gets an equal part, taken from the rest.
pub fn give_share(alloc: &mut [Allocation]) {
    let n = alloc.len() as f64;
    let none = alloc.iter().filter(|a| *a.share < 0.01).count() as f64;
    if none == 0.0 {
        return;
    }
    let total = alloc
        .iter()
        .filter(|a| *a.share >= 0.01)
        .fold(0.0, |x, a| x + *a.share);
    let left = 1.0 - none / n;
    for a in alloc {
        a.share = Num(if *a.share >= 0.01 {
            (*a.share / total) * left
        } else {
            1.0 / n
        });
    }
}

/// [M96] Who changes a team's split, and every how many days: every day with the founder, less often without a good lead.
fn tuner<'a>(s: &'a GameState, crew: &Crew, t: &Team) -> (Option<&'a Person>, f64) {
    let (mut me, mut lead): (Option<&Person>, Option<&Person>) = (None, None);
    for p in crew.members(t).into_iter().map(|i| &s.people[i]) {
        if is_founder(p) {
            me = me.or(Some(p));
        } else if lead_share(p) > 0.0 && lead.is_none_or(|l| *p.lead > *l.lead) {
            lead = Some(p);
        }
    }
    match (me, lead) {
        (Some(me), None) => (Some(me), 1.0),
        (Some(me), Some(l)) if *me.lead >= *l.lead => (Some(me), 1.0),
        (_, Some(l)) => (Some(l), round(14.0 * (1.0 - *l.lead / 100.0)).max(1.0)),
        (None, None) => (None, 14.0),
    }
}
fn every(s: &GameState, crew: &Crew, t: &Team) -> f64 {
    tuner(s, crew, t).1
}
/// The same, in words.
pub fn tuned_by(s: &GameState, crew: &Crew, t: &Team) -> FeedMessage {
    let (who, n) = tuner(s, crew, t);
    let name = || who.map_or("", |p| p.name.split(' ').next().unwrap_or_default());
    match who {
        Some(p) if is_founder(p) => msg("you, daily", &[]),
        Some(_) if n == 1.0 => msg("{{name}}, daily", &[("name", name().into())]),
        Some(_) => msg(
            "{{name}}, every {{n}} days",
            &[("name", name().into()), ("n", n.into())],
        ),
        None => msg("the team itself, every two weeks (no lead)", &[]),
    }
}
/// Everyone in the team does mobile work only.
pub fn mobile_only(s: &GameState, crew: &Crew, t: &Team) -> bool {
    let members = crew.members(t);
    t.mobile_only == Some(true)
        || !members.is_empty() && members.into_iter().all(|i| s.people[i].role == "mobile")
}
/// The team's products with no mobile work open.
pub fn no_mobile(s: &GameState, at: &Places, t: &Team) -> Vec<String> {
    let idle = |a: &Allocation| {
        let i = at.product(&a.target)?;
        (mobile_work(&s.products[i]) == (false, false)).then(|| s.products[i].id.clone())
    };
    t.alloc.iter().filter_map(idle).collect()
}
/// The most products a team can look after; no limit when it covers them all.
pub fn most_products(t: &Team) -> Option<usize> {
    (!all_products(t)).then(|| PER_PERSON.max(PER_PERSON * t.members.len()))
}
/// [M119] Cognitive load (Skelton & Pais 2019, Team Topologies): why a team that builds has too much to look after.
pub fn spread_thin(s: &GameState, at: &Places, t: &Team) -> Option<FeedMessage> {
    let builds = covers(t, "build") && !back_office(t) && !all_products(t);
    if !builds || t.focus.as_deref() == Some("clients") {
        return None;
    }
    let on =
        |a: &&Allocation| a.target.kind == "product" && *a.share > 0.0 && at.valid(s, &a.target);
    let (prods, n) = (t.alloc.iter().filter(on).count(), t.members.len());
    if prods < 2 {
        return None;
    }
    if n >= 2 && prods > n.div_ceil(3).max(1) {
        return Some(msg(
            "{{prods}} products for {{n}} people: each product gets little attention and nobody owns one. Team Topologies: about one product area per team.",
            &[("prods", prods.into()), ("n", n.into())],
        ));
    }
    (n > 9).then(|| {
        msg(
            "{{n}} people: past the 5–9 a team can coordinate. Split it by product.",
            &[("n", n.into())],
        )
    })
}
/// New or finished work is split at once; otherwise the split changes at the team's pace.
pub fn due(s: &GameState, crew: &Crew, at: &Places, t: &Team) -> bool {
    if t.manual == Some(true) || t.alloc.is_empty() {
        return false;
    }
    let moved = |a: &Allocation| has_mobile(s, at, &a.target) != (*a.share > 0.0);
    (t.mobile_only == Some(true) && t.alloc.iter().any(moved))
        || t.bal_n.map(|n| n.0) != Some(t.alloc.len() as f64)
        || *s.day - t.balanced.map_or(-999.0, |d| d.0) >= every(s, crew, t)
}

struct Need {
    /// which of the team's jobs
    job: usize,
    need: f64,
    why: String,
    /// client work: its time is set aside first
    reserve: bool,
}

/// [M72] Client deadlines first, as in earliest-deadline-first scheduling (Liu & Layland 1973); the rest by need.
pub fn by_workload(s: &mut GameState, crew: &mut Crew, at: &Places, t: usize) {
    let members = crew.members(&s.teams[t]);
    let points = members
        .iter()
        .fold(0.0, |a, i| a + crew.rate(s, *i, 50.0))
        .max(0.3);
    let jobs: Vec<usize> = {
        let valid = |(_, a): &(usize, &Allocation)| at.valid(s, &a.target);
        s.teams[t]
            .alloc
            .iter()
            .enumerate()
            .filter(valid)
            .map(|(i, _)| i)
            .collect()
    };
    let mut all: Vec<Need> = Vec::with_capacity(jobs.len());
    for &job in &jobs {
        let team = &s.teams[t];
        let a = &team.alloc[job];
        let priority = a.prio.map_or(1.0, |p| p.0);
        let mobile = team.mobile_only != Some(true) || has_mobile(s, at, &a.target);
        let (need, why, reserve) = if !mobile {
            (0.0, "No open mobile tasks".into(), false)
        } else if let Some(c) = at.contract(&a.target) {
            let (need, why) = client_need(s, crew, &members, t, c, points, priority);
            (need, why, true)
        } else if let Some(p) = at.product(&a.target) {
            let (need, why) = product_need(&s.products[p], team);
            (need * priority, why, false)
        } else {
            let clients = a.target.kind == "bizdev";
            let base = if clients && team.focus.as_deref() == Some("clients") {
                3.0
            } else {
                0.3
            };
            let why = if clients { "finding clients" } else { "" };
            (base * priority, why.into(), false)
        };
        all.push(Need {
            job,
            need,
            why,
            reserve,
        });
    }
    share_out(s, at, t, all);
}

fn client_need(
    s: &mut GameState,
    crew: &mut Crew,
    members: &[usize],
    t: usize,
    contract: usize,
    points: f64,
    priority: f64,
) -> (f64, String) {
    let left = |k: &Task| *k.total - *k.done;
    let c = &s.contracts[contract];
    let total = c.tasks.iter().fold(0.0, |x, k| x + left(k).max(0.0));
    let days_left = *c.dl - (*s.day - *c.start);
    let tech = c.tech.clone();
    let open: Vec<(String, f64)> = c
        .tasks
        .iter()
        .filter(|k| left(k) > 0.01)
        .map(|k| (k.kind.clone(), left(k)))
        .collect();
    let mut serial = 0.0;
    for (kind, left) in &open {
        let mut best = 0.05f64;
        for i in members {
            let fit = crew.task_fit(s, *i, kind, tech.as_deref());
            best = best.max(crew.rate(s, *i, fit));
        }
        serial += left / best;
    }
    let pace = if serial > 0.0 {
        let together = members.len().max(1).min(open.len().max(1)) as f64;
        let n = projects(s.teams[t].alloc.iter().map(|a| (&a.target, *a.share)));
        (total / serial) * together * switch_keep(n, "eng")
    } else {
        points
    };
    if total <= 0.0 {
        return (0.0, "done".into());
    }
    let days = ((days_left * 5.0) / 7.0 - 2.0).max(1.0);
    let weight = if priority >= 2.0 {
        1.25
    } else if priority <= 0.5 {
        0.8
    } else {
        1.0
    };
    let need = ((1.25 * total) / days / pace.max(0.05)).min(1.0) * weight;
    let why = format!("{}% keeps the deadline", round(need.min(1.0) * 100.0));
    (need.max(0.05), why)
}

/// Support tickets a day: more users and more bugs bring more.
pub fn ticket_rate(p: &Product) -> f64 {
    (*p.users / 400.0) * (1.0 + *p.bugs / 25.0)
}

fn product_need(p: &Product, t: &Team) -> (f64, String) {
    let left = |tasks: &[Task]| {
        tasks
            .iter()
            .fold(0.0, |x, k| x + (*k.total - *k.done).max(0.0))
    };
    let todo = p.features.iter().filter(|f| f.status == "todo").count() as f64;
    let features = left(p.tasks.as_deref().unwrap_or_default())
        + 6.0 * todo * if p.auto_pick { 1.0 } else { 0.0 };
    let moving = p.mig.as_ref().map_or(0.0, |m| left(&m.tasks));
    let live = p.stage != "dev";
    let when = |on: bool, v: f64| if on { v } else { 0.0 };
    let support = when(live, ticket_rate(p) / 22.5);
    let build = (features / 20.0).min(4.0)
        + (moving / 20.0).min(2.0)
        + (*p.bugs / 15.0).min(1.0)
        + when(*p.debt > 0.5, (*p.debt / 40.0).min(0.6));
    let ops = when(live, (0.1 + *p.users / 20_000.0).min(1.5));
    let growth = when(p.stage == "live", 0.5 + (*p.users / 10_000.0).min(1.0));
    let focus = p.focus.as_ref();
    let level = |v: Option<Num>| v.map_or(1.0, |v| v.0);
    let on_build = level(focus.and_then(|f| f.build));
    let on_support = level(focus.and_then(|f| f.support));
    let on_growth =
        (level(focus.and_then(|f| f.marketing)) + level(focus.and_then(|f| f.sales))) / 2.0;
    let special = !duties(t).is_empty();
    let need = if special {
        when(covers(t, "build"), build * on_build)
            + when(covers(t, "support"), support.min(2.0) * on_support)
            + when(covers(t, "ops"), ops)
            + when(covers(t, "growth"), growth * on_growth)
            + when(live, 0.05)
    } else {
        build * on_build + support.min(2.0) * on_support + when(live, 0.1)
    };
    let builds = covers(t, "build");
    let why: Vec<&str> = [
        (builds && features > 0.0, "features"),
        (builds && moving > 0.0, "the move"),
        (builds && *p.bugs >= 0.5, "bugs"),
        (builds && *p.debt > 0.5, "debt"),
        (covers(t, "support") && support > 0.05, "support"),
        (special && covers(t, "ops") && ops > 0.0, "servers"),
        (
            special && covers(t, "growth") && growth > 0.0,
            "users and sales",
        ),
    ]
    .into_iter()
    .filter_map(|(on, what)| on.then_some(what))
    .collect();
    let why = match why.is_empty() {
        false => why.join(" · "),
        true => if live { "running it" } else { "nothing to do" }.into(),
    };
    (need, why)
}

fn share_out(s: &mut GameState, at: &Places, t: usize, all: Vec<Need>) {
    let team = &s.teams[t];
    let target = |n: &Need| &team.alloc[n.job].target;
    let on_products = all
        .iter()
        .any(|n| target(n).kind == "product" && n.need > 0.05);
    let most = if on_products {
        1.0 - team.keep.map_or(0.0, |k| k.0)
    } else {
        0.9
    };
    let sum = |reserve: bool| {
        all.iter()
            .filter(|n| n.reserve == reserve)
            .fold(0.0, |a, n| a + n.need)
    };
    let reserved = most.min(0.9).min(sum(true));
    let rest = sum(false);
    let days_left = |n: &Need| {
        at.contract(target(n)).map_or(1e9, |i| {
            let c = &s.contracts[i];
            *c.dl - (*s.day - *c.start)
        })
    };
    let mut first: Vec<&Need> = all.iter().filter(|n| n.reserve).collect();
    first.sort_by(|a, b| days_left(a).total_cmp(&days_left(b)));
    let mut room = reserved;
    let mut got: HashMap<usize, f64> = HashMap::new();
    for n in first {
        let g = n.need.min(room);
        got.insert(n.job, g);
        room -= g;
    }
    let alloc = &mut s.teams[t].alloc;
    for n in &all {
        let a = &mut alloc[n.job];
        a.share = Num(if n.reserve {
            got.get(&n.job).copied().unwrap_or(0.0)
        } else if rest > 0.0 {
            ((1.0 - reserved) * n.need) / rest
        } else {
            0.0
        });
        a.why = Some(n.why.clone());
    }
    let total = all.iter().fold(0.0, |x, n| x + *alloc[n.job].share);
    for n in &all {
        let a = &mut alloc[n.job];
        if total > 0.0 {
            *a.share /= total;
        }
        if n.reserve && n.need > 0.0 && *a.share < n.need.min(1.0) - 0.005 {
            a.why = Some(format!(
                "needs {}% to keep the deadline, gets {}%: it will be late",
                round(n.need.min(1.0) * 100.0),
                round(*a.share * 100.0)
            ));
        }
    }
}

/// The projects each member of a team looks after, worked out once a day per team.
#[derive(Default)]
pub struct Projects {
    known: Vec<bool>,
}

impl Projects {
    /// `None` when the team has too few or too many projects to hand out.
    fn of(
        &mut self,
        s: &mut GameState,
        crew: &Crew,
        at: &Places,
        t: usize,
        mobile: Option<&[Allocation]>,
        id: &str,
    ) -> Option<Vec<String>> {
        if let Some(alloc) = mobile {
            // a mobile developer's view of the team's work: not kept
            return hand_out(s, crew, at, t, alloc)?.map.get(id).cloned();
        }
        self.known.resize(s.teams.len(), false);
        if !self.known[t] {
            self.known[t] = true;
            s.teams[t].assign = hand_out(s, crew, at, t, &s.teams[t].alloc);
        }
        s.teams[t].assign.as_ref()?.map.get(id).cloned()
    }
}

/// The same members and projects as before; older saves wrote each project with its share after an `@`.
fn same_work(old: &str, members: &str, targets: &[String]) -> bool {
    let Some((who, keys)) = old.split_once('|') else {
        return false;
    };
    let keys: Vec<&str> = keys.split(',').collect();
    let same = |(k, want): (&&str, &String)| {
        k == want
            || k.rsplit_once('@').is_some_and(|(k, share)| {
                !k.is_empty()
                    && k == want
                    && (share.trim().is_empty()
                        || share.trim().parse::<f64>().is_ok_and(f64::is_finite))
            })
    };
    who == members && keys.len() == targets.len() && keys.iter().zip(targets).all(same)
}

/// [M119] Hands a team's projects to its members, at most two each: the solver keeps people on what they know and
/// were already doing, and gives larger projects more of them.
fn hand_out(
    s: &GameState,
    crew: &Crew,
    at: &Places,
    t: usize,
    alloc: &[Allocation],
) -> Option<TeamAssign> {
    let team = &s.teams[t];
    let ours = |a: &&Allocation| *a.share > 0.0 && is_project(&a.target) && at.valid(s, &a.target);
    let work: Vec<&Allocation> = alloc.iter().filter(ours).collect();
    let members: Vec<&String> = team
        .members
        .iter()
        .filter(|m| crew.person(m).is_some())
        .collect();
    if work.len() <= PER_PERSON || work.len() > PER_PERSON * members.len() {
        return None;
    }
    let who = members
        .iter()
        .map(|m| m.as_str())
        .collect::<Vec<_>>()
        .join(",");
    let targets: Vec<String> = work.iter().map(|a| key(&a.target)).collect();
    let recent = |a: &&TeamAssign| *s.day - *a.day < 7.0 && same_work(&a.sig, &who, &targets);
    if let Some(a) = team.assign.as_ref().filter(recent) {
        return Some(a.clone());
    }
    // how many places each project gets
    let places = PER_PERSON * members.len();
    let total = work.iter().fold(0.0, |q, a| q + *a.share);
    let total = if total == 0.0 { 1.0 } else { total };
    let raw: Vec<f64> = work
        .iter()
        .map(|a| ((*a.share / total) * places as f64).max(1.0))
        .collect();
    let mut size: Vec<i64> = raw.iter().map(|x| x.floor() as i64).collect();
    let mut left = places as i64 - size.iter().sum::<i64>();
    let mut order: Vec<usize> = (0..raw.len()).collect();
    order.sort_by(|a, b| raw[*b].fract().total_cmp(&raw[*a].fract()));
    for i in order.iter().cycle() {
        if left <= 0 {
            break;
        }
        size[*i] += 1;
        left -= 1;
    }
    while left < 0 {
        let most = size.iter().copied().max().unwrap_or(0);
        if most <= 1 {
            break;
        }
        if let Some(x) = size.iter_mut().find(|x| **x == most) {
            *x -= 1;
        }
        left += 1;
    }
    let places: Vec<usize> = size
        .iter()
        .enumerate()
        .flat_map(|(j, n)| (0..*n).map(move |_| j))
        .collect();
    let fit = |id: &String, j: usize| {
        let mine = team.assign.as_ref().and_then(|a| a.map.get(id));
        let mut f = if mine.is_some_and(|m| m.contains(&targets[j])) {
            3.0
        } else {
            0.0
        };
        let (Some(i), Some(pr)) = (crew.person(id), at.product(&work[j].target)) else {
            return f;
        };
        let (p, pr) = (&s.people[i], &s.products[pr]);
        if pr.frozen.is_some() && (is_founder(p) || !keeps_frozen(crew.role(i).dept)) {
            f -= 10.0;
        }
        let parts = crate::stack::GROUPS
            .iter()
            .filter_map(|g| pr.stack.part(g))
            .filter(|v| !v.is_empty());
        let (n, known) = parts.fold((0.0, 0.0), |(n, k), v| {
            (
                n + 1.0,
                k + f64::from(u8::from(p.techs.iter().any(|t| t == v))),
            )
        });
        if n > 0.0 {
            f += (1.5 * known) / n;
        }
        f
    };
    let mut costs = Matrix::new(PER_PERSON * members.len(), places.len());
    for (m, id) in members.iter().enumerate() {
        let fits: Vec<f64> = (0..work.len()).map(|j| fit(id, j)).collect();
        for r in 0..PER_PERSON {
            for (c, j) in places.iter().enumerate() {
                costs.set(m * PER_PERSON + r, c, -fits[*j]);
            }
        }
    }
    let pick = if places.is_empty() {
        Vec::new()
    } else if costs.rows() <= EXACT_SLOTS {
        hungarian(&costs)
    } else {
        greedy(&costs)
    };
    let mut map: Map<Vec<String>> = Map::new();
    for (r, c) in pick.into_iter().enumerate() {
        if let Some(j) = c.and_then(|c| places.get(c)) {
            map.entry(members[r / PER_PERSON].clone())
                .or_default()
                .push(targets[*j].clone());
        }
    }
    Some(TeamAssign {
        sig: format!("{who}|{}", targets.join(",")),
        day: s.day,
        map,
    })
}

/// How one person's day is split between what their team does, and the founder's day job.
pub fn shares(
    s: &mut GameState,
    crew: &Crew,
    at: &Places,
    given: &mut Projects,
    i: usize,
) -> Vec<(ActivityTarget, f64)> {
    let t = crew.team(i);
    let p = &s.people[i];
    let (founder, hours, id) = (is_founder(p), *p.hours, p.id.clone());
    let builder = founder || !keeps_frozen(crew.role(i).dept);
    let mobile = p.role == "mobile" || t.is_some_and(|t| s.teams[t].mobile_only == Some(true));
    let mut alloc: Vec<Allocation> = Vec::new();
    if let Some(t) = t {
        let takes = |a: &&Allocation| {
            *a.share > 0.0
                && at.valid(s, &a.target)
                && !(builder && at.frozen(s, &a.target))
                && (!mobile || has_mobile(s, at, &a.target))
        };
        alloc = s.teams[t].alloc.iter().filter(takes).cloned().collect();
        let view = mobile.then_some(alloc.as_slice());
        if let Some(mine) = given.of(s, crew, at, t, view, &id) {
            alloc = keep_mine(alloc, &mine);
        }
    }
    let total = alloc.iter().fold(0.0, |a, x| a + *x.share);
    let mut out: Vec<(ActivityTarget, f64)> = Vec::new();
    if total > 0.0 {
        out.extend(alloc.into_iter().map(|a| (a.target, *a.share / total)));
    }
    if founder && s.employment.is_some() {
        let job = if hours > 0.0 {
            s.employer_hours().min(hours) / hours
        } else {
            0.0
        };
        s.today.job_share = Num(job);
        if job == 0.0 {
            return if hours > 0.0 { out } else { Vec::new() };
        }
        for x in &mut out {
            x.1 *= 1.0 - job;
        }
        out.insert(0, (crate::activity::general("employer"), job));
    }
    out
}

/// Only the projects someone looks after, with the time the team gives to all of them.
fn keep_mine(alloc: Vec<Allocation>, mine: &[String]) -> Vec<Allocation> {
    let places = |a: &Allocation| mine.iter().filter(|k| **k == key(&a.target)).count() as f64;
    let (work, other): (Vec<_>, Vec<_>) =
        alloc.iter().cloned().partition(|a| is_project(&a.target));
    let total = work.iter().fold(0.0, |q, a| q + *a.share);
    let mut kept: Vec<Allocation> = work.into_iter().filter(|a| places(a) > 0.0).collect();
    let n = mine
        .iter()
        .filter(|k| kept.iter().any(|a| key(&a.target) == **k))
        .count() as f64;
    if n == 0.0 {
        return alloc;
    }
    for a in &mut kept {
        a.share = Num((total * places(a)) / n);
    }
    other.into_iter().chain(kept).collect()
}
