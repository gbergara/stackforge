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
    pub fn civil(y: i64, m: i64, d: i64) -> Self {
        // like JavaScript's Date.UTC, a month or day out of range moves into the next or previous one
        let (y, m) = (y + (m - 1).div_euclid(12), (m - 1).rem_euclid(12) + 1);
        Self {
            days: days_from_civil(y, m, 1) + d - 1,
        }
    }
    pub fn days_since(self, other: Self) -> f64 {
        (self.days - other.days) as f64
    }
    pub fn plus(self, days: i64) -> Self {
        Self {
            days: self.days + days,
        }
    }
    /// Year, month (from 1) and day of the month.
    pub fn parts(self) -> (i64, i64, i64) {
        let z = self.days + 719_468;
        let era = z.div_euclid(146_097);
        let doe = z - era * 146_097;
        let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
        let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
        let mp = (5 * doy + 2) / 153;
        let d = doy - (153 * mp + 2) / 5 + 1;
        let m = if mp < 10 { mp + 3 } else { mp - 9 };
        // March-based years: January and February belong to the next one
        (yoe + era * 400 + i64::from(m <= 2), m, d)
    }
    pub fn year(self) -> i64 {
        self.parts().0
    }
}

pub const MONTHS: [&str; 12] = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];
impl core::fmt::Display for Date {
    /// `Jan 05, 1996`; the game shows it in the player's language.
    fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        let (y, m, d) = self.parts();
        write!(f, "{} {d:02}, {y}", MONTHS[m as usize - 1])
    }
}

/// How JavaScript writes a number.
pub fn text(x: f64) -> String {
    if x == 0.0 {
        "0".into()
    } else if x.is_infinite() {
        if x > 0.0 { "Infinity" } else { "-Infinity" }.into()
    } else if x.abs() >= 1e21 || x.abs() < 1e-6 {
        let s = format!("{x:e}");
        if x.abs() >= 1.0 {
            s.replace('e', "e+")
        } else {
            s
        }
    } else {
        x.to_string()
    }
}

/// `x.toFixed(places)`: exact halves go up.
pub fn fixed(x: f64, places: usize) -> String {
    let short = format!("{x:.places$}");
    // a number that ends exactly halfway shows as a 5 and only zeros after it
    let long = format!("{:.60}", x.abs());
    let rest = long.find('.').map_or("", |dot| &long[dot + 1 + places..]);
    if !rest.starts_with('5') || rest[1..].bytes().any(|b| b != b'0') {
        return short;
    }
    let up = x.abs() + 0.1 * 10f64.powi(-(places as i32));
    format!("{}{up:.places$}", if x < 0.0 { "-" } else { "" })
}
/// One decimal place as `Intl.NumberFormat` does: from the number as it is written, 6.55 → 6.6 (`toFixed` gives 6.5).
pub fn tenths(x: f64) -> (f64, u32) {
    let shown = text(x.abs());
    let (whole, part) = shown.split_once('.').unwrap_or((&shown, ""));
    let digit = |i| {
        part.chars()
            .nth(i)
            .and_then(|c| c.to_digit(10))
            .unwrap_or(0)
    };
    let n = digit(0) + u32::from(digit(1) >= 5);
    let whole = whole.parse::<f64>().unwrap_or_default();
    (whole + f64::from(n / 10), n % 10)
}
/// `+x.toFixed(places)`.
pub fn to_places(x: f64, places: usize) -> f64 {
    fixed(x, places).parse().unwrap_or(x)
}

/// A whole number with commas: 12,345.
pub fn grouped(n: f64) -> String {
    let digits = format!("{:.0}", n.abs());
    let mut out = String::from(if n < 0.0 { "-" } else { "" });
    for (i, c) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i) % 3 == 0 {
            out.push(',');
        }
        out.push(c);
    }
    out
}
/// An amount in whole euros: €12,345.
pub fn euros(n: f64) -> String {
    let r = round(n.abs());
    let sign = if n < 0.0 && r > 0.0 { "−" } else { "" };
    format!("{sign}€{}", grouped(r))
}

/// A price: €19, €4.50.
pub fn euros_cents(n: f64) -> String {
    let n = to_places(n, 2);
    if n.fract() == 0.0 {
        euros(n)
    } else {
        format!("€{}.{}", grouped(n.trunc()), &fixed(n.fract(), 2)[2..])
    }
}

/// A count in few letters: 9,512, 25k or 3.4M.
pub fn compact(n: f64) -> String {
    if n >= 1e6 {
        format!("{}M", fixed(n / 1e6, 1))
    } else if n >= 1e4 {
        format!("{}k", text(round(n / 1e3)))
    } else {
        grouped(round(n))
    }
}

// Real calls, never worked out by the compiler: its maths can end in another digit than the game's.
/// `Math.pow`.
#[inline(never)]
pub fn pow(a: f64, b: f64) -> f64 {
    a.powf(b)
}
/// `Math.exp`.
#[inline(never)]
pub fn exp(x: f64) -> f64 {
    x.exp()
}
/// `Math.log`.
#[inline(never)]
pub fn ln(x: f64) -> f64 {
    x.ln()
}

/// `Math.log1p`.
#[inline(never)]
pub fn ln_1p(x: f64) -> f64 {
    x.ln_1p()
}

/// The browser's `Math` functions as this build computes them, so the comparison can run both engines on the same ones.
#[unsafe(no_mangle)]
pub extern "C" fn js_math(k: u32, a: f64, b: f64) -> f64 {
    match k {
        0 => exp(a),
        1 => ln(a),
        2 => a.log10(),
        3 => a.log2(),
        4 => pow(a, b),
        5 => a.sin(),
        6 => a.cos(),
        7 => a.cbrt(),
        8 => ln_1p(a),
        9 => a.asin(),
        _ => f64::NAN,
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
        assert_eq!(at("1996-01-08", 0).parts(), (1996, 1, 8));
        assert_eq!(at("1996-02-28", 1).parts(), (1996, 2, 29));
        assert_eq!(Date::civil(1999, 13, 0).parts(), (1999, 12, 31));
    }

    #[test]
    fn numbers_read_like_javascript() {
        let all = [1.0, -0.0, 0.1, 1e21, 1.5e-7, 123_456_789.25];
        let want = ["1", "0", "0.1", "1e+21", "1.5e-7", "123456789.25"];
        assert_eq!(all.map(text), want);
    }

    #[test]
    fn decimals_match_javascript() {
        let two = [0.125, 1.005, 2.5, 99.995, -0.125].map(|x| fixed(x, 2));
        assert_eq!(two, ["0.13", "1.00", "2.50", "100.00", "-0.13"]);
        assert_eq!(
            [0.25, 0.35, 10.0].map(|x| fixed(x, 1)),
            ["0.3", "0.3", "10.0"]
        );
        assert_eq!(
            [0.0, 999.4, 1_234_567.0].map(euros),
            ["€0", "€999", "€1,234,567"]
        );
    }

    #[test]
    fn rounding_matches_javascript() {
        assert_eq!(
            [2.5, -2.5, 0.49999999999999994].map(round),
            [3.0, -2.0, 0.0]
        );
    }
}
