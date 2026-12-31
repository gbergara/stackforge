//! The ranking screen: the league table, whoever is next above you, and your way to the next stage.
use std::collections::HashSet;

use serde::Serialize;

use crate::advisor::operating_revenue;
use crate::founders::Offices;
use crate::js::{ln, pow, round};
use crate::ranking::{Row, Who, giant_revenue, ranking, revenue_at, rival_revenue, year_month};
use crate::state::{GameState, Rival};
use crate::tables::{interp, tables};
use crate::world::{
    Growth, Need, all_heads, company_size, firm_brand, my_revenue, needs, value, world_sales,
};

/// Below this place the firms around you aren't simulated one by one.
const SIMULATED: f64 = 300.0;
const AROUND: f64 = 5.0;

#[derive(Serialize, Clone)]
struct Company {
    id: String,
    rank: f64,
    name: String,
    cc: String,
    city: String,
    founded: f64,
    rev: f64,
    heads: f64,
    products: f64,
    users: f64,
    value: f64,
    growth: f64,
    me: bool,
    /// the market where it competes with you
    rival: Option<&'static str>,
    giant: bool,
    /// one of the many small firms, sized by Zipf's law
    synth: bool,
    /// countries with an office, home first
    offices: Vec<String>,
}
/// A month's revenue against a year before, or the pace of what is known.
fn pace(all: &[f64]) -> f64 {
    let (n, Some(last)) = (all.len(), all.last()) else {
        return 0.0;
    };
    match n {
        1 => 0.0,
        2..=12 => pow(last / all[0].max(1.0), 12.0 / (n as f64 - 1.0)) - 1.0,
        _ => last / all[n - 13].max(1.0) - 1.0,
    }
}
/// Yearly revenue per employee of an established software firm: about €150k in 1998, 2.5% more each year.
fn per_head(y: f64) -> f64 {
    150_000.0 * pow(1.025, y - 1_998.0)
}
/// The countries where a rival has offices: home first, by its users a year ago (Uppsala: step by step).
pub fn rival_offices(s: &GameState, x: &Rival, all: &mut Offices) -> Vec<String> {
    let Some(home) = x
        .founder
        .as_ref()
        .map(|f| &f.cc)
        .filter(|cc| !cc.is_empty())
    else {
        return Vec::new();
    };
    let mut hist = x.hist.iter().flatten();
    let before = hist.find(|h| *h[0] >= *s.day - 365.0);
    all.of(home, rival_revenue(x, before.map_or(*x.users, |h| *h[1])))
}
fn describe(s: &GameState, row: &Row, all: &mut Offices) -> Company {
    let (y, now) = (s.year(), year_month(s));
    let rev = row.revenue;
    let mut out = Company {
        id: row.id.to_owned(),
        rank: row.rank,
        name: row.name.to_owned(),
        cc: String::new(),
        city: String::new(),
        founded: y,
        rev,
        heads: 0.0,
        products: 1.0,
        users: 0.0,
        value: 0.0,
        growth: 0.0,
        me: row.me,
        rival: None,
        giant: false,
        synth: false,
        offices: Vec::new(),
    };
    match row.who {
        Who::Giant(g) => {
            let before = giant_revenue(g, now - 1.0);
            let ours = |x: &&Rival| x.parent.as_ref() == Some(&g.id) && x.gone.is_none();
            let kids = s.rivals.iter().flatten().filter(ours).count() as f64;
            out.giant = true;
            (out.cc, out.city, out.founded) = (g.cc.clone(), g.city.clone(), g.founded);
            out.growth = giant_revenue(g, now) / before.max(1.0) - 1.0;
            let each = g.rpe * 1_000.0 * pow(1.02, y - 1_998.0);
            out.heads = round(rev / each).max(5.0);
            out.products = 8.0 + round((rev / 1e8).log10() * 6.0) + kids;
            out.users = round(rev / 25.0);
            out.offices = all.of(&g.cc, before);
        }
        Who::Firm(f) => {
            let hist: Vec<f64> = f.hist.iter().flatten().map(|v| v.0).collect();
            (out.cc, out.city, out.founded) = (f.cc.clone(), f.city.clone(), *f.founded);
            out.growth = pace(&hist);
            out.heads = round(rev / (per_head(y) * *f.rpe)).max(10.0);
            let lines = 1.0 + 2.0 * (rev / 1e6).max(1.0).log10();
            out.products = round(lines * *f.prod).max(1.0);
            out.users = round(rev / 40.0);
            out.offices = all.of(&f.cc, hist.first().copied().unwrap_or(rev));
        }
        Who::Rival(x) => {
            let hist = x.hist.as_deref().unwrap_or_default();
            if hist.len() > 12 {
                out.growth = *hist[hist.len() - 1][1] / hist[hist.len() - 13][1].max(1.0) - 1.0;
            }
            out.cc = x
                .founder
                .as_ref()
                .map_or_else(String::new, |f| f.cc.clone());
            out.founded = (crate::js::Date::new(&s.start, *x.since)).map_or(y, |d| d.year() as f64);
            out.heads = round(rev / (per_head(y) * 0.6)).max(2.0);
            out.users = *x.users;
            out.rival = tables().cats.get(&x.cat).map(|c| c.l.as_str());
            out.offices = rival_offices(s, x, all);
        }
        Who::You => {
            let me = s.people.iter().find(|p| p.founder == Some(true));
            out.cc = me.map_or("ES", |p| p.cc.as_str()).to_owned();
            let city = s.headquarters().and_then(|o| tables().cities.get(&o.city));
            out.city = city.map_or_else(String::new, |c| c.l.clone());
            let company = s.company.as_ref();
            out.founded = company.map_or(y, |c| *c.founded);
            out.growth = my_revenue(s).1;
            out.heads = all_heads(s);
            let live = s.products.iter().filter(|p| p.stage != "dev").count() as f64;
            let subs = s.subs.iter().flatten();
            out.products = live + subs.fold(0.0, |a, x| a + *x.products);
            out.users = round(s.products.iter().fold(0.0, |a, p| a + *p.users));
            let mut seen = HashSet::new();
            let places = s.offices.iter().map(|o| tables().city_country(&o.city));
            let places = places.filter(|cc| seen.insert(*cc));
            out.offices = places.map(String::from).collect();
        }
    }
    out.value = value(s, rev, out.growth);
    out
}
/// The firm at a place nobody simulates: named and sized from the Zipf curve.
fn small(s: &GameState, rank: f64) -> Company {
    let y = s.year();
    let mut h = (rank as u64).wrapping_mul(2_654_435_761) as u32;
    let mut next = || {
        h = (h ^ (h >> 15))
            .wrapping_mul(2_246_822_519)
            .wrapping_add(0x9e37_79b9);
        f64::from(h) / 4_294_967_296.0
    };
    let rev = revenue_at(year_month(s), rank);
    let (cc, name) = firm_brand(&mut next);
    let founded = y - 1.0 - (next() * 15.0).floor();
    let products = 1.0 + (next() * 3.0).floor();
    Company {
        id: format!("z{rank}"),
        rank,
        name,
        cc: cc.into(),
        city: String::new(),
        founded,
        rev,
        heads: round(rev / (per_head(y) * 0.5)).max(1.0),
        products,
        users: round(rev / 30.0),
        value: value(s, rev, 0.1),
        growth: next() * 0.4 - 0.1,
        me: false,
        rival: None,
        giant: false,
        synth: true,
        offices: Vec::new(),
    }
}

/// Whoever is next to you at the top of the table.
#[derive(Serialize)]
struct Chase {
    /// above you, or right below when you are first
    next: Option<Company>,
    gap: f64,
    /// to pass them at the pace of both; null: never
    months: Option<f64>,
}
fn chase(s: &GameState, rows: &[Company]) -> Option<Chase> {
    let i = rows.iter().position(|x| x.me)?;
    let me = &rows[i];
    if me.rank == 1.0 {
        let next = rows.get(1).cloned();
        return Some(Chase {
            gap: me.rev - next.as_ref().map_or(0.0, |x| x.rev),
            next,
            months: None,
        });
    }
    let above = i.checked_sub(1).map(|i| &rows[i]);
    let above = above.filter(|x| x.rank == me.rank - 1.0).cloned();
    let up = above.unwrap_or_else(|| small(s, me.rank - 1.0));
    let monthly = |g: f64| ln(1.0 + g.max(-0.9)) / 12.0;
    let (mine, theirs) = (
        monthly(me.growth),
        monthly(if up.synth { 0.08 } else { up.growth }),
    );
    let months =
        (mine > theirs && me.rev > 0.0).then(|| ln(up.rev / me.rev.max(1.0)) / (mine - theirs));
    Some(Chase {
        gap: up.rev - me.rev,
        next: Some(up),
        months,
    })
}

#[derive(Serialize)]
pub struct League {
    /// everyone simulated, by revenue
    rows: Vec<Company>,
    /// the small firms around your place
    around: Vec<Company>,
    chase: Option<Chase>,
    /// yearly sales of the whole industry, and what its firms are worth against theirs
    world: f64,
    multiple: f64,
    /// your stage, from 0 (freelancer) to 7 (first in the world)
    stage: usize,
    /// what the next stage asks for
    needs: Vec<Need>,
    growth: Growth,
    /// what you're worth to the ranking, and whether anyone can buy your shares
    value: f64,
    public: bool,
}
pub fn league(s: &GameState) -> League {
    let mut offices = Offices::new(s.year());
    let rows = ranking(s);
    let rows: Vec<Company> = rows.iter().map(|x| describe(s, x, &mut offices)).collect();
    let me = rows.iter().find(|x| x.me).map_or(0.0, |x| x.rank);
    let mut around = Vec::new();
    if me > SIMULATED {
        let taken = |k: f64| rows.iter().any(|x| x.rank == k);
        let places = (0..=2 * AROUND as usize).map(|i| me - AROUND + i as f64);
        around.extend(places.filter(|k| !taken(*k)).map(|k| small(s, k)));
    }
    let size = company_size(s);
    League {
        chase: chase(s, &rows),
        rows,
        around,
        world: world_sales(s),
        multiple: interp(&tables().sector, year_month(s)),
        stage: size.stage,
        needs: needs(s, &size, size.stage + 1),
        growth: Growth::of(s),
        value: size.value,
        public: s.cap.iter().flatten().any(|c| c.n == "Public shareholders"),
    }
}

/// Sales of the last 12 closed months.
#[derive(Serialize)]
pub struct Sales {
    ttm: f64,
    growth: f64,
    /// [#327] without what was sold once, like a company
    operating: f64,
}
pub fn sales(s: &GameState) -> Sales {
    let (ttm, growth) = my_revenue(s);
    Sales {
        ttm,
        growth,
        operating: operating_revenue(s),
    }
}
