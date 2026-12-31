//! What letting someone go costs by law, by country (`src/engine/labour.ts`, `src/engine/data/world.ts`).
use crate::crew::is_founder;
use crate::js::round;
use crate::state::{GameState, Person};
use crate::tables::tables;

/// The country of someone's office, or of the main one.
pub fn office_country<'a>(s: &'a GameState, p: &Person) -> &'a str {
    let id = p.office.as_ref().filter(|id| !id.is_empty());
    let own = id.and_then(|id| s.offices.iter().find(|o| o.id == *id));
    own.map_or_else(|| s.head_country(), |o| tables().city_country(&o.city))
}
/// Whether the company can employ people in a country: a registered company there, its own or one it bought.
pub fn has_entity(s: &GameState, cc: &str) -> bool {
    entity(s, cc, true)
}
/// The same, or one whose papers are still on their way.
pub fn has_or_awaits(s: &GameState, cc: &str) -> bool {
    entity(s, cc, false)
}
fn entity(s: &GameState, cc: &str, ready: bool) -> bool {
    let day = if ready { *s.day } else { f64::INFINITY };
    let own = match &s.entities {
        Some(all) => {
            if all.iter().any(|e| e.cc == cc) {
                return all.iter().any(|e| e.cc == cc && *e.ready <= day);
            }
            false
        }
        None => {
            (s.company.is_some() && s.head_country() == cc)
                || s.offices
                    .iter()
                    .any(|o| tables().city_country(&o.city) == cc)
        }
    };
    // the first company bought in a country is the one that counts
    let mut bought = s.subs.iter().flatten();
    own || bought
        .find(|x| x.cc.as_deref() == Some(cc))
        .is_some_and(|x| *x.ready.unwrap_or(x.since) <= day)
}
/// How someone is engaged: employee, contractor, freelance or eor (employed through another company).
pub fn engaged<'a>(s: &GameState, p: &'a Person) -> &'a str {
    match p.eng.as_deref().filter(|e| !e.is_empty()) {
        Some(e) => e,
        None if !is_founder(p)
            && p.mode.as_deref() == Some("remote")
            && !p.cc.is_empty()
            && p.cc != office_country(s, p) =>
        {
            "contractor"
        }
        None => "employee",
    }
}
/// The country whose labour law applies.
pub fn employment_country<'a>(s: &'a GameState, p: &'a Person) -> &'a str {
    if !p.cc.is_empty() {
        let own = match p.eng.as_deref() {
            Some("eor") => true,
            Some("employee") => p.mode.as_deref() == Some("remote") && has_entity(s, &p.cc),
            _ => false,
        };
        if own {
            return &p.cc;
        }
    }
    office_country(s, p)
}

/// The value for the first limit the years are under, or the last one.
fn by_years(yrs: f64, steps: &[(f64, f64)], after: f64) -> f64 {
    let step = steps.iter().find(|(under, _)| yrs < *under);
    step.map_or(after, |(_, v)| *v)
}
const WEEK: f64 = 7.0;

/// Severance and notice owed for letting someone go today, in euros.
pub fn severance(s: &GameState, p: &Person, probation: bool, economic: bool) -> f64 {
    if probation {
        return 0.0;
    }
    let m = *p.salary;
    if !is_founder(p) && matches!(engaged(s, p), "contractor" | "freelance") {
        return m;
    }
    let d = (m * 12.0) / 365.0;
    let yrs = ((*s.day - *p.hired) / 365.0).max(0.0);
    let parts = owed(
        employment_country(s, p),
        yrs,
        m,
        d,
        s.year(),
        crate::permits::today(s),
        s.people.len(),
        economic,
    );
    round(
        parts
            .into_iter()
            .filter(|v| *v > 0.5)
            .fold(0.0, |a, v| a + v),
    )
}

/// The parts owed: a month's pay `m`, a day's `d`, after some years in a company of `staff` people.
fn owed(cc: &str, yrs: f64, m: f64, d: f64, y: f64, today: f64, staff: usize, economic: bool) -> Vec<f64> {
    let steps = |all: &[(f64, f64)], after: f64| by_years(yrs, all, after);
    match cc {
        "ES" if economic => vec![
            (12.0 * m).min(20.0 * d * yrs),
            if today < 20_100_919.0 { 30.0 } else { 15.0 } * d,
        ],
        "ES" => {
            let (days, cap) = if y < 2012.0 {
                (45.0, 42.0)
            } else {
                (33.0, 24.0)
            };
            vec![(cap * m).min(days * d * yrs)]
        }
        "PT" => {
            let days = by_years(y, &[(2012.0, 30.0), (2013.0, 20.0)], 12.0);
            let years = days * d * yrs;
            vec![
                if y < 2012.0 {
                    (3.0 * m).max(years)
                } else {
                    years
                },
                steps(&[(1.0, 15.0), (5.0, 30.0), (10.0, 60.0)], 75.0) * d,
            ]
        }
        "PL" => vec![
            steps(&[(0.5, 0.5), (3.0, 1.0)], 3.0) * m,
            if staff >= 20 {
                steps(&[(2.0, 1.0), (8.0, 2.0)], 3.0) * m
            } else {
                0.0
            },
        ],
        "EE" if y >= 2009.0 => vec![
            m,
            steps(&[(1.0, 15.0), (5.0, 30.0), (10.0, 60.0)], 90.0) * d,
        ],
        "EE" => vec![steps(&[(5.0, 2.0), (10.0, 3.0)], 4.0) * m, 2.0 * m],
        "UA" => vec![2.0 * m, m],
        "DE" => {
            let n = steps(
                &[
                    (2.0, 0.93),
                    (5.0, 1.0),
                    (8.0, 2.0),
                    (10.0, 3.0),
                    (12.0, 4.0),
                ],
                5.0,
            );
            let settles = staff >= 10 && yrs >= 0.5;
            vec![
                n * m,
                if settles {
                    0.5 * m * round(yrs).max(1.0)
                } else {
                    0.0
                },
            ]
        }
        "FR" => {
            let need = if y >= 2017.0 { 8.0 / 12.0 } else { 1.0 };
            let late = (yrs - 10.0).max(0.0);
            let months = if yrs < need {
                0.0
            } else if y >= 2017.0 {
                0.25 * yrs.min(10.0) + (1.0 / 3.0) * late
            } else if y >= 2008.0 {
                0.2 * yrs + (2.0 / 15.0) * late
            } else {
                0.1 * yrs
            };
            vec![steps(&[(0.5, 0.0), (2.0, 1.0)], 2.0) * m, months * m]
        }
        "GB" => {
            let cap = (350.0 + (y - 1998.0) * 17.0) * 1.15;
            let whole = yrs.floor();
            vec![
                (whole.clamp(1.0, 12.0) * m * 12.0) / 52.0,
                if yrs >= 2.0 {
                    whole.min(20.0) * ((m * 12.0) / 52.0).min(cap)
                } else {
                    0.0
                },
            ]
        }
        "IT" => {
            let (k, lo, hi) = if y < 2015.0 {
                (2.5, 5.0, 14.0)
            } else if y < 2018.0 {
                (2.0, 4.0, 24.0)
            } else {
                (2.0, 6.0, 36.0)
            };
            vec![
                m,
                0.0691 * 12.0 * m * yrs,
                f64::min(hi, f64::max(lo, k * yrs)) * m,
            ]
        }
        "IN" => {
            let half = 15.0 * d * yrs;
            vec![m, half, if yrs >= 5.0 { half } else { 0.0 }]
        }
        "MX" => vec![3.0 * m, 20.0 * d * yrs, 12.0 * d * yrs],
        "AR" => {
            let x = if (2020.0..2022.0).contains(&y) {
                2.0
            } else {
                1.0
            };
            vec![
                x * round(yrs).max(1.0) * m,
                if yrs < 5.0 { 1.0 } else { 2.0 } * m,
            ]
        }
        "BR" => {
            let more = if y >= 2011.0 {
                (3.0 * yrs.floor()).min(60.0)
            } else {
                0.0
            };
            vec![(30.0 + more) * d, 0.4 * 0.08 * (13.33 * m) * yrs]
        }
        "NG" | "SG" => vec![steps(&[(2.0, 0.25), (5.0, 0.5)], 1.0) * m],
        "NL" => vec![
            steps(&[(5.0, 1.0), (10.0, 2.0), (15.0, 3.0)], 4.0) * m,
            if y >= 2015.0 { 1.0 / 3.0 } else { 1.0 } * m * yrs,
        ],
        "IE" => {
            let weeks = 2.0 * yrs + if y < 2012.0 { 1.0 } else { 0.0 };
            vec![
                steps(&[(2.0, 0.25), (5.0, 0.5), (10.0, 1.0)], 1.5) * m,
                if yrs >= 2.0 {
                    ((m * 12.0) / 52.0).min(600.0) * weeks
                } else {
                    0.0
                },
            ]
        }
        "BE" if y >= 2014.0 => vec![(3.0 * yrs + 3.0).min(62.0) * WEEK * d],
        "BE" => vec![3.0 * (yrs / 5.0).ceil().max(1.0) * m],
        "CH" => vec![
            steps(&[(1.0, 1.0), (10.0, 2.0)], 3.0) * m,
            if yrs >= 20.0 { 2.0 * m } else { 0.0 },
        ],
        "AT" => vec![
            steps(&[(2.0, 1.5), (5.0, 2.0), (15.0, 3.0)], 4.0) * m,
            if y < 2003.0 && yrs >= 3.0 {
                steps(&[(5.0, 2.0), (10.0, 3.0), (15.0, 4.0), (20.0, 6.0)], 9.0) * m
            } else {
                0.0
            },
        ],
        "SE" => {
            let by = [(2.0, 1.0), (4.0, 2.0), (6.0, 3.0), (8.0, 4.0), (10.0, 5.0)];
            vec![steps(&by, 6.0) * m]
        }
        "DK" => vec![
            steps(&[(0.5, 1.0), (3.0, 3.0), (6.0, 4.0), (9.0, 5.0)], 6.0) * m,
            steps(&[(12.0, 0.0), (15.0, 1.0), (18.0, 2.0)], 3.0) * m,
        ],
        "NO" => vec![steps(&[(5.0, 1.0), (10.0, 2.0)], 3.0) * m],
        "FI" => vec![steps(&[(1.0, 0.5), (4.0, 1.0), (8.0, 2.0), (12.0, 4.0)], 6.0) * m],
        "CZ" => vec![2.0 * m, steps(&[(1.0, 1.0), (2.0, 2.0)], 3.0) * m],
        "HU" => {
            let by = [
                (3.0, 0.0),
                (5.0, 1.0),
                (10.0, 2.0),
                (15.0, 3.0),
                (20.0, 4.0),
            ];
            vec![
                steps(&[(3.0, 1.0), (5.0, 1.2), (8.0, 1.5)], 2.0) * m,
                steps(&by, 5.0) * m,
            ]
        }
        "LT" => vec![
            steps(&[(1.0, 0.5)], 1.0) * m,
            if y >= 2017.0 {
                2.0 * m
            } else {
                steps(&[(1.0, 1.0), (5.0, 2.0), (10.0, 3.0)], 5.0) * m
            },
        ],
        "LV" => vec![m, steps(&[(5.0, 1.0), (10.0, 2.0), (20.0, 3.0)], 4.0) * m],
        "BG" => vec![m, m],
        "RS" => vec![(m * yrs) / 3.0],
        "HR" => vec![
            steps(&[(1.0, 0.5), (2.0, 1.0), (5.0, 1.5), (10.0, 2.0)], 3.0) * m,
            if yrs >= 2.0 {
                (yrs / 3.0).min(6.0) * m
            } else {
                0.0
            },
        ],
        "GR" => vec![yrs.max(1.0).min(if y >= 2012.0 { 12.0 } else { 24.0 }) * m],
        "TR" => vec![
            steps(&[(0.5, 2.0), (1.5, 4.0), (3.0, 6.0)], 8.0) * WEEK * d,
            if yrs >= 1.0 { 30.0 * d * yrs } else { 0.0 },
        ],
        "IL" => vec![
            steps(&[(1.0, 0.5)], 1.0) * m,
            if yrs >= 1.0 { m * yrs } else { 0.0 },
        ],
        "US" => vec![],
        "CA" => vec![yrs.floor().clamp(1.0, 8.0) * WEEK * d],
        "CO" if yrs < 1.0 => vec![30.0 * d],
        "CO" => vec![(30.0 + 20.0 * (yrs - 1.0)) * d],
        "CL" => vec![
            m,
            if yrs >= 1.0 {
                yrs.floor().min(11.0) * m
            } else {
                0.0
            },
        ],
        "UY" => vec![yrs.ceil().clamp(1.0, 6.0) * m],
        "PH" => vec![m, yrs.ceil().max(1.0) * m],
        "VN" => vec![1.5 * m, yrs.max(2.0) * m],
        "JP" => vec![m, (3.0 + yrs).min(12.0) * m * 0.5],
        "AU" => {
            let scale = [
                (1.0, 0.0),
                (2.0, 4.0),
                (3.0, 6.0),
                (4.0, 7.0),
                (5.0, 8.0),
                (6.0, 10.0),
                (7.0, 11.0),
                (8.0, 13.0),
                (9.0, 14.0),
                (10.0, 16.0),
            ];
            vec![
                steps(&[(1.0, 1.0), (3.0, 2.0), (5.0, 3.0)], 4.0) * WEEK * d,
                if y >= 2010.0 {
                    steps(&scale, 12.0) * WEEK * d
                } else {
                    0.0
                },
            ]
        }
        "ZA" => vec![
            steps(&[(0.5, 1.0), (1.0, 2.0)], 4.0) * WEEK * d,
            WEEK * yrs * d,
        ],
        "KE" => vec![m, 15.0 * d * yrs.max(1.0)],
        "EG" => vec![steps(&[(10.0, 2.0)], 3.0) * m, 2.0 * m * yrs.max(1.0)],
        "AE" => vec![
            m,
            if yrs >= 1.0 {
                (21.0 * yrs.min(5.0) + 30.0 * (yrs - 5.0).max(0.0)) * d
            } else {
                0.0
            },
        ],
        "MD" => vec![2.0 * m, ((m * 12.0) / 52.0) * yrs.max(1.0)],
        "KZ" | "KG" => vec![m, m],
        "UZ" => vec![2.0 * m, m],
        "RO" => vec![m],
        _ => match tables().severance.get(cc) {
            Some(law) => {
                let worked = ((m * 12.0) / 52.0) * law.weeks * yrs.max(1.0);
                let most = if law.cap == 0.0 {
                    f64::INFINITY
                } else {
                    law.cap * m
                };
                vec![law.notice * m, worked.min(most)]
            }
            None => vec![yrs.floor().max(1.0) * m],
        },
    }
}
