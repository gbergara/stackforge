//! [#374] The strategic advisor is a person: how much of the advisor's report reaches you (`src/engine/strategist.ts`).
use crate::actions::Reply;
use crate::advisor::{Area, Finding, Report, Severity};
use crate::careers::{log_career, manager_title, title};
use crate::crew::TOP_MANAGER;
use crate::crew::department;
use crate::crew::is_founder;
use crate::feed::{feed, msg};
use crate::goals::normal_at;
use crate::hiring::seat_taken;
use crate::js::{euros, exp, round};
use crate::json::Num;
use crate::living::Place;
use crate::money::spend;
use crate::planning::solves;
use crate::rivals::leader_skill;
use crate::rng::hash_gauss;
use crate::staff::seat_title;
use crate::state::{GameState, GameStateStratReview, GameStateStratWas, Okr, Person};

/// Days a bought review stays good for.
const REVIEW_DAYS: f64 = 91.0;
/// Days someone from outside needs to know the company.
const LEARN_DAYS: f64 = 90.0;
/// What an outsider lacks on the first day, and the lead in the area they come from.
const OUTSIDER: f64 = 25.0;
const HOME_AREA: f64 = 15.0;
/// How steeply the chance of seeing a problem grows with skill.
const SPREAD: f64 = 8.0;
/// Morale from the promotion, and lost when it is undone.
const APPOINT_MORALE: f64 = 12.0;
/// Problems anyone would notice; one that ends in a dash is one per product.
const PLAIN: [&str; 5] = [
    "runway",
    "no-income",
    "overdue-invoices",
    "support-short",
    "bugs-",
];
const EASY: [&str; 7] = [
    "no-marketing",
    "debt-",
    "support-overcapacity",
    "hiring-pipeline",
    "low-price-",
    "ad-rate-",
    "no-cpo",
];
const HARD: [&str; 8] = [
    "one-off-cliff",
    "organic-stall",
    "portfolio-ceiling",
    "build-overcapacity",
    "cash-not-constraint",
    "client-work-return",
    "subsidiary-",
    "arm-",
];
/// Who sells a review: name, the level their time is billed at, and their skill.
const REVIEWS: [(&str, f64, f64); 3] =
    [("solo", 1.0, 40.0), ("firm", 3.0, 65.0), ("top", 5.0, 85.0)];
const AREAS: [Area; 5] = [
    Area::Money,
    Area::Products,
    Area::Tech,
    Area::People,
    Area::Services,
];

fn within(list: &[&str], id: &str) -> bool {
    let fits = |k: &&str| {
        if k.ends_with('-') {
            id.starts_with(*k)
        } else {
            id == *k
        }
    };
    list.iter().any(fits)
}
fn hardness(f: &Finding) -> f64 {
    let base = if within(&HARD, &f.id) {
        75.0
    } else if within(&EASY, &f.id) {
        25.0
    } else {
        50.0
    };
    base - if f.severity == Severity::Critical {
        10.0
    } else {
        0.0
    }
}
/// Whether someone with this skill sees a problem (Rasch 1960).
fn spots(key: &str, skill: f64, f: &Finding) -> bool {
    let chance = 1.0 / (1.0 + exp(-(skill - hardness(f)) / SPREAD));
    hash_gauss(&format!("{key}:{}", f.id)) <= normal_at(chance)
}

pub fn strategist(s: &GameState) -> Option<&Person> {
    s.people.iter().find(|p| p.role == "cso" && !is_founder(p))
}
fn old_job<'a>(s: &'a GameState, p: &Person) -> Option<&'a GameStateStratWas> {
    s.strat.as_ref()?.was.as_ref().filter(|w| w.id == p.id)
}
/// The area they know best: their old job's, or of their career before.
fn home_area(s: &GameState, p: &Person) -> Area {
    let Some(was) = old_job(s, p) else {
        let k = (hash_gauss(&p.id).abs() * 1_000.0).floor() as usize;
        return AREAS[k % AREAS.len()];
    };
    match department(&was.role) {
        "finance" => Area::Money,
        "product" | "design" | "marketing" | "sales" => Area::Products,
        "eng" | "ops" | "qa" | "security" => Area::Tech,
        "people" | "support" | "legal" => Area::People,
        _ => Area::Services,
    }
}

impl Report {
    /// The report as it reaches you. An open advisor goal keeps the problems it already works on.
    pub fn seen(self, s: &GameState, own: Option<&Okr>) -> Self {
        let judge = strategist(s).map(|p| {
            let new = if old_job(s, p).is_some() {
                0.0
            } else {
                1.0 - ((*s.day - *p.hired) / LEARN_DAYS).clamp(0.0, 1.0)
            };
            let (year, month, _) = s.date().map_or((1996, 1, 1), |d| d.parts());
            let key = format!("{year}:{}:{}", (month - 1) / 3, p.id);
            (key, leader_skill(p) - OUTSIDER * new, home_area(s, p))
        });
        let review = s.strat.as_ref().and_then(|x| x.review.as_ref());
        let review = review.filter(|v| *s.day - *v.day < REVIEW_DAYS);
        let sees = |f: &Finding| {
            within(&PLAIN, &f.id)
                || review.is_some_and(|v| v.ids.contains(&f.id))
                || judge.as_ref().is_some_and(|(key, skill, home)| {
                    let more = if *home == f.area { HOME_AREA } else { 0.0 };
                    spots(key, skill + more, f)
                })
                || own.is_some_and(|o| solves(o, &f.id, &self))
        };
        let known: Vec<bool> = self.findings.iter().map(sees).collect();
        self.only(&known)
    }
}

/// A consultant looks at the company once, for a fee.
pub fn buy_review(s: &mut GameState, kind: &str) -> Reply {
    let (id, level, skill) = *REVIEWS.iter().find(|k| k.0 == kind)?;
    let Some(company) = &s.company else {
        return Some(msg("Register a company first (Company screen).", &[]));
    };
    let cc = company.cc.clone();
    let cc = cc.unwrap_or_else(|| s.head_country().to_owned());
    let days = (3.0 + (s.people.len() as f64 / 10.0).floor()).min(20.0);
    let pay = s.market_role(Place::Country(&cc), "cso", level, false);
    // the rule of three of professional firms (Maister 1993)
    let fee = round(((pay * 3.0) / 21.0) * days);
    if *s.cash < fee {
        return Some(msg(
            "You need {{v0}} for this review.",
            &[("v0", euros(fee).into())],
        ));
    }
    let cat = "Professional services|Consulting";
    spend(s, cat, fee, "Strategy review".into(), false);
    let report = Report::new(s);
    let key = format!("review:{}:{id}", crate::js::text(*s.day));
    let found = report
        .problems()
        .filter(|f| !within(&PLAIN, &f.id) && spots(&key, skill, f));
    let mut ids: Vec<String> = found.map(|f| f.id.clone()).collect();
    ids.sort();
    let n = ids.len();
    s.strat.get_or_insert_default().review = Some(GameStateStratReview {
        day: s.day,
        kind: id.into(),
        ids,
    });
    let (mood, body) = if n > 0 {
        (
            "good",
            msg(
                "Problems found beyond the obvious ones: {{n}}. Read them in Company → Advisor; the report is good for three months.",
                &[("n", (n as f64).into())],
            ),
        )
    } else {
        (
            "",
            msg(
                "They found nothing beyond the obvious. A better consultant might see more.",
                &[],
            ),
        )
    };
    let head = msg("The strategy review is ready", &[]);
    feed(s, mood, head, body, None, None);
    None
}

/// Makes a leader the strategist: a C-level job, at the market's pay.
pub fn appoint(s: &mut GameState, id: &str) -> Reply {
    let at = s.people.iter().position(|p| p.id == id)?;
    if let Some(why) = seat_taken(s, "cso") {
        return Some(why);
    }
    if s.jobs.iter().any(|j| j.role == "cso") {
        return Some(msg(
            "You're already hiring a {{top}}.",
            &[("top", "CSO".into())],
        ));
    }
    let p = &s.people[at];
    let leads = !is_founder(p) && p.track == "mgr" && *p.level >= 4.0;
    if !leads || p.notice.is_some() || p.role == "ceo" {
        return Some(msg("Only a manager or above can become CSO.", &[]));
    }
    let before = *p.salary;
    let pay = s.market_role(Place::Country(&p.cc), "cso", TOP_MANAGER, true);
    let was = GameStateStratWas {
        id: p.id.clone(),
        role: p.role.clone(),
        track: p.track.clone(),
        level: p.level,
    };
    s.strat.get_or_insert_default().was = Some(was);
    let day = s.day;
    let p = &mut s.people[at];
    p.salary = Num(before.max(pay));
    p.role = "cso".into();
    p.level = Num(TOP_MANAGER);
    p.level_since = day;
    for t in &mut s.teams {
        t.members.retain(|m| m != id);
    }
    for o in s.orgs.iter_mut().flatten() {
        o.director.take_if(|d| d == id);
    }
    log_career(s, at, "promo", "Promoted to CSO".into(), Some(before));
    let p = &mut s.people[at];
    *p.morale = (*p.morale + APPOINT_MORALE).clamp(0.0, 100.0);
    let head = msg(
        "{{name}} is your new CSO",
        &[("name", p.name.clone().into())],
    );
    let body = msg(
        "They know the company from day one, and earn {{v0}} a month. Their old job is empty.",
        &[("v0", euros(*p.salary).into())],
    );
    feed(s, "good", head, body, None, None);
    None
}
/// Gives the strategist their old job back.
pub fn go_back(s: &mut GameState) -> Reply {
    let p = strategist(s)?;
    let was = old_job(s, p)?.clone();
    if was.track == "mgr" && *was.level >= TOP_MANAGER {
        let top = manager_title(&was.role, TOP_MANAGER);
        let holds = |x: &&Person| {
            x.id != p.id && !is_founder(x) && seat_title(s, x).as_deref() == Some(top.as_str())
        };
        if let Some(who) = s.people.iter().find(holds) {
            return Some(msg(
                "You already have a {{top}}: {{name}}.",
                &[
                    ("top", top.as_str().into()),
                    ("name", who.name.clone().into()),
                ],
            ));
        }
    }
    let at = s.people.iter().position(|x| x.id == p.id)?;
    let day = s.day;
    let p = &mut s.people[at];
    p.role = was.role;
    p.track = was.track;
    p.level = was.level;
    p.level_since = day;
    let back = format!("Back to {}", title(p));
    log_career(s, at, "seat", back, None);
    let p = &mut s.people[at];
    *p.morale = (*p.morale - APPOINT_MORALE).clamp(0.0, 100.0);
    let name = p.name.clone();
    s.strat.get_or_insert_default().was = None;
    Some(msg(
        "{{name}} is back in their old job, on the same pay.",
        &[("name", name.into())],
    ))
}
