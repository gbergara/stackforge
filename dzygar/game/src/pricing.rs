//! [#412] What to charge: whoever answers for prices reads how buyers would react and says raise, hold or cut.
use serde::Serialize;
use serde_json::json;

use crate::crew::is_founder;
use crate::feed::{feed, join, msg};
use crate::goals::normal_at;
use crate::js::{euros_cents, exp, grouped, pow, round};
use crate::market::{attraction, pressure, willing};
use crate::rivals::leader_skill;
use crate::rng::hash_gauss;
use crate::staff::{seat_holder, seat_name};
use crate::state::{FeedMessage, GameState, Person, Product};

/// Who answers for prices, the first there is.
const OWNERS: [&str; 4] = ["marketing", "sales", "product", "exec"];
/// Part of a new market share that shows in the users of the first year.
const FIRST_YEAR: f64 = 0.5;
/// How much the weakest misreads buyers (a standard deviation of its logarithm), as in the price war advice.
const MISREAD: f64 = 0.3;
/// The most a price moves at once, and the least worth the trouble.
const STEP: f64 = 0.2;
/// The most a chief you let change prices moves one without asking.
const SMALL: f64 = 0.1;
const LEAST: f64 = 0.03;
const WORTH: f64 = 0.01;
/// A chief defends their side as long as it keeps this much of the best revenue.
const NEARLY: f64 = 0.97;

/// Buyers at a price against today's: those who would pay it, and the share of the market it wins from rivals.
fn buyers(s: &GameState, p: &Product, price: f64) -> f64 {
    let b2b = p.category().b2b;
    let pays = |x: f64| willing(x / p.usual_price(), b2b);
    let share = pressure(s, p).share;
    // only the price changes, so the pull changes as much as the price's part of it
    let pull = |x: f64| attraction(3.5, x / p.base_price(), b2b, false, 1.0);
    let more = pull(price) / pull(*p.price);
    let after = share * more / (share * more + 1.0 - share);
    pays(price) / pays(*p.price).max(1e-9) * pow(after / share.max(1e-9), FIRST_YEAR)
}
/// Someone's reading of how buyers react to prices: 1 is right, more is too fearful of losing them.
struct Reader {
    skill: f64,
    reads: f64,
}
impl Reader {
    fn new(s: &GameState, who: &Person, p: &Product) -> Self {
        let (year, month, _) = s.date().map_or((1996, 1, 1), |d| d.parts());
        let skill = leader_skill(who).clamp(0.0, 100.0);
        let key = format!("{year}:{}:{}:{}:price", (month - 1) / 3, who.id, p.id);
        let miss = MISREAD * (1.0 - skill / 100.0) * hash_gauss(&key);
        Self {
            skill,
            reads: exp(miss),
        }
    }
    /// Every price they would think of, with the revenue they see.
    fn sees(&self, s: &GameState, p: &Product) -> Vec<(f64, f64)> {
        let prices = (0..=80).map(|k| p.usual_price() * pow(1.02, f64::from(k) - 40.0));
        let sees = |x: f64| (x, pow(buyers(s, p, x), self.reads) * x);
        prices.map(sees).collect()
    }
}
fn best(all: &[(f64, f64)]) -> (f64, f64) {
    let top = |a: (f64, f64), b: (f64, f64)| if b.1 > a.1 { b } else { a };
    all.iter().copied().fold((0.0, 0.0), top)
}
/// A price as shops write it, at most a step from today's.
fn step(p: &Product, to: f64) -> f64 {
    let (now, usual) = (*p.price, p.usual_price());
    // far from the market's price, back near it in one go
    let least = (now * (1.0 - STEP))
        .max(0.01)
        .min(if now > usual { usual * 1.1 } else { now });
    let most = (now * (1.0 + STEP)).max(usual * 0.9);
    let to = to.clamp(least, most);
    let unit = if to >= 20.0 {
        1.0
    } else if to >= 5.0 {
        0.5
    } else {
        0.05
    };
    round(round(to / unit) * unit * 100.0) / 100.0
}
/// A change in percent: +12%, −3%, 0%.
fn signed(x: f64) -> String {
    let n = round(x * 100.0);
    let sign = if n < 0.0 {
        "−"
    } else if n > 0.0 {
        "+"
    } else {
        ""
    };
    format!("{sign}{}%", grouped(n.abs()))
}
/// What another chief would rather charge.
#[derive(Serialize)]
struct Voice {
    who: String,
    seat: &'static str,
    to: f64,
    why: FeedMessage,
}
#[derive(Serialize)]
pub struct Review {
    pub id: String,
    /// "raise", "hold" or "cut"
    pub says: &'static str,
    pub to: f64,
    /// revenue and buyers a year from now against today's pace, lowest and highest 8 times in 10
    takings: [f64; 2],
    buyers: [f64; 2],
    pub why: FeedMessage,
    others: Vec<Voice>,
    /// the strategist, and whose price they back
    side: Option<[String; 2]>,
    /// a raise only new customers pay: the same a year from now
    keep: Option<Kept>,
}
/// What a raise brings when today's customers keep their price.
#[derive(Serialize)]
struct Kept {
    takings: [f64; 2],
    buyers: [f64; 2],
}
fn review(s: &GameState, who: &Person, p: &Product) -> Review {
    let (now, usual) = (*p.price, p.usual_price());
    let me = Reader::new(s, who, p);
    let to = step(p, best(&me.sees(s, p)).0);
    let gain = pow(buyers(s, p, to), me.reads) * to / now - 1.0;
    let hold = (to / now - 1.0).abs() < LEAST || gain < WORTH;
    let to = if hold { now } else { to };
    // people are too sure of their ranges (Soll & Klayman 2004), as in the strategist's forecasts
    let sure = normal_at((1.5 + 0.3 * me.skill / 100.0) / 2.0);
    let wide = sure * (MISREAD * (1.0 - me.skill / 100.0) + 0.05);
    let all = [-wide, wide].map(|w| pow(buyers(s, p, to), me.reads * exp(w)) - 1.0);
    let buyers = [all[0].min(all[1]), all[0].max(all[1])];
    let takings = buyers.map(|b| (1.0 + b) * to / now - 1.0);
    let price = [("v0", euros_cents(usual).into())];
    let (says, why) = if hold {
        let key = "It's about right: moving it would bring little or lose money.";
        ("hold", msg(key, &[]))
    } else if to > now && now < usual {
        let key = "It's under what the market pays, {{v0}}: customers who stay would bring in more than the ones who leave.";
        ("raise", msg(key, &price))
    } else if to > now {
        let key = "Buyers have few good alternatives: customers who stay would bring in more than the ones who leave.";
        ("raise", msg(key, &[]))
    } else if now > usual {
        let key = "It's above what the market pays, {{v0}}, and that costs you customers.";
        ("cut", msg(key, &price))
    } else {
        let key = "Rivals pull hard here: a lower price brings in more than it costs.";
        ("cut", msg(key, &[]))
    };
    let others = others(s, who, p);
    Review {
        id: p.id.clone(),
        says,
        to,
        takings,
        buyers,
        why,
        side: side(s, who, p, to, &others),
        others,
        keep: (says == "raise" && p.model != "once").then(|| {
            // those still here in a year pay as today; the rest of the customers by then are new
            let stay = pow(1.0 - p.category().churn, 12.0);
            let mix = |x: f64| stay + (1.0 - stay) * (1.0 + x) - 1.0;
            Kept {
                takings: takings.map(mix),
                buyers: buyers.map(mix),
            }
        }),
    }
}
/// [#412] The strategist backs whoever is closest to the price they would set.
fn side(
    s: &GameState,
    owner: &Person,
    p: &Product,
    to: f64,
    others: &[Voice],
) -> Option<[String; 2]> {
    let cso = seat_holder(s, "cso").filter(|x| !is_founder(x) && x.id != owner.id)?;
    let theirs = step(p, best(&Reader::new(s, cso, p).sees(s, p)).0);
    let far = |x: f64| (x - theirs).abs();
    let all = others.iter().map(|v| (&v.who, v.to));
    let first = (&owner.id, to);
    let with = all.fold(first, |a, b| if far(b.1) < far(a.1) { b } else { a });
    (!others.is_empty()).then(|| [cso.id.clone(), with.0.clone()])
}
/// The CFO would rather serve fewer customers at a higher price; the CPO, win more at a lower one.
fn others(s: &GameState, owner: &Person, p: &Product) -> Vec<Voice> {
    let mut out = Vec::new();
    for seat in ["finance", "product"] {
        let who = seat_holder(s, seat).filter(|x| !is_founder(x) && x.id != owner.id);
        let (Some(who), Some(name)) = (who, seat_name(seat)) else {
            continue;
        };
        let all = Reader::new(s, who, p).sees(s, p);
        let least = best(&all).1 * NEARLY;
        let mut fine = all.iter().filter(|x| x.1 >= least).map(|x| x.0);
        let (to, why) = if seat == "finance" {
            let key = "about the same revenue from fewer customers, who cost less to serve";
            (fine.next_back(), msg(key, &[]))
        } else {
            let key = "about the same revenue and more customers, who bring others";
            (fine.next(), msg(key, &[]))
        };
        out.push(Voice {
            who: who.id.clone(),
            seat: name,
            to: step(p, to.unwrap_or(*p.price)),
            why,
        });
    }
    out
}
fn priced(p: &Product) -> bool {
    matches!(p.stage.as_str(), "live" | "beta") && p.closing.is_none() && !p.ads() && *p.price > 0.0
}
/// The chief who answers for prices, or you.
fn owner(s: &GameState) -> Option<(&Person, Option<&'static str>)> {
    let hired = OWNERS.iter().find_map(|k| {
        let who = seat_holder(s, k).filter(|p| !is_founder(p))?;
        Some((who, seat_name(k)))
    });
    hired.or_else(|| Some((s.people.iter().find(|p| is_founder(p))?, None)))
}
/// The price of every product, as whoever answers for them sees it.
#[derive(Serialize)]
pub struct Pricing<'a> {
    who: Option<&'a str>,
    /// none when it's you
    seat: Option<&'static str>,
    skill: f64,
    all: Vec<Review>,
    /// they make small changes without asking
    auto: bool,
}
pub fn pricing(s: &GameState) -> Pricing<'_> {
    let Some((who, seat)) = owner(s) else {
        return Pricing {
            who: None,
            seat: None,
            skill: 0.0,
            all: Vec::new(),
            auto: false,
        };
    };
    let all = s.products.iter().filter(|p| priced(p));
    Pricing {
        who: Some(&who.id),
        seat,
        skill: leader_skill(who).clamp(0.0, 100.0),
        all: all.map(|p| review(s, who, p)).collect(),
        auto: s.price_auto == Some(true),
    }
}
/// What they say about one product: the advisor and the quarter's plans say the same.
pub fn price_advice(s: &GameState, p: &Product) -> Option<Review> {
    let (who, _) = owner(s).filter(|_| priced(p))?;
    Some(review(s, who, p))
}
/// What a customer pays a month on average, without big contracts.
pub fn per_customer(s: &GameState) -> f64 {
    let all = s.products.iter().filter(|p| monthly(p));
    let (pays, n) = all.fold((0.0, 0.0), |a, p| {
        (a.0 + p.customers_pay(), a.1 + *p.paying)
    });
    if n > 0.0 { pays / n } else { 0.0 }
}
fn monthly(p: &Product) -> bool {
    priced(p) && p.model != "once" && *p.paying > 0.0
}
/// How much more each customer would pay, and the products that would charge it, if the owner's raises went through.
pub fn raises(s: &GameState) -> Option<(f64, Vec<&Product>)> {
    let (who, _) = owner(s)?;
    let (mut pays, mut n, mut up) = (0.0, 0.0, Vec::new());
    for p in s.products.iter().filter(|p| monthly(p)) {
        let r = review(s, who, p);
        let to = if r.says == "raise" { r.to } else { *p.price };
        let stay = *p.paying * buyers(s, p, to);
        pays += stay * to;
        n += stay;
        if r.says == "raise" {
            up.push(p);
        }
    }
    let more = pays / n.max(1e-9) / per_customer(s).max(1e-9) - 1.0;
    (!up.is_empty() && more > 0.0).then_some((more, up))
}
/// Who answers for prices, for a goal about them.
pub fn prices_owner(s: &GameState) -> Option<(&Person, &'static str)> {
    owner(s).map(|(p, seat)| (p, seat.unwrap_or("CEO")))
}
/// The first day of a quarter: the chief who answers for prices brings the ones to change.
pub fn quarter(s: &mut GameState) {
    let first = s.date().is_some_and(|d| (d.parts().1 - 1) % 3 == 0);
    let Some((who, Some(seat))) = owner(s).filter(|_| first) else {
        return;
    };
    let auto = s.price_auto == Some(true);
    let (mut lines, mut to) = (Vec::new(), Vec::new());
    let (mut done, mut small, mut raised) = (Vec::new(), Vec::new(), false);
    for p in s.products.iter().filter(|p| priced(p)) {
        let r = review(s, who, p);
        if r.says != "hold" {
            let v = [
                ("name", p.name.as_str().into()),
                ("v0", euros_cents(*p.price).into()),
                ("v1", euros_cents(r.to).into()),
                ("why", r.why.into()),
                ("r0", signed(r.takings[0]).into()),
                ("r1", signed(r.takings[1]).into()),
                ("c0", signed(r.buyers[0]).into()),
                ("c1", signed(r.buyers[1]).into()),
            ];
            if auto && (r.to / *p.price - 1.0).abs() <= SMALL {
                done.push(msg("{{name}}: from {{v0}} to {{v1}}. {{why}}", &v));
                small.push((r.id, r.to));
                continue;
            }
            raised |= r.says == "raise" && p.model != "once";
            lines.push(msg("{{name}}: from {{v0}} to {{v1}}. {{why}} Expected in a year: revenue {{r0}} to {{r1}}, customers {{c0}} to {{c1}}.", &v));
            to.push((r.id, r.to));
        }
    }
    let name = who.name.clone();
    let from = msg(
        "{{name}}, {{seat}}",
        &[("name", name.into()), ("seat", seat.into())],
    );
    for (id, price) in small {
        if let Some(p) = s.products.iter_mut().find(|p| p.id == id) {
            p.set_price(price, false);
        }
    }
    if let Some(body) = join("{{a}}\n{{b}}", done) {
        let head = msg("Small price changes made this quarter", &[]);
        feed(s, "", head, body, None, Some(from.clone()));
    }
    let Some(lines) = join("{{a}}\n{{b}}", lines) else {
        return;
    };
    let head = msg(
        "Price review: {{n}} to change",
        &[("n", (to.len() as f64).into())],
    );
    let body = lines;
    let change = json!({ "t": "prices", "to": to });
    let mut choices = vec![(msg("Change them", &[]), change)];
    if raised {
        let l = msg("Raise them for new customers only", &[]);
        choices.push((l, json!({ "t": "prices", "to": to, "keep": true })));
    }
    choices.push((msg("Keep today's prices", &[]), json!({ "t": "noop" })));
    feed(s, "decision", head, body, Some(choices), Some(from));
}
