//! Freelancers and interns whose time runs out, the founder's own title, and the Estonian e-Residency
//! (`src/engine/employment.ts`, `src/engine/hiring.ts`, `src/engine/exec.ts`, `src/engine/eresidency.ts`).
use serde_json::json;

use crate::careers::{log_career, title};
use crate::crew::{department, is_c_level, is_founder};
use crate::feed::{feed, feed_by, msg};
use crate::js::{euros, fixed, pow, round};
use crate::json::Num;
use crate::leavers::let_go;
use crate::living::market_pay;
use crate::money::spend;
use crate::severance::engaged;
use crate::state::{GameState, GameStateMyRole, Person};
use crate::vacations::first_name;

/// Days an intern waits for an answer.
const INTERN_ANSWER: f64 = 14.0;

/// Skill points an intern gained during their internship.
pub fn intern_gained(p: &Person) -> f64 {
    p.gains
        .values()
        .fold(0.0, |a, v| a + v.iter().fold(0.0, |x, y| x + y.0))
}
/// Whether an intern accepts a permanent offer: how the internship went (morale and what they learned).
pub fn intern_accepts_offer(p: &Person) -> bool {
    *p.morale + (intern_gained(p) / 2.0).min(10.0) >= 75.0
}
/// A legal address and contact person in Estonia, a year, in 2015.
const ADDRESS: f64 = 200.0;

/// [#221] Freelance contracts about to end.
pub fn freelancers(s: &mut GameState) {
    let hr = |p: &Person| p.role == "recruiter" || p.role == "lawyer";
    if s.delegate.employment == Some(true) && s.people.iter().any(hr) {
        return;
    }
    for i in 0..s.people.len() {
        let p = &s.people[i];
        let Some(until) = p.until.map(|v| v.0) else {
            continue;
        };
        let left = until - *s.day;
        if is_founder(p) || engaged(s, p) != "freelance" || (left != 30.0 && left != 7.0) {
            continue;
        }
        let head = msg(
            "{{v0}}'s contract ends in {{v1}} days",
            &[("v0", first_name(p).into()), ("v1", left.into())],
        );
        let body = msg(
            "{{name}}'s freelance contract ends on {{date}}. Renew it for six months, or let it end and they leave.",
            &[
                ("name", p.name.clone().into()),
                ("date", s.day_text(until).into()),
            ],
        );
        let choices = vec![
            (
                msg("Renew for six months", &[]),
                json!({ "t": "renewFreelance", "id": p.id }),
            ),
            (msg("Let it end", &[]), json!({ "t": "noop" })),
        ];
        feed(s, "decision", head, body, Some(choices), None);
    }
}

/// Internships that end: you offer a job, or they leave.
pub fn interns(s: &mut GameState) {
    let day = *s.day;
    let over = |p: &&Person| p.intern_until.is_some_and(|d| day >= *d);
    let ids: Vec<String> = s.people.iter().filter(over).map(|p| p.id.clone()).collect();
    for id in ids {
        let Some(i) = s.people.iter().position(|p| p.id == id) else {
            continue;
        };
        if let Some(asked) = s.people[i].intern_ask {
            if day >= *asked + INTERN_ANSWER {
                let_go(s, &id);
            }
            continue;
        }
        let base = market_pay(0.0, s.year(), false);
        let p = &mut s.people[i];
        p.intern_ask = Some(Num(day));
        let gained = intern_gained(p);
        let potential = p.potential.map_or(1.0, |v| v.0);
        let offer = round((base * (0.9 + 0.1 * potential.min(2.0))) / 100.0) * 100.0;
        let head = msg(
            "{{name}}'s internship is over",
            &[("name", p.name.clone().into())],
        );
        let body = msg(
            "They gained {{v0}} skill points with you (learning speed ×{{v1}} from potential). Offer them a junior job at {{v2}}/month? Without an answer in {{days}} days, they leave.",
            &[
                ("v0", fixed(gained, 1).into()),
                ("v1", fixed(potential, 2).into()),
                ("v2", euros(offer).into()),
                ("days", INTERN_ANSWER.into()),
            ],
        );
        let choices = vec![
            (
                msg("Offer a job ({{v0}})", &[("v0", euros(offer).into())]),
                json!({ "t": "keepIntern", "id": id, "salary": Num(offer) }),
            ),
            (msg("Let them go", &[]), json!({ "t": "letGo", "id": id })),
        ];
        feed(s, "decision", head, body, Some(choices), None);
    }
}

/// Roles that are a C-level seat by themselves, whatever the ladder. A company has one of each.
pub fn top_role(role: &str) -> bool {
    matches!(role, "ceo" | "coo" | "cso")
}
/// The executive team's seats, and how many people a company usually has when it fills each.
pub const SEATS: [(&str, f64); 11] = [
    ("exec", 15.0),
    ("eng", 8.0),
    ("marketing", 12.0),
    ("sales", 12.0),
    ("finance", 20.0),
    ("people", 30.0),
    ("legal", 60.0),
    ("product", 25.0),
    ("coo", 40.0),
    ("security", 50.0),
    ("cso", 40.0),
];
/// The name of a seat in the executive team.
pub fn seat_name(seat: &str) -> Option<&'static str> {
    Some(match seat {
        "exec" => "CEO",
        "eng" => "CTO",
        "marketing" => "CMO",
        "sales" => "VP of Sales",
        "finance" => "CFO",
        "people" => "Head of People",
        "legal" => "General Counsel",
        "product" => "Chief Product Officer",
        "coo" => "COO",
        "cso" => "CSO",
        "security" => "CISO",
        _ => return None,
    })
}
/// Whether someone runs a seat's department.
fn in_seat(p: &Person, seat: &str) -> bool {
    let dept = department(&p.role);
    if matches!(seat, "coo" | "cso") {
        return p.role == seat;
    }
    !top_role(&p.role) && (dept == seat || (seat == "eng" && matches!(dept, "ops" | "qa")))
}
/// The seat the founder holds: chief executive unless they chose another or hired one.
pub fn my_seat(s: &GameState) -> Option<&str> {
    let seat = match &s.me_seat {
        None => "exec",
        Some(chosen) => chosen.as_deref()?,
    };
    let taken = if seat == "exec" {
        let ceo = |p: &Person| p.role == "ceo" && !is_founder(p);
        s.people.iter().any(ceo)
    } else {
        let all = s.people.iter().filter(|p| is_c_level(p));
        !seat.is_empty() && all.into_iter().any(|p| in_seat(p, seat))
    };
    (!taken).then_some(seat)
}
/// The title of someone in the executive team: the founder always has one.
pub fn seat_title(s: &GameState, p: &Person) -> Option<String> {
    Some(match p.role.as_str() {
        role if top_role(role) => role.to_uppercase(),
        _ if !is_founder(p) => return is_c_level(p).then(|| title(p)),
        _ => match my_seat(s).filter(|x| !x.is_empty()) {
            Some("exec") => "CEO".into(),
            Some(seat) => format!("Founder & {}", seat_name(seat).unwrap_or("Chair")),
            None => "Founder & Chair".into(),
        },
    })
}
/// Who answers for a seat: a hire, or the founder. A related head stands in when nobody has the title.
pub fn seat_holder<'a>(s: &'a GameState, seat: &str) -> Option<&'a Person> {
    let me = || s.people.iter().find(|p| is_founder(p));
    if seat == "exec" {
        let ceo = |p: &&Person| p.role == "ceo" && !is_founder(p);
        return s.people.iter().find(ceo).or_else(me);
    }
    let heads = || {
        let all = s.people.iter().filter(|p| is_c_level(p));
        all.filter(|p| in_seat(p, seat))
    };
    let named = heads().find(|p| seat_title(s, p).as_deref() == seat_name(seat));
    let hired = named.or_else(|| heads().next());
    hired.or_else(|| (my_seat(s) == Some(seat)).then(me).flatten())
}
/// Keeps the titles the founder has held in the company.
pub fn founder_title(s: &mut GameState) {
    let (Some(c), Some(i)) = (&s.company, s.founder()) else {
        return;
    };
    let name = c.name.clone();
    let held = seat_title(s, &s.people[i]).unwrap_or_default();
    let day = s.day;
    let from = s.reg_day.unwrap_or(day);
    let roles = s.my_roles.get_or_insert_default();
    if roles.is_empty() {
        let first = if *day - *from > 1.0 {
            "Founder".into()
        } else {
            held.clone()
        };
        roles.push(GameStateMyRole {
            day: from,
            title: first,
        });
    }
    if roles.last().is_some_and(|r| r.title == held) {
        return;
    }
    let text = format!("Now {held} of {name}");
    roles.push(GameStateMyRole { day, title: held });
    log_career(s, i, "seat", text, None);
}

/// [M148] The e-Residency card arrives, and a company in Estonia run from abroad pays for its address each year.
pub fn eresidency(s: &mut GameState) {
    let day = *s.day;
    if let Some(e) = s
        .eres
        .as_mut()
        .filter(|e| e.told != Some(true) && day >= *e.ready)
    {
        e.told = Some(true);
        let head = msg("Your e-Residency card is ready", &[]);
        let body = msg(
            "You collected the digital ID card at the Estonian embassy. You can now register an Estonian company (OÜ) online, sign documents and bank remotely.",
            &[],
        );
        feed_by(s, "good", head, body, "e-Residency (Republic of Estonia)");
    }
    let c = s.company.as_ref().filter(|c| c.cc.as_deref() == Some("EE"));
    let since = c.and_then(|c| c.reg_day).map(|d| day - *d);
    if since.is_some_and(|d| d > 0.0 && d % 365.0 == 0.0) && s.head_country() != "EE" {
        let fee = round(ADDRESS * pow(1.025, s.year() - 2015.0));
        let note = "Contact person and legal address in Estonia".into();
        spend(s, "Legal & admin|Legal address", fee, note, false);
    }
}
