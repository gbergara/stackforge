//! Homes you let out, and what offices are worth at the end of a month.
use serde::Serialize;
use serde_json::json;

use crate::feed::{Value, feed, msg};
use crate::hr::capacity;
use crate::js::{euros, exp, fixed, pow, round, text};
use crate::json::Num;
use crate::leavers::first_word;
use crate::living::tax_rate;
use crate::money::exchange;
use crate::offices::city_price;
use crate::state::{FeedMessage, GameState, Office, Property};
use crate::tables::{HOME_CITY, interp, tables};

/// Days before the same advice comes again.
const AGAIN: f64 = 365.0;

/// Tax on owning a home a year.
fn yearly_tax(cc: &str, value: f64, m2: f64, y: f64) -> f64 {
    let polish = [
        (1998.0, 0.43),
        (2004.0, 0.54),
        (2010.0, 0.65),
        (2015.0, 0.75),
        (2020.0, 0.81),
        (2023.0, 1.0),
        (2024.0, 1.15),
    ];
    value
        * match cc {
            "PL" => {
                return (m2 * interp(&polish.to_vec(), y)) / exchange("PL", y).unwrap_or(4.3);
            }
            "ES" | "FR" => 0.004,
            "DE" => 0.002,
            "PT" if y >= 2004.0 => 0.004,
            "PT" => 0.008,
            "GB" => 0.0,
            "NL" | "RO" => 0.001,
            "IE" if y >= 2013.0 => 0.0018,
            "IE" => 0.0,
            "US" => 0.011,
            _ => 0.003,
        }
}
/// Tax on a month's rent: gross, after costs and interest, and what you own of the home.
fn rent_tax(cc: &str, gross: f64, net: f64, y: f64, equity: f64) -> f64 {
    let scale = |x: f64| tax_rate(cc, y, x.max(0.0) * 12.0) * x.max(0.0);
    match cc {
        "ES" => {
            let part = match y {
                _ if y >= 2007.0 => 0.4,
                _ if y >= 2003.0 => 0.5,
                _ => 1.0,
            };
            net.max(0.0) * part * 0.24
        }
        "PL" if y < 1999.0 => {
            let rate = tax_rate("PL", y, net.max(0.0) * 12.0);
            (if rate == 0.0 { 0.19 } else { rate }) * net.max(0.0)
        }
        "PL" if y >= 2023.0 => {
            let cap = 100_000.0 / 12.0 / exchange("PL", y).unwrap_or(4.3);
            gross.min(cap) * 0.085 + (gross - cap).max(0.0) * 0.125
        }
        "PL" => gross * 0.085,
        "FR" => {
            let social = match y {
                _ if y >= 2018.0 => 0.172,
                _ if y >= 2012.0 => 0.155,
                _ if y >= 2005.0 => 0.11,
                _ => 0.1,
            };
            scale(gross * 0.7) + gross * 0.7 * social
        }
        "IT" if y >= 2011.0 => gross * 0.21,
        "IT" => scale(gross * 0.85),
        "PT" if y >= 2013.0 => net.max(0.0) * 0.28,
        "NL" if y >= 2001.0 => (equity.max(0.0) * 0.012) / 12.0,
        "RO" => {
            let part = if y >= 2023.0 { 0.8 } else { 0.6 };
            let rate = match y {
                _ if y >= 2018.0 => 0.1,
                _ if y >= 2005.0 => 0.16,
                _ => 0.2,
            };
            gross * part * rate
        }
        _ => scale(net),
    }
}

/// The fee for repaying a mortgage early, as a share of what's repaid.
pub fn early_rate(cc: &str, y: f64, months: f64, rate: f64) -> f64 {
    let from = |year: f64, now: f64, before: f64| if y >= year { now } else { before };
    match cc {
        "ES" => 0.0025,
        "PL" if months < 36.0 => 0.03,
        "FR" => (rate / 2.0).min(0.03),
        "DE" if months < 120.0 => 0.02,
        "GB" if months < 60.0 => 0.02,
        "PL" | "DE" | "GB" | "IE" | "US" => 0.0,
        "IT" => from(2_007.0, 0.0, 0.01),
        "PT" => from(2_007.0, 0.005, 0.01),
        "NL" => 0.01,
        "RO" => from(2_010.0, 0.0, 0.01),
        _ => 0.005,
    }
}
pub fn rooms_of(kind: &str, m2: f64) -> (f64, f64) {
    let size = m2.max(0.0);
    match kind {
        "room" | "studio" => (1.0, 1.0),
        "house" => (
            round((size - 25.0) / 27.0).clamp(3.0, 7.0),
            if size >= 180.0 { 3.0 } else { 2.0 },
        ),
        _ => (
            round((size - 20.0) / 28.0).clamp(1.0, 6.0),
            if size >= 140.0 { 2.0 } else { 1.0 },
        ),
    }
}
/// The kind of home, without its size: "Two-bedroom flat".
pub fn home_kind(id: &str) -> Option<&'static str> {
    let l = &tables().homes.get(id)?.l;
    Some(l.split(',').next().unwrap_or(l))
}
/// How a home you let is called.
pub fn label(p: &Property) -> String {
    let home = home_kind(&p.type_).unwrap_or("flat").to_lowercase();
    let Some(m2) = p.m2.filter(|m| **m != 0.0 && p.type_ != "room") else {
        return format!("{home} in {}", p.area);
    };
    let (rooms, baths) = rooms_of(&p.type_, *m2);
    let or = |own: Option<Num>, usual: f64| text(own.map_or(usual, |v| v.0));
    format!(
        "{home} · {} rooms · {} baths · {} m² in {}",
        or(p.rooms, rooms),
        or(p.baths, baths),
        text(*m2),
        p.area
    )
}

/// A month of a home you let.
pub struct Month {
    pub rent: f64,
    pub costs: f64,
    pub pay: f64,
    pub tax: f64,
}
/// What a home costs its owner a month: community fees, property tax and upkeep.
pub fn owner_costs(
    s: &GameState,
    kind: &str,
    at: Option<&str>,
    m2: Option<f64>,
    value: f64,
) -> f64 {
    let id = at.unwrap_or(HOME_CITY);
    let cities = &tables().cities;
    let cc = tables().city_country(id);
    let usual = tables().homes.get(kind).map_or(0.0, |h| h.m2);
    let pay_in = |id: &str| cities.get(id).map_or(1.0, |c| c.pay);
    let local = if cc == "ES" {
        1.0
    } else {
        pay_in(id) / pay_in(HOME_CITY)
    };
    let tax = yearly_tax(cc, value, m2.unwrap_or(usual), s.year());
    let prices = pow(1.025, s.year_part() - 1998.0);
    round((25.0 + 0.25 * usual) * prices * local + (tax + value * 0.005) / 12.0)
}
pub fn month(s: &GameState, p: &Property) -> Month {
    let owed = |t: &&crate::state::PropertyTenant| *t.arrears != 0.0;
    let paying = p.tenant.as_ref().filter(|t| !owed(t));
    let rent = paying.map_or(0.0, |t| *t.rent);
    let cc = tables().city_country(p.city.as_deref().unwrap_or(HOME_CITY));
    let (y, value) = (s.year(), *p.value);
    let m2 = p.m2.map(|m| m.0);
    let costs = owner_costs(s, &p.type_, p.city.as_deref(), m2, value);
    let loan = p.loan.as_ref();
    let interest = loan.map_or(0.0, |l| (*l.bal * *l.rate) / 12.0);
    let equity = value - loan.map_or(0.0, |l| *l.bal);
    Month {
        rent,
        costs,
        pay: loan.map_or(0.0, |l| *l.pay),
        tax: round(rent_tax(cc, rent, rent - costs - interest, y, equity)),
    }
}

pub fn mortgage_rate(s: &GameState) -> f64 {
    let path = [
        (1998.0, 5.5),
        (1999.0, 4.7),
        (2000.0, 5.8),
        (2003.0, 3.6),
        (2006.0, 4.5),
        (2008.0, 5.8),
        (2009.0, 2.8),
        (2013.0, 3.2),
        (2016.0, 2.0),
        (2021.0, 1.5),
        (2023.0, 3.8),
        (2025.0, 3.0),
    ];
    interp(&path.to_vec(), s.year_part()) / 100.0
}

/// How an office's state reads, and what it does to the price.
pub fn condition(cond: f64) -> (&'static str, f64) {
    match cond {
        _ if cond >= 92.0 => ("Prime", 1.35),
        _ if cond >= 80.0 => ("Renovated", 1.15),
        _ if cond >= 55.0 => ("Ready to use", 1.0),
        _ => ("Needs work", 0.75),
    }
}
/// What a building is worth, from the market price of its size and area and what changes it.
#[derive(Serialize)]
pub struct Estimate {
    pub value: f64,
    base: f64,
    parts: Vec<Part>,
}
#[derive(Serialize)]
pub struct Part {
    l: FeedMessage,
    f: f64,
    why: FeedMessage,
}
pub fn part(l: FeedMessage, f: f64, why: FeedMessage) -> Part {
    Part { l, f, why }
}
impl Estimate {
    pub fn new(base: f64, parts: Vec<Part>) -> Self {
        let value = parts.iter().fold(base, |a, p| a * p.f);
        Self {
            value: round(value / 500.0) * 500.0,
            base,
            parts,
        }
    }
}
/// What investors ask of an office's rent a year.
const YIELD: f64 = 0.07;
/// What an office is worth: its size at the city's price, its condition, its tenant and its own ups and downs.
pub fn estimate(s: &GameState, o: &Office) -> Estimate {
    let square = tables().cities.get(&o.city);
    let base = *o.m2 * square.map_or(0.0, |c| city_price(s, c));
    let (state, f) = condition(*o.cond);
    let mut parts = vec![part(
        msg("Condition: {{v}}", &[("v", msg(state, &[]).into())]),
        f,
        msg(
            "{{v0}}/100; wears ≈3 points a year, renovate to restore",
            &[("v0", round(*o.cond).into())],
        ),
    )];
    if let Some(x) = o.sublet.as_ref().filter(|x| x.whole == Some(true)) {
        let year = *x.rent * 12.0;
        let income = year / YIELD;
        parts.push(part(
            msg("Let to {{v0}}", &[("v0", x.who.clone().into())]),
            (0.5 + (0.5 * income) / (base * f)).clamp(0.8, 1.3),
            msg(
                "investors pay for the income: {{v0}}k a year at a {{v1}}% yield is worth {{v2}}k",
                &[
                    ("v0", round(year / 1_000.0).into()),
                    ("v1", round(YIELD * 100.0).into()),
                    ("v2", round(income / 1_000.0).into()),
                ],
            ),
        ));
    }
    if let Some(own) = o.idio.filter(|x| **x != 0.0) {
        let why = "its own ups and downs around the city index (Case & Shiller 1987)";
        parts.push(part(msg("This building", &[]), exp(*own), msg(why, &[])));
    }
    Estimate::new(base, parts)
}

/// The end of a month for what you own: prices move, someone suggests selling, and office mortgages go down.
pub fn offices_month(s: &mut GameState) {
    own_ways(s);
    office_tips(s);
    home_tips(s);
    for i in 0..s.offices.len() {
        if !s.offices[i].own {
            continue;
        }
        let value = estimate(s, &s.offices[i]).value;
        let o = &mut s.offices[i];
        o.value = Num(value);
        let Some(l) = &mut o.loan else {
            continue;
        };
        let interest = (*l.bal * *l.rate) / 12.0;
        *l.left -= 1.0;
        l.bal = Num(if *l.left <= 0.0 {
            0.0
        } else {
            (*l.bal - (*l.pay - interest)).max(0.0)
        });
        if *l.bal <= 0.0 {
            o.loan = None;
            let head = msg("{{name}} is paid off", &[("name", o.name.clone().into())]);
            feed(
                s,
                "good",
                head,
                msg("No more office mortgage.", &[]),
                None,
                None,
            );
        }
    }
}
/// Every building goes its own way around the city's index (Case & Shiller 1987).
fn own_ways(s: &mut GameState) {
    let mut r = crate::rng::Rng::of(&mut s.rng, &mut s.draws);
    let mut step = |x: &mut Option<Num>| {
        *x = Some(Num(0.9 * x.map_or(0.0, |v| v.0) + r.gauss(0.0, 0.012)));
    };
    s.offices
        .iter_mut()
        .filter(|o| o.own)
        .for_each(|o| step(&mut o.idio));
    s.props.iter_mut().flatten().for_each(|p| step(&mut p.idio));
    if s.home.own {
        step(&mut s.home.idio);
    }
}

fn sell_or_keep(
    net: f64,
    action: serde_json::Value,
) -> Vec<(crate::state::FeedMessage, serde_json::Value)> {
    vec![
        (
            msg("Sell for ≈ {{v0}}", &[("v0", euros(net).into())]),
            action,
        ),
        (msg("Keep it", &[]), json!({ "t": "noop" })),
    ]
}
/// Finance notices an empty or let office that has gone up a lot.
fn office_tips(s: &mut GameState) {
    let finance = capacity(s, "finance");
    if finance.cap == 0.0 || s.offices.len() <= 1 {
        return;
    }
    let day = *s.day;
    let first = first_word(&finance.who);
    for i in 0..s.offices.len() {
        let o = &s.offices[i];
        if !o.own || o.tip_day.is_some_and(|d| day - *d < AGAIN) {
            continue;
        }
        let bought = || {
            let r = s.prop_hist.as_ref()?.get(&format!("o:{}", o.id))?;
            r.ev.first()?.v
        };
        let paid = o.paid.or_else(bought).unwrap_or(o.value);
        let owed = o.loan.as_ref().map_or(0.0, |l| *l.bal);
        let net = round(*o.value * 0.95 - owed);
        let gain = *o.value / paid.max(1.0) - 1.0;
        let main = s.headquarters().map(|h| &h.id);
        let idle = !s
            .people
            .iter()
            .any(|p| p.office.as_ref().or(main) == Some(&o.id));
        let tenant = o.sublet.as_ref().filter(|x| x.whole == Some(true));
        let now = match tenant {
            _ if idle => msg("Nobody works there.", &[]),
            Some(x) => msg(
                "It's let to {{who}} for {{v1}} a month.",
                &[("who", x.who.clone().into()), ("v1", euros(*x.rent).into())],
            ),
            None => msg("", &[]),
        };
        let tell = gain >= 0.25 && (idle || tenant.is_some());
        let after: Value = if o.loan.is_some() {
            msg(" and the mortgage", &[]).into()
        } else {
            "".into()
        };
        let (name, value, id) = (o.name.clone(), *o.value, o.id.clone());
        let o = &mut s.offices[i];
        o.paid = Some(paid);
        if !tell {
            continue;
        }
        o.tip_day = Some(Num(day));
        let head = msg(
            "{{first}}: {{name}} is worth {{v2}}% more than you paid",
            &[
                ("first", first.clone().into()),
                ("name", name.into()),
                ("v2", round(gain * 100.0).into()),
            ],
        );
        let body = msg(
            "Estimated at {{v0}} against {{v1}}. {{v2}} Selling now would bring about {{v3}} after fees{{v4}}.",
            &[
                ("v0", euros(value).into()),
                ("v1", euros(*paid).into()),
                ("v2", now.into()),
                ("v3", euros(net).into()),
                ("v4", after),
            ],
        );
        let choices = sell_or_keep(net, json!({ "t": "leaveOffice", "id": id }));
        feed(s, "decision", head, body, Some(choices), None);
    }
}
/// The estate agent: a home that has gone up a lot, or earns less than its mortgage costs.
fn home_tips(s: &mut GameState) {
    let day = *s.day;
    let rate = mortgage_rate(s);
    for i in 0..s.props.as_ref().map_or(0, Vec::len) {
        let Some(p) = s.props.as_ref().map(|all| &all[i]) else {
            return;
        };
        if p.tip_day.is_some_and(|d| day - *d < AGAIN) {
            continue;
        }
        let m = month(s, p);
        let (value, paid) = (*p.value, *p.paid);
        let gain = if paid == 0.0 { 0.0 } else { value / paid - 1.0 };
        let paying = p.tenant.as_ref().filter(|t| *t.arrears == 0.0);
        let earns = paying.map(|_| ((m.rent - m.costs) * 12.0) / value.max(1.0));
        let rich = gain >= 0.3;
        if !rich && earns.is_none_or(|y| y >= rate) {
            continue;
        }
        let net = round(value * 0.97 - p.loan.as_ref().map_or(0.0, |l| *l.bal));
        let (why, more) = if rich {
            (
                msg(
                    " is worth {{v0}}% more than you paid",
                    &[("v0", round(gain * 100.0).into())],
                ),
                msg(
                    "Valued at {{v0}}; you paid {{v1}}.",
                    &[("v0", euros(value).into()), ("v1", euros(paid).into())],
                ),
            )
        } else {
            (
                msg(" earns less than a mortgage costs", &[]),
                msg(
                    "Rent after costs is {{v0}}% of its value a year, below today's mortgage rate of {{v1}}%: paying down debt or investing elsewhere would earn more.",
                    &[
                        ("v0", fixed(earns.unwrap_or_default() * 100.0, 1).into()),
                        ("v1", fixed(rate * 100.0, 1).into()),
                    ],
                ),
            )
        };
        let after: Value = if p.loan.is_some() {
            msg(" after the mortgage", &[]).into()
        } else {
            "".into()
        };
        let head = msg(
            "Estate agent: your {{v0}}{{v1}}",
            &[("v0", label(p).into()), ("v1", why.into())],
        );
        let body = msg(
            "{{v0}} Selling would leave you about {{v1}}{{v2}}.",
            &[
                ("v0", more.into()),
                ("v1", euros(net).into()),
                ("v2", after),
            ],
        );
        let choices = sell_or_keep(net, json!({ "t": "sellLet", "id": p.id }));
        if let Some(p) = s.props.as_mut().map(|all| &mut all[i]) {
            p.tip_day = Some(Num(day));
        }
        feed(s, "decision", head, body, Some(choices), None);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_country_taxes_homes_its_own_way() {
        let near = |a: f64, b: f64| assert!((a - b).abs() < 0.01, "{a} {b}");
        near(yearly_tax("ES", 33_000.0, 71.0, 2005.0), 132.0);
        assert!(yearly_tax("PL", 33_000.0, 71.0, 2005.0) < 20.0);
        near(yearly_tax("GB", 200_000.0, 70.0, 2010.0), 0.0);
        near(rent_tax("IT", 1_000.0, 600.0, 2015.0, 0.0), 210.0);
        near(rent_tax("NL", 1_000.0, 600.0, 2010.0, 120_000.0), 120.0);
        near(early_rate("FR", 2010.0, 12.0, 0.04), 0.02);
        near(early_rate("PL", 2010.0, 12.0, 0.04), 0.03);
    }
    #[test]
    fn rooms_follow_the_size() {
        assert_eq!(rooms_of("studio", 200.0), (1.0, 1.0));
        assert_eq!(rooms_of("house", 200.0), (6.0, 3.0));
        assert_eq!(rooms_of("flat", 76.0), (2.0, 1.0));
        assert_eq!(rooms_of("flat", 400.0), (6.0, 2.0));
    }
}
