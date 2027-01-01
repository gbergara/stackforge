//! What team leads and directors ask for: people, team changes, and the posts they open themselves when you let them.
use std::collections::HashMap;

use serde_json::json;

use crate::applicants::headroom;
use crate::careers::{LEVELS, log_career, role_label, title};
use crate::crew::{TOP_MANAGER, department, is_founder, lead_share};
use crate::desks::Preferences;
use crate::feed::{Value, feed, join, msg, render};
use crate::hiring::{blocked, team_name};
use crate::ids::{Places, places};
use crate::js::{euros, grouped, pow, text};
use crate::json::Num;
use crate::layoffs::hiring_freeze;
use crate::leavers::first_word;
use crate::living::market_pay;
use crate::needs::{Ask, Needs, asks, duty_of, pooled, team_for};
use crate::posting::{Post, c_level_post, place, post_job};
use crate::runway::{SAFE_MONTHS, pace};
use crate::split::duties;
use crate::state::{FeedMessage, GameState, Person, Team};

/// Days a lead waits before asking again.
const PATIENCE: f64 = 45.0;

fn is(key: &str) -> FeedMessage {
    msg(key, &[])
}
fn affords(s: &GameState, extra: f64) -> bool {
    pace(s, extra).months >= SAFE_MONTHS
}
pub fn asked_for(s: &mut GameState) -> Vec<Ask> {
    let all = pooled(s);
    asks(s, &all)
}
fn at(s: &GameState, id: &str) -> Option<usize> {
    s.people.iter().position(|p| p.id == id)
}
fn members<'a>(s: &'a GameState, t: &'a Team) -> impl Iterator<Item = (usize, &'a Person)> {
    let all = t.members.iter().filter_map(|id| at(s, id));
    all.map(|i| (i, &s.people[i]))
}
/// The same, when many teams are looked at.
fn members_at<'a>(
    s: &'a GameState,
    at: &'a Places,
    t: &'a Team,
) -> impl Iterator<Item = (usize, &'a Person)> {
    let all = t.members.iter().filter_map(|id| at.get(id));
    all.map(|i| (*i, &s.people[*i]))
}
fn leads(p: &Person) -> bool {
    !is_founder(p) && lead_share(p) > 0.0
}
/// Whether someone is a team manager (not the founder leading their own team).
pub fn is_manager(p: &Person) -> bool {
    leads(p)
}
/// Every manager on a team, ordered as Dzygar picks its lead: level first, then leadership; team order breaks ties.
pub fn managers_of<'a>(s: &'a GameState, at: &'a Places, t: &'a Team) -> Vec<(&'a Person, f64)> {
    let mut all: Vec<_> = members_at(s, at, t)
        .map(|m| m.1)
        .filter(|p| leads(p))
        .map(|p| (p, lead_share(p)))
        .collect();
    all.sort_by(|a, b| {
        b.0.level
            .total_cmp(&a.0.level)
            .then_with(|| b.0.lead.total_cmp(&a.0.lead))
    });
    all
}
/// Relationships a lead juggles in a team of n (Graicunas 1933).
fn graicunas(n: f64) -> f64 {
    n * (pow(2.0, n - 1.0) + n - 1.0)
}

/// Open posts move to the team whose work they are for.
fn rehome(s: &mut GameState) {
    for i in 0..s.jobs.len() {
        if c_level_post(&s.jobs[i]) {
            s.jobs[i].team.clear();
            continue;
        }
        let role = s.jobs[i].role.clone();
        let duty = duty_of(&role);
        let has = |t: &Team| duties(t).iter().any(|d| d == duty);
        let t = s.teams.iter().find(|t| t.id == s.jobs[i].team);
        let fits = t.is_some_and(|t| {
            let clients = t.focus.as_deref() == Some("clients");
            let general = duties(t).is_empty() && !clients;
            let own = duty == "build" || !s.teams.iter().any(has);
            has(t) || (clients && matches!(duty, "build" | "growth")) || (general && own)
        });
        if fits {
            continue;
        }
        let mut work = t.iter().flat_map(|t| &t.alloc);
        let on = work.find(|a| a.target.kind == "product");
        let on = on.and_then(|a| a.target.id.clone());
        let to = team_for(s, &role, on.as_deref(), false);
        let to = s.teams.iter().find(|t| t.id == to);
        let Some(to) = to.filter(|t| t.id != s.jobs[i].team && has(t)) else {
            continue;
        };
        s.jobs[i].team = to.id.clone();
        s.jobs[i].brief = None;
    }
}
/// [M120] A lead's open request closes itself once posts or hires cover it.
fn close_covered(s: &mut GameState) {
    let all = asked_for(s);
    let teams = &s.teams;
    for f in &mut s.feed {
        if f.done == Some(true) {
            continue;
        }
        let mut choices = f.choices.iter().flatten();
        let read = |a: &crate::json::Json, k: &str| a.get(k)?.as_str().map(str::to_owned);
        let asked = choices.find(|c| read(&c.action, "t").as_deref() == Some("approveHeadcount"));
        let Some(c) = asked else { continue };
        let (role, team) = (read(&c.action, "role"), read(&c.action, "team"));
        let same =
            |x: &Ask| Some(&teams[x.team].id) == team.as_ref() && Some(&x.role) == role.as_ref();
        if all.iter().any(same) {
            continue;
        }
        f.done = Some(true);
        f.expired = Some(true);
        f.read = Some(true);
        let before: Value = match f.text_msg.take() {
            Some(m) => m.into(),
            None => f.text.clone().into(),
        };
        let now = msg(
            "{{message}}\n\nNo longer needed: open posts or new hires cover it.",
            &[("message", before)],
        );
        f.text = render(&now);
        f.text_msg = Some(now);
    }
}
/// [M120] A team's own lead, if it has one.
pub fn lead_of<'a>(s: &'a GameState, at: &'a Places, t: &'a Team) -> Option<&'a Person> {
    managers_of(s, at, t).into_iter().next().map(|m| m.0)
}
/// Warns when a team has more than one manager, naming its lead and every extra manager with the share of the day they
/// spend leading.
pub fn warn_extra_managers(s: &mut GameState, t: usize) {
    let at = places(&s.people);
    let all = managers_of(s, &at, &s.teams[t]);
    if all.len() < 2 {
        return;
    }
    let (lead, extra) = (&all[0], &all[1..]);
    let list: Vec<FeedMessage> = extra
        .iter()
        .map(|(p, share)| {
            msg(
                "{{name}} ({{pct}}% leading)",
                &[
                    ("name", p.name.clone().into()),
                    ("pct", (share * 100.0).round().into()),
                ],
            )
        })
        .collect();
    let extra = join("{{a}}, {{b}}", list).unwrap_or_else(|| msg("", &[]));
    let team = team_name(&s.teams[t]);
    let head = msg("{{team}} has more than one manager", &[("team", team)]);
    let body = msg(
        "{{lead}} leads the team. Also managing it: {{extra}}. Only the lead runs it; the others still spend their share of the day leading.",
        &[
            ("lead", lead.0.name.clone().into()),
            ("extra", extra.into()),
        ],
    );
    feed(s, "bad", head, body, None, None);
}
/// Why the lead doesn't spend on what their team asks for.
fn no_money(s: &GameState, x: &Ask, lead: &Person) -> Option<FeedMessage> {
    let cost = s.job_market(&x.role, 1.0) * x.n * 1.3;
    let why = |key: &str| Some(msg(key, &[("v0", first_word(&lead.name).into())]));
    if !affords(s, cost) {
        return why("{{v0}} holds it: less than 6 months of runway after the cost");
    }
    if s.delegate.budget != Some(true) && headroom(s, &s.teams[x.team].id) < cost {
        return why(
            "{{v0}} holds it: the team's salary budget has no room (raise it, or delegate the budget)",
        );
    }
    None
}
/// [M120] Why no lead posts what a team asks for; nothing when they will at the next weekly round.
pub fn on_hold(s: &GameState, x: &Ask, lead: Option<&Person>) -> Option<FeedMessage> {
    if !s.delegate.headcount {
        return Some(is("headcount isn't delegated"));
    }
    let Some(lead) = lead else {
        return Some(is("no team lead: post it yourself"));
    };
    if let Some(why) = blocked(s, "onsite") {
        return Some(why);
    }
    if hiring_freeze(s) {
        return Some(is("no new posts within three months of job cuts"));
    }
    no_money(s, x, lead)
}
/// [M120] Delegated headcount, weekly: each lead posts what their team still asks for, while six months of money
/// survive the cost and the team's salary budget has room.
pub fn delegated(s: &mut GameState) -> usize {
    if !s.delegate.headcount || blocked(s, "onsite").is_some() || hiring_freeze(s) {
        return 0;
    }
    let mut out = Vec::new();
    let at = places(&s.people);
    for x in asked_for(s) {
        let t = &s.teams[x.team];
        let Some(lead) = lead_of(s, &at, t) else {
            continue;
        };
        let pay = s.job_market(&x.role, 1.0);
        if no_money(s, &x, lead).is_some() {
            continue;
        }
        let line = format!(
            "{} ({}): {} × {}",
            first_word(&lead.name),
            t.name,
            text(x.n),
            role_label(&x.role)
        );
        let why = msg(
            "{{team}} asked: {{why}}",
            &[("team", t.name.clone().into()), ("why", x.why.into())],
        );
        let post = Post {
            count: Some(x.n),
            auto: true,
            role: x.role,
            lvl: 1.0,
            sal: pay,
            remote: "hybrid".into(),
            chan: "board".into(),
            team: t.id.clone(),
            ..Post::default()
        };
        if post_job(s, post).is_err() {
            continue;
        }
        if let Some(j) = s.jobs.first_mut() {
            j.src = Some(why.into());
        }
        out.push(line);
    }
    if out.is_empty() {
        return 0;
    }
    let n = out.len() as f64;
    let head = msg(
        "Your leads opened {{length}} post{{v1}}",
        &[
            ("length", n.into()),
            ("v1", if n == 1.0 { "" } else { "s" }.into()),
        ],
    );
    let body = msg(
        "{{v0}}. What their teams asked for, net of posts already open. You delegated headcount requests.",
        &[("v0", out.join(" · ").into())],
    );
    feed(s, "", head, body, None, None);
    out.len()
}
/// [M96] Once a month the most senior manager moves one person from a team with slack to one short of that role. Their
/// read is right with probability 0.5 + leadership/200.
pub fn rebalance(s: &mut GameState) {
    if s.delegate.rebalance != Some(true) {
        return;
    }
    let senior = |p: &&Person| leads(p) && *p.level >= 4.0 && p.notice.is_none_or(|d| *d == 0.0);
    let above =
        |a: &Person, b: &Person| b.level > a.level || (b.level == a.level && b.lead > a.lead);
    let all = s.people.iter().filter(senior);
    let Some(m) = all.reduce(|a, b| if above(a, b) { b } else { a }) else {
        return;
    };
    let (boss, skill) = (m.name.clone(), *m.lead);
    if !s.rng().chance(0.5 + skill / 200.0) {
        return;
    }
    let mut needs = Needs::new(s);
    needs.rebalance = true;
    let all: Vec<_> = (0..s.teams.len()).map(|t| needs.of(s, t)).collect();
    // teams with two or more people of a role
    let mut spare: HashMap<String, Vec<usize>> = HashMap::new();
    let at = places(&s.people);
    for o in 0..s.teams.len() {
        let mut roles: Vec<&str> = members_at(s, &at, &s.teams[o])
            .map(|(_, p)| &*p.role)
            .collect();
        roles.sort_unstable();
        for same in roles.chunk_by(|a, b| a == b).filter(|x| x.len() >= 2) {
            spare.entry(same[0].to_owned()).or_default().push(o);
        }
    }
    for t in 0..s.teams.len() {
        let Some(need) = all[t].first().cloned() else {
            continue;
        };
        for &o in spare.get(&need.role).into_iter().flatten() {
            if o == t || all[o].iter().any(|n| n.role == need.role) {
                continue;
            }
            let same: Vec<_> = members(s, &s.teams[o])
                .filter(|(_, p)| p.role == need.role)
                .collect();
            let free = same.iter();
            let free =
                free.filter(|(_, p)| !is_founder(p) && lead_share(p) == 0.0 && p.notice.is_none());
            let first = free.reduce(|a, b| if b.1.hired < a.1.hired { b } else { a });
            let Some(&(i, p)) = first.filter(|_| same.len() >= 2) else {
                continue;
            };
            let (id, name, count) = (p.id.clone(), p.name.clone(), same.len() as f64);
            s.teams[o].members.retain(|x| *x != id);
            s.teams[t].members.push(id);
            let (from, to) = (s.teams[o].name.clone(), team_name(&s.teams[t]));
            let note = format!("Moved to {} from {from} by {boss}", s.teams[t].name);
            log_career(s, i, "team", note, None);
            let head = msg(
                "{{v0}} moved {{name}} to {{v2}}",
                &[
                    ("v0", first_word(&boss).into()),
                    ("name", name.into()),
                    ("v2", to),
                ],
            );
            let body = msg(
                "From {{name}}, which has {{length}} {{v2}}s and doesn't need them all: {{why}}. You delegated rebalancing teams.",
                &[
                    ("name", from.into()),
                    ("length", count.into()),
                    ("v2", role_label(&need.role).to_lowercase().into()),
                    ("why", need.why.into()),
                ],
            );
            feed(s, "", head, body, None, None);
            return;
        }
    }
}

/// Posts what a lead asked for, where most of the team sits, unless you prefer some countries. Says what happened.
pub fn approve(s: &mut GameState, role: &str, team: &str, level: f64) -> FeedMessage {
    if let Some(why) = blocked(s, "onsite") {
        return why;
    }
    let t = s.teams.iter().position(|t| t.id == team);
    let still = asked_for(s);
    if !still.iter().any(|x| Some(x.team) == t && x.role == role) {
        close_covered(s);
        let who = match t {
            Some(t) => s.teams[t].name.clone().into(),
            None => is("the team").into(),
        };
        return msg(
            "Already covered: open {{l}} posts or new hires fill what {{v1}} asked for.",
            &[("l", role_label(role).into()), ("v1", who)],
        );
    }
    let mut post = Post {
        auto: true,
        role: role.to_owned(),
        lvl: level,
        remote: "hybrid".into(),
        chan: "community".into(),
        team: team.to_owned(),
        ..Post::default()
    };
    if Preferences::new(s).any() {
        let to = place(s, "hybrid", None);
        (post.remote, post.office, post.from) = (to.remote, to.office, to.from);
    } else {
        let mut seats: Vec<(&String, usize)> = Vec::new();
        for (_, p) in t.iter().flat_map(|t| members(s, &s.teams[*t])) {
            let office = p.office.as_ref().filter(|o| !o.is_empty());
            let Some(o) = office.filter(|_| p.mode.as_deref() != Some("remote")) else {
                continue;
            };
            match seats.iter_mut().find(|x| x.0 == o) {
                Some(x) => x.1 += 1,
                None => seats.push((o, 1)),
            }
        }
        let most = seats.iter().reduce(|a, b| if b.1 > a.1 { b } else { a });
        post.office = Some(most.map_or(&s.hq, |x| x.0).clone());
    }
    match post_job(s, post) {
        Err(why) => why,
        Ok(()) => msg(
            "Job posted: {{v0}} {{l}}.",
            &[
                ("v0", LEVELS[level as usize].into()),
                ("l", role_label(role).into()),
            ],
        ),
    }
}
/// [M93] A lead you trust with headcount opens the post inside their team's salary budget.
fn opened(s: &mut GameState, lead: &str, role: &str, team: &str, level: f64) -> bool {
    let pay = market_pay(level, s.year(), false);
    let ok = s.delegate.headcount
        && !hiring_freeze(s)
        && affords(s, pay)
        && headroom(s, team) >= pay * 1.25;
    if ok {
        let what = render(&approve(s, role, team, level));
        let head = msg(
            "{{v0}} opened a {{l}} position",
            &[
                ("v0", first_word(lead).into()),
                ("l", role_label(role).into()),
            ],
        );
        let body = msg(
            "{{message}} Within the budget you delegated.",
            &[("message", what.into())],
        );
        feed(s, "", head, body, None, None);
    }
    ok
}
/// "We need a Regular backend developer".
fn request(s: &mut GameState, i: usize, t: usize, x: Ask, level: f64) {
    let (lead, team) = (&s.people[i], &s.teams[t]);
    let pay = market_pay(level, s.year(), false);
    let left = headroom(s, &team.id);
    let short: Value = if left < pay * 1.25 {
        let name = ("name", team_name(team));
        let left = ("v1", euros(left.max(0.0)).into());
        msg(
            " It doesn't fit {{name}}'s salary budget ({{v1}} a month left).",
            &[name, left],
        )
        .into()
    } else {
        "".into()
    };
    let label = role_label(&x.role);
    let head = msg(
        "{{name}} asks for a {{l}}",
        &[("name", lead.name.clone().into()), ("l", label.into())],
    );
    let body = msg(
        "{{v0}} of {{name}}: “We need a {{v2}} {{v3}}: {{why}}.” About {{v5}}/month.{{v6}}",
        &[
            ("v0", title(lead).into()),
            ("name", team_name(team)),
            ("v2", LEVELS[level as usize].to_lowercase().into()),
            ("v3", label.to_lowercase().into()),
            ("why", x.why.into()),
            ("v5", euros(pay).into()),
            ("v6", short),
        ],
    );
    let act =
        json!({ "t": "approveHeadcount", "role": x.role, "team": team.id, "lvl": Num(level) });
    let choices = vec![
        (is("Approve: post the job"), act),
        (is("Not now"), json!({ "t": "noop" })),
    ];
    feed(s, "decision", head, body, Some(choices), None);
}
/// Directors look at the shape of their team.
fn reshape(s: &mut GameState, i: usize, t: usize) {
    let (lead, team) = (&s.people[i], &s.teams[t]);
    let keep = || (is("Keep as is"), json!({ "t": "noop" }));
    let n = team.members.len();
    let sells = |p: &Person| matches!(department(&p.role), "sales" | "marketing" | "support");
    let others: Vec<&Person> = members(s, team).map(|m| m.1).filter(|p| sells(p)).collect();
    let name = || ("name", Value::from(lead.name.clone()));
    if others.len() >= 2 && others.len() + 1 < n {
        let d = department(&others[0].role);
        let (what, duty) = match d {
            "support" => ("Customer Support", "support"),
            "sales" => ("Sales", "growth"),
            _ => ("Growth", "growth"),
        };
        let same = others.iter().filter(|p| department(&p.role) == d);
        let same: Vec<&String> = same.map(|p| &p.id).collect();
        if same.len() < 2 {
            return;
        }
        let nm = || ("nm", Value::from(what));
        let body = msg(
            "“{{length}} of our people do {{d}}, not engineering. A team of their own would focus them and cut our overhead.”",
            &[("length", (same.len() as f64).into()), ("d", d.into())],
        );
        let act = json!({ "t": "createTeamFor", "name": what, "people": same, "from": team.id, "duty": duty });
        let choices = vec![(msg("Create {{nm}}", &[nm()]), act), keep()];
        let head = msg("{{name}} suggests a {{nm}} team", &[name(), nm()]);
        feed(s, "decision", head, body, Some(choices), None);
    } else if n >= 8 {
        let half = &team.members[n.div_ceil(2)..];
        let act = json!({ "t": "createTeamFor", "name": format!("{} 2", team.name), "people": half, "from": team.id });
        let head = msg(
            "{{name}} wants to split {{v1}}",
            &[name(), ("v1", team_name(team))],
        );
        let body = msg(
            "“With {{n}} people a lead juggles {{v1}} relationships (Graicunas). Two teams would move faster.”",
            &[
                ("n", (n as f64).into()),
                ("v1", grouped(graicunas(n.min(12) as f64)).into()),
            ],
        );
        let choices = vec![(is("Split the team"), act), keep()];
        feed(s, "decision", head, body, Some(choices), None);
    }
}

/// Every day posts find their team; weekly the leads you trust open posts; monthly the others ask you.
pub fn leadership(s: &mut GameState) {
    rehome(s);
    if *s.day % 7.0 == 3.0 {
        close_covered(s);
        delegated(s);
    }
    if *s.day % 30.0 != 15.0 {
        return;
    }
    rebalance(s);
    // what the teams ask for, until one gets something
    let mut asked: Option<Vec<Ask>> = None;
    let at = places(&s.people);
    for t in 0..s.teams.len() {
        let all = members_at(s, &at, &s.teams[t]).filter(|(_, p)| leads(p));
        let best = all.reduce(|a, b| if b.1.lead > a.1.lead { b } else { a });
        let Some((i, lead)) = best else { continue };
        if *s.day - lead.last_ask.map_or(-99.0, |d| d.0) < PATIENCE {
            continue;
        }
        let (name, skill, level) = (lead.name.clone(), *lead.lead, *lead.level);
        let all = asked.get_or_insert_with(|| asked_for(s));
        if let Some(x) = all.iter().find(|x| x.team == t).cloned() {
            asked = None;
            s.people[i].last_ask = Some(s.day);
            // better leaders know when to ask for seniority
            let wanted = if skill > 60.0 { 2.0 } else { 1.0 };
            let team = s.teams[t].id.clone();
            if opened(s, &name, &x.role, &team, wanted) {
                continue;
            }
            request(s, i, t, x, wanted);
        }
        if level >= TOP_MANAGER - 1.0 || (level >= 4.0 && skill >= 65.0) {
            reshape(s, i, t);
            asked = None;
        }
    }
}
