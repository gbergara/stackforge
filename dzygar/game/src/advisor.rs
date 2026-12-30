//! What the company advisor finds that a quarter's plan should deal with (`advisorReport` in
//! `src/engine/advisor.ts`). Strengths, side notes and advice for later are only shown, so they aren't worked out here.
use std::collections::HashSet;

use serde_json::json;

use crate::actions::{services, stale_jobs};
use crate::crew::is_founder;
use crate::cuts::step;
use crate::feed::msg;
use crate::hr::keeps;
use crate::js::{euros, fixed, pow, round};
use crate::json::{Json, Map, Num};
use crate::market::needs_servers;
use crate::needs::{Load, Needs};
use crate::outsourcing::{employer_security, is_outsourcing};
use crate::privacy::security;
use crate::reliability::coverage;
use crate::runway::{EASY_MONTHS, SAFE_MONTHS, burn, pace};
use crate::split::{covers, duties};
use crate::staff::seat_holder;
use crate::staffing::{can_send, paid_time, task_of};
use crate::state::{FeedMessage, GameState, MonthClose, Person, Product, Step, Sub, Team};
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

#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Severity {
    Critical,
    Warn,
    Info,
}
use Severity::{Critical, Info, Warn};
/// The part of the company a finding is about.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Area {
    #[default]
    Money,
    Products,
    Tech,
    People,
    Services,
}

#[derive(Clone)]
pub struct Finding {
    pub id: String,
    pub area: Area,
    pub severity: Severity,
}
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum When {
    Now,
    Next,
}
/// Something to do about a finding.
#[derive(Clone)]
struct Fix {
    id: String,
    when: When,
    title: FeedMessage,
    detail: FeedMessage,
    effect: FeedMessage,
    /// screen and tab
    go: String,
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
        act: None,
        solves: String::new(),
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
}
fn is(key: &str) -> FeedMessage {
    msg(key, &[])
}
fn named(key: &str, name: &str) -> FeedMessage {
    msg(key, &[("name", name.into())])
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
/// The people an outsourcing company could bill for, and those of them waiting for work.
fn bench(s: &GameState, x: &Sub) -> (f64, f64) {
    let deals = s.subs.iter().flatten();
    let deals = deals.flat_map(|x| x.deals.iter().flatten());
    let placed: HashSet<&String> = deals.flat_map(|a| &a.people).collect();
    let (mut billable, mut idle) = (0.0, 0.0);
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
            }
        }
    }
    (billable, idle)
}
/// Whether its managing director is still in the company.
fn has_director(s: &GameState, x: &Sub) -> bool {
    let mut teams = s.teams.iter().filter(|t| t.sub.as_ref() == Some(&x.id));
    x.md.as_ref().is_some_and(|md| {
        !md.is_empty() && teams.any(|t| t.members.contains(md)) && person(s, md).is_some()
    })
}
fn requests_to_answer(s: &mut GameState, at: usize) -> bool {
    let asked = s.subs.as_ref().and_then(|all| all[at].requests.clone());
    let mut asked = asked.into_iter().flatten();
    asked.any(|q| can_send(s, at, &q.role, *q.need))
}

impl Report {
    fn add(&mut self, id: impl Into<String>, severity: Severity, fixes: Vec<Fix>) {
        let id = id.into();
        for f in fixes {
            if !self.fixes.iter().any(|x| x.id == f.id) {
                self.fixes.push(Fix {
                    solves: id.clone(),
                    ..f
                });
            }
        }
        let area = self.area;
        self.findings.push(Finding { id, area, severity });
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
        self.findings.iter().filter(|f| f.severity != Info)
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
            self.add("runway", worst(months < SAFE_MONTHS), vec![get]);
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
            self.add("no-income", Warn, vec![earn]);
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
            self.add("overdue-invoices", worst(late > costs * 2.0), vec![chase]);
        }
        let year = last(s, 12, 0);
        let reported = year.iter().fold(0.0, |a, m| a + *m.rev);
        let once = year.iter().fold(0.0, |a, m| a + sold_assets(m));
        if once > (reported * 0.05).max(500_000.0) {
            self.add("one-off-cliff", worst(once > reported * 0.25), vec![]);
        }
        let organic = |m: &[MonthClose]| m.iter().fold(0.0, |a, m| a + *m.rev - sold_assets(m));
        let (now, before) = (organic(last(s, 6, 0)), organic(last(s, 12, 6)));
        if s.monthly.len() >= 12 && before > 0.0 && now / before - 1.0 < 0.05 {
            let falling = now / before - 1.0 < -0.1;
            self.add("organic-stall", worst(falling), vec![]);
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
            self.add("portfolio-ceiling", worst(share >= 0.5), vec![]);
        }
        let mut open = Vec::new();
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
            if value > 1.0 / 0.95 {
                continue;
            }
            let share = ind.map_or(0.01, |i| i.share);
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
            open.push(f.act(json!({ "t": "industry", "id": p.id, "industry": "" })));
        }
        if !open.is_empty() {
            self.add("industry-locks", Warn, open);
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
            self.add("no-marketing", Warn, vec![f]);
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
            let f = f.act(json!({ "t": "price", "id": p.id, "price": Num(best) }));
            self.add(format!("ad-rate-{}", p.id), Info, vec![f]);
        }
        let coming = s.products.iter().any(|p| p.stage != "live");
        if rows.len() >= 2 && !coming && (share >= 0.3 || rows.len() >= 6) {
            self.add("no-new-product", Warn, vec![]);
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
            let severity = worst(*p.rating_now < 3.0);
            self.add(format!("bugs-{}", p.id), severity, vec![f.act(act)]);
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
            self.add(
                format!("debt-{}", p.id),
                worst(*p.debt >= 75.0),
                vec![f.act(act)],
            );
        }
        if live(s).any(unwatched) {
            let f = fix(
                "watch-servers",
                is("Cover operations"),
                is("Give a team the operations duty for them, or hire an ops engineer."),
                is("Outages end in minutes, not hours"),
                "team:teams",
            );
            self.add("servers-unwatched", Warn, vec![f]);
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
            self.add("weak-security", worst(many), vec![f.next()]);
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
                f.act(json!({ "t": "prodFocus", "id": p.id, "duty": "build", "v": 0.5 }))
            });
            self.add("build-overcapacity", Warn, fixes.collect());
        }
    }

    fn people(&mut self, s: &GameState, load: &Load) {
        let helps = people_in(s, |t| duties(t).iter().any(|d| d == "support"));
        let posts = || s.jobs.iter().filter(|j| j.role == "support");
        let (over, any) = (load.ratio > SUPPORT_OVER, posts().next().is_some());
        let sells = live(s).next().is_some();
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
            let severity = if helps >= 5.0 { Warn } else { Info };
            self.add("support-overcapacity", severity, fixes);
        } else if load.demand >= 5.0 && load.ratio < SUPPORT_SHORT {
            let f = fix(
                "add-support",
                is("Hire for support, or give a team the support duty"),
                is("The cheapest way to keep the users you already have."),
                is("Fewer people leave over slow answers"),
                "team:hiring",
            );
            self.add("support-short", worst(load.ratio < 0.5), vec![f]);
        }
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
            let severity = if old >= 2 { Warn } else { Info };
            self.add("hiring-pipeline", severity, close.into_iter().collect());
        }
        let staff = s.people.len() as f64 - 1.0;
        let hr = keeps(s);
        let yearly = |p: &Person| 1.0 - pow(1.0 - crate::careers::quit_chance(s, p, hr), 12.0);
        let going = s.people.iter().filter(|p| !is_founder(p));
        let going = going.filter(|p| yearly(p) >= 0.3).count() as f64;
        if going >= (staff * 0.15).ceil().clamp(2.0, 5.0) {
            let f = fix(
                "fix-retention",
                is("Talk to them first"),
                is("Team → People care lists what each of them is missing."),
                is("Protects team knowledge and avoids replacement costs"),
                "team:care",
            );
            self.add(
                "retention-risk",
                worst(going >= staff * 0.3),
                vec![f.next()],
            );
        }
    }

    fn services(&mut self, s: &mut GameState) {
        self.client_work(s);
        for at in 0..s.subs.as_ref().map_or(0, Vec::len) {
            let answers = requests_to_answer(s, at);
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
                    self.add(id, Warn, vec![f]);
                }
                continue;
            }
            if answers && x.auto == Some(false) {
                let id = format!("arm-requests-{}", x.id);
                let f = fix(
                    &id,
                    is("Answer the requests"),
                    is("Sign them yourself, or let the company run its sales."),
                    is("Months of steady income"),
                    &go,
                );
                self.add(id, Warn, vec![f]);
            }
            let ((billable, idle), age) = (bench(s, x), *s.day - *x.since);
            let billed = paid_time(x).unwrap_or(1.0);
            let v = services(s, x);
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
                self.add(id, worst(billed < 0.4), vec![f]);
            } else if age > 365.0 && v.revenue / v.months - v.usual_cost < 0.0 {
                self.add(format!("arm-loss-{}", x.id), Warn, vec![]);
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
            self.add("client-work-return", Warn, vec![f]);
        }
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
            paid_time(the(at)).unwrap_or(1.0) >= BILLED - 0.1 || bench(s, the(at)).1 == 0.0
        });
    }
    if let Some(at) = sub("arm-director-") {
        return at.is_none_or(|at| has_director(s, the(at)));
    }
    if let Some(at) = sub("arm-requests-") {
        return at.is_none_or(|at| !requests_to_answer(s, at));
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
