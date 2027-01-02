//! [M120] The quarterly all-hands: the closed quarter's top performers, and the mail that invites you to hold it.
use serde_json::json;

use crate::careers::{log_career, standings};
use crate::crew::{department, is_founder};
use crate::feed::{Value, feed, join, msg};
use crate::js::{euros, pow, round};
use crate::json::Num;
use crate::quarter::{Quarter, goals, quarters};
use crate::state::{FeedMessage, GameState, QStar};

const MEDALS: [&str; 3] = ["🥇", "🥈", "🥉"];
/// Quarters whose stars are kept.
const KEPT: usize = 40;
/// What an all-hands costs a head, in 1998.
const PER_HEAD: f64 = 10.0;

fn is(key: &str) -> FeedMessage {
    msg(key, &[])
}
fn group_of(dept: &str) -> &'static str {
    match dept {
        "eng" | "qa" => "Engineering",
        "design" => "Design",
        "support" => "Support",
        "marketing" => "Marketing",
        "sales" => "Sales",
        "ops" => "Operations",
        "product" => "Product",
        "finance" => "Finance",
        "people" => "People",
        _ => "Other",
    }
}
/// The best three of each organisation, or of each department outside one, by how far they stand out in their own.
pub fn stars(s: &GameState) -> Vec<QStar> {
    let all = standings(s);
    let mut out = Vec::new();
    for p in s.people.iter().filter(|p| !is_founder(p)) {
        let Some(x) = all.of(p) else { continue };
        let team = s.teams.iter().find(|t| t.members.contains(&p.id));
        let org = team.and_then(|t| s.orgs.iter().flatten().find(|o| o.teams.contains(&t.id)));
        out.push(QStar {
            id: p.id.clone(),
            name: p.name.clone(),
            role: p.role.clone(),
            group: org.map_or_else(|| group_of(department(&p.role)).into(), |o| o.name.clone()),
            pct: Num(x.pct),
            peers: Num(x.peers),
            why: String::new(),
        });
    }
    out.sort_by(|a, b| b.pct.total_cmp(&a.pct));
    let mut by: Vec<Vec<QStar>> = Vec::new();
    for x in out {
        match by.iter_mut().find(|g| g[0].group == x.group) {
            Some(g) if g.len() < MEDALS.len() => g.push(x),
            Some(_) => {}
            None => by.push(vec![x]),
        }
    }
    by.concat()
}

/// The quarter that ended yesterday, on the first day of a new one.
fn just_closed(s: &GameState) -> Option<String> {
    let (_, m, d) = s.date()?.parts();
    let first = d == 1 && (m - 1) % 3 == 0;
    first.then(|| quarters(s).into_iter().nth(1)).flatten()
}

/// On the first day of a quarter: medals for the one that closed, and an invitation to hold the all-hands.
pub fn all_hands(s: &mut GameState) {
    let Some(q) = just_closed(s).filter(|_| s.company.is_some() && *s.day >= 2.0) else {
        return;
    };
    if s.q_stars.as_ref().is_some_and(|all| all.contains_key(&q)) {
        return;
    }
    let best = stars(s);
    let kept = s.q_stars.get_or_insert_default();
    kept.insert(q.clone(), best.clone());
    if kept.len() > KEPT {
        let oldest = kept.iter().map(|(k, _)| k).min().cloned();
        oldest.map(|k| kept.shift_remove(&k));
    }
    let mut medal = 0;
    for (n, x) in best.iter().enumerate() {
        medal = if n > 0 && best[n - 1].group == x.group {
            medal + 1
        } else {
            0
        };
        if let Some(i) = s.people.iter().position(|p| p.id == x.id) {
            let place = medal + 1;
            let t = format!(
                "{} Top {place} in {} · {} all-hands",
                MEDALS[medal], x.group, q
            );
            log_career(s, i, "star", t, None);
        }
    }
    let staff = s.people.iter().filter(|p| !is_founder(p)).count() as f64;
    if staff == 0.0 {
        return;
    }
    let Some(report) = Quarter::new(s, &q) else {
        return;
    };
    let mut top = report.headlines(s, None);
    top.truncate(3);
    let first = |i: &usize| *i == 0 || best[*i - 1].group != best[*i].group;
    let first = (0..best.len()).filter(first).take(4);
    let medals: Vec<_> = first
        .map(|i| format!("{} {} ({})", MEDALS[0], best[i].name, best[i].group))
        .collect();
    let goals: Value = match goals(s, &q).avg {
        Some(v) => {
            let v = [("v0", round(v * 100.0).into())];
            msg(" Leadership delivered {{v0}}% of its goals.", &v).into()
        }
        None => "".into(),
    };
    let rest = best.len() - medals.len();
    let more: Value = if rest > 0 {
        msg(" and {{v0}} more", &[("v0", (rest as f64).into())]).into()
    } else {
        "".into()
    };
    let winners: Value = if medals.is_empty() {
        "".into()
    } else {
        let v = [("v0", medals.join(", ").into()), ("v1", more)];
        msg("\n\nTop performers: {{v0}}{{v1}}.", &v).into()
    };
    let cost = round((PER_HEAD * pow(1.025, s.year() - 1998.0) * staff) / 10.0) * 10.0;
    let said = join("{{a}} {{b}}", top).unwrap_or_else(|| is("A quiet quarter."));
    let body = msg(
        "{{v0}}{{v1}}{{v2}}\n\nCompany → All hands has the numbers, products, goals, notes from each C-level and the medals. Hold it there on stage, with your staff's questions, or quickly from here: {{v3}}, morale up to +2 for everyone.",
        &[
            ("v0", said.into()),
            ("v1", goals),
            ("v2", winners),
            ("v3", euros(cost).into()),
        ],
    );
    let head = msg("Your {{q}} all-hands is ready", &[("q", q.into())]);
    let hold = json!({ "t": "holdEvent", "k": "allhands" });
    let choices = vec![
        (is("Hold it quickly"), hold),
        (is("Not this time"), json!({ "t": "noop" })),
    ];
    feed(s, "decision", head, body, Some(choices), None);
}
