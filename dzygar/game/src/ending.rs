//! The end of your story: looking for a buyer, stepping down, and what you leave behind (`src/engine/ending.ts`).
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

/// Your accounts, your homes and your car.
fn private_worth(s: &GameState) -> f64 {
    let others = s.paccts.iter().flatten().fold(0.0, |a, x| a + *x.bal);
    let owed = s.home.loan.as_ref().map_or(0.0, |l| *l.bal);
    let home = if s.home.own {
        round(*s.home.value - owed)
    } else {
        0.0
    };
    let lets = s.props.iter().flatten();
    let lets = lets.fold(0.0, |a, p| {
        a + *p.value - p.loan.as_ref().map_or(0.0, |l| *l.bal)
    });
    *s.savings + others + home + car_worth(s) + lets
}
pub fn end(s: &mut GameState, kind: &str) -> Reply {
    if s.ended.is_some() {
        return None;
    }
    let top = s.world.as_ref().map(|w| w.at1_best);
    let name = match kind {
        "ipo" if s.stock.is_some() => "Step down after the IPO",
        "top" if top.is_some_and(|d| *d >= 360.0) => "Retire at the top",
        "sale" if s.sale_co.is_some() => "Sell the company",
        "retire" => "Retire",
        _ => return None,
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
    let from = crate::js::Date::new(&s.start, 0.0).map_or(1996.0, |d| d.year() as f64);
    let score = round((worth + stake) / pow(1.025, s.year() - from));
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
