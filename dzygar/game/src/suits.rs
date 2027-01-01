//! Lawsuits from rivals: deadlines and verdicts.
use serde::Serialize;

use crate::actions::Reply;
use crate::feed::{feed, msg};
use crate::hr::legal;
use crate::js::{euros, round};
use crate::json::Num;
use crate::money::{earn, spend};
use crate::payreview::close_questions;
use crate::state::{GameState, Suit};

const COURT: &str = "Professional services|Court costs";
const SETTLEMENTS: &str = "Professional services|IP settlements";

/// What the winner gets back: their costs, up to a third of the claim (Spain's LEC, art. 394).
fn awarded(x: &Suit) -> f64 {
    x.fees.min(round(*x.claim / 3.0))
}
/// Every euro a case has cost, as the books have it, and what the other side paid of your costs.
#[derive(Serialize)]
pub struct Bill {
    fees: f64,
    settlement: f64,
    damages: f64,
    costs: f64,
    awarded: f64,
    total: f64,
}
pub fn bill(s: &GameState, id: &str) -> Option<Bill> {
    let x = s.suits.iter().flatten().find(|x| x.id == id)?;
    let when = |on: bool, v: f64| if on { v } else { 0.0 };
    let ended = x.outcome.as_deref();
    let lost = matches!(ended, Some("lost" | "default"));
    let mut b = Bill {
        fees: when(x.ends.is_some(), *x.fees),
        settlement: when(ended == Some("settled"), *x.demand),
        damages: when(lost, *x.claim),
        costs: when(lost, awarded(x)),
        awarded: when(ended == Some("won"), awarded(x)),
        total: 0.0,
    };
    b.total = b.fees + b.settlement + b.damages + b.costs - b.awarded;
    Some(b)
}
pub fn suits(s: &mut GameState) {
    for i in 0..s.suits.as_ref().map_or(0, Vec::len) {
        let day = s.day;
        let Some(x) = s
            .suits
            .as_mut()
            .map(|all| &mut all[i])
            .filter(|x| x.done.is_none())
        else {
            continue;
        };
        let unanswered = x.ends.is_none() && *day >= *x.due;
        if !unanswered && x.ends.is_none_or(|d| *day < *d) {
            continue;
        }
        x.done = Some(day);
        let claim = *x.claim;
        let costs = awarded(x);
        let name = x.rival.clone();
        let outcome = if unanswered {
            "default"
        } else if s.rng().chance(0.5) {
            "lost"
        } else {
            "won"
        };
        if let Some(all) = &mut s.suits {
            all[i].outcome = Some(outcome.into());
        }
        let rival = || ("rival", name.clone().into());
        let (kind, title, body) = match outcome {
            "won" => {
                earn(
                    s,
                    "Other income|Costs awarded",
                    costs,
                    &format!("Costs from {name}"),
                );
                (
                    "good",
                    msg("You won the case against {{rival}}", &[rival()]),
                    msg(
                        "The court dismissed the claim, and {{rival}} pays {{v0}} of your costs.",
                        &[rival(), ("v0", euros(costs).into())],
                    ),
                )
            }
            "lost" => {
                spend(
                    s,
                    SETTLEMENTS,
                    claim + costs,
                    format!("Damages and costs to {name}"),
                    false,
                );
                (
                    "bad",
                    msg("You lost the case against {{rival}}", &[rival()]),
                    msg(
                        "The court found for them: {{v0}} in damages and {{v1}} of their costs.",
                        &[("v0", euros(claim).into()), ("v1", euros(costs).into())],
                    ),
                )
            }
            _ => {
                spend(
                    s,
                    SETTLEMENTS,
                    claim + costs,
                    format!("Judgement in default for {name}"),
                    false,
                );
                (
                    "bad",
                    msg("You lost {{rival}}'s case by default", &[rival()]),
                    msg(
                        "Nobody answered the claim, so the court found for them: {{v0}} in damages and costs.",
                        &[("v0", euros(claim + costs).into())],
                    ),
                )
            }
        };
        feed(s, kind, title, body, None, None);
    }
}

/// Settles a case, or defends it in court.
pub fn answer(s: &mut GameState, id: &str, settle: bool) -> Reply {
    let day = s.day;
    let open = |x: &&mut Suit| x.id == id && x.done.is_none() && x.ends.is_none();
    let x = s.suits.iter_mut().flatten().find(open)?;
    let (rival, demand, fees) = (x.rival.clone(), *x.demand, *x.fees);
    if settle {
        x.done = Some(day);
        x.outcome = Some("settled".into());
        let why = format!("Settlement with {rival}");
        spend(s, SETTLEMENTS, demand, why, false);
        return Some(msg(
            "You settled with {{rival}} for {{v0}}. The case is closed.",
            &[("rival", rival.into()), ("v0", euros(demand).into())],
        ));
    }
    let why = format!("Defending the case brought by {rival}");
    spend(s, COURT, fees, why, false);
    let ends = *day + s.rng().int(180.0, 365.0);
    if let Some(x) = s.suits.iter_mut().flatten().find(|x| x.id == id) {
        x.ends = Some(Num(ends));
    }
    Some(msg(
        "Your lawyers are defending the case. A verdict is expected in 6–12 months.",
        &[],
    ))
}
/// Someone who worked without a contract says the code is theirs: pay them, or go to court.
pub fn code_claim(s: &mut GameState, name: &str, amount: f64, fight: bool) -> Reply {
    close_questions(s, |a| a["t"] == "ipClaim" && a["name"] == name);
    if !fight {
        let why = format!("IP assignment from {name}");
        spend(s, SETTLEMENTS, amount, why, false);
        return Some(msg(
            "{{name}} signs the code over to you for {{amt}}.",
            &[("name", name.into()), ("amt", euros(amount).into())],
        ));
    }
    let (fees, win) = (round(amount * 0.5), 0.45 + 0.3 * legal(s));
    spend(s, COURT, fees, format!("IP case against {name}"), false);
    let costs = ("fees", euros(fees).into());
    if s.rng().chance(win) {
        return Some(msg(
            "You won: the court found the work was done for you. Legal costs {{fees}}.",
            &[costs],
        ));
    }
    let why = format!("IP case lost to {name}");
    spend(s, SETTLEMENTS, amount * 2.0, why, false);
    Some(msg(
        "You lost: you pay {{v0}} for the rights, plus {{fees}} in legal costs.",
        &[("v0", euros(amount * 2.0).into()), costs],
    ))
}
