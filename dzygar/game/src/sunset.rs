//! What users think of the company, and products that are sold or shut down (`src/engine/reputation.ts`,
//! `src/engine/sunset.ts`).
use serde_json::json;

use crate::feed::{feed, msg};
use crate::js::{euros, exp, fixed, ln_1p, round};
use crate::json::{Json, Num};
use crate::money::reputation;
use crate::state::{GameState, GameStateRetired, Product};
use crate::tables::tables;

/// [#137] Users before the market has a view, and users everybody knows of.
const FEW: f64 = 1_000.0;
const FAMOUS: f64 = 1e6;

/// [#137] Reputation follows how good live products are and how many know them, over about a year.
pub fn market_view(s: &mut GameState) {
    let (mut users, mut rated) = (0.0, 0.0);
    for p in s
        .products
        .iter()
        .filter(|p| p.stage == "live" && *p.users > 0.0)
    {
        let stars = if *p.rating == 0.0 { 1.0 } else { *p.rating };
        users += *p.users;
        rated += *p.users * ((stars - 1.0) / 4.0).clamp(0.0, 1.0);
    }
    if users < FEW {
        return;
    }
    let known = (ln_1p(users) / ln_1p(FAMOUS)).min(1.0);
    let target = 100.0 * (rated / users) * known;
    let step = (target - *s.rep) * (1.0 - exp(-1.0 / 365.0));
    reputation(s, step, "What users think of your products".into());
}

/// What a company is worth against its yearly revenue.
pub fn multiple(y: f64) -> f64 {
    let all = &tables().multiples;
    let y = y.clamp(1998.0, 2025.0);
    all.iter().find(|(at, _)| *at == y).map_or(1.0, |(_, v)| *v)
}
/// What a buyer would pay for a product.
pub fn sale_value(s: &GameState, p: &Product) -> f64 {
    let last = &s.monthly[s.monthly.len().saturating_sub(12)..];
    let ours = last.iter().flat_map(|m| &m.books.rev);
    let ours = ours.filter(|(k, _)| k.split('|').nth(1) == Some(&p.name));
    let year = ours.fold(0.0, |a, (_, v)| a + **v);
    let times = (multiple(s.year()) * 0.5).max(1.0) * (0.6 + 0.1 * *p.rating);
    round(((*p.mrr * 12.0).max(year) * times).max(*p.users * 1.0) / 1_000.0) * 1_000.0
}

/// Takes a product away, from teams and organizations too.
pub fn remove(s: &mut GameState, at: usize) {
    let p = s.products.remove(at);
    s.retired.get_or_insert_default().push(GameStateRetired {
        name: p.name,
        from: p.created,
        to: s.day,
        revenue: Num(round(*p.revenue)),
    });
    for o in s.orgs.iter_mut().flatten() {
        if let Json::Array(scope) = &mut o.scope {
            scope.retain(|id| id.as_str() != Some(&p.id));
        }
    }
    for t in &mut s.teams {
        let before = t.alloc.len();
        t.alloc
            .retain(|a| a.target.kind != "product" || a.target.id.as_ref() != Some(&p.id));
        if t.alloc.len() == before {
            continue;
        }
        let total = t.alloc.iter().fold(0.0, |a, x| a + *x.share);
        let even = 1.0 / t.alloc.len() as f64;
        for a in &mut t.alloc {
            a.share = Num(if total > 0.0 { *a.share / total } else { even });
        }
    }
}

/// Products on their way out: shutting down, or waiting for a buyer.
pub fn sunset(s: &mut GameState) {
    let due = |d: Option<Num>| d.filter(|d| **d != 0.0);
    let mut at = 0;
    while at < s.products.len() {
        let day = *s.day;
        let p = &mut s.products[at];
        if let Some(end) = due(p.closing) {
            *p.users *= 0.95;
            *p.paying *= 0.95;
            p.mrr = Num(round(*p.mrr * 0.95));
            if day >= *end {
                let name = p.name.clone();
                remove(s, at);
                let title = msg("{{name}} is offline", &[("name", name.into())]);
                feed(
                    s,
                    "",
                    title,
                    msg(
                        "Hosting has stopped and its team is free for other work.",
                        &[],
                    ),
                    None,
                    None,
                );
                continue;
            }
        } else if due(p.sale).is_some_and(|d| day >= *d) {
            p.sale = None;
            offer(s, at);
        }
        at += 1;
    }
}
fn offer(s: &mut GameState, at: usize) {
    const BUYERS: [&str; 5] = [
        "A bigger rival",
        "A private equity fund",
        "A solo founder",
        "An agency",
        "A company in the same market",
    ];
    let worth = sale_value(s, &s.products[at]);
    let price = round((worth * s.rng().range(0.75, 1.2)) / 1_000.0) * 1_000.0;
    let name = ("name", s.products[at].name.clone().into());
    // [#154] nobody pays nothing
    if price < 1_000.0 {
        let users = round(*s.products[at].users);
        let body = msg(
            "The broker found nobody: with {{v0}} users and no revenue it isn't worth buying. Grow it, or shut it down.",
            &[("v0", users.into())],
        );
        feed(
            s,
            "",
            msg("No buyer for {{name}}", &[name]),
            body,
            None,
            None,
        );
        return;
    }
    let buyer = BUYERS[s.rng().index(BUYERS.len())];
    let p = &s.products[at];
    let shown = euros(price);
    let compared = if *p.mrr == 0.0 {
        msg(
            "{{v0}} a user",
            &[("v0", euros(price / p.users.max(1.0)).into())],
        )
    } else {
        msg(
            "{{v0}}× its yearly revenue",
            &[("v0", fixed(price / (*p.mrr * 12.0), 1).into())],
        )
    };
    let body = msg(
        "{{v0}} wants to buy {{name}}, users and code, for {{v2}} ({{v3}}).",
        &[
            ("v0", msg(buyer, &[]).into()),
            ("name", p.name.clone().into()),
            ("v2", shown.clone().into()),
            ("v3", compared.into()),
        ],
    );
    let sell = json!({ "t": "acceptSale", "id": p.id, "price": Num(price) });
    let choices = vec![
        (msg("Sell · {{v0}}", &[("v0", shown.clone().into())]), sell),
        (msg("Keep it", &[]), json!({ "t": "noop" })),
    ];
    let title = msg("Offer for {{name}}: {{v1}}", &[name, ("v1", shown.into())]);
    feed(s, "decision", title, body, Some(choices), None);
}
