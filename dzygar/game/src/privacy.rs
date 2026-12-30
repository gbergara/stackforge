//! Data breaches: how often, what they cost, and the fine (`src/engine/privacy.ts`).
use crate::feed::{feed, msg};
use crate::js::{euros, exp, grouped, pow, round, text};
use crate::json::Num;
use crate::money::{exchange, spend};
use crate::permits::today;
use crate::reliability::ops_needed;
use crate::state::{GameState, GameStateBreache, Product};
use crate::tables::tables;

/// What good security takes off the cost (IBM and Ponemon 2023).
const SECURITY_SAVES: f64 = 1.76 / 4.45;
/// Days to find and contain a breach, and how many security work takes off.
const LIFECYCLE: f64 = 277.0;
const FASTER: f64 = 108.0;
/// Chance of a breach in two years.
const TWO_YEARS: f64 = 0.279;
const RECORDS: f64 = 24_615.0;
/// A product with fewer users isn't a target.
const TARGET: f64 = 10_000.0;

/// How much of the security work a product needs gets done, from 0 to 1.
pub fn security(p: &Product) -> f64 {
    (p.sec_avg.map_or(0.0, |v| v.0) / ops_needed(p)).min(1.0)
}
fn law(s: &GameState) -> &'static str {
    let day = today(s);
    let own = s.company.as_ref().and_then(|c| c.cc.as_deref());
    let cc = own.unwrap_or_else(|| s.head_country());
    match cc {
        _ if day >= 20_180_525.0 && tables().permits.eea_from.contains_key(cc) => "gdpr",
        "ES" if day >= 20_110_306.0 => "lopd2011",
        "ES" if day >= 20_000_114.0 => "lopd",
        _ => "none",
    }
}
fn fine(s: &GameState, law: &str) -> f64 {
    match law {
        "none" => 0.0,
        "lopd" => 60_101.21,
        "lopd2011" => 40_001.0,
        _ => {
            let last = &s.monthly[s.monthly.len().saturating_sub(12)..];
            let revenue = last.iter().fold(0.0, |a, m| a + *m.rev);
            let y = s.year();
            // Spain's average fine
            let usual = if y <= 2_019.0 {
                48_000.0
            } else if y >= 2_022.0 {
                55_000.0
            } else {
                48_000.0 + (7_000.0 * (y - 2_019.0)) / 3.0
            };
            round(usual).min((0.02 * revenue).max(10e6))
        }
    }
}

pub fn privacy(s: &mut GameState) {
    if s.company.is_none() {
        return;
    }
    let known = |p: &&Product| p.stage != "dev" && *p.users >= TARGET;
    let all: Vec<(usize, f64)> = s
        .products
        .iter()
        .enumerate()
        .filter(|(_, p)| known(p))
        .map(|(i, p)| (i, *p.users))
        .collect();
    let Some(first) = all.first().copied() else {
        return;
    };
    if !s.rng().chance(1.0 - pow(1.0 - TWO_YEARS, 1.0 / 24.0)) {
        return;
    }
    let total = all.iter().fold(0.0, |a, x| a + x.1);
    let mut left = s.rng().range(0.0, total);
    let hit = all.iter().find(|(_, users)| {
        left -= users;
        left <= 0.0
    });
    let (at, users) = hit.copied().unwrap_or(first);
    let records = round(users.min(RECORDS * exp(s.rng().gauss(-0.32, 0.8))));
    breach(s, at, records);
}
fn breach(s: &mut GameState, at: usize, records: f64) {
    let y = s.year();
    let p = &s.products[at];
    let (level, name) = (security(p), p.name.clone());
    // [#172] cost against records on a log-log scale (Verizon DBIR 2015), in dollars of 2015
    let dollars = 25_450.0 * pow(records.max(1.0) / 100.0, 0.4235) * pow(1.025, y - 2_015.0);
    let cost = dollars / exchange("US", y).unwrap_or(1.1);
    let cost = round(cost * (1.0 - SECURITY_SAVES * level));
    let law = law(s);
    let fine = fine(s, law);
    let note = format!("Data breach at {name}: {} records", text(records));
    spend(s, "Legal & admin|Data breach", cost, note, false);
    if fine != 0.0 {
        let note = format!("Data protection fine for the breach at {name}");
        spend(s, "Legal & admin|Data protection fine", fine, note, false);
    }
    s.breaches.get_or_insert_default().push(GameStateBreache {
        d: s.day,
        prod: name.clone(),
        records: Num(records),
        cost: Num(cost),
        fine: Num(fine),
        law: law.into(),
        days: Some(Num(round(LIFECYCLE - FASTER * level))),
    });
    let mut params = vec![("v0", grouped(records).into()), ("v1", euros(cost).into())];
    if law != "none" {
        params.push(("v2", euros(fine).into()));
    }
    let body = match law {
        "gdpr" => {
            "{{v0}} users' personal data leaked. The response, the letters to users and the customers who leave cost {{v1}}. Under the GDPR you notified the data protection authority within 72 hours; its fine: {{v2}}."
        }
        "none" => {
            "{{v0}} users' personal data leaked. The response, the letters to users and the customers who leave cost {{v1}}. No data protection fine applies to your company yet."
        }
        _ => {
            "{{v0}} users' personal data leaked. The response, the letters to users and the customers who leave cost {{v1}}. Under the LOPD, data kept without proper security is a serious infringement: the AEPD fines you {{v2}}."
        }
    };
    let head = msg("Data breach at {{name}}", &[("name", name.into())]);
    feed(s, "bad", head, msg(body, &params), None, None);
}
