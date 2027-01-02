//! [#414] Launch night: a product presented live. What's chosen and how it goes move the audience; what they remember
//! moves sign-ups, word of mouth, reputation and morale.
use serde::Serialize;

use crate::actions::{Reply, launch};
use crate::crew::is_founder;
use crate::feed::{feed, msg};
use crate::js::{euros, exp, pow, round};
use crate::json::Num;
use crate::market::willing;
use crate::money::{reputation, spend};
use crate::products::quality;
use crate::rivals::mocked;
use crate::state::{FeedMessage, GameState, Product, ProductNight, ProductNightMark};

struct Venue {
    k: &'static str,
    seats: f64,
    /// in 1998 euros
    cost: f64,
    /// how far word of the night travels: the most it adds to the people who hear of the product
    reach: f64,
}
const VENUES: [Venue; 3] = [
    Venue {
        k: "club",
        seats: 60.0,
        cost: 250.0,
        reach: 0.25,
    },
    Venue {
        k: "theatre",
        seats: 500.0,
        cost: 9_000.0,
        reach: 0.4,
    },
    Venue {
        k: "arena",
        seats: 6_000.0,
        cost: 200_000.0,
        reach: 0.6,
    },
];
/// An audience before anything happens, and the most it gets to.
const COLD: f64 = 38.0;
const WILD: f64 = 100.0;
/// What people remember of a night that changes nothing, and what a good moment is worth when nobody made the most of it.
const PLAIN: f64 = 60.0;
const FLAT: f64 = 0.35;
/// Days people talk about it.
const TALK: f64 = 30.0;
/// What a promise adds to what users expect, from when until when, and the new features that keep it.
const PROMISE: f64 = 1.5;
const PROMISE_FROM: f64 = 90.0;
const PROMISE_TO: f64 = 730.0;
const PROMISE_KEPT: usize = 2;

fn say(key: &str) -> Reply {
    Some(msg(key, &[]))
}
fn venue(k: &str) -> Option<&'static Venue> {
    VENUES.iter().find(|v| v.k == k)
}
fn cost(s: &GameState, v: &Venue) -> f64 {
    round((v.cost * pow(1.025, s.year() - 1998.0)) / 10.0) * 10.0
}
/// Who would come: people who know the company, and users of its products.
fn fans(s: &GameState) -> f64 {
    let users = s.products.iter().fold(0.0, |a, p| a + *p.users);
    round(30.0 + 40_000.0 * pow(*s.rep / 100.0, 3.0) + 0.05 * users)
}
/// The people who build a product, by their place.
fn builders(s: &GameState, id: &str) -> Vec<usize> {
    let on = |t: &&crate::state::Team| {
        let mut all = t.alloc.iter();
        all.any(|a| a.target.kind == "product" && a.target.id.as_deref() == Some(id))
    };
    let teams: Vec<_> = s.teams.iter().filter(on).collect();
    let all = s.people.iter().enumerate();
    all.filter(|(_, p)| teams.iter().any(|t| t.members.contains(&p.id)))
        .map(|(i, _)| i)
        .collect()
}
/// The chance that a live demo gets to the end: failures come at a steady rate that grows with the bugs users find and
/// how tired the team is, so the chance of none is exponential (Musa 1975).
fn demo_works(s: &GameState, p: &Product) -> f64 {
    let all = builders(s, &p.id);
    let tired = all.iter().fold(0.0, |a, i| a + *s.people[*i].fatigue);
    let tired = tired / all.len().max(1) as f64 / 100.0;
    let bugs = quality(p).1;
    exp(-(0.05 + 0.1 * bugs * (1.0 + tired))).clamp(0.1, 0.97)
}
/// The chance that it works after a restart.
fn restart_works(odds: f64) -> f64 {
    0.35 + 0.5 * odds
}
/// What the headline does to the audience: the more users asked for it, the more.
fn wow(p: &Product, name: &str) -> f64 {
    let done = || p.features.iter().filter(|f| f.status == "done");
    let most = done().fold(1.0_f64, |a, f| a.max(*f.votes));
    let votes = done().find(|f| f.name == name).map_or(0.0, |f| *f.votes);
    3.0 + 7.0 * votes / most
}
/// What the price does, against the market's.
fn price_felt(p: &Product) -> f64 {
    if p.ads() {
        return 6.0;
    }
    let over = *p.price / p.usual_price() - 1.0;
    if over <= 0.0 {
        (7.0 - 23.0 * over).min(15.0)
    } else {
        (7.0 - 40.0 * over).max(-15.0)
    }
}
/// The rival the audience knows best, that's still around.
fn rival(s: &GameState, p: &Product) -> Option<String> {
    let all = s.rivals.iter().flatten();
    all.filter(|x| x.cat == p.cat && x.gone.is_none())
        .reduce(|a, b| if *b.users > *a.users { b } else { a })
        .map(|x| x.name.clone())
}

#[derive(Serialize)]
struct Place {
    k: &'static str,
    seats: f64,
    comes: f64,
    cost: f64,
    why: Option<FeedMessage>,
}
#[derive(Serialize)]
struct Headline {
    name: String,
    votes: f64,
}
#[derive(Serialize)]
pub struct Plan {
    /// why it can't be held
    why: Option<FeedMessage>,
    places: Vec<Place>,
    headlines: Vec<Headline>,
    /// the chance that a live demo works, and that a restart saves one that didn't
    odds: f64,
    again: f64,
    /// the market's price today; none for a product paid by ads
    usual: Option<f64>,
    rival: Option<String>,
}
/// Why a product can't have its night.
fn block(s: &GameState, p: &Product) -> Reply {
    if s.company.is_none() {
        return say("Register a company first.");
    }
    if p.stage != "beta" || p.frozen.is_some() || p.closing.is_some() {
        return say("Only a product in beta can have a launch night.");
    }
    None
}
/// What a launch night for a product could be.
pub fn plan(s: &GameState, id: &str) -> Option<Plan> {
    let p = s.products.iter().find(|p| p.id == id)?;
    let fans = fans(s);
    let odds = demo_works(s, p);
    let places = VENUES.iter().map(|v| {
        let cost = cost(s, v);
        let short = *s.cash < cost;
        Place {
            k: v.k,
            seats: v.seats,
            comes: fans.min(v.seats),
            cost,
            why: short.then(|| msg("Needs {{v0}}.", &[("v0", euros(cost).into())])),
        }
    });
    let done = p.features.iter().filter(|f| f.status == "done");
    let mut headlines: Vec<_> = done
        .map(|f| Headline {
            name: f.name.clone(),
            votes: *f.votes,
        })
        .collect();
    headlines.sort_by(|a, b| b.votes.total_cmp(&a.votes));
    headlines.truncate(3);
    Some(Plan {
        why: block(s, p),
        places: places.collect(),
        headlines,
        odds,
        again: restart_works(odds),
        usual: (!p.ads()).then(|| round(p.usual_price() * 100.0) / 100.0),
        rival: rival(s, p),
    })
}

/// Something happens in front of people: how they feel now, and the best they've felt. The closer to the top, the less a
/// good moment adds, and less again when nobody made the most of it.
pub fn stir(mood: &mut Num, peak: &mut Num, d: f64, flat: bool) {
    let room = (WILD + 6.0 - **mood) / (WILD - COLD);
    let d = match d > 0.0 {
        true => d * room * if flat { FLAT } else { 1.0 },
        false => d,
    };
    *mood = Num((**mood + d).clamp(4.0, WILD));
    *peak = Num(peak.max(**mood));
}
/// What people remember: the best moment and the last one (Kahneman et al. 1993).
pub fn remembered(peak: f64, last: f64) -> f64 {
    round((peak + last) / 2.0)
}
impl ProductNight {
    /// Something happens on stage. The closer they are to going wild, the less a good moment adds.
    fn felt(&mut self, k: &str, d: f64) {
        let flat = self.open.as_deref() == Some("") || self.crash.as_deref() == Some("");
        stir(&mut self.mood, &mut self.peak, d, flat);
        self.marks.push(ProductNightMark {
            k: k.to_owned(),
            v: Num(round(*self.mood * 10.0) / 10.0),
        });
    }
}
fn open_at(s: &GameState, id: &str) -> Option<usize> {
    let open = |p: &Product| p.id == id && p.night.as_ref().is_some_and(|n| n.at != "done");
    s.products.iter().position(open)
}
/// On stage: the hall is paid, and whether the demo works is settled, so that loading the game again changes nothing.
pub fn begin(
    s: &mut GameState,
    id: &str,
    place: &str,
    headline: &str,
    demo: &str,
    price: Option<f64>,
) -> Reply {
    let Some(at) = s.products.iter().position(|p| p.id == id) else {
        return say("No such product");
    };
    if s.products[at]
        .night
        .as_ref()
        .is_some_and(|n| n.at != "done")
    {
        return None;
    }
    let why = block(s, &s.products[at]);
    if why.is_some() {
        return why;
    }
    let v = venue(place)?;
    let done = |f: &crate::state::Feature| f.status == "done" && f.name == headline;
    if !s.products[at].features.iter().any(done) {
        return say("Pick a finished feature to present.");
    }
    let pays = cost(s, v);
    if *s.cash < pays {
        return Some(msg("Needs {{v0}}.", &[("v0", euros(pays).into())]));
    }
    let comes = fans(s).min(v.seats);
    let odds = demo_works(s, &s.products[at]);
    let name = s.products[at].name.clone();
    spend(
        s,
        "Products|Launch events",
        pays,
        format!("Launch night: {name}"),
        false,
    );
    if let Some(to) = price {
        let p = &mut s.products[at];
        if !p.ads() {
            p.set_price(to, false);
        }
    }
    let works = s.rng().chance(odds);
    let again = s.rng().chance(restart_works(odds));
    let empty = 1.0 - comes / v.seats;
    let mut night = ProductNight {
        day: s.day,
        at: "open".into(),
        venue: v.k.into(),
        seats: Num(v.seats),
        came: Num(comes),
        cost: Num(pays),
        feature: headline.into(),
        demo: match demo {
            "live" | "video" => demo.into(),
            _ => "none".into(),
        },
        works,
        again,
        rival: rival(s, &s.products[at]),
        mood: Num(COLD),
        peak: Num(COLD),
        ..Default::default()
    };
    night.felt("walk", 8.0 - 20.0 * empty);
    s.products[at].night = Some(night);
    None
}
/// The next choice on stage. "skip" chooses nothing, here and in what's left.
pub fn step(s: &mut GameState, id: &str, k: &str) -> Reply {
    let at = open_at(s, id)?;
    if k == "skip" {
        while open_at(s, id).is_some() {
            beat(s, at, "");
        }
    } else {
        beat(s, at, k);
    }
    None
}
fn beat(s: &mut GameState, at: usize, k: &str) {
    let p = &s.products[at];
    let (head, price) = (p.night.as_ref().map(|n| wow(p, &n.feature)), price_felt(p));
    let Some(n) = &mut s.products[at].night else {
        return;
    };
    let reveal = |n: &mut ProductNight| {
        n.felt("price", price);
        n.at = "close".into();
    };
    match n.at.as_str() {
        "open" => {
            n.open = Some(k.into());
            match k {
                "story" => n.felt("story", 6.0),
                "numbers" => n.felt("numbers", 4.0),
                "rival" if n.rival.is_some() => n.felt("rival", 9.0),
                _ => {}
            }
            n.felt("feature", head.unwrap_or(0.0));
            match (n.demo.as_str(), n.works) {
                ("live", true) => n.felt("works", 20.0),
                ("live", false) => {
                    n.felt("crash", -30.0);
                    n.at = "crash".into();
                    return;
                }
                ("video", _) => n.felt("video", 1.0),
                _ => n.felt("nodemo", -9.0),
            }
            reveal(n);
        }
        "crash" => {
            n.crash = Some(k.into());
            match k {
                "joke" => {
                    n.felt("joke", 8.0);
                    if n.again {
                        n.felt("saved", 34.0);
                    } else {
                        n.felt("again", -12.0);
                    }
                }
                "blame" => n.felt("blame", -7.0),
                _ => n.felt("tape", 7.0),
            }
            reveal(n);
        }
        "close" => {
            n.close = Some(k.into());
            match k {
                "more" => n.felt("more", 12.0),
                "team" => n.felt("team", 7.0),
                "buy" => n.felt("buy", 3.0),
                _ => {}
            }
            finish(s, at);
        }
        _ => {}
    }
}
/// The lights go on: what the night leaves, and the product is live.
fn finish(s: &mut GameState, at: usize) {
    let p = &s.products[at];
    let paid = if p.ads() {
        1.0
    } else {
        willing(*p.price / p.usual_price(), p.category().b2b)
    };
    let Some(n) = &mut s.products[at].night else {
        return;
    };
    let score = remembered(*n.peak, *n.mood);
    let q = ((score - PLAIN) / (WILD - PLAIN)).max(-1.0);
    let reach = venue(&n.venue).map_or(0.0, |v| v.reach) * (*n.came / n.seats.max(1.0));
    let buy = if n.close.as_deref() == Some("buy") {
        1.2
    } else {
        1.0
    };
    let signed = round(*n.came * 0.35 * pow((score - 30.0).max(0.0) / 70.0, 2.0) * paid * buy);
    n.at = "done".into();
    n.score = Some(Num(score));
    n.signups = Some(Num(signed));
    n.boost = Some(Num(q * reach));
    let n = n.clone();
    let (id, name) = (s.products[at].id.clone(), s.products[at].name.clone());
    let _ = launch(s, &id);
    let p = &mut s.products[at];
    *p.users += signed;
    if let Some(r) = p.press.as_mut().filter(|r| *r.boost > 0.0) {
        *r.boost *= 1.0 + 0.3 * q;
    }
    reputation(s, 3.0 * q, format!("The launch night of {name}"));
    let crashed = n.crash.is_some() && !(n.crash.as_deref() == Some("joke") && n.again);
    if n.close.as_deref() == Some("team") {
        for p in s.people.iter_mut().filter(|p| !is_founder(p)) {
            p.morale = Num((*p.morale + 3.0).min(100.0));
        }
    }
    if crashed {
        for i in builders(s, &id) {
            let p = &mut s.people[i];
            if !is_founder(p) {
                p.morale = Num((*p.morale - 2.0).max(0.0));
            }
        }
    }
    let kind = if score >= 65.0 {
        "good"
    } else if score < 50.0 {
        "bad"
    } else {
        ""
    };
    let head = msg("The launch night of {{name}}", &[("name", name.into())]);
    let body = msg(
        "{{came}} people came, and {{signups}} signed up on the night. They remember it as {{score}} out of 100: their best moment and the last one.",
        &[
            ("came", (*n.came).into()),
            ("signups", signed.into()),
            ("score", score.into()),
        ],
    );
    feed(s, kind, head, body, None, None);
    if let (Some("rival"), Some(x)) = (n.open.as_deref(), &n.rival) {
        mocked(s, x, at);
    }
}
/// A night left halfway ends by itself before the next day.
pub fn overnight(s: &mut GameState) {
    for at in 0..s.products.len() {
        while s.products[at]
            .night
            .as_ref()
            .is_some_and(|n| n.at != "done")
        {
            if s.products[at].stage == "beta" {
                beat(s, at, "");
            } else if let Some(n) = &mut s.products[at].night {
                n.at = "done".into();
            }
        }
    }
}
/// What people saying it to each other does to new users, from the night on.
pub fn talk(day: f64, p: &Product) -> f64 {
    let n = p.night.as_ref().and_then(|n| Some((n, n.boost?)));
    n.map_or(1.0, |(n, b)| {
        1.0 + *b * (1.0 - (day - *n.day) / TALK).clamp(0.0, 1.0)
    })
}
/// What a promise made on stage and not kept adds to what users expect: a product is judged against its promises
/// (Oliver 1980).
pub fn promised(day: f64, p: &Product) -> f64 {
    let n = p
        .night
        .as_ref()
        .filter(|n| n.close.as_deref() == Some("more"));
    let Some(n) = n else { return 0.0 };
    let age = day - *n.day;
    let new = |f: &&crate::state::Feature| f.shipped.is_some_and(|d| *d > *n.day);
    if !(PROMISE_FROM..PROMISE_TO).contains(&age)
        || p.features.iter().filter(new).count() >= PROMISE_KEPT
    {
        return 0.0;
    }
    PROMISE
}
