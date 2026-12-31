//! Public holidays by country and year (`src/engine/holidays.ts`).
use std::collections::HashMap;

use crate::js::Date;
use crate::tables::tables;

/// Gregorian Easter (Meeus/Jones/Butcher): month and day.
fn easter(y: i64) -> (i64, i64) {
    let (a, b, c) = (y % 19, y / 100, y % 100);
    let (d, e, f) = (b / 4, b % 4, (b + 8) / 25);
    let g = (b - f + 1) / 3;
    let h = (19 * a + b - d - g + 15) % 30;
    let (i, k) = (c / 4, c % 4);
    let l = (32 + 2 * e + 2 * i - h - k) % 7;
    let m = (a + 11 * h + 22 * l) / 451;
    let n = h + l - 7 * m + 114;
    (n / 31, n % 31 + 1)
}

/// Orthodox Easter (Meeus' Julian algorithm) as a date in our calendar.
fn orthodox_easter(y: i64) -> Date {
    let d = (19 * (y % 19) + 15) % 30;
    let e = (2 * (y % 4) + 4 * (y % 7) - d + 34) % 7;
    let n = d + e + 114;
    Date::civil(y, n / 31, n % 31 + 1 + 13)
}

/// Days from Easter Sunday.
fn from_easter(code: &str) -> Option<i64> {
    Some(match code {
        "GF" => -2,
        "HT" => -3,
        "EM" => 1,
        "AS" => 39,
        "WM" => 50,
        "CC" => 60,
        "CM" => -48,
        "CT" => -47,
        _ => return None,
    })
}

fn weekday(name: &str) -> Option<u32> {
    let i = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    i.iter().position(|d| *d == name).map(|i| i as u32)
}
fn back_to(mut d: Date, day: u32) -> Date {
    while d.weekday() != day {
        d = d.plus(-1);
    }
    d
}

/// "3Mon-11" is the third Monday of November, "LMon-5" the last of May, "1Mon-5*" the last one before the 25th.
fn nth_weekday(code: &str, y: i64) -> Option<Date> {
    let (day, month) = code.split_once('-')?;
    let (nth, day) = day.split_at_checked(1)?;
    let day = weekday(day)?;
    let (month, before) = match month.strip_suffix('*') {
        Some(m) => (m, true),
        None => (month, false),
    };
    let month: i64 = month.parse().ok()?;
    if before {
        return Some(back_to(Date::civil(y, month, 24), day));
    }
    if nth == "L" {
        return Some(back_to(Date::civil(y, month + 1, 0), day));
    }
    let nth: i64 = nth.parse().ok()?;
    Some(back_to(Date::civil(y, month, 7), day).plus(7 * (nth - 1)))
}

fn date_of(code: &str, y: i64) -> Option<(i64, i64)> {
    let month_day = |d: Date| {
        let (_, m, d) = d.parts();
        (m, d)
    };
    if code == "OCM" {
        return Some(month_day(orthodox_easter(y).plus(-48)));
    }
    let (movable, extra) = code
        .split_once('+')
        .map_or((code, 0), |(c, n)| (c, n.parse().unwrap_or(0)));
    let (m, d) = easter(y);
    if let Some(off) = from_easter(movable) {
        return Some(month_day(Date::civil(y, m, d).plus(off + extra)));
    }
    if let Some(off) = movable.strip_prefix('O').and_then(from_easter) {
        return Some(month_day(orthodox_easter(y).plus(off + extra)));
    }
    if let Some(d) = nth_weekday(code, y) {
        return Some(month_day(d));
    }
    let (m, d) = code.split_once('-')?;
    Some((m.parse().ok()?, d.parse().ok()?))
}

/// Days of a year, as month and day, with the rule each comes from.
pub type Holidays = HashMap<(i64, i64), &'static str>;
/// The holidays of one country in one year.
pub fn holidays_in(cc: &str, y: i64) -> Holidays {
    // Ukraine has worked on every public holiday since the full-scale invasion
    if cc == "UA" && y >= 2022 {
        return if y == 2022 {
            [((1, 1), "1-1"), ((1, 7), "1-7"), ((3, 8), "3-8")].into()
        } else {
            HashMap::new()
        };
    }
    let list = tables().countries.get(cc).map_or(&[][..], |c| &c.hol);
    list.iter()
        .filter(|(_, from, to)| (*from..=*to).contains(&y))
        .filter_map(|(code, ..)| Some((date_of(code, y)?, code.as_str())))
        .collect()
}

/// Which countries are on holiday on one day; each is worked out once.
pub struct Today {
    date: Date,
    known: HashMap<String, bool>,
}
impl Today {
    pub fn new(date: Date) -> Self {
        Self {
            date,
            known: HashMap::new(),
        }
    }
    pub fn holiday(&mut self, cc: &str) -> bool {
        if let Some(v) = self.known.get(cc) {
            return *v;
        }
        let (y, m, d) = self.date.parts();
        let v = holidays_in(cc, y).contains_key(&(m, d));
        self.known.insert(cc.to_owned(), v);
        v
    }
}
