//! A day in the life of a product: features ship, users join and leave, bugs appear, reviews and sales come in.
use serde::Serialize;

use crate::feed::{feed, msg};
use crate::js::{euros, pow, round, text, to_places};
use crate::json::Num;
use crate::living::market_pay;
use crate::market::{
    Pressure, Reach, bass, channel, devices, hype, logistic, pressure, seed_rivals, spread,
};
use crate::money::{earn, reputation, spend};
use crate::reliability::{availability, promise_sells, reliability, service_credits};
use crate::research::bug_mult;
use crate::rng::fnv;
use crate::showtime::{promised, talk};
use crate::split::ticket_rate;
use crate::state::{
    Feature, GameState, Product, ProductFxWhy, ProductGtmAvg, ProductHist, ProductKept,
    ProductPress, ProductSponsorship, Task,
};
use crate::tables::{Category, Rule, tables};

const TICKETS_PER_DAY: f64 = 40.0;
/// Share of waiting customers who give up each day (Garnett, Mandelbaum & Reiman 2002).
const GIVE_UP: f64 = 0.12;
/// Days until a feature delights half as much (Kano 1984).
const DELIGHT_HALF: f64 = 540.0;
/// A press review from here on is a good one.
pub const SOLID_REVIEW: f64 = 6.5;
/// Weeks of history kept: ten years.
const WEEKS: usize = 520;

/// Runs one product's day.
pub fn product_day(s: &mut GameState, at: usize) {
    if s.products[at].stage != "dev" {
        let cat = s.products[at].cat.clone();
        seed_rivals(s, &cat);
    }
    let tasks = s.products[at].tasks.as_deref();
    if tasks.is_some_and(|t| t.iter().all(|t| *t.done >= *t.total)) {
        let points = tasks
            .unwrap_or_default()
            .iter()
            .fold(0.0, |a, t| a + *t.total);
        ship(s, at, points);
    }
    if s.products[at].tasks.is_none()
        && let Some(f) = next_feature(&s.products[at])
    {
        start_feature(s, at, f);
    }
    if s.products[at].stage == "dev" {
        return;
    }
    compliance(s, at);
    let m = Market::of(s, &s.products[at]);
    phones(s, at, &m);
    let day = demand_side(s, at, &m);
    bugs(s, at);
    reliability(s, at);
    if s.date().is_some_and(|d| d.parts().2 == 1) {
        service_credits(s, at);
    }
    s.products[at].uptime = Num(availability(s, &s.products[at], 30.0));
    let (gain, stars) = users(s, at, &m, &day);
    reviews(s, at);
    requests(s, at, m.cat);
    let p = &mut s.products[at];
    if *p.bugs_fixed >= 20.0 {
        *p.bugs_fixed -= 20.0;
        if p.stage == "live" {
            *p.ver[2] += 1.0;
        }
    }
    if s.products[at].stage == "live" {
        income(s, at, gain, &day);
        sales(s, at, m.cat, stars, &day);
    }
    if *s.day % 7.0 == 0.0 {
        week(s, at, m.cat);
    }
    let p = &mut s.products[at];
    p.users = Num(p.users.clamp(0.0, m.cat.size * 2.0));
}

/// The people who could use it today.
struct Market {
    size: f64,
    cat: &'static Category,
    hype: f64,
    rivals: Pressure,
    devices: Reach,
}
impl Market {
    fn of(s: &GameState, p: &Product) -> Self {
        let cat = p.category();
        let (hype, rivals) = (hype(s, cat), pressure(s, p));
        let devices = devices(p, s.year_frac());
        let industry = if missing_rules(s, p).next().is_some() {
            0.0
        } else {
            p.industry_share()
        };
        let beta = if p.stage == "beta" { 0.25 } else { 1.0 };
        Self {
            size: cat.size * industry * hype * rivals.share * devices.reach * beta,
            cat,
            hype,
            rivals,
            devices,
        }
    }
}
impl Product {
    /// Everybody who could use it today.
    pub fn market_size(&self, s: &GameState) -> f64 {
        Market::of(s, self).size
    }
}
/// How marketing, sales and support change the day.
struct Effects {
    convert: f64,
    churn: f64,
}

fn has(p: &Product, name: &str) -> bool {
    p.features.iter().any(|f| f.name == name)
}
/// Rules in force that the product doesn't meet: it can't sell there.
pub fn missing_rules<'a>(
    s: &GameState,
    p: &'a Product,
) -> impl Iterator<Item = &'static Rule> + 'a {
    let y = s.year();
    let met = |r: &Rule| {
        p.features
            .iter()
            .any(|f| f.name == r.f && f.status == "done")
    };
    p.rules().filter(move |r| r.from <= y && !met(r))
}
/// Adds the features new rules ask for, a year ahead.
pub fn compliance(s: &mut GameState, at: usize) {
    let y = s.year();
    let rules: Vec<&'static Rule> = s.products[at].rules().collect();
    for r in rules {
        if r.from > y + 1.0 || has(&s.products[at], &r.f) {
            continue;
        }
        let id = s.uid("ft");
        let p = &mut s.products[at];
        p.features.push(Feature {
            id,
            name: r.f.clone(),
            status: "todo".into(),
            origin: "compliance".into(),
            ..Default::default()
        });
        if p.stage == "dev" {
            continue;
        }
        let industry = p
            .industry
            .as_deref()
            .and_then(|i| tables().industries.get(i));
        let industry = industry.map_or("", |i| &i.l);
        let title = msg(
            "{{name}}: new rules for {{ind}}",
            &[
                ("name", p.name.clone().into()),
                ("ind", msg(industry, &[]).into()),
            ],
        );
        let (rule, f) = (
            ("rule", msg(&r.l, &[]).into()),
            ("f", msg(&r.f, &[]).into()),
        );
        let (kind, body) = if r.from > y {
            (
                "",
                msg(
                    "{{rule}}. Build “{{f}}” before {{y}} to keep selling there.",
                    &[rule, f, ("y", r.from.into())],
                ),
            )
        } else {
            (
                "bad",
                msg(
                    "{{rule}}. It can't win customers there until it ships “{{f}}”.",
                    &[rule, f],
                ),
            )
        };
        feed(s, kind, title, body, None, None);
    }
}

fn version(p: &Product) -> String {
    if p.stage == "dev" {
        return "in dev".into();
    }
    let [a, b, c] = p.ver.map(|v| text(*v));
    let patch = if *p.ver[2] == 0.0 {
        String::new()
    } else {
        format!(".{c}")
    };
    format!(
        "{a}.{b}{patch}{}",
        if p.stage == "beta" { " beta" } else { "" }
    )
}

/// The next feature to build: the first version, then the law, then what people want most.
fn next_feature(p: &Product) -> Option<usize> {
    let todo = || {
        p.features
            .iter()
            .enumerate()
            .filter(|(_, f)| f.status == "todo")
    };
    let of = |origin: &str| todo().find(|(_, f)| f.origin == origin).map(|(i, _)| i);
    if let Some(i) = of("mvp").or_else(|| of("compliance")) {
        return Some(i);
    }
    if !p.auto_pick {
        return None;
    }
    let rank = |f: &Feature| (f.seen == Some(Num(2.0)), *f.votes, f.origin == "request");
    let wanted = todo().filter(|(_, f)| f.seen != Some(Num(0.0)));
    let best = wanted.reduce(|a, b| if rank(b.1) > rank(a.1) { b } else { a });
    best.map(|(i, _)| i)
}
pub fn start_feature(s: &mut GameState, at: usize, feature: usize) {
    let p = &mut s.products[at];
    for f in &mut p.features {
        if f.status == "wip" {
            f.status = "todo".into();
        }
    }
    p.features[feature].status = "wip".into();
    let origin = p.features[feature].origin.clone();
    let mut kinds = vec![("Design", None, 4.0)];
    for (group, kind, points) in [
        ("backend", "Backend", 8.0),
        ("frontend", "Frontend", 6.0),
        ("client", "Mobile", 8.0),
    ] {
        if let Some(t) = p.tech.part(group).filter(|t| !t.is_empty()) {
            kinds.push((kind, Some(t.to_owned()), points));
        }
    }
    kinds.push(("QA", None, 3.0));
    let host = p
        .tech
        .part("host")
        .filter(|t| !t.is_empty())
        .map(str::to_owned);
    if host.is_some() && (origin == "mvp" || s.rng().chance(0.4)) {
        kinds.push(("Ops", host, 2.0));
    }
    let size = match origin.as_str() {
        "mvp" => 1.2,
        "request" => 0.9,
        _ => 1.0,
    };
    let mut tasks = Vec::with_capacity(kinds.len());
    for (kind, tech, points) in kinds {
        let total = (round(s.rng().gauss(points * size, points * 0.2) * 2.0) / 2.0).max(1.5);
        tasks.push(Task {
            id: s.uid("t"),
            kind: kind.to_owned(),
            tech,
            total: Num(total),
            ..Default::default()
        });
    }
    s.products[at].tasks = Some(tasks);
}

fn ship(s: &mut GameState, at: usize, points: f64) {
    let id = s.products[at].id.clone();
    for x in &mut s.people {
        let built = x.activities.iter().any(|a| {
            let here = a
                .target
                .as_ref()
                .is_some_and(|t| t.kind == "product" && t.id.as_ref() == Some(&id));
            let task = a.task.as_deref().unwrap_or_default();
            here && !matches!(task, "" | "Bugfix" | "Refactor" | "Run")
        });
        if built {
            **x.rec.entry("Features shipped".into()).or_default() += 1.0;
        }
    }
    let Some(f) = s.products[at]
        .features
        .iter()
        .position(|f| f.status == "wip")
    else {
        s.products[at].tasks = None;
        return;
    };
    let day = s.day;
    let bugs = bug_mult(s, &s.products[at]);
    let p = &mut s.products[at];
    p.features[f].status = "done".into();
    p.features[f].shipped = Some(day);
    let tested = p.tasks.iter().flatten().filter(|t| t.kind == "QA");
    let tested = tested.fold(0.0, |a, t| a + *t.total) / points.max(1.0);
    let hidden = s
        .rng()
        .poisson(points * 0.35 * (1.0 - (tested * 3.0).min(0.8)) * bugs);
    let debt = s.rng().gauss(3.5, 1.0).max(0.0);
    let p = &mut s.products[at];
    *p.latent += hidden;
    p.debt = Num((*p.debt + debt).min(100.0));
    if p.stage == "live" {
        let (major, minor) = (*p.ver[0], *p.ver[1]);
        p.ver = if minor >= 9.0 {
            [major + 1.0, 0.0, 0.0]
        } else {
            [major, minor + 1.0, 0.0]
        }
        .map(Num);
        p.features[f].ver = Some(version(p));
        if *p.ver[1] % 3.0 == 0.0 {
            press_review(s, at);
        }
    }
    let p = &mut s.products[at];
    let name = || ("name", p.name.clone().into());
    let ready = p
        .features
        .iter()
        .filter(|f| f.origin == "mvp")
        .all(|f| f.status == "done");
    let (title, body) = if p.stage == "dev" && ready {
        let title = msg("{{name}} is in public beta", &[name()]);
        p.stage = "beta".into();
        p.beta_day = Some(day);
        p.ver = [0.0, 9.0, 0.0].map(Num);
        p.users = Num(p.users.max(150.0));
        p.rsum = Num(3.5 * 20.0);
        p.votes = Num(20.0);
        p.rating = Num(3.5);
        (
            title,
            msg(
                "The MVP is done. Early users are trying it for free. Launch 1.0 from the Products screen when you're ready to charge.",
                &[],
            ),
        )
    } else {
        let feature = msg(&p.features[f].name, &[]);
        let title = msg(
            "{{name}} shipped {{feature}}",
            &[name(), ("feature", feature.into())],
        );
        let body = if p.stage == "dev" {
            msg("One step closer to the beta.", &[])
        } else {
            msg(
                "Now {{v0}}. Users notice new features; tech debt rose a little.",
                &[("v0", version(p).into())],
            )
        };
        (title, body)
    };
    feed(s, "good", title, body, None, None);
    match next_feature(&s.products[at]) {
        Some(f) => start_feature(s, at, f),
        None => s.products[at].tasks = None,
    }
}

/// [M12] How well a feature fits what users want: a third miss, a third do, a third delight.
pub fn fit(p: &Product, f: &Feature) -> f64 {
    if f.origin == "compliance" || f.origin == "mvp" {
        return 1.0;
    }
    let mut h = fnv(&format!("{}|{}", p.id, f.name));
    h = (h ^ (h >> 16)).wrapping_mul(0x85eb_ca6b);
    h = (h ^ (h >> 13)).wrapping_mul(0xc2b2_ae35);
    h ^= h >> 16;
    let u = f64::from(h) / 4_294_967_296.0;
    if u < 1.0 / 3.0 {
        2.0
    } else if u < 2.0 / 3.0 {
        1.0
    } else {
        0.0
    }
}
/// What its features are worth to users now.
pub fn value(s: &GameState, p: &Product) -> f64 {
    p.features
        .iter()
        .filter(|f| f.status == "done")
        .fold(0.0, |a, f| {
            let age = f.shipped.map_or(0.0, |d| *s.day - *d);
            a + fit(p, f) * (1.0 + 0.8 * pow(0.5, age / DELIGHT_HALF))
        })
}
/// What the market expects of a product like this by now.
pub fn expected(s: &GameState, p: &Product) -> f64 {
    let market = (s.year_frac() - p.category().from).max(0.0);
    let age = p.beta_day.map_or(0.0, |d| *s.day - *d) / 365.0;
    3.0 + 0.35 * market + 1.2 * age + promised(*s.day, p)
}
/// The quality of its code after its debt, bugs for every 2,000 users, and how bad the wait for support is.
pub fn quality(p: &Product) -> (f64, f64, f64) {
    (
        *p.stack_quality - 0.25 * *p.debt,
        *p.bugs / (1.0 + *p.users / 2_000.0),
        1.0 - (-*p.fx.backlog / ticket_rate(p).max(1.0) / 5.0).exp(),
    )
}
/// What moves the stars a new reviewer gives today.
fn rating_terms(s: &GameState, p: &Product) -> [(&'static str, f64); 5] {
    let gap = value(s, p) - expected(s, p);
    let (quality, density, wait) = quality(p);
    let down = if *p.outage_days > 0.0 { 1.5 } else { 0.0 };
    [
        ("features", 0.35 * gap),
        ("quality", 0.04 * (quality - 55.0)),
        ("bugs", -0.12 * density),
        ("support", -1.2 * wait),
        ("outages", -down),
    ]
}
fn stars(x: f64) -> f64 {
    1.0 + 4.0 * logistic(x, 1.0, -0.4)
}
pub fn rating_now(s: &GameState, p: &Product) -> f64 {
    stars(rating_terms(s, p).iter().fold(0.0, |a, (_, v)| a + v))
}
/// The stars each part gives or takes.
pub fn rating_parts(s: &GameState, p: &Product) -> [(&'static str, f64); 5] {
    let all = rating_terms(s, p);
    let x = all.iter().fold(0.0, |a, (_, v)| a + v);
    all.map(|(k, v)| (k, stars(x) - stars(x - v)))
}
/// What pulls the rating down most, and the stars it takes.
pub fn worst_part(s: &GameState, p: &Product) -> (&'static str, f64) {
    let mut worst = ("", f64::INFINITY);
    for (k, takes) in rating_parts(s, p) {
        if takes < worst.1 {
            worst = (k, takes);
        }
    }
    worst
}
pub fn press_score(s: &GameState, p: &Product, noise: f64) -> f64 {
    let worth = value(s, p) / expected(s, p).max(1.0);
    let score = 2.0 * rating_now(s, p) + 2.5 * worth.min(1.3) + noise;
    (round(score * 10.0) / 10.0).clamp(1.0, 10.0)
}
pub fn press_review(s: &mut GameState, at: usize) {
    const OUTLETS: [(f64, &str); 6] = [
        (1990.0, "PC Semana magazine"),
        (1998.0, "Byte Ibérica"),
        (2004.0, "the Bitácora Tech blog"),
        (2008.0, "Startup Digest"),
        (2012.0, "the Frontpage newsletter"),
        (2018.0, "the Stack Weekly podcast"),
    ];
    let y = s.year();
    let known = OUTLETS.iter().filter(|(from, _)| *from <= y).count();
    let recent = &OUTLETS[known.saturating_sub(3)..known];
    let outlet = s.rng().pick(recent).map_or("", |o| o.1);
    let noise = s.rng().gauss(0.0, 0.9);
    let score = press_score(s, &s.products[at], noise);
    let quote = if score >= 8.0 {
        "A must-try. Polished, fast and genuinely useful."
    } else if score >= SOLID_REVIEW {
        "Solid, with a few rough edges."
    } else if score >= 5.0 {
        "Promising, but not there yet."
    } else {
        "Buggy and thin. Wait for the next version."
    };
    let day = s.day;
    let p = &mut s.products[at];
    p.press = Some(ProductPress {
        day,
        outlet: outlet.to_owned(),
        score: Num(score),
        boost: Num((score - 5.5) * 0.12),
        quote: quote.to_owned(),
    });
    if score < 5.0 {
        // a few angry one-star readers
        *p.rsum += 2.0 * 10.0;
        *p.votes += 10.0;
    }
    let title = msg(
        "{{outlet}} reviews {{name}} {{v2}}: {{score}}/10",
        &[
            ("outlet", outlet.into()),
            ("name", p.name.clone().into()),
            ("v2", version(p).into()),
            ("score", score.into()),
        ],
    );
    let why = format!("{outlet} gave {} {}/10", p.name, text(score));
    reputation(s, (score - 6.0) * 0.8, why);
    let kind = if score >= SOLID_REVIEW {
        "good"
    } else if score < 5.0 {
        "bad"
    } else {
        ""
    };
    let quote = msg("“{{quote}}”", &[("quote", msg(quote, &[]).into())]);
    feed(s, kind, title, quote, None, None);
}

/// [#28] Warns once when most of its users have moved to devices it doesn't run on.
fn phones(s: &mut GameState, at: usize, m: &Market) {
    let day = s.day;
    let p = &mut s.products[at];
    let warned = p.reach_warned.is_some_and(|d| *d != 0.0);
    if m.devices.reach >= 0.8 || warned || p.stage != "live" {
        return;
    }
    p.reach_warned = Some(day);
    let name = || ("name", p.name.clone().into());
    let title = msg("{{name}} is missing the people on phones", &[name()]);
    let body = msg(
        "{{v0}}% of its users browse on phones and tablets now, and {{name}} reaches only {{v1}}% of the market. Rewrite it for phones (Products → Tech → Apps & platforms: move to React Native, Flutter, iOS or Android) to win them back.",
        &[
            ("v0", round(m.devices.mobile * 100.0).into()),
            name(),
            ("v1", round(m.devices.reach * 100.0).into()),
        ],
    );
    feed(s, "bad", title, body, None, None);
}

/// [M10] Response to effort, with diminishing returns: ADBUDG (Little 1970).
fn response(x: f64, most: f64, c: f64, d: f64) -> f64 {
    let x = pow(x.max(0.0), c);
    0.0 + (most * x) / (d + x)
}
/// Marketing, sales and the support queue.
fn demand_side(s: &mut GameState, at: usize, m: &Market) -> Effects {
    let worked = s.people.iter().any(|x| *x.hours > 0.0);
    let day = *s.day;
    let p = &mut s.products[at];
    let now = ProductGtmAvg {
        marketing: p.gtm.marketing,
        sales: p.gtm.sales,
    };
    if worked {
        let avg = p.gtm_avg.get_or_insert_with(|| now.clone());
        // about two working weeks
        *avg.marketing += (*now.marketing - *avg.marketing) / 10.0;
        *avg.sales += (*now.sales - *avg.sales) / 10.0;
    }
    let avg = p.gtm_avg.as_ref().unwrap_or(&now);
    let known = 1.0 + response(*avg.marketing, 4.0, 1.4, 0.6);
    let most = if m.cat.b2b { 1.5 } else { 0.4 };
    let convert = (1.0 + response(*avg.sales, most, 1.2, 0.8)) * promise_sells(p);

    let arrive = ticket_rate(p);
    let waiting = *p.fx.backlog + arrive;
    let served = waiting.min(*p.gtm.support * TICKETS_PER_DAY);
    let left = (waiting - served) * GIVE_UP;
    // answered per calendar day, over a week
    p.fx.ans = Some(Num(
        p.fx.ans.map_or(served, |a| *a) * (6.0 / 7.0) + served / 7.0
    ));
    p.fx.backlog = Num((waiting - served - left).max(0.0));
    let wait = *p.fx.backlog / arrive.max(0.1);
    let angry = ((left / p.users.max(1.0)) * 300.0).min(0.5);
    let churn = 0.75 + 0.6 * (1.0 - (-wait / 5.0).exp()) + angry;
    let press = p.press.as_ref().map_or(1.0, |r| {
        1.0 + *r.boost * (1.0 - (day - *r.day) / 30.0).max(0.0)
    });
    p.fx.p = Num(known * press * talk(day, p));
    p.fx.conv = Num(convert);
    p.fx.churn = Num(churn);
    let quiet = day - *p.last_news > 25.0;
    if wait > 4.0 && arrive > 0.5 && quiet && s.rng().chance(0.08) {
        complaints(s, at, wait);
    }
    Effects { convert, churn }
}
fn complaints(s: &mut GameState, at: usize, wait: f64) {
    const SAID: [&str; 4] = [
        "“I've been waiting a week for an answer. Cancelling.”",
        "“Does anyone at this company read email?”",
        "“Great product, zero support.”",
        "“Reported a bug a month ago. Nothing.”",
    ];
    let day = s.day;
    let said = SAID[s.rng().index(SAID.len())];
    let p = &mut s.products[at];
    p.last_news = day;
    let (name, tickets) = (p.name.clone(), round(*p.fx.backlog));
    reputation(s, -0.5, format!("Public complaints about {name} support"));
    feed(
        s,
        "bad",
        msg(
            "Customers of {{name}} are complaining",
            &[("name", name.into())],
        ),
        msg(
            "{{q}} About {{v1}} tickets are unanswered (about {{v2}} days' wait). Churn is up and the rating is slipping. Hire support, or give someone time for it.",
            &[
                ("q", said.into()),
                ("v1", tickets.into()),
                ("v2", round(wait).into()),
            ],
        ),
        None,
        None,
    );
}

/// [M11] Users find hidden bugs (Goel & Okumoto 1979), in the old version too while people keep it.
fn bugs(s: &mut GameState, at: usize) {
    let p = &s.products[at];
    let rate = 0.004 * (1.0 + (1.0 + *p.users / 100.0).log10());
    let hidden = *p.latent;
    let expect = hidden * (1.0 - (-rate * 1.0).exp());
    let old = p.legacy.as_ref().map(|l| *l.share);
    let found = round(hidden).min(s.rng().poisson(expect));
    let old = old.filter(|_| expect > 0.0);
    let more = old.map_or(0.0, |share| s.rng().poisson(expect * 0.356 * share));
    let p = &mut s.products[at];
    *p.latent -= found;
    *p.bugs += found + more;
    old_version(s, at);
}
/// [#125] People move off the old version little by little, or all at once when it is switched off.
fn old_version(s: &mut GameState, at: usize) {
    let day = *s.day;
    let p = &mut s.products[at];
    let Some(l) = p.legacy.as_mut() else { return };
    let name = ("name", p.name.clone().into());
    if l.off.is_some_and(|d| day >= *d) {
        let share = *l.share;
        let left = *p.users * share;
        let gone = round(left * 0.1127);
        let paid = round(*p.paying * share * 0.1127);
        p.users = Num((*p.users - gone).max(0.0));
        p.paying = Num((*p.paying - paid).min(*p.users).max(0.0));
        p.legacy = None;
        feed(
            s,
            if gone == 0.0 { "good" } else { "bad" },
            msg("{{name}}: the old version is switched off", &[name]),
            msg(
                "{{v0}} users had to move: {{v1}} left rather than upgrade.",
                &[("v0", round(left).into()), ("v1", gone.into())],
            ),
            None,
            None,
        );
        return;
    }
    let phone = ["ios", "android", "rn", "flutter"].contains(&l.from.as_str());
    let rate = if phone {
        1.0 - pow(0.5, 1.0 / 7.0)
    } else {
        1.0 - pow(0.912, 1.0 / (18.0 * 30.44))
    };
    *l.share *= 1.0 - rate;
    if *l.share * *p.users < 1.0 {
        p.legacy = None;
        feed(
            s,
            "good",
            msg("{{name}}: everyone is on the new version", &[name]),
            msg("The old version can go.", &[]),
            None,
            None,
        );
    }
}

/// [M9] People join and leave; keeps why, over a month. Returns who joined and the stars used.
fn users(s: &mut GameState, at: usize, m: &Market, day: &Effects) -> (f64, f64) {
    let p = &s.products[at];
    let c = m.cat;
    let stars = if *p.rating == 0.0 { 3.0 } else { *p.rating };
    let reach = tables().models.get(&p.model).map_or(1.0, |x| x.reach);
    let spread = spread(s, &p.stack);
    let alone = c.p * m.hype * *p.fx.p * reach;
    let others = reach * c.q * m.hype * (stars / 4.0);
    let gain = spread * bass(*p.users, m.size, alone, others, 1.0 / 365.0);
    let by_stars = if stars < 3.0 {
        1.0 + (3.0 - stars) * 0.5
    } else if stars > 4.0 {
        1.0 - 0.15 * (stars - 4.0)
    } else {
        1.0
    };
    let (by_ads, rivals) = (p.ad_churn(), m.rivals.churn);
    let monthly = (c.churn * day.churn * by_ads * by_stars + rivals).min(0.9);
    let lost = *p.users * (1.0 - pow(1.0 - monthly, 1.0 / 30.0));

    let base = c.churn;
    let support = base * (day.churn - 1.0);
    let ads = base * day.churn * (by_ads - 1.0);
    let rating = base * day.churn * by_ads * (by_stars - 1.0);
    let total = (base + support + ads + rating + rivals).max(1e-9);
    let month = lost * 30.0;
    let joined = if *p.users >= m.size {
        0.0
    } else {
        spread * c.p * m.hype * *p.fx.p * reach * (m.size - *p.users) * (30.0 / 365.0)
    };
    let part = |x: f64| Num((month * x) / total);
    let mut now = ProductFxWhy {
        gain: Num(gain * 30.0),
        inn: Some(Num(joined)),
        m: Num(m.size),
        share: Num(m.rivals.share),
        hype: Num(m.hype),
        base: part(base),
        support: part(support),
        ads: part(ads),
        rating: part(rating),
        rivals: part(rivals),
    };
    let p = &mut s.products[at];
    if let Some(w) = &p.fx.why {
        let mean = |old: Num, new: &mut Num| *new = Num(*old * (29.0 / 30.0) + **new / 30.0);
        let first = Num(joined);
        mean(w.gain, &mut now.gain);
        mean(w.inn.unwrap_or(first), now.inn.get_or_insert(first));
        mean(w.m, &mut now.m);
        mean(w.share, &mut now.share);
        mean(w.hype, &mut now.hype);
        mean(w.base, &mut now.base);
        mean(w.support, &mut now.support);
        mean(w.ads, &mut now.ads);
        mean(w.rating, &mut now.rating);
        mean(w.rivals, &mut now.rivals);
    }
    p.fx.why = Some(now);
    p.users = Num((*p.users + gain - lost).max(0.0));
    (gain, stars)
}

/// [M8] The rating is a Bayesian average of reviews, where old ones fade.
fn reviews(s: &mut GameState, at: usize) {
    let now = rating_now(s, &s.products[at]);
    let p = &mut s.products[at];
    p.rating_now = Num(now);
    let new = (*p.users * 0.0004).max(0.05);
    let fade = pow(0.5, 1.0 / 180.0);
    p.votes = Num(*p.votes * fade + new);
    p.rsum = Num(*p.rsum * fade + new * now);
    let mean = *p.rsum / *p.votes;
    p.rating = Num(to_places(
        (*p.votes * mean + 30.0 * 3.5) / (*p.votes + 30.0),
        2,
    ));
}

/// "Reports 2.0" is a new version of "Reports".
fn without_version(name: &str) -> Option<&str> {
    let (base, n) = name.strip_suffix(".0")?.rsplit_once(' ')?;
    (!n.is_empty() && n.bytes().all(|b| b.is_ascii_digit())).then_some(base)
}
fn base_name(name: &str) -> &str {
    without_version(name).unwrap_or(name)
}
/// Users ask for features, then for better versions of the ones there are.
fn requests(s: &mut GameState, at: usize, c: &Category) {
    let users = *s.products[at].users;
    let chance = 0.004 * pow((1.0 + users).log10(), 2.0);
    if !s.rng().chance(chance.min(0.5)) {
        return;
    }
    let p = &s.products[at];
    let ideas: Vec<&String> = c.requests.iter().filter(|x| !has(p, x)).collect();
    let todo: Vec<usize> = (0..p.features.len())
        .filter(|&i| p.features[i].status == "todo")
        .collect();
    let request = |id: String, name: String, votes: f64| Feature {
        id,
        name,
        status: "todo".into(),
        origin: "request".into(),
        votes: Num(round(votes)),
        ..Default::default()
    };
    if !ideas.is_empty() && s.rng().chance(0.6) {
        let id = s.uid("ft");
        let name = ideas[s.rng().index(ideas.len())].clone();
        let p = &mut s.products[at];
        p.features.push(request(id, name, 5.0 + users * 0.01));
        if p.features.iter().filter(|f| f.origin == "request").count() == 1 {
            let title = msg(
                "Users of {{name}} want more",
                &[("name", p.name.clone().into())],
            );
            feed(
                s,
                "",
                title,
                msg(
                    "The first feature request came in. Requests pile up in the backlog; the most-wanted one is built next unless you choose.",
                    &[],
                ),
                None,
                None,
            );
        }
    } else if ideas.is_empty() && todo.len() < 3 {
        let p = &s.products[at];
        let waiting = |b: &str| todo.iter().any(|&i| base_name(&p.features[i].name) == b);
        let versions = p
            .features
            .iter()
            .filter(|f| without_version(&f.name).is_some())
            .count();
        let done = p
            .features
            .iter()
            .filter(|f| f.status == "done")
            .map(|f| base_name(&f.name));
        let done: Vec<String> = done.filter(|b| !waiting(b)).map(str::to_owned).collect();
        if !done.is_empty() && s.rng().chance(1.0 / (1.0 + versions as f64 / 6.0)) {
            let base = &done[s.rng().index(done.len())];
            let all = s.products[at].features.iter();
            let v = all.filter(|f| base_name(&f.name) == base).count() + 1;
            let id = s.uid("ft");
            let next = request(id, format!("{base} {v}.0"), 3.0 + users * 0.006);
            s.products[at].features.push(next);
        }
    } else if !todo.is_empty() {
        let i = todo[s.rng().index(todo.len())];
        *s.products[at].features[i].votes += round(3.0 + users * 0.005);
    }
}

/// What it sold over a year, or sells at today's pace.
fn annual_sales(s: &GameState, p: &Product) -> f64 {
    let last = &s.monthly[s.monthly.len().saturating_sub(12)..];
    let books = last.iter().map(|m| &m.books).chain([&s.books]);
    let ours = books
        .flat_map(|b| &b.rev)
        .filter(|(k, _)| k.split('|').nth(1) == Some(&p.name));
    (*p.mrr * 12.0).max(ours.fold(0.0, |a, (_, v)| a + **v))
}
/// Customers on an older price leave as any user does. Returns the users they are, and how many pay it.
fn kept(p: &mut Product, each: f64) -> (f64, f64) {
    let Some(k) = &p.kept else { return (0.0, 0.0) };
    let w = p.fx.why.as_ref();
    let month = w.map_or(0.0, |w| {
        *w.base + *w.support + *w.ads + *w.rating + *w.rivals
    });
    let gone = (month / 30.0 / p.users.max(1.0)).clamp(0.0, 1.0);
    let (n, price) = ((*k.n * (1.0 - gone)).min(*p.paying), k.price);
    if n < 1.0 {
        p.kept = None;
        return (0.0, 0.0);
    }
    p.kept = Some(ProductKept { n: Num(n), price });
    let pays = (each * p.effect_at(*price)).max(1e-9);
    ((n / pays).min(*p.users), n)
}
fn income(s: &mut GameState, at: usize, gain: f64, day: &Effects) {
    let p = &mut s.products[at];
    if p.model == "once" {
        let buyers = gain * *p.conv * day.convert * p.price_effect();
        *p.paying += buyers;
        p.mrr = Num(0.0);
        if buyers > 0.0 {
            let v = buyers * *p.price;
            *p.revenue += v;
            let name = p.name.clone();
            earn(s, &format!("Licence sales|{name}"), v, "");
            let p = &s.products[at];
            let c = channel(p, s.year_frac(), annual_sales(s, p));
            let fee = if v > 0.0 { v * c.fee } else { 0.0 };
            spend(
                s,
                "Products|Store and platform fees",
                fee,
                format!("{name} channel commission"),
                false,
            );
            let media = buyers * c.boxed * c.media;
            spend(
                s,
                "Products|Physical media and retail boxes",
                media,
                format!("{name} boxed copies"),
                false,
            );
        }
    } else {
        let sell = if p.ads() {
            1.0
        } else {
            day.convert * p.price_effect()
        };
        let each = *p.conv * day.convert;
        let (users, stay) = kept(p, each);
        let target = stay + (*p.users - users).max(0.0) * *p.conv * sell;
        let paying = *p.paying;
        p.paying = Num(match (paying > 0.0, p.gtm_avg.is_some()) {
            (true, true) => paying + (target - paying) / 10.0,
            (false, true) => target,
            _ if paying == 0.0 => target,
            _ => paying,
        });
        p.mrr = Num(round(p.customers_pay() + *p.bonus_mrr));
        *p.revenue += (*p.mrr * 12.0) / 365.0;
    }
    let p = &mut s.products[at];
    p.paying = Num(p.paying.min(*p.users));
}
/// Seats in a typical business deal.
pub const DEAL_SEATS: f64 = 25.0;
/// [#360] What a salesperson sells a year, in times their full pay (Bridge Group 2026).
const QUOTA_PAY: f64 = 4.6;
/// [#360] What a salesperson signs a year at most: full pay is twice the fixed pay.
pub fn quota(s: &GameState) -> f64 {
    QUOTA_PAY * 2.0 * 12.0 * market_pay(1.0, s.year(), false)
}
/// [#360] The seats businesses could take in a product's market, those our products there already have, and the part left.
#[derive(Serialize)]
pub struct Seats {
    pub size: f64,
    pub sold: f64,
    pub left: f64,
}
pub fn seats(s: &GameState, p: &Product) -> Seats {
    let c = p.category();
    let open = missing_rules(s, p).next().is_none();
    let industry = if open { p.industry_share() } else { 0.0 };
    let reach = devices(p, s.year_frac()).reach;
    let size = c.size * industry * hype(s, c) * reach * DEAL_SEATS;
    let made_for = |x: &Product| x.industry.clone().unwrap_or_default();
    let same = |x: &&Product| x.cat == p.cat && made_for(x) == made_for(p);
    let sold = s
        .products
        .iter()
        .filter(same)
        .fold(0.0, |a, x| a + *x.users);
    let left = if size > 0.0 {
        (1.0 - sold / size).clamp(0.0, 1.0)
    } else {
        0.0
    };
    Seats { size, sold, left }
}
/// [#360] How often sales close a business deal, against two small ones a month each: bigger contracts are fewer, up to
/// a salesperson's quota, and a market already sold to has fewer buyers left (Vidale & Wolfe 1957).
pub fn deal_pace(s: &GameState, p: &Product) -> f64 {
    let c = p.category();
    if !c.b2b {
        return 1.0;
    }
    let contract = DEAL_SEATS * *p.price * 0.8 * 12.0;
    (quota(s) / (24.0 * contract.max(1.0))).min(1.0) * seats(s, p).left
}
/// How likely sales close a deal on a day.
pub fn deal_chance(c: &Category, effort: f64, stars: f64, pace: f64) -> f64 {
    let often = if c.b2b { 0.12 } else { 0.06 };
    (often * effort * (stars / 4.0) * pace).min(0.5)
}
/// Sales close a deal now and then: a company's seats, or a sponsorship.
fn sales(s: &mut GameState, at: usize, c: &Category, stars: f64, day: &Effects) {
    let today = s.day;
    let pace = deal_pace(s, &s.products[at]);
    let p = &mut s.products[at];
    let chance = deal_chance(c, *p.gtm.sales, stars, pace);
    p.fx.deals = Num(*p.fx.deals * (29.0 / 30.0) + chance / 30.0);
    let (selling, pays) = (*p.gtm.sales > 0.0, p.can_pay());
    if selling && s.rng().chance(chance) && (!c.b2b || s.rng().chance(pays)) {
        *s.products[at].deals += 1.0;
        if c.b2b {
            let seats = round(s.rng().lognormal(DEAL_SEATS, 0.6));
            let p = &mut s.products[at];
            let monthly = seats * *p.price * 0.8;
            *p.bonus_mrr += monthly;
            *p.users += seats;
            let title = msg(
                "Sales closed a deal for {{name}}",
                &[("name", p.name.clone().into())],
            );
            let body = msg(
                "{{seats}} seats at a 20% volume discount: +€{{v1}}/month.",
                &[("seats", seats.into()), ("v1", round(monthly).into())],
            );
            feed(s, "good", title, body, None, None);
        } else {
            let size = s.rng().lognormal(1_500.0, 0.5);
            let p = &mut s.products[at];
            let v = round(size * (1.0 + *p.users / 50_000.0));
            p.sponsorships
                .get_or_insert_default()
                .push(ProductSponsorship {
                    day: today,
                    amount: Num(v),
                });
            let name = p.name.clone();
            earn(s, &format!("Sponsorships|{name}"), v, "Sponsorship deal");
            let title = msg(
                "Sales sold a sponsorship on {{name}}",
                &[("name", name.into())],
            );
            feed(
                s,
                "good",
                title,
                msg("A one-off {{v0}}.", &[("v0", euros(v).into())]),
                None,
                None,
            );
        }
    }
    // large accounts leave too
    *s.products[at].bonus_mrr *= 1.0 - (c.churn * day.churn) / 30.0;
}

/// Every seven days, a point of its history.
fn week(s: &mut GameState, at: usize, c: &Category) {
    let day = s.day;
    let p = &mut s.products[at];
    let tickets = ticket_rate(p);
    let tenth = |x: f64| Some(Num(round(x * 10.0) / 10.0));
    let effort = |x: f64| Some(Num(round(x * 100.0) / 100.0));
    let avg = p.gtm_avg.as_ref();
    p.hist.push(ProductHist {
        d: day,
        users: Num(round(*p.users)),
        mrr: p.mrr,
        rating: p.rating,
        bugs: Num(round(*p.bugs)),
        paying: Some(Num(round(*p.paying))),
        wait: if tickets > 0.0 {
            tenth(*p.fx.backlog / tickets)
        } else {
            Some(Num(0.0))
        },
        debt: tenth(*p.debt),
        churn: Some(Num(round(c.churn * *p.fx.churn * 1_000.0) / 10.0)),
        tickets: tenth(tickets),
        mkt: effort(avg.map_or(0.0, |a| *a.marketing)),
        sales: effort(avg.map_or(0.0, |a| *a.sales)),
    });
    if p.hist.len() > WEEKS {
        p.hist.remove(0);
    }
}

/// A beta that meets what the market expects.
pub fn good_to_launch(s: &GameState, p: &Product) -> bool {
    let open = p.stage == "beta" && p.frozen.is_none() && p.closing.is_none();
    let sound = || missing_rules(s, p).next().is_none() && *p.outage_days <= 0.0;
    let good = || value(s, p) >= expected(s, p) && press_score(s, p, 0.0) >= SOLID_REVIEW;
    open && sound() && good()
}
/// Says once that a beta is good enough to launch.
pub fn launch_ready(s: &mut GameState, at: usize) {
    let p = &s.products[at];
    let told = p
        .launch_ready_notice
        .as_ref()
        .is_some_and(|n| !n.is_empty());
    if told || !good_to_launch(s, p) {
        return;
    }
    feed(
        s,
        "good",
        msg(
            "{{name}} is ready to launch",
            &[("name", p.name.clone().into())],
        ),
        msg(
            "The beta meets market expectations and is on track for a solid press review. Open the product to decide whether to launch 1.0.",
            &[],
        ),
        None,
        Some(msg("Product team", &[])),
    );
    s.products[at].launch_ready_notice = Some(s.feed[0].id.clone());
}
