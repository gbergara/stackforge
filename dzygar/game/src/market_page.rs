//! Market research: every market open today, how each may grow, and the stack that suits a kind of product.
use serde::Serialize;

use crate::feed::msg;
use crate::market::{category, hype_at, years};
use crate::research::is_done;
use crate::rivals::openings;
use crate::stack::GROUPS;
use crate::state::{FeedMessage, GameState, Person};
use crate::tables::{StackOption, tables};

/// How far ahead the outlook goes, in years.
const AHEAD: u32 = 6;

#[derive(Serialize)]
struct Open {
    cat: &'static str,
    size: f64,
    momentum: f64,
    rivals: usize,
    guessed: bool,
    share: f64,
    users: f64,
    rev: f64,
    model: &'static str,
}
#[derive(Serialize)]
pub struct Page {
    /// 0 without a marketer, 1 with one, 2 with a manager who advises; and their name
    tier: usize,
    who: Option<String>,
    markets: Vec<Open>,
}
/// Any marketer reads the market; a manager, level 4 or up, advises too.
fn reader(s: &GameState) -> (usize, Option<&Person>) {
    let rank = |p: &Person| if p.track == "mgr" { *p.level } else { 0.0 };
    let all = s.people.iter().filter(|p| p.role == "marketer");
    let best = all.reduce(|a, b| if rank(b) > rank(a) { b } else { a });
    let tier = best.map_or(0, |p| if rank(p) >= 4.0 { 2 } else { 1 });
    (tier, best)
}
pub fn page(s: &GameState) -> Page {
    let (tier, who) = reader(s);
    let markets = openings(s).into_iter().map(|o| Open {
        cat: &o.cat.id,
        size: o.size,
        momentum: o.momentum,
        rivals: o.rivals,
        guessed: o.guessed,
        share: o.share,
        users: o.users,
        rev: o.rev,
        model: o.model,
    });
    Page {
        tier,
        who: who.map(|p| p.name.clone()),
        markets: markets.collect(),
    }
}

#[derive(Serialize)]
struct Point {
    t: f64,
    fc: f64,
    lo: f64,
    hi: f64,
}
#[derive(Serialize)]
pub struct Outlook {
    pts: Vec<Point>,
    skill: f64,
    who: Option<String>,
}
/// [M104] How big a market may be, every half year. A forecast's error grows with how far it looks (Makridakis et al., the
/// M-competitions) and shrinks with the marketer's skill; it's the same all year for a market.
pub fn outlook(s: &GameState, cat: &str) -> Outlook {
    let c = category(cat);
    let all = s.people.iter().filter(|p| p.role == "marketer");
    let best = all.reduce(|a, b| if *b.sk[3] > *a.sk[3] { b } else { a });
    let skill = best.map_or(20.0, |p| *p.sk[3]);
    let now = years(s);
    let manager = if reader(s).0 == 2 { 0.8 } else { 1.0 };
    let error = 0.12 * (1.2 - skill / 100.0) * manager;
    let key = format!("{}|{cat}|{}", crate::js::text(*s.seed), now.floor());
    let bias = (f64::from(crate::rng::fnv(&key)) / 4_294_967_296.0 - 0.5) * 2.4;
    let pts = (0..=AHEAD * 2).map(|k| {
        let t = now + f64::from(k) / 2.0;
        let e = error * (f64::from(k) / 2.0);
        let real = if c.from <= t {
            c.size * hype_at(c, t)
        } else {
            0.0
        };
        let fc = real * (1.0 + bias * e);
        Point {
            t,
            fc,
            lo: (fc * (1.0 - 1.28 * e)).max(0.0),
            hi: fc * (1.0 + 1.28 * e),
        }
    });
    Outlook {
        pts: pts.collect(),
        skill,
        who: best.map(|p| p.name.clone()),
    }
}

#[derive(Serialize)]
pub struct Pick {
    g: &'static str,
    v: &'static str,
    why: Vec<FeedMessage>,
}
/// [M104] What the engineers would pick for each part of a product: how fast, reliable and quick it is, how easy to hire
/// for and to run, what the team knows and has studied, and how new it is.
pub fn stack_for(s: &GameState, cat: &str, team: Option<&str>) -> Vec<Pick> {
    let (c, now) = (category(cat), years(s));
    let team = team.and_then(|id| s.teams.iter().find(|t| t.id == id));
    let here = |p: &&Person| team.is_none_or(|t| t.members.contains(&p.id));
    let crew: Vec<&Person> = s.people.iter().filter(here).collect();
    let mut all: Vec<Pick> = Vec::new();
    let mut server = true;
    for g in GROUPS {
        let fits = |o: &&StackOption| match g {
            _ if c.group == g => c.any.contains(&o.v),
            // web products need no installed client, and a server
            "client" => o.v == "none",
            "backend" => o.v != "none" || matches!(cat, "desktop" | "mobile" | "game"),
            // [#391] no server, no database: local files
            "db" => (o.v == "none") != server,
            _ => true,
        };
        let open = tables().stacks.iter().filter(|o| o.g == g && o.yr <= now);
        let scored = open.filter(fits).map(|o| {
            let knows = !o.skill.is_empty() && crew.iter().any(|p| p.techs.contains(&o.skill));
            let studied = is_done(s, &format!("{g}:{}", o.v));
            let edge = !studied && o.v != "none" && now - o.yr < 3.0;
            let when = |yes: bool, v: f64| if yes { v } else { 0.0 };
            let score = 0.35 * o.sp + 0.2 * o.rl + 0.15 * o.pf + 0.15 * o.pool - 0.5 * o.cost
                + when(knows, 2.0)
                + when(studied, 1.5)
                - when(edge, 1.5);
            let why = [
                (knows, msg("your team knows it", &[])),
                (studied, msg("researched", &[])),
                (edge, msg("bleeding edge", &[])),
                (o.sp >= 8.0, msg("fast to build", &[])),
                (o.rl >= 8.0, msg("reliable", &[])),
                (o.pool >= 8.0, msg("easy to hire for", &[])),
                (o.cost >= 4.0, msg("costly to run", &[])),
            ];
            (score, o, why)
        });
        let best = scored.reduce(|a, b| if b.0 > a.0 { b } else { a });
        let Some((_, o, why)) = best else { continue };
        if g == "backend" {
            server = o.v != "none";
        }
        let mut why: Vec<FeedMessage> = why.into_iter().filter(|x| x.0).map(|x| x.1).collect();
        if why.is_empty() {
            why.push(msg(&o.note, &[]));
        }
        all.push(Pick { g, v: &o.v, why });
    }
    all
}
