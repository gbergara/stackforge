//! What the screens show of the housing market: every listing's price against its city, how you'd pay for it to live in or
//! to let, and what stands in the way.
use std::collections::HashMap;

use serde::Serialize;

use crate::homes::{cities, price};
use crate::js::round;
use crate::morale::from_home;
use crate::offices::city;
use crate::own_life::{Deal, Rules, cant_keep, deal, deal_to_let, move_blocked, movers, rules};
use crate::property::owner_costs;
use crate::state::{FeedMessage, GameState, HomeListing};
use crate::tables::{HOME_CITY, tables};

/// What the law asks of a buyer from abroad.
#[derive(Serialize)]
pub struct Foreign {
    ban: Option<&'static str>,
    permit: Option<&'static str>,
    pub pending: bool,
    held: bool,
    tax: f64,
}
impl From<&Rules> for Foreign {
    fn from(r: &Rules) -> Self {
        Self {
            ban: r.ban,
            permit: r
                .permit
                .and_then(|x| Some(x.permit.as_ref()?.name.as_str())),
            pending: r.pending,
            held: r.held,
            tax: r.tax,
        }
    }
}
/// Buying it to let: the rent it would bring, its costs, and what's left before tax.
#[derive(Serialize)]
struct Invest {
    #[serde(flatten)]
    deal: Deal,
    rent: f64,
    costs: f64,
    gross: f64,
    cash: f64,
    /// what stops a buyer from abroad
    law: Option<FeedMessage>,
}
#[derive(Serialize)]
struct Sale {
    #[serde(flatten)]
    deal: Deal,
    law: Option<FeedMessage>,
    invest: Invest,
    foreign: Foreign,
}
#[derive(Serialize)]
struct Listed {
    /// a month's rent, and what the city asks on average for a home this size: to buy, or a month's rent
    rent: f64,
    usual: f64,
    /// what living there does to your morale
    morale: f64,
    /// why you can't move to that country
    stuck: Option<FeedMessage>,
    /// money you need to move in, and why the bank won't let you keep the home you own
    need: f64,
    keep: Option<FeedMessage>,
    sale: Option<Sale>,
}
#[derive(Serialize)]
pub struct Page {
    /// the cities you look in
    cities: Vec<String>,
    listings: HashMap<String, Listed>,
}
/// The most years, and the least down, for a home to let.
const TO_LET: (f64, f64) = (30.0, 0.3);

fn listed(s: &GameState, l: &HomeListing, years: f64, down: f64) -> Listed {
    let (at, home) = (city(&l.city), city(HOME_CITY));
    let usual = tables().homes.get(&l.type_).map_or(1.0, |h| h.m2);
    let size = *l.m2 / if usual == 0.0 { 1.0 } else { usual };
    let whole = s.rent_of(&l.type_);
    let rent = round((whole * *l.fr) / 5.0) * 5.0;
    let sale = l.sale.then(|| {
        let own = deal(s, &l.type_, &l.city, (years, down, *l.f), false);
        let paid = (years.min(TO_LET.0), down.max(TO_LET.1), *l.f);
        let to_let = deal_to_let(s, &l.type_, &l.city, paid, whole * *l.fr);
        let price = to_let.m.price;
        let costs = owner_costs(s, &l.type_, Some(&l.city), None, price);
        let (live, inv) = (
            rules(s, &l.city, &l.type_, true),
            rules(s, &l.city, &l.type_, false),
        );
        Sale {
            law: live.blocked(&l.city),
            // the easier of the two, when only one is banned
            foreign: if live.ban.is_some() && inv.ban.is_none() {
                (&inv).into()
            } else {
                (&live).into()
            },
            invest: Invest {
                rent,
                costs,
                gross: rent * 12.0 / price,
                cash: rent - costs - to_let.m.pay,
                law: inv.blocked(&l.city),
                deal: to_let,
            },
            deal: own,
        }
    });
    let new = sale.as_ref().map_or(0.0, |x| x.deal.m.pay);
    Listed {
        rent,
        usual: if l.sale {
            price(s, &l.type_) * size * (at.price / home.price)
        } else {
            whole * size * (at.rent / home.rent)
        },
        morale: from_home(&l.type_, *l.cond),
        stuck: move_blocked(s, &at.cc),
        need: sale.as_ref().map_or(rent + movers(s), |x| x.deal.need),
        keep: cant_keep(s, new).filter(|_| s.home.own && l.sale),
        sale,
    }
}
pub fn page(s: &GameState, years: f64, down: f64) -> Page {
    let all = s.home_market.iter().flatten();
    Page {
        cities: cities(s),
        listings: all
            .map(|l| (l.id.clone(), listed(s, l, years, down)))
            .collect(),
    }
}
