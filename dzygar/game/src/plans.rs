//! The steps behind each goal of a quarter's plan, and whether one is done. Steps follow the levers the game models:
//! priorities, prices, hiring by need, client work.
use indexmap::IndexMap;
use serde_json::json;

use crate::actions::stale_jobs;
use crate::advisor::{Report, done as advice_done};
use crate::crew::{department, is_c_level, is_founder, role_of};
use crate::cuts::{cost_cuts, step};
use crate::draft::{CREW, builders_missing, product as draft};
use crate::employment::risk;
use crate::fatigue::work_country;
use crate::feed::{FeedText, Value, msg};
use crate::funding::{advice, next_round};
use crate::goals::{contracts_to_update, measure, underpaid};
use crate::js::{euros, euros_cents, fixed, round, text};
use crate::json::{Json, Num};
use crate::leavers::first_word;
use crate::market::category;
use crate::needs::{asks, build_has_room, demand, new_team, overstaffed, pooled};
use crate::offers::adbudg;
use crate::office_advice::Desks;
use crate::planning::solves;
use crate::pricing::price_advice;
use crate::products::worst_part;
use crate::rivals::best_opening;
use crate::runway::{EASY_MONTHS, SAFE_MONTHS, pace, payroll};
use crate::severance::{has_entity, severance};
use crate::split::ticket_rate;
use crate::state::{FeedMessage, GameState, Okr, Person, Product, Step};
use crate::strategy::{months_left, top, used};
use crate::tables::tables;
use crate::world::big_money;

/// Goals about income: with little money left they don't start with new salaries or new bets.
const INCOME: [&str; 7] = [
    "rev",
    "mrr",
    "arpu",
    "profit",
    "runway",
    "clientRev",
    "users",
];
/// Teams a smaller company grows by its current mix of.
const MIXED: [&str; 7] = [
    "eng",
    "qa",
    "design",
    "support",
    "marketing",
    "sales",
    "ops",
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
fn priorities(p: &Product, bugs: f64, features: f64, debt: f64) -> Json {
    json!({ "t": "priorities", "id": p.id, "bugs": bugs, "features": features, "debt": debt })
}
/// Pay against what the same job pays there.
fn paid(s: &GameState, p: &Person) -> f64 {
    *p.salary / s.local_market(p, *p.level)
}
/// The raise that brings someone to 95% of their local market: 5 to 30% at a time.
fn to_market(s: &GameState, p: &Person) -> f64 {
    ((0.95 / paid(s, p).max(0.1) - 1.0) * 100.0)
        .ceil()
        .clamp(5.0, 30.0)
}

struct Plan<'a> {
    s: &'a mut GameState,
    o: &'a Okr,
    out: Vec<Step>,
    tight: bool,
}
pub fn plan_for(s: &mut GameState, o: &Okr) -> Vec<Step> {
    let tight = pace(s, 0.0).months < SAFE_MONTHS && INCOME.contains(&o.kind.as_str());
    let mut plan = Plan {
        s,
        o,
        out: Vec::new(),
        tight,
    };
    plan.steps();
    plan.out
}
impl Plan<'_> {
    fn push(&mut self, st: Step) {
        if !self.out.iter().any(|x| x.key == st.key) {
            let id = format!("{}-{}", self.o.id, st.key);
            self.out.push(Step { id, ..st });
        }
    }
    fn add(&mut self, key: impl Into<String>, l: FeedMessage, why: FeedMessage, act: Json) {
        self.push(step(key.into(), l, why).act(act));
    }
    fn go(
        &mut self,
        key: impl Into<String>,
        l: FeedMessage,
        why: FeedMessage,
        screen: &str,
        tab: Option<(&str, &str)>,
    ) {
        self.push(step(key.into(), l, why).go(screen, tab));
    }
    /// A hire. The team is chosen when the job is posted; one that has no fitting team gets a step to create it.
    fn hire_for(
        &mut self,
        key: impl Into<String>,
        l: FeedMessage,
        why: FeedMessage,
        role: &str,
        product: Option<&str>,
    ) {
        if self.tight {
            return;
        }
        let clients = self.o.kind == "clientRev";
        if let Some(t) = new_team(self.s, role, product, clients)
            && !self.s.teams.iter().any(|x| x.name == t.name)
        {
            let act = match &t.product {
                Some(pid) => {
                    json!({ "t": "newDutyTeam", "name": t.name, "duties": [t.duty], "pid": pid })
                }
                None => json!({ "t": "newDutyTeam", "name": t.name, "duties": [t.duty] }),
            };
            let l = one("Create a {{v0}} team", t.name.clone());
            self.add(format!("newteam:{}", t.name), l, t.why, act);
        }
        let team = format!("auto:{}:{}", product.unwrap_or(""), u8::from(clients));
        let act = post(self.s, role, &team);
        self.add(key, l, why, act);
    }
    fn hire(&mut self, key: impl Into<String>, l: FeedMessage, why: FeedMessage, role: &str) {
        let product = self.o.pid.clone();
        self.hire_for(key, l, why, role, product.as_deref());
    }
    /// Whether anyone works in a department.
    fn has(&self, dept: &str) -> bool {
        self.s.people.iter().any(|p| department(&p.role) == dept)
    }
    fn used(&self) -> Vec<Product> {
        used(self.s).cloned().collect()
    }

    fn price(&mut self, p: &Product, price: f64, l: &str, why: FeedMessage) {
        let l = two(l, p.name.clone(), price);
        let act = json!({ "t": "price", "id": p.id, "price": Num(price) });
        self.add(format!("price:{}:{}", p.id, text(price)), l, why, act);
    }
    fn prices(&mut self, all: &[Product]) {
        for p in all {
            let (usual, now) = (p.usual_price(), *p.price);
            let dearer = self.o.kind == "arpu";
            if p.ads() && dearer {
                continue;
            }
            if p.ads() {
                if now > p.best_ads() * 1.1 {
                    let why = one(
                        "Heavy ads drive users away (churn ×{{v0}}); this rate earns the most over a user's lifetime.",
                        fixed(p.ad_churn(), 1),
                    );
                    self.price(p, p.best_ads(), "Lower {{v0}}'s ad rate to €{{v1}}", why);
                }
                continue;
            }
            let Some(r) = price_advice(self.s, p) else {
                continue;
            };
            let at = |key: &str| {
                let v = [
                    ("price", euros_cents(now).into()),
                    ("v1", euros_cents(usual).into()),
                ];
                msg(key, &v)
            };
            if r.says == "raise" && dearer && now >= usual {
                self.price(p, r.to, "Raise {{v0}}'s price to €{{v1}}", r.why);
            } else if r.says == "raise" && (dearer || now < usual * 0.9) {
                let why = at(
                    "{{price}} is under the market's {{v1}}: you lose revenue on every customer for little extra demand.",
                );
                self.price(p, r.to, "Raise {{v0}}'s price to €{{v1}}", why);
            } else if r.says == "cut" && now > usual && !dearer {
                let why =
                    at("At {{price}} vs the market's {{v1}}, price is what holds growth back.");
                self.price(p, r.to, "Lower {{v0}}'s price to €{{v1}}", why);
            }
        }
    }
    fn bugs_first(&mut self, p: &Product, share: f64, why: FeedMessage) {
        let act = if share == 0.6 {
            priorities(p, 0.6, 0.3, 0.1)
        } else {
            priorities(p, 0.5, 0.4, 0.1)
        };
        let l = one("Bugs first on {{v0}}", p.name.clone());
        self.add(format!("prio:{}:{}", p.id, text(share)), l, why, act);
    }
    fn features_first(&mut self, p: &Product, l: &str, why: FeedMessage) {
        let l = one(l, p.name.clone());
        self.add(
            format!("feat:{}", p.id),
            l,
            why,
            priorities(p, 0.2, 0.7, 0.1),
        );
    }
    fn voted(&mut self, p: &Product, l: &str, why: &str) {
        if p.auto_pick {
            return;
        }
        let act = json!({ "t": "autoPick", "id": p.id, "v": true });
        let l = one(l, p.name.clone());
        self.add(format!("autopick:{}", p.id), l, is(why), act);
    }
    fn support(&mut self, p: &Product, why: FeedMessage) {
        let l = one("Hire support for {{v0}}", p.name.clone());
        self.hire_for(
            format!("job:support:{}", p.id),
            l,
            why,
            "support",
            Some(&p.id),
        );
    }
    /// [M117] Growth levers from the model's own response curves: marketing reach and sales conversion (ADBUDG), and
    /// what loses the most users.
    fn grow(&mut self, p: &Product) {
        let (users, mrr) = (self.o.kind == "users", self.o.kind == "mrr");
        let avg = p.gtm_avg.as_ref();
        let marketing = avg.map_or(*p.gtm.marketing, |g| *g.marketing);
        let sales = avg.map_or(*p.gtm.sales, |g| *g.sales);
        let reach = |x: f64| 1.0 + adbudg(x, 0.0, 4.0, 1.4, 0.6);
        let (now, then) = (reach(marketing), reach(marketing + 0.8));
        let name = || ("name", Value::from(p.name.clone()));
        if !mrr && then / now > 1.08 {
            let why = msg(
                "Marketing multiplies the people who hear of {{name}} by ×{{v1}} now; one more full-time marketer takes it to ≈×{{v2}} (diminishing returns past ≈×4).",
                &[
                    name(),
                    ("v1", fixed(now, 1).into()),
                    ("v2", fixed(then, 1).into()),
                ],
            );
            let l = one("Another marketer on {{v0}}", p.name.clone());
            self.hire_for(format!("job:mkt:{}", p.id), l, why, "marketer", Some(&p.id));
        }
        let business = p.category().b2b;
        let most = if business { 1.5 } else { 0.4 };
        let sold = |x: f64| 1.0 + adbudg(x, 0.0, most, 1.2, 0.8);
        let (now, then) = (sold(sales), sold(sales + 0.8));
        if business && !users && then / now > 1.06 {
            let why = two(
                "Sales lifts paid conversion ×{{v0}} now; one more takes it to ≈×{{v1}}, and closes business deals.",
                fixed(now, 2),
                fixed(then, 2),
            );
            let l = one("Another salesperson on {{v0}}", p.name.clone());
            self.hire_for(format!("job:sales:{}", p.id), l, why, "sales", Some(&p.id));
        }
        if let Some(why) = &p.fx.why {
            let wait = *p.fx.backlog / ticket_rate(p).max(0.1);
            let causes = [
                ("support", *why.support),
                ("rating", *why.rating),
                ("rivals", *why.rivals),
                ("ads", *why.ads),
            ];
            let all = *why.base + *why.support + *why.ads + *why.rating + *why.rivals;
            let all = all.max(1e-9);
            let share = |v: f64| round((v / all) * 100.0);
            let worst = causes
                .into_iter()
                .reduce(|a, b| if b.1 > a.1 { b } else { a })
                .expect("four causes");
            let matters = worst.1 / all > 0.12 || wait > 2.0;
            match worst.0 {
                _ if !matters => {}
                k if k == "support" || wait > 2.0 => {
                    let why = msg(
                        "{{v0}}% of the users {{name}} loses leave over unanswered tickets (≈{{v2}} days' wait). Each agent answers ≈40 a day.",
                        &[
                            ("v0", share(*why.support).into()),
                            name(),
                            ("v2", fixed(wait, 1).into()),
                        ],
                    );
                    self.support(p, why);
                }
                "rating" => {
                    let why = two(
                        "{{v0}}% of lost users leave over the rating ({{v1}}★): fix what annoys them before adding more.",
                        share(*why.rating),
                        fixed(*p.rating, 1),
                    );
                    self.bugs_first(p, 0.5, why);
                }
                "rivals" => {
                    let why = one(
                        "{{v0}}% of lost users switch to rivals: priorities 70% features, built in the order users vote for.",
                        share(*why.rivals),
                    );
                    self.features_first(p, "Ship features faster on {{v0}}", why);
                }
                _ => {
                    let why = one("{{v0}}% of lost users leave over the ads.", share(*why.ads));
                    self.price(p, p.best_ads(), "Lower {{v0}}'s ad rate to €{{v1}}", why);
                }
            }
        }
        self.voted(
            p,
            "Build what {{v0}}'s users vote for",
            "The most-voted features win and keep the most users.",
        );
    }
    fn big_moves(&mut self) {
        if let Some(o) = best_opening(self.s) {
            let l = one("Start a {{v0}}", o.cat.l.to_lowercase());
            let why = one(
                "The best open market: ≈{{v0}}/month for a good product. Takes a quarter or two to pay, so start now.",
                euros(round(o.rev)),
            );
            self.go(format!("nav:enter:{}", o.cat.id), l, why, "products", None);
        }
        let deals = self.s.world.iter().flat_map(|w| w.deals.iter().flatten());
        let deals = deals.filter(|d| *d.price < self.s.funds() * 0.6);
        let deal = deals.reduce(|a, b| if *b.rev > *a.rev { b } else { a });
        if let Some(d) = deal {
            let l = one("Look at buying {{v0}}", d.name.clone());
            let why = two(
                "{{v0}} a year of revenue for {{v1}}: the fastest revenue there is (Ranking → Buy companies).",
                big_money(*d.rev),
                euros(*d.price),
            );
            self.go("nav:deals", l, why, "world", Some(("world", "buy")));
        }
    }

    fn steps(&mut self) {
        let of = self.o.pid.as_ref();
        let product = self.s.products.iter().find(|p| Some(&p.id) == of).cloned();
        let p = product.as_ref();
        match self.o.kind.as_str() {
            "advisor" => self.advised(),
            "bugs" | "rating" => self.quality(p),
            "cover" => self.cover(),
            "users" => self.users(p),
            "arpu" => {
                let all = self.used();
                self.prices(&all);
            }
            "rev" | "mrr" | "profit" | "runway" => self.income(),
            "rpe" => self.per_head(),
            "clientRev" => self.client_work(),
            "heads" => self.heads(),
            "morale" => {
                self.raises(3);
                self.go(
                    "nav:perks",
                    is("Look at perks and workload"),
                    is("Company → Perks; Team → Schedule for overtime."),
                    "company",
                    Some(("company", "perks")),
                );
            }
            "enter" => self.enter(),
            "raise" => {
                let key = format!("raise:{}", self.o.cat.as_deref().unwrap_or("undefined"));
                self.go(
                    key,
                    is("Pitch the investors (Finance → Investors)"),
                    is("Raising money is the founders' call: you pitch, they negotiate."),
                    "finance",
                    Some(("finance", "eq")),
                );
            }
            "pms" => {
                let rank = |p: &Product| (p.stage == "live", *p.users);
                let all = self.s.products.iter();
                let main = all.reduce(|a, b| if rank(b) > rank(a) { b } else { a });
                let why = match main {
                    Some(p) => msg(
                        "Put them on the team that builds {{name}}: they test its backlog.",
                        &[("name", p.name.clone().into())],
                    ),
                    None => is("Put them on a team building a product: they test its backlog."),
                };
                self.hire("job:pm:0", is("Hire a product manager"), why, "pm");
            }
            "security" => self.hire(
                "job:security:0",
                is("Hire a security engineer"),
                is(
                    "They secure the products of the team they join; a team with the Security duty covers every product.",
                ),
                "security",
            ),
            "tested" => self.tested(),
            "legalCov" => {
                if crate::hr::legal(self.s) < 0.6 {
                    self.hire(
                        "job:lawyer:0",
                        is("Hire a lawyer"),
                        is(
                            "About one in-house lawyer per 150 staff: coverage lowers legal risk and bills across the company.",
                        ),
                        "lawyer",
                    );
                    self.legal("Contracts, lawsuits and the legal team's coverage.");
                }
            }
            "contractors" => self.contractors(),
            "contracts" => {
                self.add(
                    "clauses:all",
                    is("Update all contracts to the current template"),
                    is(
                        "New hires sign the current clauses; existing contracts need re-papering.",
                    ),
                    json!({ "t": "updateClauses" }),
                );
                self.legal("Contracts, clauses and who still needs an update.");
            }
            "desks" => self.desks(),
            "pay" => {
                self.raises(4);
                self.go(
                    "nav:people",
                    is("Review every salary in Team → People"),
                    is(
                        "Pay everyone at least 92% of their local market to keep turnover down.",
                    ),
                    "team",
                    Some(("team", "people")),
                );
            }
            "launch" => self.launch(p),
            "features" => self.features(p),
            "acquire" => self.acquire(),
            _ => {}
        }
        if self.out.is_empty() {
            self.go(
                "nav:market",
                is("Check prices, rivals and the marketer's outlook"),
                is("Nothing obvious to fix: look for the next lever (Products → Market & rivals)."),
                "products",
                Some(("prodtab", "market")),
            );
        }
    }
    fn advised(&mut self) {
        let r = Report::new(self.s).seen(self.s, Some(self.o));
        let e = self.s.exec.as_ref().filter(|e| !e.held);
        let others = e.iter().flat_map(|e| &e.props);
        let others: Vec<&Okr> = others
            .filter(|x| x.id != self.o.id && x.kind != "advisor")
            .collect();
        for st in r.steps(|f| others.iter().any(|o| solves(o, f, &r))) {
            let id = format!("{}-{}", self.o.id, st.id);
            self.out.push(Step { id, ..st });
        }
    }
    fn quality(&mut self, p: Option<&Product>) {
        let rating = self.o.kind == "rating";
        if let Some(p) = p.filter(|p| *p.bugs > 8.0) {
            let why = is("Priorities 60% bugs, 30% features, 10% tech debt for the quarter.");
            self.bugs_first(p, 0.6, why);
        }
        if !self.has("qa") && p.is_some_and(|p| *p.bugs > 15.0) {
            let why = is("Testers catch bugs before users do; nobody tests now.");
            self.hire("job:qa", is("Hire a QA engineer"), why, "qa");
        }
        if let Some(p) = p.filter(|_| rating) {
            // [#357] what pulls the rating down most, from the rating formula itself
            let (part, stars) = worst_part(self.s, p);
            let v1 = || ("v1", Value::from(fixed(stars.abs(), 1)));
            match part {
                _ if stars >= -0.05 => {}
                "quality" => {
                    let l = one("Pay down technical debt on {{v0}}", p.name.clone());
                    let why = msg(
                        "Code quality takes {{v1}} stars off the rating: more than anything else.",
                        &[v1()],
                    );
                    self.add(
                        format!("debt:{}", p.id),
                        l,
                        why,
                        priorities(p, 0.3, 0.3, 0.4),
                    );
                }
                "features" if *p.bugs <= 8.0 => {
                    let why = msg(
                        "Users expect more than it does: missing features take {{v1}} stars off the rating.",
                        &[v1()],
                    );
                    self.features_first(p, "Set {{v0}} to features first", why);
                }
                "support" => {
                    let why = msg("Slow answers take {{v1}} stars off the rating.", &[v1()]);
                    self.support(p, why);
                }
                _ => {}
            }
            self.voted(
                p,
                "Build what users vote for on {{v0}}",
                "Let the team pick the most-voted features automatically.",
            );
        }
        if rating && !self.has("design") {
            let why = is("Ratings follow how the product feels to use.");
            self.hire("job:design", is("Hire a product designer"), why, "designer");
        }
        self.go(
            "nav:team",
            is("Check who works on it"),
            is("More engineers on the product, fewer elsewhere (Team → Teams → work split)."),
            "team",
            Some(("team", "teams")),
        );
    }
    fn cover(&mut self) {
        let live = used(self.s).count() as f64;
        let ops = |p: &Person| department(&p.role) == "ops";
        let n = self.s.people.iter().filter(|p| ops(p)).count() as f64;
        let need = (live - n).max(1.0);
        let on_call = |t: &crate::state::Team| t.duties.iter().flatten().any(|d| d == "ops");
        if !self.s.teams.iter().any(on_call) {
            let count = |t: &crate::state::Team| {
                let here = |id: &&String| self.s.people.iter().any(|p| p.id == **id && ops(p));
                t.members.iter().filter(here).count()
            };
            let ready = self.s.teams.iter().filter(|t| {
                t.sub.as_ref().is_none_or(String::is_empty)
                    && t.duties.as_ref().is_some_and(|d| !d.is_empty())
                    && count(t) > 0
            });
            let best = ready.reduce(|a, b| if count(b) > count(a) { b } else { a });
            let act = best.map(|t| {
                let mut duties = t.duties.clone().unwrap_or_default();
                duties.push("ops".into());
                json!({ "t": "teamDuties", "team": t.id, "duties": duties })
            });
            let st = step(
                "platform".into(),
                is("Make one team responsible for Ops"),
                is("A Platform team with the Ops duty covers every product with one on-call rota."),
            );
            self.push(Step {
                act,
                ..st.go("team", Some(("team", "teams")))
            });
        }
        for i in 0..need.min(2.0) as usize {
            let which: Value = if need > 1.0 {
                two(" ({{v0}} of {{v1}})", i as f64 + 1.0, need).into()
            } else {
                "".into()
            };
            let why = msg(
                "About one ops engineer per live product; you have {{ops}} for {{length}}.",
                &[("ops", n.into()), ("length", live.into())],
            );
            let l = one("Hire an ops engineer{{v0}}", which);
            self.hire(format!("job:ops:{i}"), l, why, "ops");
        }
    }
    fn users(&mut self, p: Option<&Product>) {
        if let Some(p) = p {
            if p.stage != "dev" {
                self.prices(std::slice::from_ref(p));
            }
            self.grow(p);
        }
        if !self.has("marketing") {
            let why = is("Nobody markets it: users only come by word of mouth.");
            self.hire("job:marketing", is("Hire a marketer"), why, "marketer");
        }
        if let Some(p) = p.filter(|p| *p.bugs > 20.0) {
            let why = is("Bugs make new users leave in the first weeks.");
            self.bugs_first(p, 0.5, why);
        }
        self.go(
            "nav:market",
            is("Read the market advice"),
            is("Rivals, pricing and the marketer's outlook (Products → Market & rivals)."),
            "products",
            Some(("prodtab", "market")),
        );
    }
    fn income(&mut self) {
        let kind = self.o.kind.as_str();
        let saving = matches!(kind, "runway" | "profit");
        let live = self.used();
        self.prices(&live);
        let cuts: Vec<Step> = if saving {
            cost_cuts(self.s).into_iter().take(4).collect()
        } else {
            Vec::new()
        };
        if saving {
            self.gap(&cuts);
        } else {
            let mut best: Vec<&Product> =
                live.iter().filter(|p| kind == "rev" || !p.ads()).collect();
            best.sort_by(|a, b| b.mrr.total_cmp(&a.mrr));
            for p in best.into_iter().take(2) {
                self.grow(p);
            }
        }
        if kind == "rev" && !self.tight {
            self.big_moves();
        }
        if kind != "mrr" {
            if self.has("sales") {
                self.autopilot(
                    "Sales takes the jobs that fit your teams, without you picking each one.",
                );
            } else {
                let why = is("Client work and business customers need someone selling.");
                self.hire("job:sales", is("Hire a salesperson"), why, "sales");
            }
        } else if let Some(p) = top(live.iter(), |p| *p.bugs).filter(|p| *p.bugs > 20.0) {
            self.bugs_first(p, 0.5, is("Fewer cancellations keep recurring revenue."));
        }
        if !saving {
            return;
        }
        for c in cuts {
            self.push(c);
        }
        self.go(
            "nav:budget",
            is("Review the budget line by line"),
            is("Finance → Budget shows where the money goes; empty offices and idle teams first."),
            "finance",
            Some(("fin", "budget")),
        );
        if kind == "runway" {
            let round = next_round(self.s).zip(advice(self.s)).filter(|x| x.1.raise);
            match round {
                Some((r, a)) => {
                    let l = msg("Pitch for the {{l}}", &[("l", r.l.into())]);
                    self.go("nav:funding", l, a.text, "finance", Some(("finance", "eq")));
                }
                None => self.go(
                    "nav:funding",
                    is("Line up money: a loan or a funding round"),
                    is("If cutting isn't enough, raise before you need it (Finance)."),
                    "finance",
                    None,
                ),
            }
        }
    }
    /// [#352] Short of money: stop adding cost, and say how far costs are from what the company can carry.
    fn gap(&mut self, cuts: &[Step]) {
        let now = pace(self.s, 0.0);
        let even = self.o.kind == "profit";
        let short = now.months < SAFE_MONTHS;
        if short && !self.s.jobs.is_empty() {
            let ids: Vec<&String> = self.s.jobs.iter().map(|j| &j.id).collect();
            let act = json!({ "t": "closeJobs", "ids": ids });
            let why = is("Every new salary shortens the time the money lasts.");
            self.add("closeposts", is("Close the open posts"), why, act);
        }
        let gap = if even {
            -now.net
        } else {
            -now.net - now.cash / EASY_MONTHS
        };
        let left = gap
            - cuts
                .iter()
                .fold(0.0, |a, c| a + c.save.map_or(0.0, |v| v.0));
        let staff = self.s.people.iter().filter(|p| !is_founder(p));
        let (n, cost) = staff.fold((0.0, 0.0), |a, p| {
            (a.0 + 1.0, a.1 + severance(self.s, p, false, false))
        });
        if !(even || short) || left <= 0.0 || n == 0.0 {
            return;
        }
        let each = payroll(self.s) / self.s.people.len() as f64;
        let l = msg(
            "Find {{v0}} a month: about {{n}} salaries, or that much more income",
            &[
                ("v0", euros(round(left)).into()),
                ("n", (left / each).ceil().min(n).into()),
            ],
        );
        let why = if even {
            is("That's what the company loses in a month today, besides the cuts listed here.")
        } else {
            two(
                "That's what separates today's costs from a year of money. Letting someone go costs about {{v0}} in severance and saves {{v1}} a month. The sooner, the fewer.",
                euros(round(cost / n)),
                euros(round(each)),
            )
        };
        let key = if even {
            "nav:costgap:even"
        } else {
            "nav:costgap"
        };
        self.go(key, l, why, "team", Some(("team", "people")));
    }
    fn autopilot(&mut self, why: &str) {
        if self.s.auto_clients.as_ref().is_some_and(|a| a.on) {
            return;
        }
        let act = json!({ "t": "autoClients", "v": { "on": true, "neg": { "price": true, "time": true, "pay": true } } });
        let l = is("Turn on the client-work autopilot");
        self.add("autoclients", l, is(why), act);
    }
    fn per_head(&mut self) {
        self.add(
            "nav:closestale",
            is("Hire only what the plan asks for: close the other posts"),
            is("Every hire that doesn't bring work or revenue lowers revenue per employee."),
            json!({ "t": "closeStaleJobs" }),
        );
        if let Some(o) = best_opening(self.s) {
            let l = one("Start a product in {{v0}}", o.cat.l.to_lowercase());
            let why = one(
                "The best opening in market research (≈{{v0}}/month for a good product). Teams with spare hands can build it.",
                euros(round(o.rev)),
            );
            self.go(format!("nav:enter:{}", o.cat.id), l, why, "products", None);
        }
        let sells = |p: &&Product| p.stage == "live" && p.category().b2b && p.frozen.is_none();
        let all = self.s.products.iter().filter(sells).take(2);
        let all: Vec<(String, String)> = all.map(|p| (p.id.clone(), p.name.clone())).collect();
        for (id, name) in all {
            let act = json!({ "t": "prodFocus", "id": id, "duty": "sales", "v": 2 });
            let l = one("Sales priority High on {{v0}}", name);
            let why =
                is("Business customers buy through salespeople: the cheapest revenue per head.");
            self.add(format!("nav:focus:{id}"), l, why, act);
        }
    }
    fn client_work(&mut self) {
        self.autopilot(
            "Sales takes fitting jobs automatically and negotiates price, time and pay.",
        );
        if !self.has("sales") {
            let why = is("Bigger clients and better deals need someone selling.");
            self.hire("job:sales", is("Hire a salesperson"), why, "sales");
        }
        self.go(
            "nav:work",
            is("Check the offers"),
            is("Client work: take the big ones your teams can deliver on time."),
            "work",
            None,
        );
    }
    /// [M120] What team leads ask for first, the most urgent first, then the rest in the company's mix of roles.
    fn heads(&mut self) {
        let count = |j: &crate::state::JobPost| j.count.map_or(1.0, |n| n.0);
        let posted = |s: &GameState, role: Option<&str>| {
            let all = s.jobs.iter().filter(|j| role.is_none_or(|r| j.role == r));
            all.fold(0.0, |a, j| a + count(j))
        };
        let there = measure(self.s, self.o);
        let gap = (*self.o.target - there - posted(self.s, None))
            .ceil()
            .max(1.0);
        let all = pooled(self.s);
        let mut needs: IndexMap<String, (f64, f64)> = IndexMap::new();
        for a in asks(self.s, &all) {
            let x = needs.entry(a.role).or_insert((0.0, 0.0));
            *x = (x.0 + a.n, x.1.max(a.weight));
        }
        for (role, n) in demand(self.s, &all).roles {
            let n = (n - posted(self.s, Some(&role))).max(0.0);
            if n > 0.0 {
                let x = needs.entry(role).or_insert((n, 1.0));
                x.0 = x.0.max(n);
            }
        }
        let mut needs: Vec<_> = needs.into_iter().collect();
        needs.sort_by(|a, b| b.1.1.total_cmp(&a.1.1));
        let mut hires: IndexMap<String, (f64, &str)> = IndexMap::new();
        let mut left = gap;
        for (role, (n, _)) in needs {
            if left <= 0.0 {
                break;
            }
            let n = n.min(left);
            hires.insert(role, (n, "Your team leads ask for this role."));
            left -= n;
        }
        // past 50 people the target comes from measured needs: a stale one must not be filled with the current mix
        if left > 0.0 && *self.o.base < 50.0 {
            for (role, n) in self.mix(left) {
                let x = hires
                    .entry(role)
                    .or_insert((0.0, "Keeps the company's current mix of roles."));
                x.0 += n;
            }
        }
        let mut hires: Vec<_> = hires.into_iter().collect();
        hires.sort_by(|a, b| b.1.0.total_cmp(&a.1.0));
        for (role, (n, why)) in hires {
            let l = msg(
                "Hire {{v0}} {{v1}}{{v2}}",
                &[
                    ("v0", n.into()),
                    (
                        "v1",
                        crate::careers::role_label(&role).to_lowercase().into(),
                    ),
                    ("v2", if n == 1.0 { "" } else { "s" }.into()),
                ],
            );
            let why = msg(
                "{{v0}} {{gap}} people needed in all.",
                &[("v0", is(why).into()), ("gap", gap.into())],
            );
            self.hire(format!("jobs:{role}:{}", text(n)), l, why, &role);
        }
    }
    /// So many people split like today's product teams (largest remainders: Hamilton 1792).
    fn mix(&mut self, left: f64) -> Vec<(String, f64)> {
        let over = overstaffed(self.s);
        let mut mix: IndexMap<String, f64> = IndexMap::new();
        for p in self.s.people.iter() {
            let counts = !is_founder(p) && !is_c_level(p);
            if counts && MIXED.contains(&department(&p.role)) {
                *mix.entry(p.role.clone()).or_default() += 1.0;
            }
        }
        if mix.is_empty() {
            mix.insert("fullstack".into(), 1.0);
        }
        mix.retain(|r, _| !(over && role_of(r).dept == "support"));
        let all = mix.values().fold(0.0, |a, x| a + x);
        let exact: Vec<f64> = mix.values().map(|x| (x / all) * left).collect();
        let mut whole: Vec<f64> = exact.iter().map(|x| x.floor()).collect();
        let mut order: Vec<usize> = (0..exact.len()).collect();
        let rest = |i: &usize| exact[*i] - exact[*i].floor();
        order.sort_by(|a, b| rest(b).total_cmp(&rest(a)));
        let spare = left - whole.iter().fold(0.0, |a, x| a + x);
        for i in order.into_iter().take(spare as usize) {
            whole[i] += 1.0;
        }
        let all = mix.into_keys().zip(whole);
        all.filter(|x| x.1 > 0.0).collect()
    }
    /// Raises for the worst paid.
    fn raises(&mut self, most: usize) {
        let mut under: Vec<(&Person, f64)> =
            underpaid(self.s).map(|p| (p, paid(self.s, p))).collect();
        under.sort_by(|a, b| a.1.total_cmp(&b.1));
        let under: Vec<_> = under
            .into_iter()
            .take(most)
            .map(|(p, x)| {
                (
                    p.id.clone(),
                    first_word(&p.name),
                    to_market(self.s, p),
                    round((1.0 - x) * 100.0),
                )
            })
            .collect();
        for (id, name, pct, less) in under {
            let l = two("Raise {{v0}} {{v1}}%", name, pct);
            let why = one(
                "Paid {{v0}}% under market: the likeliest to be unhappy and leave.",
                less,
            );
            let act = json!({ "t": "raise", "id": id, "pct": Num(pct) });
            self.add(format!("raise:{id}"), l, why, act);
        }
    }
    fn enter(&mut self) {
        let id = self.o.cat.clone().unwrap_or_default();
        let cat = tables().cats.get(&id);
        let what: Value = match cat {
            Some(_) => category(&id).l.to_lowercase().into(),
            None => is("new product").into(),
        };
        let st = step(
            format!("nav:enter:{id}"),
            one("Design a {{v0}}", what),
            is(
                "Your CPO or CMO drafts it with a team that has room; or design it yourself in Products → New product.",
            ),
        );
        let act = draft(self.s, &id);
        self.push(Step {
            act,
            ..st.go("products", None)
        });
        // [#357] a second product needs engineers of its own: the plan hires them first
        let n = builders_missing(self.s);
        if n > 0.0 {
            let l = msg("Hire engineers for it: {{n}}", &[("n", n.into())]);
            let why = msg(
                "Each product needs about {{n}} engineers of its own; with fewer, the new one starves the old one.",
                &[("n", CREW.into())],
            );
            let open = |p: &&Product| p.frozen.is_none() && p.closing.is_none();
            let on = self.s.products.iter().find(open).map(|p| p.id.clone());
            let key = format!("jobs:fullstack:{}", text(n));
            self.hire_for(key, l, why, "fullstack", on.as_deref());
        }
        if !self.has("design") {
            let why = is("A new product needs design from day one.");
            self.hire("job:design", is("Hire a product designer"), why, "designer");
        }
    }
    fn tested(&mut self) {
        let open = |p: &&Product| !p.auto_pick && p.frozen.is_none() && p.closing.is_none();
        let all: Vec<Product> = self
            .s
            .products
            .iter()
            .filter(open)
            .take(3)
            .cloned()
            .collect();
        for p in &all {
            self.voted(
                p,
                "Build what {{v0}}'s users vote for",
                "Tested hits first, then the most-voted requests.",
            );
        }
        self.go(
            "nav:backlog",
            is("Let the backlog build the tested hits"),
            is(
                "Products → Backlog: keep “Build the most-wanted next” on, so hits go first and duds wait.",
            ),
            "products",
            Some(("prodtab", "backlog")),
        );
    }
    fn legal(&mut self, why: &str) {
        self.go(
            "nav:legal",
            is("Open Company → Legal"),
            is(why),
            "company",
            Some(("company", "legal")),
        );
    }
    fn contractors(&mut self) {
        let mut all: Vec<&Person> = at_risk(self.s).collect();
        all.sort_by(|a, b| b.salary.total_cmp(&a.salary));
        let fix = |p: &Person| {
            let cc = if p.mode.as_deref() == Some("remote") {
                &p.cc
            } else {
                work_country(self.s, p)
            };
            let eng = if has_entity(self.s, cc) {
                "employee"
            } else {
                "eor"
            };
            step(
                format!("contract:{}", p.id),
                msg(
                    "Sort out {{name}}'s contract",
                    &[("name", first_word(&p.name).into())],
                ),
                is(
                    "Move them onto an employee or EOR contract before an inspection does it for you.",
                ),
            )
            .go("company", Some(("company", "employment")))
            .act(json!({ "t": "setEng", "id": p.id, "eng": eng }))
        };
        let all: Vec<Step> = all.into_iter().take(3).map(fix).collect();
        for st in all {
            self.push(st);
        }
        self.go(
            "nav:employment",
            is("Review every contract in Company → Employment"),
            is("One inspection can cost back social security and fines for years."),
            "company",
            Some(("company", "employment")),
        );
    }
    fn desks(&mut self) {
        if let Some(x) = Desks::new(self.s).best(self.s) {
            let desks = || ("desks", Value::from(*x.office.desks));
            let l = msg(
                "Buy {{name}} for the team ({{desks}} desks)",
                &[("name", x.office.name.clone().into()), desks()],
            );
            let why = msg(
                "For your team's own use, not as an investment: {{desks}} desks for {{price}} ({{upfront}} upfront, {{monthly}}/month). It adds the desks this plan needs.",
                &[
                    desks(),
                    ("price", euros(*x.office.price).into()),
                    ("upfront", euros(x.upfront).into()),
                    ("monthly", euros(x.monthly).into()),
                ],
            );
            let act = json!({ "t": "buyOffice", "id": x.office.id, "down": 0.4, "years": 15 });
            self.add(format!("buyoffice:{}", x.office.id), l, why, act);
        }
        self.go(
            "nav:offices",
            is("Compare office listings"),
            is("Company → Offices: rent desks or buy a space for your team to use."),
            "company",
            Some(("company", "offices")),
        );
    }
    fn launch(&mut self, p: Option<&Product>) {
        let Some(p) = p else { return };
        let name = || [("name", Value::from(p.name.clone()))];
        self.go(
            format!("nav:launch:{}", p.id),
            msg("Open {{name}} and check launch readiness", &name()),
            is(
                "Finish the MVP, clear missing industry rules, and launch when the expected value beats the bar.",
            ),
            "products",
            None,
        );
        if p.stage == "beta" && *p.bugs > 8.0 {
            let why = is("Bugs hold the projected press score down before launch.");
            self.bugs_first(p, 0.6, why);
        }
        self.voted(
            p,
            "Build what {{v0}}'s users vote for",
            "The most-voted features make a stronger launch.",
        );
        if p.stage != "live" {
            self.add(
                format!("launch:{}", p.id),
                msg("Launch {{name}} 1.0", &name()),
                is("Your CPO launches it once the beta is good enough. You can launch it sooner."),
                json!({ "t": "launch", "id": p.id }),
            );
        }
    }
    fn features(&mut self, p: Option<&Product>) {
        let Some(p) = p else { return };
        let why = is("Priorities 70% features, 20% bugs, 10% tech debt for the quarter.");
        self.features_first(p, "Set {{v0}} to features first", why);
        self.voted(
            p,
            "Build what {{v0}}'s users vote for",
            "Tested hits first, then the most-voted requests.",
        );
        self.go(
            "nav:backlog",
            is("Open the backlog"),
            is("Products → Backlog: see what's tested and what's waiting."),
            "products",
            Some(("prodtab", "backlog")),
        );
    }
    fn acquire(&mut self) {
        let id = self.o.act.as_ref().and_then(|a| a.get("id")?.as_str());
        let mut deals = self.s.world.iter().flat_map(|w| w.deals.iter().flatten());
        let deal = deals.find(|d| Some(d.id.as_str()) == id);
        let deal = deal.map(|d| (d.id.clone(), d.name.clone(), *d.price));
        if let Some((id, name, price)) = deal {
            self.add(
                format!("dd:{id}"),
                one("Due diligence on {{v0}}", name.clone()),
                is("Learn the real margin before paying."),
                json!({ "t": "dueDiligence", "id": id }),
            );
            self.add(
                format!("buy:{name}"),
                two("Buy {{v0}} for {{v1}}", name.clone(), euros(price)),
                is("If the margin checks out."),
                json!({ "t": "buyCompany", "id": id }),
            );
        }
        self.go(
            "nav:deals",
            is("Compare the companies for sale"),
            is("Ranking → Buy companies."),
            "world",
            Some(("world", "buy")),
        );
    }
}
/// A job post at the usual pay.
pub fn post(s: &GameState, role: &str, team: &str) -> Json {
    json!({
        "t": "postJob",
        "role": role,
        "lvl": 2,
        "sal": Num(s.job_market(role, 2.0)),
        "remote": "hybrid",
        "lang": "",
        "chan": "board",
        "team": team,
    })
}
/// Contractors an inspection could rule employees.
pub fn at_risk(s: &GameState) -> impl Iterator<Item = &Person> {
    let staff = s.people.iter().filter(|p| !is_founder(p));
    staff.filter(|p| risk(s, p) >= 0.08)
}

/// [M119] People of a role hired since this quarter's plan, and posts open now.
pub fn progress(s: &GameState, role: &str) -> (f64, f64) {
    let since = s.exec.as_ref().map_or(*s.day, |e| *e.day);
    let hired = |p: &&Person| p.role == role && *p.hired >= since;
    let hired = s.people.iter().filter(hired).count() as f64;
    let open = s.jobs.iter().filter(|j| j.role == role);
    let open = open.fold(0.0, |a, j| a + j.count.map_or(1.0, |n| n.0));
    (hired, open)
}
/// A number in a step's key: `jobs:qa:3`.
pub fn number(part: Option<&str>) -> f64 {
    part.map_or(f64::NAN, |x| match x {
        "" => 0.0,
        _ => x.parse().unwrap_or(f64::NAN),
    })
}
/// Whether a step is done: ticked, or the company is there already.
pub fn step_done(s: &mut GameState, st: &Step) -> bool {
    if st.done == Some(true) {
        return true;
    }
    if let Some(id) = st.key.strip_prefix("advisor:") {
        return advice_done(s, id);
    }
    let s = &*s;
    let mut parts = st.key.split(':');
    let (kind, a, b) = (parts.next(), parts.next(), parts.next());
    let (kind, a) = (kind.unwrap_or_default(), a.unwrap_or_default());
    let product = |id: &str| s.products.iter().find(|p| p.id == id);
    let p = product(a);
    let share = |of: fn(&Product) -> f64, least: f64| {
        p.is_some_and(|p| {
            let x = &p.priorities;
            of(p) / (*x.features + *x.bugs + *x.debt).max(0.01) >= least
        })
    };
    let let_out = |id: &str| {
        let o = s.offices.iter().find(|o| o.id == id);
        o.is_none_or(|o| {
            let whole = o.sublet.as_ref().is_some_and(|x| x.whole == Some(true));
            o.letting.is_some() || whole
        })
    };
    let person = || s.people.iter().find(|p| p.id == a);
    match kind {
        "feat" => share(|p| *p.priorities.features, 0.65),
        "prio" => {
            let want = b.map_or(0.5, |b| number(Some(b)));
            share(|p| *p.priorities.bugs, want - 0.02)
        }
        "debt" => share(|p| *p.priorities.debt, 0.35),
        "price" => {
            let want = number(b);
            p.is_some_and(|p| (*p.price - want).abs() <= (want * 0.02).max(0.01))
        }
        "autopick" => p.is_some_and(|p| p.auto_pick),
        "autoclients" => s.auto_clients.as_ref().is_some_and(|a| a.on),
        "platform" => {
            let mut duties = s.teams.iter().flat_map(|t| t.duties.iter().flatten());
            duties.any(|d| d == "ops")
        }
        "dd" => {
            let mut deals = s.world.iter().flat_map(|w| w.deals.iter().flatten());
            deals.any(|d| d.id == a && d.dd == Some(true))
        }
        "buy" => s.subs.iter().flatten().any(|x| x.name == a),
        "closeposts" => s.jobs.is_empty(),
        "nav" => match a {
            "costgap" if b == Some("even") => pace(s, 0.0).net >= 0.0,
            "costgap" => pace(s, 0.0).months >= EASY_MONTHS,
            "closestale" => stale_jobs(s).is_empty(),
            "focus" => product(b.unwrap_or_default()).is_none_or(|p| {
                let sales = p.focus.as_ref().and_then(|f| f.sales);
                sales.map_or(1.0, |v| v.0) >= 2.0
            }),
            "let" => let_out(b.unwrap_or_default()),
            "enter" => s.products.iter().any(|p| Some(p.cat.as_str()) == b),
            _ => false,
        },
        "buyoffice" => !s.office_market.iter().any(|l| l.id == a),
        "office" => !s.offices.iter().any(|o| o.id == a),
        "let" => let_out(a),
        "launch" => p.is_none_or(|p| p.stage == "live"),
        "contract" => person().is_none_or(|p| risk(s, p) < 0.08),
        "raise" if st.act.is_some() => {
            person().is_none_or(|p| *p.salary >= s.local_market(p, *p.level) * 0.92)
        }
        "raise" => s.rounds.iter().flatten().any(|r| r.k == a),
        "jobs" => {
            let (hired, open) = progress(s, a);
            let n = number(b);
            hired + open >= if n.is_nan() || n == 0.0 { 1.0 } else { n }
        }
        "job" => {
            let role = match a {
                "mkt" | "marketing" => "marketer",
                "design" => "designer",
                _ => a,
            };
            s.jobs.iter().any(|j| j.role == role)
        }
        "newteam" => {
            let name = st.key.strip_prefix("newteam:");
            s.teams.iter().any(|t| Some(t.name.as_str()) == name)
        }
        "clauses" => contracts_to_update(s) == 0.0,
        "perk" => !s.perks.iter().any(|x| x == a),
        "sub" => !s.subs.iter().flatten().any(|x| x.id == a),
        "freeze" => p.is_some_and(|p| p.frozen.is_some()),
        _ => false,
    }
}

/// [#357] Why nobody should start a step now.
pub fn hold(
    s: &mut GameState,
    goals: &[Okr],
    at: usize,
    st: &Step,
    posted: usize,
) -> Option<FeedText> {
    let act = st.act.as_ref()?;
    let read = |k: &str| act.get(k).and_then(Json::as_str).unwrap_or_default();
    let number = |k: &str| act.get(k).and_then(Json::as_f64);
    let because = |key: &str| Some(is(key).into());
    let poor = || {
        let n = ("n", SAFE_MONTHS.into());
        let key = "waiting: this salary would leave less than {{n}} months of money";
        Some(msg(key, &[n]).into())
    };
    let affords = |s: &GameState, extra: f64| pace(s, extra).months >= SAFE_MONTHS;
    let id = read("id").to_owned();
    match read("t") {
        "postJob" => {
            let (role, people) = (read("role"), s.people.len());
            let counted = st.key.starts_with("jobs:");
            if crate::layoffs::hiring_freeze(s) {
                return because("no new posts within three months of job cuts");
            }
            if s.jobs.len() >= 4 + people.div_ceil(15) || posted >= 2 + people / 25 {
                return because(
                    "enough posts are open already; this one goes out when there's room",
                );
            }
            if counted && role == "support" && overstaffed(s) {
                return because("support already keeps up with every ticket");
            }
            let builds = crate::needs::duty_of(role) == "build";
            if counted && builds && goals[at].kind != "enter" && !build_has_room(s) {
                return because("your products don't need more builders now");
            }
            if !affords(s, promised(s) + number("sal").unwrap_or(0.0) * 1.3) {
                return poor();
            }
        }
        "dueDiligence" if *s.cash < 20_000.0 => {
            return because("not enough cash for the due diligence");
        }
        "raise" => {
            let p = s.people.iter().find(|p| p.id == id);
            let more = p.map(|p| *p.salary * number("pct").unwrap_or(10.0) * 0.013);
            if more.is_some_and(|x| !affords(s, x)) {
                return poor();
            }
        }
        "newProduct" => {
            let building =
                |p: &Product| p.stage == "dev" && p.frozen.is_none() && p.closing.is_none();
            if months_left(s) < SAFE_MONTHS {
                return because("a new product needs six months of money first");
            }
            if s.products.iter().any(building) {
                return because("one new product at a time: finish the one being built");
            }
            if crate::draft::free_builders(s).is_none() {
                return because(
                    "another product needs three engineers of its own; hire builders first",
                );
            }
        }
        "launch" => {
            let p = s.products.iter().find(|p| p.id == id);
            let judged = p.filter(|p| {
                matches!(p.stage.as_str(), "dev" | "beta")
                    && p.frozen.is_none()
                    && p.closing.is_none()
            });
            if judged.is_some_and(|p| !crate::products::good_to_launch(s, p)) {
                return because("not ready to launch yet");
            }
        }
        _ => {}
    }
    // two goals asking for opposite things on the same product: bugs first while they hurt
    if st.key.starts_with("feat:") {
        let p = s.products.iter().find(|p| p.id == id && *p.bugs > 8.0)?;
        let key = format!("prio:{}:", p.id);
        let against = |(i, x): (usize, &Okr)| {
            let mut steps = x.steps.iter().flatten();
            i != at && x.end.is_none() && steps.any(|y| y.key.starts_with(&key))
        };
        if goals.iter().enumerate().any(against) {
            let name = ("name", p.name.clone().into());
            return Some(msg("another goal has {{name}} on bugs first", &[name]).into());
        }
    }
    None
}
/// What the open posts will cost a month, with the employer's part.
pub fn promised(s: &GameState) -> f64 {
    let each = |j: &crate::state::JobPost| *j.sal * j.count.map_or(1.0, |n| n.0) * 1.3;
    s.jobs.iter().fold(0.0, |a, j| a + each(j))
}
