//! What the Team screen shows of each team: who leads it, who it is missing, what it asks for and why nobody has posted
//! it yet; and the team a new hire would join.
use serde::Serialize;

use crate::ids::places;
use crate::leadership::{asked_for, lead_of, managers_of, on_hold};
use crate::needs::{Needs, new_team, team_for};
use crate::personnel::duplicates;
use crate::state::{FeedMessage, GameState};

#[derive(Serialize)]
pub struct Teams {
    teams: Vec<TeamState>,
    /// what they still ask for once the open posts are counted, the most urgent first
    asks: Vec<TeamAsk>,
    /// open posts that repeat another one
    duplicates: Vec<String>,
}
#[derive(Serialize)]
struct TeamState {
    id: String,
    lead: Option<String>,
    managers: Vec<TeamManager>,
    needs: Vec<TeamNeed>,
}
#[derive(Serialize)]
struct TeamManager {
    id: String,
    share: f64,
}
#[derive(Serialize)]
struct TeamNeed {
    role: String,
    n: f64,
    why: FeedMessage,
}
#[derive(Serialize)]
struct TeamAsk {
    team: String,
    role: String,
    n: f64,
    why: FeedMessage,
    /// why the team's lead doesn't post it; nothing when they will
    hold: Option<FeedMessage>,
}

pub fn teams(s: &mut GameState) -> Teams {
    let asked = asked_for(s);
    let mut needs = Needs::new(s);
    let missing: Vec<Vec<TeamNeed>> = (0..s.teams.len())
        .map(|t| {
            let all = needs.of(s, t).into_iter();
            all.map(|x| TeamNeed {
                role: x.role,
                n: x.n.unwrap_or(1.0),
                why: x.why,
            })
            .collect()
        })
        .collect();
    let at = places(&s.people);
    let lead = |t: usize| lead_of(s, &at, &s.teams[t]);
    let managers = |t: usize| {
        let all = managers_of(s, &at, &s.teams[t]);
        all.into_iter()
            .map(|(p, share)| TeamManager {
                id: p.id.clone(),
                share,
            })
            .collect::<Vec<_>>()
    };
    Teams {
        teams: missing
            .into_iter()
            .enumerate()
            .map(|(t, needs)| {
                let managers = managers(t);
                TeamState {
                    id: s.teams[t].id.clone(),
                    lead: managers.first().map(|m| m.id.clone()),
                    managers,
                    needs,
                }
            })
            .collect(),
        asks: asked
            .into_iter()
            .map(|x| TeamAsk {
                team: s.teams[x.team].id.clone(),
                hold: on_hold(s, &x, lead(x.team)),
                role: x.role,
                n: x.n,
                why: x.why,
            })
            .collect(),
        duplicates: duplicates(s),
    }
}

/// Where someone hired for a role would work.
#[derive(Serialize)]
pub struct Place {
    /// the team that fits best; empty when there are no teams
    team: String,
    /// a team to create first, when they would have nowhere to work
    create: Option<Create>,
}
#[derive(Serialize)]
struct Create {
    name: String,
    duties: [&'static str; 1],
    pid: Option<String>,
    why: FeedMessage,
}
pub fn place_for(s: &mut GameState, role: &str, product: Option<&str>, clients: bool) -> Place {
    Place {
        team: team_for(s, role, product, clients),
        create: new_team(s, role, product, clients).map(|t| Create {
            name: t.name,
            duties: [t.duty],
            pid: t.product,
            why: t.why,
        }),
    }
}
