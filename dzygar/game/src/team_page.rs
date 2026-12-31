//! What the Team screen shows of each team: who leads it, who it is missing, what it asks for and why nobody has posted
//! it yet; and the team a new hire would join.
use serde::Serialize;

use crate::crew::Crew;
use crate::ids::places;
use crate::leadership::{asked_for, lead_of, managers_of, on_hold};
use crate::needs::{Needs, new_team, team_for};
use crate::personnel::duplicates;
use crate::split::{
    Places, all_products, back_office, builds_only, mobile_only, most_products, no_mobile,
    projects, spread_thin, switch_keep, tuned_by,
};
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
    /// finance, people or legal only: it serves the whole company
    back: bool,
    /// it covers every live product, or only builds
    all: bool,
    builds: bool,
    /// the most products it can take; no limit when it covers them all
    most: Option<usize>,
    /// projects at once, and the time they leave to engineers and to support and sales
    projects: usize,
    keeps: [f64; 2],
    /// what coordination leaves of its members' time
    overhead: f64,
    /// why it is spread thin
    thin: Option<FeedMessage>,
    /// it only does mobile work, and its products with none to do
    mobile: bool,
    #[serde(rename = "noMobile")]
    no_mobile: Vec<String>,
    /// who re-tunes how it splits its time
    tuned: FeedMessage,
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
    let crew = Crew::new(s);
    let work = Places::new(s);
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
                let team = &s.teams[t];
                let n = projects(team.alloc.iter().map(|a| (&a.target, *a.share)));
                let first = crew.members(team).first().copied();
                TeamState {
                    id: team.id.clone(),
                    lead: managers.first().map(|m| m.id.clone()),
                    managers,
                    needs,
                    back: back_office(team),
                    all: all_products(team),
                    builds: builds_only(s, &crew, team),
                    most: most_products(team),
                    projects: n,
                    keeps: [switch_keep(n, "eng"), switch_keep(n, "support")],
                    overhead: first.map_or(1.0, |i| crew.overhead(s, i)),
                    thin: spread_thin(s, &work, team),
                    mobile: mobile_only(s, &crew, team),
                    no_mobile: no_mobile(s, &work, team),
                    tuned: tuned_by(s, &crew, team),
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
