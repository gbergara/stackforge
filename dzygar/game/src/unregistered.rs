//! Working without registering: what builds up, and the day an inspector calls.
use crate::feed::{feed, msg};
use crate::js::{euros, fixed, round, text};
use crate::json::{Map, Num};
use crate::living::{net_yearly, pay_index};
use crate::money::{informal_limit, spend};
use crate::outsourcing::security_rate;
use crate::state::{GameState, GameStateCompany, GameStateEntitie};
use crate::tables::{SelfScheme, interp, tables};

/// Clients report what they pay someone above this in a year (form 347).
pub const REPORTED: f64 = 3_005.06;
/// The year the schemes' amounts are written in.
const SCHEME_YEAR: f64 = 2_024.0;

/// What the self-employed pay in a country that year, and how pay there compares with the scheme's year.
pub fn scheme(cc: &str, y: f64) -> Option<(&'static SelfScheme, f64)> {
    let list = &tables().self_employed.get(cc)?.all;
    let now = list.iter().rev().find(|x| x.from <= y).unwrap_or(&list[0]);
    Some((now, pay_index(cc, y) / pay_index(cc, SCHEME_YEAR)))
}
pub fn scheme_name(cc: &str, y: f64) -> &'static str {
    match scheme(cc, y) {
        _ if cc == "ES" => "RETA",
        Some((x, _)) => &x.name,
        None => "self-employed contributions",
    }
}
/// A month's full contribution for someone who earns that much.
pub fn contribution(cc: &str, y: f64, monthly: f64) -> f64 {
    let base = interp(&tables().self_base, y);
    if cc == "ES" {
        let rate = match y {
            _ if y < 2009.0 => 0.265,
            _ if y < 2018.0 => 0.298,
            _ if y < 2023.0 => 0.3,
            _ => 0.312,
        };
        return round(base * rate);
    }
    let Some((x, k)) = scheme(cc, y) else {
        let least = base * (pay_index(cc, y) / pay_index("ES", y));
        return round(security_rate(cc, y) * monthly.max(least));
    };
    let year = monthly.max(0.0) * 12.0;
    let paid = x.bands.iter().fold(0.0, |a, (from, to, rate)| {
        let top = year.min(to.unwrap_or(f64::INFINITY) * k);
        a + (top - from * k).max(0.0) * rate
    });
    round((x.min * k).max(paid / 12.0))
}

pub fn unregistered(s: &mut GameState) {
    if s.company.is_some() {
        return;
    }
    let (y, cc) = (s.year(), s.home_country());
    let f = &mut s.informal;
    if *f.yr != y {
        (f.yr, f.inc, f.by) = (Num(y), Num(0.0), Map::new());
    }
    if *f.inc > informal_limit(y, cc) {
        *f.owed += 12.0 / 365.0;
    }
    if *f.owed <= 0.0 {
        return;
    }
    let odds = inspections(s) / 365.0;
    if s.rng().chance(odds) {
        inspection(s);
    }
}
/// Inspections to expect a year: more for each client who reported what they paid you.
pub fn inspections(s: &GameState) -> f64 {
    let (y, f) = (s.year(), &s.informal);
    if *f.owed <= 0.0 {
        return 0.0;
    }
    let online = |k: &str| k.starts_with("online:");
    let stores = f.by.iter().filter(|(k, _)| online(k));
    let stores = stores.fold(0.0, |a, (_, v)| a + **v);
    let told = f.by.iter().filter(|(k, v)| !online(k) && ***v > REPORTED);
    // from 2023 online platforms report their sellers too (DAC7)
    let told = told.count() as f64 + f64::from(y >= 2023.0 && stores > 2_000.0);
    0.1 + 0.45 * told
}

/// What you owe for the time you didn't register: contributions with a surcharge, and tax with a penalty.
pub fn back_bill(s: &GameState, surcharge: f64, penalty: f64) -> (f64, f64) {
    let (y, cc) = (s.year(), s.home_country());
    let (owed, untaxed) = (*s.informal.owed, *s.informal.untaxed);
    let full = contribution(cc, y, untaxed / 12.0);
    let contributions = round(owed * full * (1.0 + surcharge));
    let rate = if cc == "ES" {
        0.2
    } else if untaxed > 0.0 {
        (1.0 - net_yearly(cc, y, untaxed) / untaxed).max(0.1)
    } else {
        0.1
    };
    let more = if penalty == 0.0 { surcharge } else { penalty };
    (contributions, round(untaxed * rate * (1.0 + more)))
}
/// Pays the back bill. Returns the total.
pub fn settle(s: &mut GameState, surcharge: f64, penalty: f64, why: &str) -> f64 {
    let (y, cc) = (s.year(), s.home_country());
    let (owed, untaxed) = (*s.informal.owed, *s.informal.untaxed);
    let (contributions, tax) = back_bill(s, surcharge, penalty);
    let percent = |x: f64| text(round(x * 100.0));
    if contributions != 0.0 {
        let name = scheme_name(cc, y);
        let note = format!(
            "{} months of {name} + {}% {why}",
            fixed(owed, 1),
            percent(surcharge)
        );
        spend(s, "Taxes|Back social security", contributions, note, false);
    }
    if tax != 0.0 {
        let extra = if penalty == 0.0 {
            format!("{}% late surcharge", percent(surcharge))
        } else {
            format!("{}% penalty", percent(penalty))
        };
        let note = format!("Tax on {} undeclared + {extra}", euros(untaxed));
        spend(s, "Taxes|Back income tax", tax, note, false);
    }
    s.informal.owed = Num(0.0);
    s.informal.untaxed = Num(0.0);
    contributions + tax
}

/// Your company is a legal entity at home.
pub fn first_entity(s: &mut GameState) {
    if s.entities.is_none() {
        s.entities = Some(vec![GameStateEntitie {
            cc: s.head_country().into(),
            kind: "hq".into(),
            opened: s.day,
            ready: s.day,
        }]);
    }
}

fn inspection(s: &mut GameState) {
    let total = settle(s, 0.2, 0.5, "surcharge");
    let name = s.founder().map(|i| s.people[i].name.clone());
    s.company = Some(GameStateCompany {
        name: name.unwrap_or_default(),
        form: "sole".into(),
        founded: Num(s.year()),
        ..Default::default()
    });
    first_entity(s);
    s.reg_day = Some(s.day);
    s.no_plana = true;
    if let Some(t) = s.teams.first_mut().filter(|t| t.name == "Just me") {
        t.name = "Founding team".into();
    }
    let body = msg(
        "Your clients' tax returns showed payments to you. You've been registered as self-employed ex officio and must pay {{v0}}: back social security with a 20% surcharge, and the income tax you skipped plus a 50% penalty. No new-registrant discount for you.",
        &[("v0", euros(total).into())],
    );
    feed(s, "bad", msg("Labour inspection", &[]), body, None, None);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_self_employed_pay_their_countrys_scheme() {
        let near = |a: f64, b: f64| assert!((a - b).abs() < 5.0, "{a} {b}");
        near(contribution("DE", 2024.0, 1_000.0), 230.0); // the health-insurance floor
        near(contribution("DE", 2024.0, 4_000.0), 4_000.0 * 0.197);
        near(contribution("PT", 2024.0, 2_000.0), 2_000.0 * 0.214 * 0.7);
        // micro-entrepreneurs from 2009
        assert!(contribution("FR", 2008.0, 3_000.0) > contribution("FR", 2010.0, 3_000.0));
    }
}
