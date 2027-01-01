//! Job posts: who applies, what your managers and recruiters do with them, and people who write on their own.
use std::cmp::Ordering;

use serde_json::json;

use crate::careers::{self, LEVEL_BAR, level_name, role_label};
use crate::clients::weekend;
use crate::crew::{is_founder, lead_share, role_of};
use crate::desks::{self, Preferences};
use crate::feed::{feed, join, msg};
use crate::founders::full_name;
use crate::hiring::{ask_for, best, care_start, country, level_for, market, offer, sex_of};
use crate::hr::capacity;
use crate::js::{euros, exp, round};
use crate::json::{Map, Num};
use crate::leavers::first_word;
use crate::living::{Place, market_pay, role_pay};
use crate::outsourcing::employer_security;
use crate::payreview::pay_draw;
use crate::posting::c_level_post;
use crate::staff::seat_holder;
use crate::state::{Applicant, FeedMessage, GameState, Inbound, JobPost, JobPostBrief, Person};
use crate::tables::{interp, tables};
use crate::wages::heat;

const TRAITS: [&str; 10] = [
    "Fast learner",
    "Night owl",
    "Pragmatic",
    "Perfectionist",
    "Mentor",
    "Eager",
    "Calm",
    "Ambitious",
    "Detail-oriented",
    "Charismatic",
];
/// Applicants a post keeps, and people who wrote on their own.
const PILE: usize = 8;
const LETTERS: usize = 6;
/// Skill a manager needs at each level.
const MANAGER_BAR: [f64; 8] = [1.0, 40.0, 60.0, 80.0, 90.0, 92.0, 94.0, 97.0];

/// Technologies someone knows, each once.
struct Known(Vec<String>);
impl Known {
    fn add(&mut self, t: &str) {
        if !self.0.iter().any(|x| x == t) {
            self.0.push(t.to_owned());
        }
    }
    /// One of the stacks of a kind, with its language.
    fn stack(&mut self, s: &mut GameState, group: &str, fits: impl Fn(&str) -> bool) {
        let y = s.year();
        let all = tables()
            .stacks
            .iter()
            .filter(|o| o.g == group && o.v != "none");
        let all: Vec<_> = all.filter(|o| o.yr <= y && fits(&o.v)).collect();
        if all.is_empty() {
            return;
        }
        let x = all[s.rng().index(all.len())];
        self.add(&x.skill);
        if let Some(l) = x.lang.as_deref().filter(|l| !l.is_empty()) {
            self.add(l);
        }
    }
    fn one_of(&mut self, s: &mut GameState, all: &[&str]) {
        let i = s.rng().index(all.len());
        self.add(all[i]);
    }
}
/// What someone in a role knows: the stack of the time, and a tool the job asks for.
fn technologies(s: &mut GameState, role: &str) -> Vec<String> {
    let mut k = Known(Vec::new());
    let any = |_: &str| true;
    match (role, role_of(role).dept) {
        ("backend", _) => {
            k.stack(s, "backend", any);
            if s.rng().chance(0.5) {
                k.stack(s, "backend", any);
            }
            k.stack(s, "db", any);
        }
        ("frontend", _) => {
            k.add("HTML/CSS");
            k.add("JavaScript");
            k.stack(s, "frontend", any);
        }
        ("fullstack", _) => {
            k.stack(s, "backend", any);
            k.stack(s, "frontend", any);
            k.stack(s, "db", any);
        }
        ("mobile", _) => k.stack(s, "client", |v| {
            matches!(v, "ios" | "android" | "rn" | "flutter" | "win32")
        }),
        (_, "ops") => {
            k.add("Linux");
            k.stack(s, "host", any);
            if s.rng().chance(0.5) {
                k.one_of(s, &["Perl", "Python"]);
            }
        }
        (_, "qa") => k.one_of(s, &["Python", "JavaScript", "Java"]),
        ("designer", _) => k.add("HTML/CSS"),
        _ => {}
    }
    let y = s.year();
    let out_yet = |t: &str| tables().tech_years.get(t).is_some_and(|from| *from <= y);
    if let Some(r) = tables().roles.get(role) {
        let now = |all: &'static [String]| -> Vec<&'static str> {
            let all = all.iter().map(String::as_str);
            all.filter(|t| out_yet(t)).collect()
        };
        let lists = [now(&r.tools.demand), now(&r.tools.hot), now(&r.tools.other)];
        let pool = lists
            .into_iter()
            .find(|l| !l.is_empty())
            .unwrap_or_default();
        if !pool.is_empty() && !pool.iter().any(|t| k.0.iter().any(|x| x == t)) {
            k.one_of(s, &pool);
        }
    }
    k.0.retain(|t| out_yet(t));
    k.0
}

/// How near and how big a country's pool of developers is.
fn pull(cc: &str, home: &str) -> f64 {
    let t = tables();
    let pool = t.pool.iter().find(|(c, _)| c == cc).map_or(0.5, |x| x.1);
    pool * if t.continents.get(cc) == t.continents.get(home) {
        1.0
    } else {
        0.33
    }
}
/// The country a candidate from afar is from.
fn anywhere(s: &mut GameState, from: &[&'static str], home: &str) -> &'static str {
    let total = from.iter().fold(0.0, |a, c| a + pull(c, home));
    let mut x = s.rng().next() * total;
    for cc in from {
        x -= pull(cc, home);
        if x <= 0.0 {
            return cc;
        }
    }
    from[0]
}
/// Somebody who applies for a post.
pub fn applicant(s: &mut GameState, j: &JobPost) -> Applicant {
    let y = s.year();
    let names = &tables().names;
    let avoid = Preferences::new(s).avoid;
    let all: Vec<&'static str> = names.rows.iter().map(|n| n.cc.as_str()).collect();
    let ok = all
        .iter()
        .copied()
        .filter(|cc| !avoid.iter().any(|a| a == cc));
    let ok: Vec<_> = ok.collect();
    let from = if ok.is_empty() { &all } else { &ok };
    let by = |id: &str| s.offices.iter().find(|o| o.id == id);
    let office = j.office.as_deref().and_then(by).or_else(|| by(&s.hq));
    let city = office.map(|o| o.city.clone());
    let home = city
        .as_deref()
        .map_or("ES", |c| tables().city_country(c))
        .to_owned();
    let here = city.as_deref().map_or(Place::Country("ES"), Place::City);
    let level_here = s.pay_level(here);
    let aimed = j
        .from
        .as_deref()
        .filter(|c| names.get(c).is_some() && j.remote != "onsite");
    let near = match (aimed, j.remote.as_str()) {
        (Some(cc), "remote") => Some(cc),
        (Some(cc), _) if s.rng().chance(0.8) => Some(cc),
        (Some(_), _) => Some(home.as_str()),
        (_, "onsite") => s.rng().chance(0.85).then_some(home.as_str()),
        (_, "hybrid") => s.rng().chance(0.6).then_some(home.as_str()),
        _ => None,
    };
    let cc = near
        .map_or_else(|| anywhere(s, from, &home), |cc| cc)
        .to_owned();
    let of = names
        .get(&cc)
        .or_else(|| names.get("ES"))
        .unwrap_or(&names.rows[0]);
    let woman = s.rng().chance(interp(&of.women, y) / 100.0);
    let female = &tables().female;
    let firsts: Vec<_> = of
        .first
        .iter()
        .filter(|n| female.contains(*n) == woman)
        .collect();
    let mut name = String::new();
    for _ in 0..20 {
        let r = &mut s.rng();
        let first = if firsts.is_empty() {
            &of.first[r.index(of.first.len())]
        } else {
            firsts[r.index(firsts.len())]
        };
        name = full_name(&cc, first, &of.last[r.index(of.last.len())]);
        if !s.people.iter().any(|p| p.name == name) && !j.apps.iter().any(|a| a.name == name) {
            break;
        }
    }
    let role = role_of(&j.role);
    let manager = j.mgr == Some(true);
    let bonus = tables().channels.get(&j.chan).map_or(0.0, |c| c.bonus);
    // managers are strong at the work itself, a level below
    let skilled = if manager {
        (*j.lvl - 1.0).max(2.0)
    } else {
        *j.lvl
    };
    let bar = LEVEL_BAR[skilled.min(8.0) as usize];
    let top = round(s.rng().gauss(bar + 5.0 + bonus, 7.0)).clamp(5.0, 99.0);
    let sk = role.w.map(|w| {
        Num(if w >= 0.5 {
            top
        } else if w > 0.0 {
            round(top * s.rng().range(0.5, 0.85))
        } else {
            round(s.rng().range(5.0, 30.0))
        })
    });
    let mut techs = technologies(s, &j.role);
    let out_yet = tables()
        .tech_years
        .get(&j.lang)
        .is_some_and(|from| *from <= y);
    if out_yet && !techs.contains(&j.lang) && s.rng().chance(0.7) {
        techs.insert(0, j.lang.clone());
    }
    let level_there = if cc == home {
        level_here
    } else {
        s.pay_level(Place::Country(&cc))
    };
    let level = if manager { *j.lvl } else { level_for(top) };
    let market = market_pay(level, y, manager) * role_pay(&j.role, y);
    let ask = market * pay_draw(&mut s.rng(), level, manager);
    let ask = ask
        * if j.remote == "remote" {
            level_there
        } else {
            level_here
        };
    // to 50 euros, or to 5 where pay is low
    let ask = if ask >= 1_000.0 {
        round(ask / 50.0) * 50.0
    } else {
        (round(ask / 5.0) * 5.0).max(5.0)
    };
    let leads = if manager {
        35.0 + (*j.lvl - 3.0) * 15.0
    } else {
        8.0 + *j.lvl * 12.0
    };
    let lead = round(s.rng().gauss(leads, 8.0)).clamp(1.0, 95.0);
    // strong people have better alternatives
    let cmp = s.rng().lognormal(1.0, 0.06) * (1.0 + (top - 60.0).max(0.0) / 200.0);
    let strong = best(&sk);
    let mut tp = Map::new();
    for (i, t) in techs.iter().enumerate() {
        let v = s.rng().gauss(strong * if i == 0 { 1.0 } else { 0.8 }, 10.0);
        tp.insert(t.clone(), Num(round(v.clamp(10.0, 95.0))));
    }
    let id = s.uid("a");
    let nature = TRAITS[s.rng().index(TRAITS.len())];
    let abroad = cc != country(s, j);
    Applicant {
        id,
        sex: Some(sex_of(&name).into()),
        name,
        cc,
        sk,
        techs,
        tp: Some(tp),
        ask: Num(ask),
        iv: false,
        trait_: nature.into(),
        lead: Some(Num(lead)),
        cmp: Some(Num(cmp)),
        pref: Some(workplace(s, y, abroad).into()),
        ..Applicant::default()
    }
}
/// [M98] Where someone wants to work (Barrero, Bloom & Davis 2021).
fn workplace(s: &mut GameState, y: f64, abroad: bool) -> &'static str {
    let (office, hybrid) = match y {
        2_020.0.. => (0.25, 0.5),
        2_010.0.. => (0.55, 0.3),
        _ => (0.75, 0.17),
    };
    let x = s.rng().next() * if abroad { 0.7 } else { 1.0 } + if abroad { 0.3 } else { 0.0 };
    if x < office {
        "onsite"
    } else if x < office + hybrid {
        "hybrid"
    } else {
        "remote"
    }
}

/// Recruiters for each open post, up to one.
pub fn recruiting(s: &GameState) -> f64 {
    if s.jobs.is_empty() {
        return 0.0;
    }
    ((capacity(s, "people").cap * 12.0) / s.jobs.len() as f64).clamp(0.0, 1.0)
}
fn office_skill(p: &Person) -> f64 {
    (0.7 * *p.sk[3] + 0.3 * *p.sk[2]) / 100.0
}
/// The recruiter who runs a post: theirs already, or the least busy. Without a post, the least busy.
pub fn recruiter_for(s: &GameState, j: Option<&JobPost>) -> Option<usize> {
    let day = *s.day;
    let works = |p: &Person| p.notice.is_none_or(|d| *d == 0.0 || *d > day);
    let all = s.people.iter().enumerate();
    let all: Vec<_> = all
        .filter(|(_, p)| role_of(&p.role).dept == "people" && works(p))
        .collect();
    if let Some((i, _)) = all
        .iter()
        .find(|(_, p)| j.is_some_and(|j| Some(&p.id) == j.rec.as_ref()))
    {
        return Some(*i);
    }
    let load = |p: &Person| {
        let others = s
            .jobs
            .iter()
            .filter(|x| j.is_none_or(|j| x.id != j.id) && x.brief.is_some());
        let n = others.filter(|x| x.rec.as_ref() == Some(&p.id)).count() as f64;
        n / ((0.3 + 0.7 * office_skill(p)) * 12.0)
    };
    let least = all.iter().min_by(|(_, a), (_, b)| {
        let better = || office_skill(b).total_cmp(&office_skill(a));
        load(a).total_cmp(&load(b)).then_with(better)
    });
    least.map(|(i, _)| *i)
}
fn recruiter(s: &mut GameState, at: usize) -> Option<usize> {
    let i = recruiter_for(s, Some(&s.jobs[at]))?;
    s.jobs[at].rec = Some(s.people[i].id.clone());
    Some(i)
}

/// [M120] Who hires for a post when hiring is delegated: the team's lead, or whoever answers for them. A C-level is
/// chosen by a hired CEO, or by you.
pub fn hiring_manager(s: &GameState, j: &JobPost) -> Option<usize> {
    let at = |id: &str| s.people.iter().position(|p| p.id == id);
    if c_level_post(j) {
        return s.people.iter().position(|p| p.role == "ceo");
    }
    let t = s.teams.iter().find(|t| t.id == j.team)?;
    let staff = |i: &usize| !is_founder(&s.people[*i]);
    let leads = t.members.iter().filter_map(|id| at(id)).filter(staff);
    let leads = leads.filter(|i| lead_share(&s.people[*i]) > 0.0);
    let lead = leads.min_by(|a, b| {
        let (a, b) = (&s.people[*a], &s.people[*b]);
        b.level.total_cmp(&a.level).then(b.lead.total_cmp(&a.lead))
    });
    if lead.is_some() {
        return lead;
    }
    let mut orgs = s.orgs.iter().flatten();
    let org = orgs.find(|o| o.teams.contains(&t.id));
    let director = org
        .and_then(|o| o.director.as_deref())
        .and_then(at)
        .filter(staff);
    if director.is_some() {
        return director;
    }
    let dept = role_of(&j.role).dept;
    let seat = if matches!(dept, "ops" | "qa" | "design") {
        "eng"
    } else {
        dept
    };
    let chiefs = [seat, "people", "coo", "exec"].into_iter();
    let mut chiefs = chiefs
        .filter_map(|k| seat_holder(s, k))
        .filter(|p| !is_founder(p));
    chiefs.next().and_then(|p| at(&p.id))
}
/// What is left of a team's salary budget a month.
pub fn headroom(s: &GameState, team: &str) -> f64 {
    let budget = s.budget.as_ref().filter(|b| *b.y == s.year());
    let Some(line) = budget.and_then(|b| b.lines.get(&format!("team:{team}"))) else {
        return f64::INFINITY;
    };
    let members = s.teams.iter().find(|t| t.id == team).map(|t| &t.members);
    let here = s
        .people
        .iter()
        .filter(|p| members.is_some_and(|m| m.contains(&p.id)));
    let pay = here.fold(0.0, |a, p| {
        a + *p.salary
            * if is_founder(p) {
                1.0
            } else {
                1.0 + employer_security(s, p)
            }
    });
    **line - pay
}
/// The most a manager may pay: near the market, near what colleagues earn (Adams 1963), and within the budget.
fn ceiling(s: &GameState, j: &JobPost) -> f64 {
    let median = market(s, j, &j.remote, j.from.as_deref());
    let peers = s
        .people
        .iter()
        .filter(|p| !is_founder(p) && p.role == j.role && p.level == j.lvl);
    let top = peers.map(|p| p.salary.0).reduce(f64::max);
    let mut cap = j.sal.max((*j.sal * 1.1).min(median * 1.05));
    if let Some(top) = top {
        cap = cap.min(j.sal.max(top * 1.1));
    }
    if !j.team.is_empty() {
        let left = headroom(s, &j.team);
        if left < *j.sal {
            return 0.0;
        }
        cap = cap.min(left);
    }
    round(cap / 50.0) * 50.0
}
/// The skill a post asks for, less 3 points: interviews are noisy.
pub fn skill_bar(j: &JobPost) -> f64 {
    let level = *j.lvl as usize;
    let need = if j.role == "support" {
        (25.0 + 12.0 * *j.lvl).min(99.0)
    } else if j.mgr == Some(true) {
        MANAGER_BAR[level.min(7)] * 0.9
    } else {
        LEVEL_BAR[level.min(8)] * 0.9
    };
    round(need - 3.0).max(1.0)
}
/// Managers take over their teams' posts, on the terms of the day.
pub fn delegate(s: &mut GameState) {
    if s.delegate.hiring != Some(true) {
        return;
    }
    for at in 0..s.jobs.len() {
        let j = &s.jobs[at];
        let who = hiring_manager(s, j).map(|i| s.people[i].id.clone());
        let by = j.brief.as_ref().and_then(|b| b.by.clone());
        let by = by.filter(|b| !b.is_empty());
        let gone = by.is_some() && by != who;
        let new = who.is_some() && by != who;
        let fresh = new.then(|| {
            let cap = ceiling(s, j);
            JobPostBrief {
                min_sk: Num(skill_bar(j)),
                max_sal: if cap == 0.0 { j.sal } else { Num(cap) },
                day: s.day,
                modes: Some(vec![j.remote.clone()]),
                by: who,
                ..JobPostBrief::default()
            }
        });
        let j = &mut s.jobs[at];
        if gone {
            j.brief = None;
        }
        j.brief = fresh.or(j.brief.take());
    }
    for at in 0..s.jobs.len() {
        let j = &s.jobs[at];
        if !j
            .brief
            .as_ref()
            .is_some_and(|b| b.by.as_ref().is_some_and(|x| !x.is_empty()))
        {
            continue;
        }
        let (bar, cap) = (skill_bar(j), ceiling(s, j));
        let cap = if cap == 0.0 { *j.sal } else { cap };
        if let Some(b) = &mut s.jobs[at].brief {
            (b.min_sk, b.max_sal) = (Num(bar), Num(cap));
        }
    }
}
/// The name of a post: "Senior Backend dev".
fn post_title(j: &JobPost) -> String {
    careers::post_title(&j.role, *j.lvl, j.mgr == Some(true))
}
/// Somebody interviewed: how good they seem, and what they'd join for.
struct Seen {
    a: Applicant,
    skill: f64,
    mode: String,
    ask: f64,
}

/// Interviews, on Mondays and Thursdays, for the posts others run.
fn interviews(s: &mut GameState) {
    if !matches!(*s.day % 7.0, 1.0 | 4.0) {
        return;
    }
    delegate(s);
    let hr = capacity(s, "people");
    let ids: Vec<String> = s.jobs.iter().map(|j| j.id.clone()).collect();
    for id in ids {
        let Some(at) = s.jobs.iter().position(|j| j.id == id) else {
            continue;
        };
        let j = s.jobs[at].clone();
        let Some(b) = j.brief.clone() else { continue };
        let by = b.by.as_ref().filter(|x| !x.is_empty());
        let boss = by.and_then(|id| s.people.iter().position(|p| p.id == *id));
        if hr.cap == 0.0 && boss.is_none() {
            continue;
        }
        let rec = if boss.is_some() {
            None
        } else {
            recruiter(s, at)
        };
        let read = match (boss, rec) {
            (Some(i), _) => *s.people[i].lead / 100.0,
            (_, Some(i)) => office_skill(&s.people[i]),
            _ => hr.best,
        };
        let first = boss
            .or(rec)
            .map_or_else(|| hr.who.clone(), |i| s.people[i].name.clone());
        Round {
            first: first_word(&first),
            managed: boss.is_some(),
            noise: 15.0 * (1.0 - read),
            j,
            b,
        }
        .run(s, at);
    }
}
/// A round of interviews for one post.
struct Round {
    j: JobPost,
    b: JobPostBrief,
    /// who interviews, and whether they are the team's manager
    first: String,
    managed: bool,
    noise: f64,
}
impl Round {
    fn meet(&self, s: &mut GameState, at: usize) -> Vec<Seen> {
        let place = country(s, &self.j).to_owned();
        let own = vec![self.j.remote.clone()];
        let modes = self
            .b
            .modes
            .as_ref()
            .filter(|m| !m.is_empty())
            .unwrap_or(&own);
        let mut out = Vec::new();
        for k in 0..self.j.apps.len() {
            let a = &self.j.apps[k];
            let signal = a.signal.unwrap_or_else(|| {
                let v = a.potential.map_or(1.0, |v| v.0) + s.rng().gauss(0.0, 0.25);
                Num(v.clamp(0.4, 2.8))
            });
            let mine = &mut s.jobs[at].apps[k];
            (mine.iv, mine.signal) = (true, Some(signal));
            let a = mine.clone();
            let level = level_for(best(&a.sk));
            let care = care_start(&self.j.role, level, *a.sk[3]);
            let real = role_of(&self.j.role).craft_of(&a.sk, care);
            // the cheapest way of working they would sign for, the post's own first
            let cost = |m: &String| ask_for(s, &a, m, true, &place);
            let mode = modes.iter().min_by(|x, y| {
                let own = |m: &String| *m != self.j.remote;
                cost(x).total_cmp(&cost(y)).then(own(x).cmp(&own(y)))
            });
            let mode = mode.unwrap_or(&self.j.remote).clone();
            let skill = real + s.rng().gauss(0.0, self.noise);
            out.push(Seen {
                ask: ask_for(s, &a, &mode, true, &place),
                a,
                skill,
                mode,
            });
        }
        out
    }
    fn run(&self, s: &mut GameState, at: usize) {
        let seen = self.meet(s, at);
        let mut fit: Vec<&Seen> = seen.iter().filter(|x| x.skill >= *self.b.min_sk).collect();
        let better = |a: &&Seen, b: &&Seen| -> Ordering { b.skill.total_cmp(&a.skill) };
        fit.sort_by(better);
        let hired = self.offers(s, &fit);
        self.tell(s, &hired);
        if !self.managed {
            let dear = |x: &&&Seen| x.ask > *self.b.max_sal && x.a.flagged != Some(true);
            if let Some(x) = fit.iter().find(dear) {
                self.ask_you(s, x);
            }
        }
        let waited = *s.day - *self.b.day;
        if !fit.is_empty() || self.b.told == Some(true) || waited <= 45.0 {
            return;
        }
        if let Some(b) = self.brief(s) {
            b.told = Some(true);
        }
        let strongest = seen.iter().min_by(|a, b| better(a, b));
        let strongest = strongest.map(|x| {
            msg(
                "; the strongest was about {{v0}} against your bar of {{minSk}}",
                &[
                    ("v0", round(x.skill).into()),
                    ("minSk", self.b.min_sk.0.into()),
                ],
            )
        });
        let head = msg(
            "{{first}}: no match yet for {{v1}}",
            &[
                ("first", self.first.clone().into()),
                ("v1", post_title(&self.j).into()),
            ],
        );
        let body = msg(
            "{{length}} interviewed in {{v1}} days{{v2}}. Lower the bar, raise the salary, or wait.",
            &[
                ("length", (seen.len() as f64).into()),
                ("v1", waited.into()),
                ("v2", strongest.map_or_else(|| "".into(), Into::into)),
            ],
        );
        feed(s, "", head, body, None, None);
    }
    fn brief<'a>(&self, s: &'a mut GameState) -> Option<&'a mut JobPostBrief> {
        let j = s.jobs.iter_mut().find(|j| j.id == self.j.id)?;
        j.brief.as_mut()
    }
    /// Offers the job to everyone who fits and is within the budget, the best first.
    fn offers(&self, s: &mut GameState, fit: &[&Seen]) -> Vec<(String, FeedMessage)> {
        let max = *self.b.max_sal;
        let mut hired = Vec::new();
        for x in fit.iter().filter(|x| x.ask <= max) {
            if !s.jobs.iter().any(|j| j.id == self.j.id) {
                break;
            }
            if self.managed && !self.can_hire(s, x) {
                break;
            }
            let mut pay = max.min(x.ask);
            let mut said = offer(s, &self.j.id, &x.a.id, pay, &x.mode);
            // they name a number within the budget: yes on the spot
            let post = s.jobs.iter().find(|j| j.id == self.j.id);
            let now = post.and_then(|j| j.apps.iter().find(|a| a.id == x.a.id));
            let counter = now
                .and_then(|a| a.counter)
                .filter(|c| **c != 0.0 && **c <= max);
            if let (Err(_), Some(c)) = (&said, counter) {
                pay = *c;
                said = offer(s, &self.j.id, &x.a.id, pay, &x.mode);
            }
            match said {
                Ok(()) => {
                    let line = msg(
                        "{{name}} (skill about {{v1}}, {{v2}}/month)",
                        &[
                            ("name", x.a.name.clone().into()),
                            ("v1", round(x.skill).into()),
                            ("v2", euros(pay).into()),
                        ],
                    );
                    hired.push((x.a.name.clone(), line));
                }
                Err(text) => {
                    let v = [("first", self.first.clone().into()), ("text", text.into())];
                    let head = msg("{{first}}: {{text}}", &v);
                    feed(s, "", head, msg("", &[]), None, None);
                }
            }
        }
        hired
    }
    /// A manager checks there is a desk, and that the budget still takes it.
    fn can_hire(&self, s: &mut GameState, x: &Seen) -> bool {
        let free = desks::free_at(s, self.j.office.as_deref());
        let desk = x.mode == "remote" || free >= desks::need(Some(&x.mode)) - desks::NEARLY;
        if desk && ceiling(s, &self.j) > 0.0 {
            if let Some(b) = self.brief(s) {
                b.held = None;
            }
            return true;
        }
        let Some(b) = self.brief(s) else { return false };
        if b.held.replace(true) == Some(true) {
            return false;
        }
        let why = if desk {
            let team = s.teams.iter().find(|t| t.id == self.j.team);
            let team = team.map_or_else(|| msg("the team", &[]).into(), |t| t.name.clone().into());
            msg(
                "{{v0}}'s salary budget is used up: raise it in Finance → Budget",
                &[("v0", team)],
            )
        } else {
            let id = self.j.office.as_ref().unwrap_or(&s.hq);
            let o = s.offices.iter().find(|o| o.id == *id);
            let o = o.map_or_else(|| msg("the office", &[]).into(), |o| o.name.clone().into());
            msg(
                "there's no free desk at {{v0}}: lease more desks or allow remote on the post",
                &[("v0", o)],
            )
        };
        let head = msg(
            "{{first}} is holding the {{v1}} hire",
            &[
                ("first", self.first.clone().into()),
                ("v1", post_title(&self.j).into()),
            ],
        );
        let body = msg(
            "{{name}} fits (skill about {{v1}}, {{v2}}/month), but {{v3}}. {{first}} will hire once that's sorted.",
            &[
                ("name", x.a.name.clone().into()),
                ("v1", round(x.skill).into()),
                ("v2", euros(x.ask).into()),
                ("v3", why.into()),
                ("first", self.first.clone().into()),
            ],
        );
        feed(s, "", head, body, None, None);
        false
    }
    fn tell(&self, s: &mut GameState, hired: &[(String, FeedMessage)]) {
        let n = hired.len() as f64;
        let Some(list) = join("{{a}}, {{b}}", hired.iter().map(|x| x.1.clone()).collect()) else {
            return;
        };
        let first = || self.first.clone().into();
        let head = if let [(name, _)] = hired {
            let v = [("first", first()), ("name", name.clone().into())];
            msg("{{first}} hired {{name}}", &v)
        } else {
            msg(
                "{{first}} hired {{n}} people",
                &[("first", first()), ("n", n.into())],
            )
        };
        let how = if self.managed {
            "(delegated hiring)"
        } else {
            "you handed over"
        };
        let body = msg(
            "For the {{v0}} job {{v1}}: {{v2}}. Bar: {{minSk}}, ceiling {{v4}}/month.",
            &[
                ("v0", post_title(&self.j).into()),
                ("v1", msg(how, &[]).into()),
                ("v2", list.into()),
                ("minSk", self.b.min_sk.0.into()),
                ("v4", euros(*self.b.max_sal).into()),
            ],
        );
        feed(s, "good", head, body, None, None);
    }
    /// Somebody strong wants more than your maximum: you decide.
    fn ask_you(&self, s: &mut GameState, x: &Seen) {
        let mut all = s.jobs.iter_mut().filter(|j| j.id == self.j.id);
        let apps = all.next().map(|j| &mut j.apps);
        for a in apps.into_iter().flatten().filter(|a| a.id == x.a.id) {
            a.flagged = Some(true);
        }
        let head = msg(
            "{{first}} asks about {{name}}",
            &[
                ("first", self.first.clone().into()),
                ("name", x.a.name.clone().into()),
            ],
        );
        let body = msg(
            "Strong for the {{v0}} job: skill about {{v1}} by {{first}}'s read (your bar: {{minSk}}), but wants {{v4}}/month, above your maximum of {{v5}}.",
            &[
                ("v0", post_title(&self.j).into()),
                ("v1", round(x.skill).into()),
                ("first", self.first.clone().into()),
                ("minSk", self.b.min_sk.0.into()),
                ("v4", euros(x.ask).into()),
                ("v5", euros(*self.b.max_sal).into()),
            ],
        );
        let yes = msg(
            "Offer {{v0}}, {{mode}}",
            &[("v0", euros(x.ask).into()), ("mode", x.mode.clone().into())],
        );
        let hire = json!({ "t": "hire", "job": self.j.id, "app": x.a.id, "salary": Num(x.ask), "mode": x.mode });
        let choices = vec![
            (yes, hire),
            (msg("No, stay within budget", &[]), json!({ "t": "noop" })),
        ];
        feed(s, "decision", head, body, Some(choices), None);
    }
}

/// A day of the job posts: interviews, then new applicants.
pub fn jobs(s: &mut GameState) {
    interviews(s);
    let y = s.year();
    for at in 0..s.jobs.len() {
        let mut j = s.jobs[at].clone();
        if j.apps.len() >= PILE {
            continue;
        }
        let cover = recruiting(s);
        let own = if j.chan == "inhouse" {
            cover.min(1.4)
        } else {
            1.0
        };
        let rate = tables().channels.get(&j.chan).map_or(0.0, |c| c.rate);
        let pay = (*j.sal / market(s, &j, &j.remote, j.from.as_deref())).clamp(0.4, 1.6);
        let mode = match j.remote.as_str() {
            "onsite" => 1.0,
            "hybrid" => 1.2,
            _ if y >= 2_020.0 => 3.0,
            _ => 1.6,
        };
        let hot = exp(-4.0 * heat(s, country(s, &j)));
        let rate = own * rate * hot * pay * mode * (0.6 + *s.rep / 120.0) * 0.6;
        let screens = 0.6 * cover;
        let n = s.rng().poisson(rate * (1.0 + 0.8 * cover));
        let n = n.min((PILE - j.apps.len()) as f64);
        let w = role_of(&j.role).w;
        let score = |x: &Applicant| (0..4).fold(0.0, |t, i| t + *x.sk[i] * w[i]);
        for _ in 0..n as usize {
            let mut a = applicant(s, &j);
            // a recruiter meets two and sends you the stronger
            if screens != 0.0 && s.rng().chance(screens) {
                let b = applicant(s, &j);
                if score(&b) > score(&a) {
                    a = b;
                }
                a.screened = Some(true);
            }
            j.apps.push(a);
        }
        s.jobs[at] = j;
    }
}

const INTERNS: [&str; 8] = [
    "backend",
    "frontend",
    "fullstack",
    "designer",
    "qa",
    "marketer",
    "support",
    "sales",
];
const INTERN_NOTES: [&str; 4] = [
    "Final-year student looking for an internship.",
    "Wrote to you after reading about your products.",
    "Self-taught, building things since age twelve.",
    "Changing careers and willing to learn anything.",
];
/// One more says they're moving to your city.
const NOTES: [&str; 3] = [
    "Saw your products and wants to join.",
    "Heard about you from a client.",
    "Leaving a big company, wants a smaller one.",
];
/// How many people write to you a weekday: for a job, and for an internship.
pub fn letters(s: &GameState) -> [f64; 2] {
    let open = s.company.as_ref().is_some_and(|c| c.form != "sole") && s.employment.is_none();
    if !open {
        return [0.0, 0.0];
    }
    let n = s.people.len() as f64;
    [
        0.01 + *s.rep / 2_500.0 + n / 400.0,
        0.006 + *s.rep / 5_000.0,
    ]
}
/// People who write to you without a post.
pub fn inbound(s: &mut GameState) {
    let day = *s.day;
    s.inbound.retain(|a| *a.exp > day);
    if weekend(s) || s.inbound.len() >= LETTERS {
        return;
    }
    let odds = letters(s);
    for intern in [false, true] {
        if s.rng().chance(odds[usize::from(intern)]) {
            write_in(s, intern);
        }
    }
}
fn write_in(s: &mut GameState, intern: bool) {
    let y = s.year();
    let role = if intern {
        INTERNS[s.rng().index(INTERNS.len())]
    } else {
        // nobody writes in to be CEO or COO
        let all = tables().roles.rows.iter().filter(|r| r.id != "founder");
        let all = all.filter(|r| (r.from == 0.0 || y >= r.from) && role_of(&r.id).dept != "exec");
        let all: Vec<_> = all.collect();
        all[s.rng().index(all.len())].id.as_str()
    };
    let level = if intern {
        0.0
    } else {
        s.rng().poisson(1.2).min(4.0)
    };
    let post = JobPost {
        role: role.into(),
        lvl: Num(level),
        remote: "hybrid".into(),
        chan: "board".into(),
        posted: s.day,
        ..JobPost::default()
    };
    let mut a = applicant(s, &post);
    if intern {
        a.sk = a.sk.map(|v| Num(round(*v * 0.45).max(3.0)));
        a.ask = Num(round((market_pay(0.0, y, false) * 0.35) / 50.0) * 50.0);
    }
    let (middle, spread) = if intern { (1.15, 0.3) } else { (1.0, 0.15) };
    let potential = s.rng().lognormal(middle, spread).clamp(0.6, 2.4);
    let k = s.rng().index(4);
    let note = if intern {
        INTERN_NOTES[k].to_string()
    } else if let Some(note) = NOTES.get(k) {
        note.to_string()
    } else {
        let city = s.headquarters().map_or(s.home_city(), |o| &o.city);
        let city = tables().cities.get(city).map_or("", |c| &c.l);
        format!("Moving to {city} soon.")
    };
    let head = if intern {
        "{{name}} asked for an internship"
    } else {
        "{{name}} wants to work with you"
    };
    let head = msg(head, &[("name", a.name.clone().into())]);
    let what = if intern {
        msg("Intern", &[]).into()
    } else {
        level_name(level).into()
    };
    let body = msg(
        "{{v0}} {{l}}, asks {{v2}}/month. See Team → Hiring.",
        &[
            ("v0", what),
            ("l", role_label(role).into()),
            ("v2", euros(*a.ask).into()),
        ],
    );
    s.inbound.push(Inbound {
        role: role.into(),
        intern,
        exp: Num(*s.day + 21.0),
        arr: s.day,
        note,
        id: a.id,
        name: a.name,
        sex: a.sex,
        cc: a.cc,
        sk: a.sk,
        techs: a.techs,
        tp: a.tp,
        ask: a.ask,
        trait_: a.trait_,
        lead: a.lead,
        cmp: a.cmp,
        pref: a.pref,
        potential: Some(Num(potential)),
        ..Inbound::default()
    });
    feed(s, "", head, body, None, None);
}
