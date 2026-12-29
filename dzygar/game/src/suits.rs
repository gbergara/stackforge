//! Lawsuits from rivals: deadlines and verdicts (`suitsTick` in `src/engine/founders.ts`).
use crate::feed::{feed, msg};
use crate::js::{euros, round};
use crate::money::{earn, spend};
use crate::state::GameState;

const SETTLEMENTS: &str = "Professional services|IP settlements";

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
        // what the winner gets back is capped at a third of the claim
        let costs = x.fees.min(round(claim / 3.0));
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
