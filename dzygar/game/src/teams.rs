//! Changing what a team does: its duties, its products, new teams (`src/engine/work.ts`,
//! `src/engine/leadership.ts`).
use crate::crew::Crew;
use crate::deals::COLORS;
use crate::feed::{Value, feed, msg};
use crate::hiring::team_name;
use crate::json::Num;
use crate::needs::{duty_of, team_for};
use crate::orgs;
use crate::split::{
    Places, all_products, back_office, builds_only, by_workload, covers, duties, follow_products,
    give_share,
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

fn split_again(s: &mut GameState, t: usize) {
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
