//! What the company needs right now, from the same numbers the game runs on: each alert names the cause and the fix.
//! The screens show them (`src/engine/insights.ts`).
use std::collections::HashMap;

use regex_lite::Regex;
use serde::Serialize;

use crate::actions::{equipment_path, no_computer, stale_jobs};
use crate::applicants::recruiting;
use crate::crew::{department, is_c_level, is_founder, pc_output, pc_speed};
use crate::employment::exposure;
use crate::exec::step_now;
use crate::feed::{FeedText, Value, join, list, msg, render};
use crate::hiring::blocked;
use crate::hr::coverage;
use crate::js::{Date, euros, exp, fixed, round};
use crate::leavers::first_word;
use crate::money::informal_limit;
use crate::orgs::directors;
use crate::personal::{COLLECT, INSOLVENT, limit};
use crate::plans::at_risk;
use crate::reliability::ops_need;
use crate::runway::pace;
use crate::split::{Places, all_products, back_office, covers, duties, ticket_rate};
use crate::state::{FeedMessage, GameState, Person, Product, Team};
use crate::teams::shown_name;
use crate::unregistered::{back_bill, inspections};
use crate::vacations::job_holidays;

/// What an overdraft costs a year.
const OVERDRAFT: f64 = 0.2;
/// Days until an alert you've seen comes back.
const SEEN_FOR: f64 = 30.0;
/// Names an alert gives before it says how many more there are.
const NAMED: usize = 12;

#[derive(Clone, Copy, PartialEq, PartialOrd, Serialize)]
#[serde(rename_all = "lowercase")]
enum Level {
    Tip,
    Warn,
    Bad,
}
#[derive(Serialize)]
pub struct Alert {
    level: Level,
    title: FeedMessage,
    text: FeedMessage,
    /// the screen that fixes it
    go: &'static str,
    /// what stays the same from day to day: its title in English, without the numbers
    key: String,
    /// you haven't seen it, or it came back or got worse since
    fresh: bool,
}
struct Alerts<'a> {
    s: &'a GameState,
    numbers: Regex,
    all: Vec<Alert>,
}
impl Alerts<'_> {
    fn add(&mut self, level: Level, go: &'static str, title: FeedMessage, text: FeedMessage) {
        let english = render(&title);
        let key = self.numbers.replace_all(&english, "#");
        let key = key.split_whitespace().collect::<Vec<_>>().join(" ");
        let seen = self.s.ack.get(&key).is_some_and(|a| {
            let then = match a.level.as_str() {
                "bad" => Level::Bad,
                "warn" => Level::Warn,
                _ => Level::Tip,
            };
            *self.s.day - *a.day < SEEN_FOR && level <= then
        });
        self.all.push(Alert {
            level,
            title,
            text,
            go,
            key,
            fresh: !seen,
        });
    }
}
fn say(key: &str) -> FeedMessage {
    msg(key, &[])
}
fn count(n: usize) -> Value {
    (n as f64).into()
}
fn plural(n: f64) -> Value {
    if n == 1.0 { "" } else { "s" }.into()
}

pub fn alerts(s: &GameState) -> Vec<Alert> {
    let mut a = Alerts {
        s,
        numbers: Regex::new(r"[−\-+]?[€\d][\d.,k%]*").expect("a fixed pattern"),
        all: Vec::new(),
    };
    broke(s, &mut a);
    own_debt(s, &mut a);
    if no_computer(s) {
        a.add(
            Level::Warn,
            if s.company.is_some() { "company:gear" } else { "life:gear" },
            say("You don't have a computer"),
            msg(
                "You can't code, take gigs or build a product without one. {{path}}: a second-hand laptop or tower costs a fraction of a new one.",
                &[("path", say(equipment_path(s)).into())],
            ),
        );
    }
    contractors(s, &mut a);
    management(s, &mut a);
    plan(s, &mut a);
    own_holidays(s, &mut a);
    money(s, &mut a);
    for p in &s.products {
        if p.stage != "dev" {
            product(s, p, &mut a);
        }
    }
    idle(s, &mut a);
    growing(s, &mut a);
    back_offices(s, &mut a);
    people(s, &mut a);
    yourself(s, &mut a);
    a.all
}

fn broke(s: &GameState, a: &mut Alerts) {
    let late = s
        .insolv
        .as_ref()
        .filter(|v| *v.late != 0.0 || v.deadline.is_some_and(|d| *d != 0.0));
    if let Some(v) = late.filter(|_| s.company.is_some()) {
        let deadline = v.deadline.filter(|d| **d != 0.0);
        a.add(
            Level::Bad,
            "finance",
            deadline.map_or_else(
                || say("Wages paid late"),
                |d| {
                    let left = (*d - *s.day).max(0.0);
                    msg("Insolvent: {{v0}} days to get above zero", &[("v0", left.into())])
                },
            ),
            msg(
                "Business cash {{v0}}. {{v1}} Raise a round, take a loan, move your own money in (Personal → Bank account), pay yourself less, cut costs or sell a product.",
                &[
                    ("v0", euros(*s.cash).into()),
                    (
                        "v1",
                        say(if deadline.is_some() {
                            "If it's still below zero at the deadline, the company is wound up."
                        } else {
                            "Another month-end below zero and the company is insolvent."
                        })
                        .into(),
                    ),
                ],
            ),
        );
    }
    if let Some(e) = s.exec.as_ref().filter(|e| !e.held && !e.props.is_empty()) {
        a.add(
            Level::Warn,
            "company",
            msg("{{q}} executive meeting: pick the plan", &[("q", e.q.clone().into())]),
            msg(
                "{{length}} proposals wait. Until you pick up to five, nobody works on a plan and the execs feel unheard.",
                &[("length", count(e.props.len()))],
            ),
        );
    }
}
fn own_debt(s: &GameState, a: &mut Alerts) {
    let d = s.pdebt.as_ref();
    if let Some(p) = d.and_then(|d| d.plan.as_ref()) {
        a.add(
            Level::Warn,
            "life",
            msg(
                "Insolvency plan: {{v0}} a month, {{months}} months left",
                &[
                    ("v0", euros(*p.monthly).into()),
                    ("months", (*p.months).into()),
                ],
            ),
            msg(
                "{{v0}} still to pay. No bank will lend to you until it's finished.",
                &[("v0", euros(*p.left).into())],
            ),
        );
        return;
    }
    if *s.savings >= 0.0 {
        return;
    }
    let (owed, limit) = (-*s.savings, limit(s));
    let left = |since: f64, days: f64| (since + days - *s.day).max(0.0);
    let (title, first) = match d {
        Some(d) if *d.step != 0.0 => (
            msg(
                "A debt collector is chasing you: {{v0}}",
                &[("v0", euros(owed).into())],
            ),
            msg(
                "Pay it back within {{n}} days or you'll have to declare personal insolvency. ",
                &[("n", left(*d.since, INSOLVENT).into())],
            ),
        ),
        Some(d) => (
            msg(
                "Payments are bouncing: {{v0}} past your limit",
                &[("v0", euros(owed - limit).into())],
            ),
            msg(
                "Get within your {{limit}} limit in {{n}} days, or it goes to a debt collector. ",
                &[
                    ("limit", euros(limit).into()),
                    ("n", left(*d.since, COLLECT).into()),
                ],
            ),
        ),
        None => (
            msg(
                "Your personal account is overdrawn: {{v0}}",
                &[("v0", euros(owed).into())],
            ),
            msg(
                "Your bank's limit is {{v0}}. ",
                &[("v0", euros(limit).into())],
            ),
        ),
    };
    let text = msg(
        "{{v0}}The bank charges about {{v1}}% a year ({{v2}} a month). Pay yourself more from the company, cut costs (cheaper home, sell the car), or take a job.",
        &[
            ("v0", first.into()),
            ("v1", round(OVERDRAFT * 100.0).into()),
            ("v2", euros(round((owed * OVERDRAFT) / 12.0)).into()),
        ],
    );
    a.add(Level::Bad, "life", title, text);
}
fn contractors(s: &GameState, a: &mut Alerts) {
    let r: Vec<_> = at_risk(s).collect();
    let on = |v: Option<bool>| v == Some(true);
    let can = || {
        s.people
            .iter()
            .any(|p| p.role == "recruiter" || p.role == "lawyer")
    };
    if !r.is_empty() && !(on(s.delegate.employment) && can()) {
        let who = if r.len() == 1 {
            "contractor"
        } else {
            "contractors"
        };
        let cost = r.iter().fold(0.0, |x, p| x + exposure(s, p));
        a.add(
            Level::Warn,
            "company:employment",
            msg(
                "{{length}} {{v1}} at risk of a labour inspection",
                &[("length", count(r.len())), ("v1", who.into())],
            ),
            msg(
                "Full-time, long-standing or managing people: inspectors could rule them employees (≈{{v0}} in back social security and fines). Company → Employment: give them a proper contract.",
                &[("v0", euros(cost).into())],
            ),
        );
    }
    let asked = s
        .people
        .iter()
        .filter(|p| p.vac_req.is_some() && !is_founder(p))
        .count();
    if asked >= 5 && !s.delegate.vacation {
        a.add(
            Level::Warn,
            "team",
            msg("{{n}} holiday requests waiting", &[("n", count(asked))]),
            say(
                "Unanswered requests lapse and sting. Team → Leadership: delegate holiday requests, and team leads (or the People team's lead) decide them for you.",
            ),
        );
    }
}
/// Teams without a director, and teams with too much on their plate.
fn management(s: &GameState, a: &mut Alerts) {
    let orgs = || s.orgs.iter().flatten();
    let free = |t: &&Team| !t.members.is_empty() && !orgs().any(|o| o.teams.contains(&t.id));
    let free = s.teams.iter().filter(free).count();
    if free >= 5 {
        a.add(
            Level::Tip,
            "team",
            msg("{{length}} teams you steer by hand", &[("length", count(free))]),
            say(
                "Team → Organization → Group my teams: organizations share out the work by load, and a director moves people to the teams with the most work each month.",
            ),
        );
    }
    for o in orgs() {
        if o.director.as_ref().is_some_and(|d| !d.is_empty()) || o.teams.len() < 2 {
            continue;
        }
        let mut best: Option<&Person> = None;
        for p in directors(s, &o.duty) {
            if best.is_none_or(|b| *p.lead > *b.lead) {
                best = Some(p);
            }
        }
        a.add(
            Level::Tip,
            "team",
            msg("{{name}} has no director", &[("name", o.name.as_str().into())]),
            best.map_or_else(
                || {
                    say(
                        "Promote or hire a manager (level 4+) in that department to direct it: re-balances weekly and moves people where the work is.",
                    )
                },
                |d| {
                    msg(
                        "{{name}} could direct it: re-balances weekly and moves people where the work is.",
                        &[("name", d.name.as_str().into())],
                    )
                },
            ),
        );
    }
    if let Some(f) = crate::funding::advice(s).filter(|f| f.raise) {
        a.add(Level::Tip, "finance", f.title, f.text);
    }
    let at = Places::new(s);
    for t in &s.teams {
        if let Some(w) = spread_thin(s, &at, t) {
            a.add(
                Level::Tip,
                "team",
                msg(
                    "{{name}} is spread thin",
                    &[("name", t.name.as_str().into())],
                ),
                msg(
                    "{{w}} Split it into squads on its team card (Team → Teams).",
                    &[("w", w.into())],
                ),
            );
        }
    }
}
/// A team with more products than it can own, or too many people to coordinate.
pub fn spread_thin(s: &GameState, at: &Places, t: &Team) -> Option<FeedMessage> {
    let clients = t.focus.as_deref() == Some("clients");
    if back_office(t)
        || clients
        || all_products(t)
        || (!duties(t).is_empty() && !covers(t, "build"))
    {
        return None;
    }
    let shared = t
        .alloc
        .iter()
        .filter(|x| x.target.kind == "product" && *x.share > 0.0 && at.valid(s, &x.target));
    let (prods, n) = (shared.count(), t.members.len());
    if n >= 2 && prods >= 2 && prods > n.div_ceil(3) {
        return Some(msg(
            "{{prods}} products for {{n}} people: each product gets little attention and nobody owns one. Team Topologies: about one product area per team.",
            &[("prods", count(prods)), ("n", count(n))],
        ));
    }
    (n > 9 && prods >= 2).then(|| {
        msg(
            "{{n}} people: past the 5–9 a team can coordinate. Split it by product.",
            &[("n", count(n))],
        )
    })
}
/// Posts and steps of the quarter's plan.
fn plan(s: &GameState, a: &mut Alerts) {
    let Some(e) = s.exec.as_ref().filter(|e| e.held) else {
        return;
    };
    let stale = stale_jobs(s);
    if !stale.is_empty() {
        let posts = s.jobs.iter().filter(|j| stale.contains(&j.id));
        let posts: Vec<_> = posts.map(|j| j.role.as_str()).collect();
        a.add(
            Level::Warn,
            "team",
            msg(
                "{{length}} open post{{v1}} the {{q}} plan doesn't ask for",
                &[
                    ("length", count(posts.len())),
                    ("v1", plural(posts.len() as f64)),
                    ("q", e.q.as_str().into()),
                ],
            ),
            msg(
                "{{v0}}: posted for an earlier plan (or by hand). Hire anyway, or close them in Team → Hiring.",
                &[("v0", posts.join(", ").into())],
            ),
        );
    }
    let picked = e.props.iter().filter(|o| e.picked.contains(&o.id));
    let steps = picked.flat_map(|o| o.steps.iter().flatten());
    let mut copy = None;
    let mine: Vec<_> = steps
        .filter(|st| step_now(copy.get_or_insert_with(|| s.clone()), st).yours())
        .map(|st| match &st.l {
            FeedText::Msg(m) => m.clone(),
            FeedText::Text(t) => say(t),
        })
        .collect();
    let n = mine.len();
    if n == 0 {
        return;
    }
    let first = join("{{a}} · {{b}}", mine.into_iter().take(3).collect()).unwrap_or_default();
    a.add(
        Level::Tip,
        "company",
        if n == 1 {
            say("1 step of the quarter's plan needs you")
        } else {
            msg(
                "{{length}} steps of the quarter's plan need you",
                &[("length", count(n))],
            )
        },
        if n > 3 {
            msg("{{list}} …", &[("list", first.into())])
        } else {
            first
        },
    );
}
/// Holidays at your day job, from September or when you're worn out: they're lost on 31 December.
fn own_holidays(s: &GameState, a: &mut Alerts) {
    let Some(me) = s
        .founder()
        .map(|i| &s.people[i])
        .filter(|p| p.vac.is_none())
    else {
        return;
    };
    let (Some(_), Some(d)) = (&s.employment, s.date()) else {
        return;
    };
    let (y, month, _) = d.parts();
    let left = job_holidays(s, *s.day);
    let days = Date::civil(y, 12, 31).days_since(d);
    let workdays = round((days * 5.0) / 7.0);
    let tired = *me.fatigue > 65.0;
    if left < 3.0 || !(month >= 9 || tired || left > workdays * 0.25) {
        return;
    }
    let level = if left > workdays * 0.5 || (month >= 11 && left >= 5.0) {
        Level::Bad
    } else if tired || month >= 11 {
        Level::Warn
    } else {
        Level::Tip
    };
    a.add(
        level,
        "career:job",
        msg("{{left}} days of holiday left this year", &[("left", left.into())]),
        msg(
            "Unused days are lost on 31 December{{v0}}. {{v1}}",
            &[
                (
                    "v0",
                    if days < 120.0 {
                        msg(", {{daysLeft}} days from now", &[("daysLeft", days.into())]).into()
                    } else {
                        "".into()
                    },
                ),
                (
                    "v1",
                    if tired {
                        msg(
                            "You're tired (fatigue {{v0}}%): a week off resets you and lifts morale.",
                            &[("v0", round(*me.fatigue).into())],
                        )
                    } else {
                        say("A week off resets fatigue and lifts morale for a month.")
                    }
                    .into(),
                ),
            ],
        ),
    );
}
fn money(s: &GameState, a: &mut Alerts) {
    let pace = pace(s, 0.0);
    if pace.months < 3.0 {
        a.add(
            Level::Bad,
            "finance",
            msg("Runway: {{v0}} months", &[("v0", fixed(pace.months, 1).into())]),
            msg(
                "You spend {{v0}} more than you earn each month. Take client work, cut costs, or look at a loan.",
                &[("v0", euros(round(-pace.net)).into())],
            ),
        );
    }
    let (made, limit) = (
        *s.informal.inc,
        informal_limit(*s.informal.yr, s.home_country()),
    );
    if s.company.is_some() || made <= limit * 0.5 {
        return;
    }
    if made > limit {
        let (contributions, tax) = back_bill(s, 0.1, 0.0);
        let odds = round(100.0 * (1.0 - exp(-inspections(s))));
        a.add(
            Level::Bad,
            "company",
            say("Freelancing unregistered"),
            msg(
                "You owe ≈{{v0}} if you register now. Inspection risk ≈{{v1}}% a year, and growing.",
                &[("v0", euros(contributions + tax).into()), ("v1", odds.into())],
            ),
        );
    } else {
        a.add(
            Level::Warn,
            "company",
            msg(
                "Unregistered income: {{v0}}% of the limit",
                &[("v0", round((100.0 * made) / limit).into())],
            ),
            msg(
                "{{v0}} of {{v1}} this year. Above it you must register as self-employed.",
                &[("v0", euros(made).into()), ("v1", euros(limit).into())],
            ),
        );
    }
}
fn employs(s: &GameState, dept: &str) -> bool {
    s.people.iter().any(|p| department(&p.role) == dept)
}
fn product(s: &GameState, p: &Product, a: &mut Alerts) {
    let name = || ("name", p.name.as_str().into());
    let titled = |key: &str| msg(key, &[name()]);
    let (tickets, cat) = (ticket_rate(p), p.category());
    let waits = *p.fx.backlog / tickets.max(0.1);
    if waits > 3.0 && tickets > 0.3 {
        a.add(
            if waits > 7.0 { Level::Bad } else { Level::Warn },
            "team",
            msg(
                "{{name}}: customers wait {{v1}} days for support",
                &[name(), ("v1", round(waits).into())],
            ),
            msg(
                "{{v0}} tickets a day and {{v1}} unanswered. Slow support raises churn ×{{v2}} and lowers the rating. {{v3}}",
                &[
                    ("v0", fixed(tickets, 1).into()),
                    ("v1", round(*p.fx.backlog).into()),
                    ("v2", fixed(*p.fx.churn, 2).into()),
                    (
                        "v3",
                        say(if employs(s, "support") {
                            "Give your support people more time on it."
                        } else {
                            "Hire a support specialist and put them on this product."
                        })
                        .into(),
                    ),
                ],
            ),
        );
    }
    if *p.gtm.marketing < 0.05 && *p.users < cat.size * 0.2 {
        a.add(
            Level::Warn,
            "team",
            titled("Nobody is marketing {{name}}"),
            msg(
                "Users only arrive by word of mouth. Marketing raises the rate of new users (up to ×5 the innovation rate). {{v0}}",
                &[(
                    "v0",
                    say(if employs(s, "marketing") {
                        "Allocate your marketers to it."
                    } else {
                        "Hire a marketer."
                    })
                    .into(),
                )],
            ),
        );
    }
    if p.stage == "live" && cat.b2b && *p.gtm.sales < 0.05 {
        let (title, text) = if employs(s, "sales") {
            (
                "{{name}} sells to businesses, but none of your salespeople work on it",
                "Sales people lift paid conversion (up to +150%) and close multi-seat deals. Allocate your salespeople to it.",
            )
        } else {
            (
                "{{name}} sells to businesses, but nobody sells it",
                "Sales people lift paid conversion (up to +150%) and close multi-seat deals. Hire a salesperson (account executive).",
            )
        };
        a.add(Level::Tip, "team", titled(title), say(text));
    }
    if *p.bugs > 15.0 + *p.users / 1_000.0 {
        a.add(
            if *p.bugs > 40.0 { Level::Bad } else { Level::Warn },
            "products",
            msg("{{name}}: {{v1}} open bugs", &[name(), ("v1", round(*p.bugs).into())]),
            say(
                "Bugs drag the rating down and create support tickets. Raise the bug priority or add engineers and QA.",
            ),
        );
    }
    if *p.debt > 45.0 {
        let slower = round((1.0 - exp(-0.008 * *p.debt)) * 100.0);
        a.add(
            Level::Warn,
            "products",
            msg(
                "{{name}}: tech debt {{v1}}%",
                &[name(), ("v1", round(*p.debt).into())],
            ),
            msg(
                "Every task is {{v0}}% slower. Give refactoring some priority.",
                &[("v0", slower.into())],
            ),
        );
    }
    if let Some(need) = ops_need(s, p) {
        a.add(
            Level::Warn,
            "team",
            titled("{{name}} needs operations"),
            msg(
                "{{need}}. Hire an ops engineer (or form a Platform team): they restore service in minutes and prevent outages.",
                &[("need", need.into())],
            ),
        );
    } else if *p.users > 5_000.0 && *p.gtm.ops < 0.1 {
        a.add(
            Level::Warn,
            "team",
            msg(
                "{{name}} has {{v1}}k users and no one running servers",
                &[name(), ("v1", round(*p.users / 1_000.0).into())],
            ),
            say("Outages become more likely as load grows. Hire an ops engineer."),
        );
    }
    let asked = p
        .features
        .iter()
        .filter(|f| f.status == "todo" && f.origin == "request")
        .count();
    if asked >= 4 {
        a.add(
            Level::Tip,
            "products",
            msg(
                "{{req}} feature requests waiting on {{name}}",
                &[("req", count(asked)), name()],
            ),
            say(
                "Users want more than you ship. Ratings fall as the market's expectations rise. More engineers would help.",
            ),
        );
    }
}
/// The first dozen, and how many more.
fn some(all: Vec<FeedText>) -> FeedText {
    let more = all.len().saturating_sub(NAMED);
    if more <= 1 {
        return list(all);
    }
    let first = list(all.into_iter().take(NAMED));
    msg(
        "{{list}} and {{n}} more",
        &[("list", first.into()), ("n", count(more))],
    )
    .into()
}
/// People with nothing to do: waiting on their team, or without anything to work on.
fn idle(s: &GameState, a: &mut Alerts) {
    let me = s.founder().map(|i| &s.people[i]);
    if let Some(me) = me.filter(|p| p.activities.len() >= 4 && s.people.len() > 1) {
        a.add(
            Level::Tip,
            "team",
            say("You're doing everything yourself"),
            msg(
                "Your day is split {{length}} ways. Hire people for the work you do least well.",
                &[("length", count(me.activities.len()))],
            ),
        );
    }
    let waits = |p: &Person| {
        let mut on = p.activities.iter().filter_map(|x| x.detail.as_ref());
        on.find(|d| d.kind == "waiting")
            .map(|d| d.busy == Some(true))
    };
    let idle = s.people.iter().filter(|p| {
        !is_founder(p) && *p.hours > 0.0 && p.activities.iter().all(|x| x.target.is_none())
    });
    let (waiting, loose): (Vec<&Person>, Vec<&Person>) = idle.partition(|p| waits(p).is_some());
    if waiting.is_empty() && loose.is_empty() {
        return;
    }
    let on = s
        .teams
        .iter()
        .flat_map(|t| t.members.iter().map(move |id| (id, t)));
    let team: HashMap<&String, &Team> = on.collect();
    let names = |all: &[&Person]| some(all.iter().map(|p| first_word(&p.name).into()).collect());
    if !waiting.is_empty() {
        let mut theirs: Vec<&Team> = Vec::new();
        for t in waiting.iter().filter_map(|p| team.get(&p.id)) {
            if !theirs.iter().any(|x| x.id == t.id) {
                theirs.push(t);
            }
        }
        let who = [
            ("names", names(&waiting).into()),
            (
                "teams",
                some(theirs.into_iter().map(shown_name).collect()).into(),
            ),
        ];
        let busy = waiting.iter().all(|p| waits(p) == Some(true));
        a.add(
            Level::Warn,
            "team",
            if waiting.len() == 1 {
                say("1 person is waiting for work on their team")
            } else {
                msg(
                    "{{n}} people are waiting for work on their team",
                    &[("n", count(waiting.len()))],
                )
            },
            msg(
                if busy {
                    "{{names}} ({{teams}}): colleagues already have the open tasks they could do. Plan more features, or move them to a team with more work. Idle people lose morale."
                } else {
                    "{{names}} ({{teams}}): the team's work has no open task they can do today. Plan features that need them, or move them to a team with work. Idle people lose morale."
                },
                &who,
            ),
        );
    }
    if loose.is_empty() {
        return;
    }
    let who = names(&loose).into();
    a.add(
        Level::Warn,
        "team",
        if loose.len() == 1 {
            say("1 person has nothing to do")
        } else {
            msg("{{n}} people have nothing to do", &[("n", count(loose.len()))])
        },
        if loose.iter().all(|p| team.contains_key(&p.id)) {
            msg(
                "{{names}}: their team has no work. Point the team at a product or contract. Idle people lose morale.",
                &[("names", who)],
            )
        } else {
            msg(
                "{{v0}}: put them on a team, and point the team at a product or contract. Idle people lose morale.",
                &[("v0", who)],
            )
        },
    );
}
fn growing(s: &GameState, a: &mut Alerts) {
    for t in s.teams.iter().filter(|t| t.members.len() >= 7) {
        let leads = |p: &Person| p.track == "mgr" && t.members.contains(&p.id);
        if !s.people.iter().any(leads) {
            a.add(
                Level::Tip,
                "team",
                msg(
                    "{{name}} is big without a manager",
                    &[("name", t.name.as_str().into())],
                ),
                say(
                    "Communication overhead grows with n(n−1)/2. Split the team or promote a lead.",
                ),
            );
        }
    }
    if s.company.is_none() {
        if *s.gigs_done >= 3.0 {
            a.add(
                Level::Tip,
                "company",
                say("Register a business"),
                say(
                    "A registered company and a business bank account unlock larger clients; you'll need a company to hire.",
                ),
            );
        }
        return;
    }
    let out = s.products.iter().any(|p| p.stage != "dev");
    if s.people.len() == 1 && out && blocked(s, "onsite").is_none() {
        a.add(
            Level::Tip,
            "team",
            say("Time for your first hire?"),
            say("A live product needs features, bug fixes, support and marketing. One person can't do it all."),
        );
    }
    let busy = s.people.len() >= 6 || !s.loans.is_empty() || s.receivables.len() >= 4;
    if busy && !employs(s, "finance") {
        a.add(
            Level::Tip,
            "team",
            say("Nobody keeps the books"),
            say(
                "An accountant chases late invoices, shows the forecast's uncertainty and gives advice. Promote one to Finance Manager and you get a CFO with unit economics.",
            ),
        );
    }
}
/// Finance and HR: a team of their own, and enough of them.
fn back_offices(s: &GameState, a: &mut Alerts) {
    let of = |dept: &str| {
        s.people
            .iter()
            .filter(|p| department(&p.role) == dept)
            .count()
    };
    let hr = of("people");
    for (dept, n) in [("finance", of("finance")), ("people", hr)] {
        if n < 2 || s.teams.iter().any(|t| duties(t).iter().any(|d| d == dept)) {
            continue;
        }
        let money = dept == "finance";
        let pick = |x: &'static str, y: &'static str| if money { x } else { y };
        a.add(
            Level::Tip,
            "team",
            msg("Give {{v0}} its own team", &[("v0", say(pick("finance", "HR")).into())]),
            msg(
                "You have {{n}} {{v1}}. A team responsible for {{l}} with a Team Lead can take over {{v3}} (Team → Delegate), and asks for more people when the company outgrows it.",
                &[
                    ("n", count(n)),
                    ("v1", say(pick("accountants", "recruiters")).into()),
                    ("l", say(pick("Finance", "People (HR)")).into()),
                    ("v3", say(pick("the yearly budget", "holiday requests and the pay review")).into()),
                ],
            ),
        );
    }
    let staff = s.people.iter().filter(|p| !is_founder(p)).count();
    let openings = s
        .jobs
        .iter()
        .fold(0.0, |x, j| x + j.count.map_or(1.0, |n| *n));
    let recruiters = s.people.iter().filter(|p| {
        let here = p.notice.is_none_or(|d| *d == 0.0 || *d > *s.day);
        department(&p.role) == "people" && !is_founder(p) && !is_c_level(p) && here
    });
    let (recruiters, cover) = (recruiters.count(), recruiting(s));
    if hr == 0 && s.company.is_some() && (staff >= 15 || (staff >= 6 && s.jobs.len() >= 3)) {
        a.add(
            Level::Tip,
            "team",
            say("Nobody runs hiring"),
            msg(
                "{{length}} open {{v1}} and {{staff}} staff. A recruiter brings more applicants, screens them, and as HR keeps people from quitting.",
                &[
                    ("length", count(s.jobs.len())),
                    ("v1", if s.jobs.len() == 1 { "role" } else { "roles" }.into()),
                    ("staff", count(staff)),
                ],
            ),
        );
    } else if hr > 0 && staff >= 40 && coverage(s) < 0.6 {
        a.add(
            Level::Tip,
            "team",
            say("HR is stretched"),
            msg(
                "About one HR person per 60 staff is usual. With {{staff}} people, a second recruiter (or a People team) would cut quits.",
                &[("staff", count(staff))],
            ),
        );
    } else if openings >= 4.0 && (cover < 0.85 || recruiters <= 1) {
        a.add(
            Level::Warn,
            "team",
            say("Recruiting is stretched"),
            msg(
                "{{openings}} open position{{v1}} with {{recruiters}} recruiter{{v3}} (one runs about a dozen roles at a time), recruiting coverage {{v2}}%. Add a recruiter in Team → Hiring so sourcing and screening keep up.",
                &[
                    ("openings", openings.into()),
                    ("v1", plural(openings)),
                    ("recruiters", count(recruiters)),
                    ("v3", plural(recruiters as f64)),
                    ("v2", round(cover * 100.0).into()),
                ],
            ),
        );
    }
}
/// Who is leaving, and who could lead.
fn people(s: &GameState, a: &mut Alerts) {
    for p in &s.people {
        let Some(day) = p.notice.filter(|d| **d != 0.0) else {
            continue;
        };
        a.add(
            Level::Bad,
            "team",
            msg(
                "{{name}} is leaving in {{v1}} days",
                &[
                    ("name", p.name.as_str().into()),
                    ("v1", (*day - *s.day).into()),
                ],
            ),
            say(if s.delegate.retention == Some(true) {
                "Their manager already answered: they're going. Plan the handover."
            } else {
                "Answer in the inbox: counter-offer, promote, or let them go."
            }),
        );
    }
    let lead = |p: &Person| p.track == "mgr" && *p.level >= 3.0;
    let team = s.teams.iter().find(|t| {
        t.members.len() >= 5
            && !s
                .people
                .iter()
                .any(|p| lead(p) && t.members.contains(&p.id))
    });
    let Some(t) = team else { return };
    let could = |p: &&Person| {
        t.members.contains(&p.id) && p.track == "ic" && *p.level >= 2.0 && *p.lead >= 40.0
    };
    if let Some(p) = s.people.iter().find(could) {
        a.add(
            Level::Tip,
            "team",
            msg(
                "{{name}} could lead {{v1}}",
                &[("name", p.name.as_str().into()), ("v1", t.name.as_str().into())],
            ),
            msg(
                "Leadership {{v0}}. A Team Lead cuts coordination overhead, lifts morale and asks you for the people the team needs.",
                &[("v0", round(*p.lead).into())],
            ),
        );
    }
}
/// Your own pay and computer.
fn yourself(s: &GameState, a: &mut Alerts) {
    let Some(me) = s.founder().map(|i| &s.people[i]) else {
        return;
    };
    let cost = s.living_cost();
    if *me.salary < cost && (s.company.is_some() || *s.cash > cost) {
        let none = *s.savings <= 0.0;
        a.add(
            if none { Level::Bad } else { Level::Warn },
            "team",
            say("You pay yourself less than you need to live"),
            msg(
                "Living costs are {{v0}} a month and rising with inflation. {{v1}} Set your salary on the Team screen.",
                &[
                    ("v0", euros(cost).into()),
                    (
                        "v1",
                        if none {
                            say("With no savings left, money worries cut your focus and morale.")
                        } else {
                            msg(
                                "Your savings ({{v0}}) cover the gap for now.",
                                &[("v0", euros(*s.savings).into())],
                            )
                        }
                        .into(),
                    ),
                ],
            ),
        );
    }
    let speed = pc_speed(s, &me.gear.pc);
    if me.gear.pc != "nopc" && pc_output(speed) < 0.92 {
        a.add(
            Level::Tip,
            "company",
            say("Your computer is holding you back"),
            msg(
                "It's {{v0}}% slower than a new machine. Upgrades are on the Company screen.",
                &[("v0", round((1.0 - speed) * 100.0).into())],
            ),
        );
    }
}
