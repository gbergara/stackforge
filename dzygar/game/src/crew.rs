//! How much each person gets done: hours, tiredness, morale, equipment, leadership and team size. Worked out once
//! per step; nobody joins, leaves or changes job during one.

use crate::data::{Role, SKILLS, TASKS, task_skills};
use crate::ids::{Places, ids, places};
use crate::js::pow;
use crate::json::Num;
use crate::skills::{RoleInfo, Roles, Skills, read, sync};
use crate::staff::top_role;
use crate::state::{GameState, Person, Team};
use crate::tables::tables;

/// Tiredness people can keep up without losing output.
const SUSTAIN: f64 = 45.0;
pub const TOP_MANAGER: f64 = 7.0;

/// A role by its id; unknown ones count as developers.
pub fn role_of(id: &str) -> &'static Role {
    let all = &crate::data::ROLES;
    &all.iter().find(|(r, _)| *r == id).unwrap_or(&all[0]).1
}
pub fn department(role: &str) -> &'static str {
    role_of(role).dept
}
impl Role {
    /// The skill someone in this role is judged on.
    pub fn craft(&self, p: &Person) -> f64 {
        self.craft_of(&p.sk, p.care.map_or(0.0, |v| v.0))
    }
    pub fn craft_of(&self, sk: &[Num; 4], care: f64) -> f64 {
        match self.dept {
            "support" => care,
            "founder" => sk.iter().fold(f64::MIN, |a, v| a.max(v.0)),
            _ => {
                let total = self.w.iter().fold(0.0, |a, x| a + x);
                let sum = (0..4).fold(0.0, |a, k| a + *sk[k] * self.w[k]);
                sum / if total == 0.0 { 1.0 } else { total }
            }
        }
    }
}

/// Who is on whose team, by position in the list of people.
pub struct Roster {
    at: Places,
    team: Vec<Option<usize>>,
    members: Vec<Vec<usize>>,
}
impl Roster {
    pub fn new(s: &GameState) -> Self {
        let at = places(&s.people);
        let mut team = vec![None; s.people.len()];
        let mut members = Vec::with_capacity(s.teams.len());
        for (t, x) in s.teams.iter().enumerate() {
            let known: Vec<usize> = x
                .members
                .iter()
                .filter_map(|m| at.get(m).copied())
                .collect();
            for m in &known {
                team[*m].get_or_insert(t);
            }
            members.push(known);
        }
        Self { at, team, members }
    }
    /// Only one person's team, for `mates`.
    pub fn around(s: &GameState, i: usize) -> Self {
        let mine = s.teams.iter().find(|t| t.members.contains(&s.people[i].id));
        let members: &[String] = mine.map_or(&[], |t| &t.members);
        let at = ids(&s.people, members.iter().map(String::as_str));
        let known = members.iter().filter_map(|m| at.get(m.as_str()).copied());
        let mut team = vec![None; s.people.len()];
        team[i] = mine.map(|_| 0);
        Self {
            members: vec![known.collect()],
            at: Places::default(),
            team,
        }
    }
    pub fn person(&self, id: &str) -> Option<usize> {
        self.at.get(id).copied()
    }
    /// Everyone on someone's team, them included; nobody without a team.
    pub fn mates(&self, i: usize) -> &[usize] {
        self.team[i].map_or(&[], |t| &self.members[t])
    }
}

pub fn is_founder(p: &Person) -> bool {
    p.founder == Some(true)
}
/// Chief executive, chief operating officer, or the head of a department.
pub fn is_c_level(p: &Person) -> bool {
    !is_founder(p) && (top_role(&p.role) || (p.track == "mgr" && *p.level >= TOP_MANAGER))
}
/// Part of the day someone in management spends leading, by level: a team lead is the first who does.
pub const LEADING: [f64; 8] = [0.0, 0.0, 0.0, 0.3, 0.7, 0.8, 0.9, 0.95];
/// Part of the day spent leading a team.
pub fn lead_share(p: &Person) -> f64 {
    if is_founder(p) {
        return if p.leads == Some(true) {
            LEADING[3]
        } else {
            0.0
        };
    }
    if p.track != "mgr" || *p.level < 3.0 {
        return 0.0;
    }
    LEADING.get(*p.level as usize).copied().unwrap_or(0.0)
}
/// [M17] What tiredness leaves of a day's work (Pencavel 2014).
pub fn rested(fatigue: f64) -> f64 {
    if fatigue <= SUSTAIN {
        return 1.0;
    }
    (1.0 - (fatigue - SUSTAIN) / 100.0).max(0.55)
}
fn labor(p: &Person) -> f64 {
    (*p.hours / 8.0) * rested(*p.fatigue)
}
/// Engineering, infrastructure and quality answer to one head.
pub fn family(dept: &str) -> &str {
    if matches!(dept, "eng" | "ops" | "qa") {
        "eng"
    } else {
        dept
    }
}

/// How fast a computer is next to a new one today.
pub fn pc_speed(s: &GameState, id: &str) -> f64 {
    let (y, m, _) = s.date().map_or((1996, 1, 1), |d| d.parts());
    let pc = tables().gear(id);
    (compute_index(pc.from) * pc.cls) / compute_index(y as f64 + (m - 1) as f64 / 12.0)
}
/// Response time and output (Doherty & Thadani 1982).
pub fn pc_output(speed: f64) -> f64 {
    (1.0 + 0.06 * speed.log2()).clamp(0.82, 1.08)
}
/// [M43] Single-thread performance growth by era (Hennessy & Patterson 2017).
pub fn compute_index(y: f64) -> f64 {
    let eras = [
        (1998.0, 2003.0, 1.52),
        (2003.0, 2011.0, 1.23),
        (2011.0, 2015.0, 1.12),
        (2015.0, 2100.0, 1.035),
    ];
    let past = eras.iter().take_while(|(from, ..)| y > *from);
    past.fold(1.0, |v, (from, to, grows)| {
        v * pow(*grows, y.min(*to) - from)
    })
}

/// The year's machines and screens, to compare a person's with.
pub struct Era {
    compute: f64,
    screen: f64,
    heat: f64,
}
impl Era {
    pub fn new(s: &GameState) -> Self {
        let (year, month, _) = s.date().map_or((1996, 1, 1), |d| d.parts());
        let y = year as f64;
        let inches: f64 = match year {
            ..2003 => 15.0,
            2003..2006 => 17.0,
            2006..2009 => 19.0,
            2009..2013 => 22.0,
            2013..2018 => 24.0,
            _ => 27.0,
        };
        let cool = s.layout == "cowork" || s.perks.iter().any(|p| p == "ac");
        Self {
            compute: compute_index(y + (month - 1) as f64 / 12.0),
            screen: inches * inches,
            heat: if (month == 7 || month == 8) && !cool {
                0.94
            } else {
                1.0
            },
        }
    }
    /// [M44] [M45] [M47] Response time, screen area and heat.
    pub fn output(&self, p: &Person) -> f64 {
        if p.gear.pc == "nopc" {
            return 0.0;
        }
        let pc = tables().gear(&p.gear.pc);
        let speed = (compute_index(pc.from) * pc.cls) / self.compute;
        pc_output(speed) * self.screens(&p.gear.mon, *p.gear.mon_n) * self.heat
    }
    /// Screen area and output (Czerwinski et al. 2003).
    pub fn screens(&self, id: &str, n: f64) -> f64 {
        let mon = tables().gear(id);
        let area = mon.inch * mon.inch * n * if mon.crt { 0.85 } else { 1.0 };
        (1.0 + 0.04 * (area / self.screen).log2()).clamp(0.94, 1.1)
    }
}

/// How much the chief executive and the department heads add.
pub struct Leadership {
    company: f64,
    /// by department family; the rest get what the chief operating officer adds
    departments: Vec<(&'static str, f64)>,
    rest: f64,
}

/// The head's seat the founder holds: `None` once somebody hired holds it.
fn founder_seat<'a>(s: &'a GameState, roles: &Roles) -> Option<&'a str> {
    let seat = match &s.me_seat {
        None => "exec",
        Some(m) => m.as_deref().filter(|m| !m.is_empty())?,
    };
    let hired = |p: &Person| {
        let dept = roles.get(roles.index(&p.role)).role.dept;
        match seat {
            "exec" => p.role == "ceo" && !is_founder(p),
            "coo" | "cso" => p.role == seat && !is_founder(p),
            _ => {
                is_c_level(p)
                    && !top_role(&p.role)
                    && (dept == seat || (seat == "eng" && matches!(dept, "ops" | "qa")))
            }
        }
    };
    (!s.people.iter().any(hired)).then_some(seat)
}

impl Leadership {
    /// [M115] What a hired chief executive with a strategy adds to everyone's output, half of it before the plan is set.
    pub fn for_company(s: &GameState) -> f64 {
        let ceo = s.people.iter().find(|p| p.role == "ceo" && !is_founder(p));
        let exec = s.exec.as_ref().filter(|e| e.strategy.is_some());
        match (ceo, exec) {
            (Some(p), Some(e)) => {
                let skill = 0.6 * *p.sk[3] + 0.4 * *p.sk[2];
                1.0 + 0.06 * (skill / 100.0) * if e.held { 1.0 } else { 0.5 }
            }
            _ => 1.0,
        }
    }
    pub fn new(s: &GameState, roles: &Roles) -> Self {
        let mut departments: Vec<(&'static str, f64)> = Vec::new();
        let mut raise = |dept: &'static str, lead: f64| {
            let v = 1.0 + (0.04 * lead) / 100.0;
            match departments.iter_mut().find(|(d, _)| *d == dept) {
                Some((_, old)) => *old = old.max(v),
                None => departments.push((dept, v.max(1.0))),
            }
        };
        let heads = || s.people.iter().filter(|p| is_c_level(p));
        for p in heads().filter(|p| !top_role(&p.role)) {
            raise(family(roles.get(roles.index(&p.role)).role.dept), *p.lead);
        }
        let seat = founder_seat(s, roles).filter(|seat| *seat != "exec");
        if let (Some(seat), Some(me)) = (seat, s.founder()) {
            let known = (0..roles.len()).map(|i| family(roles.get(i).role.dept));
            if let Some(dept) = known.into_iter().find(|d| *d == family(seat)) {
                raise(dept, *s.people[me].lead);
            }
        }
        let coo = heads().find(|p| p.role == "coo");
        Self {
            company: Self::for_company(s),
            departments,
            rest: coo.map_or(1.0, |p| 1.0 + (0.02 * *p.lead) / 100.0),
        }
    }
    /// Every department with a chief of its own, and what they multiply its output by.
    pub fn chiefs(&self) -> &[(&'static str, f64)] {
        &self.departments
    }
    /// What a department's own chief multiplies its output by: the strongest, if it has several.
    pub fn chief(&self, dept: &str) -> Option<f64> {
        let theirs = self.departments.iter().find(|(d, _)| *d == family(dept));
        theirs.map(|(_, v)| *v)
    }
    pub fn of(&self, p: &Person, dept: &str) -> f64 {
        if is_c_level(p) {
            return self.company;
        }
        self.company * self.chief(dept).unwrap_or(self.rest)
    }
}

/// What a person brings to any work today.
struct Output {
    role: usize,
    labor: f64,
    mood: f64,
    /// the chief executive's and department head's help
    boost: f64,
    onboarding: f64,
    gear: f64,
    stress: f64,
    /// skills already in step with the older values
    skills: Option<Skills>,
    /// [M10] what working in a team of this size leaves; worked out when asked
    overhead: Option<f64>,
}

pub struct Crew {
    pub roles: Roles,
    at: Places,
    team: Vec<Option<usize>>,
    people: Vec<Output>,
}

impl Crew {
    pub fn new(s: &GameState) -> Self {
        let roles = Roles::default();
        let (era, lead) = (Era::new(s), Leadership::new(s, &roles));
        let stressed = s.money_stress();
        let at = places(&s.people);
        let output = |p: &Person| {
            let role = roles.index(&p.role);
            Output {
                role,
                labor: labor(p),
                mood: (*p.morale / 75.0).min(1.15),
                boost: lead.of(p, roles.get(role).role.dept),
                onboarding: if is_founder(p) {
                    1.0
                } else {
                    (0.5 + (*s.day - *p.hired) / 40.0).min(1.0)
                },
                gear: era.output(p),
                stress: if is_founder(p) && stressed { 0.9 } else { 1.0 },
                skills: None,
                overhead: None,
            }
        };
        let people = s.people.iter().map(output).collect();
        let mut crew = Self {
            team: Vec::new(),
            roles,
            at,
            people,
        };
        crew.teams_changed(s);
        crew
    }

    /// Call after people move between teams or a team shares out its work.
    pub fn teams_changed(&mut self, s: &GameState) {
        self.team = vec![None; s.people.len()];
        for (t, team) in s.teams.iter().enumerate() {
            for i in team.members.iter().filter_map(|m| self.at.get(m)) {
                self.team[*i].get_or_insert(t);
            }
        }
        for p in &mut self.people {
            p.overhead = None;
        }
    }

    pub fn person(&self, id: &str) -> Option<usize> {
        self.at.get(id).copied()
    }
    pub fn members(&self, t: &Team) -> Vec<usize> {
        t.members.iter().filter_map(|m| self.person(m)).collect()
    }
    pub fn team(&self, i: usize) -> Option<usize> {
        self.team[i]
    }
    fn info(&self, i: usize) -> &RoleInfo {
        self.roles.get(self.people[i].role)
    }
    pub fn role(&self, i: usize) -> &'static Role {
        self.info(i).role
    }
    pub fn labor(&self, i: usize) -> f64 {
        self.people[i].labor
    }
    pub fn mood(&self, i: usize) -> f64 {
        self.people[i].mood
    }
    pub fn boost(&self, i: usize) -> f64 {
        self.people[i].boost
    }

    /// Their thirteen skills, first brought in step with the older values.
    pub fn skills(&mut self, s: &mut GameState, i: usize) -> Skills {
        if let Some(x) = self.people[i].skills {
            return x;
        }
        let p = &mut s.people[i];
        let Some(before) = p.skills.as_ref().map(read) else {
            return self.info(i).all_older_values(p);
        };
        let x = sync(p, self.info(i));
        // a step that changes nothing changes nothing the next time either
        if p.skills.as_ref().map(read) == Some(before) {
            self.people[i].skills = Some(x);
        }
        x
    }
    pub fn skill_mix(&mut self, s: &mut GameState, i: usize, w: &[(usize, f64)]) -> f64 {
        let x = self.skills(s, i);
        w.iter().fold(0.0, |a, (k, wt)| a + x[*k] * wt)
    }
    pub fn skill(&mut self, s: &mut GameState, i: usize, name: &str) -> f64 {
        let k = SKILLS.iter().position(|k| *k == name).unwrap_or(0);
        self.skills(s, i)[k]
    }

    /// How well someone does a kind of task with a technology. A founder counts as at least 75% of their best skill.
    pub fn task_fit(&mut self, s: &mut GameState, i: usize, task: &str, tech: Option<&str>) -> f64 {
        let base = self.skill_mix(s, i, task_skills(task).unwrap_or_default());
        let p = &s.people[i];
        if !is_founder(p) {
            return base * tech_mult(p, tech);
        }
        let best = p.sk.iter().fold(f64::MIN, |a, v| a.max(v.0));
        (base.max(0.75 * best) * tech_mult(p, tech)).max(5.0)
    }

    /// Person-days of output for a day on work they fit this well.
    pub fn rate(&mut self, s: &GameState, i: usize, fit: f64) -> f64 {
        let team = match self.people[i].overhead {
            Some(v) => v,
            None => {
                let v = self.overhead(s, i);
                self.people[i].overhead = Some(v);
                v
            }
        };
        let p = &self.people[i];
        p.boost * (0.3 + fit / 100.0) * p.mood * p.labor * team * p.onboarding * p.gear * p.stress
    }

    /// [M10] [M26] Brooks and Ringelmann: coordination costs time, less with a good lead.
    pub fn overhead(&self, s: &GameState, i: usize) -> f64 {
        let Some(t) = self.team[i].map(|t| &s.teams[t]) else {
            return 1.0;
        };
        let everyone = t.members.len() as f64;
        let on = |id: &String| t.assign.as_ref().and_then(|a| a.map.get(id));
        let me = &s.people[i].id;
        let near = on(me).map_or(everyone, |mine| {
            let with = |id: &&String| {
                *id == me || on(id).is_some_and(|theirs| theirs.iter().any(|k| mine.contains(k)))
            };
            t.members.iter().filter(with).count() as f64
        });
        let n = near + 0.25 * (everyone - near);
        let mut lead = 0.0;
        for p in self.members(t).into_iter().map(|m| &s.people[m]) {
            if *p.lead > lead && lead_share(p) > 0.0 {
                lead = *p.lead;
            }
        }
        let org = s.orgs.iter().flatten().find(|o| o.teams.contains(&t.id));
        let director = org.and_then(|o| self.person(o.director.as_deref()?));
        if let Some(d) = director {
            lead = lead.max(*s.people[d].lead * 0.7);
        }
        coordinated(n, lead)
    }
}
/// What coordinating leaves of a team's output: n people have n(n − 1)/2 ways to talk, which a good lead shortens.
pub fn coordinated(n: f64, lead: f64) -> f64 {
    let kappa = 0.1 - 0.06 * (lead / 100.0);
    (1.0 - (kappa * ((n * (n - 1.0)) / 2.0)) / n.max(1.0)).max(0.45)
}

/// [M57] How well someone knows a technology, or half as well the language behind it, out of 100.
pub fn tech_level(p: &Person, tech: &str) -> f64 {
    let known = |t: &str| {
        let listed = || {
            if p.techs.iter().any(|x| x == t) {
                60.0
            } else {
                0.0
            }
        };
        p.tp.get(t).map_or_else(listed, |v| v.0)
    };
    let base = tables().langs.get(tech).map_or(0.0, |l| known(&l.lang));
    known(tech).max(base * 0.5)
}
/// [M57] Output from knowing a technology, or the language behind it: 0.45 for nothing, 1.1 for an expert.
pub fn tech_mult(p: &Person, tech: Option<&str>) -> f64 {
    let Some(tech) = tech.filter(|t| !t.is_empty()) else {
        return 1.0;
    };
    0.45 + 0.65 * (tech_level(p, tech) / 100.0).sqrt()
}

pub fn task_number(task: &str) -> Option<usize> {
    TASKS.iter().position(|t| *t == task)
}
/// Whether a kind of task is a person's own work.
pub fn can_do(role: &Role, task: &str) -> bool {
    task_number(task).is_some_and(|k| role.can[k])
}
/// [M120] Speed on a kind of task: 1 for their own work, less for nearby work, else 0.
pub fn pace_on(p: &Person, role: &Role, task: &str) -> f64 {
    if is_founder(p) {
        return 1.0;
    }
    task_number(task).map_or(0.0, |k| role.pace[k])
}
