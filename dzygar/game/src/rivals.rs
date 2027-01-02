//! Rival companies: how they grow, cut prices, launch, raise money and close, and what their founders do to you.
use serde_json::json;

use serde::Serialize;

use crate::crew::department;
use crate::feed::{Value, feed, msg};
use crate::founders::founder;
use crate::hr::legal;
use crate::js::{euros, euros_cents, exp, fixed, grouped, pow, round, text};
use crate::json::Num;
use crate::market::{
    adopted, attraction, hype, hype_at, new_rival, software_prices, worth_of, years,
};
use crate::rng::hash_gauss;
use crate::staff::seat_holder;
use crate::staff::top_role;
use crate::state::{Founder, GameState, Person, Product, Rival, Suit};
use crate::sunset::sale_value;
use crate::tables::{Category, tables};

/// Points of a rival's history.
const HISTORY: usize = 120;
/// Rivals on record before the ones long gone are forgotten.
const RECORDS: usize = 80;
/// Most rivals in one market.
const CROWDED: usize = 8;

fn cents(x: f64) -> f64 {
    round(x * 100.0) / 100.0
}
/// How well known a product of ours is.
fn brand(s: &GameState, p: &Product) -> f64 {
    (0.7 + s.rep.min(100.0) / 150.0) * p.fx.p.clamp(0.5, 2.0)
}
fn stars(p: &Product) -> f64 {
    if *p.rating == 0.0 { 3.0 } else { *p.rating }
}
/// [M102] How attractive everyone in a market is: ours first, then the rivals.
pub fn pulls(s: &GameState, c: &Category) -> Vec<(String, f64)> {
    let ours = s
        .products
        .iter()
        .filter(|p| p.cat == c.id && p.stage != "dev");
    let ours = ours.map(|p| {
        let price = *p.price / p.base_price();
        let a = attraction(stars(p), price, c.b2b, p.ads(), brand(s, p));
        (p.id.clone(), a)
    });
    let theirs = s
        .rivals
        .iter()
        .flatten()
        .filter(|x| x.cat == c.id && x.gone.is_none());
    let theirs = theirs.map(|x| {
        let ads = x.model == "ads";
        (
            x.id.clone(),
            attraction(*x.rating, *x.price, c.b2b, ads, *x.brand),
        )
    });
    ours.chain(theirs).collect()
}
/// Someone in a market: how attractive they are, and their part of it.
#[derive(Serialize)]
pub struct Rated {
    id: String,
    mine: bool,
    a: f64,
    share: f64,
}
pub fn rated(s: &GameState, c: &Category) -> Vec<Rated> {
    let all = pulls(s, c);
    let total = all.iter().fold(0.0, |a, x| a + x.1);
    let total = if total == 0.0 { 1.0 } else { total };
    let mine = |id: &str| s.products.iter().any(|p| p.id == id);
    let all = all.into_iter().map(|(id, a)| Rated {
        mine: mine(&id),
        share: a / total,
        a,
        id,
    });
    all.collect()
}
fn rivals_in(s: &GameState, cat: &str) -> Vec<usize> {
    let all = s.rivals.iter().flatten().enumerate();
    all.filter(|(_, x)| x.cat == cat && x.gone.is_none())
        .map(|x| x.0)
        .collect()
}

/// Every rival's month.
pub fn rivals(s: &mut GameState) {
    let mut cats: Vec<String> = Vec::new();
    for x in s.rivals.iter().flatten().filter(|x| x.gone.is_none()) {
        if !cats.contains(&x.cat) {
            cats.push(x.cat.clone());
        }
    }
    for cat in cats {
        let Some(c) = tables().cats.get(&cat) else {
            continue;
        };
        market_month(s, c);
    }
    let day = *s.day;
    if let Some(all) = s.rivals.as_mut().filter(|all| all.len() > RECORDS) {
        all.retain(|x| x.gone.is_none_or(|d| day - *d < 730.0));
    }
}
fn market_month(s: &mut GameState, c: &Category) {
    let all = pulls(s, c);
    let total = all.iter().fold(0.0, |a, x| a + x.1);
    let total = if total == 0.0 { 1.0 } else { total };
    let hot = hype(s, c);
    let joined = adopted(c, years(s) - c.from);
    let size = c.size * hot;
    let level = software_prices(s);
    let own = s.products.iter().filter(|p| p.cat == c.id);
    let ours = own.map(|p| p.name.as_str()).collect::<Vec<_>>().join(", ");
    let there = s.products.iter().any(|p| p.cat == c.id && p.stage != "dev");
    let named = || Value::from(ours.as_str());
    let news = |s: &mut GameState, kind: &str, head, body| {
        if there {
            feed(s, kind, head, body, None, None);
        }
    };
    for i in rivals_in(s, &c.id) {
        let day = s.day;
        let noise = s.rng().gauss(0.0, 0.04);
        let Some(x) = s.rivals.as_mut().map(|all| &mut all[i]) else {
            return;
        };
        let mine = all.iter().find(|(id, _)| *id == x.id);
        let share = mine.map_or(0.0, |(_, a)| a / total);
        x.users = Num(round(*x.users + (size * joined * share - *x.users) * 0.1).max(0.0));
        let hist = x.hist.get_or_insert_default();
        hist.push([day, x.users]);
        if hist.len() > HISTORY {
            hist.remove(0);
        }
        // everything fades back toward the market's usual; the price, toward what that year pays for that rating
        let usual = if x.model == "ads" {
            1.0
        } else {
            level * worth_of(*x.rating)
        };
        let rating = *x.rating + 0.04 * (3.6 - *x.rating) + noise;
        x.rating = Num(cents(rating.clamp(1.5, 4.9)));
        x.price = Num(cents(*x.price + 0.04 * (usual - *x.price)));
        x.brand = Num(cents((*x.brand + 0.04 * (1.0 - *x.brand)).min(3.0)));
        let (name, since) = (x.name.clone(), *x.since);
        let who = || ("v0", name.as_str().into());
        if s.rng().chance(0.02) {
            let x = rival(s, i);
            x.price = Num(cents(*x.price * 0.8));
            let matters = if c.b2b {
                "business buyers care less about price than consumers"
            } else {
                "consumers switch quickly on price"
            };
            let head = msg("{{v0}} cut its prices by 20%", &[who()]);
            let body = msg(
                "A rival to {{v0}}. Cheaper rivals pull price-sensitive users away; {{v1}}.",
                &[("v0", named()), ("v1", msg(matters, &[]).into())],
            );
            news(s, "bad", head, body);
        } else if s.rng().chance(0.03) {
            let x = rival(s, i);
            x.rating = Num((*x.rating + 0.3).min(4.9));
            let rating = fixed(*x.rating, 1);
            let head = msg("{{v0}} shipped a big release", &[who()]);
            let body = msg(
                "Their rating rose to {{v0}}. Users compare: keep {{v1}} better than theirs.",
                &[("v0", rating.into()), ("v1", named())],
            );
            news(s, "bad", head, body);
        } else if s.rng().chance(0.015 * hot) {
            let x = rival(s, i);
            x.brand = Num(cents(*x.brand * 1.4));
            let raised = round((s.rng().range(0.5, 6.0) * 1e6) / 1e5) * 1e5;
            let head = msg("{{v0}} raised money", &[who()]);
            let body = msg(
                "{{v0}} from investors: expect them on every billboard. Their marketing pull is up 40%.",
                &[("v0", euros(raised).into())],
            );
            news(s, "bad", head, body);
        }
        // shakeout: the smallest close, or a bigger rival buys them
        if share >= 0.03 || *day - since <= 365.0 || !s.rng().chance(0.08) {
            continue;
        }
        let others = rivals_in(s, &c.id).into_iter().filter(|k| *k != i);
        let users = |s: &mut GameState, k: usize| *rival(s, k).users;
        let mut big: Option<(usize, f64)> = None;
        for k in others {
            let n = users(s, k);
            if big.is_none_or(|(_, most)| n > most) {
                big = Some((k, n));
            }
        }
        rival(s, i).gone = Some(day);
        let left = users(s, i);
        if let Some((k, _)) = big.filter(|_| s.rng().chance(0.5)) {
            let buyer = rival(s, k);
            *buyer.users += round(left * 0.5);
            let buyer = buyer.name.clone();
            rival(s, i).fate = Some(format!("bought by {buyer}"));
            let head = msg(
                "{{v0}} bought {{v1}}",
                &[("v0", buyer.clone().into()), ("v1", name.as_str().into())],
            );
            let body = msg(
                "One fewer rival for {{v0}}, but {{v1}} is bigger now.",
                &[("v0", named()), ("v1", buyer.into())],
            );
            news(s, "good", head, body);
        } else {
            rival(s, i).fate = Some("shut down".into());
            let head = msg("{{v0}} shut down", &[who()]);
            let body = msg(
                "A rival to {{v0}} closed. Its {{v1}} users are looking for a new home.",
                &[("v0", named()), ("v1", grouped(round(left)).into())],
            );
            news(s, "good", head, body);
        }
    }
    // new companies come more to markets that are hot and growing (Klepper 1996)
    let odds = (0.04 * hot * (1.0 + (1.0 - joined) * 2.0)).min(0.25);
    if rivals_in(s, &c.id).len() >= CROWDED || !s.rng().chance(odds) {
        return;
    }
    let day = *s.day;
    let n = new_rival(s, &c.id, day, false);
    let price = if *n.price < 0.95 {
        "below"
    } else if *n.price > 1.05 {
        "above"
    } else {
        "at"
    };
    let head = msg("New rival: {{v0}}", &[("v0", n.name.clone().into())]);
    let body = msg(
        "A new {{v0}} competing with {{v1}}: rated {{v2}}, priced {{v3}} the market.",
        &[
            ("v0", c.l.to_lowercase().into()),
            ("v1", named()),
            ("v2", fixed(*n.rating, 1).into()),
            ("v3", price.into()),
        ],
    );
    s.rivals.get_or_insert_default().push(n);
    news(s, "", head, body);
}
fn rival(s: &mut GameState, i: usize) -> &mut Rival {
    &mut s.rivals.get_or_insert_default()[i]
}

/// What rival founders do to you: price wars, lawsuits and bids for your products (Miles and Snow 1978).
pub fn founders(s: &mut GameState) {
    for i in 0..s.rivals.as_ref().map_or(0, Vec::len) {
        if rival(s, i).gone.is_some() {
            continue;
        }
        let f = match rival(s, i).founder.clone() {
            Some(f) => f,
            None => {
                let f = founder(s);
                rival(s, i).founder = Some(f.clone());
                f
            }
        };
        let x = rival(s, i).clone();
        let live = s.products.iter().enumerate().filter(|(_, p)| {
            let closing = p.closing.is_some_and(|d| *d != 0.0);
            p.cat == x.cat && p.stage != "dev" && !closing
        });
        let top = live.reduce(|a, b| if *b.1.users > *a.1.users { b } else { a });
        let Some((at, top)) = top else { continue };
        let (ours, theirs) = (*top.users, *x.users);
        let since = |d: Option<Num>, days: f64| d.is_none_or(|d| *s.day - *d > days);
        match f.style.as_str() {
            "defender" => {
                let open = s.suits.iter().flatten().any(|x| x.done.is_none());
                let sued = x.sued.is_some_and(|d| *d != 0.0);
                let ahead = ours > theirs && !sued && !open && *top.revenue > 0.0;
                let war = !top.ads() && ours >= theirs * 0.8 && since(x.war, 180.0);
                if ahead && s.rng().chance(0.02) {
                    sue(s, i, &f, at);
                } else if war && s.rng().chance(0.15) {
                    price_war(s, i, &f, at);
                }
            }
            "prospector" | "analyzer" if theirs >= ours * 1.5 && ours > 0.0 => {
                let selling = top.sale.is_some_and(|d| *d != 0.0);
                if !selling && since(top.bid, 365.0) && s.rng().chance(0.04) {
                    bid(s, &x, &f, at);
                }
            }
            _ => {}
        }
    }
}

/// How well someone reads a market or runs a company.
pub fn leader_skill(p: &Person) -> f64 {
    if top_role(&p.role) {
        return 0.6 * *p.sk[3] + 0.4 * *p.sk[2];
    }
    let builds = matches!(department(&p.role), "eng" | "ops" | "qa");
    0.5 * *p.lead + 0.5 * p.sk[3].max(if builds { *p.sk[0] } else { *p.sk[3] })
}
/// A market the company could enter: what a good product would earn there a month, and how to charge for it.
pub struct Opening {
    pub cat: &'static Category,
    pub rev: f64,
    /// how much bigger the market is in two years
    pub momentum: f64,
    pub model: &'static str,
    /// everyone interested today, how many compete for them (a guess before you see them), and the part a good newcomer
    /// would take, with its users
    pub size: f64,
    pub rivals: usize,
    pub guessed: bool,
    pub share: f64,
    pub users: f64,
}
/// Every market open today, the best first.
pub fn openings(s: &GameState) -> Vec<Opening> {
    let (now, year, level) = (years(s), s.year(), software_prices(s));
    let look = |c: &'static Category| {
        let h = hype(s, c);
        let momentum = hype_at(c, now + 2.0) / h;
        let rivals = s.rivals.iter().flatten();
        let known: Vec<_> = rivals
            .filter(|x| x.cat == c.id && x.gone.is_none())
            .collect();
        let guess = round(1.0 + ((now - c.from) / 3.0) * h).clamp(1.0, 5.0);
        let theirs = if known.is_empty() {
            guess * attraction(3.7, 1.0, c.b2b, false, 1.2)
        } else {
            known.iter().fold(0.0, |a, x| {
                a + attraction(*x.rating, *x.price, c.b2b, x.model == "ads", *x.brand)
            })
        };
        let mine = attraction(3.8, 1.0, c.b2b, false, 0.7 + s.rep.min(100.0) / 150.0);
        let models: &[&'static str] = if c.b2b {
            &["sub", "once"]
        } else {
            &["freemium", "ads", "sub"]
        };
        let worth = |id: &'static str| {
            let m = tables().models.get(id).expect("a known way to charge");
            let a_user = match id {
                "once" => (m.conv * m.price) / 24.0,
                _ => m.conv * m.price * if c.b2b && id != "ads" { 1.5 } else { 1.0 },
            } * if id == "ads" { 1.0 } else { level };
            (
                id,
                a_user
                    * if matches!(id, "ads" | "freemium") {
                        m.reach
                    } else {
                        1.0
                    },
            )
        };
        let all = models.iter().map(|id| worth(id));
        let best = all.reduce(|a, b| if b.1 > a.1 { b } else { a });
        let (model, each) = best.unwrap_or(("sub", 0.0));
        let share = mine / (mine + theirs);
        let size = c.size * h;
        let users = size * share * 0.5;
        Opening {
            cat: c,
            size,
            guessed: known.is_empty(),
            rivals: if known.is_empty() {
                guess as usize
            } else {
                known.len()
            },
            share,
            users,
            rev: users * each,
            momentum,
            model,
        }
    };
    let cats = tables().cats.rows.iter().filter(|c| c.from <= year);
    let mut all: Vec<Opening> = cats.map(look).collect();
    let score = |o: &Opening| o.rev * o.momentum.clamp(0.5, 1.5);
    all.sort_by(|a, b| score(b).total_cmp(&score(a)));
    all
}
/// The best market the company isn't in yet.
pub fn best_opening(s: &GameState) -> Option<Opening> {
    let mine = |o: &Opening| s.products.iter().any(|p| p.cat == o.cat.id);
    openings(s).into_iter().find(|o| !mine(o))
}
/// Whether to match a rival's price, as whoever leads marketing or sales sees it.
fn advice(s: &GameState, x: &Rival, p: &Product, price: f64) -> Option<Value> {
    let seats = [
        ("marketing", "CMO"),
        ("sales", "VP of Sales"),
        ("exec", "CEO"),
    ];
    let mut all = seats.iter();
    let (who, seat) = all.find_map(|(key, seat)| Some((seat_holder(s, key)?, *seat)))?;
    let c = p.category();
    let others = pulls(s, c);
    let total = others.iter().fold(0.0, |a, x| a + x.1);
    let me = others.iter().find(|(id, _)| *id == p.id)?.1;
    if *p.price <= 0.0 || price <= 0.0 {
        return None;
    }
    let ours = attraction(stars(p), *x.price, c.b2b, p.ads(), brand(s, p));
    let share = ours / (total - me + ours).max(1e-9);
    let now = me / if total == 0.0 { 1.0 } else { total };
    // a lower price also suits more buyers, whoever else sells
    let suits = if p.ads() {
        1.0
    } else {
        p.buyers_at(price) / p.buyers_at(*p.price).max(1e-9)
    };
    let real = (share / now.max(1e-9)) * suits * (price / *p.price);
    let skill = leader_skill(who);
    let key = format!("{}:{}:pricewar", text(*s.day), p.id);
    let seen = real * exp(0.3 * (1.0 - skill / 100.0) * hash_gauss(&key));
    let sure = match skill {
        _ if skill >= 75.0 => "confident",
        _ if skill >= 50.0 => "fairly sure",
        _ => "a hunch",
    };
    let says = if seen >= 1.0 {
        "{{name}} ({{seat}}), reading the market ({{conf}}), recommends matching: it keeps an estimated {{v0}}% more monthly revenue than holding your price."
    } else {
        "{{name}} ({{seat}}), reading the market ({{conf}}), recommends holding your price: matching would bring an estimated {{v0}}% less monthly revenue."
    };
    let first = who.name.split(' ').next().unwrap_or_default();
    let by = round((seen - 1.0).abs() * 100.0).max(1.0);
    let params = [
        ("name", first.into()),
        ("seat", msg(seat, &[]).into()),
        ("conf", msg(sure, &[]).into()),
        ("v0", by.into()),
    ];
    Some(msg(says, &params).into())
}
/// [#414] You made fun of a rival on stage: its founder may answer with a price war.
pub fn mocked(s: &mut GameState, name: &str, at: usize) {
    let all = s.rivals.iter().flatten();
    let Some(i) = all.clone().position(|x| x.name == name && x.gone.is_none()) else {
        return;
    };
    let Some(f) = rival(s, i).founder.clone() else {
        return;
    };
    if !s.products[at].ads() && s.rng().chance(0.35) {
        price_war(s, i, &f, at);
    }
}
fn price_war(s: &mut GameState, i: usize, f: &Founder, at: usize) {
    let day = s.day;
    let x = rival(s, i);
    x.war = Some(day);
    x.price = Num(cents(*x.price * 0.75));
    let x = x.clone();
    let p = &s.products[at];
    let price = cents(p.base_price() * *x.price);
    let base = msg(
        "{{founder}}, its founder, cut prices by 25% to win back users from {{name}}: they now charge {{v0}}. Matching keeps your users but earns less from each; holding keeps your margin while price-sensitive users drift away. Price cuts fade over the months.",
        &[
            ("founder", f.name.clone().into()),
            ("name", p.name.clone().into()),
            ("v0", euros_cents(price).into()),
        ],
    );
    let body = match advice(s, &x, p, price) {
        Some(a) => msg(
            "{{base}}\n\n{{advice}}",
            &[("base", base.into()), ("advice", a)],
        ),
        None => base,
    };
    let choices = vec![
        (
            msg("Match · {{v0}}", &[("v0", euros_cents(price).into())]),
            json!({ "t": "price", "id": p.id, "price": Num(price) }),
        ),
        (msg("Hold your price", &[]), json!({ "t": "noop" })),
    ];
    let head = msg("{{rival}} started a price war", &[("rival", x.name.into())]);
    feed(s, "decision", head, body, Some(choices), None);
}
fn thousands(x: f64) -> f64 {
    round(x / 1_000.0) * 1_000.0
}
fn bid(s: &mut GameState, x: &Rival, f: &Founder, at: usize) {
    s.products[at].bid = Some(s.day);
    let worth = sale_value(s, &s.products[at]);
    let more = s.rng().range(0.2, 0.5);
    let price = thousands(worth * (1.0 + more));
    if price <= 0.0 {
        return;
    }
    let p = &s.products[at];
    let shown = || ("v0", euros(price).into());
    let name = || ("name", p.name.clone().into());
    let head = msg(
        "{{rival}} wants to buy {{name}}",
        &[("rival", x.name.clone().into()), name()],
    );
    let body = msg(
        "{{founder}}, its founder, offers {{v0}} for {{name}}, users and code: {{v1}}% more than a broker would get, because buying it removes a rival.",
        &[
            ("founder", f.name.clone().into()),
            name(),
            shown(),
            ("v1", round(more * 100.0).into()),
        ],
    );
    let choices = vec![
        (
            msg("Sell · {{v0}}", &[shown()]),
            json!({ "t": "acceptSale", "id": p.id, "price": Num(price) }),
        ),
        (msg("Keep it", &[]), json!({ "t": "noop" })),
    ];
    feed(s, "decision", head, body, Some(choices), None);
}
fn sue(s: &mut GameState, i: usize, f: &Founder, at: usize) {
    let day = s.day;
    rival(s, i).sued = Some(day);
    let name = rival(s, i).name.clone();
    let prices = pow(1.025, s.year() - 1_998.0);
    let covered = legal(s);
    let (product, id, revenue) = {
        let p = &s.products[at];
        (p.name.clone(), p.id.clone(), *p.revenue)
    };
    let claim = thousands((revenue * s.rng().range(0.05, 0.15)).max(20_000.0 * prices));
    let demand = thousands(claim * s.rng().range(0.6, 0.8) * (1.0 - 0.2 * covered));
    let fees = thousands((15_000.0 * prices + 0.04 * claim) * (1.0 - 0.4 * covered));
    let suit = Suit {
        id: s.uid("su"),
        rival: name.clone(),
        founder: f.name.clone(),
        prod: product.clone(),
        pid: Some(id),
        claim: Num(claim),
        demand: Num(demand),
        fees: Num(fees),
        filed: day,
        due: Num(*day + 30.0),
        ..Suit::default()
    };
    let answer = |a: &str| json!({ "t": "suit", "id": suit.id, "a": a });
    let choices = vec![
        (
            msg("Settle · {{v0}}", &[("v0", euros(demand).into())]),
            answer("settle"),
        ),
        (
            msg("Defend · {{v0}}", &[("v0", euros(fees).into())]),
            answer("fight"),
        ),
    ];
    let head = msg(
        "{{rival}} is suing you over {{name}}",
        &[("rival", name.into()), ("name", product.clone().into())],
    );
    let body = msg(
        "{{founder}} says {{name}} copies their product and claims {{v0}} in damages (a royalty on its revenue). They'd settle for {{v1}}. Defending costs about {{v2}} in lawyers and takes 6–12 months; courts side with the claimant about half the time, and the loser pays the winner's costs (up to a third of the claim). No answer within 30 days and the court rules against you.",
        &[
            ("founder", f.name.clone().into()),
            ("name", product.into()),
            ("v0", euros(claim).into()),
            ("v1", euros(demand).into()),
            ("v2", euros(fees).into()),
        ],
    );
    s.suits.get_or_insert_default().push(suit);
    feed(s, "decision", head, body, Some(choices), None);
}
