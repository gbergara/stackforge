//! What registering a company takes, for the screens: where, the paperwork of each legal form, and what freelancing
//! without registering has built up.
use std::collections::BTreeMap;

use serde::Serialize;

use crate::accounts::{flat_start, starting};
use crate::employment::ONLINE;
use crate::js::exp;
use crate::money::informal_limit;
use crate::registration::{card_fee, cards_exist, estonia, funds, has_card, steps};
use crate::state::{GameState, IncStep};
use crate::unregistered::{REPORTED, back_bill, contribution, inspections, scheme_name};

/// The paperwork to become some kind of company somewhere.
#[derive(Serialize)]
struct Path {
    days: f64,
    fee: f64,
    steps: Vec<IncStep>,
}
/// Freelancing without a company.
#[derive(Serialize)]
struct Informal {
    /// what you may earn a year
    limit: f64,
    /// what registering now would cost for the time before
    owed: f64,
    /// clients who report what they paid you, and what it takes to be reported
    told: usize,
    #[serde(rename = "from")]
    reported: f64,
    /// chance of an inspection in a year
    risk: f64,
    /// what the self-employed pay a month: the scheme, the amount, and a cheaper start for some months
    scheme: &'static str,
    fee: f64,
    start: Option<(f64, f64)>,
}
#[derive(Serialize)]
pub struct Page {
    /// where a company can be registered, and the paperwork there by legal form
    places: Vec<&'static str>,
    paths: BTreeMap<&'static str, BTreeMap<&'static str, Path>>,
    /// money that can pay for it
    funds: f64,
    informal: Informal,
    /// months left of the cheaper start, once registered
    flat: Option<f64>,
    /// Estonia's e-Residency: whether you have it, and what the card costs once it exists
    card: bool,
    #[serde(rename = "cardFee")]
    card_fee: Option<f64>,
    /// a company there with it: its cost and days
    online: (f64, f64),
}
fn informal(s: &GameState) -> Informal {
    let (y, cc) = (s.year(), s.home_country());
    let pay = s.founder().map_or(0.0, |i| *s.people[i].salary);
    let (contributions, tax) = back_bill(s, 0.1, 0.0);
    let start = (cc == "ES" && *s.informal.owed <= 0.0).then(|| flat_start(y));
    Informal {
        limit: informal_limit(y, cc),
        owed: contributions + tax,
        told: s.informal.by.values().filter(|v| ***v > REPORTED).count(),
        reported: REPORTED,
        risk: 1.0 - exp(-inspections(s)),
        scheme: scheme_name(cc, y),
        fee: contribution(cc, y, pay),
        start: start.flatten(),
    }
}
pub fn page(s: &GameState) -> Page {
    let mut places = vec![s.head_country()];
    if estonia(s) {
        places.push("EE");
    }
    let path = |form: &'static str, cc: &str| {
        let steps = steps(s, form, cc);
        let path = Path {
            days: steps.iter().fold(0.0, |a, x| a + *x.days),
            fee: steps.iter().fold(0.0, |a, x| a + *x.fee),
            steps,
        };
        (form, path)
    };
    let all = |cc: &&'static str| (*cc, ["sole", "llc", "corp"].map(|f| path(f, cc)).into());
    Page {
        paths: places.iter().map(all).collect(),
        places,
        funds: funds(s),
        informal: informal(s),
        flat: starting(s).map(|x| x.1),
        card: has_card(s),
        card_fee: cards_exist(s).then(|| card_fee(s.year())),
        online: ONLINE,
    }
}
