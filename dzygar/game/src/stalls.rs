//! Products and technology moves nobody is working on (`stallMonth` in `src/engine/migration.ts`).
use crate::crew::Crew;
use crate::data::task_skills;
use crate::feed::{feed, msg};
use crate::js::round;
use crate::json::Num;
use crate::state::{GameState, Team};
use crate::tables::tables;

/// Below this, work that needs a skill hardly moves.
const LEAST: f64 = 15.0;
const AGAIN: f64 = 90.0;

pub fn stalls(s: &mut GameState) {
    let mut crew = None;
    for at in 0..s.products.len() {
        technology_move(s, at);
        nobody(s, at, &mut crew);
    }
}
fn technology_move(s: &mut GameState, at: usize) {
    let day = *s.day;
    let p = &mut s.products[at];
    let Some(m) = &mut p.mig else { return };
    let idle = day - *m.moved.unwrap_or(m.start);
    if idle < 21.0 || m.warned.is_some_and(|d| day - *d < AGAIN) {
        return;
    }
    m.warned = Some(Num(day));
    let left = m.tasks.iter().find(|t| *t.done < *t.total);
    let kind = left.map_or("QA", |t| &t.kind);
    let to = tables().stack(&m.g, Some(&m.to)).map_or(&m.to, |o| &o.l);
    let name = p.name.as_str();
    let head = msg(
        "{{name}}'s move to {{l}} has stalled",
        &[("name", name.into()), ("l", to.as_str().into())],
    );
    let body = msg(
        "Nothing has moved on it for {{d}} days: nobody working on {{name}} can do the {{kind}} work left. Put someone who can on its team, or cancel the move in the product's Technology section.",
        &[
            ("name", name.into()),
            ("d", idle.into()),
            ("kind", msg(kind, &[]).into()),
        ],
    );
    feed(s, "bad", head, body, None, None);
}
fn nobody(s: &mut GameState, at: usize, crew: &mut Option<Crew>) {
    let day = *s.day;
    let p = &s.products[at];
    let closing = p.closing.is_some_and(|d| *d != 0.0);
    if closing || day - *p.created < 30.0 || p.idle_warn.is_some_and(|d| day - *d < AGAIN) {
        return;
    }
    let on = |t: &&Team| {
        let mine = |a: &crate::state::Allocation| {
            a.target.kind == "product" && a.target.id.as_ref() == Some(&p.id)
        };
        !t.members.is_empty() && t.alloc.iter().any(mine)
    };
    let members = s.teams.iter().filter(on).flat_map(|t| &t.members);
    let members: Vec<String> = members.cloned().collect();
    let name = p.name.clone();
    let named = || ("name", name.as_str().into());
    if members.is_empty() {
        let (head, body) = match p.stage.as_str() {
            "live" => (
                "Nobody looks after {{name}}",
                "No team with people in it works on {{name}}: bugs and support tickets wait. Give it a team on Team → Teams, or sell or shut it down.",
            ),
            "dev" => (
                "Nobody is building {{name}}",
                "{{name}} is still in development, but no team with people in it works on it. Give it a team on Team → Teams, or shelve it.",
            ),
            _ => return,
        };
        s.products[at].idle_warn = Some(Num(day));
        feed(
            s,
            "bad",
            msg(head, &[named()]),
            msg(body, &[named()]),
            None,
            None,
        );
        return;
    }
    let open = p.tasks.iter().flatten().filter(|t| *t.done < *t.total);
    let open: Vec<String> = open.map(|t| t.kind.clone()).collect();
    for kind in open {
        let crew = crew.get_or_insert_with(|| Crew::new(s));
        let all = task_skills(&kind).unwrap_or_default();
        let most = all.iter().fold(None, |a: Option<(usize, f64)>, x| {
            if a.is_none_or(|a| x.1 > a.1) {
                Some(*x)
            } else {
                a
            }
        });
        let Some((need, _)) = most else { continue };
        let mut best = 0.0f64;
        for i in members
            .iter()
            .filter_map(|m| crew.person(m))
            .collect::<Vec<_>>()
        {
            best = best.max(crew.skills(s, i)[need]);
        }
        if best >= LEAST {
            continue;
        }
        s.products[at].idle_warn = Some(Num(day));
        let skill = || ("skill", msg(&tables().skill_names[need], &[]).into());
        let head = msg(
            "Nobody on {{name}} is good at {{skill}}",
            &[named(), skill()],
        );
        let body = msg(
            "The {{kind}} work on {{name}} needs {{skill}}, and the best at it on its teams has {{v}}. It will go very slowly: hire someone with it, or send someone on a course.",
            &[
                named(),
                ("kind", msg(&kind, &[]).into()),
                skill(),
                ("v", round(best).into()),
            ],
        );
        feed(s, "bad", head, body, None, None);
        return;
    }
}
