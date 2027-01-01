//! What the founder earns, pays in tax and spends.
use crate::crew::is_founder;
use crate::data::{BAND, M_BAND};
use crate::holidays::holidays_in;
use crate::js::{Date, exp, pow, round};
use crate::state::{GameState, Person};
use crate::tables::{Brackets, Home, Tax, interp, tables};

/// The year tax bands are written in; other years scale them with pay.
const TAX_YEAR: f64 = 2024.0;
/// Pay against Spain where no data is known.
pub const OTHER_COUNTRY: f64 = 0.7;

pub fn band(level: f64, manager: bool) -> f64 {
    let list: &[f64] = if manager { &M_BAND } else { &BAND };
    list[level.clamp(0.0, (list.len() - 1) as f64) as usize]
}

/// A month's market pay in Spain.
pub fn market_pay(level: f64, year: f64, manager: bool) -> f64 {
    round((950.0 * band(level, manager) * pow(1.018, year - 1998.0)) / 50.0) * 50.0
}

pub fn pay_index(cc: &str, y: f64) -> f64 {
    let path = tables().wages.get(cc);
    market_pay(1.0, y, false) * path.map_or(OTHER_COUNTRY, |p| interp(&p.path, y))
}

/// How a city's pay compares with its country's.
fn city_pay(id: &str) -> f64 {
    let t = tables();
    let Some(c) = t.cities.get(id) else {
        return 1.0;
    };
    let country = t.wages.get(&c.cc).and_then(|w| w.now);
    let first = || t.cities.rows.iter().find(|x| x.cc == c.cc);
    match country {
        Some(now) => c.pay / now,
        None => first().map_or(1.0, |f| c.pay / f.pay),
    }
}

/// What a role earns against a back-end developer that year.
pub fn role_pay(role: &str, y: f64) -> f64 {
    let base = match role {
        "frontend" => 0.95,
        "ops" => 1.02,
        "qa" | "marketer" => 0.85,
        "designer" | "accountant" => 0.9,
        "sales" => 0.88,
        "support" => 0.72,
        "recruiter" => 0.8,
        "lawyer" => 1.05,
        "coo" => 1.35,
        "cso" => 1.25,
        "security" | "sre" => 1.1,
        "ceo" => 1.5,
        _ => 1.0,
    };
    base * match role {
        "mobile" if y >= 2017.0 => 1.05,
        "mobile" if y >= 2009.0 => 1.12,
        "ops" if y >= 2014.0 => 1.08,
        "designer" if y >= 2012.0 => 1.06,
        _ => 1.0,
    }
}

#[derive(Clone, Copy)]
pub enum Place<'a> {
    City(&'a str),
    Country(&'a str),
}

impl GameState {
    pub fn headquarters(&self) -> Option<&crate::state::Office> {
        self.offices.iter().find(|o| o.id == self.hq)
    }
    /// The country the company is run from.
    pub fn head_country(&self) -> &'static str {
        match self.headquarters() {
            Some(o) => tables().city_country(&o.city),
            None => self.home_country(),
        }
    }
    /// What the market pays someone today at a level of their own ladder.
    pub fn local_market(&self, p: &Person, level: f64) -> f64 {
        let manages = p.track == "mgr" && level >= 3.0;
        self.market_role(self.pay_place(p), &p.role, level, manages)
    }
    /// A month's pay for a job at the main office today, or where the founder lives.
    pub fn job_market(&self, role: &str, level: f64) -> f64 {
        let place = match self.headquarters() {
            Some(o) => Place::City(&o.city),
            None => Place::Country(self.home_country()),
        };
        self.market_role(place, role, level, false)
    }
    /// Where someone's pay is compared: at home if they work remotely, or their office's city.
    pub fn pay_place<'a>(&'a self, p: &'a Person) -> Place<'a> {
        if p.mode.as_deref() == Some("remote") && !is_founder(p) {
            return Place::Country(&p.cc);
        }
        let own = self
            .offices
            .iter()
            .find(|o| Some(&o.id) == p.office.as_ref());
        match own.or_else(|| self.headquarters()) {
            Some(o) => Place::City(&o.city),
            None => Place::Country(self.home_country()),
        }
    }
    /// What the market pays for a role and level in a place today, to the nearest 50.
    pub fn market_role(&self, place: Place, role: &str, level: f64, manager: bool) -> f64 {
        round(self.market_exact(place, role, level, manager) / 50.0) * 50.0
    }
    pub fn market_exact(&self, place: Place, role: &str, level: f64, manager: bool) -> f64 {
        self.market_on(*self.day, place, role, level, manager)
    }
    /// The same on a day of the past, as far as the history of pay goes.
    pub fn market_on(&self, day: f64, place: Place, role: &str, level: f64, manager: bool) -> f64 {
        let y = Date::new(&self.start, day).map_or(0.0, |d| d.year() as f64);
        market_pay(level, y, manager) * self.pay_on(day, place) * role_pay(role, y)
    }
    /// Pay in a place against Spain in 2024.
    pub fn pay_level(&self, place: Place) -> f64 {
        self.pay_on(*self.day, place)
    }
    fn pay_on(&self, on: f64, place: Place) -> f64 {
        let (cc, city) = match place {
            Place::City(c) => (tables().city_country(c), city_pay(c)),
            Place::Country(cc) => (cc, 1.0),
        };
        let (year, month, day) = Date::new(&self.start, on).map_or((1996, 1, 1), Date::parts);
        let y = year as f64;
        let part = (y + (month - 1) as f64 / 12.0 + day as f64 / 365.0).min(2030.0);
        let path = tables().wages.get(cc);
        let country = path.map_or(OTHER_COUNTRY, |p| interp(&p.path, part));
        let wages = self.wages.as_ref().and_then(|w| {
            let past = || w.h.iter().rev().find(|e| *e.d <= on).map(|e| &e.x);
            if on == *self.day { Some(&w.x) } else { past() }
        });
        let cycle = wages.and_then(|x| x.get(cc));
        country * city * exp(cycle.map_or(0.0, |v| **v))
    }
}

fn on_brackets(base: f64, br: &Brackets, k: f64) -> f64 {
    let (mut tax, mut lo) = (0.0, 0.0);
    for (to, rate) in br {
        let hi = to.unwrap_or(f64::INFINITY) * k;
        let part = base.min(hi) - lo;
        if part <= 0.0 {
            break;
        }
        tax += part * rate;
        lo = hi;
    }
    tax
}

/// Germany's income tax formula (§ 32a EStG, 2024).
fn german_tax(x: f64) -> f64 {
    if x <= 11_604.0 {
        0.0
    } else if x <= 17_005.0 {
        (((922.98 * (x - 11_604.0)) / 1e4 + 1_400.0) * (x - 11_604.0)) / 1e4
    } else if x <= 66_760.0 {
        (((181.19 * (x - 17_005.0)) / 1e4 + 2_397.0) * (x - 17_005.0)) / 1e4 + 1_025.38
    } else if x <= 277_825.0 {
        0.42 * x - 10_602.13
    } else {
        0.45 * x - 18_936.88
    }
}

fn credit(rule: &str, v: f64, g: f64) -> f64 {
    match rule {
        "IT" if g <= 15_000.0 => 1_955.0,
        "IT" if g <= 28_000.0 => 1_910.0 + (1_190.0 * (28_000.0 - g)) / 13_000.0,
        "IT" if g <= 50_000.0 => (1_910.0 * (50_000.0 - g)) / 22_000.0,
        "IT" => 0.0,
        "NL" => {
            let general = (3_362.0 - (g - 24_812.0).max(0.0) * 0.0663).max(0.0);
            general
                + if g <= 39_958.0 {
                    (g * 0.14).min(5_532.0)
                } else {
                    (5_532.0 - (g - 39_958.0) * 0.0651).max(0.0)
                }
        }
        "EE" => {
            v * if g <= 14_400.0 {
                7_848.0
            } else if g >= 25_200.0 {
                0.0
            } else {
                (7_848.0 * (25_200.0 - g)) / 10_800.0
            }
        }
        _ => v,
    }
}

/// A month's pay after social security and income tax.
pub fn net_monthly(cc: &str, y: f64, monthly: f64) -> f64 {
    round(net_yearly(cc, y, monthly * 12.0) / 12.0)
}
/// The part of a year's income that goes in contributions and tax.
pub fn tax_rate(cc: &str, y: f64, gross: f64) -> f64 {
    if gross > 0.0 {
        1.0 - net_yearly(cc, y, gross) / gross
    } else {
        0.0
    }
}
/// A year's pay after social security and income tax.
pub fn net_yearly(cc: &str, y: f64, gross: f64) -> f64 {
    let due = pay_taxes(cc, y, gross);
    gross - due.ss - due.tax - due.levy
}
/// What comes off a year's pay.
#[derive(Default)]
pub struct Due {
    pub ss: f64,
    pub tax: f64,
    pub levy: f64,
}
pub fn pay_taxes(cc: &str, y: f64, gross: f64) -> Due {
    let own = tables().pit.get(cc);
    let Some(list) = own.or_else(|| tables().pit.get("ES")).map(|c| &c.all) else {
        return Due::default();
    };
    let p: &Tax = list.iter().rev().find(|x| x.from <= y).unwrap_or(&list[0]);
    let whose = if own.is_some() { cc } else { "ES" };
    let k = pay_index(cc, y) / pay_index(whose, TAX_YEAR);
    let ss = p.ss.iter().fold(0.0, |a, (from, to, rate)| {
        let top = gross.min(to.unwrap_or(f64::INFINITY) * k);
        a + (top - from * k).max(0.0) * rate
    });
    let base = (gross - if p.ded { ss } else { 0.0 } - p.allow * k).max(0.0);
    let mut tax = if p.formula {
        german_tax(base / k) * k
    } else {
        on_brackets(base, &p.br, k)
    };
    if let Some((rule, v)) = &p.credit {
        tax = (tax - credit(rule, *v, gross / k) * k).max(0.0);
    }
    if p.on != 0.0 {
        tax *= 1.0 + p.on;
    }
    let levy = on_brackets(gross, &p.levy, k);
    Due { ss, tax, levy }
}

impl GameState {
    pub fn home_country(&self) -> &'static str {
        tables().city_country(self.home_city())
    }
    pub fn year(&self) -> f64 {
        self.date().map_or(0.0, |d| d.year() as f64)
    }
    /// Years with a fraction, for costs that grow through the year.
    pub fn year_part(&self) -> f64 {
        self.year() + (*self.day % 365.0) / 365.0
    }
    /// Years with the month and day, for when things come out.
    pub fn year_frac(&self) -> f64 {
        self.date().map_or(0.0, |d| {
            let (y, m, d) = d.parts();
            y as f64 + ((m - 1) as f64 + (d - 1) as f64 / 31.0) / 12.0
        })
    }
    /// Hours of the founder's day job today.
    pub fn employer_hours(&self) -> f64 {
        let Some(date) = self.date() else { return 0.0 };
        let (y, m, d) = date.parts();
        let works = (1..=5).contains(&date.weekday())
            && !holidays_in(self.home_country(), y).contains_key(&(m, d));
        if works { 8.0 } else { 0.0 }
    }

    /// Prices against 1998.
    pub fn cpi(&self) -> f64 {
        pow(1.025, self.year_part() - 1998.0)
    }
    fn home_kind(&self) -> Option<&'static Home> {
        tables().homes.get(&self.home.id)
    }
    fn base_living(&self) -> f64 {
        self.daily_living() + self.utilities()
    }
    fn city_prices(&self) -> f64 {
        tables().cities.get(self.home_city()).map_or(1.0, |c| c.pay)
    }
    pub fn daily_living(&self) -> f64 {
        let (cpi, price) = (self.cpi(), self.city_prices());
        let parents = self.home_kind().is_some_and(|h| h.parents);
        round((if parents { 150.0 } else { 330.0 } * cpi * price) / 10.0) * 10.0
    }
    pub fn utilities(&self) -> f64 {
        let (cpi, price) = (self.cpi(), self.city_prices());
        let home = self.home_kind();
        home.filter(|h| !h.parents).map_or(0.0, |h| {
            let m2 = self.home.m2.map_or(h.m2, |v| v.0);
            round(((40.0 + 0.4 * m2) * h.share * cpi * price) / 5.0) * 5.0
        })
    }
    pub fn rent_of(&self, id: &str) -> f64 {
        tables()
            .homes
            .get(id)
            .filter(|h| !h.parents)
            .map_or(0.0, |h| {
                let m2 = interp(&tables().rent, self.year_part());
                round((h.m2 * m2 * h.share) / 5.0) * 5.0
            })
    }
    /// What a home like yours, where it is and as it is, would let for.
    pub fn home_rent(&self) -> f64 {
        let h = &self.home;
        round((self.rent_of(&h.id) * h.fr.map_or(1.0, |v| v.0)) / 5.0) * 5.0
    }
    /// Two flatmates pay you when the shared flat is yours.
    pub fn lodgers(&self) -> f64 {
        if self.home.own && self.home.id == "room" {
            2.0 * self.rent_of("room")
        } else {
            0.0
        }
    }
    pub fn housing(&self) -> f64 {
        let h = &self.home;
        if !h.own {
            return self.home_rent();
        }
        h.loan.as_ref().map_or(0.0, |l| *l.pay) + round((*h.value * 0.004) / 12.0) - self.lodgers()
    }
    pub fn car_cost(&self) -> f64 {
        let years = self.year_part() - 1998.0;
        match self.car.as_ref().and_then(|c| tables().cars.get(&c.id)) {
            Some(c) => round(if c.ev { 70.0 } else { 140.0 } * pow(1.02, years) + c.price * 0.002),
            None => round(30.0 * pow(1.025, years)),
        }
    }
    /// Food, bills, the car and rent: what's paid day to day.
    pub fn running_costs(&self) -> f64 {
        let rent = if self.home.own { 0.0 } else { self.housing() };
        self.base_living() + self.car_cost() + rent
    }
    /// Living with a partner, who pays half.
    fn together(&self) -> bool {
        let partner = self.family.as_ref().and_then(|f| f.partner.as_ref());
        partner.is_some_and(|p| p.home.is_some()) && self.home.id != "parents"
    }
    pub fn kids_cost(&self) -> f64 {
        let n = self.family.as_ref().map_or(0, |f| f.kids.len());
        if n == 0 {
            return 0.0;
        }
        (n as f64 * child_cost(self.year())) / if self.together() { 2.0 } else { 1.0 }
    }
    pub fn partner_share(&self, housing: f64) -> f64 {
        if self.together() { housing / 2.0 } else { 0.0 }
    }
    /// What the founder spends a month.
    pub fn living_cost(&self) -> f64 {
        let housing = self.housing();
        let theirs = self.partner_share(housing);
        self.base_living() + housing + self.car_cost() + self.kids_cost() - theirs
    }
    /// What the founder earns a month, after tax for a day job.
    pub fn income(&self) -> f64 {
        let own = match &self.company {
            Some(_) => self.founder().map_or(0.0, |i| *self.people[i].salary),
            None => 0.0,
        };
        let net = |g: f64| net_monthly(self.home_country(), self.year(), g);
        own + self.employment.as_ref().map_or(0.0, |e| net(*e.salary))
    }
    pub fn founder(&self) -> Option<usize> {
        self.people.iter().position(|p| p.founder == Some(true))
    }
    /// No savings left, and less coming in than going out.
    pub fn money_stress(&self) -> bool {
        self.founder().is_some() && self.income() < self.living_cost() && *self.savings <= 0.0
    }
}

/// A month's cost of a child, growing 2.5% a year outside the known years.
pub fn child_cost(y: f64) -> f64 {
    let path = &tables().child;
    let (first, last) = (path[0], path[path.len() - 1]);
    if y <= first.0 {
        first.1 / pow(1.025, first.0 - y)
    } else if y > last.0 {
        last.1 * pow(1.025, y - last.0)
    } else {
        interp(path, y)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn everyone_keeps_part_of_their_pay() {
        for c in &tables().pit.rows {
            for y in [1996.0, 2005.0, 2015.0, 2025.0] {
                let net = net_monthly(&c.cc, y, 3_000.0);
                assert!((1_200.0..3_000.0).contains(&net), "{} {y}: {net}", c.cc);
            }
        }
    }
}
