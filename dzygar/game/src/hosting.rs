//! What running and selling a product costs, for the screens: its bill line by line, what every other kind of hosting would
//! cost, and what stores keep.
use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::accounts::{Bill, bill, commission, month_year, yearly_sales};
use crate::json::Num;
use crate::market::{channel, in_app_store, needs_servers};
use crate::state::{Feature, GameState, Product, ProductStack};
use crate::tables::tables;

/// A product, or one you're thinking of making.
#[derive(Deserialize)]
pub struct Sold {
    cat: String,
    model: String,
    stack: ProductStack,
    /// features already out, by name
    done: Vec<String>,
    #[serde(default)]
    name: String,
    #[serde(default)]
    users: Num,
    #[serde(default)]
    mrr: Num,
}
/// How customers get it, and what each way keeps.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Channels {
    /// phones' app stores sell it; the rate they or an online game store keep
    app_store: bool,
    platform: f64,
    /// copies sold in boxes, what shops keep of them and what a box costs
    boxed: f64,
    retail: f64,
    media: f64,
    /// all of it, as a part of what it earns, and what that is a month today
    fee: f64,
    kept: f64,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Costs {
    bill: Bill,
    /// the total with every kind of hosting
    options: BTreeMap<&'static str, f64>,
    /// what one more user adds, over the next thousand; and the bill with nobody using it
    per_user: f64,
    fixed: f64,
    /// it runs on the customer's own computer or phone
    offline: bool,
    channel: Channels,
}
pub fn costs(s: &GameState, x: Sold, year: Option<f64>, annual: Option<f64>) -> Costs {
    let y = year.unwrap_or_else(|| month_year(s));
    let feature = |name: String| Feature {
        name,
        status: "done".into(),
        ..Feature::default()
    };
    let mut p = Product {
        name: x.name,
        cat: x.cat,
        model: x.model,
        stack: x.stack,
        users: x.users,
        mrr: x.mrr,
        features: x.done.into_iter().map(feature).collect(),
        ..Product::default()
    };
    let (now, users) = (bill(&p, y), p.users);
    p.users = Num(*users + 1_000.0);
    let more = bill(&p, y).total;
    p.users = Num(0.0);
    let fixed = bill(&p, y).total;
    p.users = users;
    let own = p.stack.host.clone();
    let mut options = BTreeMap::new();
    for host in tables().hosting.base.keys() {
        p.stack.host = Some(host.clone());
        options.insert(host.as_str(), bill(&p, y).total);
    }
    p.stack.host = own;

    let annual = annual.unwrap_or_else(|| yearly_sales(s, &p));
    let (c, fee) = (channel(&p, y, annual), commission(&p, y, annual));
    let app_store = in_app_store(&p, y);
    let boxes = fee > 0.0 && p.model == "once";
    Costs {
        options,
        per_user: (more - now.total) / 1_000.0,
        fixed,
        offline: !needs_servers(&p),
        channel: Channels {
            platform: match p.cat.as_str() {
                _ if app_store => fee,
                "game" if y >= 2_003.0 && p.model != "ads" => 0.3,
                _ => 0.0,
            },
            app_store,
            boxed: if boxes { c.boxed } else { 0.0 },
            retail: 0.35,
            media: if boxes { c.media } else { 0.0 },
            kept: p.mrr.max(0.0) * fee,
            fee,
        },
        bill: now,
    }
}
