//! What someone's resignation puts at risk, and the question it asks you (`src/engine/noticeReview.ts`,
//! `noticeDecision` in `src/engine/people.ts`).
use serde_json::json;

use crate::careers::{eligible, next_title, title, turned_down};
use crate::crew::{TOP_MANAGER, department, is_founder, role_of};
use crate::feed::{feed, msg};
use crate::js::{euros, round};
use crate::json::Json;
use crate::leavers::first_word;
use crate::staff::top_role;
use crate::state::{Contract, FeedMessage, GameState, Person, Product, Team};

struct Risk<'a> {
    contract: &'a Contract,
    team: &'a Team,
    /// percent done, and days to the deadline
    done: f64,
    left: f64,
}
struct Impact<'a> {
    team: Option<&'a Team>,
    contracts: Vec<Risk<'a>>,
    products: Vec<&'a Product>,
    /// products they are on call for, and how many others are
    on_call: Vec<(&'a Product, f64)>,
    /// who could take their place, and from which team
    cover: Option<(&'a Person, Option<&'a Team>)>,
}

fn builds(p: &Person) -> bool {
    is_founder(p)
        || matches!(
            department(&p.role),
            "eng" | "qa" | "design" | "ops" | "security"
        )
}
fn runs_company(p: &Person) -> bool {
    top_role(&p.role) || (p.track == "mgr" && *p.level >= TOP_MANAGER)
}
fn works_on(t: &Team, kind: &str, id: &str) -> bool {
    t.alloc
        .iter()
        .any(|a| a.target.kind == kind && a.target.id.as_deref() == Some(id) && *a.share > 0.0)
}
/// How well someone would do another person's job.
fn fits(job: &Person, x: &Person) -> f64 {
    let w = role_of(&job.role).w;
    let total = w.iter().fold(0.0, |a, v| a + v);
    let sum = (0..4).fold(0.0, |a, k| a + w[k] * *x.sk[k]);
    let base = sum / if total == 0.0 { 1.0 } else { total };
    if job.track == "mgr" {
        base * 0.6 + *x.lead * 0.4
    } else {
        base
    }
}

fn impact<'a>(s: &'a GameState, p: &Person) -> Impact<'a> {
    let person = |id: &String| s.people.iter().find(|x| x.id == *id);
    let own = s.teams.iter().find(|t| t.members.contains(&p.id));
    let mut contracts: Vec<Risk> = Vec::new();
    for c in &s.contracts {
        let team = s.teams.iter().find(|t| works_on(t, "contract", &c.id));
        let Some(team) = team.filter(|t| t.members.contains(&p.id)) else {
            continue;
        };
        if team
            .members
            .iter()
            .any(|m| *m != p.id && person(m).is_some())
        {
            continue;
        }
        let total = c.tasks.iter().fold(0.0, |a, t| a + *t.total);
        let done = c.tasks.iter().fold(0.0, |a, t| a + t.total.min(*t.done));
        contracts.push(Risk {
            contract: c,
            team,
            done: if total == 0.0 {
                0.0
            } else {
                (done / total) * 100.0
            },
            left: *c.dl - (*s.day - *c.start),
        });
    }
    contracts.sort_by(|a, b| a.left.total_cmp(&b.left));
    let alone = |pr: &&Product| {
        let mut teams = s
            .teams
            .iter()
            .filter(|t| works_on(t, "product", &pr.id))
            .peekable();
        let teams: Vec<_> = teams.by_ref().collect();
        let stays = |x: &Person| builds(x) && x.notice.is_none_or(|d| *d == 0.0);
        teams.iter().any(|t| t.members.contains(&p.id))
            && !teams
                .iter()
                .flat_map(|t| &t.members)
                .any(|m| *m != p.id && person(m).is_some_and(stays))
    };
    let products = if builds(p) {
        s.products.iter().filter(alone).collect()
    } else {
        Vec::new()
    };
    let on_call = s.products.iter().filter_map(|pr| {
        let on = |x: &&Person| {
            x.activities.iter().any(|a| {
                let here = a
                    .target
                    .as_ref()
                    .is_some_and(|t| t.kind == "product" && t.id.as_ref() == Some(&pr.id));
                here && (a.task.as_deref() == Some("Run")
                    || a.detail.as_ref().is_some_and(|d| d.kind == "ops"))
            })
        };
        let rota: Vec<_> = s.people.iter().filter(on).collect();
        let me = rota.iter().any(|x| x.id == p.id);
        me.then_some((pr, rota.len() as f64 - 1.0))
    });
    let team = own.or_else(|| contracts.first().map(|r| r.team));
    let cover = team.and_then(|t| {
        let free = |x: &&Person| {
            x.id != p.id
                && !is_founder(x)
                && x.notice.is_none_or(|d| *d == 0.0)
                && !runs_company(x)
                && !t.members.contains(&x.id)
        };
        let rank = |x: &Person| (fits(p, x), department(&x.role) == department(&p.role));
        let best = s
            .people
            .iter()
            .filter(free)
            .reduce(|a, b| if rank(b) > rank(a) { b } else { a })?;
        let from = s.teams.iter().find(|t| t.members.contains(&best.id));
        Some((best, from))
    });
    Impact {
        team,
        on_call: on_call.collect(),
        contracts,
        products,
        cover,
    }
}

fn describe(x: &Impact) -> FeedMessage {
    let mut lines = Vec::new();
    for r in &x.contracts {
        let due = if r.left >= 0.0 {
            msg("due in {{n}} days", &[("n", r.left.into())])
        } else {
            msg("{{n}} days past due", &[("n", (-r.left).into())])
        };
        lines.push(msg(
            "{{title}} for {{client}} ({{pct}}% done): {{deadline}}. No one else is on it.",
            &[
                ("title", r.contract.title.clone().into()),
                ("client", r.contract.client.clone().into()),
                ("pct", round(r.done).into()),
                ("deadline", due.into()),
            ],
        ));
    }
    for p in &x.products {
        lines.push(msg(
            "{{name}}: they are the only builder, so its work stops when they leave.",
            &[("name", p.name.clone().into())],
        ));
    }
    for (p, others) in &x.on_call {
        let rota = if *others == 0.0 {
            msg(" (nobody else is on the rota)", &[])
        } else {
            let s = if *others == 1.0 { "" } else { "s" };
            msg(
                " ({{n}} other{{v1}} on the rota)",
                &[("n", (*others).into()), ("v1", s.into())],
            )
        };
        lines.push(msg(
            "On call for {{name}}{{detail}}.",
            &[("name", p.name.clone().into()), ("detail", rota.into())],
        ));
    }
    let dots = lines
        .into_iter()
        .map(|l| msg("• {{v0}}", &[("v0", l.into())]))
        .reduce(|a, b| msg("{{v0}}\n{{v1}}", &[("v0", a.into()), ("v1", b.into())]));
    match dots {
        Some(l) => msg("\n\nWhat depends on them:\n{{v0}}", &[("v0", l.into())]),
        None => msg(" Nothing else depends on them right now.", &[]),
    }
}
fn cover_choices(p: &Person, x: &Impact) -> Vec<(FeedMessage, Json)> {
    let mut out = Vec::new();
    if let (Some((who, from)), Some(team)) = (&x.cover, x.team) {
        let from = match from {
            Some(t) => msg(" from {{team}}", &[("team", t.name.clone().into())]).into(),
            None => "".into(),
        };
        out.push((
            msg(
                "Move {{name}} into {{team}}{{from}}",
                &[
                    ("name", first_word(&who.name).into()),
                    ("team", team.name.clone().into()),
                    ("from", from),
                ],
            ),
            json!({ "t": "moveMember", "person": who.id, "team": team.id }),
        ));
    }
    if let Some(team) = x.team {
        out.push((
            msg(
                "Post a job to replace {{name}}",
                &[("name", first_word(&p.name).into())],
            ),
            json!({ "t": "replaceNotice", "id": p.id, "team": team.id }),
        ));
    }
    let can_ask = |r: &&Risk| r.contract.asks.is_none_or(|n| *n < 2.0);
    for r in x.contracts.iter().filter(can_ask).take(2) {
        out.push((
            msg(
                "Ask {{client}} for more time",
                &[("client", r.contract.client.clone().into())],
            ),
            json!({ "t": "askExtension", "id": r.contract.id, "days": 7 }),
        ));
    }
    out
}

/// Someone handed in their notice and nobody decides for you.
pub fn ask(s: &mut GameState, i: usize) {
    let p = &s.people[i];
    let market = s.local_market(p, *p.level);
    let why = if turned_down(s, p) {
        msg("You turned down their promotion.", &[])
    } else if *p.salary < 0.9 * market {
        msg(
            "They're paid below market ({{v0}}).",
            &[("v0", euros(market).into())],
        )
    } else if *p.fatigue > 60.0 {
        msg("They're burned out.", &[])
    } else {
        msg("Morale has been low.", &[])
    };
    let x = impact(s, p);
    let head = msg(
        "{{name}} hands in their notice",
        &[("name", p.name.clone().into())],
    );
    let body = msg(
        "{{v0}} has another offer and leaves in 14 days. {{why}}{{impact}}",
        &[
            ("v0", title(p).into()),
            ("why", why.into()),
            ("impact", describe(&x).into()),
        ],
    );
    let id = &p.id;
    let mut choices = vec![(
        msg("Counter-offer +15%", &[]),
        json!({ "t": "retain", "id": id, "pct": 15 }),
    )];
    if eligible(p) {
        choices.push((
            msg("Promote to {{v0}}", &[("v0", next_title(p).into())]),
            json!({ "t": "promote", "id": id }),
        ));
    }
    choices.extend(cover_choices(p, &x));
    choices.push((
        msg("Let them go", &[]),
        json!({ "t": "acceptResignation", "id": id }),
    ));
    feed(s, "decision", head, body, Some(choices), None);
}
