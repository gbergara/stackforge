//! The executive team: the quarterly meeting, what each leader gets done every week, and the review.
use std::collections::{BTreeMap, HashMap, HashSet};

use indexmap::IndexMap;
use serde::Serialize;
use serde_json::json;

use crate::actions::{Action, Reply, act};
use crate::advisor::{self, Report};
use crate::careers::manager_title;
use crate::crew::{is_c_level, is_founder, role_of};
use crate::draft;
use crate::feed::{FeedText, Value, feed, join, list, msg, render};
use crate::goals::{advised, fail_chance, measure, normal_at, proposals, revenue, score, shown};
use crate::js::{round, text};
use crate::json::{Json, Num};
use crate::leavers::first_word;
use crate::needs::{demand, pooled};
use crate::outlook;
use crate::planning::{Clash, Fit, MOST, clashes, fit, recommended, size, worries};
use crate::plans::{hold, number, plan_for, progress, promised, step_done};
use crate::rivals::leader_skill;
use crate::rng::hash_gauss;
use crate::runway::{SAFE_MONTHS, pace};
use crate::skills::{Roles, sync};
use crate::staff::{my_seat, seat_holder, seat_title};
use crate::state::{
    ExecState, ExecStateHist, ExecStateWork, FeedMessage, GameState, JobPost, Okr, Person, Step,
    Strategy,
};
use crate::strategist::strategist;
use crate::strategy::{ceo, focused, options, quarter, strategy};

/// Quarters of plans kept.
const HISTORY: usize = 16;

fn is(key: &str) -> FeedMessage {
    msg(key, &[])
}
pub fn goals(s: &GameState) -> &[Okr] {
    s.exec.as_ref().map_or(&[], |e| &e.props)
}
fn chiefs(s: &GameState) -> impl Iterator<Item = &Person> {
    s.people.iter().filter(|p| is_c_level(p))
}
/// The seat you hold yourself, other than CEO.
fn own_seat(s: &GameState) -> Option<&str> {
    my_seat(s).filter(|m| !m.is_empty() && *m != "exec")
}
pub fn has_team(s: &GameState) -> bool {
    chiefs(s).next().is_some() || own_seat(s).is_some()
}
fn by_line(s: &GameState, p: &Person) -> String {
    let seat = seat_title(s, p).unwrap_or_else(|| manager_title(&p.role, *p.level));
    format!("{} ({seat})", first_word(&p.name))
}
fn noop() -> Json {
    json!({ "t": "noop" })
}

/// Which seat owns a step: marketing steps belong to the CMO, hiring to the Head of People, and so on.
fn step_seat(key: &str) -> &'static str {
    let mut parts = key.split(':');
    let (kind, a) = (
        parts.next().unwrap_or_default(),
        parts.next().unwrap_or_default(),
    );
    match kind {
        "advisor" => "cso",
        "job" => match a {
            "mkt" | "marketing" => "marketing",
            "sales" => "sales",
            "pm" => "product",
            "security" => "security",
            "lawyer" => "legal",
            "accountant" => "finance",
            "qa" | "ops" | "design" => "eng",
            "support" => "support",
            _ => "people",
        },
        "prio" | "feat" | "autopick" | "platform" | "freeze" | "opsduty" | "debt" => "eng",
        "jobs" | "closeposts" | "addperk" | "raise" => "people",
        "launch" => "product",
        "nav" if key == "nav:closestale" => "people",
        "nav" if a.starts_with("enter") => "product",
        "nav" if a.starts_with("focus") => "sales",
        "contract" | "clauses" => "legal",
        "newteam" => "exec",
        "price" => "marketing",
        "autoclients" => "sales",
        "perk" | "office" | "let" | "sub" | "dd" | "buy" => "finance",
        _ => "you",
    }
}
/// [#357] The seats each kind of organization works for: its director stands in for that chief, or backs them up.
pub fn org_seats(duty: &str) -> &'static [&'static str] {
    match duty {
        "build" | "ops" | "sre" => &["eng"],
        "growth" => &["marketing", "sales"],
        "clients" => &["sales"],
        "security" => &["security"],
        "product" => &["product"],
        "support" => &["support"],
        "finance" => &["finance"],
        "people" => &["people"],
        "legal" => &["legal"],
        _ => &[],
    }
}
/// [#357] The hired director of an organization that works for a seat.
pub fn director<'a>(s: &'a GameState, seat: &str) -> Option<&'a Person> {
    let orgs = s.orgs.iter().flatten();
    let orgs = orgs.filter(|o| org_seats(&o.duty).contains(&seat));
    let all = orgs.filter_map(|o| {
        let id = o.director.as_ref()?;
        s.people.iter().find(|p| p.id == *id)
    });
    let mut hired = all.filter(|p| !is_founder(p) && !is_c_level(p));
    hired.next()
}
/// Everyone who can carry a step out on their own, in order: the seat's chief, its director, the Head of People
/// (hiring), the CMO (new markets), a CEO you delegated to, the COO.
fn executors<'a>(s: &'a GameState, st: &Step) -> Vec<&'a Person> {
    let kind = st.act.as_ref().and_then(|a| a.get("t")?.as_str());
    let Some(kind) = kind.filter(|k| !matches!(*k, "buyCompany" | "buyOffice")) else {
        return Vec::new(); // big cheques stay yours
    };
    let seat = match st.key.strip_prefix("advisor:") {
        Some(id) => advisor::seat(s, id),
        None => step_seat(&st.key),
    };
    let mut out: Vec<&Person> = Vec::new();
    let mut add = |p: Option<&'a Person>| {
        if let Some(p) = p.filter(|p| !is_founder(p))
            && !out.iter().any(|x| x.id == p.id)
        {
            out.push(p);
        }
    };
    if seat != "you" && seat != "exec" {
        let also = match kind {
            "postJob" => Some("people"),
            "newProduct" => Some("marketing"),
            _ if seat == "legal" => Some("people"),
            _ => None,
        };
        for d in [seat].into_iter().chain(also) {
            add(seat_holder(s, d));
            add(director(s, d));
        }
    }
    if s.exec.as_ref().is_some_and(|e| e.delegate == Some(true)) {
        add(ceo(s));
    }
    add(s.people.iter().find(|p| p.role == "coo"));
    out
}

/// [M118] The plan as mail text: each goal, its steps, and who does each one.
fn plan_text(s: &mut GameState, ids: &[String]) -> FeedText {
    let mut all = Vec::new();
    for id in ids {
        let Some(o) = goals(s).iter().find(|o| o.id == *id).cloned() else {
            continue;
        };
        let mut steps = Vec::new();
        for st in o.steps.iter().flatten() {
            if step_done(s, st) {
                continue;
            }
            let who: Value = match executors(s, st).first() {
                Some(p) => by_line(s, p).into(),
                None => is("You").into(),
            };
            let what = ("step", st.l.clone().into());
            steps.push(msg("\n   – {{step}}: {{who}}", &[what, ("who", who)]));
        }
        let steps = join("{{a}}{{b}}", steps).map_or_else(FeedText::default, FeedText::from);
        all.push(msg(
            "• {{goal}} ({{seat}}){{steps}}",
            &[
                ("goal", o.title.into()),
                ("seat", o.seat.into()),
                ("steps", steps.into()),
            ],
        ));
    }
    join("{{a}}\n{{b}}", all).map_or_else(FeedText::default, FeedText::from)
}

/// Carries out a step like the player would. It counts as done only if it changed something; says what happened.
fn run_step(s: &mut GameState, goal: usize, at: usize) -> Reply {
    let find = |s: &mut GameState| -> Option<(FeedText, Step)> {
        let o = s.exec.as_mut()?.props.get_mut(goal)?;
        Some((o.title.clone(), o.steps.as_mut()?.get(at)?.clone()))
    };
    let (title, mut st) = find(s)?;
    if let Some(role) = st.key.strip_prefix("jobs:") {
        let mut parts = role.split(':');
        let role = parts.next().unwrap_or_default();
        let (hired, open) = progress(s, role);
        let want = number(parts.next()) - hired - open;
        count(&mut st, want.max(1.0));
    }
    let known: HashSet<String> = s.jobs.iter().map(|j| j.id.clone()).collect();
    let mut before = s.clone();
    let act_ = serde_json::from_value::<Action>(st.act.clone().unwrap_or_default());
    let reply = act_.ok().and_then(|a| act(s, a));
    // news and the plan itself don't count
    let (feed, exec) = (std::mem::take(&mut s.feed), s.exec.take());
    before.feed.clear();
    before.exec = None;
    before.draws = s.draws;
    let same = before == *s;
    (s.feed, s.exec) = (feed, exec);
    if !same {
        for j in s.jobs.iter_mut().filter(|j| !known.contains(&j.id)) {
            let both = [("a", title.clone().into()), ("b", st.l.clone().into())];
            j.src = Some(msg("{{a}} → {{b}}", &both).into());
        }
        // a counted hiring step stays open until enough people are hired or posted for
        st.done = None;
        let done = !st.key.starts_with("jobs:") || step_done(s, &st);
        st.done = Some(done);
    }
    put(s, goal, at, st);
    reply.or_else(|| same.then(|| is("Nothing changed.")))
}
fn count(st: &mut Step, n: f64) {
    if let Some(Json::Object(a)) = &mut st.act {
        a.insert("count".into(), json!(Num(n)));
    }
}
fn put(s: &mut GameState, goal: usize, at: usize, st: Step) {
    let o = s.exec.as_mut().and_then(|e| e.props.get_mut(goal));
    if let Some(x) = o.and_then(|o| o.steps.as_mut()?.get_mut(at)) {
        *x = st;
    }
}
fn failed(id: &str, who: &str) -> FeedMessage {
    const WHYS: [&str; 4] = [
        "{{who}} got stuck waiting for someone to sign off",
        "other problems came first for {{who}} this week",
        "{{who}} started and then dropped it",
        "{{who}} handed it to someone who never followed up",
    ];
    let k = (hash_gauss(id) * 1_000.0).floor().abs() as usize % WHYS.len();
    msg(WHYS[k], &[("who", who.into())])
}
/// Each leader works through the steps they own; each attempt can fail, more often for a weaker leader.
fn leaders_work(s: &mut GameState, ids: &[String]) -> ExecStateWork {
    let mut out = ExecStateWork::default();
    let mut posted = 0;
    let place = |s: &GameState, id: &String| goals(s).iter().position(|o| o.id == *id);
    let order: Vec<usize> = ids.iter().filter_map(|id| place(s, id)).collect();
    for (nth, &goal) in order.iter().enumerate() {
        let steps = goals(s)[goal].steps.as_ref().map_or(0, Vec::len);
        for at in 0..steps {
            let Some(mut st) = goals(s)[goal].steps.as_ref().map(|all| all[at].clone()) else {
                continue;
            };
            if st.act.is_none() || step_done(s, &st) {
                continue;
            }
            let crew: Vec<(String, f64)> = {
                let all = executors(s, &st).into_iter().take(2);
                all.map(|p| (by_line(s, p), leader_skill(p))).collect()
            };
            if crew.is_empty() || st.next.is_some_and(|d| *s.day < *d) {
                continue;
            }
            let all: Vec<Okr> = order.iter().map(|&g| goals(s)[g].clone()).collect();
            st.hold = hold(s, &all, nth, &st, posted);
            let ready = st.hold.is_none() && prepare(s, &all[nth], &mut st);
            put(s, goal, at, st.clone());
            if !ready {
                continue;
            }
            // the owner tries; if it fails, whoever stands behind them does
            let day = text(*s.day);
            let done = crew.iter().enumerate().find(|(i, (_, skill))| {
                let nth = if *i == 0 {
                    String::new()
                } else {
                    i.to_string()
                };
                let luck = hash_gauss(&format!("{day}:{}:x{nth}", st.id));
                luck <= normal_at(1.0 - fail_chance(*skill))
            });
            let Some((_, (who, _))) = done else {
                let who = &crew[0].0;
                st.fail = Some(failed(&st.id, who).into());
                out.failed.push((who.clone(), st.l.clone()));
                put(s, goal, at, st);
                continue;
            };
            let posts = s.jobs.len();
            let why = run_step(s, goal, at);
            let why = why.map(|m| render(&m)).unwrap_or_default();
            let more = s.jobs.len() > posts;
            let hiring = st.act.as_ref().and_then(|a| a.get("t")?.as_str()) == Some("postJob");
            posted += usize::from(hiring && more);
            let day = *s.day;
            let e = s.exec.as_mut().expect("a plan");
            let Some(st) = e.props[goal].steps.as_mut().map(|all| &mut all[at]) else {
                continue;
            };
            if st.done != Some(true) && !more {
                st.hold = Some(if why.is_empty() {
                    is("nothing to change today").into()
                } else {
                    why.strip_suffix('.').unwrap_or(&why).into()
                });
                st.next = Some(Num(day + 28.0));
                continue;
            }
            st.fail = None;
            st.by = Some(who.clone());
            out.done.push((who.clone(), st.l.clone()));
        }
    }
    out
}
/// Brings a step's action up to date just before it's tried; false when it can't go ahead.
fn prepare(s: &mut GameState, o: &Okr, st: &mut Step) -> bool {
    let read = |st: &Step, k: &str| st.act.as_ref().and_then(|a| a.get(k).cloned());
    if read(st, "t").as_ref().and_then(Json::as_str) == Some("newProduct") {
        let cat = read(st, "cat");
        match draft::product(s, cat.as_ref().and_then(Json::as_str).unwrap_or_default()) {
            Some(now) => st.act = Some(now),
            None => return false,
        }
    }
    let Some(rest) = st.key.strip_prefix("jobs:") else {
        return true;
    };
    // [M119] one post for everyone still missing (hired since the plan + already posted count)
    let mut parts = rest.split(':');
    let role = parts.next().unwrap_or_default().to_owned();
    let mut want = number(parts.next());
    let (hired, open) = progress(s, &role);
    if o.kind == "heads" && *o.base >= 50.0 {
        let all = pooled(s);
        let asked = demand(s, &all).roles;
        let asked = asked.iter().find(|x| x.0 == role).map_or(0.0, |x| x.1);
        want = want.min(asked);
    }
    let mut need = want - hired - open;
    let pay = read(st, "sal").and_then(|v| v.as_f64()).unwrap_or(f64::NAN);
    let now = promised(s);
    while need > 1.0 && pace(s, now + pay * 1.3 * need).months < SAFE_MONTHS {
        need -= 1.0;
    }
    if need <= 0.0 {
        st.hold = Some(is("the work doesn't ask for them any more").into());
        return false;
    }
    count(st, need);
    true
}

/// Approves a plan: up to five goals, each measured from today.
pub fn pick(s: &mut GameState, ids: &[String]) -> Option<FeedMessage> {
    let Some(e) = &s.exec else {
        return Some(is("No meeting this quarter."));
    };
    let known = |id: &&String| e.props.iter().any(|o| o.id == **id);
    let ok: Vec<String> = ids.iter().filter(known).take(MOST).cloned().collect();
    if ok.is_empty() {
        return Some(is("Pick at least one."));
    }
    let (title, n) = (format!("{} executive meeting", e.q), e.props.len());
    if let Some(e) = &mut s.exec {
        // first, because what a goal measures may depend on the plan
        e.picked.clone_from(&ok);
        e.held = true;
    }
    for at in 0..n {
        let mut o = goals(s)[at].clone();
        if !ok.contains(&o.id) {
            continue;
        }
        o.start = Some(s.day);
        match o.kind.as_str() {
            "rev" => {
                // [#327] a late approval freezes the starting point, target and copy together from today's numbers
                let now = revenue(s);
                o.rev_basis = now.rev_basis;
                o.base = now.base;
                o.target = now.target;
                o.title = now.title;
                o.why = now.why;
            }
            "clientRev" | "gigs" => o.base = Num(0.0),
            _ => o.base = Num(measure(s, &o)),
        }
        if let Some(e) = &mut s.exec {
            e.props[at] = o;
        }
    }
    // [M118] the meeting mail is answered
    for f in &mut s.feed {
        let open = f.choices.is_some() && f.done != Some(true);
        if open && *f.en.as_ref().unwrap_or(&f.title) == title {
            f.done = Some(true);
        }
    }
    None
}
/// The CEO approves the plan and takes its first actions, within what the company can afford.
fn ceo_runs(s: &mut GameState, plan: &[String]) {
    let Some(who) = ceo(s).map(|p| first_word(&p.name)) else {
        return;
    };
    pick(s, plan);
    let work = leaders_work(s, plan);
    let Some(e) = &s.exec else { return };
    let (q, focus) = (e.q.clone(), e.strategy.as_ref().map(|x| x.title.clone()));
    let lines = |key: &str, all: Vec<(String, FeedText)>| -> Value {
        if all.is_empty() {
            return "".into();
        }
        let what = list(all.into_iter().map(|x| x.1));
        msg(key, &[("v0", what.into())]).into()
    };
    let body = msg(
        "Focus: {{v0}}.\n\n{{v1}}{{v2}}{{v3}}",
        &[
            ("v0", focus.unwrap_or_else(|| "growth".into()).into()),
            ("v1", plan_text(s, plan).into()),
            ("v2", lines("\n\nDone already: {{v0}}.", work.done)),
            (
                "v3",
                lines(
                    "\nDidn't get done: {{v0}} (still on the plan; you can do it yourself).",
                    work.failed,
                ),
            ),
        ],
    );
    let head = msg(
        "{{q}} plan approved by {{v1}} (CEO)",
        &[("q", q.into()), ("v1", who.into())],
    );
    let ok = vec![(is("Got it"), noop())];
    feed(s, "decision", head, body, Some(ok), None);
}
fn recommend(s: &mut GameState) -> Vec<String> {
    let all = goals(s).to_vec();
    recommended(s, &all).into_iter().map(|o| o.id).collect()
}

/// Scores the last quarter's plan, tells how it went, and what each owner learned from it.
fn review(s: &mut GameState) {
    let Some(e) = s.exec.clone().filter(|e| e.held && !e.picked.is_empty()) else {
        return;
    };
    let picked = e.props.iter().filter(|o| e.picked.contains(&o.id));
    let okrs: Vec<Okr> = picked
        .map(|o| {
            let now = measure(s, o);
            Okr {
                score: Some(Num(score(o, now))),
                end: Some(Num(now)),
                ..o.clone()
            }
        })
        .collect();
    let got = |o: &Okr| o.score.map_or(0.0, |v| v.0);
    let avg = okrs.iter().fold(0.0, |a, o| a + got(o)) / okrs.len() as f64;
    let left_out =
        |p: &&Person| e.props.iter().any(|o| o.who == p.id) && !okrs.iter().any(|o| o.who == p.id);
    let skipped: Vec<String> = chiefs(s).filter(left_out).map(|p| p.id.clone()).collect();
    // [#352] left out twice running: people back decisions they had a say in (Korsgaard, Schweiger & Sapienza 1995)
    let before = e.hist.first().and_then(|h| h.skipped.clone());
    let before = before.unwrap_or_default();
    let twice = |p: &Person| skipped.contains(&p.id) && before.contains(&p.id);
    let unheard: Vec<String> = chiefs(s)
        .filter(|p| twice(p))
        .map(|p| {
            let seat = seat_title(s, p).unwrap_or_default();
            format!("{} ({seat})", first_word(&p.name))
        })
        .collect();
    for p in &mut s.people {
        if is_c_level(p) && twice(p) {
            p.morale = Num((*p.morale - 3.0).max(0.0));
        }
    }
    if !unheard.is_empty() {
        feed(
            s,
            "",
            msg(
                "Goals left out again: {{v0}}",
                &[("v0", unheard.join(", ").into())],
            ),
            is(
                "They brought goals two quarters in a row and none made it into the plan. Their morale drops.",
            ),
            None,
            None,
        );
    }
    for o in &okrs {
        let mut staff = s.people.iter_mut();
        if let Some(p) = staff.find(|p| p.id == o.who).filter(|p| !is_founder(p)) {
            let change = if got(o) >= 0.7 { 3.0 } else { -1.0 };
            p.morale = Num((*p.morale + change).clamp(0.0, 100.0));
        }
    }
    for o in &okrs {
        let mut staff = s.people.iter_mut();
        if let Some(p) = staff.find(|p| p.id == o.who).filter(|p| !is_founder(p)) {
            learn(p, got(o));
        }
    }
    let line = |o: &Okr| {
        let end = o.end.map_or(0.0, |v| v.0);
        msg(
            "{{goal}}: {{n}}% ({{value}})",
            &[
                ("goal", o.title.clone().into()),
                ("n", round(got(o) * 100.0).into()),
                ("value", shown(o, end).into()),
            ],
        )
    };
    let results = join("{{a}} · {{b}}", okrs.iter().map(line).collect());
    let results = results.unwrap_or_default();
    let focus = e.strategy.as_ref();
    let off = focus.and_then(|x| Some((x.title.clone(), x.misread.clone()?)));
    let off = off.filter(|x| !x.1.is_empty());
    let body = match &off {
        Some((chosen, better)) => msg(
            "{{results}} In hindsight the focus was off: the numbers called for \"{{better}}\", not \"{{chosen}}\".",
            &[
                ("results", results.into()),
                ("better", better.clone().into()),
                ("chosen", chosen.clone().into()),
            ],
        ),
        None => results,
    };
    let kind = match avg {
        a if a >= 0.7 => "good",
        a if a >= 0.4 => "",
        _ => "bad",
    };
    let head = msg(
        "{{q}} review: {{v1}}% of the plan done",
        &[("q", e.q.clone().into()), ("v1", round(avg * 100.0).into())],
    );
    feed(s, kind, head, body, None, None);
    let misread = off.map(|(a, b)| {
        let both = [("a", a.into()), ("b", b.into())];
        msg("{{a}} → should have been {{b}}", &both).into()
    });
    let last = ExecStateHist {
        q: e.q,
        okrs,
        avg: Num(avg),
        misread,
        skipped: Some(skipped),
    };
    if let Some(e) = &mut s.exec {
        e.hist.insert(0, last);
        e.hist.truncate(HISTORY);
    }
}
/// [M120] The review teaches the owner of each goal (Kolb 1984, learning from experience): 3%·(0.5 + score) of the
/// way to 100 in their main skill.
fn learn(p: &mut Person, score: f64) {
    let w = if p.role == "ceo" {
        [0.0, 0.05, 0.45, 0.5]
    } else {
        role_of(&p.role).w
    };
    let k = (0..4).fold(0, |a, b| if w[b] > w[a] { b } else { a });
    let more = 0.03 * (0.5 + score) * (100.0 - *p.sk[k]);
    p.sk[k] = Num((*p.sk[k] + more).min(100.0));
    let all = p.gains.entry("Quarterly reviews".into());
    let all = all.or_insert_with(|| [Num(0.0); 4]);
    all[k] = Num(*all[k] + more);
    let roles = Roles::default();
    let role = roles.index(&p.role);
    sync(p, roles.get(role));
}

/// First day of each quarter: review the last plan, then call the meeting.
pub fn quarter_start(s: &mut GameState) {
    let first = s.date().is_some_and(|d| (d.parts().1 - 1) % 3 == 0);
    if s.company.is_none() || !first {
        return;
    }
    review(s);
    if s.exec
        .as_ref()
        .is_some_and(|e| !e.held && !e.props.is_empty())
    {
        // the meeting never happened: nobody heard them
        for p in s.people.iter_mut().filter(|p| is_c_level(p)) {
            p.morale = Num((*p.morale - 2.0).max(0.0));
        }
    }
    let (q, day) = (quarter(s), s.day);
    if !has_team(s) {
        if let Some(e) = &mut s.exec {
            e.props.clear();
            e.picked.clear();
            e.held = false;
            e.q = q;
            e.day = day;
        }
        return;
    }
    let plan = strategy(s);
    let props = proposals(s, plan.kinds.first().map(String::as_str));
    let old = s.exec.as_ref();
    let changed = old.and_then(|e| e.strategy.as_ref());
    let changed = changed.is_some_and(|x| x.focus != plan.focus);
    if let Some(who) = ceo(s).map(|p| first_word(&p.name)).filter(|_| changed) {
        let head = msg(
            "{{v0}} (CEO): new focus, {{v1}}",
            &[("v0", who.into()), ("v1", plan.title.clone().into())],
        );
        feed(s, "", head, message(&plan.why), None, None);
    }
    let count = props.len() as f64;
    let focus = plan.title.clone();
    let old = s.exec.take().unwrap_or_default();
    s.exec = Some(ExecState {
        q: q.clone(),
        day,
        props,
        hist: old.hist,
        strategy: Some(plan),
        delegate: old.delegate,
        ..ExecState::default()
    });
    let ids = recommend(s);
    let delegated = s.exec.as_ref().is_some_and(|e| e.delegate == Some(true));
    if delegated && ceo(s).is_some() {
        ceo_runs(s, &ids);
        return;
    }
    let seats = chiefs(s).map(|p| {
        let seat = seat_title(s, p).unwrap_or_default();
        format!("{} ({seat})", first_word(&p.name))
    });
    let you = own_seat(s).map(|_| "you".to_owned());
    let who: Vec<String> = seats.chain(you).collect();
    let body = msg(
        "{{v0}} bring {{length}} proposals. Pick the plan for the quarter (Company → Leadership). Recommended for the focus \"{{focus}}\":\n\n{{v2}}",
        &[
            ("v0", who.join(", ").into()),
            ("length", count.into()),
            ("focus", focus.into()),
            ("v2", plan_text(s, &ids).into()),
        ],
    );
    let titles = ids.iter().filter_map(|id| {
        let o = goals(s).iter().find(|o| o.id == *id);
        o.map(|o| o.title.clone())
    });
    let pair =
        |a: FeedText, b: FeedText| msg("{{a}}; {{b}}", &[("a", a.into()), ("b", b.into())]).into();
    let titles = titles.reduce(pair).unwrap_or_default();
    let choices = vec![
        (
            msg("Approve this plan: {{v0}}", &[("v0", titles.into())]),
            json!({ "t": "execPick", "ids": ids }),
        ),
        (is("I'll choose myself"), noop()),
    ];
    let head = msg("{{v0}} executive meeting", &[("v0", q.into())]);
    feed(s, "decision", head, body, Some(choices), None);
}
fn message(t: &FeedText) -> FeedMessage {
    match t {
        FeedText::Msg(m) => m.clone(),
        FeedText::Text(t) => is(t),
    }
}

/// Every week: your leaders work on the plan, and the strategist looks at what matters most.
pub fn week(s: &mut GameState) {
    plan_week(s);
    outlook::week(s);
}
/// [#357] A failed attempt costs a week, not a month.
fn plan_week(s: &mut GameState) {
    let Some(e) = s.exec.as_ref().filter(|e| e.held && !e.picked.is_empty()) else {
        return;
    };
    let days = *s.day - *e.day;
    if days == 0.0 || days % 7.0 != 0.0 {
        return;
    }
    let ours = e.props.iter().filter(|o| e.picked.contains(&o.id));
    let ids: Vec<String> = ours.map(|o| o.id.clone()).collect();
    let new = leaders_work(s, &ids);
    if new.done.is_empty() && new.failed.is_empty() {
        return;
    }
    if let Some(e) = &mut s.exec {
        let work = e.work.get_or_insert_default();
        work.done.extend(new.done);
        work.failed.extend(new.failed);
    }
}
fn deal_step(key: &str) -> bool {
    key == "nav:deals" || key.starts_with("dd:") || key.starts_with("buy:")
}
/// [M117] New steps the numbers now call for are counted; they join the plan when you press Re-plan. Companies for
/// sale change every month, so those steps follow the market.
fn refresh(s: &mut GameState) {
    for at in 0..goals(s).len() {
        let mut o = goals(s)[at].clone();
        if o.end.is_some() {
            continue;
        }
        let had = o.steps.as_ref().is_some_and(|x| !x.is_empty());
        if let Some(steps) = &mut o.steps {
            steps.retain(|x| x.done == Some(true) || x.key != "enter");
        }
        let fresh = plan_for(s, &o);
        let steps = o.steps.take();
        let old = |x: &Step| x.done != Some(true) && deal_step(&x.key);
        let steps = steps.map(|all| {
            let now = |x: Step| {
                if !old(&x) {
                    return Some(x);
                }
                let now = fresh.iter().find(|f| f.key == x.key)?;
                Some(Step {
                    l: now.l.clone(),
                    why: now.why.clone(),
                    go: now.go.clone(),
                    act: now.act.clone(),
                    ..x
                })
            };
            all.into_iter().filter_map(now).collect::<Vec<_>>()
        });
        let none = steps.as_ref().is_none_or(Vec::is_empty);
        if none && !had {
            o.steps = Some(fresh);
            o.extra = Some(Num(0.0));
        } else {
            let known = |f: &&Step| steps.iter().flatten().any(|x| x.key == f.key);
            let new = fresh.iter().filter(|f| !known(f)).count();
            o.extra = Some(Num(new as f64));
            o.steps = steps;
        }
        if let Some(e) = &mut s.exec {
            e.props[at] = o;
        }
    }
}
/// Who did what, once each.
fn grouped_work<'a>(all: impl Iterator<Item = &'a (String, FeedText)>) -> Option<FeedMessage> {
    let mut by: IndexMap<&str, Vec<&FeedText>> = IndexMap::new();
    for (who, what) in all {
        let mine = by.entry(who).or_default();
        if !mine.contains(&what) {
            mine.push(what);
        }
    }
    let line = |(who, what): (&str, Vec<&FeedText>)| {
        let what = list(what.into_iter().cloned());
        msg(
            "{{who}}: {{list}}.",
            &[("who", who.into()), ("list", what.into())],
        )
    };
    join("{{a}} {{b}}", by.into_iter().map(line).collect())
}
/// [M117] Monthly: plans adjust, and you hear what your leaders got done.
pub fn month(s: &mut GameState) {
    if goals(s).is_empty() {
        return;
    }
    refresh(s);
    let day = s.day;
    let Some(e) = s.exec.as_mut().filter(|e| e.held && e.day != day) else {
        return;
    };
    let Some(work) = e.work.take() else { return };
    let mut open = Vec::new();
    for o in goals(s).to_vec() {
        for st in o.steps.into_iter().flatten() {
            if !step_done(s, &st) {
                open.push(st.l);
            }
        }
    }
    // what failed and was done a week later is no news
    let late = grouped_work(work.failed.iter().filter(|x| open.contains(&x.1)));
    let done = grouped_work(work.done.iter());
    let kind = if done.is_some() { "good" } else { "" };
    let body = match (done, late) {
        (Some(done), Some(late)) => msg(
            "{{done}} Still not done: {{late}} They try again every week; you can do it yourself too.",
            &[("done", done.into()), ("late", late.into())],
        ),
        (Some(done), None) => done,
        (None, Some(late)) => msg(
            "Still not done: {{late}} They try again every week; you can do it yourself too.",
            &[("late", late.into())],
        ),
        (None, None) => return,
    };
    let head = is("The executive team worked on the plan");
    feed(s, kind, head, body, None, None);
}
/// [M118] A step that has come true stays ticked for the quarter.
pub fn latch(s: &mut GameState) {
    for goal in 0..goals(s).len() {
        let o = &goals(s)[goal];
        if o.end.is_some() {
            continue;
        }
        for at in 0..o.steps.as_ref().map_or(0, Vec::len) {
            let st = goals(s)[goal].steps.as_ref().map(|all| all[at].clone());
            let Some(mut st) = st.filter(|x| x.done != Some(true)) else {
                continue;
            };
            if step_done(s, &st) {
                st.done = Some(true);
                put(s, goal, at, st);
            }
        }
    }
}
/// A CEO hired mid-quarter sets a strategy at once and calls a meeting.
pub fn ceo_arrives(s: &mut GameState) {
    let Some(who) = ceo(s).map(|p| first_word(&p.name)) else {
        return;
    };
    let (q, day) = (quarter(s), s.day);
    s.exec.get_or_insert_with(|| ExecState {
        q: q.clone(),
        day,
        ..ExecState::default()
    });
    if s.exec.as_ref().is_some_and(|e| e.strategy.is_none()) {
        let plan = strategy(s);
        let head = msg("{{v0}} (CEO): the strategy", &[("v0", who.into())]);
        let body = msg(
            "{{title}}. {{why}} The executive meeting is ready (Company → Leadership).",
            &[
                ("title", plan.title.clone().into()),
                ("why", plan.why.clone().into()),
            ],
        );
        if let Some(e) = &mut s.exec {
            e.strategy = Some(plan);
        }
        feed(s, "", head, body, None, None);
    }
    let Some(e) = s.exec.as_ref().filter(|e| !e.held) else {
        return;
    };
    let plan = e.strategy.as_ref();
    let focus = plan.and_then(|x| x.kinds.first().cloned());
    let props = proposals(s, focus.as_deref());
    let Some(e) = &mut s.exec else { return };
    e.q = q;
    e.day = day;
    e.props = props;
    e.picked.clear();
    if e.delegate == Some(true) {
        let ids = recommend(s);
        ceo_runs(s, &ids);
    }
}

/// You set the focus for the quarter, and the chiefs bring goals for it.
pub fn focus(s: &mut GameState, focus: &str) -> Reply {
    if let Some(p) = ceo(s) {
        let v = [("name", p.name.clone().into())];
        return Some(msg("{{name}} is the CEO and sets the focus.", &v));
    }
    if s.exec.as_ref().is_none_or(|e| e.held) {
        return Some(is(
            "The focus is set for this quarter. You can change it at the next meeting.",
        ));
    }
    let Some(plan) = focused(s, focus) else {
        return Some(is("That focus doesn't fit the company today."));
    };
    let kind = plan.kinds.first().cloned();
    if let Some(e) = &mut s.exec {
        e.strategy = Some(plan);
    }
    let props = proposals(s, kind.as_deref());
    s.exec.as_mut()?.props = props;
    None
}
/// Calls the quarter's meeting now.
pub fn meet(s: &mut GameState) -> Reply {
    if !has_team(s) {
        return Some(is(
            "You need at least one C-level: hire one, promote a manager to Executive, or take a seat yourself (CTO, CMO, CFO…).",
        ));
    }
    let (q, day) = (quarter(s), s.day);
    let met = |e: &ExecState| e.q == q && (e.held || !e.props.is_empty());
    if s.exec.as_ref().is_some_and(met) {
        return Some(is("This quarter's meeting already happened."));
    }
    let plan = strategy(s);
    let props = proposals(s, plan.kinds.first().map(String::as_str));
    let old = s.exec.take().unwrap_or_default();
    s.exec = Some(ExecState {
        q,
        day,
        props,
        hist: old.hist,
        strategy: Some(plan),
        delegate: old.delegate,
        ..ExecState::default()
    });
    if old.delegate == Some(true) && ceo(s).is_some() {
        let ids = recommend(s);
        ceo_runs(s, &ids);
    }
    None
}
/// Leaves the plan to the CEO, or takes it back.
pub fn delegate(s: &mut GameState, on: bool) -> Reply {
    let Some(e) = &mut s.exec else {
        return Some(is("No executive team yet."));
    };
    e.delegate = Some(on);
    if on && !e.held && !e.props.is_empty() && ceo(s).is_some() {
        let ids = recommend(s);
        ceo_runs(s, &ids);
    }
    None
}
/// You carry out a step of a goal.
pub fn do_step(s: &mut GameState, goal: &str, step: &str) -> Reply {
    let at = goals(s).iter().position(|o| o.id == goal)?;
    let steps = goals(s)[at].steps.as_ref()?;
    let k = steps.iter().position(|x| x.id == step)?;
    if steps[k].act.is_none() {
        let st = Step {
            done: Some(true),
            ..steps[k].clone()
        };
        put(s, at, k, st);
        return None;
    }
    run_step(s, at, k)
}
/// A post asked for by a goal.
fn asked(j: &JobPost, goal: &str) -> bool {
    j.src
        .as_ref()
        .map_or_else(String::new, FeedText::plain)
        .starts_with(goal)
}
/// Closes a goal's posts beyond the people it still needs.
fn trim_posts(s: &mut GameState, o: &Okr) -> f64 {
    let (title, mut n) = (o.title.plain(), 0.0);
    // [#403] the steps leave out who is posted for already: counted here with the goal's own posts aside
    let posts = s.jobs.clone();
    s.jobs.retain(|j| !asked(j, &title));
    let steps = plan_for(s, o);
    s.jobs = posts;
    let mut want: HashMap<String, f64> = HashMap::new();
    for x in &steps {
        let mut parts = x.key.split(':');
        if parts.next() == Some("jobs") {
            let role = parts.next().unwrap_or_default().to_owned();
            want.insert(role, number(parts.next()));
        }
    }
    let ids = s.jobs.iter().filter(|j| asked(j, &title));
    let ids: Vec<(String, String)> = ids.map(|j| (j.id.clone(), j.role.clone())).collect();
    for (id, role) in ids {
        let room = want.get(&role).copied().unwrap_or(0.0);
        let Some(at) = s.jobs.iter().position(|j| j.id == id) else {
            continue;
        };
        let mut count = s.jobs[at].count.map_or(1.0, |v| v.0);
        if room == 0.0 {
            s.jobs.remove(at);
            n += 1.0;
        } else if count > room {
            s.jobs[at].count = (room > 1.0).then_some(Num(room));
            count = room.max(1.0);
            n += 1.0;
        }
        want.insert(role, (room - count).max(0.0));
    }
    n
}
/// Goals agreed earlier follow today's numbers; those the work doesn't ask for any more make room for others.
fn reconcile(s: &mut GameState) -> Vec<FeedMessage> {
    let plan = s.exec.as_ref().and_then(|e| e.strategy.as_ref());
    let focus = plan.and_then(|x| x.kinds.first().cloned());
    let fresh = proposals(s, focus.as_deref());
    let mut out = Vec::new();
    let Some(e) = &s.exec else { return out };
    let live = |o: &&Okr| e.picked.contains(&o.id) && o.end.is_none();
    let all = e.props.iter().enumerate().filter(|(_, o)| live(o));
    let all: Vec<usize> = all.map(|x| x.0).collect();
    let mut dropped = 0;
    for at in all {
        let at = at - dropped;
        let mut o = goals(s)[at].clone();
        let near = |f: &&Okr| f.seat == o.seat || f.who == o.who;
        let cat = |f: &Okr| f.cat.clone().unwrap_or_default();
        let mut alike = fresh.iter().filter(near);
        if let Some(now) = alike.find(|f| f.kind == o.kind && cat(f) == cat(&o)) {
            if o.kind == "rev" {
                continue; // [#327] a revenue goal keeps its agreed starting point and target
            }
            let (was, is_now) = (o.title.plain(), now.title.plain());
            if was != is_now {
                for j in s.jobs.iter_mut().filter(|j| asked(j, &was)) {
                    let src = j.src.as_ref().map_or_else(String::new, FeedText::plain);
                    j.src = Some(FeedText::Text(is_now.clone() + &src[was.len()..]));
                }
                let both = [("a", o.title.into()), ("b", now.title.clone().into())];
                out.push(msg("{{a}} → {{b}}", &both));
            }
            o.title = now.title.clone();
            o.why = now.why.clone();
            o.target = now.target;
            if o.kind == "heads" {
                let n = trim_posts(s, &o);
                let mut steps = o.steps.take().unwrap_or_default();
                steps.retain(|x| x.done == Some(true) && !x.key.starts_with("job"));
                steps.extend(plan_for(s, &o));
                o.steps = Some(steps);
                if n > 0.0 {
                    let key = "job posts closed because the new plan doesn't need them: {{n}}";
                    out.push(msg(key, &[("n", n.into())]));
                }
            }
            if let Some(e) = &mut s.exec {
                e.props[at] = o;
            }
            continue;
        }
        if o.kind != "heads" {
            continue;
        }
        let title = o.title.plain();
        let before = s.jobs.len();
        s.jobs.retain(|j| !asked(j, &title));
        let closed = (before - s.jobs.len()) as f64;
        if let Some(e) = &mut s.exec {
            e.picked.retain(|x| *x != o.id);
            e.props.remove(at);
            dropped += 1;
        }
        let new = |f: &&Okr| {
            let taken = |x: &Okr| x.kind == f.kind && cat(x) == cat(f);
            !goals(s).iter().any(taken)
        };
        let alt = fresh.iter().filter(near).find(new).cloned();
        let gone = "Dropped \"{{title}}\": the work doesn't ask for those people";
        let mut parts = vec![msg(gone, &[("title", o.title.clone().into())])];
        if closed > 0.0 {
            parts.push(msg("job posts closed: {{n}}", &[("n", closed.into())]));
        }
        if let Some(mut alt) = alt {
            alt.steps = Some(plan_for(s, &alt));
            let v = [("title", alt.title.clone().into())];
            parts.push(msg("new goal: {{title}}", &v));
            if let Some(e) = &mut s.exec {
                e.picked.push(alt.id.clone());
                e.props.push(alt);
            }
        }
        out.extend(join("{{a}}; {{b}}", parts));
    }
    out
}
/// Checks the plan against today's numbers again.
pub fn replan(s: &mut GameState) -> Reply {
    if goals(s).is_empty() {
        return Some(is("No goals to plan yet."));
    }
    let changed = join("{{a}}. {{b}}", reconcile(s));
    if let Some(changed) = changed {
        let head = is("Plan re-checked against today's numbers");
        let body = msg("{{a}}.", &[("a", changed.into())]);
        feed(s, "", head, body, None, None);
    }
    for at in 0..goals(s).len() {
        let mut o = goals(s)[at].clone();
        if o.end.is_some() {
            continue;
        }
        let mut fresh = plan_for(s, &o);
        let old = o.steps.take().unwrap_or_default();
        let role = |x: &Step| x.key.split(':').nth(1).map(str::to_owned);
        let job = |x: &Step| x.key.starts_with("job");
        let roles: Vec<_> = fresh.iter().filter(|f| job(f)).map(role).collect();
        let stays = |x: &&Step| {
            let again = job(x) && (o.kind == "heads" || roles.contains(&role(x)));
            x.done == Some(true) && !again && !fresh.iter().any(|f| f.key == x.key)
        };
        let mut steps: Vec<Step> = old.iter().filter(stays).cloned().collect();
        for f in &mut fresh {
            let was = old.iter().rev().find(|x| x.key == f.key);
            f.done = was.and_then(|x| x.done);
            f.fail = was.and_then(|x| x.fail.clone());
        }
        steps.append(&mut fresh);
        o.steps = Some(steps);
        o.extra = Some(Num(0.0));
        if let Some(e) = &mut s.exec {
            e.props[at] = o;
        }
    }
    None
}
/// Puts what the advisor found first among the quarter's goals.
pub fn adopt(s: &mut GameState) -> Reply {
    if !has_team(s) {
        return Some(is(
            "Hire a C-level or take a seat first: quarterly goals need an executive team.",
        ));
    }
    let day = s.day;
    let open = |o: &Okr| o.kind == "advisor" && o.end.is_none();
    let known = goals(s).iter().position(open);
    let report = advisor::Report::new(s);
    let steps = report
        .seen(s, known.map(|at| &goals(s)[at]))
        .steps(|_| false);
    let cso = strategist(s);
    let seat = if cso.is_some() { "CSO" } else { "CEO" };
    let who = cso.or_else(|| s.people.iter().find(|p| is_founder(p)));
    let who = who.filter(|_| !steps.is_empty());
    let Some(who) = who else {
        return Some(is("The advisor has no priority actions for this quarter."));
    };
    let id = format!("adv{}", text(*day));
    let mut goal = advised(steps, id, Some(who), |_| seat.into());
    let q = quarter(s);
    let e = s.exec.get_or_insert_with(|| ExecState {
        day,
        ..ExecState::default()
    });
    if e.props.is_empty() && !e.held {
        e.q = q;
        e.day = day;
    }
    let held = e.held;
    if let Some(at) = known {
        // [#351] what you already solved stays in the goal, ticked, even though the advisor no longer lists it
        let old = goals(s)[at].clone();
        let mut all = Vec::new();
        for st in old.steps.clone().into_iter().flatten() {
            if step_done(s, &st) {
                all.push(Step {
                    done: Some(true),
                    ..st
                });
            }
        }
        for st in goal.steps.take().into_iter().flatten() {
            if !all.iter().any(|x| x.key == st.key) {
                all.push(st);
            }
        }
        goal = Okr {
            id: old.id.clone(),
            who: goal.who,
            seat: goal.seat,
            title: goal.title,
            why: goal.why,
            base: goal.base,
            dir: goal.dir,
            target: Num(all.len() as f64),
            steps: Some(all),
            ..old
        };
    } else {
        let all = goals(s);
        if all.iter().any(|o| o.id == goal.id) {
            goal.id = format!("{}-{}", goal.id, all.len());
        }
        goal.start = held.then_some(day);
    }
    let id = goal.id.clone();
    let e = s.exec.as_mut()?;
    match known {
        Some(at) => e.props[at] = goal,
        None => e.props.insert(0, goal),
    }
    if !held {
        return Some(is(if known.is_some() {
            "Advisor plan refreshed for this quarter's meeting."
        } else {
            "Advisor plan added to this quarter's meeting."
        }));
    }
    let mut dropped = None;
    if !e.picked.contains(&id) {
        if e.picked.len() >= MOST {
            let ours = |o: &&Okr| e.picked.contains(&o.id) && o.end.is_none();
            let ours = e.props.iter().filter(ours).filter(|o| o.kind != "advisor");
            let ours: Vec<&Okr> = ours.collect();
            let hires = ours.iter().find(|o| o.kind == "heads").or(ours.last());
            dropped = hires.map(|o| (o.id.clone(), o.title.clone()));
            if let Some((old, _)) = &dropped {
                e.picked.retain(|x| x != old);
                e.props.retain(|o| o.id != *old);
            }
        }
        e.picked.push(id);
    }
    Some(match dropped {
        Some((_, title)) => msg(
            "Advisor plan added to this quarter's goals (replaced \"{{title}}\").",
            &[("title", title.into())],
        ),
        None if known.is_some() => is("Advisor plan refreshed in this quarter's goals."),
        None => is("Advisor plan added to this quarter's goals."),
    })
}
/// Does what a product's market report advises; it counts as done if the game changed.
pub fn follow_advice(s: &mut GameState, key: &str, a: Action) -> Reply {
    let known: HashSet<String> = s.jobs.iter().map(|j| j.id.clone()).collect();
    let mut before = s.clone();
    let reply = act(s, a);
    let (feed, done) = (std::mem::take(&mut s.feed), s.advice_done.take());
    before.feed.clear();
    before.advice_done = None;
    before.draws = s.draws;
    let same = before == *s;
    (s.feed, s.advice_done) = (feed, done);
    if same {
        return reply.or_else(|| Some(is("Nothing changed.")));
    }
    let id = key.split(':').next().unwrap_or_default();
    let product = s.products.iter().find(|p| p.id == id);
    let name = product.map_or("a product", |p| &p.name);
    let src = format!("Market advice on {name}");
    for j in s.jobs.iter_mut().filter(|j| !known.contains(&j.id)) {
        j.src = Some(FeedText::Text(src.clone()));
    }
    let day = s.day;
    let all = s.advice_done.get_or_insert_default();
    all.insert(key.to_owned(), day);
    all.retain(|_, d| *day - **d <= 120.0);
    reply
}

/// A step of a goal as the screens show it.
#[derive(Serialize)]
pub struct StepNow {
    done: bool,
    /// who can carry it out, in order; nobody when it waits for you
    who: Vec<String>,
    /// how likely one try gets it done: its owner tries, then whoever stands behind them (1 − p₁·p₂, two independent
    /// units in parallel: Barlow & Proschan 1975)
    chance: Num,
    /// a step that hires some people: who has joined since the plan, and posts open now
    hires: Option<(f64, f64)>,
}
impl StepNow {
    /// nobody on the team can do it: it waits for you
    pub fn yours(&self) -> bool {
        !self.done && self.who.is_empty()
    }
    /// someone owns it or stands behind its owner, and it isn't done yet
    pub fn waits_for(&self, id: &str) -> bool {
        !self.done && self.who.iter().take(2).any(|w| w == id)
    }
}
#[derive(Serialize)]
pub struct GoalNow {
    id: String,
    now: Num,
    score: Num,
    steps: Vec<StepNow>,
    #[serde(flatten)]
    fit: Fit,
}
/// What the COO carries for the others: steps waiting on their desk, and done by them.
#[derive(Default, Serialize)]
pub struct CooWork {
    pub pending: usize,
    pub done: usize,
    /// empty seats those steps belong to
    pub seats: usize,
}
/// How the quarter's goals are going.
#[derive(Serialize)]
pub struct Progress {
    /// in the order of `exec.props`, with their steps in theirs
    goals: Vec<GoalNow>,
    /// open posts this quarter's plan doesn't ask for
    stale: Vec<String>,
    /// roles the plan hires, each with the goal it is for
    roles: BTreeMap<String, String>,
    /// goals a plan should carry today
    size: usize,
    /// each seat's most pressing finding
    worries: Vec<(&'static str, String)>,
    /// goals on the table that pull in opposite directions, and which one the strategist would pick
    clashes: Vec<Clash>,
}
/// What the meeting starts from: the focuses that fit, and the goals the plan should have.
#[derive(Serialize)]
pub struct Agenda {
    focus: Vec<Strategy>,
    recommended: Vec<String>,
}

/// The role a step hires several people for.
fn counted(key: &str) -> Option<&str> {
    key.strip_prefix("jobs:")?.split(':').next()
}
pub fn step_now(s: &mut GameState, st: &Step) -> StepNow {
    let done = step_done(s, st);
    let who = executors(s, st);
    let miss = |p: &&Person| fail_chance(leader_skill(p));
    let missed = who.iter().take(2).map(miss).product::<f64>();
    StepNow {
        done,
        who: who.iter().map(|p| p.id.clone()).collect(),
        chance: Num(1.0 - missed),
        hires: counted(&st.key).map(|role| progress(s, role)),
    }
}
fn coo_work(s: &GameState, okrs: &[&Okr]) -> CooWork {
    let mut out = CooWork::default();
    let coo = s.people.iter().find(|p| !is_founder(p) && p.role == "coo");
    let Some(coo) = coo else { return out };
    let mut seats = HashSet::new();
    let steps = okrs.iter().flat_map(|o| o.steps.iter().flatten());
    for st in steps.filter(|st| st.act.is_some()) {
        if st.done == Some(true) {
            let by = st.by.as_ref();
            out.done += usize::from(by.is_some_and(|b| b.contains("(COO)")));
        } else if executors(s, st).first().is_some_and(|p| p.id == coo.id) {
            out.pending += 1;
            let seat = step_seat(&st.key);
            if seat != "you" && seat != "exec" && seat_holder(s, seat).is_none() {
                seats.insert(seat);
            }
        }
    }
    out.seats = seats.len();
    out
}
/// The same for a quarter by its name.
pub fn coo_for(s: &GameState, q: &str) -> CooWork {
    let Some(e) = &s.exec else {
        return CooWork::default();
    };
    let past = e.hist.iter().rfind(|h| h.q == q);
    let okrs: Vec<&Okr> = match past {
        Some(h) => h.okrs.iter().collect(),
        None if e.q == q => {
            let live = |o: &&Okr| !e.held || e.picked.contains(&o.id);
            e.props.iter().filter(live).collect()
        }
        None => Vec::new(),
    };
    coo_work(s, &okrs)
}
pub fn goal_now(s: &mut GameState, o: &Okr) -> GoalNow {
    let seen = Report::new(s).seen(s, None);
    goal_in(s, o, &seen)
}
fn goal_in(s: &mut GameState, o: &Okr, seen: &Report) -> GoalNow {
    let now = measure(s, o);
    let score = score(o, now);
    let steps = o.steps.iter().flatten();
    GoalNow {
        id: o.id.clone(),
        now: Num(now),
        score: Num(score),
        steps: steps.map(|st| step_now(s, st)).collect(),
        fit: fit(s, o, score, seen),
    }
}
pub fn progress_now(s: &mut GameState) -> Progress {
    let all = goals(s).to_vec();
    let seen = Report::new(s).seen(s, None);
    let all = all.iter().map(|o| goal_in(s, o, &seen)).collect();
    Progress {
        goals: all,
        stale: crate::actions::stale_jobs(s),
        roles: crate::actions::planned_roles(s),
        size: size(s),
        worries: worries(&seen),
        clashes: clashes(s, goals(s), &seen),
    }
}
pub fn agenda(s: &mut GameState) -> Agenda {
    Agenda {
        focus: options(s),
        recommended: recommend(s),
    }
}
