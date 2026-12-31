//! What equipment does for people, for the shop and everyone's desk.
use std::collections::BTreeMap;

use serde::Serialize;

use crate::accounts::perks_monthly;
use crate::budget::kit;
use crate::crew::{Era, pc_output, pc_speed};
use crate::equipment::{on_offer, resale};
use crate::morale::{comfort, perks};
use crate::state::GameState;
use crate::tables::tables;

/// Someone's equipment: the computer's speed next to this year's standard one, what it and the screens make of a day's
/// work, all of it with the summer's heat, and points of comfort.
#[derive(Serialize)]
struct Desk {
    speed: f64,
    pc: f64,
    screen: f64,
    output: f64,
    comfort: f64,
}
/// Something that changes a day's work: a computer by its speed, screens by how many.
#[derive(Serialize)]
struct Item {
    speed: f64,
    /// with one; and with two, for screens
    output: [f64; 2],
}
/// A second-hand computer.
#[derive(Serialize)]
struct Used {
    id: &'static str,
    price: f64,
    age: f64,
}
#[derive(Serialize)]
pub struct Page {
    people: BTreeMap<String, Desk>,
    items: BTreeMap<&'static str, Item>,
    /// cheapest first
    used: Vec<Used>,
    /// what everything in the store sells for
    resale: BTreeMap<String, f64>,
    /// what new people get
    kit: BTreeMap<&'static str, &'static str>,
    /// morale from what the office has, and what it costs a month
    morale: f64,
    monthly: f64,
}
pub fn page(s: &GameState) -> Page {
    let (era, y) = (Era::new(s), s.year());
    let desk = |p: &crate::state::Person| {
        let speed = pc_speed(s, &p.gear.pc);
        let desk = Desk {
            speed,
            pc: pc_output(speed),
            screen: era.screens(&p.gear.mon, *p.gear.mon_n),
            output: era.output(p),
            comfort: comfort(&p.gear),
        };
        (p.id.clone(), desk)
    };
    let gear = &tables().gear.rows;
    let items = gear.iter().filter_map(|g| match g.cat.as_str() {
        "pc" => {
            let speed = pc_speed(s, &g.id);
            let output = [pc_output(speed); 2];
            Some((g.id.as_str(), Item { speed, output }))
        }
        "mon" => {
            let output = [1.0, 2.0].map(|n| era.screens(&g.id, n));
            Some((g.id.as_str(), Item { speed: 0.0, output }))
        }
        _ => None,
    });
    let used = gear.iter().filter(|g| on_offer(g, y)).map(|g| Used {
        id: &g.id,
        price: resale(s, g),
        age: y - g.from,
    });
    let mut used: Vec<Used> = used.collect();
    used.sort_by(|a, b| a.price.total_cmp(&b.price));
    let stock = s.spares.iter().flat_map(|all| all.keys());
    let kinds = ["pc", "mon", "desk", "chair", "per"];
    Page {
        people: s.people.iter().map(desk).collect(),
        items: items.collect(),
        used,
        resale: stock
            .map(|id| (id.clone(), resale(s, tables().gear(id))))
            .collect(),
        kit: kinds.map(|cat| (cat, kit(s, cat).id.as_str())).into(),
        morale: perks(s),
        monthly: perks_monthly(s),
    }
}
