//! Company events: lunches, offsites, parties, hackathons and the all-hands.
use std::collections::BTreeMap;

use serde::Serialize;

use crate::actions::Reply;
use crate::crew::is_founder;
use crate::feed::{feed, msg};
use crate::js::{Date, euros, pow, round, text};
use crate::json::Num;
use crate::money::spend;
use crate::state::{CoEvent, FeedMessage, GameState};

pub struct Event {
    pub k: &'static str,
    l: &'static str,
    /// for one team, not for everybody
    team: bool,
    per_head: f64,
    /// how much it lifts morale, and for how many days
    pub lift: f64,
    pub days: f64,
}
const fn event(
    k: &'static str,
    l: &'static str,
    team: bool,
    per_head: f64,
    lift: f64,
    days: f64,
) -> Event {
    Event {
        k,
        l,
        team,
        per_head,
        lift,
        days,
    }
}
pub const EVENTS: [Event; 5] = [
    event("lunch", "Team lunch", true, 30.0, 3.0, 30.0),
    event("offsite", "Team offsite", true, 300.0, 7.0, 60.0),
    event("party", "Company party", false, 90.0, 4.0, 45.0),
    event("hackathon", "Hackathon", false, 60.0, 3.0, 45.0),
    event("allhands", "Quarterly all-hands", false, 10.0, 2.0, 90.0),
];
const KEPT: usize = 60;

fn quarter(s: &GameState, day: f64) -> String {
    let (y, m, _) = Date::new(&s.start, day).map_or((1998, 1, 1), |d| d.parts());
    format!("{y} Q{}", (m - 1) / 3 + 1)
}
/// The quarter an all-hands is about: the one just closed during the first 45 days of the next.
pub fn meeting_quarter(s: &GameState) -> String {
    let day = *s.day;
    let into = s.date().map_or(0.0, |d| {
        let (y, m, _) = d.parts();
        d.days_since(Date::civil(y, (m - 1) / 3 * 3 + 1, 1))
    });
    let back = if into < 45.0 && day > into {
        into + 1.0
    } else {
        0.0
    };
    quarter(s, day - back)
}
fn invited(s: &GameState, team: Option<&str>) -> Vec<String> {
    match team {
        Some(id) => {
            let t = s.teams.iter().find(|t| t.id == id);
            t.map_or_else(Vec::new, |t| t.members.clone())
        }
        None => {
            let staff = s.people.iter().filter(|p| !is_founder(p));
            staff.map(|p| p.id.clone()).collect()
        }
    }
}
/// A 1998 price today.
pub fn indexed(s: &GameState, of_1998: f64) -> f64 {
    round(of_1998 * pow(1.025, s.year() - 1998.0) / 10.0) * 10.0
}
fn price(s: &GameState, e: &Event, n: f64) -> f64 {
    indexed(s, e.per_head * n)
}
/// What an event for everybody usually costs.
pub fn event_cost(s: &GameState, k: &str) -> f64 {
    let e = EVENTS.iter().find(|e| e.k == k);
    e.map_or(0.0, |e| price(s, e, invited(s, None).len() as f64))
}
fn some(team: Option<&str>) -> Option<&str> {
    team.filter(|t| !t.is_empty())
}
/// Why an event can't be held now.
pub fn block(s: &GameState, k: &str, team: Option<&str>) -> Reply {
    let say = |key: &str| Some(msg(key, &[]));
    let team = some(team);
    if s.company.is_none() {
        return say("Register a company first.");
    }
    let e = EVENTS.iter().find(|e| e.k == k)?;
    if e.team && team.is_none() {
        return say("Pick a team.");
    }
    let n = invited(s, team).len() as f64;
    if n == 0.0 {
        return say("Nobody to invite yet.");
    }
    if k == "allhands" {
        let q = meeting_quarter(s);
        let held = |e: &CoEvent| e.k == "allhands" && e.q.as_ref() == Some(&q);
        if s.events.iter().flatten().any(held) {
            return Some(msg(
                "You already held the {{v0}} all-hands.",
                &[("v0", q.into())],
            ));
        }
    }
    let cost = price(s, e, n);
    (*s.cash < cost).then(|| msg("Needs {{v0}}.", &[("v0", euros(cost).into())]))
}
/// An event you could hold: how many would come, what it costs, and why it can't be held now.
#[derive(Serialize)]
struct Offered {
    n: f64,
    cost: f64,
    why: Option<FeedMessage>,
}
#[derive(Serialize)]
pub struct Page {
    /// the quarter an all-hands now would be about
    quarter: String,
    /// what past events still add to the average person's morale
    glow: f64,
    kinds: BTreeMap<&'static str, Offered>,
}
pub fn page(s: &GameState, team: Option<&str>) -> Page {
    let staff = || s.people.iter().filter(|p| !is_founder(p));
    let glow = staff().fold(0.0, |a, p| a + crate::morale::event_glow(s, p));
    let kinds = EVENTS.iter().map(|e| {
        let team = some(team).filter(|_| e.team);
        let n = invited(s, team).len() as f64;
        let of = Offered {
            n,
            cost: price(s, e, n),
            why: block(s, e.k, team),
        };
        (e.k, of)
    });
    Page {
        quarter: meeting_quarter(s),
        glow: glow / staff().count().max(1) as f64,
        kinds: kinds.collect(),
    }
}
fn team_name(s: &GameState, team: Option<&str>) -> Option<String> {
    let t = team.and_then(|id| s.teams.iter().find(|t| t.id == id));
    t.map(|t| t.name.clone())
}
/// Pays for an event and keeps who was there. Its id.
pub fn record(s: &mut GameState, k: &str, team: Option<&str>, cost: f64) -> String {
    let l = EVENTS.iter().find(|e| e.k == k).map_or(k, |e| e.l);
    let who = invited(s, team);
    let n = who.len() as f64;
    let of = team_name(s, team).map_or_else(String::new, |t| format!(": {t}"));
    let note = format!("{l}{of} ({} people)", text(n));
    spend(s, "Office|Perks", cost, note, true);
    let q = if k == "allhands" {
        meeting_quarter(s)
    } else {
        quarter(s, *s.day)
    };
    let id = s.uid("ev");
    let held = CoEvent {
        id: id.clone(),
        day: s.day,
        k: k.into(),
        team: team.map(str::to_owned),
        n: Num(n),
        cost: Num(cost),
        q: Some(q),
        who: Some(who),
        lift: None,
    };
    let all = s.events.get_or_insert_default();
    all.push(held);
    let extra = all.len().saturating_sub(KEPT);
    all.drain(..extra);
    id
}
/// Holds an event.
pub fn hold(s: &mut GameState, k: &str, team: Option<&str>) -> Reply {
    let why = block(s, k, team);
    if why.is_some() {
        return why;
    }
    let e = EVENTS.iter().find(|e| e.k == k)?;
    let team = some(team);
    let who = invited(s, team);
    let n = who.len() as f64;
    let cost = price(s, e, n);
    record(s, k, team, cost);
    let name = team_name(s, team);
    let head = match name {
        Some(t) => msg(
            "{{event}} for {{team}}",
            &[("event", msg(e.l, &[]).into()), ("team", t.into())],
        ),
        None => msg(e.l, &[]),
    };
    let body = msg(
        "{{n}} people, {{v1}}. Morale up to +{{lift}}, fading over {{days}} days.",
        &[
            ("n", n.into()),
            ("v1", euros(cost).into()),
            ("lift", e.lift.into()),
            ("days", e.days.into()),
        ],
    );
    feed(s, "good", head, body, None, None);
    None
}
