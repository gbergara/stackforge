//! The market a product sells in: fashion, rivals, devices, rules and price.
use serde::Serialize;

use crate::founders::founder;
use crate::js::{exp, pow, round};
use crate::json::Num;
use crate::money::demand;
use crate::state::{GameState, Product, ProductKept, ProductStack, Rival};
use crate::tables::{Category, Industry, Rule, interp, tables};

/// How far buyers' budgets spread (the deviation of their logarithm) for businesses and for consumers, who are closer to
/// each other and so react more to a price.
const SPREAD_B2B: f64 = 0.8;
const SPREAD_CONSUMER: f64 = 0.6;
/// How much a price counts when buyers choose between products.
const WEIGHT_B2B: f64 = 0.3;
const WEIGHT_CONSUMER: f64 = 0.5;
/// What a star more than the usual lets you charge, and the usual.
const STAR: f64 = 0.15;
const USUAL_STARS: f64 = 3.6;
/// How much of the way to a new market price goes by in a month, and how much of an old game's buyers' habits stays.
const MOVES: f64 = 0.15;
const STAYS: f64 = 0.75;
const PHONES: [&str; 4] = ["ios", "android", "rn", "flutter"];

/// How fast more advertising drives users away.
const AD_STEEPNESS: f64 = 0.8;

pub fn category(id: &str) -> &'static Category {
    let t = tables();
    t.cats.get(id).unwrap_or(&t.cats.rows[0])
}
impl Product {
    pub fn category(&self) -> &'static Category {
        category(&self.cat)
    }
    pub fn ads(&self) -> bool {
        self.model == "ads"
    }
    /// The industry it is made for, when it sells to businesses.
    fn sold_to(&self) -> Option<&'static Industry> {
        let id = self.industry.as_deref().filter(|_| self.category().b2b)?;
        tables().industries.get(id)
    }
    pub fn industry_share(&self) -> f64 {
        self.sold_to().map_or(1.0, |i| i.share)
    }
    /// The features that industry's rules ask for.
    pub fn rules(&self) -> impl Iterator<Item = &'static Rule> {
        let rules = self.sold_to().map_or(&[][..], |i| &i.rules);
        rules.iter().filter(|r| !r.f.is_empty())
    }
    /// What the market expects to pay for this product today.
    pub fn usual_price(&self) -> f64 {
        let moved = self.mkt.filter(|_| !self.ads());
        self.base_price() * moved.map_or(1.0, |m| *m)
    }
    /// The price for its kind, before the year, rivals and its rating move it.
    pub fn base_price(&self) -> f64 {
        let base = tables().models.get(&self.model).map_or(1.0, |m| m.price);
        let business = if self.category().b2b && !self.ads() {
            1.5
        } else {
            1.0
        };
        let worth = if self.ads() {
            1.0
        } else {
            self.sold_to().map_or(1.0, |i| i.value)
        };
        base * business * worth
    }
    /// The advertising that earns the most over a user's lifetime.
    pub fn best_ads(&self) -> f64 {
        round((self.usual_price() / AD_STEEPNESS) * 100.0) / 100.0
    }
    /// Companies with the budget for it, when sales talk to them.
    pub fn can_pay(&self) -> f64 {
        if self.ads() {
            return 1.0;
        }
        self.buyers_at(*self.price).min(1.0)
    }
    /// Buyers at a price, against those at the usual one.
    pub fn buyers_at(&self, price: f64) -> f64 {
        willing(price / self.usual_price(), self.category().b2b)
    }
    /// Sales at this price against the usual one.
    pub fn price_effect(&self) -> f64 {
        self.effect_at(*self.price)
    }
    pub fn effect_at(&self, price: f64) -> f64 {
        if self.ads() {
            1.0
        } else if self.mkt.is_none() {
            self.old_effect(price)
        } else {
            self.buyers_at(price) * self.ease.map_or(1.0, |e| *e)
        }
    }
    /// Changes the price: buyers the new one is too much for cancel at once, but who owns a licence keeps it. With
    /// `keep`, today's customers go on paying what they pay, and only new ones pay more.
    pub fn set_price(&mut self, to: f64, keep: bool) {
        let to = to.min(self.usual_price() * 1_000.0).max(0.1);
        let now = *self.price;
        if (to - now).abs() < 1e-9 {
            return;
        }
        let before = self.price_effect();
        let habit = |p: &Self, at: f64| p.old_effect(at) / p.buyers_at(at).max(1e-6) - 1.0;
        // what's left of an older game's buyers' habits, now at the new price
        let left = self.ease.map(|e| {
            let all = habit(self, now);
            if all.abs() < 0.02 {
                0.0
            } else {
                ((*e - 1.0) / all).clamp(0.0, 1.0)
            }
        });
        let monthly = !self.ads() && self.model != "once";
        if keep && monthly && to > now && *self.paying > 0.0 {
            let (n, price) = self.kept.as_ref().map_or((0.0, now), |k| (*k.n, *k.price));
            let n = n.min(*self.paying);
            let all = (n * price + (*self.paying - n) * now) / *self.paying;
            self.kept = Some(ProductKept {
                n: self.paying,
                price: Num(all),
            });
        } else if self.kept.as_ref().is_some_and(|k| to <= *k.price) {
            self.kept = None;
        }
        self.price = Num(to);
        self.ease = left
            .filter(|x| *x > 0.0)
            .map(|x| Num(1.0 + x * habit(self, to)));
        if before > 0.0 && monthly {
            let n = self.kept.as_ref().map_or(0.0, |k| k.n.min(*self.paying));
            let rest = *self.paying - n;
            self.paying = Num(n + rest * (self.price_effect() / before).min(1.0));
        }
    }
    /// What its customers pay a month, without big contracts.
    pub fn customers_pay(&self) -> f64 {
        let less = self.kept.as_ref().map_or(0.0, |k| {
            let n = k.n.min(*self.paying);
            n * (*self.price - *k.price)
        });
        *self.paying * *self.price - less
    }
    /// Customers who kept an older price and would cancel if they had to pay today's.
    pub fn kept_leave(&self) -> f64 {
        let Some(k) = &self.kept else { return 0.0 };
        let stay = self.price_effect() / self.effect_at(*k.price).max(1e-9);
        *k.n * (1.0 - stay.min(1.0))
    }
    /// Everyone pays today's price from now on.
    pub fn end_kept(&mut self) {
        self.paying = Num((*self.paying - self.kept_leave()).max(0.0));
        self.kept = None;
    }
    /// [#413] How buyers reacted in games from before v0.166: where those products start from.
    fn old_effect(&self, price: f64) -> f64 {
        let e = if self.category().b2b { 1.1 } else { 1.8 };
        let ratio = price.max(0.1) / self.base_price();
        let share = |ratio: f64| 1.0 - normal((ratio.max(1e-9) / 3.0).ln() / 0.8);
        pow(1.0 / ratio, e).clamp(0.0, 3.0) * (share(ratio) / share(1.0)).min(1.0)
    }
    /// More advertising than usual drives users away.
    pub fn ad_churn(&self) -> f64 {
        if !self.ads() {
            return 1.0;
        }
        (AD_STEEPNESS * (*self.price / self.usual_price() - 1.0))
            .exp()
            .clamp(0.6, 8.0)
    }
}

/// [#413] Buyers at a price (in times the market's) against those at the market's: each has a most they would pay, and
/// those are log-normal (Jedidi & Zhang 2002). The market's price is the one that earns the most, as where sellers have
/// settled: there, 1% more on the price loses 1% of the buyers (Lerner 1934, at no cost per copy).
pub fn willing(ratio: f64, b2b: bool) -> f64 {
    // `middle`: where the hazard of the normal equals the spread, so that revenue peaks at a ratio of 1
    let (spread, middle) = if b2b {
        (SPREAD_B2B, 0.003)
    } else {
        (SPREAD_CONSUMER, -0.331)
    };
    let pays = |z: f64| 1.0 - normal(z);
    pays(middle + ratio.max(1e-9).ln() / spread) / pays(middle)
}
/// What software costs this year against 1998.
pub fn software_prices(s: &GameState) -> f64 {
    let all = &tables().software;
    interp(all, s.year_frac()) / interp(all, 1998.0)
}
/// What a rating does to a price (hedonic prices: Rosen 1974).
pub fn worth_of(stars: f64) -> f64 {
    exp(STAR * (stars - USUAL_STARS))
}
/// What moves the market's price of a product, each in times the price for its kind.
#[derive(Clone, Copy, Serialize)]
pub struct Going {
    pub year: f64,
    pub rivals: f64,
    pub rating: f64,
}
impl Going {
    pub fn all(self) -> f64 {
        (self.year * self.rivals * self.rating).clamp(0.3, 3.0)
    }
}
/// Buyers judge a price by the ones they see (reference prices: Winer 1986): what rivals charge for the same rating, each
/// counting by its pull, and what software costs that year, which counts as one more.
pub fn going(s: &GameState, p: &Product) -> Going {
    let (year, b2b) = (software_prices(s), p.category().b2b);
    let (mut sum, mut weight) = (0.0, 1.0);
    for x in s.rivals.iter().flatten() {
        if x.cat != p.cat || x.gone.is_some() || x.model == "ads" {
            continue;
        }
        let pull = attraction(*x.rating, *x.price, b2b, false, *x.brand);
        sum += pull * (x.price.max(0.1) / worth_of(*x.rating) / year).ln();
        weight += pull;
    }
    Going {
        year,
        rivals: exp(sum / weight),
        rating: if *p.rating == 0.0 {
            1.0
        } else {
            worth_of(*p.rating)
        },
    }
}
/// Each month the market's prices move a bit, and products from older games come closer to how buyers react now.
pub fn prices_month(s: &mut GameState) {
    for i in 0..s.products.len() {
        if s.products[i].ads() {
            continue;
        }
        let to = going(s, &s.products[i]).all();
        let p = &mut s.products[i];
        let Some(now) = p.mkt else {
            let before = p.price_effect();
            p.mkt = Some(Num(1.0));
            p.ease = Some(Num(before / p.buyers_at(*p.price).max(1e-6)));
            continue;
        };
        p.mkt = Some(Num(*now + MOVES * (to - *now)));
        let left = p.ease.map(|e| 1.0 + (*e - 1.0) * STAYS);
        p.ease = left.filter(|e| (e - 1.0).abs() > 0.02).map(Num);
    }
}

/// Standard normal distribution (Abramowitz & Stegun 7.1.26).
fn normal(z: f64) -> f64 {
    let x = z.abs() / core::f64::consts::SQRT_2;
    let t = 1.0 / (1.0 + 0.3275911 * x);
    let series = (((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t;
    let erf = 1.0 - (series + 0.254829592) * t * (-x * x).exp();
    if z >= 0.0 {
        (1.0 + erf) / 2.0
    } else {
        (1.0 - erf) / 2.0
    }
}

pub fn logistic(x: f64, k: f64, middle: f64) -> f64 {
    1.0 / (1.0 + (-k * (x - middle)).exp())
}

/// How fashionable a kind of product is: a wave, then a lasting level (Gartner's hype cycle).
pub fn hype(s: &GameState, c: &Category) -> f64 {
    hype_at(c, s.year_frac())
}
pub fn hype_at(c: &Category, t: f64) -> f64 {
    let [high, peak, width, lasting, k, middle] = c.hype;
    let wave = high * (-pow(t - peak, 2.0) / (2.0 * width * width)).exp();
    0.5 + (wave + lasting * logistic(t, k, middle)) / 100.0
}

/// [#28] Where people use software that year, and how many of them a product reaches.
pub struct Reach {
    pub reach: f64,
    pub mobile: f64,
    pub desktop: f64,
    /// people on phones it reaches
    pub phone: f64,
}
pub fn devices(p: &Product, y: f64) -> Reach {
    let t = &tables().devices;
    let (desktop, mobile, ios, android) = if y < t[0][0] {
        (1.0, 0.0, t[0][4] / 100.0, t[0][5] / 100.0)
    } else {
        let i = ((y.floor() - t[0][0]) as usize).min(t.len() - 1);
        let (a, b) = (t[i], t[(i + 1).min(t.len() - 1)]);
        let f = (y - a[0]).clamp(0.0, 1.0);
        let at = |k: usize| (a[k] + (b[k] - a[k]) * f) / 100.0;
        let (desk, mobile) = (at(1), at(2) + at(3));
        (
            desk / (desk + mobile),
            mobile / (desk + mobile),
            at(4),
            at(5),
        )
    };
    let c = p.category();
    let web = p
        .stack
        .part("frontend")
        .is_some_and(|f| !f.is_empty() && f != "none");
    let client = p.stack.part("client").unwrap_or("none");
    let desk = web || client == "win32" || client == "electron";
    let native: f64 = match client {
        "rn" | "flutter" => ios + android,
        "ios" => ios,
        "android" => android,
        _ => 0.0,
    };
    // people spend little of their phone time in the browser
    let phone = native.min(1.0).max(if web { 0.14 } else { 0.0 });
    let all = c.b2b || c.id == "game";
    let reach = (desktop * if desk { 1.0 } else { 0.0 } + mobile * phone).min(1.0);
    Reach {
        reach: if all { 1.0 } else { reach },
        mobile,
        desktop,
        phone,
    }
}

/// The wave a product built on this rides: how much faster people join, and what it adds to investors' interest.
#[derive(Serialize)]
pub struct Era {
    label: &'static str,
    adoption: f64,
    platform: f64,
}
pub fn era(s: &GameState, on: &ProductStack) -> Era {
    let (label, platform) = wave(s, on);
    Era {
        label,
        adoption: spread(s, on),
        platform,
    }
}
/// How fast new things spread that year, for what the product is built on.
pub fn spread(s: &GameState, on: &ProductStack) -> f64 {
    let y = s.year() as i64;
    let web = matches!(on.part("client"), None | Some("" | "none"));
    let bubble = web && (1999..=2002).contains(&y);
    let cycle = if bubble || y == 2008 || y == 2009 {
        demand(y as f64)
    } else {
        1.0
    };
    cycle * wave(s, on).1
}
/// The wave of the platform it's built on (the cloud, phones, AI), the strongest one, and how much it adds.
pub fn wave(s: &GameState, on: &ProductStack) -> (&'static str, f64) {
    let mut platform = ("Industry demand", 1.0f64);
    let Some(date) = s.date() else {
        return platform;
    };
    let (y, m, d) = date.parts();
    let date = y * 10_000 + m * 100 + d;
    let part = |g| on.part(g).unwrap_or_default();
    let web = matches!(part("client"), "" | "none");
    let mut consider = |cat: &str, name: &'static str| {
        let [high, peak, width, ..] = category(cat).hype;
        let wave = (-pow(s.year_frac() - peak, 2.0) / (2.0 * width * width)).exp();
        let adds = 1.0 + (high / 100.0) * wave;
        if adds > platform.1 {
            platform = (name, adds);
        }
    };
    if date >= 20_060_824 && matches!(part("host"), "cloud" | "serverless") {
        consider("saas", "Cloud");
    }
    let iphone = (20_070_629..20_080_710).contains(&date);
    let on_phones = iphone && web && matches!(part("frontend"), "ssr" | "jquery");
    if on_phones || (date >= 20_080_710 && PHONES.contains(&part("client"))) {
        consider("mobile", "Mobile");
    }
    if date >= 20_221_130 && part("backend") == "fastapi" {
        consider("ai", "AI");
    }
    platform
}

/// [M9] Bass (1969): people who join in a step of `dt` years.
pub fn bass(users: f64, size: f64, alone: f64, others: f64, dt: f64) -> f64 {
    if users >= size {
        return 0.0;
    }
    (alone + (others * users) / size) * (size - users) * dt
}

/// [M102] How attractive a product is (Huff 1964, McFadden 1974): quality, price and brand.
pub fn attraction(rating: f64, price: f64, b2b: bool, ads: bool, brand: f64) -> f64 {
    let e = if b2b { WEIGHT_B2B } else { WEIGHT_CONSUMER };
    let price = if ads {
        pow(price.max(0.2), -0.7)
    } else {
        pow(price.max(0.1), -e)
    };
    exp(1.2 * (rating - 3.5)) * price * brand
}

/// Our part of the market, and the users rivals take away each month.
pub struct Pressure {
    pub share: f64,
    pub churn: f64,
}
pub fn pressure(s: &GameState, p: &Product) -> Pressure {
    let alone = Pressure {
        share: 1.0,
        churn: 0.0,
    };
    let b2b = p.category().b2b;
    let ours = |x: &Product| {
        let known = x.fx.p.clamp(0.5, 2.0);
        let brand = (0.7 + s.rep.min(100.0) / 150.0) * known;
        let rating = if *x.rating == 0.0 { 3.0 } else { *x.rating };
        attraction(rating, *x.price / x.base_price(), b2b, x.ads(), brand)
    };
    let theirs = |x: &Rival| attraction(*x.rating, *x.price, b2b, x.model == "ads", *x.brand);
    let sold = s
        .products
        .iter()
        .filter(|x| x.cat == p.cat && x.stage != "dev");
    let mut all: Vec<(bool, f64)> = Vec::new();
    let mut me = None;
    for x in sold {
        let a = ours(x);
        if x.id == p.id {
            me.get_or_insert(a);
        }
        all.push((true, a));
    }
    let rivals = s
        .rivals
        .iter()
        .flatten()
        .filter(|x| x.cat == p.cat && x.gone.is_none());
    all.extend(rivals.map(|x| (false, theirs(x))));
    let Some(me) = me.filter(|_| all.len() >= 2) else {
        return alone;
    };
    let total = all.iter().fold(0.0, |a, x| a + x.1);
    let total = if total == 0.0 { 1.0 } else { total };
    let better = all.iter().filter(|x| !x.0);
    let better = better.fold(0.0, |a, (_, x)| a + (x / total) * (x / me - 1.0).max(0.0));
    Pressure {
        share: me / total,
        churn: (0.01 * better).min(0.03),
    }
}

/// [M9] Share of the market that has joined after `t` years.
pub fn adopted(c: &Category, t: f64) -> f64 {
    let e = (-(c.p + c.q) * 12.0 * t.max(0.0)).exp();
    (1.0 - e) / (1.0 + (c.q / c.p) * e)
}

pub fn years(s: &GameState) -> f64 {
    let (y, m, _) = s.date().map_or((1996, 1, 1), |d| d.parts());
    y as f64 + (m - 1) as f64 / 12.0
}

fn rival_name(s: &mut GameState) -> String {
    const START: [&str; 20] = [
        "zen", "lum", "orb", "nex", "vai", "tro", "kal", "mio", "pex", "dra", "sol", "vex", "qui",
        "ral", "bri", "fen", "gol", "hap", "jun", "lyr",
    ];
    const END: [&str; 14] = [
        "ly", "io", "ra", "ix", "on", "a", "us", "eo", "ify", "hub", "soft", "labs", "base",
        "works",
    ];
    for _ in 0..50 {
        let mut r = s.rng();
        let mut n = START[r.index(START.len())].to_owned();
        if r.chance(0.4) {
            n += START[r.index(START.len())];
        }
        n += END[r.index(END.len())];
        let n = n[..1].to_uppercase() + &n[1..];
        let taken = s.rivals.iter().flatten().any(|x| x.name == n);
        if !taken && !s.products.iter().any(|p| p.name == n) {
            return n;
        }
    }
    let mut names: Vec<&str> = s.rivals.iter().flatten().map(|x| x.name.as_str()).collect();
    names.extend(s.products.iter().map(|p| p.name.as_str()));
    names.sort_unstable();
    names.dedup();
    format!("Rival {}", names.len())
}

/// A new company in a market; an incumbent was there before us.
pub fn new_rival(s: &mut GameState, cat: &str, since: f64, incumbent: bool) -> Rival {
    let c = category(cat);
    let model = if c.b2b {
        if s.rng().chance(0.7) { "sub" } else { "once" }
    } else {
        ["ads", "freemium", "freemium", "sub"][s.rng().index(4)]
    };
    let (t, size) = (years(s) - c.from, c.size * hype(s, c));
    let level = software_prices(s);
    let id = s.uid("rv");
    let name = rival_name(s);
    let mut r = s.rng();
    let rating = r
        .gauss(if incumbent { 3.7 } else { 3.4 }, 0.35)
        .clamp(2.4, 4.8);
    let usual = if model == "ads" {
        1.0
    } else {
        level * worth_of(rating)
    };
    let price = usual * r.lognormal(1.0, 0.18);
    let brand = r.lognormal(if incumbent { 1.2 } else { 0.8 }, 0.35);
    let users = if incumbent {
        size * adopted(c, t) * r.range(0.1, 0.3)
    } else {
        size * 0.002 * r.range(0.5, 2.0)
    };
    Rival {
        id,
        name,
        cat: cat.to_owned(),
        model: model.to_owned(),
        since: Num(since),
        rating: Num(round(rating * 10.0) / 10.0),
        price: Num(round(price * 100.0) / 100.0),
        brand: Num(round(brand * 100.0) / 100.0),
        users: Num(round(users)),
        founder: Some(founder(s)),
        ..Default::default()
    }
}

/// The companies already in a market when we enter it.
pub fn seed_rivals(s: &mut GameState, cat: &str) {
    if s.rivals
        .get_or_insert_default()
        .iter()
        .any(|x| x.cat == cat)
    {
        return;
    }
    let c = category(cat);
    let t = years(s) - c.from;
    let n = round(1.0 + (t / 3.0) * hype(s, c)).clamp(1.0, 5.0) as usize;
    for _ in 0..n {
        let age = round(s.rng().range(60.0, (t * 365.0).max(90.0)));
        let rival = new_rival(s, cat, *s.day - age, true);
        s.rivals.get_or_insert_default().push(rival);
    }
}

/// Whether customers need our servers: programs that run on their own computer or phone don't.
pub fn needs_servers(p: &Product) -> bool {
    let has = |names: &[&str]| {
        let ready = |f: &&crate::state::Feature| f.status == "done";
        p.features
            .iter()
            .filter(ready)
            .any(|f| names.contains(&f.name.to_lowercase().as_str()))
    };
    match p.cat.as_str() {
        "desktop" => has(&["cloud sync", "collaboration"]),
        "game" => has(&["multiplayer", "leaderboards", "cloud saves"]),
        "mobile" => p
            .stack
            .part("backend")
            .is_some_and(|b| !b.is_empty() && b != "none"),
        _ => true,
    }
}

/// What app stores and shops keep of a sale, the share sold in boxes and what a box costs.
#[derive(Default)]
pub struct Channel {
    pub fee: f64,
    pub boxed: f64,
    pub media: f64,
}
/// Whether an app store sells it.
pub fn in_app_store(p: &Product, y: f64) -> bool {
    let phone = PHONES.contains(&p.stack.part("client").unwrap_or_default());
    p.cat == "mobile" || (p.cat == "game" && y >= 2008.0 && phone)
}
/// For products sold once; `annual` is what this one sells in a year.
pub fn channel(p: &Product, y: f64, annual: f64) -> Channel {
    let (retail, platform) = (0.35, 0.3);
    if in_app_store(p, y) {
        let small = y >= 2021.0 && annual <= 1_000_000.0;
        let cut = if small { 0.15 } else { platform };
        let fee = if y >= 2008.0 { cut } else { 0.0 };
        return Channel {
            fee,
            ..Default::default()
        };
    }
    let (path, online) = match p.cat.as_str() {
        "game" => (
            &tables().boxes.game,
            if y >= 2003.0 { platform } else { 0.0 },
        ),
        "desktop" => (&tables().boxes.desktop, 0.0),
        _ => return Channel::default(),
    };
    let boxed = interp(path, y);
    Channel {
        fee: boxed * retail + (1.0 - boxed) * online,
        boxed,
        media: if boxed > 0.0 {
            geometric(&tables().boxes.media, y)
        } else {
            0.0
        },
    }
}

/// Between two known years, grows by the same proportion each year.
pub fn geometric(path: &crate::tables::Path, y: f64) -> f64 {
    if y <= path[0].0 {
        return path[0].1;
    }
    for w in path.windows(2) {
        let ((y0, v0), (y1, v1)) = (w[0], w[1]);
        if y <= y1 {
            return v0 * pow(v1 / v0, (y - y0) / (y1 - y0));
        }
    }
    path[path.len() - 1].1
}
