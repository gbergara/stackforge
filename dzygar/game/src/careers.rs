//! Titles, output against colleagues, promotions, notices and the day's morale.
use serde::Serialize;
use serde_json::json;

use crate::crew::{Roster, TOP_MANAGER, department, is_founder, lead_share, role_of};
use crate::feed::{feed, join, msg};
use crate::hr;
use crate::ids::next_to;
use crate::js::{euros, exp, ln, round};
use crate::json::{Json, Map, Num};
use crate::leavers::{depart, first_word, let_go};
use crate::living::band;
use crate::managers;
use crate::morale;
use crate::notice;
use crate::severance::severance;
use crate::staff::top_role;
use crate::state::{CareerEv, FeedMessage, GameState, Person};
use crate::tables::tables;

pub const LEVELS: [&str; 9] = [
    "Junior",
    "Regular",
    "Senior",
    "Staff",
    "Senior Staff",
    "Principal",
    "Senior Principal",
    "Distinguished",
    "Fellow",
];
const MANAGERS: [&str; 8] = [
    "",
    "",
    "",
    "Team Lead",
    "Manager",
    "Senior Manager",
    "Director",
    "Executive",
];
const TOP_LEVEL: f64 = 8.0;
/// The name of an expert level.
pub fn level_name(level: f64) -> &'static str {
    LEVELS.get(level as usize).copied().unwrap_or_default()
}
/// The skill each level asks for.
pub const LEVEL_BAR: [f64; 9] = [1.0, 40.0, 60.0, 80.0, 85.0, 90.0, 94.0, 97.0, 99.0];
/// The leadership each management level asks for.
pub const LEAD_BAR: [f64; 8] = [0.0, 0.0, 0.0, 40.0, 60.0, 70.0, 80.0, 90.0];
/// Days in a level before the next.
const TENURE: [f64; 8] = [180.0, 365.0, 540.0, 730.0, 1095.0, 1095.0, 1460.0, 1825.0];
/// Lines of a work record that count things, not days.
const COUNTERS: [&str; 3] = ["Bugs fixed", "Features shipped", "Contracts delivered"];
pub const CRAFTS: [&str; 4] = ["Programming", "Design", "Operations", "Sales"];
/// Days before someone asks again after a no.
const ASK_AGAIN: f64 = 120.0;

fn manages(p: &Person) -> bool {
    p.track == "mgr"
}
pub fn role_label(role: &str) -> &'static str {
    tables().roles.get(role).map_or("", |r| &r.l)
}
fn step(names: &[&'static str], level: f64) -> &'static str {
    names[(level.max(0.0) as usize).min(names.len() - 1)]
}
pub fn manager_title(role: &str, level: f64) -> String {
    let titles = match (role, department(role)) {
        (top, _) if top_role(top) => return top.to_uppercase(),
        _ if level < 4.0 => return format!("Team Lead · {}", role_label(role)),
        (_, "eng") => [
            "Engineering Manager",
            "Senior Engineering Manager",
            "Engineering Director",
            "CTO",
        ],
        (_, "ops") => [
            "Infrastructure Manager",
            "Senior Infrastructure Manager",
            "Head of Infrastructure",
            "CTO",
        ],
        (_, "qa") => [
            "QA Manager",
            "Senior QA Manager",
            "QA Director",
            "Head of Quality",
        ],
        (_, "design") => [
            "Design Manager",
            "Senior Design Manager",
            "Design Director",
            "Head of Design",
        ],
        (_, "product") => [
            "Product Manager",
            "Senior Product Manager",
            "Head of Product",
            "Chief Product Officer",
        ],
        (_, "security") => [
            "Security Manager",
            "Senior Security Manager",
            "Security Director",
            "CISO",
        ],
        (_, "sales") => [
            "Sales Manager",
            "Senior Sales Manager",
            "Sales Director",
            "VP of Sales",
        ],
        (_, "marketing") => [
            "Marketing Manager",
            "Senior Marketing Manager",
            "Marketing Director",
            "CMO",
        ],
        (_, "support") => [
            "Support Manager",
            "Senior Support Manager",
            "Support Director",
            "Head of Customer Success",
        ],
        (_, "finance") => [
            "Finance Manager",
            "Senior Finance Manager",
            "Finance Director",
            "CFO",
        ],
        (_, "people") => [
            "People Manager",
            "Senior People Manager",
            "People Director",
            "Head of People",
        ],
        (_, "legal") => [
            "Legal Manager",
            "Senior Legal Manager",
            "Head of Legal",
            "General Counsel",
        ],
        _ => ["Manager", "Senior Manager", "Director", "Executive"],
    };
    step(&titles, level - 4.0).into()
}
/// The title of a job post.
pub fn post_title(role: &str, level: f64, manager: bool) -> String {
    if manager && level >= 3.0 {
        return manager_title(role, level);
    }
    format!("{} {}", step(&LEVELS, level), role_label(role))
}
/// Someone's job title. The founder's depends on the seat they hold, so it is not for them.
pub fn title(p: &Person) -> String {
    let role = role_label(&p.role);
    if top_role(&p.role) {
        return p.role.to_uppercase();
    }
    if manages(p) && *p.level >= 4.0 {
        return manager_title(&p.role, *p.level);
    }
    if p.intern_until.is_some() {
        return format!("Intern · {role}");
    }
    if manages(p) && *p.level >= 3.0 {
        return format!("{} · {role}", step(&MANAGERS, *p.level));
    }
    format!("{} {role}", step(&LEVELS, *p.level))
}
pub fn next_title(p: &Person) -> String {
    let next = *p.level + 1.0;
    if manages(p) && next >= 3.0 {
        manager_title(&p.role, next.min(TOP_MANAGER))
    } else {
        step(&LEVELS, next).into()
    }
}

/// The skill someone is judged on: its name and value.
pub fn craft(p: &Person) -> (String, f64) {
    let role = role_of(&p.role);
    let v = role.craft(p);
    match role.dept {
        "support" => return ("Support".into(), v),
        "founder" => {
            let best = p.sk.iter().position(|x| **x == v).unwrap_or(0);
            return (CRAFTS[best].into(), v);
        }
        _ => {}
    }
    let total = role.w.iter().fold(0.0, |a, x| a + x);
    let total = if total == 0.0 { 1.0 } else { total };
    let mut used = (0..4).filter(|k| role.w[*k] / total > 0.001);
    if let (Some(only), None) = (used.next(), used.next()) {
        return (CRAFTS[only].into(), v);
    }
    let label = role_label(&p.role);
    let lower = label.to_lowercase();
    let short = [" dev", " engineer", " specialist"]
        .iter()
        .find(|end| lower.ends_with(*end))
        .map_or(label, |end| &label[..label.len() - end.len()]);
    (format!("{short} skill"), v)
}
pub struct Bar {
    pub what: String,
    pub has: f64,
    pub need: f64,
}
pub fn bar(p: &Person, level: f64) -> Bar {
    if manages(p) && level >= 3.0 {
        return Bar {
            what: "Leadership".into(),
            has: *p.lead,
            need: LEAD_BAR[level.min(TOP_MANAGER) as usize],
        };
    }
    let (what, has) = craft(p);
    let need = LEVEL_BAR[level.min(TOP_LEVEL) as usize];
    Bar { what, has, need }
}
pub fn top_level(p: &Person) -> f64 {
    if manages(p) { TOP_MANAGER } else { TOP_LEVEL }
}
/// Good enough for the next level.
pub fn eligible(p: &Person) -> bool {
    if is_founder(p) || p.intern_until.is_some() || *p.level >= top_level(p) {
        return false;
    }
    let b = bar(p, *p.level + 1.0);
    b.has >= b.need
}
/// Days someone has been ready for a promotion they don't have.
pub fn next_step_ready(s: &GameState, p: &Person) -> f64 {
    p.ready_since.map_or(0.0, |d| *s.day - *d)
}
/// Who already holds the top job this promotion leads to.
pub fn seat_taken<'a>(s: &'a GameState, p: &Person) -> Option<(&'a Person, String)> {
    if !manages(p) || *p.level + 1.0 < TOP_MANAGER {
        return None;
    }
    let t = manager_title(&p.role, TOP_MANAGER);
    let holds = |x: &&Person| {
        x.id != p.id
            && manages(x)
            && *x.level >= TOP_MANAGER
            && manager_title(&x.role, TOP_MANAGER) == t
    };
    s.people.iter().find(holds).map(|x| (x, t.clone()))
}
pub fn can_promote(s: &GameState, p: &Person) -> bool {
    let tenure = TENURE[(*p.level as usize).min(TENURE.len() - 1)];
    eligible(p) && *s.day - *p.level_since >= tenure && seat_taken(s, p).is_none()
}

/// Output against the others in a department.
pub struct Standing {
    /// share of colleagues they do better than
    pub pct: f64,
    pub peers: f64,
    pub mean: f64,
    pub rate: f64,
}
/// Days of work done per day worked.
fn output(p: &Person) -> f64 {
    let days = p
        .rec
        .iter()
        .filter(|(k, _)| !COUNTERS.contains(&k.as_str()));
    days.fold(0.0, |a, (_, v)| a + v.0) / p.work_days.max(20.0)
}
/// The output of every department's settled people, added up.
pub struct Peers<F> {
    all: Vec<(&'static str, f64, f64, f64)>,
    value: F,
}
fn settled(p: &Person) -> bool {
    !is_founder(p) && *p.work_days >= 20.0
}
impl<F: Fn(&Person) -> f64> Peers<F> {
    fn new<'a>(people: impl Iterator<Item = &'a Person>, value: F) -> Self {
        let mut all: Vec<(&'static str, f64, f64, f64)> = Vec::new();
        for x in people.filter(|x| settled(x)) {
            let dept = department(&x.role);
            let at = all.iter().position(|a| a.0 == dept).unwrap_or_else(|| {
                all.push((dept, 0.0, 0.0, 0.0));
                all.len() - 1
            });
            let v = value(x);
            let (_, n, sum, squares) = &mut all[at];
            *n += 1.0;
            *sum += v;
            *squares += v * v;
        }
        Self { all, value }
    }
    /// Someone against the rest of their department.
    pub fn of(&self, p: &Person) -> Option<Standing> {
        if *p.work_days < 20.0 {
            return None;
        }
        let dept = department(&p.role);
        let &(_, n, sum, squares) = self.all.iter().find(|a| a.0 == dept)?;
        let rate = (self.value)(p);
        let inside = settled(p);
        let (own, own_square) = if inside {
            (rate, rate * rate)
        } else {
            (0.0, 0.0)
        };
        let peers = if inside { n - 1.0 } else { n };
        if peers < 2.0 {
            return None;
        }
        let mean = (sum - own) / peers;
        let spread = ((squares - own_square) / peers - mean * mean)
            .max(0.0)
            .sqrt();
        let sd = match spread.max(mean * 0.25) {
            0.0 => 1.0,
            v => v,
        };
        // the normal curve, close enough as a logistic one
        let pct = 1.0 / (1.0 + exp(-1.702 * ((rate - mean) / sd)));
        Some(Standing {
            pct,
            peers,
            mean,
            rate,
        })
    }
}
fn standing(s: &GameState, p: &Person, value: impl Fn(&Person) -> f64) -> Option<Standing> {
    let dept = department(&p.role);
    let near = s.people.iter().filter(|x| department(&x.role) == dept);
    Peers::new(near, value).of(p)
}
/// Everyone's output, for rules that look at the whole company.
pub fn standings(s: &GameState) -> Peers<fn(&Person) -> f64> {
    Peers::new(s.people.iter(), output)
}
pub fn performance(s: &GameState, p: &Person) -> Option<Standing> {
    standing(s, p, output)
}
/// In probation, output counts against what their skill promises.
pub fn probation_performance(s: &GameState, p: &Person) -> Option<Standing> {
    standing(s, p, |x| {
        output(x) / (0.3 + role_of(&x.role).craft(x) / 100.0)
    })
}

pub fn log_career(s: &mut GameState, i: usize, k: &str, t: String, was: Option<f64>) {
    let day = s.day;
    let p = &mut s.people[i];
    let sal = p.salary;
    let log = p.log.get_or_insert_default();
    log.push(CareerEv {
        d: day,
        k: k.into(),
        t,
        sal,
        was: was.filter(|w| *w != *sal).map(Num),
    });
    let extra = log.len().saturating_sub(200);
    log.drain(..extra);
    p.log_sal = Some(sal);
}

pub fn promotion_case(s: &GameState, p: &Person) -> FeedMessage {
    let counts = |k: &str| COUNTERS.contains(&k);
    let mut work: Vec<_> = p.rec.iter().filter(|(k, _)| !counts(k)).collect();
    work.sort_by(|a, b| b.1.0.total_cmp(&a.1.0));
    let line = |(k, v): &(&String, &Num)| {
        msg(
            "{{days}} days of {{work}}",
            &[
                ("days", round(v.0).into()),
                ("work", k.to_lowercase().into()),
            ],
        )
    };
    let lines: Vec<_> = work.iter().take(3).map(line).collect();
    let work = join("{{a}}, {{b}}", lines).unwrap_or_else(|| msg("little measurable work", &[]));
    let counted = COUNTERS.iter().filter_map(|k| {
        let n = p.rec.get(*k).filter(|n| ***n >= 1.0)?;
        let things = k.to_lowercase();
        Some(msg(
            "{{n}} {{things}}",
            &[("n", round(**n).into()), ("things", things.into())],
        ))
    });
    let record = match join("{{a}}, {{b}}", counted.collect()) {
        Some(b) => msg("{{a}}; {{b}}", &[("a", work.into()), ("b", b.into())]),
        None => work,
    };
    let b = bar(p, *p.level + 1.0);
    let mut lines = vec![msg(
        "In {{months}} months as {{title}}: {{record}}. {{skill}} {{score}} meets the {{next}} bar ({{need}}).",
        &[
            ("months", round((*s.day - *p.rec_since) / 30.0).into()),
            ("title", title(p).into()),
            ("record", record.into()),
            ("skill", b.what.into()),
            ("score", b.has.floor().into()),
            ("next", next_title(p).into()),
            ("need", b.need.into()),
        ],
    )];
    if let Some(pf) = performance(s, p) {
        let key = if department(&p.role) == "eng" {
            "Output per day is in the top {{percent}}% of {{count}} engineers."
        } else {
            "Output per day is in the top {{percent}}% of {{count}} peers."
        };
        lines.push(msg(
            key,
            &[
                ("percent", round((1.0 - pf.pct) * 100.0).max(1.0).into()),
                ("count", (pf.peers + 1.0).into()),
            ],
        ));
    }
    if let Some(no) = p.refused.filter(|d| **d != 0.0) {
        lines.push(msg(
            "You said no {{n}} days ago.",
            &[("n", (*s.day - *no).into())],
        ));
    }
    join("{{a}} {{b}}", lines).unwrap_or_default()
}

fn close_promotion_questions(s: &mut GameState, id: &str) {
    for f in s.feed.iter_mut().filter(|f| f.done != Some(true)) {
        let about = |c: &crate::state::FeedItemChoice| {
            let text = |k: &str| c.action.get(k).and_then(Json::as_str);
            matches!(text("t"), Some("promote" | "refusePromo")) && text("id") == Some(id)
        };
        if f.choices.iter().flatten().any(about) {
            f.done = Some(true);
        }
    }
}

/// Whether they were turned down in the last half year.
pub fn turned_down(s: &GameState, p: &Person) -> bool {
    p.refused.is_some_and(|d| *d != 0.0 && *s.day - *d < 180.0)
}
pub fn refuse_promotion(s: &mut GameState, i: usize) {
    if !eligible(&s.people[i]) {
        return;
    }
    let good = performance(s, &s.people[i]).is_some_and(|pf| pf.pct > 0.7);
    let day = s.day;
    s.people[i].refused = Some(day);
    let text = format!("You said no to a promotion to {}", next_title(&s.people[i]));
    log_career(s, i, "no", text, None);
    let p = &mut s.people[i];
    p.ready_since = Some(day);
    *p.morale = (*p.morale - if good { 14.0 } else { 7.0 }).clamp(1.0, 100.0);
}
/// What someone asks for the next level: at least 10% more, and half the way to its market pay.
pub fn wanted_pay(s: &GameState, p: &Person) -> f64 {
    let market = s.local_market(p, (*p.level + 1.0).min(top_level(p)));
    let pay = *p.salary;
    let ambitious = if p.trait_ == "Ambitious" { 1.05 } else { 1.0 };
    let want = (pay * 1.1).max(pay + 0.5 * (0.9 * market - pay)) * ambitious;
    round(want.min(pay * 1.4) / 50.0) * 50.0
}
/// The chance someone takes a promotion at a pay: sure at what they asked for, about 88% at just under ([M36]).
pub fn accepts(s: &GameState, p: &Person, pay: f64) -> f64 {
    let want = wanted_pay(s, p);
    if pay < *p.salary {
        return 0.0;
    }
    if pay >= want || p.counter.is_some_and(|c| pay >= *c) {
        return 1.0;
    }
    1.0 / (1.0 + exp(-(14.0 * ln(pay / want.max(1.0)) + 2.0)))
}
/// Promotes someone one level at the pay they ask for, if they are ready and the job is free.
pub fn promote(s: &mut GameState, i: usize) {
    promote_as(s, i, None, None);
}
/// The same on a ladder and at a pay you choose: below what they ask, they may say no.
pub fn promote_as(
    s: &mut GameState,
    i: usize,
    track: Option<String>,
    salary: Option<f64>,
) -> Option<FeedMessage> {
    let p = &s.people[i];
    if !eligible(p) {
        return None;
    }
    if track.as_deref() == Some("mgr") && p.track == "ic" {
        to_management(s, i);
        return None;
    }
    if let Some((who, t)) = seat_taken(s, p) {
        return Some(msg(
            "{{name}} is already {{t}}.",
            &[("name", who.name.as_str().into()), ("t", t.into())],
        ));
    }
    let want = wanted_pay(s, p);
    let pay = salary.map_or(want, |v| round(v / 50.0) * 50.0);
    let (id, before) = (p.id.clone(), *p.salary);
    if pay < before {
        return Some(msg("A promotion can't come with a pay cut.", &[]));
    }
    let odds = accepts(s, p, pay);
    if odds < 1.0 && !s.rng().chance(odds) {
        return Some(wants_more(s, i, track, pay, want));
    }
    close_promotion_questions(s, &id);
    let day = s.day;
    let p = &mut s.people[i];
    p.counter = None;
    *p.level += 1.0;
    p.level_since = day;
    if let Some(t) = track {
        p.track = t;
    }
    p.salary = Num(pay);
    let new_title = title(p);
    let heads = manages(p) && *p.level >= TOP_MANAGER;
    log_career(
        s,
        i,
        "promo",
        format!("Promoted to {new_title}"),
        Some(before),
    );
    if heads {
        // [M116] a C-level joins the leadership, not a team
        s.teams
            .iter_mut()
            .for_each(|t| t.members.retain(|m| *m != id));
    }
    let p = &mut s.people[i];
    let glad = (12.0 + 60.0 * ln(pay / want)).clamp(2.0, 22.0);
    *p.morale = (*p.morale + glad).clamp(0.0, 100.0);
    p.ready_since = None;
    p.refused = None;
    p.notice = None;
    p.rec = Map::new();
    p.rec_since = day;
    p.work_days = Num(0.0);
    let name = p.name.clone();
    let pct = round((pay / before - 1.0) * 100.0);
    let mood = if pay >= want {
        "Morale is up."
    } else {
        "Glad of the title, less of the pay."
    };
    let change = if pct == 0.0 {
        msg("Same salary", &[])
    } else {
        msg(
            "+{{pct}}% salary, {{before}} → {{now}}",
            &[
                ("pct", pct.into()),
                ("before", euros(before).into()),
                ("now", euros(pay).into()),
            ],
        )
    };
    let title = msg(
        "{{name}} promoted to {{v1}}",
        &[("name", name.into()), ("v1", new_title.into())],
    );
    let body = msg(
        "{{pay}}. {{mood}}",
        &[("pay", change.into()), ("mood", msg(mood, &[]).into())],
    );
    feed(s, "good", title, body, None, None);
    None
}
fn wants_more(
    s: &mut GameState,
    i: usize,
    track: Option<String>,
    pay: f64,
    want: f64,
) -> FeedMessage {
    let p = &s.people[i];
    let (id, name, next) = (p.id.clone(), p.name.clone(), next_title(p));
    let now = *p.salary;
    let first = p.counter.is_none();
    close_promotion_questions(s, &id);
    if first {
        let (a, b) = (euros(pay), euros(want));
        let note = format!("Turned down {a} for {next}: wanted {b}");
        log_career(s, i, "no", note, None);
    }
    s.people[i].counter = Some(Num(want));
    let head = msg(
        "{{name}} wants more for the new role",
        &[("name", name.as_str().into())],
    );
    let body = msg(
        "{{v0}} for {{v1}} isn't enough: they'd take it for {{v2}} (now {{v3}}).",
        &[
            ("v0", euros(pay).into()),
            ("v1", next.into()),
            ("v2", euros(want).into()),
            ("v3", euros(now).into()),
        ],
    );
    let mut yes = json!({ "t": "promote", "id": id, "salary": Num(want) });
    if let Some(t) = track {
        yes["track"] = json!(t);
    }
    let choices = vec![
        (msg("Promote at {{v0}}", &[("v0", euros(want).into())]), yes),
        (msg("Not now", &[]), json!({ "t": "refusePromo", "id": id })),
    ];
    feed(s, "decision", head, body, Some(choices), None);
    msg(
        "{{v0}} turned it down: they want {{v1}}.",
        &[("v0", first_word(&name).into()), ("v1", euros(want).into())],
    )
}
/// From expert to manager: a senior with some leadership.
pub fn to_management(s: &mut GameState, i: usize) -> Option<FeedMessage> {
    let p = &s.people[i];
    if is_founder(p) || p.track != "ic" || *p.level < 2.0 || *p.lead < LEAD_BAR[3] {
        return cant_lead();
    }
    let before = *p.salary;
    let day = s.day;
    let pid = p.id.clone();
    let p = &mut s.people[i];
    p.track = "mgr".into();
    if *p.level < 3.0 {
        p.level = Num(3.0);
        p.salary = Num(round(before * band(3.0, false) / band(2.0, false) / 100.0) * 100.0);
    } else if *p.level > 4.0 {
        p.level = Num(4.0);
    }
    p.level_since = day;
    p.ready_since = None;
    *p.morale = (*p.morale + 10.0).clamp(0.0, 100.0);
    let (name, new) = (p.name.clone(), title(p));
    let note = format!("Moved to management as {new}");
    log_career(s, i, "mgr", note, Some(before));
    let head = msg(
        "{{name}} is now {{v1}}",
        &[("name", name.into()), ("v1", new.into())],
    );
    let body = msg(
        "They'll spend part of each day leading: less overhead and better morale on their team. They'll also tell you who the team needs.",
        &[],
    );
    feed(s, "good", head, body, None, None);
    if let Some(t) = s.teams.iter().position(|t| t.members.contains(&pid)) {
        crate::leadership::warn_extra_managers(s, t);
    }
    None
}
pub fn cant_lead() -> Option<FeedMessage> {
    Some(msg(
        "They need Senior level and leadership {{v0}} first.",
        &[("v0", LEAD_BAR[3].into())],
    ))
}

/// A counter-offer to someone who handed in their notice. Returns what they say.
pub fn retain(s: &mut GameState, i: usize, pct: f64) -> FeedMessage {
    let p = &s.people[i];
    let less = if turned_down(s, p) { 0.25 } else { 0.0 };
    let stays = 0.35 + pct / 40.0 - less;
    let name = first_word(&p.name);
    if !s.rng().chance(stays.clamp(0.05, 0.9)) {
        return msg(
            "{{v0}} thanks you, but is leaving anyway.",
            &[("v0", name.into())],
        );
    }
    let before = *s.people[i].salary;
    let pay = round((before * (1.0 + pct / 100.0)) / 50.0) * 50.0;
    s.people[i].salary = Num(pay);
    let text = format!("Was leaving; stayed for a {}% raise", crate::js::text(pct));
    log_career(s, i, "stay", text, Some(before));
    let p = &mut s.people[i];
    p.notice = None;
    *p.morale = (*p.morale + 15.0).clamp(1.0, 100.0);
    msg(
        "{{v0}} stays, for {{v1}} a month.",
        &[("v0", name.into()), ("v1", euros(pay).into())],
    )
}

/// Chance of quitting this month (see the Engine screen).
pub fn quit_chance(s: &GameState, p: &Person, hr: f64) -> f64 {
    let base = quit_base(s, p, hr);
    if base > 0.0 {
        crate::layoffs::quit_risk(base, crate::layoffs::quit_extra(s))
    } else {
        0.0
    }
}
/// The same before counting what past job cuts do to it: none for whoever can't resign (you, interns, people leaving).
pub fn quit_base(s: &GameState, p: &Person, hr: f64) -> f64 {
    let leaving = p.notice.is_some_and(|d| *d != 0.0) || p.poach.is_some();
    if is_founder(p) || p.intern_until.is_some() || leaving {
        return 0.0;
    }
    let pay = *p.salary / s.local_market(p, *p.level);
    // [M73] [M118] home working keeps people; people who came with a bought company leave twice as often
    let from_home = matches!(p.mode.as_deref(), Some("hybrid" | "remote"));
    let bought = p.acquired.is_some_and(|d| *s.day - *d < 730.0);
    let waited = next_step_ready(s, p) > 60.0;
    let when = |yes: bool, v: f64| if yes { v } else { 0.0 };
    // [#361] job cuts feed the published downsizing turnover rate, not twice through the morale hit too
    let cut = p.cut.map_or_else(|| morale::job_cuts(s), |v| v.0);
    let mood = (*p.morale - cut).clamp(1.0, 100.0);
    let raw = 0.004 * exp((60.0 - mood) / 9.0)
        + when(turned_down(s, p), 0.03)
        + when(pay < 0.9, 0.02)
        + when(waited, 0.02);
    (if bought { 2.0 } else { 1.0 }) * hr * (if from_home { 0.67 } else { 1.0 }) * raw.min(0.35)
}
/// Months of probation in a country.
pub fn probation_in(cc: &str) -> f64 {
    tables().probation.get(cc).copied().unwrap_or(3.0)
}
pub fn probation_days(s: &GameState, p: &Person) -> f64 {
    let cc = crate::fatigue::work_country(s, p);
    round(probation_in(cc) * 30.4)
}

pub fn probation_review(s: &mut GameState, i: usize) {
    if managers::probation(s, i, let_go) {
        return;
    }
    let p = &s.people[i];
    let note = match performance(s, p) {
        Some(pf) => format!(
            "Output at the {}th percentile of {} in their department",
            crate::js::text(round(pf.pct * 100.0)),
            pf.peers + 1.0
        ),
        None => "Too new to compare with peers".into(),
    };
    let head = msg(
        "Probation review: {{name}}",
        &[("name", p.name.clone().into())],
    );
    let body = msg(
        "{{v0}}, {{v1}} days in. {{note}}; morale {{v3}}. Probation ends in 10 days: after that, letting them go costs {{v4}} instead of {{v5}}.",
        &[
            ("v0", title(p).into()),
            ("v1", (probation_days(s, p) - 10.0).into()),
            ("note", note.into()),
            ("v3", round(*p.morale).into()),
            ("v4", euros(severance(s, p, false, false)).into()),
            ("v5", euros(severance(s, p, true, false)).into()),
        ],
    );
    let choices = vec![
        (msg("Confirm them", &[]), json!({ "t": "noop" })),
        (
            msg("End it in probation", &[]),
            json!({ "t": "letGo", "id": p.id }),
        ),
    ];
    feed(s, "decision", head, body, Some(choices), None);
}

/// Probation reviews, people whose notice is over, and, once a month, who hands theirs in.
fn attrition(s: &mut GameState) {
    let at = |s: &GameState, id: &str| s.people.iter().position(|p| p.id == id);
    let ids = |s: &GameState, which: &dyn Fn(&Person) -> bool| -> Vec<String> {
        let some = s.people.iter().filter(|p| which(p));
        some.map(|p| p.id.clone()).collect()
    };
    if hr::capacity(s, "people").cap > 0.0 {
        let due = ids(s, &|p| {
            !is_founder(p)
                && p.intern_until.is_none()
                && *s.day - *p.hired == probation_days(s, p) - 10.0
        });
        for id in due {
            if let Some(i) = at(s, &id) {
                probation_review(s, i);
            }
        }
    }
    let day = *s.day;
    let over = |p: &Person| p.notice.is_some_and(|d| *d != 0.0 && day >= *d);
    if day % 30.0 != 7.0 {
        for id in ids(s, &over) {
            depart(s, &id, "resigned");
        }
        return;
    }
    let mut keeps = None;
    let mut near = 0;
    for id in ids(s, &|_| true) {
        let Some(i) = next_to(&s.people, &mut near, &id) else {
            continue;
        };
        if over(&s.people[i]) {
            depart(s, &id, "resigned");
            keeps = None;
            continue;
        }
        let kept = *keeps.get_or_insert_with(|| hr::keeps(s));
        let quits = quit_chance(s, &s.people[i], kept);
        if !s.rng().chance(quits) {
            continue;
        }
        s.people[i].notice = Some(Num(day + 14.0));
        let text = "Handed in their notice: another offer".into();
        log_career(s, i, "notice", text, None);
        let less: f64 = if turned_down(s, &s.people[i]) {
            0.25
        } else {
            0.0
        };
        let stays = (0.35 + 15.0 / 40.0 - less).clamp(0.05, 0.9);
        if managers::notice(s, i, stays) {
            keeps = None;
        } else {
            notice::ask(s, i);
        }
    }
}

/// The months promotions are decided in, from 0: March and September unless the company says otherwise. None of them
/// when anyone may ask any time.
fn round_months(s: &GameState) -> Vec<f64> {
    let chosen = |r: &Vec<Num>| r.iter().map(|x| **x).collect();
    s.promo_rounds
        .as_ref()
        .map_or_else(|| vec![2.0, 8.0], chosen)
}
/// Today's year and month, from 0.
fn this_month(s: &GameState) -> (f64, f64) {
    let (y, m, _) = s.date().map_or((1996, 1, 1), |d| d.parts());
    (y as f64, (m - 1) as f64)
}
/// The month promotions are handed out, if the company has set months: `None` when anyone may ask any time.
fn promotion_round(s: &GameState) -> Option<f64> {
    let months = round_months(s);
    let (y, m) = this_month(s);
    let now = if months.contains(&m) {
        y * 12.0 + m
    } else {
        -1.0
    };
    (!months.is_empty()).then_some(now)
}
#[derive(Serialize)]
pub struct Rounds {
    months: Vec<f64>,
    /// the year and month of the next one: `None` when people can ask now
    next: Option<(f64, f64)>,
}
pub fn rounds(s: &GameState) -> Rounds {
    let months = round_months(s);
    let (y, now) = this_month(s);
    let open = months.is_empty() || months.contains(&now);
    let ahead = (1..=12).map(|k| now + f64::from(k));
    let mut next = ahead.map(|m| (y + (m / 12.0).floor(), m % 12.0));
    Rounds {
        next: next.find(|(_, m)| !open && months.contains(m)),
        months,
    }
}

pub fn morale_and_careers(s: &mut GameState) {
    let round_now = promotion_round(s);
    attrition(s);
    let mut team = Roster::new(s);
    let cuts = morale::job_cuts(s);
    for i in 0..s.people.len() {
        let to = morale::target(s, &team, i);
        let p = &mut s.people[i];
        *p.morale = (*p.morale + 0.01 * (to - *p.morale)).clamp(1.0, 100.0);
        if is_founder(p) {
            continue;
        }
        if cuts != 0.0 || p.cut.is_some() {
            let before_cut = p.cut.map_or(cuts, |v| v.0);
            p.cut = Some(Num(before_cut + 0.01 * (cuts - before_cut)));
        }
        let day = *s.day;
        let p = &s.people[i];
        let may = match round_now {
            None => p.ready_since.is_none() || p.refused.is_some_and(|d| day - *d == ASK_AGAIN),
            Some(r) => r >= 0.0 && p.asked_round.map(|a| *a) != Some(r),
        };
        let leaving = p.notice.is_some_and(|d| *d != 0.0);
        if !may || leaving || *p.work_days < 40.0 || !can_promote(s, p) {
            continue;
        }
        // a senior who can lead chooses between the two ladders, so you decide
        let fork = *p.level == 2.0 && p.track == "ic" && *p.lead >= LEAD_BAR[3];
        let p = &mut s.people[i];
        p.ready_since = Some(Num(day));
        if let Some(r) = round_now {
            p.asked_round = Some(Num(r));
        }
        if !fork && managers::promotion(s, i) {
            team = Roster::new(s);
            continue;
        }
        ask_for_promotion(s, i, fork);
    }
}
fn ask_for_promotion(s: &mut GameState, i: usize, fork: bool) {
    let p = &s.people[i];
    let id = &p.id;
    let to = |title: String| msg("Promote to {{v0}}", &[("v0", title.into())]);
    let mut choices = if fork {
        vec![
            (
                msg("Promote: {{v0}}", &[("v0", LEVELS[3].into())]),
                json!({ "t": "promote", "id": id, "track": "ic" }),
            ),
            (
                msg("Promote: Team Lead", &[]),
                json!({ "t": "promote", "id": id, "track": "mgr" }),
            ),
        ]
    } else {
        vec![(to(next_title(p)), json!({ "t": "promote", "id": id }))]
    };
    choices.push((
        msg("Raise 5% instead", &[]),
        json!({ "t": "raise", "id": id, "pct": 5 }),
    ));
    choices.push((msg("Not now", &[]), json!({ "t": "refusePromo", "id": id })));
    let head = msg(
        "{{name}} asks for a promotion",
        &[("name", p.name.clone().into())],
    );
    let case = promotion_case(s, p);
    feed(s, "decision", head, case, Some(choices), None);
}

/// Someone in charge: the highest level, then the best leader; the first of equals.
pub fn most_senior<'a>(all: impl Iterator<Item = &'a Person>) -> Option<&'a Person> {
    all.fold(None, |best: Option<&Person>, p| match best {
        Some(b) if (*b.level, *b.lead) >= (*p.level, *p.lead) => Some(b),
        _ => Some(p),
    })
}
/// Leads people, and isn't the founder.
pub fn is_lead(p: &Person) -> bool {
    !is_founder(p) && lead_share(p) > 0.0
}
/// Someone of a department who isn't on their way out.
pub fn in_department(s: &GameState, p: &Person, dept: &str) -> bool {
    department(&p.role) == dept && p.notice.is_none_or(|d| *d == 0.0 || *d > *s.day)
}
