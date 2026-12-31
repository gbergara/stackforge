//! [#266] The outsourcing company's staffing agreements: requests, people sent, days billed and renewals
//! (`src/engine/staffing.ts`).
use std::collections::{HashMap, HashSet};

use serde::Serialize;

use crate::actions::Reply;
use crate::careers::role_label;
use crate::clients::{know, logistic, weekend};
use crate::contracts::{level_in, reliability, share_of};
use crate::crew::{Crew, is_founder};
use crate::feed::{feed, msg};
use crate::js::{euros, pow, round, text};
use crate::json::Num;
use crate::living::Place;
use crate::money::demand;
use crate::offers::{adbudg, client};
use crate::outsourcing::security_rate;
use crate::state::{
    Agreement, GameState, Person, Receivable, StaffRequest, Sub, SubStaffLog, SubUtil, SubUtilLog,
};

/// The gross margin of a large staffing company (Kforce, 2024).
const MARGIN: f64 = 0.255;
/// Working days in a month.
pub const MONTH: f64 = 21.0;
const ELASTICITY: f64 = 2.0;
/// How satisfaction decides whether a client renews: the slope and the middle.
pub const RENEWAL: (f64, f64) = (0.08, 52.0);
/// Days a client waits for someone in an empty seat.
const PATIENCE: f64 = 30.0;
/// Requests waiting at most.
const WAITING: usize = 5;
/// What each role does at a client, and the year clients start asking for it.
const ROLES: [(&str, &str, f64); 7] = [
    ("backend", "Backend", 1996.0),
    ("frontend", "Frontend", 1996.0),
    ("fullstack", "Backend", 1996.0),
    ("designer", "Design", 1996.0),
    ("ops", "Ops", 1996.0),
    ("qa", "QA", 1998.0),
    ("mobile", "Mobile", 2008.0),
];
/// Skill needed for each level.
const NEED: [f64; 9] = [15.0, 40.0, 60.0, 80.0, 85.0, 90.0, 94.0, 97.0, 99.0];

pub fn task_of(role: &str) -> Option<&'static str> {
    ROLES.iter().find(|r| r.0 == role).map(|r| r.1)
}
fn price_of(x: &Sub) -> f64 {
    match x.stance.as_deref() {
        Some("value") => 0.9,
        Some("premium") => 1.15,
        _ => 1.0,
    }
}
/// Its own name with clients; a new company starts on half of the group's.
pub fn standing(s: &GameState, x: &Sub) -> f64 {
    x.rep.map_or_else(|| round(*s.rep * 0.5), |v| v.0)
}
fn ewma(x: f64, target: f64, alpha: f64) -> f64 {
    x + alpha * (target - x)
}

/// Whether an outsourcing company has someone to send for a request.
pub fn can_send(s: &mut GameState, at: usize, role: &str, need: f64) -> bool {
    let arm = Arm::new(s, at);
    arm.is_some_and(|mut a| !a.candidates(s, role, need).is_empty())
}
/// Someone it could send.
#[derive(Serialize)]
pub struct Free {
    id: String,
    fit: f64,
    /// a project of its own needs them
    busy: bool,
}
pub fn free_for(s: &mut GameState, at: usize, role: &str, need: f64) -> Vec<Free> {
    let Some(mut arm) = Arm::new(s, at) else {
        return Vec::new();
    };
    let all = arm.fitting(s, role, need).into_iter();
    all.map(|(i, fit, busy)| Free {
        id: s.people[i].id.clone(),
        fit,
        busy,
    })
    .collect()
}
/// How good someone would be at running it.
pub fn md_skill(p: &Person) -> f64 {
    0.5 * *p.lead + 0.5 * *p.sk[3]
}
/// Share of the last three months' days its people were paid for.
pub fn paid_time(x: &Sub) -> Option<f64> {
    let u = x.util.as_ref()?;
    let last = u.log[u.log.len().saturating_sub(3)..].iter();
    let rows = || last.clone().map(|r| (*r.b, *r.c)).chain([(*u.b, *u.c)]);
    let days = rows().fold(0.0, |a, r| a + r.1);
    (days > 0.0).then(|| rows().fold(0.0, |a, r| a + r.0) / days)
}

/// Who works for a new client.
#[derive(Clone, Copy)]
enum Choice<'a> {
    /// those no project of ours needs
    Free,
    Best,
    These(&'a [String]),
}

/// One outsourcing company while its day runs.
struct Arm {
    /// which of the subsidiaries
    at: usize,
    /// its people, in the order of its teams
    roster: Vec<usize>,
    places: HashMap<String, usize>,
    crew: Option<Crew>,
}
impl Arm {
    fn new(s: &GameState, at: usize) -> Option<Self> {
        let x = s.subs.as_ref()?.get(at)?;
        let all = s.people.iter().enumerate().rev();
        let places: HashMap<String, usize> = all.map(|(i, p)| (p.id.clone(), i)).collect();
        let mut seen = HashSet::new();
        let mine = s.teams.iter().filter(|t| t.sub.as_ref() == Some(&x.id));
        let roster = mine
            .flat_map(|t| &t.members)
            .filter(|id| seen.insert(id.as_str()))
            .filter_map(|id| places.get(id).copied())
            .collect();
        Some(Self {
            at,
            roster,
            places,
            crew: None,
        })
    }
    fn sub<'a>(&self, s: &'a GameState) -> &'a Sub {
        &s.subs.as_ref().expect("the company this was made for")[self.at]
    }
    fn sub_mut<'a>(&self, s: &'a mut GameState) -> &'a mut Sub {
        &mut s.subs.as_mut().expect("the company this was made for")[self.at]
    }
    fn deals<'a>(&self, s: &'a mut GameState) -> &'a mut Vec<Agreement> {
        self.sub_mut(s).deals.get_or_insert_default()
    }
    fn mine(&self, id: &str) -> Option<usize> {
        let i = self.places.get(id)?;
        self.roster.contains(i).then_some(*i)
    }

    /// How well someone fits a role a client asks for.
    fn fit(&mut self, s: &mut GameState, i: usize, role: &str) -> Option<f64> {
        let task = task_of(role)?;
        let developer = |r: &str| matches!(r, "backend" | "frontend" | "fullstack");
        let own = &s.people[i].role;
        if own != role && !(developer(own) && developer(role)) {
            return None;
        }
        let crew = self.crew.get_or_insert_with(|| Crew::new(s));
        Some(crew.task_fit(s, i, task, None))
    }
    fn candidates(&mut self, s: &mut GameState, role: &str, need: f64) -> Vec<(usize, bool)> {
        let all = self.fitting(s, role, need).into_iter();
        all.map(|(i, _, busy)| (i, busy)).collect()
    }
    /// People it could send, best match first. Each team keeps those its running projects can use.
    fn fitting(&mut self, s: &mut GameState, role: &str, need: f64) -> Vec<(usize, f64, bool)> {
        let (id, md) = (self.sub(s).id.clone(), self.sub(s).md.clone());
        let deals = s
            .subs
            .iter()
            .flatten()
            .flat_map(|x| x.deals.iter().flatten());
        let placed: HashSet<String> = deals.flat_map(|a| a.people.iter().cloned()).collect();
        let mut kept = HashSet::new();
        for t in 0..s.teams.len() {
            if s.teams[t].sub.as_ref() != Some(&id) {
                continue;
            }
            let jobs = s.contracts.iter();
            let jobs = jobs.filter(|c| share_of(s, &c.id).is_some_and(|(team, _)| team == t));
            // a job uses at most one person per kind of work left
            let kinds = jobs.map(|c| {
                let open = c.tasks.iter().filter(|k| *k.done < *k.total);
                open.map(|k| k.kind.as_str())
                    .collect::<HashSet<_>>()
                    .len()
                    .max(1)
            });
            let keep: usize = kinds.sum();
            if keep == 0 {
                continue;
            }
            let here = s.teams[t]
                .members
                .iter()
                .filter(|m| !placed.contains(*m) && Some(*m) != md.as_ref());
            let here: Vec<usize> = here.filter_map(|m| self.places.get(m).copied()).collect();
            let mut best: Vec<(usize, f64)> = Vec::new();
            for i in here {
                let role = s.people[i].role.clone();
                if task_of(&role).is_some() {
                    best.push((i, self.fit(s, i, &role).unwrap_or(0.0)));
                }
            }
            best.sort_by(|a, b| {
                let ids = || s.people[a.0].id.cmp(&s.people[b.0].id);
                b.1.total_cmp(&a.1).then_with(ids)
            });
            kept.extend(best.into_iter().take(keep).map(|(i, _)| i));
        }
        let free = |p: &Person| {
            let stays = p.notice.is_none_or(|d| *d == 0.0) && p.service.is_none();
            Some(&p.id) != md.as_ref() && !is_founder(p) && stays && !placed.contains(&p.id)
        };
        let mut all: Vec<(usize, f64, bool)> = Vec::new();
        for i in self.roster.clone() {
            if !free(&s.people[i]) {
                continue;
            }
            if let Some(fit) = self.fit(s, i, role).filter(|f| *f >= need * 0.9) {
                all.push((i, fit, kept.contains(&i)));
            }
        }
        all.sort_by(|a, b| {
            let ids = || s.people[a.0].id.cmp(&s.people[b.0].id);
            a.2.cmp(&b.2).then(a.1.total_cmp(&b.1)).then_with(ids)
        });
        all
    }

    /// Its people looking for clients, and half of its director's time.
    fn sales(&self, s: &GameState) -> f64 {
        let own = self.roster.iter().fold(0.0, |a, i| {
            let all = s.people[*i].activities.iter();
            let all = all.filter(|q| q.detail.as_ref().is_some_and(|d| d.kind == "bizdev"));
            a + all.fold(0.0, |b, q| b + q.output.map_or(0.0, |v| v.0))
        });
        let md = self.sub(s).md.as_ref().and_then(|id| self.mine(id));
        own + md.map_or(0.0, |i| (0.5 * md_skill(&s.people[i])) / 100.0)
    }
    /// Requests expected in a working day.
    fn requests(&self, s: &GameState) -> f64 {
        let x = self.sub(s);
        let happy = x.deals.iter().flatten().filter(|a| *a.sat >= 70.0).count() as f64;
        let sales = x.sales.map_or_else(|| self.sales(s), |v| v.0);
        demand(s.year())
            * (0.01 + standing(s, x) / 1_500.0 + adbudg(sales, 0.0, 0.2, 1.2, 1.0) + 0.003 * happy)
            * pow(price_of(x), -ELASTICITY)
    }
    /// The price of a day: cost plus margin, half of it priced here and half where the group is.
    fn rate(&self, s: &GameState, role: &str, need: f64) -> f64 {
        let x = self.sub(s);
        let level = level_in(need).max(0.0);
        let (low, high) = (NEED[level as usize], NEED.get(level as usize + 1).copied());
        let up = ((need - low) / (high.unwrap_or(100.0) - low).max(1.0)).clamp(0.0, 1.0);
        let y = s.year();
        let pay = |cc: &str, l: f64| s.market_exact(Place::Country(cc), role, l.min(8.0), false);
        let cost = |cc: &str| {
            (pay(cc, level) * (1.0 - up) + pay(cc, level + 1.0) * up) * (1.0 + security_rate(cc, y))
        };
        let home = s.head_country();
        let here = x.cc.as_deref().unwrap_or(home);
        let day = (0.5 * cost(here) + 0.5 * cost(home)) / (1.0 - MARGIN) / MONTH;
        round(day * price_of(x))
    }
    fn request(&mut self, s: &mut GameState) -> StaffRequest {
        let y = s.year();
        let roles: Vec<&str> = ROLES.iter().filter(|r| r.2 <= y).map(|r| r.0).collect();
        let have = |role: &str| {
            self.roster
                .iter()
                .filter(|i| s.people[**i].role == role)
                .count()
        };
        let weights: Vec<f64> = roles.iter().map(|r| 1.0 + 3.0 * have(r) as f64).collect();
        let role = roles[s.rng().weighted(&weights)];
        let name = standing(s, self.sub(s));
        let big = s.rng().chance(name / 150.0);
        let (ctype, client) = client(s, big);
        // around what its people in that role can do
        let mut fits = Vec::new();
        for i in self.roster.clone() {
            fits.extend(self.fit(s, i, role));
        }
        let known = if fits.is_empty() {
            50.0
        } else {
            fits.iter().fold(0.0, |a, v| a + v) / fits.len() as f64
        };
        let need = round(s.rng().gauss(known, 8.0).clamp(20.0, 90.0));
        let id = s.uid("rq");
        let seats = (1.0 + s.rng().poisson(name / 60.0)).min(6.0);
        let rate = self.rate(s, role, need);
        let term = [3.0, 6.0, 9.0, 12.0][s.rng().weighted(&[3.0, 4.0, 1.0, 2.0])];
        StaffRequest {
            id,
            client,
            ctype,
            big,
            role: role.into(),
            seats: Num(seats),
            need: Num(need),
            rate: Num(rate),
            term: Num(term),
            arr: s.day,
            exp: Num(*s.day + 21.0),
        }
    }

    /// People who left the company or changed company leave their seat.
    fn empty_seats(&self, s: &mut GameState) {
        let here: HashSet<String> = {
            let all = self.roster.iter().map(|i| &s.people[*i]);
            all.filter(|p| p.service.is_none())
                .map(|p| p.id.clone())
                .collect()
        };
        let x = self.sub_mut(s);
        if x.md
            .as_ref()
            .is_some_and(|id| !id.is_empty() && self.mine(id).is_none())
        {
            x.md = None;
        }
        let day = s.day;
        let x = self.sub_mut(s);
        let (md, name) = (x.md.clone(), x.name.clone());
        let mut left = Vec::new();
        for a in x.deals.iter_mut().flatten() {
            let n = a.people.len();
            a.people
                .retain(|id| here.contains(id) && Some(id) != md.as_ref());
            if a.people.len() < n {
                a.empty.get_or_insert(day);
                left.push(a.client.clone());
            }
        }
        for client in left {
            let head = msg("Empty seat at {{client}}", &[("client", client.into())]);
            let body = msg(
                "{{name}} has 30 days to send someone else before the client cancels it.",
                &[("name", name.clone().into())],
            );
            feed(s, "bad", head, body, None, None);
        }
    }
    /// Today's billable and available days.
    fn count_days(&self, s: &mut GameState) {
        let x = self.sub(s);
        let mut at: HashMap<&str, usize> = HashMap::new();
        for (k, a) in x.deals.iter().flatten().enumerate() {
            at.extend(a.people.iter().map(|id| (id.as_str(), k)));
        }
        let (mut billed, mut all) = (Vec::new(), 0.0);
        let mut busy = x.util.as_ref().map_or(0.0, |u| *u.b);
        for p in self.roster.iter().map(|i| &s.people[*i]) {
            if *p.hours == 0.0 || Some(&p.id) == x.md.as_ref() || task_of(&p.role).is_none() {
                continue;
            }
            all += 1.0;
            if let Some(k) = at.get(p.id.as_str()) {
                billed.push(*k);
                busy += 1.0;
                continue;
            }
            let part = p.activities.iter().filter(|v| {
                let job = v.target.as_ref().is_some_and(|t| t.kind == "contract");
                job && v.detail.as_ref().is_some_and(|d| d.kind == "task")
            });
            busy += part.fold(0.0, |q, v| q + *v.share).min(1.0);
        }
        // smoothed over about a month
        let effort = self.sales(s);
        let x = self.sub_mut(s);
        x.sales = Some(Num(ewma(x.sales.map_or(effort, |v| v.0), effort, 0.1)));
        let u = x.util.get_or_insert_with(SubUtil::default);
        *u.c += all;
        u.b = Num(busy);
        for k in billed {
            if let Some(a) = x.deals.as_mut().and_then(|d| d.get_mut(k)) {
                *a.days += 1.0;
            }
        }
    }
    fn new_requests(&mut self, s: &mut GameState) {
        let rate = self.requests(s);
        let mut k = s.rng().poisson(rate);
        while k > 0.0 && self.sub(s).requests.as_ref().map_or(0, Vec::len) < WAITING {
            k -= 1.0;
            let q = self.request(s);
            let x = self.sub_mut(s);
            let (asks, name) = (x.auto == Some(false), x.name.clone());
            x.requests.get_or_insert_default().push(q.clone());
            if !asks {
                continue;
            }
            let head = msg(
                "{{client}} asks {{name}} for people",
                &[("client", q.client.into()), ("name", name.into())],
            );
            let body = msg(
                "{{seats}} × {{role}} for {{term}} months at {{rate}} a day each.",
                &[
                    ("seats", q.seats.0.into()),
                    ("role", role_label(&q.role).into()),
                    ("term", q.term.0.into()),
                    ("rate", euros(*q.rate).into()),
                ],
            );
            feed(s, "", head, body, None, None);
        }
    }
    /// Fills its seats and signs what it can serve, the best paid first.
    fn send_people(&mut self, s: &mut GameState) {
        for k in 0..self.sub(s).deals.as_ref().map_or(0, Vec::len) {
            let a = &self.deals(s)[k];
            let (role, need) = (a.role.clone(), *a.need);
            if a.people.len() as f64 >= *a.seats {
                continue;
            }
            for (i, busy) in self.candidates(s, &role, need) {
                let id = s.people[i].id.clone();
                let a = &mut self.deals(s)[k];
                if !busy && (a.people.len() as f64) < *a.seats {
                    a.people.push(id);
                    if a.people.len() as f64 >= *a.seats {
                        a.empty = None;
                    }
                }
            }
        }
        let mut best = self.sub(s).requests.clone().unwrap_or_default();
        best.sort_by(|a, b| b.rate.total_cmp(&a.rate));
        for q in best {
            self.sign(s, q, Choice::Free);
        }
    }
    /// Signs a request with people nobody else needs, or with those you choose. Says how many start.
    fn sign(&mut self, s: &mut GameState, q: StaffRequest, chosen: Choice) -> usize {
        let all = self.candidates(s, &q.role, *q.need).into_iter();
        let all = all.map(|(i, busy)| (s.people[i].id.clone(), busy));
        let wanted = |id: &String, busy: bool| match chosen {
            Choice::Free => !busy,
            Choice::Best => true,
            Choice::These(ids) => ids.contains(id),
        };
        let ours = all.filter(|(id, busy)| wanted(id, *busy));
        let people: Vec<String> = ours.take(*q.seats as usize).map(|x| x.0).collect();
        if people.is_empty() {
            return 0;
        }
        let (id, day) = (s.uid("ag"), s.day);
        know(s, &q.client, &q.ctype, q.big);
        let n = people.len() as f64;
        let x = self.sub_mut(s);
        if let Some(all) = &mut x.requests {
            all.retain(|v| v.id != q.id);
        }
        let name = x.name.clone();
        x.deals.get_or_insert_default().push(Agreement {
            id,
            client: q.client.clone(),
            ctype: q.ctype,
            big: q.big,
            role: q.role,
            seats: q.seats,
            need: q.need,
            rate: q.rate,
            start: day,
            end: Num(*day + round(*q.term * 30.4)),
            term: q.term,
            people,
            sat: Num(65.0),
            empty: (n < *q.seats).then_some(day),
            ..Agreement::default()
        });
        let head = msg(
            "{{name}} signed {{client}}",
            &[("name", name.into()), ("client", q.client.into())],
        );
        let body = msg(
            "{{n}} of {{seats}} people for {{term}} months at {{rate}} a day each, invoiced monthly.",
            &[
                ("n", n.into()),
                ("seats", q.seats.0.into()),
                ("term", q.term.0.into()),
                ("rate", euros(*q.rate).into()),
            ],
        );
        feed(s, "good", head, body, None, None);
        n as usize
    }

    /// The month's opinion of the client: the people sent against what was expected (Oliver 1980).
    fn satisfy(&mut self, s: &mut GameState, k: usize) {
        let a = self.deals(s)[k].clone();
        let mut sum = 0.0;
        for seat in 0..*a.seats as usize {
            let who = a
                .people
                .get(seat)
                .and_then(|id| self.places.get(id).copied());
            sum += match who {
                Some(i) => {
                    let fit = self.fit(s, i, &a.role).unwrap_or(0.0);
                    let work = fit * (*s.people[i].morale / 75.0).min(1.15);
                    (62.0 + (work - *a.need)).clamp(0.0, 100.0)
                }
                None => 20.0,
            };
        }
        let now = ewma(*a.sat, sum / a.seats.max(1.0), 0.35);
        self.deals(s)[k].sat = Num(now.clamp(0.0, 100.0));
    }
    fn bill(&self, s: &mut GameState, k: usize) {
        let a = self.deals(s)[k].clone();
        let amount = round(*a.days * *a.rate);
        if amount <= 0.0 {
            return;
        }
        let reliable = reliability(s, &a.client);
        let day = *s.day;
        let due = day + 30.0;
        let id = s.uid("inv");
        let r = &mut s.rng();
        let late = if r.chance(reliable) {
            0.0
        } else {
            round(r.exponential(20.0)) + 3.0
        };
        let bad = r.chance((1.0 - reliable) * 0.15);
        let days = text(*a.days);
        s.receivables.push(Receivable {
            id,
            client: a.client,
            title: format!("{}: {days} days", role_label(&a.role)),
            amt: Num(amount),
            issued: Num(day),
            due: Num(due),
            pays: Num(due + late),
            bad,
            note: format!("Staffing, {days} days at {}", euros(*a.rate)),
            sub: Some(self.sub(s).id.clone()),
            ..Receivable::default()
        });
        let a = &mut self.deals(s)[k];
        *a.billed += amount;
        a.days = Num(0.0);
        let log = self.sub_mut(s).staff_log.get_or_insert_default();
        log.retain(|e| *e.d > day - 730.0);
        log.push(SubStaffLog {
            d: Num(day),
            amt: Num(amount),
        });
    }
    /// Closes an agreement: the rest is billed, and people hear how it went.
    fn finish(&self, s: &mut GameState, k: usize) -> Agreement {
        self.bill(s, k);
        let a = self.deals(s).remove(k);
        let before = standing(s, self.sub(s));
        let next = ewma(before, *a.sat, 0.15).clamp(0.0, 100.0);
        // an unhappy client never improves a small company's name
        let next = if *a.sat < 50.0 {
            before.min(next)
        } else {
            next
        };
        self.sub_mut(s).rep = Some(Num(next));
        if let Some(c) = s.clients.get_mut(&a.client) {
            c.sat = Num(ewma(*c.sat, *a.sat, 0.4).clamp(0.0, 100.0));
        }
        a
    }
    /// A day of one agreement; false once it's over.
    fn agreement(&mut self, s: &mut GameState, k: usize, first: bool) -> bool {
        if first {
            self.satisfy(s, k);
            self.bill(s, k);
        }
        let day = *s.day;
        let name = self.sub(s).name.clone();
        let who = |a: &Agreement| {
            [
                ("client", a.client.clone().into()),
                ("name", name.clone().into()),
            ]
        };
        let a = &mut self.deals(s)[k];
        if a.empty.is_some_and(|d| day - *d >= PATIENCE) {
            a.sat = Num((*a.sat - 10.0).max(0.0));
            a.seats = Num(a.people.len() as f64);
            a.empty = None;
            if a.people.is_empty() {
                let a = self.finish(s, k);
                let head = msg("{{client}} left {{name}}", &who(&a));
                let body = msg("Their seat stayed empty for a month.", &[]);
                feed(s, "bad", head, body, None, None);
                return false;
            }
        }
        if day < *a.end {
            return true;
        }
        let stays = logistic(*a.sat, RENEWAL.0, RENEWAL.1);
        if s.rng().chance(stays) {
            let a = self.deals(s)[k].clone();
            let rate = self.rate(s, &a.role, *a.need);
            let head = msg("{{client}} renewed with {{name}}", &who(&a));
            let body = msg(
                "{{term}} more months at {{rate}} a day each.",
                &[("term", a.term.0.into()), ("rate", euros(rate).into())],
            );
            let a = &mut self.deals(s)[k];
            a.end = Num(day + round(*a.term * 30.4));
            a.rate = Num(rate);
            a.renewals = Some(Num(a.renewals.map_or(0.0, |v| v.0) + 1.0));
            feed(s, "good", head, body, None, None);
            return true;
        }
        let a = self.finish(s, k);
        let head = msg("{{client}} didn't renew with {{name}}", &who(&a));
        let body = msg(
            "People back on the bench: {{n}}.",
            &[("n", (a.people.len() as f64).into())],
        );
        feed(s, "", head, body, None, None);
        false
    }
    fn close_month(&self, s: &mut GameState) {
        let day = s.day;
        let Some(u) = self.sub_mut(s).util.as_mut().filter(|u| *u.c > 0.0) else {
            return;
        };
        u.log.push(SubUtilLog {
            d: day,
            b: u.b,
            c: u.c,
        });
        let old = u.log.len().saturating_sub(24);
        u.log.drain(..old);
        (u.b, u.c) = (Num(0.0), Num(0.0));
    }
}

/// Requests an outsourcing company can expect in a working day.
pub fn demand_for(s: &GameState, sub: &str) -> Option<f64> {
    let at = s.subs.as_ref()?.iter().position(|x| x.id == sub)?;
    Arm::new(s, at).map(|arm| arm.requests(s))
}
/// A client's request for people, as it would come one day.
pub fn ask_for(s: &mut GameState, sub: &str) -> Option<StaffRequest> {
    let at = s.subs.as_ref()?.iter().position(|x| x.id == sub)?;
    Arm::new(s, at).map(|mut arm| arm.request(s))
}
/// A day of the staffing agreements of every outsourcing company.
pub fn staffing(s: &mut GameState) {
    let weekday = !weekend(s);
    let first = s.date().is_some_and(|d| d.parts().2 == 1);
    for at in 0..s.subs.as_ref().map_or(0, Vec::len) {
        let Some(mut arm) = Arm::new(s, at) else {
            return;
        };
        if arm.sub(s).kind.as_deref() != Some("outsourcing") {
            continue;
        }
        arm.empty_seats(s);
        if weekday {
            arm.count_days(s);
        }
        let day = *s.day;
        let requests = arm.sub_mut(s).requests.get_or_insert_default();
        requests.retain(|q| *q.exp > day);
        if weekday && s.company.is_some() && !arm.roster.is_empty() {
            arm.new_requests(s);
        }
        if weekday && arm.sub(s).auto != Some(false) {
            arm.send_people(s);
        }
        let mut k = 0;
        while k < arm.sub(s).deals.as_ref().map_or(0, Vec::len) {
            if arm.agreement(s, k, first) {
                k += 1;
            }
        }
        if first {
            arm.close_month(s);
        }
    }
}

fn find(s: &GameState, id: &str) -> Option<usize> {
    s.subs.iter().flatten().position(|x| x.id == id)
}
/// The company and one of its agreements.
fn agreement_of(s: &GameState, sub: &str, id: &str) -> Option<(usize, usize)> {
    let at = find(s, sub)?;
    let mut deals = s.subs.as_ref()?[at].deals.iter().flatten();
    Some((at, deals.position(|a| a.id == id)?))
}
const OVER: &str = "That agreement is over.";
fn told(key: &str, client: &str) -> Reply {
    Some(msg(key, &[("client", client.into())]))
}
/// You sign a client's request.
pub fn sign(s: &mut GameState, sub: &str, id: &str, people: Option<&[String]>) -> Reply {
    let all = s.subs.iter().flatten().find(|x| x.id == sub);
    let all = all.and_then(|x| x.requests.as_ref()).into_iter().flatten();
    let q = all.into_iter().find(|q| q.id == id).cloned();
    let arm = find(s, sub).and_then(|at| Arm::new(s, at));
    let (Some(q), Some(mut arm)) = (q, arm) else {
        return Some(msg("That request is gone.", &[]));
    };
    let (client, seats) = (q.client.clone(), *q.seats);
    let n = arm.sign(s, q, people.map_or(Choice::Best, Choice::These));
    if n == 0 {
        let name = arm.sub(s).name.clone();
        return Some(msg(
            "Nobody free in {{name}} fits this request.",
            &[("name", name.into())],
        ));
    }
    Some(msg(
        "Signed {{client}}: {{n}} of {{seats}} people start today.",
        &[
            ("client", client.into()),
            ("n", (n as f64).into()),
            ("seats", seats.into()),
        ],
    ))
}
pub fn decline(s: &mut GameState, sub: &str, id: &str) -> Reply {
    let x = s.subs.iter_mut().flatten().find(|x| x.id == sub)?;
    x.requests.as_mut()?.retain(|q| q.id != id);
    None
}
/// Sends someone to a client, or brings them back.
pub fn seat(s: &mut GameState, sub: &str, id: &str, who: &str, on: bool) -> Reply {
    let found = agreement_of(s, sub, id);
    let arm = found.and_then(|(at, k)| Some((Arm::new(s, at)?, k)));
    let Some((mut arm, k)) = arm else {
        return Some(msg(OVER, &[]));
    };
    let day = s.day;
    let a = &mut arm.deals(s)[k];
    let client = a.client.clone();
    if !on {
        let before = a.people.len();
        a.people.retain(|p| p != who);
        if a.people.len() == before {
            return None;
        }
        a.empty.get_or_insert(day);
        return told(
            "Their seat at {{client}} is empty: the client waits 30 days for a replacement.",
            &client,
        );
    }
    if a.people.len() as f64 >= *a.seats {
        return told("Every seat at {{client}} is taken.", &client);
    }
    let (role, need) = (a.role.clone(), *a.need);
    let all = arm.candidates(s, &role, need);
    if !all.iter().any(|(i, _)| s.people[*i].id == who) {
        return Some(msg(
            "They don't fit this client's request, or they're busy at another.",
            &[],
        ));
    }
    let a = &mut arm.deals(s)[k];
    a.people.push(who.to_owned());
    if a.people.len() as f64 >= *a.seats {
        a.empty = None;
    }
    None
}
/// Breaks an agreement: the client remembers.
pub fn end(s: &mut GameState, sub: &str, id: &str) -> Reply {
    let found = agreement_of(s, sub, id);
    let arm = found.and_then(|(at, k)| Some((Arm::new(s, at)?, k)));
    let Some((arm, k)) = arm else {
        return Some(msg(OVER, &[]));
    };
    let a = &mut arm.deals(s)[k];
    a.sat = Num(a.sat.min(20.0));
    let a = arm.finish(s, k);
    told(
        "You ended the agreement with {{client}}. They won't forget it soon.",
        &a.client,
    )
}
pub fn end_all(s: &mut GameState, sub: &str) {
    let x = s.subs.iter().flatten().find(|x| x.id == sub);
    let deals = x.and_then(|x| x.deals.as_ref()).into_iter().flatten();
    let ids: Vec<String> = deals.map(|a| a.id.clone()).collect();
    for id in ids {
        end(s, sub, &id);
    }
}
