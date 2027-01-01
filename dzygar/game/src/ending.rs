//! The end of your story: looking for a buyer, stepping down, and what you leave behind.
use crate::actions::Reply;
use crate::board::vote;
use crate::feed::{Value, feed, msg};
use crate::js::{euros, pow, round};
use crate::json::Num;
use crate::own_life::car_worth;
use crate::ranking::{company_value, my_share};
use crate::state::{Ending, GameState};

fn say(key: &str) -> Reply {
    Some(msg(key, &[]))
}
pub fn look_for_buyers(s: &mut GameState) -> Reply {
    if s.company.is_none() {
        return say("Register a company first.");
    }
    if s.ended.is_some() {
        return None;
    }
    let looking = s.sale_co_at.is_some_and(|d| *d != 0.0);
    if s.sale_co.is_some() || looking {
        return say("A banker is already looking for buyers.");
    }
    if company_value(s) <= 0.0 {
        return say("Nobody buys a company without revenue.");
    }
    let wait = s.rng().int(90.0, 180.0);
    s.sale_co_at = Some(Num(*s.day + wait));
    say("A banker is looking for buyers for the whole company. Expect an offer in 3–6 months.")
}

/// What's in the accounts you opened besides your main one.
pub fn others(s: &GameState) -> f64 {
    s.paccts.iter().flatten().fold(0.0, |a, x| a + *x.bal)
}
/// What you own of the home you live in, and of those you let.
pub fn own_equity(s: &GameState) -> f64 {
    let owed = s.home.loan.as_ref().map_or(0.0, |l| *l.bal);
    if s.home.own {
        round(*s.home.value - owed)
    } else {
        0.0
    }
}
pub fn lets_equity(s: &GameState) -> f64 {
    s.props.iter().flatten().fold(0.0, |a, p| {
        a + *p.value - p.loan.as_ref().map_or(0.0, |l| *l.bal)
    })
}
/// Your accounts, your homes and your car.
pub fn private_worth(s: &GameState) -> f64 {
    *s.savings + others(s) + own_equity(s) + car_worth(s) + lets_equity(s)
}
pub fn first_year(s: &GameState) -> f64 {
    crate::js::Date::new(&s.start, 0.0).map_or(1996.0, |d| d.year() as f64)
}
/// Money of today in the euros of the year you started.
pub fn legacy_score(s: &GameState, all: f64) -> f64 {
    round(all / pow(1.025, s.year() - first_year(s)))
}
/// The ways to end your story that are open now.
pub fn endings(s: &GameState) -> Vec<&'static str> {
    if s.ended.is_some() {
        return Vec::new();
    }
    let top = s.world.as_ref().is_some_and(|w| *w.at1_best >= 360.0);
    let all = [
        ("ipo", s.stock.is_some()),
        ("top", top),
        ("sale", s.sale_co.is_some()),
        ("retire", true),
    ];
    all.into_iter().filter(|x| x.1).map(|x| x.0).collect()
}
pub fn end(s: &mut GameState, kind: &str) -> Reply {
    if !endings(s).contains(&kind) {
        return None;
    }
    let name = match kind {
        "ipo" => "Step down after the IPO",
        "top" => "Retire at the top",
        "sale" => "Sell the company",
        _ => "Retire",
    };
    let mut price = None;
    if kind == "sale" {
        if let Some(b) = s.board.clone() {
            let (yes, no) = vote(s, &b, *b.conf / 100.0 + 0.3);
            if yes < no {
                return Some(msg(
                    "The board voted {{v0}}–{{v1}} against selling the company.",
                    &[("v0", no.into()), ("v1", yes.into())],
                ));
            }
        }
        price = s.sale_co.take().map(|o| o.price);
        *s.savings += round(price.map_or(0.0, |p| *p) * my_share(s));
    }
    let stake = if kind == "sale" {
        0.0
    } else {
        my_share(s) * company_value(s)
    };
    let worth = private_worth(s);
    let (from, score) = (first_year(s), legacy_score(s, worth + stake));
    s.ended = Some(Ending {
        k: kind.into(),
        day: s.day,
        score: Num(score),
        worth: Num(round(worth)),
        stake: Num(round(stake)),
        price,
    });
    let what = || -> (&str, Value) { ("v0", msg(name, &[]).into()) };
    let body = msg(
        "Your legacy score is {{v0}} in {{y}} euros. You can keep playing: Ranking → Your legacy shows your story.",
        &[("v0", euros(score).into()), ("y", from.into())],
    );
    feed(
        s,
        "good",
        msg("The end: {{v0}}", &[what()]),
        body,
        None,
        None,
    );
    Some(msg("Your story ends here: {{v0}}.", &[what()]))
}
