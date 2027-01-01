//! What the screens show of your private life: what comes in and goes out a month, what you own and owe, your homes and
//! their mortgages, your family, and what you'd leave behind.
use std::collections::HashMap;

use serde::Serialize;

use crate::account_page::{Shown, shown};
use crate::banks::lender_of;
use crate::ending::{
    endings, first_year, legacy_score, lets_equity, others, own_equity, private_worth,
};
use crate::feed::{FeedText, msg};
use crate::home::{conceive, meet};
use crate::home_law::costs_label;
use crate::js::round;
use crate::json::Num;
use crate::living::{child_cost, pay_taxes, tax_rate};
use crate::morale::home_comfort;
use crate::own_life::{Deal, buyout, car_worth, deal, early_fee, home_sale, movers};
use crate::property::{home_kind, label, month, rooms_of};
use crate::ranking::{company_value, my_share};
use crate::state::{FeedMessage, GameState, GameStateHomeLoan};
use crate::tables::{HOME_CITY, tables};

/// A month of a home you let.
#[derive(Serialize)]
struct Let {
    /// what the home is called
    name: String,
    rent: f64,
    costs: f64,
    /// what those are called there
    label: FeedMessage,
    pay: f64,
    tax: f64,
    net: f64,
    /// what a new tenant would pay, what this one would take to leave now, and what selling it leaves you
    market: f64,
    buyout: f64,
    sale: f64,
}
/// A mortgage of yours: on your home, or on one you let.
#[derive(Serialize)]
struct Owed {
    /// `home`, or the id of the one you let
    id: String,
    home: FeedText,
    #[serde(rename = "let")]
    lets: bool,
    loan: GameStateHomeLoan,
    cc: &'static str,
    /// who lent it, and the part of an early repayment they charge
    bank: Shown,
    fee: f64,
}
fn mortgages(s: &GameState) -> Vec<Owed> {
    let owed = |id: &str, home: FeedText, lets: bool, loan: GameStateHomeLoan, at: Option<&str>| {
        let cc = tables().city_country(at.unwrap_or(HOME_CITY));
        Owed {
            id: id.into(),
            home,
            lets,
            cc,
            bank: shown(s, lender_of(s, loan.bank.as_deref(), cc)),
            fee: early_fee(s, &loan, at),
            loan,
        }
    };
    let own = s.home.loan.clone().map(|l| {
        let kind = msg(home_kind(&s.home.id).unwrap_or_default(), &[]);
        owed("home", kind.into(), false, l, s.home.city.as_deref())
    });
    let lets = s.props.iter().flatten().filter_map(|p| {
        let l = p.loan.as_ref()?;
        let l = GameStateHomeLoan {
            bal: l.bal,
            rate: l.rate,
            pay: l.pay,
            left: l.left,
            months: l.months,
            bank: l.bank.clone(),
        };
        Some(owed(&p.id, label(p).into(), true, l, p.city.as_deref()))
    });
    own.into_iter().chain(lets).collect()
}
#[derive(Serialize)]
struct Family {
    /// chance a month of meeting someone, and of conceiving at your age
    meet: f64,
    conceive: f64,
    /// what a child costs a month, and your part of what yours do
    child: f64,
    share: f64,
    leave: bool,
}
#[derive(Serialize)]
pub struct Page {
    /// your day job's pay after tax, and all that comes in a month
    pay: f64,
    income: f64,
    /// food and going out, bills, the home, lodgers' rent (already off the home), the car, and everything
    daily: f64,
    bills: f64,
    housing: f64,
    lodgers: f64,
    car: f64,
    out: f64,
    /// less coming in than going out, and nothing saved
    worried: bool,
    /// what your homes and your car do to your morale
    morale: f64,
    /// market rent of the home you live in, what selling it leaves you, and what the movers charge
    rent: f64,
    sale: f64,
    movers: f64,
    /// buying the home you rent, 20% down over 30 years
    buy: Option<Deal>,
    /// what you own: the home, the homes you let, the car, other accounts, and all of it with your savings
    home: f64,
    lets: f64,
    drives: f64,
    others: f64,
    worth: f64,
    /// rooms and bathrooms where you live
    rooms: (f64, f64),
    props: HashMap<String, Let>,
    mortgages: Vec<Owed>,
    family: Family,
}
pub fn page(s: &GameState) -> Page {
    let own = match &s.company {
        Some(_) => s.founder().map_or(0.0, |i| *s.people[i].salary),
        None => 0.0,
    };
    let props = s.props.iter().flatten().map(|p| {
        let m = month(s, p);
        let fr = p.fr.map_or(1.0, |f| f.0);
        let at = p.city.as_deref().unwrap_or(HOME_CITY);
        let shown = Let {
            name: label(p),
            net: m.rent - m.costs - m.pay - m.tax,
            rent: m.rent,
            costs: m.costs,
            label: costs_label(tables().city_country(at)),
            pay: m.pay,
            tax: m.tax,
            market: round((s.rent_of(&p.type_) * fr) / 5.0) * 5.0,
            buyout: buyout(s, p),
            sale: crate::personal::net_sale(p).1,
        };
        (p.id.clone(), shown)
    });
    let rented = !s.home.own && tables().homes.get(&s.home.id).is_some_and(|h| h.buy);
    let kids = s.family.as_ref().and_then(|f| f.leave.as_ref());
    Page {
        pay: s.income() - own,
        income: s.income(),
        daily: s.daily_living(),
        bills: s.utilities(),
        housing: s.housing(),
        lodgers: s.lodgers(),
        car: s.car_cost(),
        out: s.living_cost(),
        worried: s.money_stress(),
        morale: home_comfort(s),
        rent: s.home_rent(),
        sale: home_sale(s),
        movers: movers(s),
        buy: rented.then(|| {
            let f = s.home.f.map_or(1.0, |f| f.0);
            deal(s, &s.home.id, s.home_city(), (30.0, 0.2, f), true)
        }),
        home: own_equity(s),
        lets: lets_equity(s),
        drives: car_worth(s),
        others: others(s),
        worth: private_worth(s),
        rooms: {
            let usual = tables().homes.get(&s.home.id).map_or(0.0, |h| h.m2);
            let (rooms, baths) = rooms_of(&s.home.id, s.home.m2.map_or(usual, |m| m.0));
            let or = |own: Option<Num>, usual: f64| own.map_or(usual, |v| v.0);
            (or(s.home.rooms, rooms), or(s.home.baths, baths))
        },
        props: props.collect(),
        mortgages: mortgages(s),
        family: Family {
            meet: meet(),
            conceive: conceive(s),
            child: child_cost(s.year()),
            share: s.kids_cost(),
            leave: kids.is_some_and(|l| (*l.from..=*l.to).contains(&*s.day)),
        },
    }
}

/// What a country takes from a year's pay.
#[derive(Serialize)]
pub struct Taxes {
    pub ss: f64,
    pub tax: f64,
    pub levy: f64,
    pub net: f64,
    pub rate: f64,
    /// false: Spain's rules, scaled to local pay
    pub own: bool,
}
pub fn taxes(cc: &str, y: f64, gross: f64) -> Taxes {
    let due = pay_taxes(cc, y, gross);
    Taxes {
        net: gross - due.ss - due.tax - due.levy,
        rate: tax_rate(cc, y, gross),
        own: tables().pit.get(cc).is_some(),
        ss: due.ss,
        tax: due.tax,
        levy: due.levy,
    }
}

/// Your legacy: what you own and your part of the company, in euros of the year you started.
#[derive(Serialize)]
pub struct Legacy {
    worth: f64,
    stake: f64,
    share: f64,
    company: f64,
    score: f64,
    from: f64,
    /// the ways to end the story that are open now
    ways: Vec<&'static str>,
}
pub fn legacy(s: &GameState) -> Legacy {
    let sold = s.ended.as_ref().is_some_and(|e| e.k == "sale");
    let (worth, share, company) = (private_worth(s), my_share(s), company_value(s));
    let stake = if sold { 0.0 } else { share * company };
    Legacy {
        worth,
        stake,
        share,
        company,
        score: legacy_score(s, worth + stake),
        from: first_year(s),
        ways: endings(s),
    }
}
