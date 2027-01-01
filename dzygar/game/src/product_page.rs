//! What the screens show of each product: its rating and what moves it, its price against the market, who it competes
//! with, how many people its devices reach, and what moving it to other technology takes.
use std::collections::BTreeMap;

use serde::Serialize;

use crate::market::{Going, devices, going, hype};
use crate::needs::support_need;
use crate::products::{
    Seats, expected, missing_rules, quality, rating_now, rating_parts, seats, value,
};
use crate::rivals::{Rated, rated};
use crate::split::ticket_rate;
use crate::stack::{GROUPS, effort, options, quality_with};
use crate::state::{GameState, Product};
use crate::sunset::sale_value;

#[derive(Serialize)]
struct Part {
    k: &'static str,
    /// stars it gives or takes from today's reviews
    stars: f64,
}
#[derive(Serialize)]
struct Price {
    /// what the market expects, and the most the game takes
    usual: f64,
    most: f64,
    /// the price for its kind, which rivals' prices are in times of, and what moves the market's from there
    base: f64,
    /// customers on an older price, what they pay, and how many would leave at today's
    kept: Option<[f64; 3]>,
    going: Going,
    /// buyers against the usual price
    buyers: f64,
    /// how much more people leave with this much advertising, and the rate that earns the most
    churn: f64,
    ads: f64,
}
#[derive(Serialize)]
struct Devices {
    desktop: f64,
    mobile: f64,
    /// people on phones it reaches, and everyone
    phone: f64,
    reach: f64,
}
#[derive(Serialize)]
struct Move {
    /// person-days to build and to test it
    main: f64,
    qa: f64,
    /// what it could move to, each with the code quality it would leave
    to: Vec<(&'static str, f64)>,
}
#[derive(Serialize)]
pub struct Page {
    /// what reviewers say today, and why
    now: f64,
    parts: Vec<Part>,
    quality: f64,
    density: f64,
    wait: f64,
    /// what its features are worth, and what the market expects
    value: f64,
    expected: f64,
    /// support tickets a day, and the people it takes to answer them
    tickets: f64,
    agents: f64,
    price: Price,
    seats: Seats,
    /// everyone in its market: ours first
    shares: Vec<Rated>,
    /// people interested in this kind of product today
    potential: f64,
    devices: Option<Devices>,
    /// features the law asks for before it can win customers in its industry
    missing: Vec<&'static str>,
    /// what a buyer would pay
    worth: f64,
    moves: BTreeMap<&'static str, Move>,
}

fn page(s: &GameState, p: &Product) -> Page {
    let c = p.category();
    let (quality, density, wait) = quality(p);
    let d = devices(p, s.year_frac());
    Page {
        now: rating_now(s, p),
        parts: rating_parts(s, p)
            .into_iter()
            .map(|(k, stars)| Part { k, stars })
            .collect(),
        quality,
        density,
        wait,
        value: value(s, p),
        expected: expected(s, p),
        tickets: ticket_rate(p),
        agents: support_need(p),
        price: Price {
            usual: p.usual_price(),
            base: p.base_price(),
            kept: p.kept.as_ref().map(|k| [*k.n, *k.price, p.kept_leave()]),
            going: going(s, p),
            most: p.usual_price() * 1_000.0,
            buyers: p.price_effect(),
            churn: p.ad_churn(),
            ads: p.best_ads(),
        },
        seats: seats(s, p),
        shares: rated(s, c),
        potential: c.size * hype(s, c),
        devices: (!c.b2b && c.id != "game").then_some(Devices {
            desktop: d.desktop,
            mobile: d.mobile,
            phone: d.phone,
            reach: d.reach,
        }),
        missing: missing_rules(s, p).map(|r| r.f.as_str()).collect(),
        worth: sale_value(s, p),
        moves: GROUPS
            .into_iter()
            .map(|g| {
                let (main, qa) = effort(p, g);
                let to = options(s, p, g).map(|o| (o.v.as_str(), quality_with(p, g, &o.v)));
                let to = to.collect();
                (g, Move { main, qa, to })
            })
            .collect(),
    }
}
/// Every product, and what a salesperson signs a year at most.
#[derive(Serialize)]
pub struct Products<'a> {
    all: BTreeMap<&'a str, Page>,
    quota: f64,
}
pub fn products(s: &GameState) -> Products<'_> {
    Products {
        all: s
            .products
            .iter()
            .map(|p| (p.id.as_str(), page(s, p)))
            .collect(),
        quota: crate::products::quota(s),
    }
}
