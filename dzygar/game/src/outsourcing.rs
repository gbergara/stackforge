//! The outsourcing company: its account and the jobs it takes on its own (`src/engine/outsourcing.ts`).
use std::cell::OnceCell;
use std::collections::HashMap;

use crate::clients::{Desk, city_price, day_rate, jobs_of, others_on_time, pay_for, take, weekend};
use crate::crew::is_founder;
use crate::js::round;
use crate::json::{Map, Num};
use crate::money::exchange;
use crate::severance::{employment_country, engaged};
use crate::state::{GameState, Offer, Office, Person, Sub};
use crate::tables::tables;

/// Russia's rate for accredited IT companies.
const RUSSIAN_IT: f64 = 0.076;

/// Ukraine's minimum wage in euros.
pub fn ukrainian_minimum(s: &GameState) -> f64 {
    let wages = [
        (20_220_101, 6_500.0),
        (20_221_001, 6_700.0),
        (20_240_101, 7_100.0),
        (20_240_401, 8_000.0),
        (20_260_101, 8_647.0),
    ];
    let day = s.date().map_or(0, |d| {
        let (y, m, d) = d.parts();
        y * 10_000 + m * 100 + d
    });
    let now = wages.iter().rev().find(|(from, _)| day >= *from);
    now.unwrap_or(&wages[0]).1 / exchange("UA", s.year()).unwrap_or(45.0)
}
/// What employers pay in a country and year, as a part of the pay.
pub fn security_rate(cc: &str, y: f64) -> f64 {
    let all = &tables().employers;
    let law = all.get(cc).or_else(|| all.get("ES"));
    let steps = &law.expect("Spain is listed").ss;
    let now = steps.iter().rev().find(|(from, _)| y >= *from);
    now.unwrap_or(&steps[0]).1 / 100.0
}
/// What the employer pays in social security for someone, as a part of their pay.
pub fn employer_security(s: &GameState, p: &Person) -> f64 {
    if !is_founder(p) && matches!(engaged(s, p), "contractor" | "freelance") {
        return 0.0;
    }
    security_for(s, employment_country(s, p), *p.salary)
}
/// The same for an employee in a country, on some pay.
pub fn security_for(s: &GameState, cc: &str, salary: f64) -> f64 {
    let rate = security_rate(cc, s.year());
    match cc {
        "RU" if s.it_acc.is_some() => RUSSIAN_IT,
        "UA" if s.diia.is_some() => rate.min((0.22 * ukrainian_minimum(s)) / salary.max(1.0)),
        _ => rate,
    }
}
fn desk_need(p: &Person) -> f64 {
    match p.mode.as_deref() {
        Some("remote") => 0.0,
        Some("hybrid") => 0.5,
        _ => 1.0,
    }
}
/// Property tax and upkeep of an office you own, a month.
pub fn upkeep(o: &Office) -> f64 {
    round((*o.value * 0.006) / 12.0)
}
/// Rent, or the mortgage with property tax and upkeep.
pub fn office_monthly(o: &Office) -> f64 {
    if o.own {
        let loan = o.loan.as_ref().map_or(0.0, |l| l.pay.0);
        return loan + upkeep(o);
    }
    if o.kind == "cowork" {
        *o.desks * *o.rent
    } else {
        *o.rent
    }
}
/// Pay in the best-paid city of a country, against Spain.
pub fn best_pay(cc: &str) -> f64 {
    let cities = tables().cities.rows.iter().filter(|c| c.cc == cc);
    cities.map(|c| c.pay).reduce(f64::max).unwrap_or(0.5)
}
/// Accounts and filings of a company in another country.
pub fn entity_monthly(cc: &str) -> f64 {
    round((250.0 + 450.0 * best_pay(cc).clamp(0.2, 3.0)) / 10.0) * 10.0
}

/// What a company costs a month today.
pub struct Costs {
    pub pay: f64,
    /// its part of the offices
    pub rent: f64,
    /// its own accounts
    pub entity: f64,
}
impl Costs {
    pub fn all(&self) -> f64 {
        self.pay + self.rent + self.entity
    }
}
pub fn monthly_cost(s: &GameState, x: &Sub, at: &HashMap<&str, usize>) -> f64 {
    costs(s, x, at).all()
}
/// The people in its teams, with their places in the game's list.
pub fn costs(s: &GameState, x: &Sub, at: &HashMap<&str, usize>) -> Costs {
    let mut members: Map<usize> = Map::new();
    for t in s.teams.iter().filter(|t| t.sub.as_ref() == Some(&x.id)) {
        for id in &t.members {
            if let Some(i) = at.get(id.as_str()) {
                members.insert(id.clone(), *i);
            }
        }
    }
    let people = || members.values().map(|i| &s.people[*i]);
    let pay = people().filter(|p| p.service.is_none());
    let pay = pay.fold(0.0, |a, p| a + *p.salary * (1.0 + employer_security(s, p)));
    let mut desks: Map<f64> = Map::new();
    for p in people().filter(|p| p.mode.as_deref() != Some("remote")) {
        let own = p.office.as_ref().unwrap_or(&s.hq);
        if s.offices.iter().any(|o| o.id == *own) {
            *desks.entry(own.clone()).or_default() += desk_need(p);
        }
    }
    let main = s.headquarters().or(s.offices.first()).map(|o| &o.id);
    let mut rent = 0.0;
    for (id, need) in &desks {
        let Some(o) = s.offices.iter().find(|o| o.id == *id) else {
            continue;
        };
        let there = s
            .people
            .iter()
            .filter(|p| p.office.as_ref().or(main) == Some(id));
        let used = there.fold(0.0, |a, p| a + desk_need(p)).max(*need);
        rent += (office_monthly(o) * need) / used;
    }
    let entity =
        x.cc.as_deref()
            .filter(|cc| !cc.is_empty())
            .map_or(0.0, entity_monthly);
    Costs { pay, rent, entity }
}
pub fn is_outsourcing(x: &Sub) -> bool {
    x.kind.as_deref() == Some("outsourcing")
}
/// Its account pays a day of its costs.
fn accounts(s: &mut GameState) {
    let day = *s.day;
    let at = OnceCell::new();
    let mut costs: Vec<(usize, f64)> = Vec::new();
    for (i, x) in s
        .subs
        .iter()
        .flatten()
        .enumerate()
        .filter(|(_, x)| is_outsourcing(x))
    {
        let at = at.get_or_init(|| {
            let all = s.people.iter().enumerate().rev();
            all.map(|(i, p)| (p.id.as_str(), i)).collect()
        });
        costs.push((i, monthly_cost(s, x, at)));
    }
    let Some(subs) = &mut s.subs else { return };
    for (i, month) in costs {
        let x = &mut subs[i];
        let account = x.acct.map_or_else(
            || {
                let log = x.cost_log.iter().flatten().filter(|e| *e.d > day - 365.0);
                let (n, sum) = log.fold((0.0, 0.0), |(n, a), e| (n + 1.0, a + *e.amt));
                let usual = if n > 0.0 {
                    (sum + month) / (n + 1.0)
                } else {
                    month
                };
                let earned = x.earned_rev.map_or(0.0, |v| v.0);
                round(earned - *x.paid - (usual * (day - *x.since)) / 30.4)
            },
            |v| v.0,
        );
        x.acct = Some(Num(account - (month * 12.0) / 365.0));
    }
}

/// A day of the outsourcing company: its account, and one job it can deliver on time.
pub fn outsourcing(s: &mut GameState) {
    accounts(s);
    if weekend(s) || s.offers.is_empty() {
        return;
    }
    let own = |x: &Sub| is_outsourcing(x) && x.auto != Some(false);
    let subs: Vec<Sub> = s
        .subs
        .iter()
        .flatten()
        .filter(|x| own(x))
        .cloned()
        .collect();
    let mut desk = None;
    for x in subs {
        let desk = desk.get_or_insert_with(|| Desk::new(s));
        look_for_work(s, desk, &x);
    }
}
fn look_for_work(s: &mut GameState, desk: &mut Desk, x: &Sub) {
    let offers: Vec<Offer> = s
        .offers
        .iter()
        .filter(|o| o.skip != Some(true))
        .cloned()
        .collect();
    let city = x.city.as_deref().unwrap_or(s.home_city());
    let floor = day_rate(s.year()) * city_price(city) * 0.75;
    let mut picks: Vec<(usize, &Offer, f64)> = Vec::new();
    for t in 0..s.teams.len() {
        let team = &s.teams[t];
        if team.sub.as_ref() != Some(&x.id) {
            continue;
        }
        let here = |id: &&String| !desk.away.contains(*id) && Some(*id) != x.md.as_ref();
        let here = team.members.iter().filter(here).count();
        let jobs = jobs_of(s, t);
        if here == 0 || jobs as f64 >= (here as f64 / 3.0).ceil().max(1.0) {
            continue;
        }
        // [#350] only work it can deliver with a quarter of the time to spare
        let share = 1.0 / (jobs + 1) as f64;
        if !others_on_time(s, t, share) {
            continue;
        }
        for o in &offers {
            let day = pay_for(s, o) / o.d.max(1.0);
            if day >= floor && desk.skilled(s, t, o) && desk.days(s, o, t, share) <= *o.dl * 0.75 {
                picks.push((t, o, day));
            }
        }
    }
    picks.sort_by(|a, b| b.2.total_cmp(&a.2).then(a.1.exp.total_cmp(&b.1.exp)));
    for (t, o, _) in picks.into_iter().take(8) {
        if take(s, desk, &o.id, t, 1.0) {
            if let Some(c) = s.contracts.last_mut() {
                c.auto = Some(true);
            }
            break;
        }
    }
}
