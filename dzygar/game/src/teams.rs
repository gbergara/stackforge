//! Changing what a team does: its duties, its products, new teams.
use crate::actions::Reply;
use crate::careers::log_career;
use crate::crew::{Crew, is_c_level, is_founder};
use crate::deals::COLORS;
use crate::feed::{FeedText, Value, feed, msg};
use crate::hiring::team_name;
use crate::js::{round, text};
use crate::json::Num;
use crate::needs::{duty_of, team_for};
use crate::orgs;
use crate::posting::c_level_post;
use crate::split::{
    Places, all_products, back_office, builds_only, by_workload, covers, duties, follow_products,
    give_share, is_project, key,
};
use crate::state::{ActivityTarget, Allocation, FeedMessage, GameState, Team};

fn is_product(a: &Allocation, id: &str) -> bool {
    a.target.kind == "product" && a.target.id.as_deref() == Some(id)
}
fn part(kind: &str, id: Option<&str>, share: f64) -> Allocation {
    Allocation {
        target: ActivityTarget {
            kind: kind.into(),
            id: id.map(str::to_owned),
        },
        share: Num(share),
        ..Allocation::default()
    }
}
/// Scales a team's shares to a whole; `false` when it has no time for anything.
fn whole(alloc: &mut [Allocation]) -> bool {
    let total = alloc.iter().fold(0.0, |a, x| a + *x.share);
    if total <= 0.0 {
        return false;
    }
    for a in alloc {
        *a.share /= total;
    }
    true
}
fn find(s: &GameState, id: &str) -> Option<usize> {
    s.teams.iter().position(|t| t.id == id)
}
fn in_org(s: &GameState, id: &str) -> bool {
    let has = |o: &crate::state::Org| o.teams.iter().any(|t| t == id);
    s.orgs.iter().flatten().any(has)
}

/// A new product gets an equal part of the team's time.
fn add_product(t: &mut Team, id: &str, why: Option<&str>) {
    let n = t.alloc.len() as f64;
    let busy = whole(&mut t.alloc);
    let share = if busy { 1.0 / (n + 1.0) } else { 1.0 };
    for a in &mut t.alloc {
        a.share = Num(if busy {
            (*a.share * n) / (n + 1.0)
        } else {
            0.0
        });
    }
    let mut a = part("product", Some(id), share);
    a.why = why.map(str::to_owned);
    t.alloc.push(a);
}
/// [M118] A team hiring for a product works on it, unless it already covers it.
pub fn works_on(s: &mut GameState, team: &str, product: Option<&str>) {
    let Some(id) = product.filter(|id| s.products.iter().any(|p| p.id == *id)) else {
        return;
    };
    let Some(t) = find(s, team) else { return };
    let x = &s.teams[t];
    let covered = all_products(x)
        || in_org(s, team)
        || x.focus.as_deref() == Some("clients")
        || x.alloc.iter().any(|a| is_product(a, id));
    if !covered {
        add_product(&mut s.teams[t], id, Some("hiring for it"));
    }
}

pub fn split_again(s: &mut GameState, t: usize) {
    if s.teams[t].manual != Some(true) {
        let (mut crew, at) = (Crew::new(s), Places::new(s));
        by_workload(s, &mut crew, &at, t);
    }
}
/// The team works for clients and drops its products.
fn for_clients(s: &mut GameState, t: usize) {
    let x = &mut s.teams[t];
    x.focus = Some("clients".into());
    x.alloc.retain(|a| a.target.kind != "product");
    if !x.alloc.iter().any(|a| a.target.kind == "bizdev") {
        let share = if x.alloc.is_empty() { 1.0 } else { 0.0 };
        x.alloc.push(part("bizdev", None, share));
    }
    whole(&mut x.alloc);
    give_share(&mut x.alloc);
    split_again(s, t);
}
fn duty_label(d: &str) -> &str {
    match d {
        "build" => "build",
        "product" => "product",
        "support" => "support",
        "growth" => "sales & marketing",
        "ops" => "ops",
        "security" => "security",
        "sre" => "sre",
        "clients" => "client work",
        "finance" => "finance",
        "people" => "people (hr)",
        "legal" => "legal",
        _ => d,
    }
}
/// What a team is responsible for.
pub fn set_duties(
    s: &mut GameState,
    id: &str,
    wanted: &[String],
    scope: Option<&str>,
) -> Option<FeedMessage> {
    let t = find(s, id)?;
    let mut once: Vec<String> = Vec::new();
    for d in wanted {
        if !once.contains(d) {
            once.push(d.clone());
        }
    }
    let new = (!once.is_empty()).then_some(once);
    let own = !in_org(s, id);
    let x = &mut s.teams[t];
    x.duties = new.clone();
    if scope.is_some() && own {
        x.scope = scope.map(str::to_owned);
    }
    let clients = duties(x).iter().any(|d| d == "clients");
    if !clients && !covers(x, "build") {
        x.mobile_only = None;
    }
    let was = x.focus.as_deref() == Some("clients");
    if clients && !was {
        for_clients(s, t);
        s.teams[t].duties = new;
    } else if !clients && was {
        x.focus = None;
    }
    let crew = Crew::new(s);
    follow_products(s, &crew, t);
    let x = &mut s.teams[t];
    if back_office(x) {
        x.alloc.clear();
    } else if x.alloc.is_empty() {
        x.alloc.push(part("bizdev", None, 1.0));
    }
    give_share(&mut x.alloc);
    split_again(s, t);
    let x = &s.teams[t];
    let all: Vec<&str> = duties(x).iter().map(|d| duty_label(d)).collect();
    let what: Value = if all.is_empty() {
        msg("everything", &[]).into()
    } else {
        all.join(", ").into()
    };
    let every: Value = if all_products(x) {
        msg(", on every product", &[]).into()
    } else {
        "".into()
    };
    Some(msg(
        "{{name}}: {{what}}{{all}}.",
        &[
            ("name", x.name.clone().into()),
            ("what", what),
            ("all", every),
        ],
    ))
}

/// Teams that only build leave a frozen product for their other work, or for the one with fewest people.
pub fn release_frozen(s: &mut GameState, p: usize) -> Value {
    let id = s.products[p].id.clone();
    s.products[p].thaw_teams = Some(Vec::new());
    let crew = Crew::new(s);
    let mut out: Vec<FeedMessage> = Vec::new();
    for t in 0..s.teams.len() {
        let on = s.teams[t].alloc.iter().position(|a| is_product(a, &id));
        let Some(i) = on.filter(|_| builds_only(s, &crew, &s.teams[t])) else {
            continue;
        };
        let x = &mut s.teams[t];
        x.alloc.remove(i);
        let left = s.products[p].thaw_teams.get_or_insert_default();
        left.push(x.id.clone());
        let name = ("v0", x.name.clone().into());
        if whole(&mut x.alloc) {
            out.push(msg("{{v0}} drops it", &[name]));
            continue;
        }
        let people = |id: &str| -> usize {
            let on = |t: &&Team| t.alloc.iter().any(|a| is_product(a, id));
            s.teams.iter().filter(on).map(|t| t.members.len()).sum()
        };
        let others = s.products.iter();
        let others = others.filter(|x| x.id != id && x.frozen.is_none());
        let next = others.min_by_key(|x| people(&x.id));
        let Some(next) = next.map(|x| (x.id.clone(), x.name.clone())) else {
            out.push(msg("{{v0}} has nothing left to build", &[name]));
            continue;
        };
        s.teams[t].alloc = vec![part("product", Some(&next.0), 1.0)];
        out.push(msg(
            "{{v0}} moves to {{v1}}",
            &[name, ("v1", next.1.into())],
        ));
    }
    let all = crate::feed::join("{{a}}; {{b}}", out);
    all.map_or_else(
        || "".into(),
        |all| msg(" {{all}}.", &[("all", all.into())]).into(),
    )
}
/// The teams that left a frozen product take it up again.
pub fn thaw(s: &mut GameState, p: usize) -> Option<FeedMessage> {
    let id = s.products[p].id.clone();
    let mut back: Vec<String> = Vec::new();
    for team in s.products[p].thaw_teams.take().into_iter().flatten() {
        let Some(t) = find(s, &team) else { continue };
        let x = &mut s.teams[t];
        if !x.alloc.iter().any(|a| is_product(a, &id)) {
            add_product(x, &id, None);
            back.push(x.name.clone());
        }
    }
    let one = if back.len() == 1 { "s" } else { "" };
    let names = ("v0", back.join(", ").into());
    (!back.is_empty()).then(|| {
        msg(
            " {{v0}} pick{{v1}} it up again.",
            &[names, ("v1", one.into())],
        )
    })
}

/// [M118] A team with these duties, and a product to work on.
pub fn new_team(s: &mut GameState, name: &str, wanted: &[String], product: Option<&str>) {
    let has = |d: &str| wanted.iter().any(|x| x == d);
    let product = product.filter(|p| !p.is_empty());
    let mut t = Team {
        id: s.uid("tm"),
        name: name.to_owned(),
        color: COLORS[s.teams.len() % COLORS.len()].into(),
        alloc: product
            .map(|p| part("product", Some(p), 1.0))
            .into_iter()
            .collect(),
        duties: Some(wanted.to_vec()),
        ..Team::default()
    };
    if has("clients") {
        t.focus = Some("clients".into());
    } else if !has("build") {
        t.scope = Some("all".into());
    }
    let id = t.id.clone();
    s.teams.push(t);
    if let Some(mut all) = s.orgs.take() {
        if let Some(o) = all.iter_mut().find(|o| has(&o.duty)) {
            o.teams.push(id);
            orgs::apply(s, o);
        }
        s.orgs = Some(all);
    }
    let moved = jobs_home(s) as f64;
    let name = team_name(&Team {
        name: name.to_owned(),
        ..Team::default()
    });
    let moved: Value = if moved > 0.0 {
        let more = if moved == 1.0 { "" } else { "s" };
        msg(
            " {{moved}} open position{{v1}} moved to it.",
            &[("moved", moved.into()), ("v1", more.into())],
        )
        .into()
    } else {
        "".into()
    };
    let head = msg("New team: {{name}}", &[("name", name)]);
    let body = msg(
        "It's empty: new hires for its work go there, or move people in (Team → Teams).{{v0}}",
        &[("v0", moved)],
    );
    feed(s, "", head, body, None, None);
}
/// [M118] Open positions in a team that doesn't do that kind of work move to one that does.
pub fn jobs_home(s: &mut GameState) -> usize {
    let mut n = 0;
    for i in 0..s.jobs.len() {
        if c_level_post(&s.jobs[i]) {
            s.jobs[i].team.clear();
            continue;
        }
        let role = s.jobs[i].role.clone();
        let duty = duty_of(&role);
        let does = |t: &Team| duties(t).iter().any(|d| d == duty);
        let t = find(s, &s.jobs[i].team).map(|t| &s.teams[t]);
        let stays = t.is_some_and(|t| {
            let clients = t.focus.as_deref() == Some("clients");
            let general = duties(t).is_empty() && !clients;
            does(t)
                || (clients && matches!(duty, "build" | "growth"))
                || (general && (duty == "build" || !s.teams.iter().any(does)))
        });
        if stays {
            continue;
        }
        let mut work = t.into_iter().flat_map(|t| &t.alloc);
        let product = work.find(|a| a.target.kind == "product");
        let product = product.and_then(|a| a.target.id.clone());
        let to = team_for(s, &role, product.as_deref(), false);
        let fits = find(s, &to).is_some_and(|t| does(&s.teams[t]));
        if fits && to != s.jobs[i].team {
            s.jobs[i].team = to;
            s.jobs[i].brief = None;
            n += 1;
        }
    }
    n
}

/// What a team's name says it does.
fn named_duties(name: &str) -> Vec<String> {
    let n = name.to_lowercase();
    let is = |re: &str| regex_lite::Regex::new(re).is_ok_and(|r| r.is_match(&n));
    let mut out: Vec<String> = Vec::new();
    for (duty, re) in [
        ("support", "support|help ?desk|customer|success"),
        ("product", "product (discovery|management)|discovery"),
        (
            "growth",
            "sales|marketing|growth|gtm|go.to.market|commercial|brand",
        ),
        ("ops", r"\bops\b|devops|infra|operations"),
        ("sre", r"\bsre\b|reliability"),
        ("security", "security|infosec|cyber"),
        ("clients", "agency|client|consult|services"),
        ("finance", "financ|account|book|treasury|admin"),
        ("people", r"\bhr\b|people|recruit|talent|human"),
        ("legal", "legal|counsel|compliance"),
        (
            "build",
            r"engineer|\bdev|product|build|core|platform|app|mobile|web|tech",
        ),
    ] {
        let runs = duty == "build" && out.iter().any(|d| d == "ops");
        if !runs && is(re) {
            out.push(duty.into());
        }
    }
    out
}
pub fn create(s: &mut GameState, name: &str) -> Reply {
    let name = match name.trim() {
        "" => "New team",
        n => n,
    };
    let t = Team {
        id: s.uid("tm"),
        name: name.to_owned(),
        color: COLORS[s.teams.len() % COLORS.len()].into(),
        ..Team::default()
    };
    let id = t.id.clone();
    s.teams.push(t);
    let duties = named_duties(name);
    if duties.is_empty() || duties == ["build"] {
        return None;
    }
    set_duties(s, &id, &duties, None);
    let labels: Vec<&str> = duties.iter().map(|d| duty_label(d)).collect();
    Some(msg(
        "{{name}} is responsible for {{v1}}. Change it on the team's card.",
        &[("name", name.into()), ("v1", labels.join(", ").into())],
    ))
}
pub fn rename(s: &mut GameState, id: &str, name: &str) -> Reply {
    let t = find(s, id).filter(|_| !name.trim().is_empty())?;
    s.teams[t].name = orgs::clip(name.trim(), 30);
    s.teams[t].user_named = Some(true);
    None
}
/// Its people stay employed with no team.
pub fn delete(s: &mut GameState, id: &str) -> Reply {
    let t = find(s, id)?;
    if let Some(sub) = s.teams[t].sub.as_ref().filter(|x| !x.is_empty()) {
        let x = s.subs.iter().flatten().find(|x| x.id == *sub);
        let last = s.teams.iter().filter(|t| t.sub.as_ref() == Some(sub));
        if let (Some(x), true) = (x, last.count() <= 1) {
            return Some(msg(
                "{{name}} needs at least one team: close the subsidiary instead.",
                &[("name", x.name.as_str().into())],
            ));
        }
    }
    s.teams.remove(t);
    // open roles go to the first team left; with none they wait unassigned
    let first = s.teams.first().map_or(String::new(), |t| t.id.clone());
    for j in s.jobs.iter_mut().filter(|j| j.team == id) {
        j.team = first.clone();
    }
    for o in s.orgs.iter_mut().flatten() {
        o.teams.retain(|x| x != id);
    }
    let chosen = s.client_policy.as_mut().and_then(|p| p.teams.as_mut());
    if let Some(all) = chosen {
        all.retain(|x| x != id);
    }
    None
}
pub fn move_member(s: &mut GameState, who: &str, to: &str) -> Reply {
    let i = s.people.iter().position(|p| p.id == who);
    if let Some(p) = i
        .map(|i| &s.people[i])
        .filter(|p| !to.is_empty() && is_c_level(p))
    {
        return Some(msg(
            "{{name}} is a C-level: they lead a department from the leadership team, not from inside a team.",
            &[("name", p.name.as_str().into())],
        ));
    }
    let was = s
        .teams
        .iter()
        .position(|t| t.members.iter().any(|m| m == who));
    let t = find(s, to);
    let sub = t.and_then(|t| s.teams[t].sub.as_ref());
    if sub.is_some_and(|x| !x.is_empty()) && i.is_some_and(|i| is_founder(&s.people[i])) {
        return Some(msg("You stay in the parent company.", &[]));
    }
    for t in &mut s.teams {
        t.members.retain(|m| m != who);
    }
    let t = t?;
    s.teams[t].members.push(who.to_owned());
    if let Some(i) = i.filter(|_| was != Some(t)) {
        let from = was.map_or(String::new(), |w| format!(" from {}", s.teams[w].name));
        let note = format!("Moved to {}{from}", s.teams[t].name);
        log_career(s, i, "team", note, None);
    }
    let manager = i.is_some_and(|i| crate::leadership::is_manager(&s.people[i]));
    if was != Some(t) && manager {
        crate::leadership::warn_extra_managers(s, t);
    }
    None
}
fn on_jobs(a: &Allocation) -> bool {
    a.target.kind == "contract"
}
/// [#220] The part of a client team's time its jobs share.
pub fn job_share(s: &mut GameState, id: &str, v: f64) -> Reply {
    let t = find(s, id)?;
    let v = v.clamp(0.05, 1.0);
    let t = &mut s.teams[t];
    t.job_share = Some(Num(v));
    let sum = |jobs: bool| {
        let all = t.alloc.iter().filter(|a| on_jobs(a) == jobs);
        all.fold((0.0, 0.0), |a, x| (a.0 + 1.0, a.1 + *x.share))
    };
    let ((n, jobs), (m, other)) = (sum(true), sum(false));
    if n == 0.0 {
        return None;
    }
    for a in &mut t.alloc {
        let (count, total, part) = if on_jobs(a) {
            (n, jobs, if m > 0.0 { v } else { 1.0 })
        } else {
            (m, other, 1.0 - v)
        };
        a.share = Num(if total <= 0.0 {
            part / count
        } else if on_jobs(a) && m == 0.0 {
            *a.share / total
        } else {
            (*a.share / total) * part
        });
    }
    None
}
/// Finance and people teams don't build products or work for clients.
pub fn office(s: &GameState, id: &str) -> Reply {
    let t = s.teams.iter().find(|t| t.id == id && back_office(t))?;
    Some(msg(
        "{{name}} is a back-office team. Give this work to a product or client team.",
        &[("name", t.name.clone().into())],
    ))
}
/// What the player gives a team to do.
pub fn set_work(s: &mut GameState, id: &str, work: Vec<Allocation>) -> Reply {
    let t = find(s, id)?;
    let office = office(s, id);
    if !work.is_empty() && office.is_some() {
        return office;
    }
    let t = &mut s.teams[t];
    let products = |all: &[Allocation]| all.iter().filter(|a| a.target.kind == "product").count();
    let most = 2 * t.members.len().max(1);
    let (now, new) = (products(&t.alloc), products(&work));
    if !all_products(t) && new > most && new > now {
        return Some(msg(
            "{{v0}} can look after at most {{mx}} products: 2 per person. Hire more people into it to take more.",
            &[("v0", t.name.as_str().into()), ("mx", (most as f64).into())],
        ));
    }
    let manual = t.manual == Some(true);
    t.alloc = work;
    t.alloc.retain(|a| *a.share > 0.001 || !manual);
    if manual {
        let total = t.alloc.iter().fold(0.0, |a, x| a + *x.share);
        let jobs = t.alloc.iter().filter(|a| on_jobs(a));
        let jobs = jobs.fold(0.0, |a, x| a + *x.share);
        if total > 0.0 && jobs > 0.0 {
            t.job_share = Some(Num((jobs / total).min(1.0)));
        }
    }
    again(s, id)
}
/// Shares out a team's time by workload, unless the player does it.
fn again(s: &mut GameState, id: &str) -> Reply {
    let t = find(s, id)?;
    split_again(s, t);
    None
}
/// [M86] The part of a team's time client deadlines can't take.
pub fn keep(s: &mut GameState, id: &str, v: f64) -> Reply {
    let t = find(s, id)?;
    let v = v.clamp(0.0, 0.7);
    s.teams[t].keep = (v > 0.0).then_some(Num(v));
    split_again(s, t);
    (v > 0.0).then(|| {
        msg(
            "{{name}} keeps at least {{v1}}% for products, even with client deadlines.",
            &[
                ("name", s.teams[t].name.as_str().into()),
                ("v1", round(v * 100.0).into()),
            ],
        )
    })
}
pub fn mobile_only(s: &mut GameState, id: &str, on: bool) -> Reply {
    let t = find(s, id)?;
    s.teams[t].mobile_only = on.then_some(true);
    s.teams[t].assign = None;
    again(s, id)
}
pub fn by_hand(s: &mut GameState, id: &str, on: bool) -> Reply {
    let t = find(s, id)?;
    s.teams[t].manual = on.then_some(true);
    again(s, id)
}
/// [#219] A team that works for clients, or on anything again.
pub fn set_focus(s: &mut GameState, id: &str, clients: bool) -> Reply {
    let t = find(s, id)?;
    let x = &mut s.teams[t];
    let name = ("name", Value::from(x.name.as_str()));
    if !clients {
        x.focus = None;
        if let Some(mut all) = x.duties.take() {
            all.retain(|d| d != "clients");
            x.duties = (!all.is_empty()).then_some(all);
        }
        return Some(msg("{{name}} works on anything again.", &[name]));
    }
    let new = |d: &&mut Vec<String>| !d.is_empty() && !d.iter().any(|d| d == "clients");
    if let Some(all) = x.duties.as_mut().filter(new) {
        all.push("clients".into());
    }
    let dropped = x.alloc.iter().filter(|a| a.target.kind == "product");
    let dropped = dropped.count() as f64;
    for_clients(s, t);
    let lost: Value = if dropped == 0.0 {
        "".into()
    } else {
        let (what, whose) = if dropped == 1.0 {
            ("a product".into(), "it")
        } else {
            (format!("{} products", text(dropped)), "them")
        };
        msg(
            " It no longer works on {{v0}}: give {{v1}} another team.",
            &[("v0", what.into()), ("v1", whose.into())],
        )
        .into()
    };
    Some(msg(
        "{{name}} is your client team: new gigs go to it by default, and between gigs it looks for clients.{{v1}}",
        &[name, ("v1", lost)],
    ))
}
/// Puts a team on a signed job, taking it from the others.
pub fn assign_job(s: &mut GameState, id: &str, team: &str, share: f64) -> Reply {
    let office = office(s, team);
    if office.is_some() {
        return office;
    }
    let c = s.contracts.iter().position(|c| c.id == id)?;
    let t = find(s, team)?;
    s.contracts[c].sub = s.teams[t].sub.clone();
    for x in &mut s.teams {
        x.alloc
            .retain(|a| !(on_jobs(a) && a.target.id.as_deref() == Some(id)));
    }
    let me = s.founder().map(|i| s.people[i].id.clone());
    let idle = |me: &String| !s.teams.iter().any(|t| t.members.contains(me));
    if let Some(me) = me.filter(|me| s.teams[t].members.is_empty() && idle(me)) {
        s.teams[t].members.push(me);
    }
    let x = &mut s.teams[t];
    let name = ("name", Value::from(x.name.as_str()));
    if x.members.is_empty() {
        return Some(msg(
            "{{name}} has nobody in it. Move people there first.",
            &[name],
        ));
    }
    let target = part("contract", Some(id), 0.0).target;
    crate::clients::add(x, target, share.clamp(0.05, 1.0));
    let title = s.contracts[c].title.as_str().into();
    Some(msg("{{name}} is on {{title}}.", &[name, ("title", title)]))
}
fn target_name(s: &GameState, t: &ActivityTarget) -> String {
    let id = t.id.as_deref();
    match t.kind.as_str() {
        "product" => {
            let p = s.products.iter().find(|p| Some(p.id.as_str()) == id);
            p.map_or("?".into(), |p| p.name.clone())
        }
        "contract" => {
            let c = s.contracts.iter().find(|c| Some(c.id.as_str()) == id);
            format!("Client: {}", c.map_or("?", |c| &c.client))
        }
        k => k.to_owned(),
    }
}
/// Two squads from one team, with half the work each.
pub fn split(s: &mut GameState, id: &str) -> Reply {
    let t = find(s, id)?;
    let at = Places::new(s);
    let x = &s.teams[t];
    let projects = |a: &&Allocation| is_project(&a.target) && at.valid(s, &a.target);
    let mut all: Vec<Allocation> = x.alloc.iter().filter(projects).cloned().collect();
    all.sort_by(|a, b| b.share.total_cmp(&a.share));
    if all.len() < 2 || x.members.len() < 2 {
        return Some(msg(
            "A team needs at least 2 projects and 2 people to split.",
            &[],
        ));
    }
    // the largest first, into the lighter half
    let (mut stay, mut go) = (Vec::new(), Vec::new());
    let (mut left, mut right) = (0.0, 0.0);
    for a in all {
        if left <= right {
            left += *a.share;
            stay.push(a);
        } else {
            right += *a.share;
            go.push(a);
        }
    }
    let moving: Vec<String> = go.iter().map(|a| key(&a.target)).collect();
    let map = x.assign.as_ref().map(|a| &a.map);
    let mostly = |m: &&String| {
        let own = map.and_then(|x| x.get(*m)).filter(|k| !k.is_empty());
        own.is_some_and(|ks| ks.iter().filter(|k| moving.contains(k)).count() * 2 > ks.len())
    };
    let mut movers: Vec<String> = x.members.iter().filter(mostly).cloned().collect();
    if movers.is_empty() || movers.len() == x.members.len() {
        // no assignment yet: by count, and founders stay
        let founder = |m: &&String| s.people.iter().any(|p| p.id == **m && is_founder(p));
        let n = round((x.members.len() as f64 * right) / (left + right)).max(1.0);
        let pool = x.members.iter().filter(|m| !founder(m));
        movers = pool.take(n as usize).cloned().collect();
        if movers.len() == x.members.len() {
            movers.remove(0);
        }
        if movers.is_empty() {
            return Some(msg(
                "Nobody can move: everyone would leave the team empty.",
                &[],
            ));
        }
    }
    let base = regex_lite::Regex::new(r" squad \d+$");
    let base = base.map_or(x.name.clone(), |r| r.replace(&x.name, "").into_owned());
    let k = s.teams.iter().filter(|t| t.name.starts_with(&base)).count() + 1;
    let whose = |all: &[Allocation]| {
        let names: Vec<String> = all.iter().map(|a| target_name(s, &a.target)).collect();
        names.join(", ")
    };
    let (theirs, ours) = (whose(&go), whose(&stay));
    let scaled = |all: Vec<Allocation>, by: f64| {
        let by = if by == 0.0 { 1.0 } else { by };
        all.into_iter().map(move |mut a| {
            a.share = Num(*a.share / by);
            a
        })
    };
    let new = Team {
        name: format!("{base} squad {k}"),
        color: COLORS[s.teams.len() % COLORS.len()].into(),
        members: movers,
        duties: x.duties.clone(),
        alloc: scaled(go, right).collect(),
        mobile_only: x.mobile_only,
        manual: x.manual,
        scope: x.scope.clone(),
        sub: x.sub.clone(),
        id: s.uid("tm"),
        ..Team::default()
    };
    let x = &mut s.teams[t];
    x.members.retain(|m| !new.members.contains(m));
    x.alloc.retain(|a| !is_project(&a.target));
    x.alloc.extend(scaled(stay, left));
    x.assign = None;
    let n = new.members.len() as f64;
    let new_id = new.id.clone();
    s.teams.push(new);
    // [M120] the same organization, which shares out the work again
    if let Some(mut orgs) = s.orgs.take() {
        if let Some(o) = orgs.iter_mut().find(|o| o.teams.iter().any(|x| x == id)) {
            o.teams.push(new_id);
            orgs::apply(s, o);
        }
        s.orgs = Some(orgs);
    }
    // their director may have named them anew
    let name = |t: &Team| t.name.clone();
    let (old, name) = (
        name(&s.teams[t]),
        s.teams.last().map_or(String::new(), name),
    );
    let who = msg(if n == 1.0 { "person" } else { "people" }, &[]);
    let body = msg(
        "{{name}} takes {{v1}} with {{length}} {{v3}}; {{v4}} keeps {{v5}}.",
        &[
            ("name", name.into()),
            ("v1", theirs.into()),
            ("length", n.into()),
            ("v3", who.into()),
            ("v4", old.into()),
            ("v5", ours.into()),
        ],
    );
    let head = msg("Team split into squads", &[]);
    feed(s, "good", head, body, None, None);
    None
}

/// Names the game gives teams: the first one, empty ones, and those with one duty.
const OURS: [&str; 14] = [
    "Just me",
    "Founding team",
    "New team",
    "Client delivery",
    "Product",
    "Support",
    "Growth",
    "Platform",
    "Client work",
    "Finance",
    "People",
    "Legal",
    "Security",
    "SRE",
];
/// How an organization's director calls its teams: "<product> squad", "<product> support"…
const ENDINGS: [&str; 11] = [
    "squad",
    "support",
    "growth",
    "platform",
    "security",
    "SRE",
    "client delivery",
    "finance",
    "people",
    "legal",
    "reserve",
];
/// A team's name for the player to read: translated if the game made it up, as typed if they did.
pub fn shown_name(t: &Team) -> FeedText {
    if t.user_named == Some(true) {
        return t.name.as_str().into();
    }
    let last = t.name.rsplit_once(' ');
    let last = last.and_then(|(name, n)| Some((name, n.parse::<u32>().ok()?)));
    let (name, number) = last.map_or((t.name.as_str(), None), |(name, n)| (name, Some(n)));
    let ending = ENDINGS.iter().find_map(|e| {
        let base = name.strip_suffix(e)?.strip_suffix(' ')?;
        (!base.is_empty()).then(|| msg(&format!("{{{{base}}}} {e}"), &[("base", base.into())]))
    });
    let known = || OURS.contains(&name).then(|| msg(name, &[]));
    let Some(m) = ending.or_else(known) else {
        return t.name.as_str().into();
    };
    match number {
        Some(n) => msg(
            "{{name}} {{n}}",
            &[("name", m.into()), ("n", f64::from(n).into())],
        )
        .into(),
        None => m.into(),
    }
}
