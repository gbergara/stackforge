//! What the screens show about people: how each one is doing, what they expect, who may leave and who does best.
use serde::Serialize;
use serde_json::json;

use crate::actions::clauses_match;
use crate::applicants::{recruiter_for, recruiting};
use crate::budget::estimate_error;
use crate::careers::{
    CRAFTS, bar, can_promote, craft, eligible, next_step_ready, next_title, performance,
    probation_days, promotion_case, quit_chance, seat_taken, standings, top_level, turned_down,
    wanted_pay,
};
use crate::crew::{Roster, is_c_level, is_founder, lead_share, role_of, tech_level};
use crate::data::schedule_days;
use crate::fatigue::{Day, TAU, work_country};
use crate::feed::{Value, join, msg};
use crate::hiring::clauses;
use crate::holidays::holidays_in;
use crate::hr::{capacity, coverage, keeps};
use crate::js::{euros, exp, pow, round};
use crate::json::Json;
use crate::learn::learning_speed;
use crate::leavers::noncompete_owed;
use crate::managers::back_office_lead;
use crate::morale;
use crate::payreview::percentile;
use crate::severance::{Severance, explain};
use crate::state::{FeedMessage, GameState, Person};
use crate::vacations::{allowance, calendar, left};

/// Someone counts as a top performer above this share of their colleagues.
const TOP: f64 = 0.8;
/// Days a promotion can wait before it is overdue.
const OVERDUE: f64 = 60.0;
/// Open positions from which recruiters can fall behind, and the cover they need.
const MANY: f64 = 4.0;
const COVERED: f64 = 0.85;

/// The skill someone is judged on, with its blend when the role mixes skills.
#[derive(Serialize)]
struct Craft {
    k: FeedMessage,
    v: f64,
    mix: Option<FeedMessage>,
}
fn craft_of(p: &Person) -> Craft {
    let (name, v) = craft(p);
    let role = role_of(&p.role);
    let total = role.w.iter().fold(0.0, |a, x| a + x);
    let mut parts: Vec<(f64, usize)> = (0..4)
        .map(|i| (role.w[i] / total.max(1e-9), i))
        .filter(|(x, _)| *x > 0.001)
        .collect();
    parts.sort_by(|a, b| b.0.total_cmp(&a.0));
    let mixed = parts.len() > 1 && !matches!(role.dept, "support" | "founder");
    let part = |(x, i): (f64, usize)| {
        msg(
            "{{pct}}% {{skill}} {{v}}",
            &[
                ("pct", round(x * 100.0).into()),
                ("skill", msg(CRAFTS[i], &[]).into()),
                ("v", round(*p.sk[i]).into()),
            ],
        )
    };
    let mix = mixed.then(|| join("{{a}} + {{b}}", parts.into_iter().map(part).collect()));
    let k = match name.strip_suffix(" skill").filter(|_| mixed) {
        Some(role) => msg("{{role}} skill", &[("role", role.into())]),
        None => msg(&name, &[]),
    };
    Craft {
        k,
        v,
        mix: mix.flatten(),
    }
}

/// What someone is doing today; `None` when it is the work they have in hand.
fn status(s: &GameState, today: &mut Option<Day>, p: &Person) -> Option<FeedMessage> {
    let day = *s.day;
    if let Some(x) = &p.poach {
        return Some(msg(
            "Weighing an offer from {{by}}",
            &[("by", x.by.clone().into())],
        ));
    }
    if *p.sick != 0.0 {
        return Some(msg("Sick", &[]));
    }
    if p.service.is_some() {
        return Some(msg("Serving in the armed forces", &[]));
    }
    if let Some(v) = p.vac.as_ref().filter(|_| morale::on_holiday(s, p)) {
        let to = s.day_text(*v.to);
        return Some(msg("On holiday until {{v0}}", &[("v0", to.into())]));
    }
    if today.as_mut().is_some_and(|t| t.hours(s, p) == 0.0) {
        let studies = p.training.as_ref();
        let studies = studies.is_some_and(|t| t.kind != "books" && day >= *t.from);
        return Some(if !s.workday() {
            msg("Weekend", &[])
        } else if studies {
            msg("On a course", &[])
        } else {
            msg("Day off", &[])
        });
    }
    if day - *p.hired < 15.0 && !is_founder(p) {
        return Some(msg("Onboarding", &[]));
    }
    if p.activities.is_empty() {
        return Some(msg("Idle · no assignment", &[]));
    }
    None
}

/// The public holiday today where someone works.
fn today_off(s: &GameState, p: &Person) -> Option<&'static str> {
    let (y, m, d) = s.date()?.parts();
    let all = holidays_in(work_country(s, p), y);
    all.get(&(m, d)).copied().filter(|_| !is_founder(p))
}

/// Someone in a list of the staff.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Row {
    id: String,
    status: Option<FeedMessage>,
    /// the rule of the public holiday they are off for today
    holiday: Option<&'static str>,
    /// chance of leaving within a year
    risk: f64,
    /// part of the day they spend leading a team
    leads: f64,
    /// their contract has the clauses new staff sign
    clauses: bool,
    /// what the market pays for their level where they work
    market: f64,
    /// share of the market they earn more than
    pos: f64,
    /// paid holidays a year and still left, in working days, and the last day of those they ask for
    vac_allow: f64,
    vac_left: f64,
    req_to: Option<f64>,
    eligible: bool,
    probation: bool,
    craft: Craft,
    /// share of their department they do better than
    pct: Option<f64>,
}
fn row(s: &GameState, today: &mut Option<Day>, kept: f64, p: &Person, pct: Option<f64>) -> Row {
    let status = status(s, today, p);
    let off = status.as_ref().is_some_and(|m| m.key == "Day off");
    let (market, req) = (s.local_market(p, *p.level), p.vac_req.as_ref());
    Row {
        id: p.id.clone(),
        holiday: off.then(|| today_off(s, p)).flatten(),
        status,
        risk: a_year(quit_chance(s, p, kept)),
        leads: if is_founder(p) { 0.0 } else { lead_share(p) },
        clauses: clauses_match(p, &clauses(s)),
        market,
        pos: percentile(p, market),
        vac_allow: allowance(s, p),
        vac_left: left(s, p),
        req_to: req.map(|v| *v.from + calendar(*v.days) - 1.0),
        eligible: eligible(p),
        probation: on_probation(s, p),
        craft: craft_of(p),
        pct,
    }
}
fn a_year(month: f64) -> f64 {
    1.0 - pow(1.0 - month, 12.0)
}
fn on_probation(s: &GameState, p: &Person) -> bool {
    let new = p.intern_until.is_some() || *s.day - *p.hired < probation_days(s, p);
    !is_founder(p) && new
}
/// Everyone, in the order of the staff list.
pub fn staff(s: &GameState) -> Vec<Row> {
    let (mut today, kept, peers) = (Day::new(s), keeps(s), standings(s));
    let all = s.people.iter();
    all.map(|p| row(s, &mut today, kept, p, peers.of(p).map(|x| x.pct)))
        .collect()
}

#[derive(Serialize)]
struct Bar {
    k: FeedMessage,
    v: f64,
    need: f64,
    mix: Option<FeedMessage>,
}
#[derive(Serialize)]
struct Perf {
    pct: f64,
    peers: f64,
}
#[derive(Serialize)]
struct Part {
    k: &'static str,
    v: f64,
    tip: Option<FeedMessage>,
}
#[derive(Serialize)]
struct Morale {
    target: f64,
    parts: Vec<Part>,
}
/// Everything the card of one person shows.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Card {
    #[serde(flatten)]
    row: Row,
    /// what their non-compete would cost you if they left
    noncompete: f64,
    perf: Option<Perf>,
    /// how fast they learn, 1 being usual
    learns: f64,
    /// what the next level asks for; none at the top, for interns and for you
    next: Option<Bar>,
    /// what they expect for it, and what the market pays there
    want: f64,
    next_market: f64,
    /// their own case for it, once they are good enough
    case: Option<FeedMessage>,
    /// someone else already has the top job it leads to
    taken: Option<FeedMessage>,
    can_lead: bool,
    severance: Severance,
    morale: Morale,
    /// the tools they know, best first, out of 100
    techs: Vec<(String, f64)>,
}
pub fn card(s: &GameState, id: &str) -> Option<Card> {
    let i = s.people.iter().position(|p| p.id == id)?;
    let p = &s.people[i];
    let perf = performance(s, p);
    let row = row(
        s,
        &mut Day::new(s),
        keeps(s),
        p,
        perf.as_ref().map(|x| x.pct),
    );
    let climbs = !is_founder(p) && p.intern_until.is_none() && *p.level < top_level(p);
    let craft = craft_of(p);
    let next = climbs.then(|| {
        let b = bar(p, *p.level + 1.0);
        let leads = b.what == "Leadership";
        Bar {
            k: if leads { msg(&b.what, &[]) } else { craft.k },
            v: b.has,
            need: b.need,
            mix: craft.mix.filter(|_| !leads),
        }
    });
    let team = Roster::around(s, i);
    let part = |(k, v)| Part {
        k,
        v,
        tip: tip(s, p, k),
    };
    let taken = seat_taken(s, p).map(|(who, t)| {
        let v = [("name", who.name.clone().into()), ("t", t.into())];
        msg("{{name}} is already {{t}}.", &v)
    });
    Some(Card {
        noncompete: noncompete_owed(s, p),
        perf: perf.map(|x| Perf {
            pct: x.pct,
            peers: x.peers,
        }),
        learns: learning_speed(s, i),
        next,
        want: wanted_pay(s, p),
        next_market: s.local_market(p, (*p.level + 1.0).min(top_level(p))),
        case: row.eligible.then(|| promotion_case(s, p)),
        taken,
        can_lead: !is_founder(p)
            && p.track == "ic"
            && *p.level >= 2.0
            && *p.lead >= crate::careers::LEAD_BAR[3],
        severance: explain(s, p, row.probation, false),
        morale: Morale {
            target: morale::target(s, &team, i),
            parts: morale::parts(s, &team, i).into_iter().map(part).collect(),
        },
        techs: tools(p),
        row,
    })
}
fn tools(p: &Person) -> Vec<(String, f64)> {
    let more = p.tp.keys().filter(|t| !p.techs.contains(*t));
    let all = p.techs.iter().chain(more);
    let mut out: Vec<_> = all.map(|t| (t.clone(), tech_level(p, t))).collect();
    out.retain(|x| x.1 > 0.0);
    out.sort_by(|a, b| b.1.total_cmp(&a.1));
    out
}
/// Why a part of someone's morale is what it is.
fn tip(s: &GameState, p: &Person, part: &str) -> Option<FeedMessage> {
    let plain = |key: &str| Some(msg(key, &[]));
    match part {
        "Base" if is_founder(p) => plain("Your own company: you start motivated"),
        "Base" => plain("Anyone at a decent job"),
        "Your income and life" => {
            plain("What you take home against living costs, your home and your car")
        }
        "A day job on the side" => plain("Working for someone else as well"),
        "Pay vs market" => Some(msg(
            "{{v0}} vs {{v1}} for their level where they work: each 10% over or under moves morale by 4",
            &[
                ("v0", euros(*p.salary).into()),
                ("v1", euros(s.local_market(p, *p.level)).into()),
            ],
        )),
        "No raise in a while" => Some(msg(
            "Last raise or promotion {{v0}} months ago. A yearly review keeps this away.",
            &[("v0", round(morale::since_raise(s, p)).into())],
        )),
        "A good lead" => plain("Someone on their team leads it; better leadership, more"),
        "Waiting for a promotion" => Some(msg(
            "Ready for {{v0}} for {{v1}} days",
            &[
                ("v0", next_title(p).into()),
                ("v1", next_step_ready(s, p).into()),
            ],
        )),
        "Nothing to do" => plain("Their team isn't pointed at any work they can do"),
        "Office" | "Office (remote: none)" => plain(
            "Coworking +2, own office +4, ±1 per 10 points of condition, −3 during renovation; half for hybrid",
        ),
        "Equipment" => plain("A fast computer, good chair and desk, a second screen"),
        "Perks" => plain("Company perks: best one of each kind"),
        "Fatigue" => Some(msg(
            "Fatigue {{v0}}: every point over 50 costs 0.6",
            &[("v0", round(*p.fatigue).into())],
        )),
        "Holidays" => plain("On holiday, or recently back"),
        "Wages paid late" => Some(msg(
            "The company closed {{count}} months in a row below zero: salaries went out late and in part",
            &[("count", s.insolv.as_ref().map_or(0.0, |x| *x.late).into())],
        )),
        "Job cuts" => plain(
            "People were let go, or will be soon. The memory fades over a year; a second round adds to it",
        ),
        "Recognition" => plain(
            "A top-performer medal at the all-hands: gold +6, silver +5, bronze +4, fading over the quarter",
        ),
        "Events" => plain(
            "Team lunches, offsites, parties, hackathons and the all-hands: fading over weeks, half as much when repeated soon (max +10)",
        ),
        "Promises" => plain(
            "What you promised at the all-hands: a broken promise −3 for everyone, fading over half a year; a kept one +1 for a quarter",
        ),
        _ => None,
    }
}
/// The chance someone takes a promotion at a pay ([M36]).
pub fn offer_odds(s: &GameState, id: &str, pay: f64) -> Option<f64> {
    let p = s.people.iter().find(|p| p.id == id)?;
    Some(crate::careers::accepts(s, p, pay))
}

/// Something that would keep someone: an action, or a place to go.
#[derive(Serialize)]
pub struct Fix {
    /// raise, promote, hybrid, perks or card
    pub kind: &'static str,
    pub l: FeedMessage,
    pub act: Option<Json>,
}
/// Why someone may leave, and what would help.
pub fn case(s: &GameState, p: &Person) -> (Vec<FeedMessage>, Vec<Fix>) {
    let (mut why, mut fixes) = (Vec::new(), Vec::new());
    let since = |d: Option<crate::json::Num>| d.map(|d| *s.day - *d);
    let id = &p.id;
    let mut help = |kind, l, act| fixes.push(Fix { kind, l, act });
    if *p.morale < 55.0 {
        why.push(msg("low morale ({{n}})", &[("n", round(*p.morale).into())]));
    }
    let pay = *p.salary / s.local_market(p, *p.level);
    if pay < 0.9 {
        let more = (((1.0 / pay - 1.0) * 100.0).ceil() + 1.0).min(50.0);
        why.push(under_market(pay));
        help(
            "raise",
            msg("Raise {{n}}% to market", &[("n", more.into())]),
            Some(json!({ "t": "raise", "id": id, "pct": more })),
        );
    }
    let ready = next_step_ready(s, p);
    if ready > OVERDUE {
        why.push(waiting(ready));
        help("promote", msg("Promote", &[]), Some(promote(p)));
    }
    if turned_down(s, p) {
        why.push(msg("you turned down their promotion", &[]));
    }
    if since(p.acquired).is_some_and(|d| d < 730.0) {
        why.push(msg(
            "joined through an acquisition (they leave twice as often at first)",
            &[],
        ));
    }
    if *p.fatigue > 60.0 {
        let n = round(*p.fatigue);
        why.push(msg("exhausted (fatigue {{n}})", &[("n", n.into())]));
    }
    if p.mode.as_deref().unwrap_or("onsite") == "onsite" && *p.morale < 60.0 {
        why.push(msg("works on-site every day", &[]));
        help(
            "hybrid",
            msg("Offer hybrid", &[]),
            Some(json!({ "t": "workMode", "id": id, "mode": "hybrid" })),
        );
    }
    if *p.morale < 55.0 && fixes.is_empty() {
        let l = msg("Perks", &[]);
        fixes.push(Fix {
            kind: "perks",
            l,
            act: None,
        });
    }
    let l = msg("Open their card", &[]);
    fixes.push(Fix {
        kind: "card",
        l,
        act: None,
    });
    (why, fixes)
}
fn under_market(pay: f64) -> FeedMessage {
    let v0: Value = round((1.0 - pay) * 100.0).into();
    msg("paid {{v0}}% under market", &[("v0", v0)])
}
fn waiting(days: f64) -> FeedMessage {
    msg(
        "ready for promotion for {{v0}} days",
        &[("v0", days.into())],
    )
}
fn promote(p: &Person) -> Json {
    json!({ "t": "promote", "id": p.id })
}

/// Someone who may leave.
#[derive(Serialize)]
struct AtRisk {
    id: String,
    risk: f64,
    why: Vec<FeedMessage>,
    fixes: Vec<Fix>,
}
/// [M120] The retention report. Replacing someone costs about half a year's pay (Boushey & Glynn 2012).
#[derive(Serialize)]
pub struct Care {
    /// the head of People, who signs it
    by: Option<String>,
    items: Vec<AtRisk>,
    leavers: f64,
    cost: f64,
    morale: f64,
}
pub fn care(s: &GameState) -> Care {
    let kept = keeps(s);
    let staff: Vec<&Person> = s.people.iter().filter(|p| !is_founder(p)).collect();
    let mut items = Vec::new();
    let (mut leavers, mut cost, mut mood) = (0.0, 0.0, 0.0);
    for p in &staff {
        let risk = a_year(quit_chance(s, p, kept));
        leavers += risk;
        mood += *p.morale;
        if risk < 0.2 && *p.morale >= 55.0 && next_step_ready(s, p) <= OVERDUE {
            continue;
        }
        cost += risk * *p.salary * 6.0;
        let (why, fixes) = case(s, p);
        items.push(AtRisk {
            id: p.id.clone(),
            risk,
            why,
            fixes,
        });
    }
    items.sort_by(|a, b| b.risk.total_cmp(&a.risk));
    Care {
        by: crate::retention::head(s).map(|p| p.id.clone()),
        items,
        leavers,
        cost,
        morale: mood / (staff.len() as f64).max(1.0),
    }
}

/// One of those who do the most work against their peers.
#[derive(Serialize)]
pub struct Star {
    id: String,
    pct: f64,
    peers: f64,
    /// pay against the market
    pay: f64,
    risk: f64,
    promo: bool,
    why: FeedMessage,
    /// what would lose them, and what fixes it
    flags: Vec<FeedMessage>,
    fixes: Vec<Fix>,
}
pub fn stars(s: &GameState) -> Vec<Star> {
    let (kept, peers) = (keeps(s), standings(s));
    let star = |p: &Person| {
        let x = peers.of(p).filter(|x| x.pct >= TOP)?;
        let pay = *p.salary / s.local_market(p, *p.level);
        let risk = a_year(quit_chance(s, p, kept));
        let promo = can_promote(s, p);
        let (mut flags, mut fixes) = (Vec::new(), Vec::new());
        if pay < 1.0 {
            let more = ((1.05 / pay - 1.0) * 100.0).ceil().min(50.0);
            flags.push(under_market(pay));
            fixes.push(Fix {
                kind: "raise",
                l: msg("Raise to market +5% ({{v0}}%)", &[("v0", more.into())]),
                act: Some(json!({ "t": "raise", "id": p.id, "pct": more })),
            });
        }
        if promo {
            flags.push(match p.ready_since {
                Some(d) => waiting(*s.day - *d),
                None => msg("ready for promotion", &[]),
            });
            fixes.push(Fix {
                kind: "promote",
                l: msg("Promote", &[]),
                act: Some(promote(p)),
            });
        }
        if risk >= 0.2 {
            let v0 = round(risk * 100.0).into();
            flags.push(msg("{{v0}}% risk of leaving this year", &[("v0", v0)]));
        }
        Some(Star {
            id: p.id.clone(),
            pct: x.pct,
            peers: x.peers,
            pay,
            risk,
            promo,
            why: promotion_case(s, p),
            flags,
            fixes,
        })
    };
    let staff = s.people.iter().filter(|p| !is_founder(p));
    let mut all: Vec<Star> = staff.filter_map(star).collect();
    all.sort_by(|a, b| b.pct.total_cmp(&a.pct));
    all
}

/// A department that serves the whole company.
#[derive(Serialize)]
struct Desk {
    /// in good full-timers
    cap: f64,
    /// skill of the best of them, 0 to 1, and their first name
    best: f64,
    who: String,
}
fn desk(s: &GameState, dept: &str) -> Desk {
    let d = capacity(s, dept);
    Desk {
        cap: d.cap,
        best: d.best,
        who: d.who,
    }
}
#[derive(Serialize)]
struct Recruiting {
    openings: f64,
    recruiters: usize,
    /// share of the open posts they can run, 0 to 1
    coverage: f64,
    /// they are falling behind
    short: bool,
    /// who would take a new post, and who runs each open one
    next: Option<String>,
    posts: Vec<(String, Option<String>)>,
}
#[derive(Serialize)]
pub struct BackOffice {
    people: Desk,
    finance: Desk,
    legal: Desk,
    recruiting: Recruiting,
    /// share of the staff HR can look after, and what it leaves of the chance of quitting
    hr: f64,
    keeps: f64,
    /// how much of the legal work is covered, and how well
    cover: f64,
    /// how far off finance is about a price
    error: f64,
    /// who leads People and Finance
    leads: (Option<String>, Option<String>),
}
pub fn back_office(s: &GameState) -> BackOffice {
    let finance = desk(s, "finance");
    let openings = s.jobs.iter().map(|j| j.count.map_or(1.0, |n| *n)).sum();
    let hires = |p: &&Person| {
        !is_founder(p) && !is_c_level(p) && crate::careers::in_department(s, p, "people")
    };
    let recruiters = s.people.iter().filter(hires).count();
    let runs = recruiting(s);
    let name = |i: usize| s.people[i].name.clone();
    let posts = s.jobs.iter();
    let posts = posts.map(|j| (j.id.clone(), recruiter_for(s, Some(j)).map(name)));
    BackOffice {
        recruiting: Recruiting {
            openings,
            recruiters,
            coverage: runs,
            short: openings >= MANY && (runs < COVERED || recruiters <= 1),
            next: recruiter_for(s, None).map(name),
            posts: posts.collect(),
        },
        cover: crate::hr::legal(s),
        hr: coverage(s),
        keeps: keeps(s),
        error: estimate_error(finance.best),
        leads: (
            back_office_lead(s, "people").map(|p| p.id.clone()),
            back_office_lead(s, "finance").map(|p| p.id.clone()),
        ),
        people: desk(s, "people"),
        legal: desk(s, "legal"),
        finance,
    }
}

/// How tired a way of working leaves people once they are used to it, and what they get done.
#[derive(Serialize)]
pub struct Pace {
    days: &'static str,
    hours: f64,
    fatigue: f64,
    /// of what they do rested
    output: f64,
    /// a week, against 40 good hours
    week: f64,
}
pub fn paces() -> Vec<Pace> {
    let mut out = Vec::new();
    for days in ["wk", "six", "all"] {
        let n = schedule_days(days).map_or(0, |d| d.len()) as f64;
        for hours in [6.0, 8.0, 10.0, 12.0] {
            let fatigue = (hours * n) / 7.0 / (1.0 - exp(-1.0 / TAU));
            let output = crate::crew::rested(fatigue);
            out.push(Pace {
                days,
                hours,
                fatigue,
                output,
                week: (n * hours * output) / 40.0,
            });
        }
    }
    out
}
