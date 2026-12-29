//! Port of `learnTick` in `src/engine/people.ts`: what everybody learns in a day.
use std::collections::HashMap;

use crate::data::{
    DB_TECHS, LEARN_R, MENTOR_TIME, TEACHING, TECH_K, duty_skills, schedule_days, task_families,
    task_skills, training,
};
use crate::js::{Date, round};
use crate::json::Num;
use crate::skills::{Roles, read, sync, train};
use crate::state::{Activity, ActivityDetail, ActivityTarget, GameState, Person};

/// What this step still needs from rules that are not ported yet.
#[derive(Clone, Copy, Debug, Default)]
pub struct Outside {
    /// The founder's living costs a month (`outgoings`).
    pub living_cost: f64,
    pub money_stress: bool,
}

/// Lookups that hold for the whole step: nobody joins, leaves or changes team during it.
struct Index {
    roles: Roles,
    role: Vec<usize>,
    mentor: Vec<Option<usize>>,
    mentees: Vec<f64>,
    /// The members of each person's team, in order.
    team: Vec<Option<usize>>,
    members: Vec<Vec<usize>>,
}

impl Index {
    fn new(s: &GameState) -> Self {
        let roles = Roles::default();
        let mut at = HashMap::with_capacity(s.people.len());
        for (i, p) in s.people.iter().enumerate() {
            at.entry(p.id.as_str()).or_insert(i);
        }
        let mut mentees = vec![0.0; s.people.len()];
        let find = |id: &Option<String>| id.as_deref().and_then(|id| at.get(id).copied());
        let mentor: Vec<_> = s.people.iter().map(|p| find(&p.mentor)).collect();
        for m in mentor.iter().flatten() {
            mentees[*m] += 1.0;
        }
        let mut team = vec![None; s.people.len()];
        let mut members = Vec::with_capacity(s.teams.len());
        for (t, x) in s.teams.iter().enumerate() {
            let known: Vec<usize> = x
                .members
                .iter()
                .filter_map(|m| at.get(m.as_str()).copied())
                .collect();
            for m in &known {
                team[*m].get_or_insert(t);
            }
            members.push(known);
        }
        Self {
            role: s.people.iter().map(|p| roles.index(&p.role)).collect(),
            roles,
            mentor,
            mentees,
            team,
            members,
        }
    }

    /// The skill a person is judged on.
    fn craft(&self, s: &GameState, i: usize) -> f64 {
        let (p, role) = (&s.people[i], self.roles.get(self.role[i]).role);
        match role.dept {
            "support" => p.care.map_or(0.0, |v| v.0),
            "founder" => p.sk.iter().fold(f64::MIN, |a, v| a.max(v.0)),
            _ => {
                let total = role.w.iter().fold(0.0, |a, x| a + x);
                let sum = (0..4).fold(0.0, |a, k| a + *p.sk[k] * role.w[k]);
                sum / if total == 0.0 { 1.0 } else { total }
            }
        }
    }
}

fn is_founder(p: &Person) -> bool {
    p.founder == Some(true)
}

/// How fast someone learns: the product of every factor that matters by more than half a percent.
fn speed(s: &GameState, ix: &Index, i: usize, out: &Outside) -> f64 {
    let p = &s.people[i];
    let founder = is_founder(p);
    let near = match p.mode.as_deref() {
        Some("remote") => 0.5,
        Some("hybrid") => 0.75,
        _ => 1.0,
    };
    let taught = |m: f64| 1.0 + (m - 1.0) * near;
    let mentoring = if ix.mentor[i].is_some() {
        taught(1.6)
    } else {
        let own = ix.craft(s, i);
        let better = |m: &usize| *m != i && ix.craft(s, *m) > own + 15.0;
        let on_team = ix.team[i].is_some_and(|t| ix.members[t].iter().any(better));
        if on_team { taught(1.3) } else { 1.0 }
    };
    let books = p
        .training
        .as_ref()
        .is_some_and(|t| t.kind == "books" && s.day <= t.until);
    let when = |yes: bool, x: f64| if yes { x } else { 1.0 };
    [
        when(
            p.trait_.contains("Fast learner") || p.trait_.contains("Eager"),
            1.4,
        ),
        mentoring,
        when(books, 1.25),
        *p.morale / 80.0,
        when(p.track == "mgr" && !founder, 0.5),
        p.potential.map_or(1.0, |v| v.0),
        when(founder && s.people.len() <= 2, 1.5),
        when(s.perks.iter().any(|x| x == "library"), 1.05),
        when(founder && out.money_stress, 0.9),
        when(founder && *p.salary >= 1.5 * out.living_cost, 1.1),
    ]
    .into_iter()
    .filter(|f| (f - 1.0).abs() > 0.005)
    .fold(1.0, |a, f| a * f)
}

fn kind(a: &Activity) -> &str {
    a.detail.as_ref().map_or("", |d| &d.kind)
}
fn target(a: &Activity) -> &str {
    a.target.as_ref().map_or("", |t| &t.kind)
}

fn families(a: &Activity) -> [f64; 4] {
    if let Some(w) = &a.w {
        return w.map(|v| v.0);
    }
    if let Some(w) = a.task.as_deref().and_then(task_families) {
        return w;
    }
    match kind(a) {
        "sales" | "prospecting" | "bizdev" => [0.0, 0.0, 0.0, 1.0],
        "marketing" | "brand" => [0.0, 0.4, 0.0, 0.6],
        "support" => [0.15, 0.0, 0.15, 0.25],
        "employer" => [0.8, 0.0, 0.1, 0.15],
        _ => [0.0; 4],
    }
}

fn credit(p: &mut Person, what: &str, g: [f64; 4]) {
    if !p.gains.contains_key(what) {
        p.gains.insert(what.to_owned(), [Num(0.0); 4]);
    }
    let e = &mut p.gains[what];
    for k in 0..4 {
        *e[k] += g[k];
    }
}

fn practise_tool(p: &mut Person, tool: &str, rate: f64) {
    let now = p.tp.get(tool).map_or(0.0, |v| v.0);
    let v = (now + rate * (100.0 - now)).min(100.0);
    match p.tp.get_mut(tool) {
        Some(x) => *x = Num(v),
        None => {
            p.tp.insert(tool.to_owned(), Num(v));
        }
    }
    if v >= 5.0 && !p.techs.iter().any(|t| t == tool) {
        p.techs.push(tool.to_owned());
    }
}

fn grow(v: Option<Num>, rate: f64) -> Option<Num> {
    let v = v.map_or(0.0, |v| v.0);
    Some(Num((v + (rate * (100.0 - v)) / 100.0).min(100.0)))
}

/// One day of learning by doing. A course that ends today is announced by TypeScript for now, so callers must not
/// pass a state where [`course_ends`] is true.
pub fn learn(s: &mut GameState, out: &Outside) {
    let ix = Index::new(s);
    let date = Date::new(&s.start, *s.day);
    let works = date.is_some_and(|d| {
        schedule_days(&s.sched.days).is_some_and(|days| days.contains(&d.weekday()))
    });
    let early = date.is_some_and(|d| d.year() < 2005);
    let (day, headcount) = (*s.day, s.people.len() as f64);
    for i in 0..s.people.len() {
        let fast = speed(s, &ix, i, out);
        let info = ix.roles.get(ix.role[i]);
        let employment = s.employment.is_some();
        let track = s.employment.as_ref().and_then(|e| e.track).map(|t| t.0);
        let p = &mut s.people[i];
        let founder = is_founder(p);

        let away = p
            .training
            .as_ref()
            .filter(|t| t.kind != "books" && day >= *t.from && works);
        if let Some(t) = away.cloned() {
            let (name, pace) = training(&t.kind).unwrap_or(("", 0.0));
            let r = LEARN_R * fast * pace;
            if *t.sk == 4.0 {
                p.care = grow(p.care, r);
            } else {
                let k = *t.sk as usize;
                let g = (r * (100.0 - *p.sk[k])) / 100.0;
                *p.sk[k] = (*p.sk[k] + g).min(100.0);
                let mut gain = [0.0; 4];
                gain[k] = g;
                credit(p, name, gain);
            }
            if let Some(tool) = &t.tech {
                practise_tool(p, tool, TECH_K * 4.0);
            }
            continue;
        }
        if *p.hours == 0.0 {
            continue;
        }
        let idle = |a: &Activity| *a.share == 0.0 || target(a) == "bizdev";
        if founder && !employment && p.activities.iter().all(idle) {
            p.activities.iter_mut().for_each(|a| *a.share *= 0.3);
            let used = p.activities.iter().fold(0.0, |x, a| x + *a.share);
            p.activities.push(teaching(1.0 - used, early));
        }

        let day_part = (*p.hours / 8.0).min(1.5);
        let r = LEARN_R * fast * day_part;
        for n in 0..p.activities.len() {
            let a = &p.activities[n];
            let share = *a.share;
            let own: Vec<(usize, f64)>;
            let named = match (&a.sk, a.task.as_deref()) {
                (Some(sk), _) => {
                    let each = read(sk).into_iter().enumerate();
                    own = each.filter_map(|(k, v)| v.map(|v| (k, v.0))).collect();
                    Some(own.as_slice())
                }
                (None, Some(task)) => task_skills(task),
                _ if a.w.is_some() => None,
                _ => duty_skills(kind(a)),
            };
            let g = match named {
                Some(w) => train(p, info, w, r * share),
                None => {
                    let w = families(a);
                    let g =
                        core::array::from_fn(|k| (r * share * w[k] * (100.0 - *p.sk[k])) / 100.0);
                    if g.iter().any(|x| *x > 0.0) {
                        for k in 0..4 {
                            *p.sk[k] = (*p.sk[k] + g[k]).min(100.0);
                        }
                    }
                    g
                }
            };
            if g.iter().any(|x| *x > 0.0) {
                let label = core::mem::take(&mut p.activities[n].label);
                credit(p, &label, g);
                p.activities[n].label = label;
            }
        }

        let fast = speed(s, &ix, i, out);
        let p = &mut s.people[i];
        for n in 0..p.activities.len() {
            let a = &mut p.activities[n];
            if *a.share == 0.0 {
                continue;
            }
            let share = *a.share;
            if let Some(Some(tool)) = a
                .tech
                .clone()
                .filter(|t| t.as_ref().is_some_and(|t| !t.is_empty()))
            {
                practise_tool(p, &tool, TECH_K * fast * share * day_part);
            }
        }

        if let Some(m) = ix.mentor[i] {
            let theirs = sync(&mut s.people[m], ix.roles.get(ix.role[m]));
            let p = &mut s.people[i];
            let mine = sync(p, info);
            let mut best = None;
            for k in info.role.ad {
                let gap = theirs[*k] - mine[*k];
                if best.is_none_or(|(_, g)| gap > g) {
                    best = Some((*k, gap));
                }
            }
            if let Some((k, _)) = best.filter(|(_, gap)| *gap > 0.0) {
                let g = train(p, info, &[(k, 1.0)], r * MENTOR_TIME);
                credit(p, "Mentoring", g);
            }
        }

        let p = &mut s.people[i];
        let time = |p: &Person, of: &dyn Fn(&Activity) -> f64| {
            p.activities.iter().fold(0.0, |x, a| x + of(a))
        };
        let when = |yes: bool, a: &Activity| if yes { *a.share } else { 0.0 };
        let leading = time(p, &|a| when(target(a) == "lead", a));
        let informal = if *p.level >= 2.0 || founder {
            0.08 + if founder {
                0.04 * (headcount - 1.0).min(10.0)
            } else {
                0.0
            }
        } else {
            0.02
        };
        let led = (r * (leading + informal) * (100.0 - *p.lead)) / 100.0;
        *p.lead = (*p.lead + led).min(100.0);
        if ix.mentees[i] > 0.0 {
            *p.lead = (*p.lead + (r * 0.15 * ix.mentees[i] * (100.0 - *p.lead)) / 100.0).min(100.0);
        }
        let supporting = time(p, &|a| when(matches!(kind(a), "support" | "account"), a));
        let clients = p.activities.iter().any(|a| target(a) == "contract");
        p.care = grow(p.care, r * (supporting + if clients { 0.02 } else { 0.0 }));

        let job = |p: &Person, k: f64| {
            if founder && track == Some(k) {
                time(p, &|a| when(target(a) == "employer", a))
            } else {
                0.0
            }
        };
        let reliable = time(p, &|a| match kind(a) {
            "sre" => *a.share,
            "ops" => *a.share / 2.0,
            _ => 0.0,
        }) + job(p, 4.0);
        let securing = time(p, &|a| when(kind(a) == "sec", a)) + job(p, 5.0);
        let uses_db =
            |a: &Activity| matches!(&a.tech, Some(Some(t)) if DB_TECHS.contains(&t.as_str()));
        let databases = time(p, &|a| when(uses_db(a), a));
        if databases > 0.0 {
            p.db = grow(p.db, r * databases);
        }
        if securing > 0.0 {
            p.sec = grow(p.sec, r * securing);
        }
        if reliable > 0.0 {
            p.rel = grow(p.rel, r * reliable);
        }
        if led > 0.0 {
            credit(p, "Leading people", [0.0; 4]);
        }
        if day % 7.0 == 0.0 {
            weekly(p, day);
        }
    }
}

/// The week's points on a person's charts. The morale target is left empty until `moraleTarget` is ported.
fn weekly(p: &mut Person, day: f64) {
    let morale = round(*p.morale);
    let line = p.mh.get_or_insert_default();
    line.push([day, morale, f64::NAN].map(Num).to_vec());
    if line.len() > 260 {
        line.remove(0);
    }
    let tenth = |v: f64| round(v * 10.0) / 10.0;
    let or0 = |v: Option<Num>| v.map_or(0.0, |v| v.0);
    let mut row = vec![day];
    row.extend(p.sk.iter().map(|v| tenth(v.0)));
    row.extend([*p.lead, or0(p.care), or0(p.rel), or0(p.sec), or0(p.db)].map(tenth));
    p.hist.push(row.into_iter().map(Num).collect());
    if p.hist.len() > 104 {
        p.hist.remove(0);
    }
}

fn teaching(share: f64, early: bool) -> Activity {
    Activity {
        detail: Some(ActivityDetail {
            kind: "teaching".into(),
            product: None,
            context: None,
            task: None,
            tech: None,
            pace: None,
            tasks: None,
            busy: None,
            client: None,
            openings: None,
            topic: None,
            title: None,
            pending: None,
            contractors: None,
            department: None,
            count: None,
            team: None,
        }),
        target: None::<ActivityTarget>,
        label: TEACHING.into(),
        task: None,
        tech: Some(Some(if early { "HTML/CSS" } else { "JavaScript" }.into())),
        share: Num(share),
        output: None,
        w: Some([0.5, 0.2, 0.2, 0.05].map(Num)),
        sk: None,
    }
}

/// Someone's course finished before today.
pub fn course_ends(s: &GameState) -> bool {
    let over = |p: &Person| p.training.as_ref().is_some_and(|t| *s.day > *t.until);
    s.people.iter().any(over)
}

/// The first step of a day: everybody's thirteen skills in step with their older values.
pub fn sync_all(s: &mut GameState) {
    let roles = Roles::default();
    for p in &mut s.people {
        let r = roles.get(roles.index(&p.role));
        sync(p, r);
    }
}
