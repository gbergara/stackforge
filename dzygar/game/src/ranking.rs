//! The world's software companies by revenue, and offers for the whole company (`src/engine/ranking.ts`,
//! `src/engine/ending.ts`).
use crate::feed::{feed, msg};
use crate::js::{euros, exp, grouped, ln, pow, round};
use crate::json::Num;
use crate::state::{Firm, GameState, GameStateSaleCo, Rival};
use crate::sunset::multiple;
use crate::tables::{Giant, tables};

/// Software revenue of the world by year, in billions, and how many firms share it.
const WORLD: [(f64, f64); 13] = [
    (1998.0, 330.0),
    (2000.0, 420.0),
    (2001.0, 410.0),
    (2003.0, 430.0),
    (2005.0, 520.0),
    (2008.0, 750.0),
    (2009.0, 720.0),
    (2012.0, 900.0),
    (2015.0, 1_000.0),
    (2019.0, 1_250.0),
    (2021.0, 1_400.0),
    (2024.0, 1_600.0),
    (2026.0, 1_750.0),
];
const FIRMS: [(f64, f64); 5] = [
    (1998.0, 600_000.0),
    (2008.0, 1_100_000.0),
    (2016.0, 1_600_000.0),
    (2024.0, 2_000_000.0),
    (2030.0, 2_300_000.0),
];
/// Zipf's law for firm sizes (Axtell 2001).
pub const ZIPF: f64 = 1.05;

pub fn line(t: &[(f64, f64)], y: f64) -> f64 {
    if y <= t[0].0 {
        return t[0].1;
    }
    let step = t.windows(2).find(|w| y < w[1].0);
    step.map_or(t[t.len() - 1].1, |w| {
        w[0].1 + (w[1].1 - w[0].1) * ((y - w[0].0) / (w[1].0 - w[0].0))
    })
}
/// The year with its month as a fraction.
pub fn year_month(s: &GameState) -> f64 {
    let month = s.date().map_or(1, |d| d.parts().1);
    s.year() + (month - 1) as f64 / 12.0
}
/// A giant's yearly revenue: exponential between the known years, and half the last growth after them.
pub fn giant_revenue(g: &Giant, y: f64) -> f64 {
    if y < g.founded {
        return 0.0;
    }
    let a = &g.arc;
    let (first, last) = (a[0], a[a.len() - 1]);
    if y <= first.0 {
        let part = (y - g.founded + 1.0).max(0.05) / (first.0 - g.founded + 1.0).max(1.0);
        return first.1 * 1e9 * part.min(1.0);
    }
    if let Some(w) = a.windows(2).find(|w| y < w[1].0) {
        let t = (y - w[0].0) / (w[1].0 - w[0].0);
        return exp(ln(w[0].1) + (ln(w[1].1) - ln(w[0].1)) * t) * 1e9;
    }
    let before = a[a.len() - 2];
    let on = ((y - last.0) / (last.0 - before.0)).min(4.0) * 0.5;
    last.1 * 1e9 * pow(last.1 / before.1, on)
}
/// What a rival with that many users earns a year.
pub fn rival_revenue(x: &Rival, users: f64) -> f64 {
    let pays = match x.model.as_str() {
        "ads" => 1.0,
        "once" => 0.08 * 0.15,
        "freemium" => 0.03,
        _ => 0.05,
    };
    users * *x.price * pays * 12.0
}

/// What the largest firm earns by Zipf's law.
fn largest(y: f64) -> f64 {
    0.035 * world_at(y)
}
/// Yearly sales of the whole industry.
pub fn world_at(y: f64) -> f64 {
    line(&WORLD, y) * 1e9
}
/// The place of a revenue among the small firms; there is no lower place than last.
pub fn rank_at(y: f64, revenue: f64) -> f64 {
    pow(largest(y) / revenue.max(1.0), 1.0 / ZIPF).min(line(&FIRMS, y))
}
pub fn revenue_at(y: f64, rank: f64) -> f64 {
    largest(y) * pow(rank.max(1.0), -ZIPF)
}

#[derive(Clone, Copy)]
pub enum Who<'a> {
    Giant(&'static Giant),
    Firm(&'a Firm),
    Rival(&'a Rival),
    You,
}
pub struct Row<'a> {
    pub who: Who<'a>,
    pub id: &'a str,
    pub name: &'a str,
    pub revenue: f64,
    pub me: bool,
    /// a rival in one of the markets
    pub rival: bool,
    pub rank: f64,
}
/// Everyone by revenue, with their place in the world: below the simulated firms, Zipf's law says how many are ahead.
pub fn ranking(s: &GameState) -> Vec<Row<'_>> {
    let y = year_month(s);
    let mut rows = Vec::new();
    let mut add = |who, id, name, revenue| {
        rows.push(Row {
            who,
            id,
            name,
            revenue,
            me: id == "me",
            rival: matches!(who, Who::Rival(_)),
            rank: 0.0,
        });
    };
    let world = s.world.as_ref();
    for g in &tables().giants {
        let now = world.and_then(|w| w.mega.as_ref()?.get(&g.id));
        let revenue = giant_revenue(g, y) * exp(now.map_or(0.0, |m| *m.f));
        if revenue >= 1e5 {
            add(Who::Giant(g), g.id.as_str(), g.name.as_str(), revenue);
        }
    }
    let firms = || world.into_iter().flat_map(|w| &w.firms);
    for f in firms().filter(|f| f.gone.is_none()) {
        add(Who::Firm(f), &f.id, &f.name, *f.rev);
    }
    for x in s.rivals.iter().flatten() {
        let revenue = rival_revenue(x, *x.users);
        let own = x.parent.as_ref().is_none_or(String::is_empty);
        if x.gone.is_none() && own && revenue >= 1e4 {
            add(Who::Rival(x), &x.id, &x.name, revenue);
        }
    }
    if let Some(c) = &s.company {
        let last = &s.monthly[s.monthly.len().saturating_sub(12)..];
        let revenue = last.iter().fold(0.0, |a, m| a + *m.rev);
        add(Who::You, "me", &c.name, revenue);
    }
    rows.sort_by(|a, b| b.revenue.total_cmp(&a.revenue));
    let floor = firms().filter(|f| f.gone.is_none());
    let floor = floor.fold(f64::INFINITY, |a, f| a.min(*f.rev));
    let mut before = 0.0;
    for (i, x) in rows.iter_mut().enumerate() {
        let place = i as f64 + 1.0;
        x.rank = if x.revenue >= floor {
            place
        } else {
            place.max(round(rank_at(y, x.revenue))).max(before + 1.0)
        };
        before = x.rank;
    }
    rows
}

/// What investors would say the company is worth, or its price on the stock market.
pub fn company_value(s: &GameState) -> f64 {
    if let Some(x) = &s.stock {
        return *x.price * *x.shares;
    }
    private_value(s)
}
/// What investors would say it's worth, listed or not.
pub fn private_value(s: &GameState) -> f64 {
    let monthly = s.products.iter().fold(0.0, |a, p| a + *p.mrr);
    let worth = monthly * 12.0 * multiple(s.year());
    round(worth.max(s.last_post.map_or(0.0, |v| v.0)) / 1e4) * 1e4
}
/// Your part of the company.
pub fn my_share(s: &GameState) -> f64 {
    if s.company.is_none() {
        return 0.0;
    }
    let first = s.cap.as_ref().and_then(|c| c.first());
    first.map_or(100.0, |c| *c.pct) / 100.0
}

/// A buyer for the whole company, and every January the 100 largest software companies.
pub fn ending(s: &mut GameState) {
    let day = *s.day;
    let due = |d: &mut Num| **d != 0.0 && day >= **d;
    if s.sale_co_at.take_if(due).is_some() {
        let over = s.rng().range(0.2, 0.5);
        let price = round((company_value(s) * (1.0 + over)) / 1e4) * 1e4;
        let buyers = [
            "A larger rival",
            "A private equity fund",
            "A global software group",
        ];
        let by = s.rng().pick(&buyers).map_or("", |x| x);
        s.sale_co = Some(GameStateSaleCo {
            price: Num(price),
            by: by.into(),
            until: Num(day + 30.0),
        });
        let share = my_share(s);
        let head = msg(
            "An offer for the whole company: {{v0}}",
            &[("v0", euros(price).into())],
        );
        let body = msg(
            "A buyer offers {{v0}} ({{v1}}% over its value). Your {{v2}}% would bring you {{v3}}. Accepting ends your story with the company; the offer stands for 30 days: Ranking → Your legacy.",
            &[
                ("v0", euros(price).into()),
                ("v1", round(over * 100.0).into()),
                ("v2", round(share * 100.0).into()),
                ("v3", euros(price * share).into()),
            ],
        );
        feed(s, "decision", head, body, None, None);
    }
    s.sale_co.take_if(|o| day >= *o.until);
    let fifteenth = s
        .date()
        .is_some_and(|d| (d.parts().1, d.parts().2) == (1, 15));
    let done = s.top100.map_or(0.0, |v| v.0) >= s.year();
    if fifteenth && s.company.is_some() && s.world.is_some() && !done {
        top_100(s);
    }
}
fn top_100(s: &mut GameState) {
    let y = s.year();
    s.top100 = Some(Num(y));
    let rows = ranking(s);
    let me = rows.iter().find(|x| x.me).map(|x| x.rank);
    let top: Vec<_> = rows.iter().take(5).map(|x| x.name).collect();
    let on = me.is_some_and(|r| r <= 100.0);
    let place = me.map_or_else(|| "—".to_owned(), |r| format!("#{}", grouped(round(r))));
    let values = [("top", top.join(", ").into()), ("rank", place.into())];
    let head = msg(
        "The Top 100 software companies of {{y}}",
        &[("y", (y - 1.0).into())],
    );
    let body = if on {
        msg("Led by {{top}}. You are {{rank}}.", &values)
    } else {
        msg(
            "Led by {{top}}. You are not on the list yet ({{rank}}).",
            &values,
        )
    };
    feed(s, if on { "good" } else { "" }, head, body, None, None);
}
