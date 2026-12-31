//! [#173] Who could work on moving a product to another technology: what they can do of it, and how joining a team on the
//! product would change their time.
use serde::Serialize;

use crate::crew::{Crew, is_c_level, pace_on};
use crate::split::{Places, Projects, covers, shares};
use crate::state::{ActivityTarget, GameState, Task, Team};
use crate::work::Day;

#[derive(Serialize)]
struct Part {
    target: ActivityTarget,
    share: f64,
}
#[derive(Serialize)]
struct Mover {
    person: String,
    /// the tasks they can do
    tasks: Vec<String>,
    from: Option<String>,
    team: String,
    before: Vec<Part>,
    after: Vec<Part>,
}
#[derive(Serialize)]
pub struct Movers {
    /// what is left to do: tests wait until the rest is done
    tasks: Vec<String>,
    /// the teams that build this product
    teams: Vec<String>,
    options: Vec<Mover>,
}

/// How someone's time would be split in a team, or without one.
fn split_in(s: &mut GameState, i: usize, team: Option<Team>) -> Vec<(ActivityTarget, f64)> {
    let all = std::mem::replace(&mut s.teams, team.into_iter().collect());
    let (crew, at) = (Crew::new(s), Places::new(s));
    let out = shares(s, &crew, &at, &mut Projects::default(), i);
    s.teams = all;
    out
}
/// Changes notes in the game (who does what this week): ask with a copy.
pub fn movers(s: &mut GameState, id: &str) -> Option<Movers> {
    let at = s.products.iter().position(|p| p.id == id)?;
    let moving = s.products[at].mig.iter().flat_map(|m| &m.tasks);
    let mut tasks: Vec<Task> = moving.filter(|t| *t.done < *t.total).cloned().collect();
    if tasks.iter().any(|t| t.kind != "QA") {
        tasks.retain(|t| t.kind != "QA");
    }
    let on = |t: &ActivityTarget| t.kind == "product" && t.id.as_deref() == Some(id);
    let builds =
        |t: &&Team| covers(t, "build") && t.alloc.iter().any(|a| *a.share > 0.0 && on(&a.target));
    let teams: Vec<Team> = s.teams.iter().filter(builds).cloned().collect();
    let mut day = Day::new(s, Crew::new(s), Places::new(s));
    let mut options = Vec::new();
    for i in 0..s.people.len() {
        if is_c_level(&s.people[i]) {
            continue;
        }
        let mut can: Vec<&Task> = Vec::new();
        for t in &tasks {
            let role = day.crew.role(i);
            let data = t.db == Some(true);
            let theirs =
                pace_on(&s.people[i], role, &t.kind) > 0.0 || (data && s.people[i].role == "dba");
            let skill = if data {
                s.people[i].db.map_or(0.0, |v| v.0)
            } else {
                day.crew.task_fit(s, i, &t.kind, t.tech.as_deref())
            };
            if theirs && skill > 0.0 {
                can.push(t);
            }
        }
        if can.is_empty() {
            continue;
        }
        let from = day.crew.team(i).map(|t| s.teams[t].clone());
        let before = split_in(s, i, from.clone());
        for team in &teams {
            let stays = from.as_ref().is_some_and(|t| t.id == team.id);
            let after = if stays {
                before.clone()
            } else {
                let mut team = team.clone();
                team.members.push(s.people[i].id.clone());
                split_in(s, i, Some(team))
            };
            let share = after.iter().find(|(t, _)| on(t)).map_or(0.0, |x| x.1);
            if !day.would_move(s, at, i, team, share) {
                continue;
            }
            let mobile = s.people[i].role == "mobile" || team.mobile_only == Some(true);
            let parts = |all: &[(ActivityTarget, f64)]| {
                let part = |(target, share): &(ActivityTarget, f64)| Part {
                    target: target.clone(),
                    share: *share,
                };
                all.iter().map(part).collect()
            };
            let theirs = can.iter().filter(|t| !mobile || t.kind == "Mobile");
            options.push(Mover {
                person: s.people[i].id.clone(),
                tasks: theirs.map(|t| t.id.clone()).collect(),
                from: from.as_ref().map(|t| t.id.clone()),
                team: team.id.clone(),
                before: parts(&before),
                after: parts(&after),
            });
        }
    }
    Some(Movers {
        tasks: tasks.into_iter().map(|t| t.id).collect(),
        teams: teams.into_iter().map(|t| t.id).collect(),
        options,
    })
}
