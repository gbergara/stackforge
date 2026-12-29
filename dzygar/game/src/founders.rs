//! Founders of rival companies, and where they come from (`src/engine/founders.ts`, `src/engine/expansion.ts`).
use core::f64::consts::PI;

use crate::js::pow;
use crate::state::{Founder, GameState};
use crate::tables::{Geo, tables};

const EARTH_KM: f64 = 6_371.0;
/// Gravity model: how fast distance weakens ties (Disdier & Head 2008).
const DISTANCE: f64 = 0.9;
/// Years the size of each economy is known for.
const GDP_YEARS: [f64; 10] = [
    1998.0, 2001.0, 2004.0, 2007.0, 2010.0, 2013.0, 2016.0, 2019.0, 2022.0, 2024.0,
];

/// Kilometres between two capitals; within a country, the mean distance across it.
pub fn distance(a: &Geo, b: &Geo) -> f64 {
    if a.cc == b.cc {
        return 0.67 * (a.area / PI).sqrt();
    }
    let rad = |d: f64| (d * PI) / 180.0;
    let (dl, dn) = (rad(b.lat - a.lat), rad(b.lon - a.lon));
    let h = pow((dl / 2.0).sin(), 2.0)
        + rad(a.lat).cos() * rad(b.lat).cos() * pow((dn / 2.0).sin(), 2.0);
    2.0 * EARTH_KM * h.sqrt().min(1.0).asin()
}

/// An economy's size that year, in billions of dollars.
pub fn economy(g: &Geo, y: f64) -> f64 {
    let Some((first, last)) = g.gdp.first().zip(g.gdp.last()) else {
        return 0.0;
    };
    if y <= GDP_YEARS[0] {
        return *first;
    }
    for i in 1..GDP_YEARS.len() {
        let (y0, y1) = (GDP_YEARS[i - 1], GDP_YEARS[i]);
        if y <= y1 {
            return g.gdp[i - 1] + ((g.gdp[i] - g.gdp[i - 1]) * (y - y0)) / (y1 - y0);
        }
    }
    *last
}

/// Whether a company from one country has an office in another: it opens one where sales would pay for it
/// (Melitz 2003 with the gravity model). Borders cost ten times the trade (McCallum 1995).
pub fn has_office(from: &str, to: &str, revenue: f64, y: f64) -> bool {
    if from == to {
        return true;
    }
    let geo = |cc: &str| tables().geo.get(cc);
    let (Some(a), Some(b)) = (geo(from), geo(to)) else {
        return false;
    };
    let pull = |to: &Geo| {
        let d = distance(a, to);
        if d > 0.0 {
            economy(to, y) / pow(d, DISTANCE)
        } else {
            0.0
        }
    };
    let home = pull(a);
    let fee = 1e6 * pow(1.025, y - 1998.0);
    home != 0.0 && revenue > 0.0 && revenue * (pull(b) / (10.0 * home)) >= fee
}
/// A country someone in `home` deals with: large and near ones more often. `u` is a random number under 1.
pub fn origin(home: &str, y: f64, u: f64) -> &str {
    let Some(from) = tables().geo.get(home) else {
        return home;
    };
    let pull = |to: &Geo| {
        let d = distance(from, to);
        if d > 0.0 {
            economy(to, y) / pow(d, DISTANCE)
        } else {
            0.0
        }
    };
    let all: Vec<(&'static str, f64)> = tables()
        .geo
        .rows
        .iter()
        .map(|g| (g.cc.as_str(), pull(g)))
        .collect();
    let total = all.iter().fold(0.0, |a, x| a + x.1);
    if total == 0.0 {
        return home;
    }
    let mut left = u * total;
    for (cc, w) in all {
        left -= w;
        if left <= 0.0 {
            return cc;
        }
    }
    home
}

/// How a woman's surname ends where it differs.
fn female_surname(cc: &str, x: &str) -> String {
    let swap = |list: &[(&str, &str)]| {
        let hit = list
            .iter()
            .find_map(|(end, with)| Some(format!("{}{with}", x.strip_suffix(end)?)));
        hit.unwrap_or_else(|| x.to_owned())
    };
    match cc {
        "PL" => swap(&[("ski", "ska"), ("cki", "cka"), ("dzki", "dzka")]),
        "CZ" | "SK" if x.ends_with('ý') => swap(&[("ý", "á")]),
        "CZ" | "SK" if x.ends_with("ová") || x.ends_with('á') => x.to_owned(),
        "CZ" | "SK" if x.ends_with('a') => swap(&[("a", "ová")]),
        "CZ" | "SK" => format!("{x}ová"),
        "LT" => swap(&[
            ("ius", "ienė"),
            ("as", "ienė"),
            ("is", "ienė"),
            ("us", "ienė"),
        ]),
        "LV" => {
            // each rule applies to what the one before left
            let one = x
                .strip_suffix('š')
                .map_or_else(|| x.to_owned(), |b| format!("{b}a"));
            let two = one
                .strip_suffix("ons")
                .map_or_else(|| one.clone(), |b| format!("{b}one"));
            two.strip_suffix('s')
                .map_or_else(|| two.clone(), |b| format!("{b}a"))
        }
        "MK" => swap(&[("ski", "ska")]),
        "IS" => swap(&[("sson", "sdóttir")]),
        "TM" => swap(&[("ýew", "ýewa"), ("ow", "owa"), ("ew", "ewa")]),
        "BG" | "RU" | "KZ" | "UZ" | "KG" | "BY" | "AZ" | "TJ" => {
            swap(&[("ov", "ova"), ("ev", "eva"), ("in", "ina")])
        }
        "UA" => swap(&[("skyi", "ska"), ("ov", "ova"), ("ev", "eva"), ("in", "ina")]),
        "GR" => swap(&[("os", "ou"), ("is", "i"), ("as", "a")]),
        _ => x.to_owned(),
    }
}
pub fn full_name(cc: &str, first: &str, last: &str) -> String {
    if tables().female.contains(first) {
        format!("{first} {}", female_surname(cc, last))
    } else {
        format!("{first} {last}")
    }
}

/// Someone who starts a company near ours.
pub fn founder(s: &mut GameState) -> Founder {
    let near = if s.company.is_some() {
        let city = s.headquarters().map(|o| o.city.as_str());
        city.map_or(s.home_country(), |c| tables().city_country(c))
            .to_owned()
    } else {
        s.founder()
            .map_or_else(|| "ES".into(), |i| s.people[i].cc.clone())
    };
    let (y, u) = (s.year(), s.rng().next());
    let names = |cc: &str| tables().names.get(cc);
    let names = names(origin(&near, y, u))
        .or_else(|| names(&near))
        .or_else(|| names("ES"));
    let names = names.unwrap_or(&tables().names.rows[0]);
    let first = names.first[s.rng().index(names.first.len())].as_str();
    let last = names.last[s.rng().index(names.last.len())].as_str();
    let styles = ["prospector", "analyzer", "defender", "reactor"];
    Founder {
        name: full_name(&names.cc, first, last),
        cc: names.cc.clone(),
        style: styles[s.rng().index(styles.len())].to_owned(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn surnames_follow_the_country() {
        assert_eq!(female_surname("PL", "Kamiński"), "Kamińska");
        assert_eq!(female_surname("LV", "Bērziņš"), "Bērziņa");
        assert_eq!(female_surname("CZ", "Novák"), "Nováková");
        assert_eq!(female_surname("GR", "Pappas"), "Pappa");
        assert_eq!(female_surname("ES", "García"), "García");
    }

    #[test]
    fn madrid_is_nearer_lisbon_than_berlin() {
        let at = |cc| tables().geo.get(cc).unwrap();
        assert!(distance(at("ES"), at("PT")) < distance(at("ES"), at("DE")));
        assert!((490.0..520.0).contains(&distance(at("ES"), at("PT"))));
    }
}
