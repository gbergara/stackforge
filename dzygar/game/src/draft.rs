//! [#357] A chief's first draft of a new product (`src/engine/productDraft.ts`).
use serde_json::json;

use crate::crew::{department, is_founder};
use crate::json::Json;
use crate::market::category;
use crate::rivals::openings;
use crate::split::{all_products, covers};
use crate::stack::GROUPS;
use crate::state::{GameState, ProductStack, Team};
use crate::tables::{StackOption, tables};

/// Engineers a product needs of its own: with fewer, a second product starves the first.
pub const CREW: f64 = 3.0;
/// Products one person can follow.
const PER_PERSON: usize = 2;
const FIRST: [&str; 16] = [
    "Nimbus", "Kite", "Ember", "Lumen", "Atlas", "Pulse", "Orbit", "Forge", "Drift", "Beacon",
    "Quill", "Vault", "Harbor", "Sprout", "Tandem", "Relay",
];
const LAST: [&str; 9] = [
    "", "ly", "io", "Hub", "Kit", "Flow", "Desk", "Base", "Works",
];

fn on_products(t: &Team) -> f64 {
    t.alloc
        .iter()
        .filter(|a| a.target.kind == "product")
        .count() as f64
}
fn builders(s: &GameState, t: &Team) -> f64 {
    let builds = |id: &&String| {
        let mut all = s.people.iter().filter(|p| p.id == **id);
        all.any(|p| !is_founder(p) && department(&p.role) == "eng")
    };
    t.members.iter().filter(builds).count() as f64
}
/// Teams that build products and could follow one more.
fn builds_more(s: &GameState) -> impl Iterator<Item = &Team> {
    let more = |t: &Team| {
        let most = PER_PERSON.max(PER_PERSON * t.members.len()) as f64;
        all_products(t) || on_products(t) < most
    };
    let sub = |t: &Team| t.sub.as_ref().is_some_and(|x| !x.is_empty());
    let clients = |t: &Team| t.focus.as_deref() == Some("clients");
    let all = s.teams.iter();
    all.filter(move |t| !sub(t) && !clients(t) && covers(t, "build") && more(t))
}
/// The team with the most engineers per product, when one more still leaves enough on each.
pub fn free_builders(s: &GameState) -> Option<&Team> {
    let each = |t: &Team| builders(s, t) / (1.0 + on_products(t));
    let all = builds_more(s).filter(|t| each(t) >= CREW);
    all.reduce(|a, b| if each(b) > each(a) { b } else { a })
}
/// Engineers the best-placed team lacks before it can take one more product; 0 when one is ready.
pub fn builders_missing(s: &GameState) -> f64 {
    if free_builders(s).is_some() {
        return 0.0;
    }
    let gap = |t: &Team| CREW * (1.0 + on_products(t)) - builders(s, t);
    let least = builds_more(s).map(gap).reduce(f64::min);
    least.map_or(CREW, |n| n.max(1.0))
}

/// The action that starts a product in a market, with today's team, name and technology.
pub fn product(s: &GameState, cat: &str) -> Option<Json> {
    const PLAIN: [&str; 5] = ["php", "ssr", "none", "mysql", "shared"];
    tables().cats.get(cat)?;
    let (y, c) = (s.year(), category(cat));
    let last = s.products.last().map(|p| &p.stack);
    let fits = |o: &StackOption| c.any.contains(&o.v);
    let web = !matches!(cat, "desktop" | "mobile" | "game");
    let mut stack = ProductStack::default();
    for g in GROUPS {
        let now = || tables().stacks.iter().filter(|o| o.g == g && o.yr <= y);
        let used = last.and_then(|x| x.part(g));
        // [#391] a web product needs a server and a database, even after one that ran without them
        let lacks = |o: &&StackOption| web && o.v == "none" && matches!(g, "backend" | "db");
        let known = now().find(|o| Some(o.v.as_str()) == used && !lacks(o));
        let must = (c.group == g).then(|| now().find(|o| fits(o))).flatten();
        let plain = || now().find(|o| PLAIN.contains(&o.v.as_str()));
        let pick = match must {
            Some(o) if !known.is_some_and(fits) => Some(o),
            _ => known.or_else(plain).or_else(|| now().next()),
        };
        stack.set(g, &pick?.v);
    }
    if !c.group.is_empty()
        && !stack
            .part(&c.group)
            .is_some_and(|v| c.any.iter().any(|x| x == v))
    {
        return None; // the technology it needs doesn't exist yet
    }
    let used: Vec<String> = s.products.iter().map(|p| p.name.to_lowercase()).collect();
    let names = (0..FIRST.len() * LAST.len()).map(|i| {
        let k = *s.day as usize + i * 7;
        format!(
            "{}{}",
            FIRST[k % FIRST.len()],
            LAST[(k / FIRST.len()) % LAST.len()]
        )
    });
    let mut name = String::new();
    for n in names {
        let free = !used.contains(&n.to_lowercase());
        name = n;
        if free {
            break;
        }
    }
    let open = openings(s).into_iter().find(|o| o.cat.id == cat);
    let usual = if c.b2b { "sub" } else { "freemium" };
    Some(json!({
        "t": "newProduct",
        "name": name,
        "cat": cat,
        "model": open.map_or(usual, |o| o.model),
        "stack": stack,
        "features": &c.features[..c.features.len().min(3)],
        "team": free_builders(s).map_or("", |t| t.id.as_str()),
    }))
}
