//! The People team's monthly warning about who may leave (`peopleOpsTick` in `src/engine/hr.ts`).
use crate::careers::{quit_chance, role_label};
use crate::crew::{department, is_founder};
use crate::feed::{Value, feed, join, msg};
use crate::hr::keeps;
use crate::js::{pow, round, text};
use crate::state::{GameState, Person};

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
/// Who signs it: someone in People, the most senior manager, or you.
fn sender(s: &GameState) -> Option<&Person> {
    let level = |p: &Person| (*p.level, 0.0);
    let people = || s.people.iter().filter(|p| department(&p.role) == "people");
    let managers = s
        .people
        .iter()
        .filter(|p| !is_founder(p) && p.track == "mgr");
    first_max(people().filter(|p| p.track == "mgr"), level)
        .or_else(|| first_max(people(), level))
        .or_else(|| first_max(managers, |p| (*p.level, *p.lead)))
        .or_else(|| s.people.iter().find(|p| is_founder(p)))
}

/// Why someone may leave, and what would help.
fn case(s: &GameState, p: &Person) -> (Vec<String>, Vec<String>) {
    let (mut why, mut help) = (Vec::new(), Vec::new());
    let since = |d: Option<crate::json::Num>| d.map(|d| *s.day - *d);
    let pay = *p.salary / s.local_market(p, *p.level);
    if *p.morale < 55.0 {
        why.push(format!("low morale ({})", text(round(*p.morale))));
    }
    if pay < 0.9 {
        let more = (((1.0 / pay - 1.0) * 100.0).ceil() + 1.0).min(50.0);
        let under = round((1.0 - pay) * 100.0);
        why.push(format!("paid {}% under market", text(under)));
        help.push(format!("Raise {}% to market", text(more)));
    }
    if let Some(days) = since(p.ready_since).filter(|d| *d > 60.0) {
        why.push(format!("ready for promotion for {} days", text(days)));
        help.push("Promote".into());
    }
    let refused = p.refused.filter(|d| **d != 0.0);
    if since(refused).is_some_and(|d| d < 180.0) {
        why.push("you turned down their promotion".into());
    }
    if since(p.acquired).is_some_and(|d| d < 730.0) {
        why.push("joined through an acquisition (they leave twice as often at first)".into());
    }
    if *p.fatigue > 60.0 {
        why.push(format!("exhausted (fatigue {})", text(round(*p.fatigue))));
    }
    if p.mode.as_deref().unwrap_or("onsite") == "onsite" && *p.morale < 60.0 {
        why.push("works on-site every day".into());
        help.push("Offer hybrid".into());
    }
    if *p.morale < 55.0 && help.is_empty() {
        help.push("Perks".into());
    }
    help.push("Open their card".into());
    (why, help)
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
        let help = msg(". Help: {{list}}", &[("list", help.join("; ").into())]);
        msg(
            "{{name}} ({{role}}): {{pct}}% risk — {{reasons}}{{fixes}}",
            &[
                ("name", p.name.clone().into()),
                ("role", role_label(&p.role).into()),
                ("pct", round(risk * 100.0).into()),
                ("reasons", why.join("; ").into()),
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
