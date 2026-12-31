//! Organizations: teams that share one kind of work, spread by load, and what their director does
//! (`src/engine/orgs.ts`).
use std::collections::HashSet;

use serde::Serialize;

use crate::actions::Reply;
use crate::careers::{LEAD_BAR, log_career};
use crate::clients::client_teams;
use crate::crew::{department, is_founder, pace_on, role_of};
use crate::feed::{Value, feed, msg};
use crate::hiring::team_name;
use crate::json::{Json, Num};
use crate::leavers::first_word;
use crate::reliability::ops_needed;
use crate::split::ticket_rate;
use crate::state::{ActivityTarget, Allocation, GameState, Org, Person, Product, Task, Team};

/// Work each person on a team can follow at once, in products or contracts.
const PER_PERSON: usize = 2;

fn back_office(duty: &str) -> bool {
    matches!(duty, "finance" | "people" | "legal")
}
fn product_duty(o: &Org) -> bool {
    !back_office(&o.duty) && o.duty != "clients"
}
/// Whether the org leaves each team to choose its products by hand (the default for product organizations).
fn manual_products(o: &Org) -> bool {
    product_duty(o) && o.manual_products != Some(false)
}
fn left(tasks: &[Task]) -> f64 {
    tasks
        .iter()
        .fold(0.0, |a, k| a + (*k.total - *k.done).max(0.0))
}
/// How much of a kind of work a product has, in teams.
fn load(p: &Product, duty: &str) -> f64 {
    let live = p.stage != "dev";
    let todo = p.features.iter().filter(|f| f.status == "todo");
    match duty {
        "build" => {
            let picks = if p.auto_pick { 1.0 } else { 0.0 };
            let tasks = p.tasks.as_deref().unwrap_or_default();
            let features = left(tasks) + 6.0 * todo.count() as f64 * picks;
            let moving = p.mig.as_ref().map_or(0.0, |m| left(&m.tasks));
            let debt = if *p.debt > 0.5 {
                (*p.debt / 40.0).min(0.6)
            } else {
                0.0
            };
            0.2 + (features / 20.0).min(4.0)
                + (moving / 20.0).min(2.0)
                + (*p.bugs / 15.0).min(1.0)
                + debt
        }
        "product" => {
            let ideas = todo.filter(|f| f.origin != "compliance").count() as f64;
            0.4 + (ideas * 0.2).min(4.0)
        }
        "support" if live => 0.1 + (ticket_rate(p) / 22.5).min(3.0),
        "ops" if live => (0.1 + *p.users / 20_000.0).min(1.5),
        "growth" if p.stage == "live" => 0.5 + (*p.users / 10_000.0).min(1.0),
        "security" | "sre" if live => ops_needed(p),
        _ => 0.0,
    }
}
/// How much the player wants it done.
fn focus(p: &Product, duty: &str) -> f64 {
    let f = p.focus.clone().unwrap_or_default();
    let or = |v: Option<Num>| v.map_or(1.0, |v| v.0);
    match duty {
        "build" => or(f.build),
        "support" => or(f.support),
        "growth" => (or(f.marketing) + or(f.sales)) / 2.0,
        _ => 1.0,
    }
}
struct Item {
    target: ActivityTarget,
    load: f64,
}
/// What an organization's teams have to share.
fn items(s: &GameState, o: &Org) -> Vec<Item> {
    let duty = o.duty.as_str();
    let item = |kind: &str, id: &String, load: f64| Item {
        target: ActivityTarget {
            kind: kind.into(),
            id: Some(id.clone()),
        },
        load,
    };
    if back_office(duty) {
        return Vec::new();
    }
    if duty == "clients" {
        let own = |c: &&crate::state::Contract| c.sub.as_ref().is_none_or(String::is_empty);
        let all = s.contracts.iter().filter(own);
        return all
            .map(|c| item("contract", &c.id, 0.3 + left(&c.tasks) / 20.0))
            .collect();
    }
    if manual_products(o) {
        let mut out: Vec<Item> = Vec::new();
        for team in o.teams.iter().filter_map(|id| team(s, id)) {
            for a in &s.teams[team].alloc {
                if a.target.kind != "product" || *a.share <= 0.0 {
                    continue;
                }
                let Some(id) = a.target.id.as_ref() else {
                    continue;
                };
                if out
                    .iter()
                    .any(|x| x.target.kind == "product" && x.target.id.as_deref() == Some(id))
                {
                    continue;
                }
                let Some(p) = s.products.iter().find(|p| &p.id == id) else {
                    continue;
                };
                out.push(item("product", id, load(p, duty) * focus(p, duty)));
            }
        }
        return out;
    }
    let chosen = o.scope.as_array();
    let ours = |p: &&Product| {
        chosen.is_none_or(|ids| ids.iter().any(|id| id == p.id.as_str()))
            && !(duty == "build" && p.frozen.is_some())
            && (matches!(duty, "build" | "product") || p.stage != "dev")
    };
    let all = s.products.iter().filter(ours);
    all.map(|p| item("product", &p.id, load(p, duty) * focus(p, duty)))
        .collect()
}
fn is_work(a: &Allocation) -> bool {
    matches!(a.target.kind.as_str(), "product" | "contract")
}

fn members<'a>(s: &'a GameState, t: &'a Team) -> impl Iterator<Item = (usize, &'a Person)> {
    let find = |id: &String| s.people.iter().position(|p| p.id == *id);
    let all = t.members.iter().filter_map(find);
    all.map(|i| (i, &s.people[i]))
}
fn team(s: &GameState, id: &str) -> Option<usize> {
    s.teams.iter().position(|t| t.id == id)
}
fn directed(s: &GameState, o: &Org) -> Option<usize> {
    let id = o.director.as_ref().filter(|d| !d.is_empty())?;
    s.people.iter().position(|p| p.id == *id)
}
/// Which teams (positions in the game's list) take each item: the biggest first, to whoever has the most room,
/// unless its owner is close enough.
fn plan(s: &GameState, o: &Org) -> Vec<(Item, Vec<usize>)> {
    if manual_products(o) {
        let mut out = Vec::new();
        for it in items(s, o) {
            let owners: Vec<usize> = o
                .teams
                .iter()
                .filter_map(|id| team(s, id))
                .filter(|at| {
                    s.teams[*at]
                        .alloc
                        .iter()
                        .any(|a| a.target == it.target && *a.share > 0.0)
                })
                .collect();
            if !owners.is_empty() {
                out.push((it, owners));
            }
        }
        return out;
    }
    struct Side {
        at: usize,
        cap: f64,
        load: f64,
        n: usize,
        most: usize,
    }
    let mut ids: Vec<usize> = o.teams.iter().filter_map(|id| team(s, id)).collect();
    if o.duty == "clients" {
        let chosen = client_teams(s);
        if !chosen.is_empty() {
            ids.retain(|t| chosen.contains(&s.teams[*t].id));
        }
    }
    let mut all = items(s, o);
    all.sort_by(|a, b| b.load.total_cmp(&a.load));
    if ids.is_empty() {
        return Vec::new();
    }
    let side = |at: usize| {
        let t = &s.teams[at];
        Side {
            at,
            cap: capacity(s, t),
            load: 0.0,
            n: 0,
            most: PER_PERSON.max(PER_PERSON * t.members.len()),
        }
    };
    let mut teams: Vec<Side> = ids.into_iter().map(side).collect();
    let near = if directed(s, o).is_some() { 1.1 } else { 1.2 };
    let mut out: Vec<(Item, Vec<usize>)> = Vec::with_capacity(all.len());
    for it in all {
        let ratio = |t: &Side| (t.load + it.load) / t.cap;
        let any = teams.iter().any(|t| t.n < t.most);
        let pool = || {
            let all = teams.iter().enumerate();
            all.filter(move |(_, t)| !any || t.n < t.most)
        };
        let best = pool().reduce(|a, b| if ratio(b.1) < ratio(a.1) { b } else { a });
        let Some((best, _)) = best else {
            break;
        };
        let owns = |t: &Side| {
            let on = |a: &Allocation| a.target == it.target && *a.share > 0.0;
            s.teams[t.at].alloc.iter().any(on)
        };
        let owner = teams.iter().position(owns);
        let owner = owner.filter(|k| !any || teams[*k].n < teams[*k].most);
        let stays = owner.filter(|k| ratio(&teams[*k]) <= ratio(&teams[best]) * near);
        let t = &mut teams[stays.unwrap_or(best)];
        t.load += it.load;
        t.n += 1;
        out.push((it, vec![t.at]));
    }
    // nobody idle: an empty team joins the item with the most load per owner
    for t in teams.iter().filter(|t| t.n == 0) {
        let each = |x: &(Item, Vec<usize>)| x.0.load / x.1.len() as f64;
        let busiest = out
            .iter()
            .enumerate()
            .reduce(|a, b| if each(b.1) > each(a.1) { b } else { a });
        if let Some(k) = busiest.map(|b| b.0) {
            out[k].1.push(t.at);
        }
    }
    out
}

/// How much work a team's people take: their number, weighed by their morale.
fn capacity(s: &GameState, t: &Team) -> f64 {
    let mood = |a, (_, p): (usize, &Person)| a + (*p.morale / 75.0).clamp(0.3, 1.15);
    members(s, t).fold(0.0, mood).max(0.3)
}
#[derive(Serialize)]
pub struct Page {
    orgs: Vec<OrgState>,
    leaderless: Vec<Leaderless>,
}
#[derive(Serialize)]
struct OrgState {
    id: String,
    work: Vec<Shared>,
    teams: Vec<TeamLoad>,
    directors: Vec<String>,
}
/// A product or a job, how much work it has and the teams on it.
#[derive(Serialize)]
struct Shared {
    target: ActivityTarget,
    load: f64,
    teams: Vec<String>,
}
#[derive(Serialize)]
struct TeamLoad {
    id: String,
    load: f64,
    /// work for each person, against the organization's average
    ratio: f64,
}
/// A team without a lead, and who could be it.
#[derive(Serialize)]
struct Leaderless {
    team: String,
    /// who says so
    by: Option<String>,
    pick: Option<String>,
    /// nobody is ready: the closest
    near: Option<String>,
    role: String,
    need: f64,
}
/// Organizations as the screens show them.
pub fn page(s: &GameState) -> Page {
    let of = |o: &Org| {
        let plan = plan(s, o);
        let mut work: Vec<Shared> = Vec::with_capacity(plan.len());
        let mut loads: Vec<(usize, f64)> = Vec::new();
        if !back_office(&o.duty) {
            loads.extend(
                o.teams
                    .iter()
                    .filter_map(|id| team(s, id))
                    .map(|t| (t, 0.0)),
            );
        }
        for (it, ts) in plan {
            for l in loads.iter_mut().filter(|l| ts.contains(&l.0)) {
                l.1 += it.load / ts.len() as f64;
            }
            work.push(Shared {
                target: it.target,
                load: it.load,
                teams: ts.into_iter().map(|t| s.teams[t].id.clone()).collect(),
            });
        }
        let cap = |t: usize| capacity(s, &s.teams[t]);
        let all = loads.iter().fold(0.0, |a, l| a + l.1);
        let room = loads.iter().fold(0.0, |a, l| a + cap(l.0));
        let usual = all / room.max(0.01);
        let one = |(t, load): (usize, f64)| TeamLoad {
            id: s.teams[t].id.clone(),
            load,
            ratio: if usual > 0.0 {
                load / cap(t) / usual
            } else {
                0.0
            },
        };
        OrgState {
            id: o.id.clone(),
            work,
            teams: loads.into_iter().map(one).collect(),
            directors: directors(s, &o.duty).map(|p| p.id.clone()).collect(),
        }
    };
    Page {
        orgs: s.orgs.iter().flatten().map(of).collect(),
        leaderless: s.teams.iter().filter_map(|t| leaderless(s, t)).collect(),
    }
}
/// [M120] A team of three or more without a lead: the best of those who can move to management now, or the closest.
fn leaderless(s: &GameState, t: &Team) -> Option<Leaderless> {
    let led = |p: &Person| {
        if is_founder(p) {
            p.leads == Some(true)
        } else {
            p.track == "mgr" && *p.level >= 3.0
        }
    };
    let hired = members(s, t).filter(|(_, p)| !is_founder(p)).count();
    if hired < 3 || members(s, t).any(|(_, p)| led(p)) {
        return None;
    }
    let mut org = s.orgs.iter().flatten();
    let by = org.find(|o| o.teams.contains(&t.id));
    let by = by.and_then(|o| directed(s, o)).or_else(|| {
        let ceo = |p: &Person| p.role == "ceo" && !is_founder(p);
        s.people.iter().position(ceo)
    });
    let staff = || {
        let all = members(s, t).map(|m| m.1);
        all.filter(|p| !is_founder(p) && p.track != "mgr" && p.role != "ceo")
    };
    let best = |all: &mut dyn Iterator<Item = &'_ Person>| -> Option<String> {
        let skill = |p: &Person| p.sk.iter().fold(0.0, |a: f64, v| a.max(**v));
        let mut top: Option<(f64, f64, String)> = None;
        for p in all {
            let (lead, main) = (*p.lead, skill(p));
            let better = |t: &(f64, f64, String)| lead > t.0 || (lead == t.0 && main > t.1);
            if top.as_ref().is_none_or(better) {
                top = Some((lead, main, p.id.clone()));
            }
        }
        top.map(|t| t.2)
    };
    let need = LEAD_BAR[3];
    let pick = best(&mut staff().filter(|p| *p.level >= 2.0 && *p.lead >= need));
    let near = if pick.is_none() {
        best(&mut staff())
    } else {
        None
    };
    let mut roles: Vec<(&str, usize)> = Vec::new();
    for p in staff() {
        match roles.iter_mut().find(|r| r.0 == p.role) {
            Some(r) => r.1 += 1,
            None => roles.push((&p.role, 1)),
        }
    }
    let role = roles
        .into_iter()
        .reduce(|a, b| if b.1 > a.1 { b } else { a });
    Some(Leaderless {
        team: t.id.clone(),
        by: by.map(|i| s.people[i].id.clone()),
        pick,
        near,
        role: role.map_or("backend", |r| r.0).to_owned(),
        need,
    })
}

/// What an organization looked like when its work was last shared out.
fn signature(s: &GameState, o: &Org) -> String {
    let id = |t: &ActivityTarget| format!("{}:{}", t.kind, t.id.as_deref().unwrap_or_default());
    let work: Vec<String> = items(s, o).iter().map(|i| id(&i.target)).collect();
    let size = |id: &String| {
        team(s, id)
            .map_or(0, |t| s.teams[t].members.len())
            .to_string()
    };
    let sizes: Vec<String> = o.teams.iter().map(size).collect();
    format!(
        "{}|{}|{}",
        o.teams.join(","),
        work.join(","),
        sizes.join(",")
    )
}
/// Shares out the work between the teams, in proportion to its load.
pub fn apply(s: &mut GameState, o: &mut Org) {
    let manual = manual_products(o);
    let plan = if manual { Vec::new() } else { plan(s, o) };
    for id in &o.teams {
        let Some(at) = team(s, id) else {
            continue;
        };
        let t = &mut s.teams[at];
        if !manual {
            let mine = || plan.iter().filter(|(_, ts)| ts.contains(&at));
            let total = mine().fold(0.0, |a, (i, _)| a + i.load);
            let total = if total == 0.0 { 1.0 } else { total };
            let (had, keep): (Vec<_>, Vec<_>) =
                std::mem::take(&mut t.alloc).into_iter().partition(is_work);
            let mut all: Vec<Allocation> = Vec::new();
            for (it, _) in mine() {
                let old = had.iter().find(|a| a.target == it.target).cloned();
                let mut a = old.unwrap_or_default();
                a.target = it.target.clone();
                a.share = Num((it.load / total).max(0.05));
                a.why.get_or_insert_with(|| format!("from {}", o.name));
                all.push(a);
            }
            // [#348] keep other work without pushing the team's shares above 100%
            all.extend(keep);
            let sum = all.iter().fold(0.0, |a, x| a + *x.share);
            if sum > 0.0 && (sum - 1.0).abs() > 1e-9 {
                for a in &mut all {
                    *a.share /= sum;
                }
            }
            t.alloc = all;
        }
        t.duties = Some(vec![o.duty.clone()]);
        if o.duty == "clients" {
            t.focus = Some("clients".into());
        } else {
            t.focus = None;
            t.scope = Some("chosen".into());
        }
        t.assign = None;
    }
    o.day = Some(s.day);
    o.sig = Some(signature(s, o));
    if o.director.as_ref().is_some_and(|d| !d.is_empty()) {
        rename(s, o);
    }
}

/// The first `n` UTF-16 units of a name.
pub fn clip(name: &str, n: usize) -> String {
    let mut used = 0;
    let fits = |c: &char| {
        used += c.len_utf16();
        used <= n
    };
    name.chars().take_while(fits).collect()
}
fn unnamed(name: &str) -> bool {
    let low = name.to_ascii_lowercase();
    let rest = ["team", "new team", "squad"]
        .iter()
        .find_map(|p| low.strip_prefix(p));
    rest.is_some_and(|r| !r.starts_with(|c: char| c.is_ascii_alphanumeric() || c == '_'))
}
/// A director calls the teams after what they work on.
fn rename(s: &mut GameState, o: &Org) {
    let kind = match o.duty.as_str() {
        "build" => "squad",
        "ops" => "platform",
        "sre" => "SRE",
        "clients" => "client delivery",
        d => d,
    };
    let outside = s.teams.iter().filter(|t| !o.teams.contains(&t.id));
    let mut used: HashSet<String> = outside.map(|t| t.name.clone()).collect();
    let mut done = Vec::new();
    for (n, id) in o.teams.iter().enumerate() {
        let Some(at) = team(s, id).filter(|t| s.teams[*t].user_named != Some(true)) else {
            continue;
        };
        let t = &s.teams[at];
        let on = t.alloc.iter().filter(|a| a.target.kind == "product");
        let name = |a: &Allocation| {
            let p = s
                .products
                .iter()
                .find(|p| Some(&p.id) == a.target.id.as_ref())?;
            (!p.name.is_empty()).then_some(p.name.as_str())
        };
        let names: Vec<&str> = on.filter_map(name).collect();
        let base = match names.as_slice() {
            _ if back_office(&o.duty) && unnamed(&t.name) => format!("{} {}", o.name, n + 1),
            _ if back_office(&o.duty) => t.name.clone(),
            _ if o.duty == "clients" => "Client delivery".into(),
            [] => format!("{} reserve", o.name),
            [a] => format!("{a} {kind}"),
            [a, b] => format!("{a} & {b} {kind}"),
            [a, rest @ ..] => format!("{a} +{} {kind}", rest.len()),
        };
        let base = clip(&base, 30);
        let mut new = base.clone();
        let mut k = 2;
        while used.contains(&new) {
            new = format!("{} {k}", clip(&base, 27));
            k += 1;
        }
        used.insert(new.clone());
        if t.name != new {
            done.push(format!("{} → {new}", t.name));
            s.teams[at].name = new;
        }
    }
    if done.is_empty() {
        return;
    }
    let head = msg(
        "{{name}}: teams renamed after their work",
        &[("name", o.name.as_str().into())],
    );
    let body = msg(
        "{{v0}}. Rename one yourself and it keeps your name.",
        &[("v0", done.join(", ").into())],
    );
    feed(s, "", head, body, None, None);
}

/// Who could direct an organization: its managers, or a hired CEO.
pub fn directors<'a>(s: &'a GameState, duty: &str) -> impl Iterator<Item = &'a Person> {
    let from: &'static [&'static str] = match duty {
        "build" => &["eng", "qa", "design"],
        "product" => &["product"],
        "support" => &["support"],
        "growth" => &["marketing", "sales"],
        "ops" | "sre" => &["ops", "eng"],
        "security" => &["security", "eng"],
        "clients" => &["eng", "sales"],
        "finance" => &["finance"],
        "people" => &["people"],
        _ => &["legal"],
    };
    s.people.iter().filter(move |p| {
        let manager = p.track == "mgr" && *p.level >= 4.0;
        !is_founder(p) && (p.role == "ceo" || (manager && from.contains(&department(&p.role))))
    })
}
fn fits(o: &Org, t: &Team) -> bool {
    let clients = t.focus.as_deref() == Some("clients");
    if o.duty == "clients" {
        return clients;
    }
    let first = t.duties.as_ref().and_then(|d| d.first());
    !clients && first.map_or("build", |d| d) == o.duty
}
fn owned(t: &Team) -> bool {
    t.sub.as_ref().is_some_and(|x| !x.is_empty())
}
fn named(s: &GameState, o: &Org, or: &str) -> Value {
    let first = |i: usize| first_word(&s.people[i].name).into();
    directed(s, o).map_or_else(|| msg(or, &[]).into(), first)
}

pub fn orgs(s: &mut GameState) {
    let Some(mut all) = s.orgs.take() else {
        return;
    };
    if *s.day % 7.0 == 0.0 {
        adopt(s, &mut all);
    }
    for i in 0..all.len() {
        let kept = |id: &String| team(s, id).is_some_and(|t| !owned(&s.teams[t]));
        let teams = std::mem::take(&mut all[i].teams);
        all[i].teams = teams.into_iter().filter(kept).collect();
        if directed(s, &all[i]).is_none() {
            all[i].director = None;
            if all[i].teams.len() >= 2 && *s.day % 7.0 == 0.0 {
                appoint(s, &mut all, i);
            }
        }
        let o = &mut all[i];
        let since = |d: Option<Num>| *s.day - d.map_or(-999.0, |d| d.0);
        let every = if o.director.is_some() { 7.0 } else { 30.0 };
        if since(o.day) >= every || o.sig.as_ref() != Some(&signature(s, o)) {
            apply(s, o);
        }
        if o.director.is_some() && *s.day - o.moved.map_or(-999.0, |d| d.0) >= 30.0 {
            o.moved = Some(s.day);
            move_people(s, o);
        }
    }
    s.orgs = Some(all);
}
/// [M120] A director takes in teams left outside any organization.
fn adopt(s: &mut GameState, all: &mut [Org]) {
    for at in 0..s.teams.len() {
        let t = &s.teams[at];
        let out = owned(t) || t.no_org == Some(true) || t.members.is_empty();
        if out || all.iter().any(|o| o.teams.contains(&t.id)) {
            continue;
        }
        let led = |o: &&mut Org| o.director.as_ref().is_some_and(|d| !d.is_empty());
        let Some(o) = all.iter_mut().filter(led).find(|o| fits(o, t)) else {
            continue;
        };
        o.teams.push(t.id.clone());
        apply(s, o);
        let head = msg(
            "{{v0}} brought {{name}} into {{v2}}",
            &[
                ("v0", named(s, o, "The director")),
                ("name", team_name(&s.teams[at])),
                ("v2", o.name.as_str().into()),
            ],
        );
        let body = msg(
            "It was outside any organization. {{name}} now shares its work with the other teams. To keep a team out, remove it from the organization in Team → Organization.",
            &[("name", o.name.as_str().into())],
        );
        feed(s, "", head, body, None, None);
    }
}
/// [M120] No director: the best free candidate takes it, a specialist manager before the CEO.
fn candidate<'a>(s: &'a GameState, all: &[Org], i: usize) -> Option<&'a Person> {
    let busy = |p: &&Person| all.iter().any(|o| o.director.as_ref() == Some(&p.id));
    let free = directors(s, &all[i].duty).filter(|p| !busy(p));
    let better = |a: &Person, b: &Person| {
        let (x, y) = (a.role == "ceo", b.role == "ceo");
        if x == y { *a.lead > *b.lead } else { y }
    };
    free.reduce(|a, b| if better(b, a) { b } else { a })
}
fn appoint(s: &mut GameState, all: &mut [Org], i: usize) {
    let Some((id, name)) = candidate(s, all, i).map(|p| (p.id.clone(), p.name.clone())) else {
        return;
    };
    all[i].director = Some(id);
    let head = msg(
        "{{name}} now directs {{v1}}",
        &[("name", name.into()), ("v1", all[i].name.as_str().into())],
    );
    let body = msg(
        "They share out the work weekly, move people where it's needed monthly and name the teams. Change it in Team → Organization.",
        &[],
    );
    feed(s, "good", head, body, None, None);
}

/// How many people each team should have: two each, and the rest by its share of the work.
fn fair(loads: &[f64], people: usize) -> Option<Vec<i64>> {
    let all = loads.iter().fold(0.0, |a, x| a + x);
    let free = people as f64 - 2.0 * loads.len() as f64;
    if all <= 0.0 || free <= 0.0 {
        return None;
    }
    let raw: Vec<f64> = loads.iter().map(|l| (l / all) * free).collect();
    let mut out: Vec<i64> = raw.iter().map(|x| 2 + x.floor() as i64).collect();
    let mut rest: Vec<(f64, usize)> = raw.iter().map(|x| x - x.floor()).zip(0..).collect();
    rest.sort_by(|a, b| b.0.total_cmp(&a.0));
    let missing = (people as i64 - out.iter().sum::<i64>()).max(0) as usize;
    for (_, i) in rest.into_iter().take(missing) {
        out[i] += 1;
    }
    Some(out)
}
/// The director's monthly move: from the team with too many people to the one that lacks them.
pub fn move_people(s: &mut GameState, o: &mut Org) {
    let teams = o.teams.iter().filter_map(|id| team(s, id));
    let teams: Vec<usize> = teams.filter(|t| !s.teams[*t].members.is_empty()).collect();
    if teams.len() < 2 {
        return;
    }
    let plan = plan(s, o);
    let load = |t: &usize| {
        let mine = plan.iter().filter(|(_, ts)| ts.contains(t));
        mine.fold(0.0, |a, (i, ts)| a + i.load / ts.len() as f64)
    };
    let loads: Vec<f64> = if back_office(&o.duty) {
        vec![1.0; teams.len()]
    } else {
        teams.iter().map(load).collect()
    };
    let people = teams.iter().map(|t| s.teams[*t].members.len()).sum();
    let Some(fair) = fair(&loads, people) else {
        return;
    };
    let lead = directed(s, o).map_or(0.0, |i| *s.people[i].lead);
    let moves = 1 + usize::from(lead >= 50.0) + usize::from(lead >= 80.0);
    let by = directed(s, o).map_or("the director".into(), |i| s.people[i].name.clone());
    let mut out = Vec::new();
    for _ in 0..moves {
        let gap = |k: usize| s.teams[teams[k]].members.len() as i64 - fair[k];
        let all = 0..teams.len();
        let from = all
            .clone()
            .reduce(|a, b| if gap(b) > gap(a) { b } else { a });
        let to = all.reduce(|a, b| if gap(b) < gap(a) { b } else { a });
        let (Some(from), Some(to)) = (from, to) else {
            break;
        };
        if gap(from) <= 0 || gap(to) >= 0 {
            break;
        }
        let (lo, hi) = (teams[from], teams[to]);
        let Some(i) = mover(s, lo, hi) else {
            break;
        };
        let id = s.people[i].id.clone();
        s.teams[lo].members.retain(|m| *m != id);
        s.teams[hi].members.push(id);
        s.people[i].team_day = Some(s.day);
        let (a, b) = (s.teams[hi].name.clone(), &s.teams[lo].name);
        let text = format!("Moved to {a} from {b} by {by}");
        log_career(s, i, "team", text, None);
        out.push(format!("{} → {a}", s.people[i].name));
        s.teams[hi].assign = None;
        s.teams[lo].assign = None;
    }
    if out.is_empty() {
        return;
    }
    apply(s, o);
    let head = msg(
        "{{name}}: {{v1}} moved people where the work is",
        &[
            ("name", o.name.as_str().into()),
            ("v1", named(s, o, "the director")),
        ],
    );
    let body = msg(
        "{{v0}}. Each team's headcount follows its share of the work.",
        &[("v0", out.join(", ").into())],
    );
    feed(s, "", head, body, None, None);
}
/// Who'd do most of the other team's open work, among those who haven't just moved.
fn mover(s: &GameState, from: usize, to: usize) -> Option<usize> {
    let mut kinds: Vec<(&str, f64)> = Vec::new();
    for a in s.teams[to]
        .alloc
        .iter()
        .filter(|a| a.target.kind == "product")
    {
        let p = s
            .products
            .iter()
            .find(|p| Some(&p.id) == a.target.id.as_ref());
        let open = p.into_iter().flat_map(|p| p.tasks.iter().flatten());
        for x in open.filter(|x| *x.done < *x.total) {
            let n = *x.total - *x.done;
            match kinds.iter_mut().find(|k| k.0 == x.kind) {
                Some(k) => k.1 += n,
                None => kinds.push((&x.kind, n)),
            }
        }
    }
    let fit = |p: &Person| {
        let role = role_of(&p.role);
        kinds
            .iter()
            .fold(0.0, |a, (k, n)| a + n * pace_on(p, role, k))
    };
    let free = members(s, &s.teams[from]).filter(|(_, p)| {
        let settled = *s.day - p.team_day.map_or(-999.0, |d| d.0) >= 60.0;
        !is_founder(p) && p.track != "mgr" && settled
    });
    let all = free.map(|(i, p)| (i, fit(p), *p.morale));
    let best = all.reduce(|a, b| {
        if b.1 > a.1 || (b.1 == a.1 && b.2 > a.2) {
            b
        } else {
            a
        }
    });
    best.map(|b| b.0)
}

/// Organizations by hand, one for each kind of work.
const PRESETS: [(&str, &str); 11] = [
    ("build", "Engineering"),
    ("product", "Product"),
    ("support", "Support"),
    ("growth", "Growth"),
    ("ops", "Platform"),
    ("security", "Security"),
    ("sre", "SRE"),
    ("clients", "Client work"),
    ("finance", "Finance"),
    ("people", "People Ops"),
    ("legal", "Legal"),
];
/// Changes one organization and shares out its work again if asked to.
fn change(s: &mut GameState, id: &str, split: bool, how: impl FnOnce(&mut Org)) {
    let Some(mut all) = s.orgs.take() else { return };
    if let Some(o) = all.iter_mut().find(|o| o.id == id) {
        how(o);
        if split {
            apply(s, o);
        }
    }
    s.orgs = Some(all);
}
pub fn create(s: &mut GameState, duty: &str) -> Reply {
    if s.orgs.iter().flatten().any(|o| o.duty == duty) {
        return Some(msg("There's already an organization for that.", &[]));
    }
    let name = PRESETS.iter().find(|x| x.0 == duty);
    let o = Org {
        id: s.uid("org"),
        name: name.map_or("Organization", |x| x.1).into(),
        duty: duty.to_owned(),
        scope: "all".into(),
        manual_products: Some(true),
        ..Org::default()
    };
    s.orgs.get_or_insert_default().push(o);
    None
}
pub fn delete(s: &mut GameState, id: &str) -> Reply {
    s.orgs.get_or_insert_default().retain(|o| o.id != id);
    None
}
/// Puts a team in an organization or takes it out: by hand, so directors leave it alone.
pub fn put(s: &mut GameState, id: &str, team: &str, on: bool) -> Reply {
    let t = s.teams.iter().position(|t| t.id == team)?;
    let all = s.orgs.as_mut()?;
    all.iter().find(|o| o.id == id)?;
    for o in all {
        o.teams.retain(|x| x != team);
    }
    s.teams[t].no_org = (!on).then_some(true);
    if on {
        change(s, id, true, |o| o.teams.push(team.to_owned()));
    }
    None
}
pub fn set_scope(s: &mut GameState, id: &str, scope: Json) -> Reply {
    change(s, id, true, |o| o.scope = scope);
    None
}
pub fn set_manual(s: &mut GameState, id: &str, manual: bool) -> Reply {
    change(s, id, true, |o| o.manual_products = Some(manual));
    None
}
pub fn set_director(s: &mut GameState, id: &str, who: Option<String>) -> Reply {
    let who = who.filter(|w| !w.is_empty());
    change(s, id, false, |o| o.director = who);
    None
}
pub fn balance(s: &mut GameState, id: &str) -> Reply {
    change(s, id, true, |_| {});
    None
}
/// An organization for each kind of work that has teams, with a director if someone can.
pub fn set_up(s: &mut GameState) -> Reply {
    let mut made: Vec<String> = Vec::new();
    for (duty, _) in PRESETS {
        let like = Org {
            duty: duty.into(),
            ..Org::default()
        };
        let mut teams: Vec<usize> = Vec::new();
        for (at, t) in s.teams.iter().enumerate() {
            let taken = s.orgs.iter().flatten().any(|o| o.teams.contains(&t.id));
            if !taken && !t.members.is_empty() && !owned(t) && fits(&like, t) {
                teams.push(at);
            }
        }
        if teams.is_empty() {
            continue;
        }
        create(s, duty);
        let Some(mut all) = s.orgs.take() else {
            continue;
        };
        if let Some(i) = all.iter().position(|o| o.duty == duty) {
            let ids = teams.iter().map(|t| s.teams[*t].id.clone());
            all[i].teams.extend(ids);
            if all[i].director.as_ref().is_none_or(|d| d.is_empty()) {
                all[i].director = candidate(s, &all, i).map(|p| p.id.clone());
            }
            apply(s, &mut all[i]);
            let by = directed(s, &all[i]);
            let by = by.map_or(String::new(), |i| {
                format!(" (director {})", s.people[i].name)
            });
            let names: Vec<&str> = teams.iter().map(|t| s.teams[*t].name.as_str()).collect();
            made.push(format!("{}: {}{by}", all[i].name, names.join(", ")));
        }
        s.orgs = Some(all);
    }
    if made.is_empty() {
        return Some(msg("No teams left to group.", &[]));
    }
    let body = msg(
        "{{v0}}. Each splits its work among its teams by workload; you no longer add products to these teams by hand.",
        &[("v0", made.join(". ").into())],
    );
    let head = msg("Organizations set up", &[]);
    feed(s, "good", head, body, None, None);
    None
}
/// [M120] A new team joins the organization of the team it comes from, or the one for its work. Returns its name.
pub fn adopt_team(s: &mut GameState, at: usize, src: Option<usize>) -> Option<String> {
    let t = &s.teams[at];
    let all = s.orgs.as_ref()?;
    if all.iter().any(|o| o.teams.contains(&t.id)) {
        return None;
    }
    let suits = |o: &&Org| !owned(t) && fits(o, t);
    let from = src.map(|i| &s.teams[i].id);
    let same = from.and_then(|id| all.iter().find(|o| o.teams.contains(id)));
    let same = same.filter(|o| suits(o));
    let o = same.or_else(|| all.iter().find(suits))?;
    let (id, name, team) = (o.id.clone(), o.name.clone(), t.id.clone());
    change(s, &id, true, |o| o.teams.push(team));
    Some(name)
}
