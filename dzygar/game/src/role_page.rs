//! [#132] What each role can do, at what pace and what limits it, for the role map.
use std::collections::BTreeMap;

use serde::Serialize;

use crate::crew::{LEADING, can_do, coordinated};
use crate::data::{ROLES, Role, TASKS};
use crate::hiring::starts;
use crate::js::round;
use crate::living::role_pay;
use crate::tables::tables;
use crate::work::{OWN_FIT, SIDE_FIT};

/// Work that is a role's own job outside delivery, by department.
const OWN: [(&str, &[&str]); 6] = [
    ("Support", &["support"]),
    ("Sales", &["sales"]),
    ("Marketing", &["marketing"]),
    ("Product", &["product"]),
    ("Back office", &["finance", "people", "legal"]),
    ("Leadership", &["exec"]),
];
/// How a role does a kind of work: its own job, nearby work at part of the pace, work nobody was hired for (engineers
/// only), by a skill of its own, when given a share of operations, when there is nothing to build, or not at all.
#[derive(Serialize)]
struct Cell {
    pace: f64,
    how: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    skill: Option<f64>,
}
fn cell(pace: f64, how: &'static str) -> Cell {
    Cell {
        pace,
        how,
        skill: None,
    }
}
#[derive(Serialize)]
pub struct Row {
    id: &'static str,
    /// pay against a developer's
    pay: f64,
    tasks: BTreeMap<&'static str, Cell>,
    /// reliability, security and database, and the work outside delivery
    more: BTreeMap<&'static str, Cell>,
}
/// Engineers, testers and designers help keep a product running when there is nothing to build.
fn helps(role: &Role) -> bool {
    matches!(role.dept, "eng" | "qa" | "design")
}
fn task(role: &Role, kind: &'static str) -> Cell {
    let pace = |k: &str| {
        TASKS
            .iter()
            .position(|t| *t == k)
            .map_or(0.0, |i| role.pace[i])
    };
    if can_do(role, kind) {
        return cell(1.0, "own");
    }
    if kind == "Run" && pace("Ops") > 0.0 {
        return cell(1.0, "share");
    }
    if kind == "Run" && helps(role) {
        return cell(1.0, "idle");
    }
    match pace(kind) {
        v if v > 0.0 => cell(v, "side"),
        _ if role.dept == "eng" => cell(0.5, "orphan"),
        _ => cell(0.0, "none"),
    }
}
/// Work paced by one skill, for a typical Regular: the pace against a skill of 100.
fn skilled(id: &str, role: &Role) -> [(&'static str, Cell); 3] {
    let typical = |k: usize| round(30.0 + 40.0 * role.w[k]);
    let [rel, sec, db] = starts(id, 2.0, typical(0), typical(2));
    let cell = |skill: f64, own: bool, times: f64| Cell {
        pace: if skill > 0.0 {
            (0.3 + skill / 100.0) / 1.3 * times
        } else {
            0.0
        },
        how: match skill > 0.0 {
            true if own => "own",
            true => "skill",
            false => "none",
        },
        skill: Some(skill),
    };
    let dba = id == "dba";
    [
        (
            "Reliability",
            cell(rel, id == "sre" || role.dept == "ops", 1.0),
        ),
        ("Security", cell(sec, role.dept == "security", 1.0)),
        ("Database", cell(db, dba, if dba { 1.0 } else { 0.5 })),
    ]
}
fn outside(role: &Role, kind: &str, depts: &[&str]) -> Cell {
    // designers also help marketing
    let idle = (kind == "Support" && helps(role)) || (kind == "Marketing" && role.dept == "design");
    match depts.contains(&role.dept) {
        true => cell(1.0, "own"),
        false if idle => cell(1.0, "idle"),
        false => cell(0.0, "none"),
    }
}
/// What the roles screen shows.
#[derive(Serialize)]
pub struct Page {
    rows: Vec<Row>,
    /// the smallest fit that takes a task: for one's own work, and for anything else
    fits: [f64; 2],
    /// part of the day each level of management spends leading
    leading: [f64; 8],
    /// output a team of 8 loses to coordination: alone, and with a lead whose leadership is 70
    lost: [f64; 2],
}
/// Every role there is in a year.
pub fn page(y: f64) -> Page {
    let roles = ROLES.iter().filter(|(id, _)| *id != "founder");
    let roles = roles.filter(|(id, _)| tables().roles.get(id).is_none_or(|r| y >= r.from));
    let rows = roles.map(|(id, role)| Row {
        id,
        pay: role_pay(id, y),
        tasks: TASKS.iter().map(|k| (*k, task(role, k))).collect(),
        more: (skilled(id, role).into_iter())
            .chain(OWN.iter().map(|(k, depts)| (*k, outside(role, k, depts))))
            .collect(),
    });
    Page {
        rows: rows.collect(),
        fits: [OWN_FIT, SIDE_FIT],
        leading: LEADING,
        lost: [0.0, 70.0].map(|lead| 1.0 - coordinated(8.0, lead)),
    }
}
