//! What the screens ask about the game: answers for them to show, worked out by the same rules that play it. Asking
//! changes nothing. The other side is `src/engine/ask.ts`.
use serde::{Deserialize, Serialize};

use crate::funding::funding;
use crate::state::GameState;
use crate::{privacy, reliability};

#[derive(Deserialize)]
#[serde(tag = "q", rename_all = "camelCase")]
enum Question {
    /// investors: the next round, its odds and the advice on it
    Funding,
    /// how reliable and how safe every product is
    Reliability,
    /// the data protection law of the day
    Privacy,
}

fn json(x: &impl Serialize) -> Result<Vec<u8>, &'static str> {
    serde_json::to_vec(x).map_err(|_| "game.badAnswer")
}
/// The answer to a question, both in JSON.
pub fn answer(s: &GameState, question: &[u8]) -> Result<Vec<u8>, &'static str> {
    match serde_json::from_slice(question).map_err(|_| "game.badQuestion")? {
        Question::Funding => json(&funding(s)),
        Question::Reliability => json(&reliability::reports(s)),
        Question::Privacy => json(&privacy::shown(s)),
    }
}
