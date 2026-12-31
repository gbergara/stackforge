//! The People team's monthly warning about who may leave (`peopleOpsTick` in `src/engine/hr.ts`).
use crate::careers::{quit_chance, role_label};
use crate::crew::{department, is_founder};
use crate::feed::{Value, feed, join, msg};
use crate::hr::keeps;
use crate::js::{pow, round};
use crate::people_page::case;
use crate::state::{FeedMessage, GameState, Person};

/// Chance of leaving within a year that gets someone in the warning, and one that makes it urgent.
const AT_RISK: f64 = 0.3;
const URGENT: f64 = 0.5;
const LISTED: usize = 12;

/// The first of the best, as sorting from high to low would leave it.
fn first_max<'a>(
    all: impl Iterator<Item = &'a Person>,
    key: impl Fn(&Person) -> (f64, f64),
) -> Option<&'a Person> {
    let better = |a: (f64, f64), b: (f64, f64)| a.0 > b.0 || (a.0 == b.0 && a.1 > b.1);
    all.reduce(|a, b| if better(key(b), key(a)) { b } else { a })
}
/// Who heads People: its most senior manager, or the most senior of them.
pub fn head(s: &GameState) -> Option<&Person> {
    let level = |p: &Person| (*p.level, 0.0);
    let people = || s.people.iter().filter(|p| department(&p.role) == "people");
    first_max(people().filter(|p| p.track == "mgr"), level).or_else(|| first_max(people(), level))
}
/// Who signs it: someone in People, the most senior manager, or you.
fn sender(s: &GameState) -> Option<&Person> {
    let managers = s
        .people
        .iter()
        .filter(|p| !is_founder(p) && p.track == "mgr");
    head(s)
        .or_else(|| first_max(managers, |p| (*p.level, *p.lead)))
        .or_else(|| s.people.iter().find(|p| is_founder(p)))
}

/// On the 1st: a list of who may leave within a year, and why.
pub fn warning(s: &mut GameState) {
    let Some((y, m, 1)) = s.date().map(|d| d.parts()) else {
        return;
    };
    if s.company.is_none() {
        return;
    }
    let month = format!("{y}-{m:02}");
    if s.people_ops_month.as_ref() == Some(&month) {
        return;
    }
    s.people_ops_month = Some(month);
    let kept = keeps(s);
    let staff = s.people.iter().filter(|p| !is_founder(p));
    let risk = |p: &Person| 1.0 - pow(1.0 - quit_chance(s, p, kept), 12.0);
    let mut all: Vec<(&Person, f64)> = staff.map(|p| (p, risk(p))).collect();
    all.retain(|(_, risk)| *risk >= AT_RISK);
    all.sort_by(|a, b| b.1.total_cmp(&a.1));
    all.truncate(LISTED);
    if all.is_empty() {
        return;
    }
    let line = |(p, risk): &(&Person, f64)| {
        let (why, mut help) = case(s, p);
        help.truncate(2);
        let list = |all: Vec<FeedMessage>| {
            let all = join("{{a}}; {{b}}", all);
            all.map_or_else(|| "".into(), Value::from)
        };
        let help = list(help.into_iter().map(|x| x.l).collect());
        let help = msg(". Help: {{list}}", &[("list", help)]);
        msg(
            "{{name}} ({{role}}): {{pct}}% risk — {{reasons}}{{fixes}}",
            &[
                ("name", p.name.clone().into()),
                ("role", role_label(&p.role).into()),
                ("pct", round(risk * 100.0).into()),
                ("reasons", list(why)),
                ("fixes", help.into()),
            ],
        )
    };
    let n = all.len() as f64;
    let urgent = all.iter().any(|(_, risk)| *risk >= URGENT);
    let lines = join("{{a}}\n{{b}}", all.iter().map(line).collect());
    let lines = lines.map_or_else(|| "".into(), Value::from);
    let from = sender(s).map_or_else(
        || msg("People Ops", &[]),
        |p| msg("{{name}} · People Ops", &[("name", p.name.clone().into())]),
    );
    let head = msg(
        "Monthly People Ops warning: {{n}} at risk of leaving",
        &[("n", n.into())],
    );
    let body = msg(
        "{{lines}}\n\nOpen Team → People care to see everyone and use the retention tools: raises, promotions, hybrid work, perks and their cards.",
        &[("lines", lines)],
    );
    let kind = if urgent { "bad" } else { "" };
    feed(s, kind, head, body, None, Some(from));
}
