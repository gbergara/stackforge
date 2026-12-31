//! [M103] Studying technologies (`src/engine/research.ts`): what to study next, a day's progress and what it brings.
use serde::Serialize;

use crate::actions::Reply;
use crate::crew::{Crew, department, is_founder};
use crate::feed::{Value, feed, msg};
use crate::js::{pow, round};
use crate::json::Num;
use crate::leavers::first_word;
use crate::stack::GROUPS;
use crate::state::{FeedMessage, GameState, GameStateResearch, Person, Product};
use crate::tables::{StackOption, Tech, tables};

fn tech(id: &str) -> Option<&'static Tech> {
    tables().techs.get(id)
}
fn option(t: &Tech) -> &'static StackOption {
    let o = tables().stack(&t.g, Some(&t.v));
    o.unwrap_or(&tables().stacks[0])
}
/// Bugs a new feature brings: fewer with technology we researched, more with the very newest.
pub fn bug_mult(s: &GameState, p: &Product) -> f64 {
    let now = s.year_frac();
    p.stack.options().fold(1.0, |m, o| {
        if is_done(s, &format!("{}:{}", o.g, o.v)) {
            m * 0.85
        } else if now - o.yr < 3.0 {
            m * 1.25
        } else {
            m
        }
    })
}

pub fn is_done(s: &GameState, id: &str) -> bool {
    s.research
        .as_ref()
        .is_some_and(|r| r.done.iter().any(|d| d == id))
}

/// What is being studied now: its id and name.
pub fn current(s: &GameState) -> Option<&'static str> {
    let id = s.research.as_ref()?.cur.as_deref()?;
    tech(id).map(|t| option(t).l.as_str())
}

/// [M121] 4% faster for each part of the stack the company has studied.
pub fn speed(s: &GameState, p: &Product) -> f64 {
    let studied = |g: &str| {
        let v = p.stack.part(g).filter(|v| !v.is_empty() && *v != "none");
        v.is_some_and(|v| is_done(s, &format!("{g}:{v}")))
    };
    1.0 + 0.04 * GROUPS.iter().filter(|g| studied(g)).count() as f64
}

fn score(s: &GameState, t: &Tech, now: f64) -> f64 {
    let o = option(t);
    let using = |p: &&Product| p.stack.part(&t.g) == Some(&t.v);
    let used = s.products.iter().filter(using).count() as f64;
    let mut v = used * 100.0;
    if used > 0.0 && now - o.yr < 3.0 {
        v += 50.0;
    }
    if tables()
        .cats
        .rows
        .iter()
        .any(|c| c.group == t.g && c.any.contains(&t.v))
    {
        v += 20.0;
    }
    let started = s.research.as_ref().and_then(|r| r.prog.get(&t.id));
    if started.is_some_and(|p| **p > 0.0) {
        v += 30.0;
    }
    v + o.yr / 100.0 - t.cost / 10.0
}

/// Keeps something on the desk: what is under way, then the queue, then the best candidate.
pub fn next(s: &mut GameState) {
    let now = s.year_frac();
    let known = |s: &GameState, id: &str| tech(id).filter(|_| !is_done(s, id));
    let ready = |t: &Tech| option(t).yr <= now.floor();
    let cur = s.research.as_ref().and_then(|r| r.cur.as_deref());
    if cur.is_some_and(|id| known(s, id).is_some()) {
        return;
    }
    let queue = s.research.as_ref().and_then(|r| r.queue.as_deref());
    let mut queue: Vec<&Tech> = queue
        .unwrap_or_default()
        .iter()
        .filter_map(|id| known(s, id))
        .collect();
    let first = queue.iter().copied().find(|t| ready(t));
    queue.retain(|t| first.is_none_or(|f| f.id != t.id));
    let auto = s.research.as_ref().is_none_or(|r| r.auto != Some(false));
    let best = || {
        let free = tables()
            .techs
            .rows
            .iter()
            .filter(|t| ready(t) && !is_done(s, &t.id));
        let scored = free.map(|t| (score(s, t, now), t));
        // the first of equal scores
        scored
            .reduce(|a, b| if b.0 > a.0 { b } else { a })
            .map(|(_, t)| t)
    };
    let pick = first.or_else(|| if auto { best() } else { None });
    let queue = queue.into_iter().map(|t| t.id.clone()).collect();
    let r = s.research.get_or_insert_with(GameStateResearch::default);
    r.queue = Some(queue);
    r.cur = pick.map(|t| t.id.clone());
}

/// [M121] The share of the week engineers have for their own research.
pub fn own_time(s: &GameState, p: &Person, dept: &str) -> f64 {
    let who = p.rd != Some(true) && (dept == "eng" || p.founder == Some(true));
    let r = s
        .research
        .as_ref()
        .filter(|r| who && r.cur.as_deref().is_some_and(|c| !c.is_empty()));
    r.and_then(|r| r.time).map_or(0.0, |t| t.0)
}

/// A day's study by one person: points grow with the square of their code skill (Lotka 1926, Price 1963).
pub fn study(s: &mut GameState, crew: &Crew, i: usize, part: f64) -> f64 {
    let Some(t) = s.research.as_ref().and_then(|r| tech(r.cur.as_deref()?)) else {
        return 0.0;
    };
    let points = 1.5 * pow(*s.people[i].sk[0] / 100.0, 2.0) * crew.labor(i) * part;
    let Some(r) = &mut s.research else { return 0.0 };
    let progress = r.prog.entry(t.id.clone()).or_default();
    *progress = Num(progress.0 + points);
    if progress.0 >= t.cost {
        r.done.push(t.id.clone());
        r.prog.shift_remove(&t.id);
        r.cur = None;
        next(s);
        announce(s, t);
    }
    points
}

fn join(all: Vec<FeedMessage>, how: &str) -> Value {
    let pair = |a: FeedMessage, b: FeedMessage| msg(how, &[("a", a.into()), ("b", b.into())]);
    all.into_iter().reduce(pair).unwrap_or_default().into()
}
const LIST: &str = "{{a}}, {{b}}";
const SENTENCES: &str = "{{a}} {{b}}";

/// What a technology is for: its layer, strengths, weaknesses and the products that need it.
fn purpose(t: &Tech) -> Vec<FeedMessage> {
    let o = option(t);
    let plain = |on: bool, text: &str| on.then(|| msg(text, &[]));
    let good = [
        plain(o.sp >= 8.0, "fast to build with"),
        plain(o.pf >= 8.0, "high performance"),
        plain(o.rl >= 8.0, "very reliable"),
        plain(o.pool >= 8.0, "easy to hire for"),
        plain(o.cost <= 1.0, "cheap to run"),
    ];
    let bad = [
        plain(o.sp <= 4.0, "slow to build with"),
        plain(o.rl <= 4.0, "fragile"),
        plain(o.pool <= 3.0, "hard to hire for"),
        plain(o.cost >= 5.0, "expensive to run"),
    ];
    let needs = tables()
        .cats
        .rows
        .iter()
        .filter(|c| c.group == t.g && c.any.contains(&t.v));
    let (group, what) = match t.g.as_str() {
        "backend" => ("Backend", "the server code: business logic, data and APIs"),
        "frontend" => ("Frontend", "what users see and click in the browser"),
        "client" => ("Client", "the installed app: phone, desktop or game"),
        "db" => ("Database", "where your product keeps its data"),
        _ => (
            "Hosting",
            "where your servers run: uptime, outages and the hosting bill",
        ),
    };
    let mut out = vec![msg(
        "{{group}}: {{description}}. {{note}}",
        &[
            ("group", msg(group, &[]).into()),
            ("description", msg(what, &[]).into()),
            ("note", msg(&o.note, &[]).into()),
        ],
    )];
    let mut say = |key: &str, name: &str, all: Vec<FeedMessage>| {
        if !all.is_empty() {
            out.push(msg(key, &[(name, join(all, LIST))]));
        }
    };
    say(
        "Good: {{traits}}.",
        "traits",
        good.into_iter().flatten().collect(),
    );
    say(
        "Watch out: {{traits}}.",
        "traits",
        bad.into_iter().flatten().collect(),
    );
    let needs = needs.map(|c| msg(&c.l, &[])).collect();
    say("Products that need it: {{products}}.", "products", needs);
    out
}

fn announce(s: &mut GameState, t: &Tech) {
    let o = option(t);
    let name = || Value::from(o.l.as_str());
    let using = s
        .products
        .iter()
        .filter(|p| p.stack.part(&t.g) == Some(&t.v));
    let using: Vec<&str> = using.map(|p| p.name.as_str()).collect();
    let mut details = vec![msg(
        "What you get: every feature built on {{tech}} now ships with 15% fewer hidden bugs, because your engineers have a playbook for it.",
        &[("tech", name())],
    )];
    if s.year_frac() - o.yr < 3.0 {
        details.push(msg("You're ahead of most companies: it's barely out.", &[]));
    }
    details.push(if using.is_empty() {
        msg(
            "None of your products use it yet: pick it in the tech stack of your next product (or move an existing one to it).",
            &[],
        )
    } else {
        msg("It helps {{products}} right away.", &[("products", using.join(", ").into())])
    });
    details.push(msg("Pick the next technology on the Research screen.", &[]));
    let auto = s.research.as_ref().is_some_and(|r| r.auto != Some(false));
    let then = match current(s) {
        Some(next) => msg("Next up: {{tech}}.", &[("tech", next.into())]),
        None if auto => msg("Nothing left to research for now.", &[]),
        None => msg(
            "Nothing queued: pick the next one on the Research screen, or turn on automatic picks.",
            &[],
        ),
    };
    let two = |a: Value, b: Value| msg("{{a}}\n\n{{b}}", &[("a", a), ("b", b)]);
    let body = two(
        two(join(purpose(t), SENTENCES), join(details, SENTENCES)).into(),
        then.into(),
    );
    feed(
        s,
        "good",
        msg("Research complete: {{l}}", &[("l", name())]),
        body,
        None,
        None,
    );
}

/// Studies something now, or pauses.
pub fn study_now(s: &mut GameState, id: Option<&str>) -> Reply {
    let year = s.year_frac().floor();
    let r = s.research.get_or_insert_with(GameStateResearch::default);
    let Some(id) = id.filter(|x| !x.is_empty()) else {
        r.cur = None;
        return Some(msg("Research paused. Progress is kept.", &[]));
    };
    let o = option(tech(id)?);
    let l = ("l", Value::from(o.l.as_str()));
    let done = |x: &str| r.done.iter().any(|d| d == x);
    if done(id) {
        return Some(msg("{{l}} is already researched.", &[l]));
    }
    if o.yr > year {
        let yr = ("yr", o.yr.into());
        return Some(msg("{{l}} doesn't exist until {{yr}}.", &[l, yr]));
    }
    let mut queue = r.queue.take().unwrap_or_default();
    let old = r
        .cur
        .take()
        .filter(|c| c != id && !c.is_empty() && !done(c));
    if let Some(old) = old {
        queue.retain(|x| *x != old);
        queue.insert(0, old);
    }
    queue.retain(|x| x != id);
    r.queue = Some(queue);
    r.cur = Some(id.to_owned());
    let time = r.time.is_some_and(|t| *t != 0.0);
    let studies =
        |p: &Person| p.rd == Some(true) && (is_founder(p) || department(&p.role) == "eng");
    Some(if time || s.people.iter().any(studies) {
        msg("Researching {{l}}.", &[l])
    } else {
        msg(
            "Researching {{l}}. Put an engineer on R&D to make progress.",
            &[l],
        )
    })
}
pub fn queue(s: &mut GameState, id: &str, op: &str) -> Reply {
    let r = s.research.get_or_insert_with(GameStateResearch::default);
    let l = ("l", Value::from(option(tech(id)?).l.as_str()));
    let mut all = r.queue.clone().unwrap_or_default();
    all.retain(|x| x != id);
    if op == "remove" {
        r.queue = Some(all);
        return Some(msg("{{l}} taken off the queue.", &[l]));
    }
    if r.done.iter().any(|d| d == id) {
        return Some(msg("{{l}} is already researched.", &[l]));
    }
    let at = if op == "top" { 0 } else { all.len() };
    all.insert(at, id.to_owned());
    let n = all.len() as f64;
    r.queue = Some(all);
    if r.cur.as_ref().is_none_or(|c| c.is_empty()) {
        next(s);
    }
    Some(if op == "top" {
        msg("{{l}} is next.", &[l])
    } else {
        let n = ("length", n.into());
        msg("{{l}} queued ({{length}} waiting).", &[l, n])
    })
}
pub fn settings(s: &mut GameState, auto: Option<bool>, time: Option<f64>) -> Reply {
    let r = s.research.get_or_insert_with(GameStateResearch::default);
    r.auto = auto.or(r.auto);
    if let Some(t) = time {
        r.time = Some(Num(t.clamp(0.0, 0.2)));
    }
    next(s);
    Some(match (time, auto) {
        (Some(t), _) if t != 0.0 => msg(
            "Engineers now spend {{v0}}% of their time on research.",
            &[("v0", round(t * 100.0).into())],
        ),
        (Some(_), _) => msg(
            "Innovation time off: engineers work on products full-time.",
            &[],
        ),
        (_, Some(true)) => msg("Research picks the next technology by itself.", &[]),
        _ => msg("Research waits for you to pick.", &[]),
    })
}
pub fn full_time(s: &mut GameState, id: &str, on: bool) -> Reply {
    let p = s.people.iter_mut().find(|p| p.id == id)?;
    if on && !is_founder(p) && department(&p.role) != "eng" {
        return Some(msg("Only engineers can do research.", &[]));
    }
    p.rd = on.then_some(true);
    let who = ("v0", first_word(&p.name).into());
    Some(if on {
        msg("{{v0}} now works on R&D full-time.", &[who])
    } else if is_founder(p) {
        msg("You're back on regular work.", &[])
    } else {
        msg("{{v0}} is back on regular work.", &[who])
    })
}

/// What the Research screen shows.
#[derive(Serialize)]
pub struct Page {
    /// what can be studied today, the most useful first
    ready: Vec<&'static str>,
    /// who studies full time, and the points a day everyone's study would bring
    who: Vec<String>,
    rate: f64,
}
pub fn page(s: &GameState) -> Page {
    let now = s.year_frac();
    let all = tables().techs.rows.iter();
    let ready = all.filter(|t| option(t).yr <= now.floor() && !is_done(s, &t.id));
    let mut ready: Vec<_> = ready.map(|t| (score(s, t, now), t.id.as_str())).collect();
    ready.sort_by(|a, b| b.0.total_cmp(&a.0));
    let engineer = |p: &Person| department(&p.role) == "eng" || is_founder(p);
    let full = |p: &Person| p.rd == Some(true) && engineer(p);
    let time = s.research.as_ref().and_then(|r| r.time).map_or(0.0, |t| *t);
    let points = |p: &Person| {
        let works = if *p.hours > 0.0 { 1.0 } else { 0.85 };
        1.5 * pow(*p.sk[0] / 100.0, 2.0) * works
    };
    let sum = |who: &dyn Fn(&Person) -> bool| {
        let all = s.people.iter().filter(|p| who(p));
        all.fold(0.0, |a, p| a + points(p))
    };
    let part = sum(&|p| p.rd != Some(true) && engineer(p));
    Page {
        ready: ready.into_iter().map(|x| x.1).collect(),
        who: s
            .people
            .iter()
            .filter(|p| full(p))
            .map(|p| p.id.clone())
            .collect(),
        rate: sum(&full) + part * time,
    }
}
