//! Companies for sale and the products they'd bring (`dealsMonth` in `src/engine/acquisitions.ts`,
//! `src/engine/dealProducts.ts`).
use crate::js::{exp, ln, pow, round};
use crate::json::Num;
use crate::ranking::{line, year_month};
use crate::rng::{Rng, fnv};
use crate::state::{
    Deal, GameState, ProductStack, TargetFeature, TargetHistoryEvent, TargetMetrics, TargetProduct,
    TargetWeek,
};
use crate::subsidiaries::deal_rng;
use crate::tables::{Category, StackOption, tables};

const NICHES: [&str; 28] = [
    "booking software for clinics",
    "accounting for small shops",
    "a school management system",
    "logistics tracking",
    "a hotel channel manager",
    "online forms and surveys",
    "payroll for small firms",
    "a property-listing site",
    "event ticketing",
    "a photo-sharing app",
    "a recipe site with a big audience",
    "a translation agency platform",
    "fleet management",
    "e-learning courses",
    "a CRM for estate agents",
    "point-of-sale software",
    "IT consulting for banks",
    "web agency work for retailers",
    "a job board",
    "a casual games studio",
    "warehouse software",
    "a legal-documents service",
    "a dating app",
    "a fitness tracking app",
    "a newsletter platform",
    "security audits",
    "a parking app",
    "a farm-management tool",
];
const STARTS: [&str; 24] = [
    "Bri", "Cal", "Dun", "Ela", "Fro", "Gri", "Hol", "Ith", "Jas", "Kel", "Lor", "Mon", "Nim",
    "Oak", "Pim", "Quo", "Ros", "Sta", "Tur", "Uni", "Vol", "Wyn", "Yar", "Zan",
];
const ENDS: [&str; 12] = [
    "ware", "tek", "ly", "io", "byte", "soft", "stack", "loop", "dock", "grid", "path", "base",
];
const COUNTRIES: [&str; 20] = [
    "ES", "ES", "ES", "PT", "FR", "DE", "IT", "GB", "NL", "PL", "SE", "IE", "US", "US", "EE", "CZ",
    "RO", "AR", "MX", "BR",
];
/// What software companies are worth against their sales (Damodaran).
const TIMES_SALES: [(f64, f64); 16] = [
    (1998.0, 6.0),
    (1999.0, 11.0),
    (2000.0, 14.0),
    (2001.0, 5.0),
    (2002.0, 3.0),
    (2003.0, 3.5),
    (2005.0, 4.5),
    (2007.0, 5.0),
    (2008.0, 2.8),
    (2009.0, 3.2),
    (2013.0, 4.5),
    (2017.0, 6.0),
    (2020.0, 9.0),
    (2021.0, 12.0),
    (2022.0, 6.0),
    (2024.0, 7.0),
];
/// What a buyer pays on top (Betton, Eckbo & Thorburn 2008).
pub const PREMIUM: f64 = 0.3;

/// What buyers pay for a euro of a software company's yearly sales.
pub fn times_sales(at: f64) -> f64 {
    line(&TIMES_SALES, at)
}
/// The value of a company from its sales, growth and margin.
pub fn worth(at: f64, rev: f64, g: f64, margin: f64) -> f64 {
    rev * times_sales(at) * (1.0 + 2.5 * g).clamp(0.5, 3.0) * (0.6 + 2.0 * margin).clamp(0.3, 1.4)
}

/// What looking at the books of a company for sale costs.
pub fn check_cost(d: &Deal) -> f64 {
    (round((*d.price * 0.01) / 100.0) * 100.0).max(5_000.0)
}

pub fn deals(s: &mut GameState) {
    let (at, y, day) = (year_month(s), s.year(), *s.day);
    let last = &s.monthly[s.monthly.len().saturating_sub(12)..];
    let me = last.iter().fold(0.0, |a, m| a + *m.rev).max(80_000.0);
    let cash = s.funds();
    let main = s.rng;
    let Some(w) = s.world.as_mut().filter(|_| s.company.is_some()) else {
        return;
    };
    let mut draws = Num(0.0);
    let _ = deal_rng(w, &main, &mut draws);
    let mut own = w.drng.unwrap_or_default();
    let mut r = Rng::of(&mut own, &mut draws);
    let mut all = w.deals.take().unwrap_or_default();
    all.retain(|d| *d.expires > day);
    while all.len() < 4 + usize::from(r.chance(0.5)) {
        let rev = round((me * exp(r.gauss(ln(0.4), 0.9))) / 1_000.0) * 1_000.0;
        let cc = COUNTRIES[r.index(COUNTRIES.len())];
        let margin = r.gauss(0.08, 0.14).clamp(-0.35, 0.4);
        let g = r.gauss(0.1, 0.18).clamp(-0.3, 0.8);
        let spread = 0.08 + r.next() * 0.1;
        // the true margin is somewhere in the range, not always the middle; sellers price on what they show
        let lo = margin - spread * (0.3 + r.next());
        let hi = margin + spread * (0.3 + r.next());
        let shown = f64::midpoint(lo, hi);
        let id = format!("d{day}-{}-{}", all.len(), (r.next() * 1e6).floor());
        let name = format!(
            "{}{}",
            STARTS[r.index(STARTS.len())],
            ENDS[r.index(ENDS.len())]
        );
        let cities: Vec<&str> = {
            let here = tables().cities.rows.iter().filter(|c| c.cc == cc);
            here.map(|c| c.l.as_str()).collect()
        };
        let city = r.pick(&cities).copied().unwrap_or_default();
        let what = NICHES[r.index(NICHES.len())];
        let each = 60_000.0 * pow(1.025, y - 1_998.0);
        let products = 1.0 + (r.next() * 3.0).floor();
        let price = round((worth(at, rev, g, shown) * (1.0 + PREMIUM)) / 1_000.0) * 1_000.0;
        let deal = Deal {
            name,
            cc: cc.into(),
            city: city.into(),
            what: what.into(),
            rev: Num(rev),
            margin: Num(margin),
            lo: Num(lo),
            hi: Num(hi),
            g: Num(g),
            heads: Num(round(rev / each).max(2.0)),
            products: Num(products),
            price: Num(price),
            expires: Num(day + 45.0 + (r.next() * 60.0).floor()),
            founded: Some(Num(day - 365.0 * (2.0 + f64::from(fnv(&id) % 12)))),
            id,
            ..Default::default()
        };
        all.push(with_products(deal, y));
    }
    // a large ranked firm open to offers, when you could almost afford one
    let firms = w.firms.iter().filter(|f| f.gone.is_none());
    let small = firms.reduce(|a, b| if *b.rev < *a.rev { b } else { a });
    if let Some(small) = small
        && cash > worth(at, *small.rev, 0.1, 0.1) * 0.5
        && !all
            .iter()
            .any(|d| d.firm.as_ref().is_some_and(|f| !f.is_empty()))
        && r.chance(0.3)
    {
        let margin = r.gauss(0.12, 0.08).clamp(-0.1, 0.3);
        let id = format!("d{day}-f{}", small.id);
        let products = 4.0 + (r.next() * 6.0).floor();
        let price = worth(at, *small.rev, 0.1, margin) * (1.0 + PREMIUM);
        let deal = Deal {
            name: small.name.clone(),
            cc: small.cc.clone(),
            city: small.city.clone(),
            what: "a large software firm (ranked)".into(),
            rev: small.rev,
            margin: Num(margin),
            lo: Num(margin - 0.05),
            hi: Num(margin + 0.05),
            g: Num(0.1),
            heads: Num(round(*small.rev / 150_000.0)),
            products: Num(products),
            price: Num(round(price / 1e5) * 1e5),
            expires: Num(day + 60.0),
            firm: Some(small.id.clone()),
            founded: Some(Num(day - 365.0 * (14.0 + f64::from(fnv(&id) % 24)))),
            id,
            ..Default::default()
        };
        all.push(with_products(deal, y));
    }
    w.deals = Some(all);
    w.drng = Some(own);
}

/// A number from 0 to 1 that is always the same for a text.
fn unit(seed: &str) -> f64 {
    f64::from(fnv(seed)) / 4_294_967_296.0
}
/// Texts that start the same way: one product's.
struct Seed<'a>(&'a str);
impl Seed<'_> {
    fn unit(&self, k: &str) -> f64 {
        unit(&format!("{}:{k}", self.0))
    }
    fn range(&self, k: &str, a: f64, b: f64) -> f64 {
        a + (b - a) * self.unit(k)
    }
}
/// To the nearest hundredth, thousandth…
fn places(x: f64, unit: f64) -> f64 {
    round(x * unit) / unit
}
fn whole(x: f64, a: f64, b: f64) -> f64 {
    round(x).min(b).max(a)
}

/// The kind of product that fits what a company does.
fn category(what: &str, i: usize, y: f64) -> &'static str {
    let app = what.match_indices("app").any(|(at, _)| {
        let next = what[at + 3..].chars().next();
        !next.is_some_and(|c| c.is_ascii_alphanumeric() || c == '_')
    });
    let has = |words: &[&str]| words.iter().any(|w| what.contains(w));
    let want = if has(&["large software firm"]) {
        ["saas", "desktop", "api", "mobile", "website"][i % 5]
    } else if has(&["game"]) {
        "game"
    } else if app || has(&["parking", "fitness", "dating", "photo"]) {
        "mobile"
    } else if has(&["site", "recipe", "newsletter", "job board", "listing"]) {
        "website"
    } else if has(&["point-of-sale", "shop", "ticketing"]) {
        "shop"
    } else if has(&["API", "translation"]) {
        "api"
    } else {
        "saas"
    };
    let open = || tables().cats.rows.iter().filter(|c| c.from <= y);
    let own = open().find(|c| c.id == want).or_else(|| open().next_back());
    own.map_or("saas", |c| &c.id)
}

fn stack(cat: &Category, y: f64, seed: &Seed) -> ProductStack {
    let mut out = ProductStack::default();
    for g in crate::stack::GROUPS {
        let ever: Vec<&StackOption> = tables().stacks.iter().filter(|o| o.g == g).collect();
        let mut all = ever.clone();
        all.retain(|o| o.yr <= y);
        let mut options = all.clone();
        if g == cat.group {
            options.retain(|o| cat.any.contains(&o.v));
            if options.is_empty() {
                options.clone_from(&all);
            }
        } else if g == "client" && cat.group.is_empty() {
            options.retain(|o| o.v == "none");
        } else if options.len() > 1 {
            options.retain(|o| o.v != "none");
        }
        if options.is_empty() {
            options = if all.is_empty() { ever } else { all };
        }
        let at = (seed.unit(&format!("stack:{g}")) * options.len() as f64) as usize;
        out.set(g, &options[at % options.len()].v);
    }
    out
}

/// Twelve weeks that lead to today's numbers.
fn weeks(m: &TargetMetrics, seed: &str) -> Vec<TargetWeek> {
    let seed = Seed(seed);
    let week = |ago: u32| {
        let k = f64::from(ago);
        if ago == 0 {
            return TargetWeek {
                ago_weeks: Num(k),
                users: m.users,
                paying: m.paying,
                mrr: m.mrr,
                rating: m.rating,
                bugs: m.bugs,
                debt: m.debt,
                churn: m.churn,
            };
        }
        let grown = 1.0 + *m.growth / 52.0;
        let then = pow(grown, -k) * (0.96 + 0.08 * seed.unit(&format!("week:{ago}")));
        let rating = *m.rating - 0.03 * k + (seed.unit(&format!("wr:{ago}")) - 0.5) * 0.08;
        let bugs = *m.bugs * (0.85 + 0.2 * seed.unit(&format!("wb:{ago}")));
        let churn = *m.churn * (0.9 + 0.2 * seed.unit(&format!("wc:{ago}")));
        TargetWeek {
            ago_weeks: Num(k),
            users: Num(round(*m.users * then).max(1.0)),
            paying: Num(round(*m.paying * then).max(0.0)),
            mrr: Num(round(*m.mrr * then).max(0.0)),
            rating: Num(places(rating.clamp(1.0, 5.0), 100.0)),
            bugs: Num(places(bugs, 100.0).max(0.0)),
            debt: Num(places(*m.debt * (0.8 + (0.15 * k) / 11.0), 100.0).max(0.0)),
            churn: Num(places(churn.max(0.0), 1_000.0)),
        }
    };
    (0..12).rev().map(week).collect()
}

/// What the seller says: a bit better than it is.
fn claims(m: &TargetMetrics, key: &str) -> TargetMetrics {
    let range = |k: &str, a: f64, b: f64| Seed(key).range(&format!("claim:{k}"), a, b);
    let up = |k: &str, a: f64, b: f64| 1.0 + range(k, a, b);
    let down = |k: &str, a: f64, b: f64| 1.0 - range(k, a, b);
    let growth = *m.growth + range("g", 0.08, 0.35);
    let uptime = *m.uptime + range("up", 0.001, 0.008);
    TargetMetrics {
        users: Num(round(*m.users * up("users", 0.08, 0.38)).max(1.0)),
        paying: Num(round(*m.paying * up("paying", 0.08, 0.35)).max(0.0)),
        mrr: Num(round(*m.mrr * up("mrr", 0.1, 0.45)).max(0.0)),
        revenue: Num(round(*m.revenue * up("rev", 0.1, 0.4)).max(0.0)),
        growth: Num(places(growth.clamp(-0.5, 1.5), 1_000.0)),
        rating: Num(places(
            (*m.rating + range("r", 0.2, 0.7)).clamp(1.0, 5.0),
            100.0,
        )),
        churn: Num(places(
            (*m.churn * down("churn", 0.2, 0.45)).max(0.001),
            1_000.0,
        )),
        bugs: Num(round(*m.bugs * down("bugs", 0.25, 0.55)).max(0.0)),
        debt: Num(places(*m.debt * down("debt", 0.2, 0.45), 100.0).max(0.0)),
        uptime: Num(places(uptime.clamp(0.9, 0.9999), 10_000.0)),
        security: Num(whole(*m.security * up("sec", 0.1, 0.3), 0.0, 100.0)),
        stack_quality: Num(whole(
            *m.stack_quality * up("stack", 0.08, 0.25),
            0.0,
            100.0,
        )),
        price: m.price,
        features_done: m.features_done,
        backlog: m.backlog,
    }
}

const PARTS: [&str; 6] = ["Core", "Pro", "Go", "Cloud", "Studio", "Plus"];
pub const COLORS: [&str; 8] = [
    "#ffb547", "#a98bff", "#5fd3e6", "#ff8f6b", "#5ad49a", "#f2c94c", "#ff6b9e", "#8fb3ff",
];

/// The products a company has: those it was sold with, or made from what it does.
pub fn products_of(d: &Deal, y: f64) -> Vec<TargetProduct> {
    match &d.items {
        Some(all) if !all.is_empty() => all.clone(),
        _ => with_products(d.clone(), y).items.unwrap_or_default(),
    }
}
/// The products a company for sale has.
fn with_products(mut d: Deal, y: f64) -> Deal {
    let n = d.products.max(1.0) as usize;
    let weight = |i: usize| {
        let luck = 0.8 + 0.4 * unit(&format!("{}:w:{i}", d.id));
        (1.0 / pow(1.0 + i as f64, 0.7)) * luck
    };
    let weights: Vec<f64> = (0..n).map(weight).collect();
    let all = weights.iter().fold(0.0, |a, w| a + w);
    let sales = (*d.rev * 0.85).max(0.0);
    let made = weights.iter().enumerate().map(|(i, w)| {
        let annual = round(sales * (w / all)).max(0.0);
        let heads = round((*d.heads * w) / all).max(1.0);
        product(&d, i, annual, heads, y)
    });
    d.items = Some(made.collect());
    d
}
fn product(d: &Deal, i: usize, annual: f64, heads: f64, y: f64) -> TargetProduct {
    let key = format!("{}:p{i}", d.id);
    let seed = Seed(&key);
    let id = category(&d.what, i, y);
    let t = tables();
    let cat = t.cats.get(id).unwrap_or(&t.cats.rows[0]);
    let model = match id {
        _ if cat.b2b => "sub",
        "website" | "community" => "ads",
        "game" | "desktop" => "once",
        _ => "freemium",
    };
    let usual = t.models.get(model).map_or(0.0, |m| m.price);
    let base = usual * if cat.b2b && model != "ads" { 1.5 } else { 1.0 };
    let industry = (cat.b2b && seed.unit("ind") > 0.45).then(|| {
        let all = &t.industries.rows;
        &all[(seed.unit("ind2") * all.len() as f64) as usize]
    });
    let value = industry.map_or(1.0, |x| x.value);
    let price = places(base * value * seed.range("pr", 0.78, 1.28), 100.0);
    let once = model == "once";
    let mrr = if once { 0.0 } else { round(annual / 12.0) };
    let conv = match model {
        "ads" => 1.0,
        "once" => 0.08,
        "freemium" => 0.03,
        _ => 0.05,
    };
    let paying = if once {
        round((2.0 * annual) / price.max(1.0)).max(10.0)
    } else {
        let month = if mrr > 0.0 { mrr } else { annual / 12.0 };
        round(month / price.max(0.1)).max(5.0)
    };
    let stack = stack(cat, y, &seed);
    let half = |k: &str| seed.unit(k) - 0.5;
    let q = seed.unit("q");
    let bugs = whole(1.0 + q * 19.0 + half("bugs") * 10.0, 0.0, 35.0);
    let debt = whole(4.0 + q * 24.0 + half("debt") * 10.0, 0.0, 70.0);
    let rating = 4.55 - bugs * 0.035 - debt * 0.012 + half("rat") * 0.5;
    let churn = cat.churn
        * if model == "ads" { 1.15 } else { 1.0 }
        * (0.65 + half("ch") * 0.9 + bugs * 0.018 + debt * 0.006);
    let uptime = 0.9995 - bugs / 8_000.0 - debt / 30_000.0 + half("up") * 0.006;
    let security = 78.0 - bugs * 1.2 - debt * 0.55 + half("sec") * 22.0;
    let done = whole(4.0 + seed.unit("fd") * 10.0, 3.0, 14.0);
    let backlog = whole(2.0 + seed.unit("bl") * 15.0, 1.0, 20.0);
    let mut actual = TargetMetrics {
        users: Num(round(paying / f64::max(0.01, conv)).max(20.0)),
        paying: Num(paying),
        mrr: Num(mrr),
        revenue: Num(annual),
        growth: Num(places((*d.g + half("g") * 0.3).clamp(-0.45, 1.2), 1_000.0)),
        rating: Num(places(rating.clamp(2.1, 4.95), 100.0)),
        churn: Num(places(churn.clamp(0.002, 0.35), 1_000.0)),
        bugs: Num(bugs),
        debt: Num(debt),
        uptime: Num(places(uptime.clamp(0.93, 0.9998), 10_000.0)),
        security: Num(whole(security, 15.0, 98.0)),
        stack_quality: Num(whole(stack.quality() + half("sq") * 16.0, 25.0, 98.0)),
        price: Num(price),
        features_done: Num(done),
        backlog: Num(backlog),
    };
    let mut claimed = claims(&actual, &key);
    let names = || cat.features.iter().chain(&cat.requests);
    let known = cat.features.len();
    let done = whole(done, 1.0, known as f64) as usize;
    let todo = (names().count() - done).min(backlog.max(1.0) as usize);
    let feature = |(k, name): (usize, &String)| {
        let (status, from) = if k < done {
            ("done", 10.0)
        } else {
            ("todo", 25.0)
        };
        let votes = from + seed.unit(&format!("fv:{name}")) * 90.0;
        TargetFeature {
            name: name.clone(),
            status: status.into(),
            votes: Num(whole(votes, 0.0, 150.0)),
        }
    };
    let features: Vec<TargetFeature> = names().take(done + todo).enumerate().map(feature).collect();
    let n_done = done.min(features.len()) as f64;
    let left = features.len() as f64 - n_done;
    let more = round(seed.range("cf", 0.0, 2.0));
    actual.features_done = Num(n_done);
    claimed.features_done = Num((n_done + more).min(features.len() as f64));
    actual.backlog = Num(left);
    claimed.backlog = Num((left - round(seed.range("cb", 0.0, 2.0))).max(0.0));
    let weeks_shown = weeks(&claimed, &format!("{key}:claim"));
    TargetProduct {
        id: format!("{}-p{i}", d.id),
        name: if d.products.max(1.0) == 1.0 {
            d.name.clone()
        } else {
            format!("{} {}", d.name, PARTS[i % PARTS.len()])
        },
        cat: cat.id.clone(),
        model: model.into(),
        stage: "live".into(),
        color: Some(COLORS[i % COLORS.len()].into()),
        industry: industry.map(|x| x.id.clone()),
        stack,
        history: history(d, &seed, &actual, &features[..n_done as usize]),
        features,
        weeks: weeks(&actual, &key),
        claimed_weeks: weeks_shown,
        actual,
        claimed,
        headcount: Num(heads),
    }
}

fn history(
    d: &Deal,
    seed: &Seed,
    m: &TargetMetrics,
    shipped: &[TargetFeature],
) -> Vec<TargetHistoryEvent> {
    let event = |kind: &str, ago: f64, detail: Option<f64>| TargetHistoryEvent {
        ago_days: Num(ago),
        kind: kind.into(),
        detail: detail.map(Num),
        ..Default::default()
    };
    let days = |k: &str, a: f64, b: f64| round(seed.range(k, a, b));
    let launch = 365.0 * 2.0 + days("launch", 0.0, 365.0 * 3.0);
    let mut out = vec![TargetHistoryEvent {
        version: Some("1.0".into()),
        ..event("launch", launch, None)
    }];
    for r in 0..2 + (seed.unit("rels") * 3.0) as usize {
        let ago = days(&format!("rel:{r}:d"), 25.0, (launch - 30.0).max(45.0));
        let which = seed.unit(&format!("rel:{r}:f")) * shipped.len() as f64;
        let year = 1.0 + ((launch - ago) / 365.0).floor();
        out.push(TargetHistoryEvent {
            version: Some(format!("{year}.{}.0", (r + 1) % 10)),
            feature: shipped.get(which as usize).map(|f| f.name.clone()),
            ..event("release", ago, None)
        });
    }
    if seed.unit("price") > 0.5 {
        let old = places(*m.price * seed.range("oldp", 0.7, 0.95), 100.0);
        out.push(event("pricing", days("priced", 60.0, 700.0), Some(old)));
    }
    if *d.heads > 1.0 {
        let old = round(*d.heads * seed.range("oldteam", 0.5, 0.85)).max(1.0);
        out.push(event("team", days("teamd", 60.0, 800.0), Some(old)));
    }
    if *m.uptime < 0.994 {
        let hours = days("hours", 2.0, 18.0);
        out.push(event("outage", days("outage", 20.0, 500.0), Some(hours)));
    }
    if *m.security < 55.0 {
        out.push(event(
            "security",
            days("sec", 30.0, 600.0),
            Some(*m.security),
        ));
    }
    out.sort_by(|a, b| b.ago_days.total_cmp(&a.ago_days));
    out
}
