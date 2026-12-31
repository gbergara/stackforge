//! The company advisor (#335, #351): what holds the company back, area by area, with the numbers behind it and what to
//! do. A quarter's plan deals with the urgent part; the screens show all of it (`shown`, `src/engine/advisor.ts`).
use std::collections::HashSet;

use serde::Serialize;
use serde_json::json;

use crate::actions::{services, stale_jobs, sub_price};
use crate::companies::suggested_trim;
use crate::crew::is_founder;
use crate::cuts::{cost_cuts, step};
use crate::feed::{FeedText, Value, list, msg};
use crate::hr::keeps;
use crate::js::{euros, fixed, grouped, pow, round, text};
use crate::json::{Json, Map, Num};
use crate::market::{category, hype, needs_servers};
use crate::needs::{Load, Needs};
use crate::outsourcing::{employer_security, is_outsourcing};
use crate::privacy::security;
use crate::ranking::ranking;
use crate::reliability::coverage;
use crate::rivals::{openings, pulls};
use crate::runway::{EASY_MONTHS, SAFE_MONTHS, burn, pace, payroll};
use crate::split::{covers, duties, ticket_rate};
use crate::staff::seat_holder;
use crate::staffing::{can_send, paid_time, task_of};
use crate::state::{
    FeedMessage, GameState, MonthClose, Person, Product, StaffRequest, Step, Sub, Team,
};
use crate::tables::tables;

/// Support against tickets: more than this is too much, less than the other too little.
const SUPPORT_OVER: f64 = 1.5;
const SUPPORT_SHORT: f64 = 0.8;
const DEBT_HIGH: f64 = 50.0;
const PRICE_LOW: f64 = 0.75;
/// Time a healthy services company bills.
const BILLED: f64 = 0.75;
/// Largest company you can fold into yours.
const MERGE_MOST: f64 = 60.0;
/// Fixes that fit in a quarter.
const FIXES: usize = 6;

#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Severity {
    Critical,
    Warn,
    Info,
    Good,
}
use Severity::{Critical, Good, Info, Warn};
/// The part of the company a finding is about.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Area {
    #[default]
    Money,
    Products,
    Tech,
    People,
    Services,
}

/// A number behind a finding: what it is and how much.
#[derive(Clone, Serialize)]
struct Evidence {
    label: FeedText,
    value: FeedText,
}
#[derive(Clone, Serialize)]
pub struct Finding {
    pub id: String,
    pub area: Area,
    pub severity: Severity,
    pub title: FeedMessage,
    detail: FeedMessage,
    evidence: Vec<Evidence>,
    /// screen and tab
    go: String,
}
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "camelCase")]
enum When {
    Now,
    Next,
    Later,
}
/// Something to do about a finding.
#[derive(Clone, Serialize)]
struct Fix {
    id: String,
    #[serde(rename = "horizon")]
    when: When,
    title: FeedMessage,
    detail: FeedMessage,
    effect: FeedMessage,
    /// screen and tab
    go: String,
    /// the product it's about
    #[serde(skip_serializing_if = "Option::is_none")]
    product: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    act: Option<Json>,
    solves: String,
}
#[derive(Clone, Default)]
pub struct Report {
    pub findings: Vec<Finding>,
    fixes: Vec<Fix>,
    /// the area being looked at
    area: Area,
}
/// A fix in plain words: id, title, detail and effect.
fn fix(id: &str, title: FeedMessage, detail: FeedMessage, effect: FeedMessage, go: &str) -> Fix {
    Fix {
        id: id.to_owned(),
        when: When::Now,
        title,
        detail,
        effect,
        go: go.to_owned(),
        product: None,
        act: None,
        solves: String::new(),
    }
}
/// A finding: its key, how bad it is, what it says and where to act.
fn note(
    id: impl Into<String>,
    severity: Severity,
    title: FeedMessage,
    detail: FeedMessage,
    go: &str,
) -> Finding {
    Finding {
        id: id.into(),
        area: Area::default(),
        severity,
        title,
        detail,
        evidence: Vec::new(),
        go: go.to_owned(),
    }
}
impl Finding {
    fn shows(mut self, label: impl Into<FeedText>, value: impl Into<FeedText>) -> Self {
        let (label, value) = (label.into(), value.into());
        self.evidence.push(Evidence { label, value });
        self
    }
    /// One line for each.
    fn lists(mut self, all: impl IntoIterator<Item = (FeedText, FeedText)>) -> Self {
        let lines = all.into_iter();
        self.evidence
            .extend(lines.map(|(label, value)| Evidence { label, value }));
        self
    }
}
impl Fix {
    fn act(self, act: Json) -> Self {
        Self {
            act: Some(act),
            ..self
        }
    }
    fn next(self) -> Self {
        Self {
            when: When::Next,
            ..self
        }
    }
    fn later(self) -> Self {
        Self {
            when: When::Later,
            ..self
        }
    }
    fn of(self, p: &Product) -> Self {
        Self {
            product: Some(p.id.clone()),
            ..self
        }
    }
}
fn count(n: f64) -> FeedText {
    grouped(n).into()
}
fn money(n: f64) -> FeedText {
    euros(n).into()
}
fn cents(n: f64) -> String {
    fixed(round(n * 100.0) / 100.0, 2)
}
fn percent(n: f64) -> f64 {
    round(n * 100.0)
}
/// +12% or −3%.
fn signed(n: f64) -> String {
    let sign = if n < 0.0 { "−" } else { "+" };
    format!("{sign}{}%", text(percent(n).abs()))
}
/// The first four names, and how many more.
fn names<'a>(all: impl IntoIterator<Item = &'a String>) -> Value {
    let all: Vec<&str> = all.into_iter().map(String::as_str).collect();
    if all.len() <= 4 {
        return all.join(", ").into();
    }
    let more = all.len() as f64 - 4.0;
    msg(
        "{{list}} and {{n}} more",
        &[("list", all[..4].join(", ").into()), ("n", more.into())],
    )
    .into()
}
fn text_of(v: Value) -> FeedText {
    serde_json::from_value(v.0).unwrap_or_default()
}
fn is(key: &str) -> FeedMessage {
    msg(key, &[])
}
fn named(key: &str, name: &str) -> FeedMessage {
    msg(key, &[("name", name.into())])
}
fn numbered_text(key: &str, n: String) -> FeedMessage {
    msg(key, &[("n", n.into())])
}
fn numbered(key: &str, n: f64) -> FeedMessage {
    msg(key, &[("n", n.into())])
}

fn worst(yes: bool) -> Severity {
    if yes { Critical } else { Warn }
}
fn live(s: &GameState) -> impl Iterator<Item = &Product> {
    s.products.iter().filter(|p| p.stage == "live")
}
/// Everyone who would use it already does.
fn full(s: &GameState, p: &Product) -> bool {
    p.stage != "dev" && *p.users >= p.market_size(s)
}
fn unsold(s: &GameState) -> Vec<&Product> {
    let nobody = |p: &&Product| *p.gtm.marketing <= 0.001 && *p.mrr >= 1_000.0 && !full(s, p);
    live(s).filter(nobody).collect()
}
fn low_price(p: &Product) -> bool {
    !p.ads() && *p.price > 0.0 && *p.price < p.usual_price() * PRICE_LOW
}
fn deep_debt(p: &Product) -> bool {
    p.frozen.is_none() && *p.debt >= DEBT_HIGH
}
fn buggy(p: &Product) -> bool {
    p.frozen.is_none() && *p.bugs > 15.0 && *p.rating_now < 3.8
}
fn unwatched(p: &Product) -> bool {
    needs_servers(p) && *p.users >= 1_000.0 && coverage(p) < 0.5
}
fn insecure(p: &Product) -> bool {
    needs_servers(p) && *p.users >= 5_000.0 && security(p) < 0.25
}
fn wrong_ads(p: &Product) -> bool {
    p.ads() && *p.users > 1_000.0 && (*p.price - p.best_ads()).abs() > 0.02
}
/// How much of the builders' time goes to it: 1 is the usual.
fn build_focus(p: &Product) -> f64 {
    let f = p.focus.as_ref().and_then(|f| f.build);
    f.map_or(1.0, |v| v.0)
}
fn overdue(s: &GameState) -> f64 {
    let late = s.receivables.iter().filter(|i| *i.due < *s.day);
    late.fold(0.0, |a, i| a + *i.amt)
}
fn sold_assets(m: &MonthClose) -> f64 {
    part(&m.books.rev, "Asset sales|")
}
fn part(all: &Map<Num>, start: &str) -> f64 {
    let ours = all.iter().filter(|(k, _)| k.starts_with(start));
    ours.fold(0.0, |a, (_, v)| a + **v)
}
fn last(s: &GameState, from: usize, to: usize) -> &[MonthClose] {
    let n = s.monthly.len();
    &s.monthly[n.saturating_sub(from)..n.saturating_sub(to)]
}
/// [#327] Sales of the last year without what was sold once, like a company.
pub fn operating_revenue(s: &GameState) -> f64 {
    last(s, 12, 0)
        .iter()
        .fold(0.0, |a, m| a + (*m.rev - sold_assets(m)))
}
/// Everyone in a team that sells or markets.
fn sellers(s: &GameState) -> f64 {
    people_in(s, |t| duties(t).iter().any(|d| d == "growth"))
}
/// Sales a month that come from enterprise deals.
fn deals(s: &GameState) -> f64 {
    live(s).fold(0.0, |a, p| a + *p.bonus_mrr)
}
/// Days a customer waits for an answer.
fn wait(p: &Product) -> f64 {
    *p.fx.backlog / ticket_rate(p).max(0.1)
}
fn week_ago(p: &Product, weeks: usize) -> Option<&crate::state::ProductHist> {
    p.hist.get(p.hist.len().saturating_sub(weeks + 1))
}
/// How much its sales grew in a year.
fn year_growth(p: &Product) -> Option<f64> {
    let then = week_ago(p, 52).filter(|h| *h.mrr != 0.0)?;
    Some(*p.mrr / *then.mrr - 1.0)
}
fn full_names(s: &GameState, rows: &[&Product]) -> Value {
    names(rows.iter().filter(|p| full(s, p)).map(|p| &p.name))
}
/// What you delegate, in words.
fn delegated(s: &GameState) -> Vec<&'static str> {
    let d = &s.delegate;
    let all = [
        (Some(d.vacation), "Vacations"),
        (Some(d.promotions), "Promotions"),
        (Some(d.headcount), "Headcount"),
        (d.budget, "Budget"),
        (d.retention, "Retention"),
        (d.probation, "Probation"),
        (d.rebalance, "Team rebalancing"),
        (d.hiring, "Hiring"),
        (d.employment, "Employment"),
        (d.payreview, "Pay review"),
    ];
    let on = all.into_iter().filter(|x| x.0 == Some(true));
    on.map(|x| x.1).collect()
}

fn serves_clients(t: &Team) -> bool {
    t.focus.as_deref() == Some("clients") || duties(t).iter().any(|d| d == "clients")
}
fn own_client_team(t: &Team) -> bool {
    t.sub.as_ref().is_none_or(String::is_empty) && serves_clients(t)
}
fn people_in<'a>(s: &'a GameState, ok: impl Fn(&Team) -> bool) -> f64 {
    let teams = s.teams.iter().filter(|t| ok(t));
    let ids: HashSet<&'a String> = teams.flat_map(|t| &t.members).collect();
    ids.len() as f64
}
fn person<'a>(s: &'a GameState, id: &str) -> Option<&'a Person> {
    s.people.iter().find(|p| p.id == id)
}

/// [#311] What to do with a company you bought: keep, merge, sell or trim.
fn portfolio(s: &GameState, x: &Sub) -> &'static str {
    let young = *s.day - *x.since < 365.0;
    let margin = *x.margin - if young { 0.06 } else { 0.0 };
    let (g, merges) = (*x.g, *x.heads <= MERGE_MOST);
    if margin < 0.05 && g >= 0.03 && *x.heads >= 2.0 {
        "trim"
    } else if (margin < 0.0 && g < 0.0) || (g < 0.03 && margin < 0.12) {
        "sell"
    } else if !merges || (g >= 0.12 && margin >= 0.15) {
        "keep"
    } else {
        "merge"
    }
}
/// The people an outsourcing company could bill for, those of them waiting for work, and what these cost a month.
struct Bench {
    billable: f64,
    idle: f64,
    cost: f64,
}
fn bench(s: &GameState, x: &Sub) -> Bench {
    let deals = s.subs.iter().flatten();
    let deals = deals.flat_map(|x| x.deals.iter().flatten());
    let placed: HashSet<&String> = deals.flat_map(|a| &a.people).collect();
    let (mut billable, mut idle, mut cost) = (0.0, 0.0, 0.0);
    for (t, team) in s.teams.iter().enumerate() {
        if team.sub.as_ref() != Some(&x.id) {
            continue;
        }
        let here = |c: &crate::state::Contract| {
            crate::contracts::share_of(s, &c.id).is_some_and(|(at, _)| at == t)
        };
        let jobs = s.contracts.iter().any(here);
        for id in &team.members {
            let Some(p) = person(s, id) else { continue };
            if placed.contains(id) {
                billable += 1.0;
                continue;
            }
            if x.md.as_ref() == Some(id) || task_of(&p.role).is_none() {
                continue;
            }
            billable += 1.0;
            let waits = p
                .activities
                .iter()
                .any(|a| a.detail.as_ref().is_some_and(|d| d.kind == "waiting") && *a.share > 0.9);
            if !jobs || waits {
                idle += 1.0;
                cost += *p.salary * (1.0 + employer_security(s, p));
            }
        }
    }
    Bench {
        billable,
        idle,
        cost,
    }
}
/// Whether its managing director is still in the company.
fn has_director(s: &GameState, x: &Sub) -> bool {
    let mut teams = s.teams.iter().filter(|t| t.sub.as_ref() == Some(&x.id));
    x.md.as_ref().is_some_and(|md| {
        !md.is_empty() && teams.any(|t| t.members.contains(md)) && person(s, md).is_some()
    })
}
fn requests_to_answer(s: &mut GameState, at: usize) -> Vec<StaffRequest> {
    let asked = s.subs.as_ref().and_then(|all| all[at].requests.clone());
    let asked = asked.into_iter().flatten();
    asked
        .filter(|q| can_send(s, at, &q.role, *q.need))
        .collect()
}
/// How many people work in its teams.
fn staff_of(s: &GameState, x: &Sub) -> f64 {
    let known: HashSet<&String> = s.people.iter().map(|p| &p.id).collect();
    let teams = s.teams.iter().filter(|t| t.sub.as_ref() == Some(&x.id));
    let ids: HashSet<&String> = teams.flat_map(|t| &t.members).collect();
    ids.intersection(&known).count() as f64
}
/// The client that paid it most in a year: who, how much and what part of all.
fn best_client(s: &GameState, x: &Sub) -> Option<(String, f64, f64)> {
    let (mut paid, mut all) = (Vec::<(String, f64)>::new(), 0.0);
    for e in x.rev_log.iter().flatten().filter(|e| *e.d > *s.day - 365.0) {
        all += *e.amt;
        let Some(client) = e.client.as_ref().filter(|c| !c.is_empty()) else {
            continue;
        };
        match paid.iter_mut().find(|c| c.0 == *client) {
            Some(c) => c.1 += *e.amt,
            None => paid.push((client.clone(), *e.amt)),
        }
    }
    let top = paid
        .into_iter()
        .reduce(|a, b| if b.1 > a.1 { b } else { a })?;
    let share = if all > 0.0 { top.1 / all } else { 0.0 };
    Some((top.0, top.1, share))
}

impl Report {
    fn add(&mut self, found: Finding, fixes: Vec<Fix>) {
        for f in fixes {
            if !self.fixes.iter().any(|x| x.id == f.id) {
                self.fixes.push(Fix {
                    solves: found.id.clone(),
                    ..f
                });
            }
        }
        self.findings.push(Finding {
            area: self.area,
            ..found
        });
    }
    pub fn has(&self, finding: &str) -> bool {
        self.findings.iter().any(|f| f.id == finding)
    }
    /// What it found and what to do about it, for the screens.
    pub fn parts(&self) -> impl Serialize + '_ {
        #[derive(Serialize)]
        struct Parts<'a> {
            findings: &'a [Finding],
            actions: &'a [Fix],
        }
        Parts {
            findings: &self.findings,
            actions: &self.fixes,
        }
    }
    pub fn new(s: &mut GameState) -> Self {
        let load = Needs::new(s).support_load(s);
        let mut r = Self::default();
        r.money(s);
        r.area = Area::Products;
        r.products(s);
        r.area = Area::Tech;
        r.technology(s);
        r.area = Area::People;
        r.people(s, &load);
        r.area = Area::Services;
        r.services(s);
        r.fixes.sort_by_key(|f| f.when);
        r.findings.sort_by_key(|f| f.severity);
        r
    }
    /// The report with only some of its findings, and their fixes.
    pub fn only(self, known: &[bool]) -> Self {
        let keep = self.findings.into_iter().zip(known).filter(|x| *x.1);
        let findings: Vec<Finding> = keep.map(|x| x.0).collect();
        let mut fixes = self.fixes;
        fixes.retain(|x| findings.iter().any(|f| f.id == x.solves));
        Self {
            findings,
            fixes,
            ..Self::default()
        }
    }
    /// The products' problems that can't wait.
    pub fn critical(&self) -> impl Iterator<Item = &Finding> {
        self.findings.iter().filter(|f| f.severity == Critical)
    }
    /// Problems a plan should deal with.
    pub fn problems(&self) -> impl Iterator<Item = &Finding> {
        self.findings.iter().filter(|f| f.severity < Info)
    }
    /// The steps that solve a finding, by their keys in a plan.
    pub fn solved_by(&self, key: &str, finding: &str) -> bool {
        let id = key.strip_prefix("advisor:");
        let mine = |f: &Fix| f.solves == finding && Some(f.id.as_str()) == id;
        self.fixes.iter().any(mine)
    }
    /// The most urgent fixes as steps, without the findings to skip.
    pub fn steps(&self, skip: impl Fn(&str) -> bool) -> Vec<Step> {
        let urgent = |f: &Fix| self.critical().any(|x| x.id == f.solves);
        let wanted = |f: &&Fix| (f.when == When::Now || urgent(f)) && !skip(&f.solves);
        let all = self.fixes.iter().filter(wanted).take(FIXES);
        all.map(|f| {
            let why = msg(
                "{{detail}} Effect: {{effect}}",
                &[
                    ("detail", f.detail.clone().into()),
                    ("effect", f.effect.clone().into()),
                ],
            );
            let st = step(format!("advisor:{}", f.id), f.title.clone(), why);
            let mut parts = f.go.split(':');
            let (screen, tab) = (parts.next().unwrap_or_default(), parts.next());
            let tabs = tab.map(|t| [(screen.to_owned(), t.to_owned())].into_iter().collect());
            Step {
                id: f.id.clone(),
                act: f.act.clone(),
                go: f.act.is_none().then(|| (screen.to_owned(), tabs)),
                ..st
            }
        })
        .collect()
    }

    fn money(&mut self, s: &GameState) {
        let months = pace(s, 0.0).months;
        if s.company.is_some() && months < EASY_MONTHS {
            let get = fix(
                "stop-cash-drain",
                is("Get to six months of cash"),
                is(
                    "Take client work, cut the costs listed here, or raise money or a loan before you need it: terms are worse when cash is gone.",
                ),
                is("Buys time for everything else"),
                "finance",
            );
            let title = if months < 0.5 {
                is("The money is running out now")
            } else {
                let places = usize::from(months < 3.0);
                numbered_text("Money for {{n}} more months", fixed(months, places))
            };
            let detail = msg(
                "At today's pace {{v0}} more goes out than comes in each month, and {{v1}} is left in the bank. Hiring and new bets wait until income covers more of it, or new money comes in.",
                &[
                    ("v0", euros(-pace(s, 0.0).net).into()),
                    ("v1", euros(s.funds()).into()),
                ],
            );
            let mut found = note(
                "runway",
                worst(months < SAFE_MONTHS),
                title,
                detail,
                "finance",
            )
            .shows(is("Cash"), money(s.funds()))
            .shows(is("Monthly payroll"), money(payroll(s)));
            for c in cost_cuts(s).into_iter().take(3) {
                found = found.shows(is("Could be cut"), c.l);
            }
            self.add(found, vec![get]);
        }
        let staff = s.people.len() as f64 - 1.0;
        let idle = live(s).next().is_none()
            && s.contracts.is_empty()
            && s.subs.as_ref().is_none_or(Vec::is_empty);
        if s.company.is_some() && staff > 0.0 && idle {
            let go = if s.offers.is_empty() {
                "products"
            } else {
                "work:offers"
            };
            let earn = fix(
                "earn-something",
                is("Take a client job or launch"),
                is("Client work pays within weeks; a product takes months to find its users."),
                is("Pays part of the salaries while the product grows"),
                go,
            );
            let building = s.products.iter().filter(|p| p.stage != "live").count();
            let found = note(
                "no-income",
                Warn,
                is("Nothing brings in money yet"),
                is(
                    "People are on the payroll, but no product is live and no client job is running.",
                ),
                "work",
            )
            .shows(is("Monthly payroll"), money(payroll(s)))
            .shows(is("In development"), count(building as f64))
            .shows(is("Open offers"), count(s.offers.len() as f64));
            self.add(found, vec![earn]);
        }
        let (late, costs) = (overdue(s), burn(s));
        if late > costs * 0.5 && late > 2_000.0 {
            let chase = fix(
                "chase-invoices",
                is("Collect the overdue invoices"),
                is("Start with the largest ones."),
                is("Cash you don't have to earn again"),
                "finance:inv",
            );
            let mut owed: Vec<_> = s.receivables.iter().filter(|i| *i.due < *s.day).collect();
            owed.sort_by(|a, b| b.amt.total_cmp(&a.amt));
            let lines = owed.into_iter().take(4).map(|i| {
                let line = [
                    ("v0", euros(*i.amt).into()),
                    ("n", (*s.day - *i.due).into()),
                ];
                (
                    i.client.clone().into(),
                    msg("{{v0}}, {{n}} days late", &line).into(),
                )
            });
            let found = note(
                "overdue-invoices",
                worst(late > costs * 2.0),
                msg(
                    "Clients owe you {{v0}} past the due date",
                    &[("v0", euros(late).into())],
                ),
                numbered_text(
                    "That is {{n}} months of costs you have already earned. Remind them, or let Finance collect with a policy.",
                    fixed(late / costs.max(1.0), 1),
                ),
                "finance:inv",
            )
            .lists(lines);
            self.add(found, vec![chase]);
        }
        let year = last(s, 12, 0);
        let reported = year.iter().fold(0.0, |a, m| a + *m.rev);
        let once = year.iter().fold(0.0, |a, m| a + sold_assets(m));
        if once > (reported * 0.05).max(500_000.0) {
            let found = note(
                "one-off-cliff",
                worst(once > reported * 0.25),
                msg(
                    "Reported revenue includes {{v0}} of one-off asset sales",
                    &[("v0", euros(once).into())],
                ),
                msg(
                    "Trailing revenue is {{v1}}, but {{v2}} is organic operations. As those sales roll out of the 12-month window, reported revenue and valuation drop unless organic revenue grows.",
                    &[
                        ("v1", euros(reported).into()),
                        ("v2", euros(reported - once).into()),
                    ],
                ),
                "finance",
            )
            .shows(is("Reported TTM"), money(reported))
            .shows(is("Operating TTM"), money(operating_revenue(s)))
            .shows(is("One-off asset sales"), money(once));
            self.add(found, vec![]);
        }
        let organic = |m: &[MonthClose]| m.iter().fold(0.0, |a, m| a + *m.rev - sold_assets(m));
        let (now, before) = (organic(last(s, 6, 0)), organic(last(s, 12, 6)));
        if s.monthly.len() >= 12 && before > 0.0 && now / before - 1.0 < 0.05 {
            let growth = now / before - 1.0;
            let title = if growth < -0.02 {
                "Organic revenue is falling"
            } else {
                "Organic revenue has stopped growing"
            };
            let sells = live(s).next().is_some();
            let found = note(
                "organic-stall",
                worst(growth < -0.1),
                is(title),
                msg(
                    "The last six months produced {{v0}} of operating revenue versus {{v1}} in the previous six ({{v2}}).",
                    &[
                        ("v0", euros(now).into()),
                        ("v1", euros(before).into()),
                        ("v2", signed(growth).into()),
                    ],
                ),
                if sells { "products" } else { "work" },
            )
            .shows(is("Last 6 months"), money(now))
            .shows(is("Previous 6 months"), money(before))
            .shows(is("MRR now"), money(live(s).fold(0.0, |a, p| a + *p.mrr)));
            self.add(found, vec![]);
        }
        let costs = costs.max(1.0);
        let covered = s.funds() / costs;
        if s.funds() > 1_000_000.0 && covered > 24.0 {
            let found = note(
                "cash-not-constraint",
                Info,
                msg("Idle cash: {{v0}}", &[("v0", euros(s.funds()).into())]),
                msg(
                    "It covers {{v1}} months of costs. Two years is a careful reserve; the rest earns more in products, people or companies.",
                    &[("v1", round(covered).into())],
                ),
                "finance",
            )
            .shows(is("Monthly burn"), money(costs))
            .shows(is("Free above two years"), money(s.funds() - 24.0 * costs));
            let deploy = fix(
                "deploy-cash",
                is("Put idle cash to work"),
                is("Fund a new product, more sales, or look at the companies for sale."),
                is("Growth from money that is doing nothing"),
                "world:buy",
            );
            self.add(found, vec![deploy.later()]);
        }
    }

    fn products(&mut self, s: &GameState) {
        let mut rows: Vec<&Product> = live(s).collect();
        rows.sort_by(|a, b| round(*b.mrr).total_cmp(&round(*a.mrr)));
        let sales = live(s).fold(0.0, |a, p| a + *p.mrr).max(1.0);
        let stuck = rows.iter().filter(|p| full(s, p));
        let (n, stuck) = stuck.fold((0, 0.0), |a, p| (a.0 + 1, a.1 + round(*p.mrr)));
        let share = stuck / sales;
        if n >= 2 && share >= 0.2 {
            let found = note(
                "portfolio-ceiling",
                worst(share >= 0.5),
                msg(
                    "Full markets: {{n}} products, {{p}}% of MRR",
                    &[("n", f64::from(n).into()), ("p", percent(share).into())],
                ),
                is(
                    "Everyone who would use them, at your share of the market, already does: marketing and features bring nobody new. They grow only with more share, a wider industry or new prices; new growth needs new products.",
                ),
                "products",
            )
            .shows(is("Products at ceiling"), format!("{n} / {}", rows.len()))
            .shows(is("MRR at ceiling"), money(stuck))
            .shows(is("Top affected"), text_of(full_names(s, &rows)));
            self.add(found, vec![]);
        }
        let (mut open, mut locked, mut lines) = (Vec::new(), Vec::new(), Vec::new());
        for p in &rows {
            let Some(id) = p.industry.as_ref().filter(|i| !i.is_empty()) else {
                continue;
            };
            let ind = tables().industries.get(id);
            let value = if p.ads() {
                1.0
            } else {
                ind.map_or(1.0, |i| i.value)
            };
            let share = ind.map_or(0.01, |i| i.share);
            locked.push(&p.name);
            let line = [
                ("ind", is(ind.map_or(id.as_str(), |i| i.l.as_str())).into()),
                ("p", fixed(share * 100.0, 1).into()),
                ("v", fixed(value, 2).into()),
            ];
            let line = msg("{{ind}}: {{p}}% of buyers, pay ×{{v}}", &line);
            lines.push((p.name.clone().into(), line.into()));
            if value > 1.0 / 0.95 {
                continue;
            }
            let broad = euros(p.usual_price() / value.max(0.01));
            let times = fixed(1.0 / (share * value).max(0.001), 0);
            let f = fix(
                &format!("industry-{}", p.id),
                named("Switch {{name}} to Every industry", &p.name),
                msg(
                    "The broad market expects about {{price}}: check the price after switching.",
                    &[("price", broad.into())],
                ),
                msg(
                    "Opens the full category (~{{x}}× addressable spending)",
                    &[("x", times.into())],
                ),
                "products",
            );
            open.push(
                f.of(p)
                    .act(json!({ "t": "industry", "id": p.id, "industry": "" })),
            );
        }
        if !locked.is_empty() {
            let (severity, detail) = if open.is_empty() {
                (
                    Info,
                    "Their industry pays well above the market: opening them up would cut the price more than it helps. Keep them, and plan a separate product for everyone else.",
                )
            } else {
                (
                    Warn,
                    "Opening them to every industry reaches many more buyers at about the same price.",
                )
            };
            let title = msg(
                "Sold to one industry only: {{list}}",
                &[("list", names(locked))],
            );
            let found = note("industry-locks", severity, title, is(detail), "products");
            self.add(found.lists(lines), open);
        }
        let quiet = unsold(s);
        let lost = quiet.iter().fold(0.0, |a, p| a + *p.mrr);
        if !quiet.is_empty() && lost / sales >= 0.05 {
            let f = fix(
                "assign-marketing",
                is("Put a marketer on them"),
                is("Give a team the marketing duty for these products, or hire a marketer."),
                msg(
                    "New users for {{p}}% of your MRR",
                    &[("p", round((lost / sales) * 100.0).into())],
                ),
                "team:teams",
            );
            let lines = quiet.iter().take(6).map(|p| {
                let line = msg("{{v0}} a month", &[("v0", euros(*p.mrr).into())]);
                (p.name.clone().into(), line.into())
            });
            let found = note(
                "no-marketing",
                Warn,
                msg(
                    "Nobody markets {{list}}",
                    &[("list", names(quiet.iter().map(|p| &p.name)))],
                ),
                msg(
                    "They still have room to grow and bring in {{v0}} a month, but new users only find them by word of mouth.",
                    &[("v0", euros(lost).into())],
                ),
                "team:teams",
            )
            .lists(lines);
            self.add(found, vec![f]);
        }
        let mut cheap: Vec<&Product> = live(s).filter(|p| low_price(p)).collect();
        cheap.sort_by(|a, b| b.mrr.total_cmp(&a.mrr));
        for p in cheap.into_iter().take(3) {
            let usual = p.usual_price();
            let to = round(usual * 0.9 * 100.0) / 100.0;
            let found = note(
                format!("low-price-{}", p.id),
                Info,
                named("{{name}} is priced well under the market", &p.name),
                msg(
                    "You charge {{v0}}; customers expect about {{v1}}. A low price wins users, but it can leave money on the table.",
                    &[
                        ("v0", euros(*p.price).into()),
                        ("v1", euros(usual).into()),
                    ],
                ),
                "products",
            )
            .shows(is("Your price"), money(*p.price))
            .shows(is("Market price"), money(usual));
            let raise = fix(
                &format!("raise-price-{}", p.id),
                msg(
                    "Raise {{name}} to {{v0}}",
                    &[("name", p.name.clone().into()), ("v0", euros(to).into())],
                ),
                is("Still 10% under the market."),
                is("More revenue from every new customer"),
                "products",
            );
            let raise = raise.next().of(p);
            let act = json!({ "t": "price", "id": p.id, "price": Num(to) });
            self.add(found, vec![raise.act(act)]);
        }
        for p in live(s).filter(|p| wrong_ads(p)) {
            let (best, now) = (p.best_ads(), fixed(*p.price, 2));
            let f = fix(
                &format!("ad-rate-{}", p.id),
                msg(
                    "Set {{name}} ad rate to €{{price}}",
                    &[
                        ("name", p.name.clone().into()),
                        ("price", fixed(best, 2).into()),
                    ],
                ),
                msg(
                    "Current €{{v0}}/user vs the long-run optimum €{{v1}}/user. This is the one-click Set on the product page.",
                    &[("v0", now.into()), ("v1", fixed(best, 2).into())],
                ),
                is("More ad revenue over each user's lifetime"),
                "products",
            );
            let act = json!({ "t": "price", "id": p.id, "price": Num(best) });
            let detail = if *p.price > best {
                "Too many ads: people leave sooner than the extra ads pay."
            } else {
                "You could show more ads before people start to leave over them."
            };
            let found = note(
                format!("ad-rate-{}", p.id),
                Info,
                named("{{name}}'s ad rate is not at the long-run optimum", &p.name),
                is(detail),
                "products",
            )
            .shows(
                is("Ad rate per user"),
                format!("€{} → €{}", cents(*p.price), cents(best)),
            );
            self.add(found, vec![f.of(p).act(act)]);
        }
        let coming = s.products.iter().any(|p| p.stage != "live");
        if rows.len() >= 2 && !coming && (share >= 0.3 || rows.len() >= 6) {
            let mine: HashSet<&str> = s.products.iter().map(|p| p.cat.as_str()).collect();
            let open = openings(s).into_iter();
            let open: Vec<_> = open
                .filter(|o| !mine.contains(o.cat.id.as_str()))
                .take(3)
                .collect();
            let lines = open.iter().map(|o| {
                let line = [("v0", euros(o.rev).into())];
                let line = msg("{{v0}} a month for a good product", &line);
                (is(&o.cat.l).into(), line.into())
            });
            let found = note(
                "no-new-product",
                Warn,
                is("No new product is in development"),
                is(
                    "Every product slows down as its market fills. The next one has to start before that shows in revenue: it takes months to build and years to grow.",
                ),
                "products",
            )
            .shows(is("Live products"), count(rows.len() as f64))
            .lists(lines);
            let start = fix(
                "fund-new-products",
                open.first().map_or_else(
                    || is("Start a new product"),
                    |o| msg("Start a product: {{cat}}", &[("cat", is(&o.cat.l).into())]),
                ),
                is("Two or three builders are enough for a first version."),
                is("The next product that grows"),
                "products",
            );
            self.add(found, vec![start.next()]);
        }
        let grew = |p: &Product| year_growth(p).filter(|g| *g >= 0.15 && round(*p.mrr) >= 1_000.0);
        let engines: Vec<_> = rows
            .iter()
            .filter_map(|p| grew(p).map(|g| (p, g)))
            .collect();
        if !engines.is_empty() {
            let lines = engines.iter().take(6).map(|(p, g)| {
                let line = [("v0", euros(*p.mrr).into()), ("p", percent(*g).into())];
                let line = msg("{{v0}} a month, +{{p}}% in a year", &line);
                (p.name.clone().into(), line.into())
            });
            let found = note(
                "growth-engines",
                Good,
                msg(
                    "Still growing: {{list}}",
                    &[("list", names(engines.iter().map(|x| &x.0.name)))],
                ),
                is(
                    "Give these marketing and sales people first: they pay back sooner than a new bet.",
                ),
                "products",
            )
            .lists(lines);
            self.add(found, vec![]);
        }
    }

    fn technology(&mut self, s: &GameState) {
        for p in live(s).filter(|p| buggy(p)).take(3) {
            let f = fix(
                &format!("fix-bugs-{}", p.id),
                msg("Bugs first on {{v0}}", &[("v0", p.name.clone().into())]),
                is("Priorities 60% bugs, 30% features, 10% tech debt."),
                is("The rating recovers, and fewer people leave"),
                "products",
            );
            let act =
                json!({ "t": "priorities", "id": p.id, "bugs": 0.6, "features": 0.3, "debt": 0.1 });
            let stars = fixed(*p.rating_now, 1);
            let found = note(
                format!("bugs-{}", p.id),
                worst(*p.rating_now < 3.0),
                named("Bugs are sinking {{name}}", &p.name),
                msg(
                    "Users rate it {{v0}}★ now and {{n}} bugs are open. Each one also adds support tickets.",
                    &[
                        ("v0", stars.clone().into()),
                        ("n", round(*p.bugs).into()),
                    ],
                ),
                "products",
            )
            .shows(is("Open bugs"), text(round(*p.bugs)))
            .shows(is("Rating"), format!("{stars}★"));
            self.add(found, vec![f.of(p).act(act)]);
        }
        let mut deep: Vec<&Product> = live(s).filter(|p| deep_debt(p)).collect();
        deep.sort_by(|a, b| b.debt.total_cmp(&a.debt));
        for p in deep.into_iter().take(3) {
            let f = fix(
                &format!("pay-debt-{}", p.id),
                named("Pay down debt on {{name}}", &p.name),
                is("Priorities 40% tech debt, 30% features, 30% bugs until it is under control."),
                is("Faster features and fewer outages later"),
                "products",
            );
            let act =
                json!({ "t": "priorities", "id": p.id, "debt": 0.4, "features": 0.3, "bugs": 0.3 });
            let found = note(
                format!("debt-{}", p.id),
                worst(*p.debt >= 75.0),
                named("{{name}} is buried in technical debt", &p.name),
                is(
                    "Everything on it is slower to build, breaks more often and drags its quality down. It only gets dearer to fix.",
                ),
                "products",
            )
            .shows(
                is("Technical debt"),
                format!("{} / 100", text(round(*p.debt))),
            )
            .shows(is("Uptime"), format!("{}%", fixed(*p.uptime, 2)));
            self.add(found, vec![f.of(p).act(act)]);
        }
        let covered = |all: &[&Product], how: fn(&Product) -> f64| -> Vec<(FeedText, FeedText)> {
            let all = all.iter().take(5);
            all.map(|p| {
                let line = msg("{{p}}% covered", &[("p", percent(how(p)).into())]);
                (p.name.clone().into(), line.into())
            })
            .collect()
        };
        let dark: Vec<&Product> = live(s).filter(|p| unwatched(p)).collect();
        if !dark.is_empty() {
            let f = fix(
                "watch-servers",
                is("Cover operations"),
                is("Give a team the operations duty for them, or hire an ops engineer."),
                is("Outages end in minutes, not hours"),
                "team:teams",
            );
            let found = note(
                "servers-unwatched",
                Warn,
                msg(
                    "Nobody watches the servers of {{list}}",
                    &[("list", names(dark.iter().map(|p| &p.name)))],
                ),
                is(
                    "With so little ops time an outage is noticed late: hours of downtime instead of minutes.",
                ),
                "team:teams",
            )
            .lists(covered(&dark, coverage));
            self.add(found, vec![f]);
        }
        let weak: Vec<&Product> = live(s).filter(|p| insecure(p)).collect();
        if !weak.is_empty() {
            let f = fix(
                "secure-products",
                is("Give someone security work"),
                is("A team with the security duty, or a security engineer."),
                is("Fewer, shorter and cheaper breaches"),
                "team:teams",
            );
            let many = weak.iter().any(|p| *p.users > 100_000.0);
            let people = weak.iter().fold(0.0, |a, p| a + round(*p.users));
            let found = note(
                "weak-security",
                worst(many),
                msg(
                    "Weak security on {{list}}",
                    &[("list", names(weak.iter().map(|p| &p.name)))],
                ),
                numbered_text(
                    "{{n}} people trust you with their data. A breach takes longer to find and costs more when nobody works on security.",
                    grouped(people),
                ),
                "team:teams",
            )
            .lists(covered(&weak, security));
            self.add(found, vec![f.next()]);
        }
        let mut rows: Vec<&Product> = live(s).collect();
        rows.sort_by(|a, b| round(*b.mrr).total_cmp(&round(*a.mrr)));
        let stars = rows.iter().fold(0.0, |a, p| a + *p.rating);
        let average = if rows.is_empty() {
            0.0
        } else {
            stars / rows.len() as f64
        };
        rows.retain(|p| full(s, p));
        if people_in(s, |t| covers(t, "build")) >= 20.0 && rows.len() >= 3 && average >= 4.3 {
            let ease = |p: &&&Product| p.frozen.is_none() && build_focus(p) > 0.5;
            let fixes = rows.iter().filter(ease).take(3).map(|p| {
                let f = fix(
                    &format!("ease-build-{}", p.id),
                    named("Low development priority on {{name}}", &p.name),
                    is("Its market is full: teams with other work spend less time on it."),
                    is("Frees builder time from products that cannot acquire users"),
                    "products",
                );
                f.of(p)
                    .act(json!({ "t": "prodFocus", "id": p.id, "duty": "build", "v": 0.5 }))
            });
            let builders = people_in(s, |t| covers(t, "build"));
            let found = note(
                "build-overcapacity",
                Warn,
                is("Builders keep improving products that can't grow"),
                msg(
                    "{{n}} people can build, {{v1}} products have full markets and the average rating is already {{v0}}★.",
                    &[
                        ("n", builders.into()),
                        ("v1", (rows.len() as f64).into()),
                        ("v0", fixed(average, 1).into()),
                    ],
                ),
                "team:teams",
            )
            .shows(is("Build people"), text(builders))
            .shows(is("Growth people"), text(sellers(s)))
            .shows(
                is("Full markets"),
                text_of(names(rows.iter().map(|p| &p.name))),
            );
            let fixes = fixes.collect();
            self.add(found, fixes);
        }
    }

    fn people(&mut self, s: &GameState, load: &Load) {
        let helps = people_in(s, |t| duties(t).iter().any(|d| d == "support"));
        let posts = || s.jobs.iter().filter(|j| j.role == "support");
        let (over, any) = (load.ratio > SUPPORT_OVER, posts().next().is_some());
        let sells = live(s).next().is_some();
        let tickets = [
            ("v1", fixed(load.capacity, 0).into()),
            ("v2", fixed(load.demand, 0).into()),
        ];
        let mut slow: Vec<&Product> = live(s).filter(|p| wait(p) > 2.0).collect();
        slow.sort_by(|a, b| round(*b.mrr).total_cmp(&round(*a.mrr)));
        let waits = if slow.is_empty() {
            "—".into()
        } else {
            text_of(names(slow.iter().map(|p| &p.name)))
        };
        if over && ((load.demand > 0.0 && helps > 0.0) || (any && sells)) {
            let mut fixes = Vec::new();
            if any {
                let slots = posts().fold(0.0, |a, j| a + j.count.map_or(1.0, |n| n.0));
                let ids: Vec<&String> = posts().map(|j| &j.id).collect();
                let f = fix(
                    "close-support-posts",
                    numbered("Cancel the open support posts ({{n}})", slots),
                    is("There is already more support than tickets."),
                    is("Stops the support overhang from being hired"),
                    "team:hiring",
                );
                fixes.push(f.act(json!({ "t": "closeJobs", "ids": ids })));
            }
            if helps >= 3.0 {
                let spare = round(helps * (1.0 - 1.0 / load.ratio)).max(1.0);
                fixes.push(fix(
                    "rebalance-support",
                    numbered(
                        "Move spare support people ({{n}}) to growth or new products",
                        spare,
                    ),
                    is("Keep enough of them where people wait over two days."),
                    is("Adds growth or product capacity with no hiring cost"),
                    "team:teams",
                ));
            }
            let title = if helps > 0.0 && load.demand > 0.0 {
                let more = fixed(load.ratio, 1);
                msg(
                    "Support capacity is {{v0}}× ticket demand",
                    &[("v0", more.into())],
                )
            } else {
                is("Open support posts without the tickets for them")
            };
            let spare = round(helps * (1.0 - 1.0 / load.ratio)).max(1.0);
            let found = note(
                "support-overcapacity",
                if helps >= 5.0 { Warn } else { Info },
                title,
                msg(
                    "Support can answer {{v1}} tickets a day and {{v2}} come in. Some of these people could do other work.",
                    &tickets,
                ),
                "team:teams",
            )
            .shows(is("Support people"), text(helps))
            .shows(is("Could move"), text(spare))
            .shows(is("Products with wait > 2d"), waits);
            self.add(found, fixes);
        } else if load.demand >= 5.0 && load.ratio < SUPPORT_SHORT {
            let f = fix(
                "add-support",
                is("Hire for support, or give a team the support duty"),
                is("The cheapest way to keep the users you already have."),
                is("Fewer people leave over slow answers"),
                "team:hiring",
            );
            let found = note(
                "support-short",
                worst(load.ratio < 0.5),
                msg(
                    "Support answers only {{p}}% of the tickets",
                    &[("p", percent(load.ratio).into())],
                ),
                msg(
                    "{{v2}} tickets come in a day and there is time for {{v1}}. The queue grows, ratings fall and people leave.",
                    &tickets,
                ),
                "team:hiring",
            )
            .shows(is("Support people"), text(helps))
            .shows(is("Agents needed"), text(load.need.ceil()))
            .shows(is("Products with wait > 2d"), waits);
            self.add(found, vec![f]);
        }
        self.growth(s, helps);
        let stale = stale_jobs(s).len() as f64;
        let old = s.jobs.iter().filter(|j| *s.day - *j.posted > 180.0).count();
        if stale > 0.0 || old >= 2 {
            let close = (stale > 0.0).then(|| {
                fix(
                    "close-stale-jobs",
                    numbered("Close the posts the plan doesn't need ({{n}})", stale),
                    is(
                        "These posts predate this quarter's plan or are no longer needed. Closing them removes outdated roles from the hiring pipeline without firing anyone.",
                    ),
                    is("Removes stale roles from the hiring pipeline"),
                    "team:hiring",
                )
                .act(json!({ "t": "closeStaleJobs" }))
            });
            let recent = |d: f64| *s.day - d <= 365.0;
            let hired = s.people.iter().filter(|p| recent(*p.hired)).count();
            let left = s.exits.iter().flatten().filter(|e| recent(*e.d)).count();
            let found = note(
                "hiring-pipeline",
                if old >= 2 { Warn } else { Info },
                is("Old job posts are still open"),
                msg(
                    "{{old}} posts have been open for over six months and {{stale}} no longer fit this quarter's plan. In the last year: {{hired}} hires, {{leavers}} leavers.",
                    &[
                        ("old", (old as f64).into()),
                        ("stale", stale.into()),
                        ("hired", (hired as f64).into()),
                        ("leavers", (left as f64).into()),
                    ],
                ),
                "team:hiring",
            )
            .shows(is("Open posts"), text(s.jobs.len() as f64))
            .shows(is("Candidates waiting"), text(s.inbound.len() as f64));
            self.add(found, close.into_iter().collect());
        }
        let staff = s.people.len() as f64 - 1.0;
        let hr = keeps(s);
        let yearly = |p: &Person| 1.0 - pow(1.0 - crate::careers::quit_chance(s, p, hr), 12.0);
        let at_risk = s.people.iter().filter(|p| !is_founder(p));
        let mut at_risk: Vec<_> = at_risk
            .map(|p| (p, yearly(p)))
            .filter(|x| x.1 >= 0.3)
            .collect();
        at_risk.sort_by(|a, b| b.1.total_cmp(&a.1));
        let going = at_risk.len() as f64;
        if going >= (staff * 0.15).ceil().clamp(2.0, 5.0) {
            let f = fix(
                "fix-retention",
                is("Talk to them first"),
                is("Team → People care lists what each of them is missing."),
                is("Protects team knowledge and avoids replacement costs"),
                "team:care",
            );
            let lines = at_risk.iter().take(4).map(|(p, risk)| {
                let risk = format!("{}%", text(percent(*risk)));
                (p.name.clone().into(), risk.into())
            });
            let found = note(
                "retention-risk",
                worst(going >= staff * 0.3),
                msg(
                    "People close to leaving: {{n}} of {{of}}",
                    &[("n", going.into()), ("of", staff.into())],
                ),
                is(
                    "Pay, promotions and morale are pushing them out. Replacing someone costs months of work and what they know.",
                ),
                "team:care",
            )
            .lists(lines);
            self.add(found, vec![f.next()]);
        }
        self.leadership(s, load);
    }
    /// Few people sell, though there is something to sell and room to sell it.
    fn growth(&mut self, s: &GameState, helps: f64) {
        let staff = s.people.len() as f64 - 1.0;
        let sell = sellers(s);
        if staff < 10.0 || !live(s).any(|p| !full(s, p)) || sell >= (staff * 0.1).max(2.0) {
            return;
        }
        let sales = live(s).fold(0.0, |a, p| a + *p.mrr).max(1.0);
        let found = note(
            "thin-growth",
            Info,
            msg(
                "Few people sell: {{g}} of {{n}}",
                &[("g", sell.into()), ("n", staff.into())],
            ),
            msg(
                "Products with room to grow need someone to find their customers. {{p}}% of your MRR is enterprise deals that fade unless somebody renews them.",
                &[("p", percent(deals(s) / sales).into())],
            ),
            "team:hiring",
        )
        .shows(is("Growth people"), text(sell))
        .shows(is("Support people"), text(helps));
        let more = fix(
            "rebuild-growth",
            is("Add sales and marketing people"),
            is("Move people who have spare time first, then hire."),
            is("Raises new-user acquisition and enterprise renewals"),
            "team:hiring",
        );
        self.add(found, vec![more.next()]);
    }
    /// How the company is run: its plans, what it delegates and who decides about the products.
    fn leadership(&mut self, s: &GameState, load: &Load) {
        let past = s.exec.iter().flat_map(|e| &e.hist).take(3);
        let past: Vec<_> = past.collect();
        let average = past.iter().fold(0.0, |a, h| a + *h.avg) / past.len().max(1) as f64;
        if past.len() >= 2 && average < 0.55 {
            let lines = past.iter().map(|h| {
                let score = format!("{}%", text(percent(*h.avg)));
                (h.q.clone().into(), score.into())
            });
            let found = note(
                "execution",
                Info,
                msg(
                    "Quarterly plan scores are weak ({{v0}}%)",
                    &[("v0", percent(average).into())],
                ),
                is(
                    "Fewer goals, chosen for what holds the company back today, get finished more often than long shots.",
                ),
                "company:lead",
            )
            .lists(lines);
            let fewer = fix(
                "reset-plan",
                is("Pick two or three goals next quarter"),
                is("Start with the problems marked critical here."),
                is("Makes executive effort visible and measurable"),
                "company:lead",
            );
            self.add(found, vec![fewer.next()]);
        }
        let given = delegated(s);
        let many = load.ratio > SUPPORT_OVER || people_in(s, |t| covers(t, "build")) >= 20.0;
        if given.len() >= 4 && many {
            let n = given.len() as f64;
            let found = note(
                "management-delegation",
                Info,
                numbered("Automatic rules decide a lot here ({{n}})", n),
                is(
                    "Hiring and team sizes follow the rules you delegated. If the mix of people looks wrong, check them before moving anyone by hand.",
                ),
                "team:teams",
            )
            .shows(is("Delegated controls"), list(given.into_iter().map(|d| is(d).into())));
            self.add(found, vec![]);
        }
        let staff = s.people.len() as f64 - 1.0;
        let someone = seat_holder(s, "product").is_some_and(|p| !is_founder(p));
        if staff >= 25.0 && live(s).next().is_some() && !someone {
            let found = note(
                "no-cpo",
                Info,
                is("No CPO owns the product portfolio"),
                is(
                    "With this many people and products, someone should decide full-time what to build next. Until then these problems land on your desk.",
                ),
                "company:lead",
            )
            .shows(is("Product seat"), is("Empty"));
            self.add(found, vec![]);
        }
    }

    fn services(&mut self, s: &mut GameState) {
        self.client_work(s);
        for at in 0..s.subs.as_ref().map_or(0, Vec::len) {
            let waiting = requests_to_answer(s, at);
            let Some(x) = s.subs.as_ref().map(|all| &all[at]) else {
                continue;
            };
            let go = format!("sub?sub={}", x.id);
            if !is_outsourcing(x) {
                let act = portfolio(s, x);
                if (*x.margin < -0.02 || *x.g < -0.05) && matches!(act, "sell" | "trim") {
                    let act = is(if act == "sell" { "sell" } else { "trim staff" });
                    let id = format!("subsidiary-{}", x.id);
                    let f = fix(
                        &id,
                        named("Decide {{name}}: sell or trim", &x.name),
                        msg(
                            "The portfolio review suggests: {{action}}.",
                            &[("action", act.into())],
                        ),
                        is("Stops value erosion and refocuses management"),
                        "company:subs",
                    );
                    let trim = suggested_trim(s, x);
                    let cut = [("n", trim.n.into()), ("cost", euros(trim.cost).into())];
                    let found = note(
                        id,
                        Warn,
                        named("{{name}} is losing money or shrinking", &x.name),
                        msg(
                            "Revenue is {{rev}} a year, margin {{margin}}%, growth {{g}}.",
                            &[
                                ("rev", euros(*x.rev).into()),
                                ("margin", percent(*x.margin).into()),
                                ("g", signed(*x.g).into()),
                            ],
                        ),
                        "company:subs",
                    )
                    .shows(is("Sale price"), money(sub_price(s, x)))
                    .shows(
                        is("Trim instead"),
                        msg("{{n}} people, {{cost}} severance", &cut),
                    );
                    self.add(found, vec![f]);
                }
                continue;
            }
            if !waiting.is_empty() && x.auto == Some(false) {
                let id = format!("arm-requests-{}", x.id);
                let f = fix(
                    &id,
                    is("Answer the requests"),
                    is("Sign them yourself, or let the company run its sales."),
                    is("Months of steady income"),
                    &go,
                );
                let lines = waiting.iter().take(4).map(|q| {
                    let line = [("n", q.seats.0.into()), ("v0", euros(*q.rate).into())];
                    let line = msg("{{n}} people, {{v0}} a day each", &line);
                    (q.client.clone().into(), line.into())
                });
                let found = note(
                    id,
                    Warn,
                    named("Clients are waiting for an answer from {{name}}", &x.name),
                    is("You have people who fit. Requests go to a competitor after three weeks."),
                    &go,
                )
                .lists(lines);
                self.add(found, vec![f]);
            }
            let (
                Bench {
                    billable,
                    idle,
                    cost,
                },
                age,
            ) = (bench(s, x), *s.day - *x.since);
            let billed = paid_time(x).unwrap_or(1.0);
            let v = services(s, x);
            let profit = v.revenue / v.months - v.usual_cost;
            if age > 90.0 && billable > 0.0 && billed < BILLED - 0.1 && idle > 0.0 {
                let id = format!("arm-bench-{}", x.id);
                let f = fix(
                    &id,
                    named("Fill the bench at {{name}}", &x.name),
                    is(
                        "A salesperson or a director in the company brings more requests; a lower price does too.",
                    ),
                    is("Turns waiting time into revenue"),
                    &go,
                );
                let known = paid_time(x).map_or(0.0, percent);
                let found = note(
                    id,
                    worst(billed < 0.4),
                    msg(
                        "{{name}} bills only {{p}}% of its time",
                        &[("name", x.name.clone().into()), ("p", known.into())],
                    ),
                    msg(
                        "Healthy services firms bill about 75%. People waiting for work cost {{v0}} a month: lower the price, sell more, or give them other work.",
                        &[("v0", euros(cost).into())],
                    ),
                    &go,
                )
                .shows(
                    is("On the bench"),
                    format!("{} / {}", text(idle), text(billable)),
                )
                .shows(is("Profit/mo"), money(profit));
                self.add(found, vec![f]);
            } else if age > 365.0 && profit < 0.0 {
                let found = note(
                    format!("arm-loss-{}", x.id),
                    Warn,
                    msg(
                        "{{name}} loses {{v0}} a month",
                        &[
                            ("name", x.name.clone().into()),
                            ("v0", euros(-profit).into()),
                        ],
                    ),
                    is(
                        "Its people are busy, so the price or the cost is wrong: charge more, or send people whose level matches what clients ask for.",
                    ),
                    &go,
                )
                .shows(is("Revenue (12m)"), money(v.revenue))
                .shows(is("Cost/mo"), money(v.usual_cost));
                self.add(found, vec![]);
            }
            if billable >= 6.0 && !has_director(s, x) {
                let found = note(
                    format!("arm-director-{}", x.id),
                    Info,
                    named("Nobody runs {{name}}", &x.name),
                    is("A managing director spends half their time finding clients."),
                    &go,
                )
                .shows(is("People"), text(staff_of(s, x)));
                let name = fix(
                    &format!("arm-director-{}", x.id),
                    is("Name a managing director"),
                    is("Pick someone who leads and sells well."),
                    is("More requests from clients"),
                    &go,
                );
                self.add(found, vec![name.next()]);
            }
            let several = x.deals.as_ref().is_some_and(|d| d.len() > 1);
            let top = best_client(s, x).filter(|c| c.2 > 0.5);
            if let Some((client, paid, share)) = top.filter(|_| age > 365.0 && several) {
                let found = note(
                    format!("arm-client-{}", x.id),
                    Info,
                    named("{{name}} depends on one client", &x.name),
                    msg(
                        "{{client}} pays {{p}}% of its revenue. If they leave, so does most of the income.",
                        &[
                            ("client", client.as_str().into()),
                            ("p", percent(share).into()),
                        ],
                    ),
                    &go,
                )
                .shows(client, money(paid));
                self.add(found, vec![]);
            }
        }
    }
    fn client_work(&mut self, s: &GameState) {
        let n = people_in(s, own_client_team);
        let log = s.subs.iter().flatten().filter(|x| is_outsourcing(x));
        let arms = log.fold(0.0, |a, x| {
            let recent = x.rev_log.iter().flatten();
            let recent = recent.filter(|e| *e.d > *s.day - 365.0);
            a + recent.fold(0.0, |b, e| b + *e.amt)
        });
        let year = last(s, 12, 0).iter();
        let year = year.fold(0.0, |a, m| a + part(&m.books.rev, "Client work|"));
        let earned = (year - arms).max(0.0);
        let teams = s.teams.iter().filter(|t| own_client_team(t));
        let cost = teams.fold(0.0, |a, t| {
            let staff = t.members.iter().filter_map(|id| person(s, id));
            let staff = staff.filter(|p| !is_founder(p));
            a + staff.fold(0.0, |b, p| b + *p.salary * (1.0 + employer_security(s, p)))
        }) * 12.0;
        let small = earned < operating_revenue(s).max(1.0) * 0.5;
        if n >= 3.0 && cost > 0.0 && earned < cost * 1.15 && small {
            let f = fix(
                "fix-client-work",
                is("Found an outsourcing company with this team"),
                is(
                    "It can rent people to clients by the day for months at a time, which fills the gaps. Or move them to your products.",
                ),
                is("Steady income instead of one job at a time"),
                "work:delivery",
            );
            let found = note(
                "client-work-return",
                Warn,
                is("Client work doesn't pay for its people"),
                msg(
                    "{{n}} people brought in {{v0}} in a year and cost about {{v1}}. Short jobs leave gaps between them.",
                    &[
                        ("n", n.into()),
                        ("v0", euros(earned).into()),
                        ("v1", euros(cost).into()),
                    ],
                ),
                "work",
            )
            .shows(is("Client revenue (12m)"), money(earned))
            .shows(is("Direct cost (12m)"), money(cost));
            self.add(found, vec![f]);
        }
    }
}

/// How a product stands in its market.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Row<'a> {
    id: &'a str,
    users: f64,
    /// everyone who would use it at your share of the market
    ceiling: f64,
    at_ceiling: bool,
    mrr: f64,
    /// how much its users grew in 13 weeks
    #[serde(rename = "growth13")]
    growth: Option<f64>,
    marketing: f64,
    sales: f64,
    rating: f64,
}
/// How a category stands: the whole market and your products in it.
#[derive(Serialize)]
pub struct Category {
    cat: &'static str,
    market: f64,
    share: f64,
    users: f64,
    ceiling: f64,
    headroom: f64,
    mrr: f64,
    saturation: f64,
}
/// The company in numbers.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Metrics {
    cash: f64,
    /// null when cash isn't shrinking
    runway: f64,
    mrr: f64,
    /// from enterprise deals
    deals: f64,
    /// sales of the last year, and what was sold once
    operating: f64,
    one_off: f64,
    heads: f64,
    rank: f64,
}
pub fn portfolio_rows(s: &GameState) -> Vec<Row<'_>> {
    let mut rows: Vec<&Product> = live(s).collect();
    rows.sort_by(|a, b| round(*b.mrr).total_cmp(&round(*a.mrr)));
    let row = |p: &'_ &Product| {
        let then = week_ago(p, 13).filter(|h| *h.users != 0.0);
        (then.map(|h| *p.users / *h.users - 1.0), full(s, p))
    };
    let all = rows.into_iter().map(|p| {
        let (growth, at_ceiling) = row(&p);
        Row {
            id: &p.id,
            users: round(*p.users),
            ceiling: round(p.market_size(s)),
            at_ceiling,
            mrr: round(*p.mrr),
            growth,
            marketing: *p.gtm.marketing,
            sales: *p.gtm.sales,
            rating: *p.rating,
        }
    });
    all.collect()
}
pub fn category_rows(s: &GameState) -> Vec<Category> {
    let mut seen: Vec<&str> = Vec::new();
    for p in live(s) {
        if !seen.contains(&p.cat.as_str()) {
            seen.push(&p.cat);
        }
    }
    let sum =
        |all: &[&Product], what: &dyn Fn(&Product) -> f64| all.iter().fold(0.0, |a, p| a + what(p));
    let row = |id: &str| {
        let c = category(id);
        let ours = s.products.iter();
        let ours: Vec<&Product> = ours.filter(|p| p.cat == id && p.stage != "dev").collect();
        let pulls = pulls(s, c);
        let mine = |x: &&(String, f64)| ours.iter().any(|p| p.id == x.0);
        let total = pulls.iter().fold(0.0, |a, x| a + x.1);
        let share = pulls.iter().filter(mine).fold(0.0, |a, x| a + x.1);
        let ceiling = sum(&ours, &|p| p.market_size(s));
        let users = sum(&ours, &|p| *p.users);
        Category {
            cat: &c.id,
            market: c.size * hype(s, c),
            share: share / if total == 0.0 { 1.0 } else { total },
            users: round(users),
            ceiling: round(ceiling),
            headroom: round(ceiling - users),
            mrr: round(sum(&ours, &|p| *p.mrr)),
            saturation: if ceiling > 0.0 { users / ceiling } else { 0.0 },
        }
    };
    seen.into_iter().map(row).collect()
}
pub fn metrics(s: &GameState) -> Metrics {
    let bought = s.subs.iter().flatten().filter(|x| !is_outsourcing(x));
    let year = last(s, 12, 0).iter();
    let rows = ranking(s);
    let me = rows.iter().find(|x| x.me);
    Metrics {
        cash: s.funds(),
        runway: pace(s, 0.0).months,
        mrr: live(s).fold(0.0, |a, p| a + *p.mrr),
        deals: deals(s),
        operating: operating_revenue(s),
        one_off: year.fold(0.0, |a, m| a + sold_assets(m)),
        heads: bought.fold(s.people.len() as f64, |a, x| a + *x.heads),
        rank: me.map_or(0.0, |x| x.rank),
    }
}

/// [#351] Whether a fix isn't needed any more, however it was solved.
pub fn done(s: &mut GameState, id: &str) -> bool {
    let product = |pre: &str| {
        let id = id.strip_prefix(pre)?;
        Some(s.products.iter().find(|p| p.id == id))
    };
    let share = |p: &Product, of: f64| {
        let all = *p.priorities.debt + *p.priorities.bugs + *p.priorities.features;
        of / all.max(0.01)
    };
    let gone = |p: Option<&Product>, ok: &dyn Fn(&Product) -> bool| p.is_none_or(ok);
    if let Some(p) = product("industry-") {
        return gone(p, &|p| p.industry.as_ref().is_none_or(String::is_empty));
    }
    if let Some(p) = product("ad-rate-") {
        return gone(p, &|p| (*p.price - p.best_ads()).abs() < 0.005);
    }
    if let Some(p) = product("raise-price-") {
        return gone(p, &|p| !low_price(p));
    }
    if let Some(p) = product("pay-debt-") {
        return gone(p, &|p| !deep_debt(p) || share(p, *p.priorities.debt) >= 0.3);
    }
    if let Some(p) = product("fix-bugs-") {
        return gone(p, &|p| !buggy(p) || share(p, *p.priorities.bugs) >= 0.55);
    }
    if let Some(p) = product("ease-build-") {
        return gone(p, &|p| {
            !full(s, p) || p.frozen.is_some() || build_focus(p) <= 0.5
        });
    }
    let sub = |pre: &str| {
        let id = id.strip_prefix(pre)?;
        Some(s.subs.iter().flatten().position(|x| x.id == id))
    };
    let the = |at: usize| &s.subs.as_ref().expect("a company you own")[at];
    if let Some(at) = sub("subsidiary-") {
        return at.is_none_or(|at| !matches!(portfolio(s, the(at)), "sell" | "trim"));
    }
    if let Some(at) = sub("arm-bench-") {
        return at.is_none_or(|at| {
            paid_time(the(at)).unwrap_or(1.0) >= BILLED - 0.1 || bench(s, the(at)).idle == 0.0
        });
    }
    if let Some(at) = sub("arm-director-") {
        return at.is_none_or(|at| has_director(s, the(at)));
    }
    if let Some(at) = sub("arm-requests-") {
        return at.is_none_or(|at| requests_to_answer(s, at).is_empty());
    }
    match id {
        "track-operating-revenue" => true,
        "stop-cash-drain" => pace(s, 0.0).months >= SAFE_MONTHS,
        "chase-invoices" => overdue(s) < burn(s) * 0.5,
        "earn-something" => !s.contracts.is_empty() || live(s).next().is_some(),
        "close-support-posts" => !s.jobs.iter().any(|j| j.role == "support"),
        "close-stale-jobs" => stale_jobs(s).is_empty(),
        "assign-marketing" => unsold(s).is_empty(),
        "rebalance-support" => Needs::new(s).support_load(s).ratio <= SUPPORT_OVER,
        "add-support" => {
            Needs::new(s).support_load(s).ratio >= SUPPORT_SHORT
                || s.jobs.iter().any(|j| j.role == "support")
        }
        "watch-servers" => !live(s).any(unwatched),
        "secure-products" => !live(s).any(insecure),
        "pause-feature-work" => {
            !live(s).any(|p| full(s, p) && p.frozen.is_none() && build_focus(p) > 0.5)
        }
        "fix-client-work" => {
            let busy = |t: &Team| own_client_team(t) && !t.members.is_empty();
            !s.teams.iter().any(busy)
        }
        "fund-new-products" => s.products.iter().any(|p| p.stage == "dev"),
        _ => false,
    }
}

/// [#351] The seat that carries out one of the advisor's fixes.
pub fn seat(s: &GameState, id: &str) -> &'static str {
    let starts = |all: &[&str]| all.iter().any(|x| id.starts_with(x));
    let seat = if starts(&["chase", "stop", "earn", "deploy"]) {
        "finance"
    } else if starts(&[
        "fix-bugs",
        "pay-debt",
        "ease-build",
        "watch",
        "secure",
        "pause",
    ]) {
        "eng"
    } else if starts(&[
        "close",
        "rebalance",
        "add-support",
        "rebuild",
        "fix-retention",
    ]) {
        "people"
    } else if starts(&["subsidiary", "arm", "fix-client"]) {
        "coo"
    } else {
        "product"
    };
    match seat_holder(s, seat) {
        Some(p) if !is_founder(p) => seat,
        _ => "cso",
    }
}
