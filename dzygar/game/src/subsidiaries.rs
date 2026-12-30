//! Companies you own: a month of their business (`subsMonth` in `src/engine/acquisitions.ts`).
use std::collections::HashMap;

use crate::js::{exp, pow, round};
use crate::json::Num;
use crate::money::{earn, spend};
use crate::outsourcing::{is_outsourcing, monthly_cost};
use crate::rng::Rng;
use crate::state::{GameState, GameStateWorld, Sub, SubCostLog};

/// Months of costs kept.
const COSTS: usize = 24;

/// The random numbers of deals, apart from the rest of the game's.
pub fn deal_rng<'a>(w: &'a mut GameStateWorld, main: &[Num; 4], draws: &'a mut Num) -> Rng<'a> {
    let seed = *main[1] as i64 as u32 ^ 0x0051_ed27;
    let own = w.drng.get_or_insert_with(|| Rng::seeded(seed));
    Rng::of(own, draws)
}

pub fn subsidiaries(s: &mut GameState) {
    outsourcing_books(s);
    let (main, day, y) = (s.rng, *s.day, s.year());
    let Some(w) = s.world.as_mut().filter(|_| s.subs.is_some()) else {
        return;
    };
    let mut draws = Num(0.0);
    let mut r = deal_rng(w, &main, &mut draws);
    let mut booked = Vec::new();
    for x in s.subs.iter_mut().flatten().filter(|x| !is_outsourcing(x)) {
        let young = day - *x.since < 365.0;
        let margin = *x.margin - if young { 0.06 } else { 0.0 };
        let rev = *x.rev / 12.0;
        let cost = rev * (1.0 - margin);
        let what = x.what.clone().unwrap_or_default();
        booked.push((x.name.clone(), round(rev), what, round(cost), young));
        x.earned = Some(Num(x.earned.map_or(0.0, |v| v.0) + rev - cost));
        let g = 0.92 * *x.g + 0.08 * 0.08 + r.gauss(0.0, 0.03);
        x.g = Num(g.clamp(-0.5, 1.0));
        let grown = (*x.g - if young { 0.03 } else { 0.0 }) / 12.0 + r.gauss(0.0, 0.03);
        x.rev = Num((*x.rev * exp(grown)).max(1_000.0));
        let each = 60_000.0 * pow(1.025, y - 1_998.0);
        let lean = x.lean.map_or(1.0, |v| v.0);
        x.heads = Num(round((*x.rev / each) * lean).max(1.0));
        x.margin = Num((*x.margin + r.gauss(0.0, 0.005)).clamp(-0.5, 0.5));
    }
    for (name, rev, what, cost, young) in booked {
        earn(s, &format!("Subsidiaries|{name}"), rev, &what);
        let note = if young { "includes integration" } else { "" };
        spend(
            s,
            &format!("Subsidiary costs|{name}"),
            cost,
            note.into(),
            false,
        );
    }
}

/// The outsourcing company's year, as its page shows it.
fn outsourcing_books(s: &mut GameState) {
    let subs = s.subs.iter().flatten().enumerate();
    let own = subs.filter(|(_, x)| is_outsourcing(x));
    let own: Vec<usize> = own.map(|x| x.0).collect();
    books(s, &own);
}
/// The same for one of them, after its teams change.
pub fn refresh(s: &mut GameState, id: &str) {
    let at = s.subs.iter().flatten().position(|x| x.id == id);
    books(s, at.as_slice());
}
fn books(s: &mut GameState, own: &[usize]) {
    let day = *s.day;
    if own.is_empty() {
        return;
    }
    let costs: Vec<(usize, f64, usize)> = {
        let people = s.people.iter().enumerate().rev();
        let at: HashMap<&str, usize> = people.map(|(i, p)| (p.id.as_str(), i)).collect();
        let all = s.subs.as_deref().unwrap_or_default();
        let of = |i: &usize| {
            let x: &Sub = &all[*i];
            let teams = s.teams.iter().filter(|t| t.sub.as_ref() == Some(&x.id));
            let mut ids: Vec<usize> = teams
                .flat_map(|t| &t.members)
                .filter_map(|m| at.get(m.as_str()).copied())
                .collect();
            ids.sort_unstable();
            ids.dedup();
            (*i, monthly_cost(s, x, &at), ids.len())
        };
        own.iter().map(of).collect()
    };
    let start = s.start.clone();
    let month = |d: f64| {
        let date = crate::js::Date::new(&start, d).map(|d| d.parts());
        date.map(|(y, m, _)| (y, m))
    };
    let all = s.subs.get_or_insert_default();
    for (i, cost, heads) in costs {
        let x = &mut all[i];
        let earned = |from: f64, to: f64| {
            let log = x.rev_log.iter().flatten();
            let log = log.filter(|e| *e.d > day - from && *e.d <= day - to);
            log.fold(0.0, |a, e| a + *e.amt)
        };
        let recent = earned(365.0, f64::NEG_INFINITY);
        let prior = earned(730.0, 365.0);
        // [#350] a company younger than a year is measured over the months it has existed
        let months = ((day - *x.since) / 30.4).clamp(1.0, 12.0);
        let year = x.cost_log.iter().flatten().filter(|e| *e.d > day - 365.0);
        let (n, sum) = year.fold((0.0, 0.0), |(n, a), e| (n + 1.0, a + *e.amt));
        let usual = if n > 0.0 {
            (sum + cost) / (n + 1.0)
        } else {
            cost
        };
        let margin = if recent > 0.0 {
            (recent - usual * months) / recent
        } else {
            0.0
        };
        let growth = if prior > 0.0 {
            (recent / prior - 1.0).clamp(-0.5, 1.0)
        } else {
            0.0
        };
        x.rev = Num(recent);
        x.margin = Num(margin.clamp(-0.5, 0.6));
        x.g = Num(growth);
        x.heads = Num(heads as f64);
        x.products = Num(0.0);
        let log = x.cost_log.get_or_insert_default();
        if !log.iter().any(|e| month(*e.d) == month(day)) {
            log.push(SubCostLog {
                d: s.day,
                amt: Num(round(cost)),
                heads: Num(heads as f64),
            });
        }
        if log.len() > COSTS {
            log.drain(..log.len() - COSTS);
        }
    }
}
