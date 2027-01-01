//! People leaving: the record kept of them, their contract's clauses, and what it does to the rest.
use serde_json::json;

use crate::actions::{Action, Reply, act};
use crate::careers::{craft, in_department, performance, probation_days, role_label, title};
use crate::crew::{Roster, is_c_level, is_founder};
use crate::equipment::store;
use crate::events;
use crate::feed::{feed, msg};
use crate::hr::capacity;
use crate::ids::{Ids, ids};
use crate::js::{euros, round};
use crate::json::{Json, Num};
use crate::managers::evidence;
use crate::money::spend;
use crate::morale;
use crate::severance::severance;
use crate::state::{
    ExitRec, ExitRecReason, ExitRecSnap, FeedItem, FeedMessage, GameState, Person, ProbationReview,
};
use crate::tables::{NonCompete, tables};

/// Leavers on record, and how many keep their whole file.
const RECORDS: usize = 300;
const FILES: usize = 150;

pub fn first_word(name: &str) -> String {
    name.split(' ').next().unwrap_or_default().to_owned()
}

/// Actions about one person: once impossible, the whole question is closed.
const ABOUT_SOMEONE: [&str; 11] = [
    "retain",
    "promote",
    "acceptResignation",
    "poach",
    "letGo",
    "vacation",
    "refusePromo",
    "keepIntern",
    "raise",
    "relocate",
    "replaceNotice",
];
/// Why a choice can no longer be carried out.
fn obstacle(s: &GameState, at: &Ids, a: &Json) -> Option<&'static str> {
    let text = |k: &str| a.get(k).and_then(Json::as_str).unwrap_or_default();
    let someone = |id: &str| at.get(id).map(|i| &s.people[*i]);
    let team = |id: &str| s.teams.iter().any(|t| t.id == id);
    let when = |bad: bool, why: &'static str| bad.then_some(why);
    let left = "The person is no longer on the team.";
    let taken = "That candidate is no longer available.";
    let kind = text("t");
    if ABOUT_SOMEONE.contains(&kind) {
        let Some(p) = someone(text("id")) else {
            return Some(left);
        };
        return match kind {
            "poach" => when(
                p.poach.is_none(),
                "They are no longer considering the offer.",
            ),
            "keepIntern" => when(p.intern_until.is_none(), "Their internship has ended."),
            _ => None,
        };
    }
    match kind {
        "hire" => match s.jobs.iter().find(|j| j.id == text("job")) {
            None => Some("The job is closed."),
            Some(j) => when(!j.apps.iter().any(|x| x.id == text("app")), taken),
        },
        "hireInbound" => when(!s.inbound.iter().any(|x| x.id == text("id")), taken),
        "approveHeadcount" => {
            let posted =
                |j: &crate::state::JobPost| j.team == text("team") && j.role == text("role");
            when(!team(text("team")), "The team is gone.")
                .or_else(|| when(s.jobs.iter().any(posted), "That role is already posted."))
        }
        "createTeamFor" => {
            let people = a.get("people").and_then(Json::as_array);
            let here = |id: &Json| id.as_str().is_some_and(|id| someone(id).is_some());
            let any = people.is_some_and(|all| all.iter().any(here));
            when(!team(text("from")), "The team changed.")
                .or_else(|| when(!any, "Everyone that team was for has left."))
        }
        "moveMember" => when(someone(text("person")).is_none(), left)
            .or_else(|| when(!team(text("team")), "The team is gone.")),
        "prices" => {
            let sold = |x: &Json| {
                s.products
                    .iter()
                    .any(|p| x.get(0) == Some(&Json::from(p.id.as_str())))
            };
            let any = a
                .get("to")
                .and_then(Json::as_array)
                .is_some_and(|all| all.iter().any(sold));
            when(!any, "You no longer have those products.")
        }
        "termSheet" => when(s.term_sheet.is_none(), "The term sheet is gone."),
        "letOffice" => {
            let here = s.offices.iter().any(|o| o.id == text("id"));
            when(!here, "The office is gone.")
        }
        _ => None,
    }
}
/// Everybody the questions are about.
fn about<'a>(asked: impl Iterator<Item = &'a FeedItem>) -> impl Iterator<Item = &'a str> {
    asked.flat_map(|f| f.choices.iter().flatten().flat_map(|c| who(&c.action)))
}
fn who(a: &Json) -> impl Iterator<Item = &str> {
    let one = ["id", "person"].into_iter().filter_map(|k| a.get(k));
    let many = a.get("people").and_then(Json::as_array);
    one.chain(many.into_iter().flatten())
        .filter_map(Json::as_str)
}
/// Why a question makes no sense any more: every choice is impossible, or one about a person who can't do it.
fn stale(s: &GameState, at: &Ids, f: &FeedItem) -> Option<&'static str> {
    let kind = |a: &Json| a.get("t").and_then(Json::as_str).map(str::to_owned);
    let real = f.choices.iter().flatten().map(|c| &c.action);
    let real: Vec<_> = real
        .filter(|a| kind(a).as_deref() != Some("noop"))
        .map(|a| {
            let personal = kind(a).is_some_and(|k| ABOUT_SOMEONE.contains(&k.as_str()));
            (obstacle(s, at, a), personal)
        })
        .collect();
    if real.iter().all(|x| x.0.is_some()) {
        return real.first()?.0;
    }
    real.iter().filter(|x| x.1).find_map(|x| x.0)
}
fn close(f: &mut FeedItem) {
    f.done = Some(true);
    f.expired = Some(true);
    f.read = Some(true);
}
/// Answers a question in the news feed, by doing what the choice says.
pub fn resolve(s: &mut GameState, id: &str, choice: usize) -> Reply {
    let gone = || Some(msg("That decision is no longer available.", &[]));
    let at = s.feed.iter().position(|f| f.id == id);
    let Some(at) = at.filter(|i| s.feed[*i].done != Some(true)) else {
        return gone();
    };
    let f = &s.feed[at];
    let Some(c) = f.choices.as_ref().and_then(|all| all.get(choice)) else {
        return gone();
    };
    let action = c.action.clone();
    let people = ids(&s.people, who(&action).chain(about([f].into_iter())));
    if let Some(why) = obstacle(s, &people, &action).or_else(|| stale(s, &people, f)) {
        close(&mut s.feed[at]);
        return Some(msg(
            "That decision is no longer available: {{reason}}",
            &[("reason", msg(why, &[]).into())],
        ));
    }
    let Ok(action) = serde_json::from_value::<Action>(action) else {
        return gone();
    };
    if let Action::HoldEvent { k, team } = &action {
        let block = events::block(s, k, team.as_deref());
        if block.is_some() {
            return block;
        }
    }
    let f = &mut s.feed[at];
    f.answer_index = Some(Num(choice as f64));
    f.done = Some(true);
    f.read = Some(true);
    act(s, action)
}
/// The year of an annual pay review, from its title.
fn review_year(title: &str) -> Option<f64> {
    let rest = title.strip_prefix("Annual pay review ")?;
    let digits = rest.len() - rest.trim_start_matches(|c: char| c.is_ascii_digit()).len();
    rest[..digits].parse().ok()
}
/// Closes open questions that no longer make sense, or are older than 45 days.
pub fn expire_decisions(s: &mut GameState) {
    let (day, year) = (*s.day, s.year());
    let open = |f: &FeedItem| f.done != Some(true) && f.choices.iter().flatten().next().is_some();
    if !s.feed.iter().any(open) {
        return;
    }
    let people = ids(&s.people, about(s.feed.iter().filter(|f| open(f))));
    // closing one changes nothing the others ask about
    let over = |f: &FeedItem| {
        let old = day - *f.day > 45.0 || review_year(&f.title).is_some_and(|y| y < year);
        old || stale(s, &people, f).is_some()
    };
    let all = s.feed.iter().enumerate();
    let over: Vec<usize> = all
        .filter(|(_, f)| open(f) && over(f))
        .map(|(i, _)| i)
        .collect();
    for i in over {
        close(&mut s.feed[i]);
    }
}

#[derive(Default)]
pub struct Why {
    pub kind: &'static str,
    pub reasons: Option<Vec<ExitRecReason>>,
    pub hr: Option<String>,
    pub pay: f64,
    pub regret: Option<bool>,
}
/// Someone's record if they left today, before knowing why.
pub fn file_of(s: &GameState, p: &Person) -> ExitRec {
    let team = s.teams.iter().find(|t| t.members.contains(&p.id));
    let mut best: Option<(&String, f64)> = None;
    for (k, v) in &p.tp {
        if best.is_none_or(|(_, b)| v.0 > b) {
            best = Some((k, v.0));
        }
    }
    ExitRec {
        d: s.day,
        id: p.id.clone(),
        name: p.name.clone(),
        role: role_label(&p.role).into(),
        level: p.level,
        days: Num(*s.day - *p.hired),
        morale: Num(round(*p.morale)),
        rid: Some(p.role.clone()),
        track: Some(p.track.clone()),
        team: team.map(|t| t.id.clone()),
        mode: p.mode.clone(),
        office: p.office.clone(),
        tech: best.map(|(k, _)| k.clone()),
        salary: Some(p.salary),
        skill: Some(Num(round(craft(p).1))),
        ..ExitRec::default()
    }
}
pub fn record(s: &mut GameState, i: usize, why: Why) {
    let p = &s.people[i];
    let team = s.teams.iter().find(|t| t.members.contains(&p.id));
    // their whole file, as they were on the last day
    let mut file = p.clone();
    file.activities = Vec::new();
    let file = serde_json::to_value(file).and_then(serde_json::from_value::<ExitRecSnap>);
    let snap = file.ok().map(|x| ExitRecSnap {
        team: team.map(|t| t.name.clone()),
        ..x
    });
    let exit = ExitRec {
        kind: why.kind.into(),
        to: p.left_for.clone(),
        reasons: why.reasons,
        pay: Num(round(why.pay * 100.0) / 100.0),
        regret: why.regret,
        hr: why.hr,
        replaced: p.replacing,
        snap,
        ..file_of(s, p)
    };
    let exits = s.exits.get_or_insert_default();
    exits.push(exit);
    if exits.len() > RECORDS {
        exits.remove(0);
    }
    let files = exits.iter().filter(|e| e.snap.is_some()).count();
    let oldest = exits.iter_mut().find(|e| e.snap.is_some());
    if let Some(e) = oldest.filter(|_| files > FILES) {
        e.snap = None;
    }
}
/// Keeps the evidence of a probation review with the leaver.
pub fn record_review(s: &mut GameState, id: &str, review: ProbationReview) {
    let mut all = s.exits.iter_mut().flatten().rev();
    if let Some(x) = all.find(|e| e.id == id && e.kind == "probation") {
        x.review = Some(review);
    }
}

/// What the law where someone works says about non-competes.
pub fn noncompete(s: &GameState, p: &Person) -> Option<&'static NonCompete> {
    let office = s.offices.iter().find(|o| Some(&o.id) == p.office.as_ref());
    let cc = match office {
        _ if p.mode.as_deref() == Some("remote") => p.cc.as_str(),
        Some(o) => tables().city_country(&o.city),
        None => s.head_country(),
    };
    noncompete_in(cc)
}
/// The law of a country on non-competes; most have none of their own.
pub fn noncompete_in(cc: &str) -> Option<&'static NonCompete> {
    let law = &tables().noncompete;
    law.get(cc).or_else(|| law.get(""))
}
/// What a paid non-compete owes someone who leaves.
pub fn noncompete_owed(s: &GameState, p: &Person) -> f64 {
    let (max, rate) = noncompete(s, p).map_or((0.0, 0.0), |l| (l.max, l.pay));
    let agreed = p.clauses.as_ref().map_or(0.0, |c| *c.nc);
    round(*p.salary * rate * agreed.min(max))
}
/// What a leaver's contract still costs or risks: a paid non-compete, code they own, secrets they can tell.
fn clauses(s: &mut GameState, i: usize) {
    let p = &s.people[i];
    let (name, pay) = (p.name.clone(), *p.salary);
    let agreed = p.clauses.clone().unwrap_or_default();
    let owed = noncompete_owed(s, p);
    let independent = matches!(p.eng.as_deref(), Some("contractor" | "freelance"));
    let rival = p.left_for.clone().filter(|r| !r.is_empty());
    if owed != 0.0 {
        let note = format!("Non-compete compensation for {name}");
        spend(s, "Salaries|Non-compete", owed, note, false);
        let head = msg("Non-compete: {{name}}", &[("name", name.clone().into())]);
        let body = msg(
            "They can't work for a competitor for {{n}} months. The law makes you pay for that: {{v}}.",
            &[("n", (*agreed.nc).into()), ("v", euros(owed).into())],
        );
        feed(s, "", head, body, None, None);
    }
    // a contractor without an IP assignment owns what they wrote (Spain LPI art. 51; US 17 U.S.C. §201(b))
    if independent && !agreed.ip && !s.products.is_empty() && s.rng().chance(0.25) {
        let amt = round((pay * s.rng().range(2.0, 5.0)) / 100.0) * 100.0;
        let action =
            |fight: bool| json!({ "t": "ipClaim", "name": name, "amt": Num(amt), "fight": fight });
        let choices = vec![
            (
                msg("Pay {{amt}}", &[("amt", euros(amt).into())]),
                action(false),
            ),
            (msg("Fight it", &[]), action(true)),
        ];
        let head = msg(
            "{{name}} claims the code they wrote",
            &[("name", name.clone().into())],
        );
        let body = msg(
            "Their contract had no IP assignment, so they say the copyright on their work is still theirs. They'll sign it over for {{amt}}, or you can fight it in court.",
            &[("amt", euros(amt).into())],
        );
        feed(s, "decision", head, body, Some(choices), None);
    }
    let Some(rival) = rival else { return };
    if agreed.conf || s.products.is_empty() || !s.rng().chance(0.3) {
        return;
    }
    let most = |a: usize, b: usize| {
        if *s.products[b].users > *s.products[a].users {
            b
        } else {
            a
        }
    };
    let Some(top) = (0..s.products.len()).reduce(most) else {
        return;
    };
    let pr = &mut s.products[top];
    if *pr.users <= 0.0 {
        return;
    }
    let lost = round(*pr.users * 0.03);
    *pr.users -= lost;
    let product = pr.name.clone();
    let head = msg(
        "{{rival}} launches something familiar",
        &[("rival", rival.clone().into())],
    );
    let body = msg(
        "{{v0}} had no confidentiality clause and took what they knew of {{product}} to {{rival}}. Some users try the copy: −{{lost}}.",
        &[
            ("v0", first_word(&name).into()),
            ("product", product.into()),
            ("rival", rival.into()),
            ("lost", lost.into()),
        ],
    );
    feed(s, "bad", head, body, None, None);
}

/// Takes someone off the company: their questions close, their kit goes back to the store, and teams, mentees and
/// organisations forget them. Returns the person and who was on their team.
fn remove(s: &mut GameState, i: usize) -> (Person, Vec<String>) {
    let p = s.people.remove(i);
    expire_decisions(s);
    let team = s.teams.iter().find(|t| t.members.contains(&p.id));
    let mates = team.map_or_else(Vec::new, |t| t.members.clone());
    forget(s, &p);
    (p, mates)
}
/// Their kit goes back to the store; mentees, teams and organisations forget them.
pub fn forget(s: &mut GameState, p: &Person) {
    let g = &p.gear;
    for cat in ["pc", "mon", "desk", "chair", "per"] {
        store(s, g, cat);
    }
    let me = Some(&p.id);
    for x in s.people.iter_mut().filter(|x| x.mentor.as_ref() == me) {
        x.mentor = None;
    }
    s.teams
        .iter_mut()
        .for_each(|t| t.members.retain(|m| *m != p.id));
    let led = s.orgs.iter_mut().flatten();
    for o in led.filter(|o| o.director.as_ref() == me) {
        o.director = None;
    }
}
/// Morale after someone leaves: a hit for their team, less for everybody else in a big company.
fn shock(s: &mut GameState, mates: &[String], hit: f64) {
    let staff = s.people.iter().filter(|x| !is_founder(x)).count();
    let far = (hit * 5.0) / staff.max(5) as f64;
    for x in s.people.iter_mut().filter(|x| !is_founder(x)) {
        let near = mates.contains(&x.id);
        x.morale = Num((*x.morale - if near { hit } else { far }).max(1.0));
    }
}
fn news(s: &mut GameState, p: &Person, reason: FeedMessage, kind: &str) {
    let head = msg("{{name}} has left", &[("name", p.name.clone().into())]);
    let body = msg(
        "{{role}}. {{reason}}",
        &[("role", title(p).into()), ("reason", reason.into())],
    );
    feed(s, kind, head, body, None, Some(msg("People team", &[])));
}

/// The board lets someone go. Returns their name.
pub fn replaced(s: &mut GameState, i: usize, reason: FeedMessage) -> String {
    let p = &s.people[i];
    let pay = *p.salary / s.local_market(p, *p.level).max(1.0);
    let why = Why {
        kind: "let go",
        pay,
        ..Why::default()
    };
    record(s, i, why);
    let (p, _) = remove(s, i);
    news(s, &p, reason, "bad");
    p.name
}
/// Someone leaves on their own or their contract ends.
pub fn depart(s: &mut GameState, id: &str, why: &str) -> Reply {
    let i = s.people.iter().position(|p| p.id == id)?;
    if is_founder(&s.people[i]) {
        return None;
    }
    // [M91] exit interview: with HR you learn what drove them out (Lee & Mitchell 1994)
    let hr = (why == "resigned")
        .then(|| {
            // the interviewers are who is left; without them only a head or one of theirs changes that
            let p = &s.people[i];
            if !is_c_level(p) && !in_department(s, p, "people") {
                return capacity(s, "people");
            }
            let p = s.people.remove(i);
            let hr = capacity(s, "people");
            s.people.insert(i, p);
            hr
        })
        .filter(|hr| hr.cap > 0.0);
    let reasons = hr.is_some().then(|| {
        let mut all = morale::parts(s, &Roster::around(s, i), i);
        all.retain(|(k, v)| *v < 0.0 && *k != "Base");
        all.sort_by(|a, b| a.1.total_cmp(&b.1));
        all.truncate(2);
        let reason = |(k, v): (&str, f64)| ExitRecReason {
            k: k.into(),
            v: Num(round(v)),
        };
        all.into_iter().map(reason).collect::<Vec<_>>()
    });
    let p = &s.people[i];
    let pay = *p.salary / s.local_market(p, *p.level).max(1.0);
    let ended = why == "contract ended";
    let to = p.left_for.clone().filter(|x| !x.is_empty());
    let kind = match &to {
        _ if ended => "contract ended",
        Some(_) => "poached",
        None => "resigned",
    };
    let interview = interview(hr.as_ref().map(|h| h.who.as_str()), reasons.as_deref(), pay);
    let regret = performance(s, p).is_some_and(|x| x.pct >= 0.67);
    let why = Why {
        kind,
        reasons,
        hr: hr.map(|h| h.who),
        pay,
        regret: Some(regret),
    };
    record(s, i, why);
    let reason = match to {
        _ if ended => msg("Their contract ended.", &[]),
        Some(c) => msg(
            "They took a job with {{company}}.",
            &[("company", c.into())],
        ),
        None => msg("They resigned.", &[]),
    };
    clauses(s, i);
    let (p, mates) = remove(s, i);
    shock(s, &mates, 3.0);
    let body = msg(
        "{{reason}} Their work is now on the rest of the team.{{exit}}",
        &[("reason", reason.into()), ("exit", interview)],
    );
    news(s, &p, body, "bad");
    Some(msg(
        "{{v0}} has left.",
        &[("v0", first_word(&p.name).into())],
    ))
}
/// What the exit interview found out.
fn interview(who: Option<&str>, reasons: Option<&[ExitRecReason]>, pay: f64) -> crate::feed::Value {
    let factor = |r: &ExitRecReason| {
        msg(
            "{{factor}} ({{impact}})",
            &[("factor", msg(&r.k, &[]).into()), ("impact", (*r.v).into())],
        )
    };
    let mut found = reasons.unwrap_or_default().iter().map(factor);
    let Some(first) = found.next() else {
        return "".into();
    };
    let factors = match found.next() {
        Some(second) => msg(
            "{{first}} and {{second}}",
            &[("first", first.into()), ("second", second.into())],
        ),
        None => first,
    };
    let below = if pay < 0.9 {
        let pct = round((1.0 - pay) * 100.0);
        msg("; pay was {{pct}}% below market", &[("pct", pct.into())]).into()
    } else {
        "".into()
    };
    msg(
        " Exit interview with {{interviewer}}: {{factors}}{{pay}}.",
        &[
            ("interviewer", who.unwrap_or_default().into()),
            ("factors", factors.into()),
            ("pay", below),
        ],
    )
    .into()
}

/// You, or a manager for you, let someone go: severance by law, and none in probation.
pub fn let_go(s: &mut GameState, id: &str) -> Reply {
    let i = s.people.iter().position(|p| p.id == id)?;
    let p = &s.people[i];
    if is_founder(p) {
        return None;
    }
    let name = first_word(&p.name);
    if p.service.is_some() {
        return Some(msg(
            "{{v0}} is serving in the armed forces: by law he can't be dismissed.",
            &[("v0", name.into())],
        ));
    }
    let early = p.intern_until.is_some() || *s.day - *p.hired < probation_days(s, p);
    let owed = severance(s, p, early, false);
    let review = early.then(|| evidence(s, p));
    let why = Why {
        kind: if early { "probation" } else { "let go" },
        reasons: None,
        hr: None,
        pay: *p.salary / s.local_market(p, *p.level).max(1.0),
        regret: None,
    };
    let reason = if p.intern_until.is_some_and(|d| *s.day >= *d) {
        let what = if crate::staff::intern_accepts_offer(p) {
            "Their internship ended and they weren't offered a permanent job."
        } else {
            "Their internship ended and they moved on."
        };
        msg(what, &[])
    } else if early {
        msg("Let go during probation. No severance.", &[])
    } else {
        msg(
            "They were let go. Severance paid: {{pay}}.",
            &[("pay", euros(owed).into())],
        )
    };
    let note = format!("Severance for {}", p.name);
    spend(s, "Salaries|Severance", owed, note, false);
    record(s, i, why);
    if let Some(r) = review {
        record_review(s, id, r);
    }
    let (p, mates) = remove(s, i);
    shock(s, &mates, if early { 1.0 } else { 5.0 });
    news(s, &p, reason, if early { "" } else { "bad" });
    Some(msg("{{v0}} has left.", &[("v0", name.into())]))
}
