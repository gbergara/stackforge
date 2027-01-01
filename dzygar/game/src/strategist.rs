//! [#374] The strategic advisor is a person: how much of the advisor's report reaches you.
use serde::Serialize;

use crate::actions::Reply;
use crate::advisor::{self, Area, Finding, Report, Severity};
use crate::careers::{log_career, manager_title, title};
use crate::crew::TOP_MANAGER;
use crate::crew::department;
use crate::crew::is_founder;
use crate::exec::has_team;
use crate::feed::{feed, msg};
use crate::goals::normal_at;
use crate::hiring::seat_taken;
use crate::js::{euros, exp, round};
use crate::json::{Json, Num};
use crate::living::Place;
use crate::money::spend;
use crate::outlook::{self, Outlook, Record, Soon};
use crate::planning::{area_seat, solves};
use crate::rivals::leader_skill;
use crate::rng::hash_gauss;
use crate::staff::{seat_holder, seat_title};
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
fn spots(key: &str, skill: f64, id: &str, hard: f64) -> bool {
    let chance = 1.0 / (1.0 + exp(-(skill - hard) / SPREAD));
    hash_gauss(&format!("{key}:{id}")) <= normal_at(chance)
}
/// The strategist's eyes this quarter.
pub struct Judge<'a> {
    pub who: &'a Person,
    /// changes each quarter
    key: String,
    usual: f64,
    home: Area,
}
impl Judge<'_> {
    pub fn skill(&self, a: Area) -> f64 {
        self.usual + if a == self.home { HOME_AREA } else { 0.0 }
    }
    pub fn spots(&self, id: &str, hard: f64, a: Area) -> bool {
        spots(&self.key, self.skill(a), id, hard)
    }
    /// How far off they read a number: a standard normal draw, the same all quarter.
    pub fn slip(&self, what: &str) -> f64 {
        hash_gauss(&format!("{}:reads:{what}", self.key))
    }
}
pub fn judge(s: &GameState) -> Option<Judge<'_>> {
    strategist(s).map(|p| {
        let (year, month, _) = s.date().map_or((1996, 1, 1), |d| d.parts());
        Judge {
            who: p,
            key: format!("{year}:{}:{}", (month - 1) / 3, p.id),
            usual: leader_skill(p) - OUTSIDER * (1.0 - knows(s, p)),
            home: home_area(s, p),
        }
    })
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

/// How well they know the company, from 0 to 1: someone promoted knows it from day one.
fn knows(s: &GameState, p: &Person) -> f64 {
    if old_job(s, p).is_some() {
        return 1.0;
    }
    ((*s.day - *p.hired) / LEARN_DAYS).clamp(0.0, 1.0)
}
/// The last review you bought, while it is still good.
fn review(s: &GameState) -> Option<&GameStateStratReview> {
    let v = s.strat.as_ref()?.review.as_ref();
    v.filter(|v| *s.day - *v.day < REVIEW_DAYS)
}
/// Working days a review takes: more people, more to look at.
fn review_days(s: &GameState) -> f64 {
    (3.0 + (s.people.len() as f64 / 10.0).floor()).min(20.0)
}
/// The rule of three of professional firms (Maister 1993): a third pay, a third costs, a third profit.
fn review_fee(s: &GameState, level: f64) -> f64 {
    let cc = s.company.as_ref().and_then(|c| c.cc.clone());
    let cc = cc.unwrap_or_else(|| s.head_country().to_owned());
    let pay = s.market_role(Place::Country(&cc), "cso", level, false);
    round(((pay * 3.0) / 21.0) * review_days(s))
}
/// Who can be promoted to strategist: leaders, from Manager up, other than the CEO.
fn can_lead(p: &Person) -> bool {
    let leads = !is_founder(p) && p.track == "mgr" && *p.level >= 4.0;
    leads && p.notice.is_none() && p.role != "ceo" && p.role != "cso"
}
/// How well they would judge as a chief: business and operations.
fn leader_skill_of_chief(p: &Person) -> f64 {
    0.6 * *p.sk[3] + 0.4 * *p.sk[2]
}
/// The market for a CSO, never less than now.
fn chief_pay(s: &GameState, p: &Person) -> f64 {
    let pay = s.market_role(Place::Country(&p.cc), "cso", TOP_MANAGER, true);
    p.salary.max(pay)
}

impl Report {
    /// The report as it reaches you. An open advisor goal keeps the problems it already works on.
    pub fn seen(self, s: &GameState, own: Option<&Okr>) -> Self {
        let judge = judge(s);
        let review = review(s);
        let sees = |f: &Finding| {
            within(&PLAIN, &f.id)
                || review.is_some_and(|v| v.ids.contains(&f.id))
                || judge
                    .as_ref()
                    .is_some_and(|j| j.spots(&f.id, hardness(f), f.area))
                || own.is_some_and(|o| solves(o, &f.id, &self))
        };
        let known: Vec<bool> = self.findings.iter().map(sees).collect();
        self.only(&known)
    }
}

/// A consultant looks at the company once, for a fee.
pub fn buy_review(s: &mut GameState, kind: &str) -> Reply {
    let (id, level, skill) = *REVIEWS.iter().find(|k| k.0 == kind)?;
    if s.company.is_none() {
        return Some(msg("Register a company first (Company screen).", &[]));
    }
    let fee = review_fee(s, level);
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
        .filter(|f| !within(&PLAIN, &f.id) && spots(&key, skill, &f.id, hardness(f)));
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
    if !can_lead(p) {
        return Some(msg("Only a manager or above can become CSO.", &[]));
    }
    let before = *p.salary;
    let pay = chief_pay(s, p);
    let was = GameStateStratWas {
        id: p.id.clone(),
        role: p.role.clone(),
        track: p.track.clone(),
        level: p.level,
    };
    s.strat.get_or_insert_default().was = Some(was);
    let day = s.day;
    let p = &mut s.people[at];
    p.salary = Num(pay);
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

/// [#335] The advisor's page: what reaches you of the report, who gives it and how to get someone better.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Page<'a> {
    report: Json,
    /// who answers for each area: a hired chief, or nobody (you)
    owners: Vec<(Area, Option<&'a str>)>,
    metrics: advisor::Metrics,
    products: Vec<advisor::Row<'a>>,
    categories: Vec<advisor::Category>,
    strategist: Option<Holder<'a>>,
    review: Option<Bought<'a>>,
    /// working days a review takes, and what each seller asks
    review_days: f64,
    reviews: Vec<(&'static str, f64)>,
    leaders: Vec<Leader<'a>>,
    /// whether there's an executive team to set goals
    team: bool,
    /// where the number behind each problem is heading, as the strategist reads it
    outlooks: Vec<(&'a str, Outlook)>,
    /// what they see coming
    soon: Vec<Soon>,
    record: Record<'a>,
}
/// The strategist, and how well they judge.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Holder<'a> {
    id: &'a str,
    /// how well they know the company, 0 to 1
    knows: f64,
    home: Area,
    skill: f64,
    /// areas where they would miss most ordinary problems
    weak: Vec<Area>,
    /// whether their old job waits for them
    promoted: bool,
}
/// The review you bought.
#[derive(Serialize)]
struct Bought<'a> {
    kind: &'a str,
    day: f64,
    /// days it stays good for
    left: f64,
    found: f64,
    open: f64,
}
/// Someone who could be promoted to strategist, and the pay it takes.
#[derive(Serialize)]
struct Leader<'a> {
    id: &'a str,
    skill: f64,
    pay: f64,
}
/// How hard an ordinary problem is to see.
const ORDINARY: f64 = 50.0;
fn holder<'a>(s: &GameState, p: &'a Person) -> Holder<'a> {
    let (home, knows) = (home_area(s, p), knows(s, p));
    let skill = |a: Area| {
        let more = if a == home { HOME_AREA } else { 0.0 };
        leader_skill(p) - OUTSIDER * (1.0 - knows) + more
    };
    let away = AREAS.into_iter().find(|a| *a != home);
    Holder {
        id: &p.id,
        knows,
        home,
        skill: skill(away.unwrap_or(home)),
        weak: AREAS.into_iter().filter(|a| skill(*a) < ORDINARY).collect(),
        promoted: old_job(s, p).is_some(),
    }
}
pub fn page<'a>(s: &'a GameState, report: &'a Report) -> Page<'a> {
    let owner = |seat| seat_holder(s, seat).filter(|p| !is_founder(p));
    let mut leaders: Vec<&Person> = s.people.iter().filter(|p| can_lead(p)).collect();
    leaders.sort_by(|a, b| leader_skill_of_chief(b).total_cmp(&leader_skill_of_chief(a)));
    let review = review(s).map(|v| Bought {
        kind: &v.kind,
        day: *v.day,
        left: REVIEW_DAYS - (*s.day - *v.day),
        found: v.ids.len() as f64,
        open: v.ids.iter().filter(|id| report.has(id)).count() as f64,
    });
    Page {
        report: serde_json::to_value(report.parts()).unwrap_or_default(),
        owners: AREAS
            .map(|a| (a, owner(area_seat(a)).map(|p| p.id.as_str())))
            .to_vec(),
        metrics: advisor::metrics(s),
        products: advisor::portfolio_rows(s),
        categories: advisor::category_rows(s),
        strategist: strategist(s).map(|p| holder(s, p)),
        review,
        review_days: review_days(s),
        reviews: REVIEWS
            .map(|(id, level, _)| (id, review_fee(s, level)))
            .to_vec(),
        leaders: leaders
            .into_iter()
            .take(4)
            .map(|p| Leader {
                id: &p.id,
                skill: leader_skill_of_chief(p),
                pay: chief_pay(s, p),
            })
            .collect(),
        team: has_team(s),
        outlooks: judge(s).map_or_else(Vec::new, |j| outlook::all(s, &j, report)),
        soon: judge(s).map_or_else(Vec::new, |j| outlook::soon(s, &j, report)),
        record: outlook::record(s),
    }
}
