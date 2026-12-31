//! The large software companies of the world: their growth, risers and fallers, the giants' new markets, and your
//! place among them (`worldMonth` in `src/engine/ranking.ts`).
use std::collections::HashSet;

use serde::Serialize;

use crate::feed::{feed, msg};
use crate::js::{euros, exp, fixed, grouped, ln, pow, round};
use crate::json::{Map, Num};
use crate::market::new_rival;
use crate::outsourcing::is_outsourcing;
use crate::ranking::{ZIPF, giant_revenue, ranking, revenue_at, world_at, year_month};
use crate::rng::Rng;
use crate::state::{
    FeedMessage, Firm, GameState, GameStateStageHistory, GameStateWorld, GameStateWorldMega,
};
use crate::tables::{City, Giant, interp, tables};

const A: [&str; 40] = [
    "Ver", "Nor", "Tal", "Quan", "Ori", "Sil", "Del", "Mar", "Cor", "Hal", "Ast", "Bel", "Cyr",
    "Dyn", "Eri", "Fal", "Gal", "Hel", "Ion", "Kor", "Lux", "Mer", "Nov", "Ost", "Pal", "Rho",
    "Sev", "Tor", "Ulm", "Vel", "Wex", "Xen", "Yor", "Zed", "Ard", "Bri", "Cal", "Dor", "Esk",
    "Fyn",
];
const B: [&str; 15] = [
    "ant", "ex", "ion", "ara", "ica", "ent", "ova", "is", "on", "ix", "ia", "um", "ora", "eon",
    "ys",
];
const KIND: [&str; 14] = [
    "Systems",
    "Software",
    "Technologies",
    "Group",
    "Labs",
    "Digital",
    "Solutions",
    "Networks",
    "Data",
    "Computing",
    "Consulting",
    "",
    "",
    "",
];
/// Where large software companies are from.
const FROM: [&str; 25] = [
    "US", "US", "US", "US", "US", "US", "DE", "GB", "JP", "FR", "IN", "IN", "IL", "SE", "NL", "CA",
    "KR", "ES", "IE", "CN", "CN", "FI", "CH", "BR", "PL",
];
/// Firms simulated one by one, and the place where they stop being so.
const FIRMS: usize = 260;
const OUT: f64 = 420.0;
const TIERS: [f64; 8] = [1.0, 3.0, 10.0, 50.0, 100.0, 500.0, 1_000.0, 10_000.0];
const MONTHS: [&str; 12] = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];
/// Company stages: name and what it means.
pub const STAGES: [(&str, &str); 8] = [
    ("Freelancer", "Working for clients on your own name."),
    ("Startup", "A registered company finding its market."),
    (
        "Scale-up",
        "Revenue or employment grew more than 20% a year over three years, starting with at least 10 employees.",
    ),
    (
        "Mid-size company",
        "At least 50 staff or both financial limits for small companies exceeded.",
    ),
    (
        "Corporation",
        "At least 250 staff or both financial limits for medium-sized companies exceeded.",
    ),
    (
        "Multinational",
        "A corporation working across borders: 1,000+ staff or €500M revenue, in 3+ countries.",
    ),
    (
        "Megacorp",
        "One of the giants: €10B+ revenue or 10,000+ staff, in the world's top 25.",
    ),
    (
        "World #1",
        "The biggest software company in the world. Then: stay there.",
    ),
];

/// Revenue in words: "€1.2B".
pub fn big_money(v: f64) -> String {
    match v {
        _ if v >= 1e11 => format!("€{}B", fixed(v / 1e9, 0)),
        _ if v >= 1e9 => format!("€{}B", fixed(v / 1e9, 1)),
        _ if v >= 1e6 => format!("€{}M", fixed(v / 1e6, 1)),
        _ => euros(round(v)),
    }
}
fn place(rank: f64) -> String {
    format!("#{}", grouped(round(rank)))
}
/// Revenue of the last 12 months, and its growth on the 12 before.
pub fn my_revenue(s: &GameState) -> (f64, f64) {
    let n = s.monthly.len();
    let sum = |from: usize, to: usize| {
        let all = &s.monthly[n.saturating_sub(from)..n.saturating_sub(to)];
        all.iter().fold(0.0, |a, m| a + *m.rev)
    };
    let (now, before) = (sum(12, 0), sum(24, 12));
    let known = before > 0.0 && n >= 24;
    (now, if known { now / before - 1.0 } else { 0.0 })
}

/// A country and a name for a firm nobody simulates. `next` gives numbers under 1.
pub fn firm_brand(next: &mut impl FnMut() -> f64) -> (&'static str, String) {
    fn one<'a>(all: &[&'a str], u: f64) -> &'a str {
        all[(u * all.len() as f64) as usize]
    }
    let cc = one(&FROM, next());
    let kind = one(&KIND, next());
    let name = format!("{}{}", one(&A, next()), one(&B, next()));
    let name = if kind.is_empty() {
        name
    } else {
        format!("{name} {kind}")
    };
    (cc, name)
}
fn firm_name(r: &mut Rng, taken: &mut HashSet<String>) -> String {
    for _ in 0..80 {
        let kind = r.pick(&KIND).copied().unwrap_or_default();
        let (a, b) = (r.pick(&A), r.pick(&B));
        let mut n = format!("{}{}", a.unwrap_or(&A[0]), b.unwrap_or(&B[0]));
        if !kind.is_empty() {
            n = format!("{n} {kind}");
        }
        if taken.insert(n.clone()) {
            return n;
        }
    }
    format!("Firm {}", taken.len())
}
/// A firm at a place in the world.
fn firm(
    r: &mut Rng,
    next: &mut Num,
    y: f64,
    rank: f64,
    founded: f64,
    taken: &mut HashSet<String>,
) -> Firm {
    let cc = *r.pick(&FROM).unwrap_or(&FROM[0]);
    let id = format!("w{}", next.0);
    **next += 1.0;
    let name = firm_name(r, taken);
    let there: Vec<&City> = tables().cities.rows.iter().filter(|c| c.cc == cc).collect();
    let city = if there.is_empty() {
        String::new()
    } else {
        r.pick(&there).map_or_else(String::new, |c| c.l.clone())
    };
    Firm {
        id,
        name,
        cc: cc.into(),
        city,
        founded: Num(founded),
        rev: Num(revenue_at(y, rank)),
        lk: Num(ln(rank)),
        drift: Num(r.gauss(0.0, 0.02)),
        prod: Num(0.5 + r.next()),
        rpe: Num(exp(r.gauss(0.0, 0.3))),
        ..Firm::default()
    }
}
/// The world's own stream of numbers.
fn stream(s: &GameState, w: &GameStateWorld) -> [Num; 4] {
    w.rng.unwrap_or_else(|| {
        let seed = (*s.rng[0] as i64 as u32) ^ 0x9e37_79b9 ^ (*s.day as i64 as u32);
        Rng::seeded(seed)
    })
}
fn giants() -> HashSet<String> {
    tables().giants.iter().map(|g| g.name.clone()).collect()
}
fn seed(s: &GameState, old: Option<GameStateWorld>) -> GameStateWorld {
    let old = old.unwrap_or_default();
    let mut w = GameStateWorld {
        v: Some(Num(2.0)),
        next: Num(1.0),
        mega: Some(Map::new()),
        entered: Some(old.entered.unwrap_or_default()),
        stage: old.stage,
        rng: old.rng,
        ..GameStateWorld::default()
    };
    let (mut own, mut draws) = (stream(s, &w), Num(0.0));
    let r = &mut Rng::of(&mut own, &mut draws);
    let (y, now, mut taken) = (s.year(), year_month(s), giants());
    for i in 0..FIRMS {
        let rank = 3.0 + i as f64 * 1.5 * exp(r.gauss(0.0, 0.1));
        let founded = y - round(r.range(3.0, 40.0));
        w.firms
            .push(firm(r, &mut w.next, now, rank, founded, &mut taken));
    }
    w.rng = Some(own);
    w
}
fn closing_in(s: &mut GameState, name: &str, key: &str, mine: f64, theirs: f64) {
    let head = msg("{{name}} is fighting back", &[("name", name.into())]);
    let body = msg(
        key,
        &[
            ("v0", big_money(mine).into()),
            ("v1", big_money(theirs).into()),
        ],
    );
    feed(s, "bad", head, body, None, None);
}

/// The ranked companies, before their first month.
pub fn begin(s: &mut GameState) {
    let old = s.world.take();
    s.world = Some(seed(s, old));
}
pub fn world_month(s: &mut GameState) {
    let old = s.world.take();
    let known = old.as_ref().is_some_and(|w| w.v.is_some_and(|v| *v == 2.0));
    let mut w = match old {
        Some(w) if known => w,
        old => seed(s, old),
    };
    let (mut own, mut draws) = (stream(s, &w), Num(0.0));
    let r = &mut Rng::of(&mut own, &mut draws);
    let mine = my_revenue(s).0;
    grow_giants(s, &mut w, r, mine);
    grow_firms(s, &mut w, r, mine);
    w.rng = Some(own);
    s.world = Some(w);
    entries(s);
    standing(s);
}
fn grow_giants(s: &mut GameState, w: &mut GameStateWorld, r: &mut Rng, mine: f64) {
    let (day, y) = (*s.day, year_month(s));
    let all = w.mega.get_or_insert_default();
    for g in &tables().giants {
        let x = all
            .entry(g.id.clone())
            .or_insert_with(|| GameStateWorldMega {
                f: Num(r.gauss(0.0, 0.05)),
                fight: None,
            });
        let fights = x.fight.is_some_and(|d| day < *d);
        *x.f = 0.97 * *x.f + r.gauss(0.0, 0.012) + if fights { 0.008 } else { 0.0 };
        let trend = giant_revenue(g, y);
        let theirs = trend * exp(*x.f);
        if mine > theirs * 0.85 && mine < theirs && x.fight.is_none() && trend > 0.0 {
            x.fight = Some(Num(day + 365.0));
            let key = "You're closing in on them ({{v0}} vs {{v1}} a year). Expect price cuts, bundling and aggressive hiring.";
            closing_in(s, &g.name, key, mine, theirs);
        }
    }
}
/// Gibrat's law with momentum, and a pull to the curve: small firms swing more than large ones (Stanley 1996).
fn grow_firms(s: &mut GameState, w: &mut GameStateWorld, r: &mut Rng, mine: f64) {
    let (day, y, now) = (*s.day, s.year(), year_month(s));
    let all = 0..w.firms.len();
    let mut live: Vec<usize> = all.filter(|i| w.firms[*i].gone.is_none()).collect();
    live.sort_by(|a, b| w.firms[*a].lk.total_cmp(&w.firms[*b].lk));
    for (i, at) in live.into_iter().enumerate() {
        let f = &mut w.firms[at];
        f.drift = Num(0.9 * *f.drift + r.gauss(0.0, 0.006));
        let size = exp(-ZIPF * *f.lk);
        let sigma = 0.045 * pow(size / exp(-ZIPF * ln(3.0)), -0.08);
        let young = if y - *f.founded < 8.0 { 0.004 } else { 0.0 };
        let fight = if f.fight.is_some_and(|d| day < *d) {
            0.01
        } else {
            0.0
        };
        let near = mine > *f.rev * 0.85 && mine < *f.rev && f.fight.is_none();
        if near && r.chance(0.1) {
            f.fight = Some(Num(day + 365.0));
            let key = "You're closing in on them ({{v0}} vs {{v1}} a year). They're cutting prices and spending on marketing to stay ahead.";
            closing_in(s, &f.name, key, mine, *f.rev);
        }
        let step = -(*f.drift + young + fight)
            + r.gauss(0.0, sigma / ZIPF)
            + 0.01 * (ln(3.0 + i as f64 * 1.5) - *f.lk);
        *f.lk += step;
        f.rev = Num(revenue_at(now, exp(*f.lk)));
        let hist = f.hist.get_or_insert_default();
        hist.push(Num(round(*f.rev / 1_000.0) * 1_000.0));
        if hist.len() > 13 {
            hist.remove(0);
        }
        if *f.lk > ln(OUT) {
            f.gone = Some(Num(day));
            f.fate = Some(if r.chance(0.3) {
                let rich = tables()
                    .giants
                    .iter()
                    .filter(|g| giant_revenue(g, now) > 1e9);
                let rich: Vec<&Giant> = rich.collect();
                format!("bought by {}", r.pick(&rich).map_or("", |g| &g.name))
            } else {
                "fell out of the top 400".into()
            });
        }
    }
    let mut taken = giants();
    taken.extend(w.firms.iter().map(|f| f.name.clone()));
    let live = w.firms.iter().filter(|f| f.gone.is_none()).count();
    for _ in live..FIRMS {
        let rank = r.range(180.0, 380.0);
        let founded = y - round(r.range(1.0, 10.0));
        w.firms
            .push(firm(r, &mut w.next, now, rank, founded, &mut taken));
    }
    w.firms.retain(|f| f.gone.is_none_or(|d| day - *d < 120.0));
}

fn noun(cat: &str) -> &'static str {
    match cat {
        "website" => "Portal",
        "saas" => "Business",
        "desktop" => "Office",
        "shop" => "Commerce",
        "community" => "Social",
        "api" => "Cloud",
        "game" => "Games",
        "ai" => "Assistant",
        _ => "Apps",
    }
}
/// Giants that enter the markets you're in: two in each at most.
fn entries(s: &mut GameState) {
    let y = year_month(s);
    for g in &tables().giants {
        for (cat, at) in &g.enters {
            let key = format!("{}:{cat}", g.id);
            let Some(c) = tables().cats.get(cat).filter(|c| c.from <= y && y >= *at) else {
                continue;
            };
            let here = || s.rivals.iter().flatten().filter(|x| x.cat == *cat);
            let owned = |x: &&crate::state::Rival| {
                x.parent.as_ref().is_some_and(|p| !p.is_empty()) && x.gone.is_none()
            };
            let (known, full) = (here().next().is_some(), here().filter(owned).count() >= 2);
            let Some(w) = &mut s.world else {
                return;
            };
            let entered = w.entered.get_or_insert_default();
            if entered.contains(&key) || !known {
                continue;
            }
            entered.push(key);
            if full {
                continue;
            }
            let mut x = new_rival(s, cat, *s.day, true);
            let trend = giant_revenue(g, y);
            let brand = (1.4 + (trend / 1e9).max(1.0).log10() * 0.6).clamp(1.2, 3.0);
            let first = g.name.split(' ').next().unwrap_or_default();
            x.name = format!("{first} {}", noun(cat));
            x.parent = Some(g.id.clone());
            x.brand = Num(round(brand * 100.0) / 100.0);
            x.rating = Num(round((*x.rating + 0.2).clamp(3.4, 4.6) * 10.0) / 10.0);
            // a fresh entry starts small and grows on its brand
            x.users = Num(round(*x.users * if y - at < 1.0 { 0.25 } else { 1.0 }));
            let name = x.name.clone();
            s.rivals.get_or_insert_default().push(x);
            let mine = |p: &crate::state::Product| p.stage != "dev" && p.cat == *cat;
            if !s.products.iter().any(mine) {
                continue;
            }
            let own = s.world.as_ref().and_then(|w| w.mega.as_ref()?.get(&g.id));
            let revenue = trend * exp(own.map_or(0.0, |m| *m.f));
            let head = msg(
                "{{name}} enters {{cat}}",
                &[
                    ("name", g.name.as_str().into()),
                    ("cat", c.l.to_lowercase().into()),
                ],
            );
            let body = msg(
                "{{name}} launches with {{v1}}'s brand and money behind it ({{v2}} a year). Expect pressure on price and users.",
                &[
                    ("name", name.into()),
                    ("v1", g.name.as_str().into()),
                    ("v2", big_money(revenue).into()),
                ],
            );
            feed(s, "bad", head, body, None, None);
        }
    }
}

/// Your rank, everyone's movement, milestones and stage.
fn standing(s: &mut GameState) {
    let day = s.day;
    let rows = ranking(s);
    let me = rows.iter().find(|x| x.me).map(|x| (x.rank, x.revenue));
    let noted = rows.iter().filter(|x| x.rank <= 300.0 || x.me || x.rival);
    let now: Map<Num> = noted.map(|x| (x.id.to_owned(), Num(x.rank))).collect();
    let first = rows
        .first()
        .map(|x| (x.revenue, x.id.to_owned(), x.name.to_owned()));
    let first = first.unwrap_or_default();
    let before = s.world.as_ref().and_then(|w| w.rank_hist.last());
    let before = before.map_or(0.0, |x| *x[1]);
    let rank = me.map_or(0.0, |x| x.0);
    let past = rows
        .iter()
        .filter(|x| !x.me && x.rank < before && x.rank >= rank);
    let past: Vec<String> = past.map(|x| x.name.to_owned()).collect();
    let january = s.date().is_some_and(|d| d.parts().1 == 1);
    let Some(w) = &mut s.world else {
        return;
    };
    if w.ly.is_none() || january {
        w.ly = Some(now.clone());
    }
    w.lm = Some(now);
    let top = w.top.get_or_insert_default();
    let revenue = Num(round(me.map_or(0.0, |x| x.1)));
    top.push((day, revenue, Num(round(first.0)), first.1));
    if top.len() > 480 {
        top.remove(0);
    }
    if me.is_none() {
        return;
    }
    w.rank_hist.push([day, Num(rank)]);
    if w.rank_hist.len() > 480 {
        w.rank_hist.remove(0);
    }
    if *w.best == 0.0 || rank < *w.best {
        w.best = Num(rank);
    }
    if rank == 1.0 {
        reign(s);
    } else {
        w.at1 = Num(0.0);
    }
    if before != 0.0 && rank < before {
        climb(s, before, rank, &past);
    } else if before == 1.0 && rank > 1.0 {
        let head = msg("{{name}} took the #1 spot", &[("name", first.2.into())]);
        let body = msg(
            "You're {{v0}} now. Win it back.",
            &[("v0", place(rank).into())],
        );
        feed(s, "bad", head, body, None, None);
    }
    stage(s);
}
/// Another month at the top.
fn reign(s: &mut GameState) {
    let Some(w) = &mut s.world else {
        return;
    };
    *w.at1 += 30.0;
    w.m1 = Some(Num(w.m1.map_or(0.0, |n| n.0) + 1.0));
    *w.at1_best = w.at1_best.max(*w.at1);
    let long = [
        (1.0, "a year"),
        (3.0, "three years"),
        (5.0, "five years"),
        (10.0, "ten years"),
    ];
    for (years, l) in long {
        let Some(w) = &mut s.world else {
            return;
        };
        if *w.at1 != years * 360.0 || w.seen.iter().any(|t| **t == -years) {
            continue;
        }
        w.seen.push(Num(-years));
        let head = msg("#1 for {{l}}", &[("l", l.into())]);
        let body = msg(
            "The world's biggest software company for {{l}} running.",
            &[("l", l.into())],
        );
        feed(s, "good", head, body, None, None);
    }
}
fn climb(s: &mut GameState, before: f64, rank: f64, past: &[String]) {
    let tier = TIERS.into_iter().find(|t| rank <= *t && before > *t);
    let (y, month) = (s.year(), s.date().map_or(1, |d| d.parts().1));
    let Some(w) = &mut s.world else {
        return;
    };
    let new = tier.filter(|t| w.seen.iter().all(|x| **x != *t));
    let (head, body) = if let Some(t) = new {
        w.seen.push(Num(t));
        let head = match t {
            1.0 => msg("You are the world's #1 software company", &[]),
            3.0 => msg("On the world's podium: top 3", &[]),
            _ => msg("Top {{v0}} in the world", &[("v0", grouped(t).into())]),
        };
        let body = if t == 1.0 {
            let first = past.first().map_or("everyone", |n| n);
            msg(
                "Ahead of {{v0}}. Now keep it: the others are coming.",
                &[("v0", first.into())],
            )
        } else {
            let names = past[..past.len().min(3)].join(", ");
            let past = if past.is_empty() {
                "".into()
            } else {
                msg(", past {{v0}}", &[("v0", names.into())]).into()
            };
            msg(
                "{{v0}} {{y}}: {{v2}} by revenue{{v3}}. See Ranking.",
                &[
                    ("v0", MONTHS[(month - 1) as usize].into()),
                    ("y", y.into()),
                    ("v2", place(rank).into()),
                    ("v3", past),
                ],
            )
        };
        (head, body)
    } else if let Some(first) = past.first().filter(|_| rank <= 300.0) {
        let more = if past.len() > 1 {
            let n = (past.len() - 1) as f64;
            msg(" and {{v0}} more", &[("v0", n.into())]).into()
        } else {
            "".into()
        };
        (
            msg(
                "You overtook {{v0}}{{v1}}",
                &[("v0", first.as_str().into()), ("v1", more)],
            ),
            msg(
                "Now {{v0}} in the world by revenue.",
                &[("v0", place(rank).into())],
            ),
        )
    } else {
        return;
    };
    feed(s, "good", head, body, None, None);
}

/// Yearly growth over three years, of staff and sales (OECD and Eurostat 2007).
#[derive(Serialize)]
pub struct Growth {
    /// between two month ends 36 months apart
    jobs: Option<f64>,
    /// between two full years that end on those same dates
    sales: Option<f64>,
}
impl Growth {
    pub fn of(s: &GameState) -> Self {
        let (m, n) = (&s.monthly, s.monthly.len());
        let heads = |back: usize| m.get(n.wrapping_sub(back)).and_then(|x| x.heads);
        let grown = |a: f64, b: f64| (b / a).cbrt() - 1.0;
        let jobs = match (heads(37), heads(1)) {
            (Some(a), Some(b)) if *a > 0.0 => Some(grown(*a, *b)),
            _ => None,
        };
        let base = if n >= 48 {
            m[n - 48..n - 36].iter().fold(0.0, |a, x| a + *x.rev)
        } else {
            0.0
        };
        let sales = (base > 0.0).then(|| grown(base, my_revenue(s).0));
        Self { jobs, sales }
    }
    /// whichever is higher
    fn best(&self) -> f64 {
        match (self.jobs, self.sales) {
            (Some(a), Some(b)) => a.max(b),
            (a, b) => a.or(b).unwrap_or(0.0),
        }
    }
}
/// What the company has: unpaid invoices, offices, equipment, and all of it with its money.
#[derive(Serialize)]
pub struct Assets {
    recv: f64,
    owned: f64,
    gear: f64,
    total: f64,
}
pub fn owned(s: &GameState) -> Assets {
    let recv = s.receivables.iter().filter(|i| !i.bad);
    let recv = recv.fold(0.0, |a, i| a + *i.amt);
    let owned = s.offices.iter().filter(|o| o.own);
    let owned = owned.fold(0.0, |a, o| a + *o.value);
    let gear = s.assets.iter().fold(0.0, |a, x| {
        a + (*x.cost * (1.0 - (*s.day - *x.day) / *x.life)).max(0.0)
    });
    Assets {
        recv,
        owned,
        gear,
        total: s.funds() + recv + owned + gear,
    }
}
/// How big the company is.
pub struct Size {
    pub heads: f64,
    pub revenue: f64,
    pub value: f64,
    countries: f64,
    rank: f64,
    assets: f64,
    /// the highest stage whose own test it passes
    pub stage: usize,
}
/// Everyone who works for you, in companies you bought too.
pub fn all_heads(s: &GameState) -> f64 {
    let subs = s.subs.iter().flatten().filter(|x| !is_outsourcing(x));
    s.people.len() as f64 + subs.fold(0.0, |a, x| a + *x.heads)
}
/// What a software company is worth: its revenue by the multiple of the time, more if it grows.
pub fn value(s: &GameState, revenue: f64, growth: f64) -> f64 {
    let multiple = interp(&tables().sector, year_month(s));
    revenue * multiple * (1.0 + 2.5 * growth).clamp(0.5, 3.0)
}
/// Yearly sales of all software companies.
pub fn world_sales(s: &GameState) -> f64 {
    world_at(year_month(s))
}
#[derive(Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
enum Measure {
    Count,
    Money,
    Part,
    /// a place in the world: 1 is the best
    Rank,
    /// done or not
    Yes,
}
/// Something a stage asks for.
#[derive(Serialize)]
pub struct Need {
    label: FeedMessage,
    now: f64,
    target: f64,
    kind: Measure,
    /// more than the target, not just as much
    strict: bool,
    met: bool,
}
impl Need {
    fn new(label: &str, now: f64, target: f64, kind: Measure) -> Self {
        let met = if kind == Measure::Rank {
            now != 0.0 && now <= target
        } else {
            now >= target
        };
        Self {
            label: msg(label, &[]),
            now,
            target,
            kind,
            strict: false,
            met,
        }
    }
    fn above(label: &str, now: f64, target: f64, kind: Measure) -> Self {
        Self {
            strict: true,
            met: now > target,
            ..Self::new(label, now, target, kind)
        }
    }
}
/// What a stage asks for. The EU's size bands (96/280/EC, 2003/361/EC) end at their staff limit, or when both money
/// limits are exceeded.
pub fn needs(s: &GameState, x: &Size, stage: usize) -> Vec<Need> {
    use Measure::{Count, Money, Part, Rank, Yes};
    let old = s.year() < 2_005.0;
    let band = |staff: f64, sales: f64, assets: f64| {
        vec![
            Need::new("Staff", x.heads, staff, Count),
            Need::above("Annual revenue", x.revenue, sales * 1e6, Money),
            Need::above("Total assets", x.assets, assets * 1e6, Money),
        ]
    };
    match stage {
        1 => {
            let done = f64::from(u8::from(s.company.is_some()));
            vec![Need::new("Register a business", done, 1.0, Yes)]
        }
        2 => {
            let months = s.monthly.len();
            let began = s.monthly.get(months.wrapping_sub(37)).and_then(|m| m.heads);
            let history = months.saturating_sub(1) as f64;
            let began = began.map_or(0.0, |v| v.0);
            let growth = Growth::of(s).best();
            vec![
                Need::new("Months of growth history", history, 36.0, Count),
                Need::new("Employees three years ago", began, 10.0, Count),
                Need::above("Annualized growth over three years", growth, 0.2, Part),
            ]
        }
        3 if old => band(50.0, 7.0, 5.0),
        3 => band(50.0, 10.0, 10.0),
        4 if old => band(250.0, 40.0, 27.0),
        4 => band(250.0, 50.0, 43.0),
        5 => {
            let size = (x.heads / 1_000.0).max(x.revenue / 5e8);
            vec![
                Need::new("1,000 staff or €500M revenue", size, 1.0, Part),
                Need::new("Offices in 3 countries", x.countries, 3.0, Count),
            ]
        }
        6 => {
            let size = (x.revenue / 1e10).max(x.heads / 1e4);
            vec![
                Need::new("€10B revenue or 10,000 staff", size, 1.0, Part),
                Need::new("World top 25", x.rank, 25.0, Rank),
            ]
        }
        7 => vec![Need::new("World #1", x.rank, 1.0, Rank)],
        _ => Vec::new(),
    }
}
/// Staff, or both of the money limits.
fn in_band(stage: usize) -> bool {
    matches!(stage, 3 | 4)
}
pub fn company_size(s: &GameState) -> Size {
    let rows = ranking(s);
    let rank = rows.iter().find(|x| x.me).map_or(0.0, |x| x.rank);
    let (revenue, growth) = my_revenue(s);
    let places: HashSet<&str> = s
        .offices
        .iter()
        .map(|o| tables().city_country(&o.city))
        .collect();
    let mut size = Size {
        heads: all_heads(s),
        revenue,
        value: value(s, revenue, growth),
        countries: places.len() as f64,
        rank,
        assets: owned(s).total,
        stage: 0,
    };
    if s.company.is_some() {
        let passes = |k: &usize| {
            let all = needs(s, &size, *k);
            let met = |i: usize| all[i].met;
            let rest = 1..all.len();
            if in_band(*k) {
                met(0) || rest.into_iter().all(met)
            } else {
                all.iter().all(|n| n.met)
            }
        };
        size.stage = (2..STAGES.len()).rev().find(passes).unwrap_or(1);
    }
    size
}
/// The day the company reaches a higher stage than ever.
fn stage(s: &mut GameState) {
    let Some(c) = &s.company else {
        return;
    };
    let name = c.name.clone();
    let now = company_size(s);
    let k = now.stage;
    let Some(w) = &mut s.world else {
        return;
    };
    let from = w.stage.map_or(0.0, |v| v.0);
    if k as f64 <= from {
        return;
    }
    w.stage = Some(Num(k as f64));
    let sum =
        |f: &dyn Fn(&crate::state::Product) -> f64| s.products.iter().fold(0.0, |a, p| a + f(p));
    let step = GameStateStageHistory {
        day: s.day,
        from: Num(from),
        to: Num(k as f64),
        heads: Num(now.heads),
        rev: Num(now.revenue),
        users: Num(sum(&|p| *p.users)),
        mrr: Num(sum(&|p| *p.mrr)),
        countries: Num(now.countries),
        value: Num(now.value),
        rank: Num(now.rank),
    };
    let hist = s.stage_history.get_or_insert_default();
    hist.push(step);
    let extra = hist.len().saturating_sub(40);
    hist.drain(..extra);
    if k < 2 {
        return;
    }
    let (l, d) = STAGES[k];
    let next = match STAGES.get(k + 1) {
        Some((l, _)) => (*l).into(),
        None => msg("stay on top", &[]).into(),
    };
    let head = msg(
        "{{v0}}: now a {{v1}}",
        &[("v0", name.into()), ("v1", l.to_lowercase().into())],
    );
    let body = msg(
        "{{d}} Next: {{v1}}. See Ranking → Your path.",
        &[("d", d.into()), ("v1", next)],
    );
    feed(s, "good", head, body, None, None);
}
