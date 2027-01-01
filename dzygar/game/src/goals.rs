//! The goals each chief brings to the quarterly meeting, and how far each one got.
use std::collections::HashSet;

use serde_json::json;

use crate::advisor::{Report, operating_revenue};
use crate::closing::{before_tax, recurring};
use crate::crew::{department, is_c_level, is_founder};
use crate::feed::{FeedText, Value, msg};
use crate::funding::{advice, next_round};
use crate::hr::legal;
use crate::js::{euros, euros_cents, fixed, grouped, ln, round, text};
use crate::json::{Json, Num};
use crate::needs::{Demand, demand, pooled};
use crate::office_advice::{Desks, total};
use crate::planning::solves;
use crate::plans::{at_risk, plan_for, post, step_done};
use crate::pricing::{per_customer, prices_owner, raises};
use crate::privacy::security;
use crate::rivals::{best_opening, leader_skill};
use crate::rng::hash_gauss;
use crate::staff::{my_seat, seat_holder, seat_name, seat_title};
use crate::state::{FeedMessage, GameState, Okr, Person, Product, Step};
use crate::strategist::strategist;
use crate::strategy::{ceo, least_covered, months_left, per_head, quarter, top, used};
use crate::world::{STAGES, big_money, company_size};

/// Domains a hired CEO speaks for while nobody holds them.
const DOMAINS: [&str; 8] = [
    "eng",
    "marketing",
    "finance",
    "sales",
    "people",
    "legal",
    "product",
    "security",
];

fn is(key: &str) -> FeedMessage {
    msg(key, &[])
}
fn one(key: &str, v0: impl Into<Value>) -> FeedMessage {
    msg(key, &[("v0", v0.into())])
}
fn two(key: &str, v0: impl Into<Value>, v1: impl Into<Value>) -> FeedMessage {
    msg(key, &[("v0", v0.into()), ("v1", v1.into())])
}
fn plural(n: f64) -> &'static str {
    if n == 1.0 { "" } else { "s" }
}

/// Staff paid under 92% of their local market.
pub fn underpaid(s: &GameState) -> impl Iterator<Item = &Person> {
    let staff = s.people.iter().filter(|p| !is_founder(p));
    staff.filter(|p| *p.salary < s.local_market(p, *p.level) * 0.92)
}
/// Staff whose signed clauses don't match the current template yet.
pub fn contracts_to_update(s: &GameState) -> f64 {
    let Some(now) = &s.job_clauses else {
        return 0.0;
    };
    let old = |p: &&Person| {
        if is_founder(p) || p.notice.is_some_and(|d| *d != 0.0) {
            return false;
        }
        let signed = p.clauses.clone().unwrap_or_default();
        let invoices = matches!(p.eng.as_deref(), Some("contractor" | "freelance"));
        let rival = if invoices { 0.0 } else { *now.nc };
        *signed.nc != rival || signed.ip != now.ip || signed.conf != now.conf
    };
    s.people.iter().filter(old).count() as f64
}
/// Closed months in profit, counting back from the last, up to three.
pub fn good_months(s: &GameState) -> f64 {
    let last = s.monthly.iter().rev().take(3);
    last.take_while(|m| before_tax(m) > 0.0).count() as f64
}
/// Security of the least secure product, in %.
pub fn least_secure(s: &GameState) -> f64 {
    let least = used(s).map(security).reduce(f64::min);
    round(least.unwrap_or(1.0) * 100.0)
}
pub fn ideas_tested(s: &GameState) -> f64 {
    let all = s.products.iter().flat_map(|p| &p.features);
    all.filter(|f| f.seen.is_some()).count() as f64
}
/// Product managers doing discovery, without the chief.
pub fn product_managers(s: &GameState) -> f64 {
    let all = s.people.iter().filter(|p| p.role == "pm" && !is_c_level(p));
    all.count() as f64
}
/// Companies you bought and still own.
fn bought(s: &GameState) -> f64 {
    let all = s.subs.iter().flatten();
    all.filter(|x| !crate::outsourcing::is_outsourcing(x))
        .count() as f64
}
fn shipped(p: &Product) -> f64 {
    p.features.iter().filter(|f| f.status == "done").count() as f64
}
fn morale(s: &GameState) -> f64 {
    let sum = s.people.iter().fold(0.0, |a, p| a + *p.morale);
    sum / s.people.len().max(1) as f64
}

/// What a goal measures now.
pub fn measure(s: &mut GameState, o: &Okr) -> f64 {
    if o.kind == "advisor" {
        let steps = o.steps.iter().flatten();
        return steps.filter(|st| step_done(s, st)).count() as f64;
    }
    let s = &*s;
    let p = o.pid.as_ref();
    let p = p.and_then(|id| s.products.iter().find(|p| p.id == *id));
    let of = |f: fn(&Product) -> f64| p.map_or(0.0, f);
    let since = o.start.map_or(*s.day, |d| d.0);
    let jobs = || s.gig_hist.iter().filter(|g| *g.day >= since);
    let yes = |ok: bool| f64::from(ok);
    match o.kind.as_str() {
        "users" => of(|p| *p.users),
        "bugs" => of(|p| *p.bugs),
        "rating" => of(|p| *p.rating),
        "features" => of(shipped),
        "cover" => least_covered(s),
        "rev" if o.rev_basis.as_deref() == Some("operating") => operating_revenue(s),
        "rev" => crate::world::my_revenue(s).0,
        "mrr" => recurring(s),
        "arpu" => per_customer(s),
        "runway" => months_left(s),
        "profit" => good_months(s),
        "heads" => company_size(s).heads,
        "rpe" => {
            let now = company_size(s);
            now.revenue / now.heads.max(1.0)
        }
        "morale" => morale(s),
        "clientRev" => {
            let staffed = s.subs.iter().flatten().fold(0.0, |a, x| {
                let log = x.staff_log.iter().flatten().filter(|e| *e.d >= since);
                a + log.fold(0.0, |b, e| b + *e.amt)
            });
            jobs().fold(0.0, |a, g| a + *g.pay) + staffed
        }
        "gigs" => jobs().count() as f64,
        "enter" => yes(s.products.iter().any(|p| Some(&p.cat) == o.cat.as_ref())),
        "acquire" => bought(s),
        "raise" => {
            let mut all = s.rounds.iter().flatten();
            yes(all.any(|r| Some(&r.k) == o.cat.as_ref()))
        }
        "pms" => product_managers(s),
        "tested" => ideas_tested(s),
        "security" => least_secure(s),
        "legalCov" => round(legal(s) * 100.0),
        "contractors" => at_risk(s).count() as f64,
        "contracts" => contracts_to_update(s),
        "launch" => yes(p.or(s.products.first()).is_some_and(|p| p.stage == "live")),
        "pay" => underpaid(s).count() as f64,
        "desks" => total(s),
        _ => 0.0,
    }
}
/// How much of the way a goal got, from 0 to 1 (Google's OKR grade).
pub fn score(o: &Okr, now: f64) -> f64 {
    let dir = *o.dir;
    let span = (*o.target - *o.base) * dir;
    if span <= 0.0 {
        return f64::from(now * dir >= *o.target * dir);
    }
    (((now - *o.base) * dir) / span).clamp(0.0, 1.0)
}
/// How a goal's number is shown.
pub fn shown(o: &Okr, v: f64) -> FeedText {
    let either = |yes: &str, no: &str, ok| is(if ok { yes } else { no }).into();
    match o.kind.as_str() {
        "advisor" => text(round(v)).into(),
        "raise" => either("raised", "not yet", v >= 1.0),
        "rev" | "mrr" | "clientRev" | "rpe" => big_money(v).into(),
        "arpu" => euros_cents(v).into(),
        "cover" => format!("{}%", text(round(v * 100.0))).into(),
        "legalCov" | "security" => format!("{}%", text(round(v))).into(),
        "runway" if v >= 99.0 => "∞".into(),
        "runway" => msg("{{n}} mo", &[("n", fixed(v, 1).into())]).into(),
        "rating" => fixed(v, 1).into(),
        "enter" | "launch" => either("yes", "no", v != 0.0),
        _ => grouped(round(v)).into(),
    }
}

/// A goal; the meeting adds who brings it and its steps.
fn goal(kind: &str, base: f64, target: f64, title: FeedMessage, why: FeedMessage) -> Okr {
    Okr {
        kind: kind.to_owned(),
        base: Num(base),
        target: Num(target),
        dir: Num(1.0),
        title: title.into(),
        why: why.into(),
        ..Okr::default()
    }
}
impl Okr {
    fn down(self) -> Self {
        Self {
            dir: Num(-1.0),
            ..self
        }
    }
    fn on(self, p: &Product) -> Self {
        Self {
            pid: Some(p.id.clone()),
            ..self
        }
    }
    fn about(self, what: &str) -> Self {
        Self {
            cat: Some(what.to_owned()),
            ..self
        }
    }
    fn first(self, l: FeedMessage, act: Json) -> Self {
        Self {
            act: Some(act),
            act_l: Some(l.into()),
            ..self
        }
    }
    fn hire(self, s: &GameState, role: &str, l: &str) -> Self {
        self.first(is(l), post(s, role, "auto::0"))
    }
}
/// [#327] The CEO's revenue goal from today's operating revenue: +15%, never less than €20k.
pub fn revenue(s: &GameState) -> Okr {
    let base = operating_revenue(s);
    let target = (base * 1.15).max(base + 20_000.0);
    let next: Value = match STAGES.get(company_size(s).stage + 1) {
        Some((l, _)) => msg(" Next stage: {{l}}.", &[("l", is(l).into())]).into(),
        None => "".into(),
    };
    let why = two(
        "Starting from {{v0}} a year in operating revenue (last 12 months, excluding one-off asset sales).{{v1}} +15% in a quarter is a stretch; 0.7 is a good result.",
        big_money(base),
        next,
    );
    let title = one("Grow operating revenue to {{v0}} a year", big_money(target));
    Okr {
        rev_basis: Some("operating".into()),
        ..goal("rev", base, target, title, why)
    }
}

/// The numbers every chief looks at.
struct Meeting<'a> {
    s: &'a GameState,
    demand: Demand,
    heads: f64,
    /// revenue a head, and a good company's
    each: f64,
    good: f64,
    low: f64,
    run: f64,
    out: Vec<Okr>,
}
impl Meeting<'_> {
    fn live(&self) -> bool {
        used(self.s).next().is_some()
    }
    fn most_used(&self) -> Option<&Product> {
        top(used(self.s), |p| *p.users)
    }
    fn add(&mut self, o: Okr) {
        self.out.push(o);
    }
    fn speak(&mut self, domain: &str) {
        match domain {
            "ceo" => self.add(revenue(self.s)),
            "eng" | "ops" | "qa" => self.engineering(),
            "marketing" => self.marketing(),
            "finance" => self.finance(),
            "sales" => {
                let last = self.s.gig_hist.iter();
                let last = last.filter(|g| *self.s.day - *g.day < 91.0);
                let last = last.fold(0.0, |a, g| a + *g.pay);
                let target = (last * 1.3).max(15_000.0);
                self.add(goal(
                    "clientRev",
                    0.0,
                    target,
                    one("Win {{v0}} of client work this quarter", big_money(target)),
                    one(
                        "Last quarter: {{v0}}. Bigger clients and better-negotiated deals.",
                        big_money(last),
                    ),
                ));
            }
            "people" => self.people(),
            "legal" => self.legal(),
            "coo" => self.operations(),
            "security" => self.security(),
            "product" => self.product(),
            "support" | "design" => {
                let Some(p) = self.most_used() else { return };
                let better = (*p.rating + 0.2).min(5.0);
                let title = msg(
                    "{{name}} rated {{v1}}★",
                    &[
                        ("name", p.name.clone().into()),
                        ("v1", fixed(better, 1).into()),
                    ],
                );
                let why = one(
                    "Now {{v0}}★. Faster answers and a better experience lift reviews.",
                    fixed(*p.rating, 1),
                );
                let o = goal("rating", *p.rating, better, title, why).on(p);
                self.add(o);
            }
            _ => {}
        }
    }
    fn cover(&mut self, why: &str) {
        let title = is("On-call coverage of 70% on every live product");
        let why = one(why, round(self.low * 100.0));
        let o = goal("cover", self.low, 0.7, title, why);
        self.add(o.hire(self.s, "ops", "Post a job: ops engineer"));
    }
    fn engineering(&mut self) {
        let s = self.s;
        let buggy = top(used(s), |p| *p.bugs).filter(|p| *p.bugs > 8.0);
        if let Some(p) = buggy {
            let fewer = round(*p.bugs * 0.4);
            let title = msg(
                "Cut open bugs on {{name}} from {{v1}} to {{v2}}",
                &[
                    ("name", p.name.clone().into()),
                    ("v1", round(*p.bugs).into()),
                    ("v2", fewer.into()),
                ],
            );
            let why = is(
                "Bugs pull ratings down and drive users away. Raise bug priority for the quarter.",
            );
            let act =
                json!({ "t": "priorities", "id": p.id, "bugs": 0.6, "features": 0.3, "debt": 0.1 });
            let l = one("Set {{v0}} to bugs first", p.name.clone());
            let o = goal("bugs", *p.bugs, fewer, title, why).on(p).down();
            self.add(o.first(l, act));
        }
        if self.live() && self.low < 0.7 {
            self.cover("The weakest product is covered {{v0}}%: outages last longer and cost users and SLA credits.");
        }
        let best = top(used(s), |p| *p.users).filter(|p| *p.rating < 5.0);
        if let Some(p) = best.filter(|_| buggy.is_none()) {
            let better = (*p.rating + 0.2).min(5.0);
            let title = msg(
                "Lift {{name}}'s rating from {{v0}} to {{v1}}",
                &[
                    ("name", p.name.clone().into()),
                    ("v0", fixed(*p.rating, 1).into()),
                    ("v1", fixed(better, 1).into()),
                ],
            );
            let why = msg(
                "Ship {{name}}'s most-voted features; quality wins users.",
                &[("name", p.name.clone().into())],
            );
            self.add(goal("rating", *p.rating, better, title, why).on(p));
        }
    }
    fn marketing(&mut self) {
        let s = self.s;
        if let Some(p) = top(used(s), |p| *p.users) {
            let more = round((*p.users * 1.25).max(100.0));
            let title = msg(
                "Grow {{name}} from {{v1}} to {{v2}} users",
                &[
                    ("name", p.name.clone().into()),
                    ("v1", grouped(round(*p.users)).into()),
                    ("v2", grouped(more).into()),
                ],
            );
            let why = is("+25% in a quarter: more campaigns and a marketing budget behind it.");
            self.add(goal("users", *p.users, more, title, why).on(p));
        }
        if let Some(x) = best_opening(s) {
            let title = one("Enter {{v0}}", x.cat.l.to_lowercase());
            let why = two(
                "Market research ranks it the best opening: ≈{{v0}}/month for a good product, momentum ×{{v1}}. Start building one (Products → New product).",
                euros(round(x.rev)),
                fixed(x.momentum, 2),
            );
            self.add(goal("enter", 0.0, 1.0, title, why).about(&x.cat.id));
        }
    }
    fn finance(&mut self) {
        let (s, now) = (self.s, recurring(self.s));
        // [M120] the next funding round: raise it when advised, or grow into it when it's within reach
        if let Some((r, a)) = next_round(s).zip(advice(s)) {
            if a.raise {
                let title = msg("Raise the {{l}}", &[("l", r.l.into())]);
                self.add(goal("raise", 0.0, 1.0, title, a.text).about(r.k));
            } else if r.k != "angel" && now < r.asks && r.asks / now.max(1.0) <= 2.5 {
                let title = msg(
                    "Recurring revenue to {{v0}}/month ({{l}})",
                    &[("v0", big_money(r.asks).into()), ("l", r.l.into())],
                );
                let why = msg(
                    "{{text}} That's what investors ask for the {{l}}.",
                    &[("text", a.text.into()), ("l", r.l.into())],
                );
                self.add(goal("mrr", now, r.asks, title, why));
            }
        }
        if self.run < 12.0 {
            self.runway("At today's burn the money lasts {{v0}} months. Cut costs, raise prices, or raise money.");
        }
        self.add(goal(
            "profit",
            good_months(s),
            3.0,
            is("Three profitable months in a row"),
            is(
                "Profitable quarters are what banks, investors and the stock exchange look for (the IPO needs three).",
            ),
        ));
        let deals = s.world.iter().flat_map(|w| w.deals.iter().flatten());
        let good = deals
            .filter(|d| *d.price < s.funds() * 0.6 && (*d.lo + *d.hi) / 2.0 > 0.08 && *d.g > 0.0);
        let deal = good.reduce(|a, b| {
            if *b.rev / *b.price > *a.rev / *a.price {
                b
            } else {
                a
            }
        });
        if let Some(d) = deal {
            let why = msg(
                "{{what}}: {{v1}} a year for {{v2}}, growing {{v3}}%. We can afford it. Do the due diligence first.",
                &[
                    ("what", d.what.clone().into()),
                    ("v1", big_money(*d.rev).into()),
                    ("v2", euros(*d.price).into()),
                    ("v3", round(*d.g * 100.0).into()),
                ],
            );
            let title = one("Acquire {{v0}}", d.name.clone());
            let act = json!({ "t": "dueDiligence", "id": d.id });
            let o = goal("acquire", bought(s), bought(s) + 1.0, title, why);
            self.add(o.first(is("Start due diligence"), act));
        }
        if self.live() {
            let title = one("Recurring revenue to {{v0}}/month", big_money(now * 1.2));
            let why = is("+20% MRR: pricing, upsell and fewer cancellations.");
            self.add(goal("mrr", now, now * 1.2, title, why));
        }
    }
    fn runway(&mut self, why: &str) {
        let why = one(why, fixed(self.run, 1));
        let title = is("Runway of 12 months");
        self.add(goal("runway", self.run, 12.0, title, why));
    }
    fn productivity(&mut self, why: &str) {
        let target = self.good.min(self.each * 1.15);
        let title = one("Revenue per employee to {{v0}}", big_money(target));
        let why = two(why, big_money(self.each), big_money(self.good));
        self.add(goal("rpe", self.each, target, title, why));
    }
    fn people(&mut self) {
        let (s, mood) = (self.s, morale(self.s));
        if mood < 75.0 {
            let title = one("Average morale to 75 (now {{v0}})", round(mood));
            let why = is(
                "Low morale means slower work and more people leaving: perks, fair pay, lighter load.",
            );
            self.add(goal("morale", mood, 75.0, title, why));
        }
        // [M120] past 50 people, headcount follows the work: what team leads ask for, plus a squad per product being
        // built. With revenue a head under the benchmark and nobody asking, the goal is productivity instead
        let (heads, more) = (self.heads, self.demand.n);
        let because = || Value::from(self.demand.why.clone());
        if heads >= 50.0 {
            if more > 0.0 {
                let why = msg(
                    "{{heads}} now. The work asks for {{n}}: {{why}}. Revenue per employee {{v3}} (benchmark {{v4}}).",
                    &[
                        ("heads", heads.into()),
                        ("n", more.into()),
                        ("why", because()),
                        ("v3", big_money(self.each).into()),
                        ("v4", big_money(self.good).into()),
                    ],
                );
                let title = one("Grow the team to {{v0}} people", heads + more);
                self.add(goal("heads", heads, heads + more, title, why));
            }
            if self.each < self.good * 0.8 {
                self.productivity("{{v0}} a head against a benchmark of {{v1}} for a software company now. More people won't fix that; more revenue from the people you have will: new products, prices, sales. Hire only what the work asks for.");
            }
        } else {
            // [#357] below ten, growing is the point; then what leads ask for, up to 8 a quarter
            let target = if heads < 10.0 {
                10.0
            } else {
                (heads + more.min(8.0)).min(50.0)
            };
            if target > heads {
                let why = if target == 10.0 {
                    is("10 people is the scale-up mark.")
                } else if target == 50.0 {
                    is("50 people makes you a mid-size company.")
                } else {
                    msg(
                        "The work asks for {{n}} more: {{why}}.",
                        &[("n", more.into()), ("why", because())],
                    )
                };
                let title = msg(
                    "Grow the team to {{goal}} people",
                    &[("goal", target.into())],
                );
                let o = goal(
                    "heads",
                    heads,
                    target,
                    title,
                    two("{{v0}} now. {{v1}}", heads, why),
                );
                self.add(o.hire(s, "fullstack", "Post a job: full-stack developer"));
            }
        }
        let desks = Desks::new(s);
        if desks.short {
            let why = msg(
                "{{free}} desks free for {{people}} people{{posts}}. People and Finance recommend buying or renting about {{v0}} more desks for the team's own use (not an investment).",
                &[
                    ("free", desks.free.max(0.0).into()),
                    ("people", (s.people.len() as f64).into()),
                    ("posts", desks.posts().into()),
                    ("v0", desks.needed.into()),
                ],
            );
            let title = one("Make room for the team: {{v0}} more desks", desks.needed);
            let now = total(s);
            self.add(goal("desks", now, now + desks.needed, title, why));
        }
        let under = underpaid(s).count() as f64;
        if under > 0.0 && mood >= 75.0 {
            let title = one(
                "Pay everyone at least 92% of market (now {{v0}} under)",
                under,
            );
            let why = is(
                "Underpaid people are the likeliest to leave and the hardest to keep: bring them up to market.",
            );
            self.add(goal("pay", under, 0.0, title, why).down());
        }
    }
    fn legal(&mut self) {
        let s = self.s;
        let cover = round(legal(s) * 100.0);
        if cover < 60.0 {
            let title = one("Legal coverage to 60% (now {{v0}}%)", cover);
            let why = is(
                "Legal coverage lowers inspection risk, fines, subsidiary set-up cost and time, and legal bills. Good counsel matters: skill and morale drive it.",
            );
            let o = goal("legalCov", cover, 60.0, title, why);
            self.add(o.hire(s, "lawyer", "Post a job: legal counsel"));
        }
        let many = |n: f64| [("length", n.into()), ("v1", plural(n).into())];
        let risky = at_risk(s).count() as f64;
        if risky > 0.0 {
            let title = is("Bring every at-risk contractor onto a solid contract");
            let why = msg(
                "{{length}} contractor{{v1}} could be ruled an employee in an inspection. Legal can move them to a proper contract before that happens.",
                &many(risky),
            );
            self.add(goal("contractors", risky, 0.0, title, why).down());
        }
        let old = contracts_to_update(s);
        if old > 0.0 {
            let title = is("Bring every contract up to the current template");
            let why = msg(
                "{{length}} contract{{v1}} still use old clauses: IP, confidentiality and non-compete protections don't apply.",
                &many(old),
            );
            let o = goal("contracts", old, 0.0, title, why).down();
            self.add(o.first(is("Update all contracts"), json!({ "t": "updateClauses" })));
        }
    }
    fn operations(&mut self) {
        if self.live() && self.low < 0.7 {
            self.cover("Operations keeps the servers covered: the weakest product is at {{v0}}%. Outages cost users and SLA credits.");
        } else if self.heads >= 20.0 && self.each < self.good * 0.8 {
            self.productivity("Operations turns the plan into output: {{v0}} a head against a benchmark of {{v1}}. Cut what doesn't pay and ship what does.");
        } else if self.run < 12.0 {
            self.runway(
                "Operations watches the cost base: at today's burn the money lasts {{v0}} months.",
            );
        }
    }
    /// [#130] A breach costs less and is found sooner in a mature product.
    fn security(&mut self) {
        let now = least_secure(self.s);
        if !self.live() || now >= 100.0 {
            return;
        }
        let target = (now + 30.0).min(100.0);
        let title = one("Security maturity of {{v0}}% on every live product", target);
        let why = one(
            "The least secure product is at {{v0}}%. Mature security makes a breach about 40% cheaper and 108 days shorter (IBM 2023).",
            now,
        );
        let o = goal("security", now, target, title, why);
        self.add(o.hire(self.s, "security", "Post a job: security engineer"));
    }
    /// [#35] Product managers and idea testing; with no PM on a product the chief tests it.
    fn product(&mut self) {
        let s = self.s;
        let pms = product_managers(s);
        let chief = seat_holder(s, "product").is_some() && !s.products.is_empty();
        let testers = pms + f64::from(chief);
        let open = |f: &&crate::state::Feature| {
            let own = matches!(f.origin.as_str(), "compliance" | "mvp");
            f.status == "todo" && !own && f.seen.is_none()
        };
        let ideas = s.products.iter().flat_map(|p| &p.features);
        let untested = ideas.filter(open).count() as f64;
        if self.live() && (pms == 0.0 || untested > 3.0 * testers) {
            let (title, why) = if pms > 0.0 {
                let why = msg(
                    "{{n}} untested backlog ideas for {{testers}} tester{{v1}} (about 3 ideas each a quarter): another PM tests more before the team builds.",
                    &[
                        ("n", untested.into()),
                        ("testers", testers.into()),
                        ("v1", plural(testers).into()),
                    ],
                );
                (is("Hire another product manager"), why)
            } else {
                let why = is(
                    "About a third of the ideas in a backlog are never used. A PM tests them before the team builds them.",
                );
                (is("Hire a product manager"), why)
            };
            let o = goal("pms", pms, pms + 1.0, title, why);
            self.add(o.hire(s, "pm", "Post a job: product manager"));
        }
        if testers > 0.0 && !s.products.is_empty() {
            let title = one("Test {{v0}} backlog ideas this quarter", 3.0 * testers);
            let why = two(
                "{{v0}} tester{{v1}}, about three ideas each a quarter: build the hits, skip the duds.",
                testers,
                plural(testers),
            );
            let now = ideas_tested(s);
            self.add(goal("tested", now, now + 3.0 * testers, title, why));
        }
        let mut all = s.products.iter().filter(|p| p.frozen.is_none());
        let beta = all.clone();
        let beta = beta
            .filter(|p| p.closing.is_none())
            .find(|p| p.stage == "beta");
        if let Some(p) = beta.or_else(|| all.find(|p| p.stage == "dev")) {
            let title = msg("Launch {{name}} 1.0", &[("name", p.name.clone().into())]);
            let why = is(
                "A product in development only pays once it's live. The CPO checks the backlog, quality and launch readiness.",
            );
            self.add(goal("launch", 0.0, 1.0, title, why).on(p));
        }
        let waits = |p: &&Product| {
            p.features
                .iter()
                .any(|f| f.status == "todo" && f.origin != "compliance")
        };
        if let Some(p) = top(used(s), |p| *p.users).filter(waits) {
            let title = msg(
                "Ship {{v0}} more features on {{name}}",
                &[("v0", 2.0.into()), ("name", p.name.clone().into())],
            );
            let why = is(
                "The roadmap only pays when items ship: keep the most-voted tested hits moving and skip the duds.",
            );
            let now = shipped(p);
            self.add(goal("features", now, now + 2.0, title, why).on(p));
        }
    }
}
fn family(domain: &str) -> &str {
    if matches!(domain, "ops" | "qa") {
        "eng"
    } else {
        domain
    }
}
/// What someone brings goals about.
fn domains<'a>(
    p: &'a Person,
    ms: Option<&'a str>,
    ceo: bool,
    held: &HashSet<&str>,
) -> Vec<&'a str> {
    let own = department(&p.role);
    if p.role == "ceo" {
        let empty = DOMAINS.into_iter().filter(|d| !held.contains(d));
        return ["ceo"].into_iter().chain(empty).collect();
    }
    if p.role == "coo" {
        return vec!["coo"];
    }
    if !is_founder(p) {
        return if own == "exec" { vec![] } else { vec![own] };
    }
    let own = (p.role != "founder").then_some(own);
    match (ms.filter(|m| *m != "exec"), ceo) {
        (Some(m), true) => vec![m],
        (Some(m), false) => vec!["ceo", m],
        (None, true) => own.filter(|d| !held.contains(d)).into_iter().collect(),
        (None, false) => ["ceo"].into_iter().chain(own).collect(),
    }
}
/// Each executive's proposals, from the company's numbers now.
pub fn proposals(s: &mut GameState, focus: Option<&str>) -> Vec<Okr> {
    let report = Report::new(s);
    let seen = report.clone().seen(s, None);
    let asked = pooled(s);
    let (mut keep, advised) = {
        let s = &*s;
        bring(s, demand(s, &asked), (&report, &seen), focus)
    };
    for o in &mut keep {
        if o.kind == "heads" {
            o.plan_v = Some(Num(4.0));
        }
        o.steps = Some(plan_for(s, o));
    }
    keep.extend(advised);
    keep
}
fn bring(
    s: &GameState,
    demand: Demand,
    (report, seen): (&Report, &Report),
    focus: Option<&str>,
) -> (Vec<Okr>, Option<Okr>) {
    let size = company_size(s);
    let mut meeting = Meeting {
        s,
        demand,
        heads: size.heads,
        each: size.revenue / size.heads.max(1.0),
        good: per_head(s),
        low: least_covered(s),
        run: months_left(s),
        out: Vec::new(),
    };
    let me = s.people.iter().find(|p| is_founder(p));
    let chiefs = || s.people.iter().filter(|p| is_c_level(p));
    let ms = my_seat(s).filter(|m| !m.is_empty());
    let mut held: HashSet<&str> = chiefs().map(|p| family(department(&p.role))).collect();
    held.extend(ms.filter(|m| *m != "exec"));
    let title = |p: &Person| {
        if is_founder(p) {
            "CEO".to_owned()
        } else {
            seat_title(s, p).unwrap_or_default()
        }
    };
    let day = text(*s.day);
    for p in me.into_iter().chain(chiefs()) {
        for d in domains(p, ms, ceo(s).is_some(), &held) {
            let from = meeting.out.len();
            meeting.speak(d);
            let seat = if is_founder(p) && d != "ceo" {
                seat_name(family(d)).unwrap_or("CEO").to_owned()
            } else {
                title(p)
            };
            for (i, o) in meeting.out.iter_mut().enumerate().skip(from) {
                o.id = format!("o{day}-{i}");
                o.who.clone_from(&p.id);
                o.seat.clone_from(&seat);
            }
        }
    }
    if let Some(o) = dearer(s, format!("o{day}-{}", meeting.out.len())) {
        meeting.add(o);
    }
    let count = meeting.out.len();
    // [#35] a hired exec reads their domain only as well as their skill: each issue they should raise is missed with
    // the same chance a step of theirs fails, the same draw all quarter
    let q = quarter(s);
    let sees = |o: &Okr| {
        let who = s.people.iter().find(|p| p.id == o.who);
        let Some(who) = who.filter(|p| !is_founder(p)) else {
            return true;
        };
        let urgent = || report.critical().any(|f| solves(o, &f.id, report));
        let pid = o.pid.as_deref().unwrap_or("");
        let key = format!("{q}:{}:{}:{pid}", who.id, o.kind);
        Some(o.kind.as_str()) == focus
            || urgent()
            || hash_gauss(&key) <= normal_at(1.0 - fail_chance(leader_skill(who)))
    };
    let matters = |o: &Okr| o.target != o.base || matches!(o.kind.as_str(), "enter" | "clientRev");
    let mut keep = meeting.out;
    keep.retain(|o| sees(o) && matters(o));
    // [#352] [#374] what the strategist or the last review found and no chief brings a goal for: the CSO's goal, or
    // the CEO's
    let steps = seen.steps(|f| keep.iter().any(|o| solves(o, f, seen)));
    let advised = (!steps.is_empty()).then(|| {
        let who = strategist(s).or(ceo(s)).or(me);
        advised(steps, format!("o{day}-{count}"), who, title)
    });
    (keep, advised)
}
/// [#412] Whoever answers for prices wants each customer to bring in more, when their review says prices can go up.
fn dearer(s: &GameState, id: String) -> Option<Okr> {
    let (more, which) = raises(s).filter(|x| x.0 >= 0.05)?;
    let (who, seat) = prices_owner(s)?;
    let (now, up) = (per_customer(s), round(more.min(0.15) * 100.0));
    let title = one("Raise revenue per customer by {{v0}}%", up);
    let names = which.iter().map(|p| p.name.as_str());
    let why = two(
        "{{v0}} a month from each customer now. The price review says these can charge more: {{v1}}.",
        euros_cents(now),
        names.collect::<Vec<_>>().join(", "),
    );
    Some(Okr {
        id,
        who: who.id.clone(),
        seat: seat.to_owned(),
        ..goal("arpu", now, now * (1.0 + up / 100.0), title, why)
    })
}
pub fn advised(
    steps: Vec<Step>,
    id: String,
    who: Option<&Person>,
    title: impl Fn(&Person) -> String,
) -> Okr {
    let what = is("Fix what the company advisor found");
    let why =
        is("The most urgent problems across money, products, technology, people and services.");
    Okr {
        id,
        who: who.map_or_else(String::new, |p| p.id.clone()),
        seat: who.map_or_else(String::new, title),
        steps: Some(steps.clone()),
        ..goal("advisor", 0.0, steps.len() as f64, what, why)
    }
}

/// Chance a leader's attempt at a step fails: 5% for the best, 35% for the weakest.
pub fn fail_chance(skill: f64) -> f64 {
    0.05 + 0.3 * (1.0 - skill.clamp(0.0, 100.0) / 100.0)
}
/// Inverse of the standard normal distribution (Acklam's rational approximation).
pub fn normal_at(p: f64) -> f64 {
    const A: [f64; 6] = [
        -39.696_830_286_653_8,
        220.946_098_424_521,
        -275.928_510_446_969,
        138.357_751_867_269,
        -30.664_798_066_147_2,
        2.506_628_277_459_24,
    ];
    const B: [f64; 5] = [
        -54.476_098_798_224_1,
        161.585_836_858_041,
        -155.698_979_859_887,
        66.801_311_887_719_7,
        -13.280_681_552_885_7,
    ];
    const C: [f64; 6] = [
        -0.007_784_894_002_430_29,
        -0.322_396_458_041_136,
        -2.400_758_277_161_84,
        -2.549_732_539_343_73,
        4.374_664_141_464_97,
        2.938_163_982_698_78,
    ];
    const D: [f64; 4] = [
        0.007_784_695_709_041_46,
        0.322_467_129_070_04,
        2.445_134_137_143,
        3.754_408_661_907_42,
    ];
    let along = |all: &[f64], x: f64| all.iter().fold(0.0, |a, v| a * x + v);
    let q = p.clamp(1e-9, 1.0 - 1e-9);
    if q < 0.024_25 {
        let r = (-2.0 * ln(q)).sqrt();
        return along(&C, r) / (along(&D, r) * r + 1.0);
    }
    if q > 1.0 - 0.024_25 {
        return -normal_at(1.0 - q);
    }
    let r = q - 0.5;
    let t = r * r;
    (along(&A, t) * r) / (along(&B, t) * t + 1.0)
}
