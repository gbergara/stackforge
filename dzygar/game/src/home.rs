//! The founder's family and where they work from.
use serde::Deserialize;
use serde_json::json;

use crate::actions::Reply;
use crate::feed::{feed, msg};
use crate::js::{euros, pow};
use crate::json::Num;
use crate::living::child_cost;
use crate::state::{FamilyDue, FamilyKid, FamilyLeave, FamilyPartner, FamilyTrying, GameState};
use crate::tables::tables;

/// Chance a month of conceiving by age: at 20, then against it (see the Engine screen).
const CONCEIVE: f64 = 0.135;
const BY_AGE: [(f64, f64); 8] = [
    (21.0, 1.0),
    (25.0, 0.91),
    (28.0, 0.88),
    (31.0, 0.87),
    (34.0, 0.82),
    (37.0, 0.6),
    (40.0, 0.4),
    (46.0, 0.0),
];
const PREGNANCY: f64 = 280.0;

/// Days of leave Spain gave each parent on that date.
fn leave_days(s: &GameState, carrier: bool) -> f64 {
    let (y, m, d) = s.date().map_or((1996, 1, 1), |d| d.parts());
    let weeks = match y * 10_000 + m * 100 + d {
        _ if carrier => 16.0,
        20_210_101.. => 16.0,
        20_200_101.. => 12.0,
        20_190_401.. => 8.0,
        20_180_705.. => 5.0,
        20_170_101.. => 4.0,
        20_070_324.. => return 15.0,
        _ => return 2.0,
    };
    weeks * 7.0
}
fn first_name(s: &mut GameState) -> String {
    let names = &tables().names;
    let names = names.get(s.home_country()).or_else(|| names.get("ES"));
    let list = names.map_or(&[][..], |n| &n.first);
    s.rng().pick(list).cloned().unwrap_or_default()
}

/// Chance a month of meeting someone while you look: half of single people do (see the Engine screen).
pub fn meet() -> f64 {
    2.0 * (1.0 - pow((1.0 - 0.518) / (1.0 - 0.024), 1.0 / 192.0))
}
/// Chance a month of conceiving at your age.
pub fn conceive(s: &GameState) -> f64 {
    let age = s.age0.map_or(17.0, |a| *a) + *s.day / 365.25;
    let known = BY_AGE.iter().rev().find(|(from, _)| age >= *from);
    CONCEIVE * known.map_or(1.0, |x| x.1)
}

pub fn family(s: &mut GameState) {
    let day = *s.day;
    let Some(f) = &mut s.family else { return };
    if let Some(due) = f.due.take_if(|d| day >= *d.day) {
        birth(s, due.carrier == "me");
    }
    if s.date().is_none_or(|d| d.parts().2 != 1) {
        return;
    }
    let looking = s
        .family
        .as_ref()
        .is_some_and(|f| f.looking.is_some() && f.partner.is_none());
    if looking && s.rng().chance(meet()) {
        let name = first_name(s);
        if let Some(f) = &mut s.family {
            f.partner = Some(FamilyPartner {
                name: name.clone(),
                since: Num(day),
                home: None,
            });
            f.looking = None;
        }
        let title = msg("You met {{name}}", &[("name", name.into())]);
        feed(
            s,
            "good",
            title,
            msg(
                "Things are going well. You could move in together: Personal → Family.",
                &[],
            ),
            None,
            None,
        );
    }
    let trying = s
        .family
        .as_ref()
        .filter(|f| f.partner.is_some())
        .and_then(|f| f.trying.clone());
    let Some(trying) = trying else { return };
    let chance = conceive(s);
    if s.rng().chance(chance) {
        if let Some(f) = &mut s.family {
            f.due = Some(FamilyDue {
                day: Num(day + PREGNANCY),
                carrier: trying.carrier,
            });
            f.trying = None;
        }
        feed(
            s,
            "good",
            msg("A baby is on the way", &[]),
            msg("Due in about nine months.", &[]),
            None,
            None,
        );
    }
}
fn birth(s: &mut GameState, carrier: bool) {
    let name = first_name(s);
    let days = leave_days(s, carrier);
    let born = s.day;
    if let Some(f) = &mut s.family {
        f.kids.push(FamilyKid {
            name: name.clone(),
            born,
        });
        f.last_leave = Some(Num(days));
        f.leave_done = Some(false);
    }
    let body = msg(
        "Congratulations! The law gives you {{v0}} days of leave. Raising a child costs about {{v1}} a month.",
        &[
            ("v0", days.into()),
            ("v1", euros(child_cost(s.year())).into()),
        ],
    );
    let choices = vec![
        (
            msg("Take the leave", &[]),
            json!({ "t": "family", "a": "takeLeave" }),
        ),
        (
            msg("Keep working", &[]),
            json!({ "t": "family", "a": "skipLeave" }),
        ),
    ];
    feed(
        s,
        "decision",
        msg("{{name}} is born", &[("name", name.into())]),
        body,
        Some(choices),
        None,
    );
}

/// The founder works at the office in their own city, or from home.
pub fn founder_seat(s: &mut GameState) {
    let Some(me) = s.founder() else { return };
    if s.people[me].mode.as_deref() == Some("remote") || s.offices.is_empty() {
        return;
    }
    let home = s.home_city().to_owned();
    let own = s
        .offices
        .iter()
        .find(|o| Some(&o.id) == s.people[me].office.as_ref());
    let own = own.or_else(|| s.headquarters()).filter(|o| o.city == home);
    if let Some(o) = own.or_else(|| s.offices.iter().find(|o| o.city == home)) {
        s.people[me].office = Some(o.id.clone());
        return;
    }
    s.people[me].mode = Some("remote".into());
    s.me_auto_remote = Some(true);
    let city = tables().cities.get(&home).map_or("", |c| &c.l);
    let body = msg(
        "You live in {{l}} and none of your offices is there. To work in an office, open one in {{v1}} or rent a home in a city where you have one (Personal → Home).",
        &[("l", city.into()), ("v1", city.into())],
    );
    feed(s, "", msg("You work from home", &[]), body, None, None);
}

/// What you decide about your family.
#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Choice {
    Look,
    StopLook,
    MoveIn,
    TryMe,
    TryPartner,
    StopTry,
    TakeLeave,
    SkipLeave,
}
pub fn decide(s: &mut GameState, what: Choice) -> Reply {
    let (day, parents) = (s.day, s.home.id == "parents");
    let age = s.age0.map_or(17.0, |a| *a) + *day / 365.25;
    let f = s.family.get_or_insert_default();
    Some(match what {
        Choice::Look => {
            if f.partner.is_some() {
                return None;
            }
            f.looking = Some(day);
            msg("You're open to meeting someone.", &[])
        }
        Choice::StopLook => {
            f.looking = None;
            return None;
        }
        Choice::MoveIn => {
            let p = f.partner.as_mut().filter(|p| p.home.is_none())?;
            if parents {
                let why = "You need a home of your own to move in together.";
                return Some(msg(why, &[]));
            }
            p.home = Some(day);
            let name = p.name.clone().into();
            let head = msg("You moved in with {{name}}", &[("name", name)]);
            let body = msg("You split the home's costs in half.", &[]);
            feed(s, "good", head, body, None, None);
            msg("Moved in together.", &[])
        }
        Choice::TryMe | Choice::TryPartner => {
            if f.partner.is_none() {
                return Some(msg("You need a partner first.", &[]));
            }
            if age < 18.0 {
                return Some(msg("You're under 18.", &[]));
            }
            if f.due.is_some() {
                return None;
            }
            let me = matches!(what, Choice::TryMe);
            f.trying = Some(FamilyTrying {
                since: day,
                carrier: if me { "me" } else { "partner" }.into(),
            });
            msg("You're trying for a child.", &[])
        }
        Choice::StopTry => {
            f.trying = None;
            return None;
        }
        Choice::TakeLeave => {
            if f.kids.is_empty() || f.leave_done == Some(true) {
                return None;
            }
            f.leave_done = Some(true);
            let to = *day + f.last_leave.map_or(0.0, |v| v.0);
            f.leave = Some(FamilyLeave {
                from: day,
                to: Num(to),
            });
            let to = s.day_text(to);
            msg("You're on leave until {{v0}}.", &[("v0", to.into())])
        }
        Choice::SkipLeave => {
            f.leave_done = Some(true);
            msg("You keep working.", &[])
        }
    })
}
