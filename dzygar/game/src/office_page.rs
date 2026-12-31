//! What the screens show about offices: desks, costs, letting, works, what they are worth and the ones on the market.
use std::collections::HashMap;

use serde::Serialize;

use crate::desks::{self, NEARLY, Preferences};
use crate::hiring::usual_office;
use crate::homes::{self, worth_of_home, worth_of_let};
use crate::leases::cant_let;
use crate::morale::from_office;
use crate::office_advice::{Advice, Desks, advice};
use crate::offices::{city, city_price, city_rent, desk_rent, rent_for, wait};
use crate::outsourcing::{office_monthly, upkeep};
use crate::posting::room;
use crate::premises::{Mortgage, WORKS, mortgage, works_cost};
use crate::property::{Estimate, estimate};
use crate::state::{FeedMessage, GameState, Office};
use crate::tables::tables;

const MODES: [&str; 3] = ["onsite", "hybrid", "remote"];

/// Works an office can have done.
#[derive(Serialize)]
struct Works {
    kind: &'static str,
    l: FeedMessage,
    days: f64,
    /// the condition it leaves
    to: f64,
    cost: f64,
}
#[derive(Serialize)]
struct Shown {
    id: String,
    /// rent, or the mortgage with property tax and upkeep, and that last part
    monthly: f64,
    upkeep: f64,
    /// desks your people can use, those they do, and those left after open posts and people on their way
    desks: f64,
    used: f64,
    left: f64,
    /// ways of working it has room for one more of
    fits: Vec<&'static str>,
    /// what working there does to morale
    morale: f64,
    /// what the whole office would let for, why it can't be let, and the weeks a tenant takes at the rent you ask
    market: f64,
    cant: Option<FeedMessage>,
    wait: Option<f64>,
    works: Vec<Works>,
    /// what it would sell for, when it's yours
    worth: Option<Estimate>,
}
fn shown(s: &GameState, o: &Office) -> Shown {
    let left = room(s, o);
    let fits = |m: &&str| left >= desks::need(Some(m)) - NEARLY;
    Shown {
        id: o.id.clone(),
        monthly: office_monthly(o),
        upkeep: if o.own { upkeep(o) } else { 0.0 },
        desks: desks::room(s, o),
        used: desks::used(s, o),
        left,
        fits: MODES.into_iter().filter(fits).collect(),
        morale: from_office(s, o),
        market: rent_for(s, o),
        cant: cant_let(s, o),
        wait: o.letting.as_ref().map(|l| wait(s, o, *l.ask)),
        works: WORKS
            .iter()
            .filter(|_| o.kind != "cowork")
            .map(|w| Works {
                kind: w.kind,
                l: crate::feed::msg(w.label, &[]),
                days: w.days,
                to: w.to,
                cost: works_cost(s, o, w),
            })
            .collect(),
        worth: o.own.then(|| estimate(s, o)),
    }
}
/// A listing against what its city usually asks, and what working there would do to morale.
#[derive(Serialize)]
struct Listed {
    usual: f64,
    morale: f64,
}
#[derive(Serialize)]
pub struct Page {
    offices: Vec<Shown>,
    listings: HashMap<String, Listed>,
    /// desks in all of them, those free today, and those the open posts take
    desks: f64,
    free: f64,
    promised: f64,
    /// where someone new sits, by way of working
    hire: HashMap<&'static str, Option<String>>,
    /// countries you like to hire in, and those you don't
    prefer: Vec<String>,
    avoid: Vec<String>,
    /// what People and Finance say when desks run out
    advice: Option<Advice>,
}
pub fn page(s: &GameState) -> Page {
    let listed = s.office_market.iter().map(|l| {
        let at = city(&l.city);
        let usual = if l.kind == "cowork" {
            desk_rent(s, at)
        } else {
            *l.m2 * city_rent(s, at)
        };
        let as_office = Office {
            kind: l.kind.clone(),
            cond: l.cond,
            ..Office::default()
        };
        let morale = from_office(s, &as_office);
        (l.id.clone(), Listed { usual, morale })
    });
    let now = Desks::new(s);
    let Preferences { prefer, avoid } = Preferences::new(s);
    let all = desks::capacity(s);
    Page {
        offices: s.offices.iter().map(|o| shown(s, o)).collect(),
        listings: listed.collect(),
        desks: all,
        free: all - desks::used_all(s),
        promised: now.promised,
        hire: MODES
            .into_iter()
            .map(|m| (m, usual_office(s, m).map(|o| o.id.clone())))
            .collect(),
        prefer,
        avoid,
        advice: advice(s, &now),
    }
}
/// What every office for sale costs with a mortgage.
pub fn to_buy(s: &GameState, down: f64, years: f64) -> HashMap<String, Mortgage> {
    let sale = s.office_market.iter().filter(|l| l.kind == "office");
    sale.map(|l| (l.id.clone(), mortgage(s, *l.price, down, years)))
        .collect()
}
/// Weeks until a tenant comes, asking this much.
pub fn weeks(s: &GameState, id: &str, ask: f64) -> Option<f64> {
    let o = s.offices.iter().find(|o| o.id == id)?;
    Some(wait(s, o, ask))
}
/// Offices in every city this month: a square metre rented and bought, and a coworking desk.
pub fn city_prices(s: &GameState) -> HashMap<&'static str, [f64; 3]> {
    let all = tables().cities.rows.iter();
    all.map(|c| {
        let prices = [city_rent(s, c), city_price(s, c), desk_rent(s, c)];
        (c.id.as_str(), prices)
    })
    .collect()
}
/// What one of the homes you let is worth, or your own.
pub fn home_worth(s: &GameState, id: Option<&str>) -> Option<Estimate> {
    let Some(id) = id else {
        return Some(homes::estimate(s, &worth_of_home(&s.home)));
    };
    let p = s.props.iter().flatten().find(|p| p.id == id)?;
    Some(homes::estimate(s, &worth_of_let(p)))
}
