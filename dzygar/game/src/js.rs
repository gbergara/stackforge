//! JavaScript behaviours the rules rely on.

/// `Math.round`: halves go up, also for negative numbers.
pub fn round(x: f64) -> f64 {
    let down = x.floor();
    if x - down >= 0.5 { down + 1.0 } else { down }
}

/// Days from 1970-01-01 to a date (Howard Hinnant's algorithm).
fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let doy = (153 * (m + if m > 2 { -3 } else { 9 }) + 2) / 5 + d - 1;
    era * 146_097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719_468
}

/// The calendar day of a game: its ISO start date plus the days played.
#[derive(Copy, Clone, Debug, PartialEq, Eq)]
pub struct Date {
    days: i64,
}

impl Date {
    pub fn new(start: &str, day: f64) -> Option<Self> {
        let mut parts = start.get(..10)?.split('-').map(|p| p.parse().ok());
        let (y, m, d) = (parts.next()??, parts.next()??, parts.next()??);
        Some(Self {
            days: days_from_civil(y, m, d) + day as i64,
        })
    }
    /// Sunday is 0.
    pub fn weekday(self) -> u32 {
        (self.days + 4).rem_euclid(7) as u32
    }
    pub fn year(self) -> i64 {
        let z = self.days + 719_468;
        let era = z.div_euclid(146_097);
        let doe = z - era * 146_097;
        let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
        let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
        // March-based years: January and February belong to the next one
        yoe + era * 400 + i64::from(doy >= 306)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dates_match_the_calendar() {
        let at = |s, d| Date::new(s, f64::from(d)).unwrap();
        assert_eq!(at("1996-01-08T12:00:00", 0).weekday(), 1);
        assert_eq!(at("1996-01-08", 358).year(), 1996);
        assert_eq!(at("1996-01-08", 359).year(), 1997);
        assert_eq!(at("2000-02-28", 2).year(), 2000);
        assert_eq!(at("1999-12-31", 1).year(), 2000);
        assert!(Date::new("soon", 0.0).is_none());
    }

    #[test]
    fn rounding_matches_javascript() {
        assert_eq!(
            [2.5, -2.5, 0.49999999999999994].map(round),
            [3.0, -2.0, 0.0]
        );
    }
}
