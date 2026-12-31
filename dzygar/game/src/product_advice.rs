//! What your people say about one product: whether a beta is ready to launch, why users come and go and what to do about
//! it, and who to hire next. The screens ask for it by product (`src/engine/productAdvice.ts`).
use serde::Serialize;
use serde_json::json;

use crate::careers::role_label;
use crate::crew::{department, is_founder};
use crate::feed::{FeedText, Value, msg};
use crate::js::{euros, exp, fixed, grouped, pow, round};
use crate::json::{Json, Num};
use crate::needs::{Needs, new_team, support_need};
use crate::offers::adbudg;
use crate::outsourcing::security_rate;
use crate::plans::post;
use crate::products::{
    DEAL_SEATS, SOLID_REVIEW, deal_chance, deal_pace, expected, missing_rules, press_score, value,
    worst_part,
};
use crate::rivals::{leader_skill, openings, pulls};
use crate::rng::hash_gauss;
use crate::runway::{SAFE_MONTHS, pace};
use crate::split::ticket_rate;
use crate::staff::{my_seat, seat_holder};
use crate::state::{FeedMessage, GameState, Person, Product};

fn say(key: &str) -> FeedMessage {
    msg(key, &[])
}
fn one(key: &str, v: impl Into<Value>) -> FeedMessage {
    msg(key, &[("v0", v.into())])
}
fn waiting(p: &Product) -> f64 {
    *p.fx.backlog / ticket_rate(p).max(0.1)
}
fn stars(p: &Product) -> f64 {
    if *p.rating == 0.0 { 3.0 } else { *p.rating }
}
fn unless(yes: bool) -> impl Fn(FeedMessage) -> FeedText {
    move |m| if yes { m.into() } else { "".into() }
}

/// A button: do it, or open a tab of the product.
#[derive(Serialize)]
struct Move {
    l: FeedMessage,
    #[serde(skip_serializing_if = "Option::is_none")]
    act: Option<Json>,
    #[serde(skip_serializing_if = "Option::is_none")]
    tab: Option<&'static str>,
}
fn act(l: &str, act: Json) -> Move {
    Move {
        l: say(l),
        act: Some(act),
        tab: None,
    }
}
fn tab(l: &str, tab: &'static str) -> Move {
    Move {
        l: say(l),
        act: None,
        tab: Some(tab),
    }
}

// --- [#246] is a beta ready to launch?
#[derive(Serialize)]
struct Readiness {
    next: &'static str,
    why: FeedMessage,
    play: Move,
    /// who says so, and how well they read it
    by: Option<String>,
    skill: Option<f64>,
}
/// [#265] What one seat makes of it.
#[derive(Serialize)]
struct Voice {
    domain: &'static str,
    seat: &'static str,
    who: String,
    you: bool,
    skill: f64,
    path: &'static str,
    why: FeedMessage,
}
#[derive(Serialize)]
struct Council {
    path: &'static str,
    agree: usize,
    total: usize,
    conflict: bool,
    voices: Vec<Voice>,
    missing: Vec<&'static str>,
    choices: Vec<Choice>,
    #[serde(rename = "ceoNote")]
    note: FeedMessage,
}
#[derive(Serialize)]
struct Choice {
    path: &'static str,
    tradeoff: FeedMessage,
    play: Move,
}
#[derive(Serialize)]
pub struct Launch {
    ready: Option<Readiness>,
    council: Option<Council>,
}
pub fn launch(s: &GameState, id: &str) -> Launch {
    let p = s.products.iter().find(|p| p.id == id);
    Launch {
        ready: p.and_then(|p| readiness(s, p)),
        council: p.and_then(|p| council(s, p)),
    }
}
fn first_features(p: &Product) -> (usize, usize) {
    let all = p.features.iter().filter(|f| f.origin == "mvp");
    let done = all.clone().filter(|f| f.status == "done").count();
    (done, all.count())
}
fn readiness(s: &GameState, p: &Product) -> Option<Readiness> {
    if p.stage == "live" || p.frozen.is_some() || p.closing.is_some() {
        return None;
    }
    let (next, why, play) = assess(s, p);
    let mut seats = if next == "quality" {
        vec!["eng", "product", "marketing"]
    } else {
        vec!["product", "marketing", "eng"]
    };
    seats.extend(["coo", "exec"]);
    let by = seats.into_iter().filter_map(|x| seat_holder(s, x));
    let by = by.into_iter().find(|x| !is_founder(x));
    Some(Readiness {
        next,
        why,
        play,
        by: by.map(|x| x.id.clone()),
        skill: by.map(leader_skill),
    })
}
fn assess(s: &GameState, p: &Product) -> (&'static str, FeedMessage, Move) {
    let backlog = || tab("Open the backlog", "backlog");
    if p.stage == "dev" {
        let (done, total) = first_features(p);
        let why = msg(
            "Keep developing: {{done}} of {{total}} MVP features are complete. Finish them to enter beta.",
            &[
                ("done", (done as f64).into()),
                ("total", (total as f64).into()),
            ],
        );
        return ("develop", why, backlog());
    }
    if let Some(r) = missing_rules(s, p).next() {
        let why = msg(
            "Keep developing: the product still needs {{feature}} before it can win customers in its industry.",
            &[("feature", say(&r.f).into())],
        );
        return ("develop", why, backlog());
    }
    if *p.outage_days > 0.0 {
        return (
            "quality",
            say("Fix reliability first: an outage is still affecting the beta."),
            tab("Review reliability", "reliability"),
        );
    }
    let (score, wants, worth) = (press_score(s, p, 0.0), expected(s, p), value(s, p));
    let worth_text = || ("value", fixed(worth, 1).into());
    let wants_text = || ("expected", fixed(wants, 1).into());
    let score_text = || ("score", fixed(score, 1).into());
    let target = || ("target", fixed(SOLID_REVIEW, 1).into());
    if worth >= wants && score >= SOLID_REVIEW {
        return (
            "launch",
            msg(
                "Launch now: shipped feature value meets market expectations ({{value}} vs {{expected}}), and today's projected press score is {{score}}/10.",
                &[worth_text(), wants_text(), score_text()],
            ),
            act("Launch 1.0", json!({ "t": "launch", "id": p.id })),
        );
    }
    let weak = worst_part(s, p).0;
    if worth < wants && (score >= SOLID_REVIEW || weak == "features") {
        return (
            "features",
            msg(
                "Improve market appeal before launch: shipped feature value is {{value}} against {{expected}} expected in this market.",
                &[worth_text(), wants_text()],
            ),
            backlog(),
        );
    }
    let (why, play) = match weak {
        "support" => (
            msg(
                "Improve support before launch: the ticket queue is holding reviews back. The projected press score is {{score}}/10; aim for {{target}}.",
                &[score_text(), target()],
            ),
            tab("Review support", "sales"),
        ),
        "bugs" => (
            msg(
                "Fix bugs before launch: {{bugs}} are open, and the projected press score is {{score}}/10; aim for {{target}}.",
                &[score_text(), target(), ("bugs", round(*p.bugs).into())],
            ),
            if *p.priorities.bugs < 1.0 {
                let first = json!({ "t": "priorities", "id": p.id, "bugs": 1 });
                act("Raise bug-fix priority", first)
            } else {
                tab("Review the rating", "rating")
            },
        ),
        _ => (
            msg(
                "Improve technical quality first: with {{debt}}% technical debt, the projected press score is {{score}}/10; aim for {{target}}.",
                &[score_text(), target(), ("debt", round(*p.debt).into())],
            ),
            tab("Review the tech stack", "quality"),
        ),
    };
    ("quality", why, play)
}
fn path_name(path: &str) -> &'static str {
    match path {
        "launch" => "Launch now",
        "develop" => "Keep developing features",
        "quality" => "Fix quality and reliability",
        "gtm" => "Prepare go-to-market",
        _ => "Polish first",
    }
}
/// Each seat reads the beta from its own numbers and says what it would do; the CEO breaks ties.
fn council(s: &GameState, p: &Product) -> Option<Council> {
    if p.stage != "beta" || p.frozen.is_some() || p.closing.is_some() {
        return None;
    }
    let (score, wants, worth) = (press_score(s, p, 0.0), expected(s, p), value(s, p));
    let (weak, wait, usual) = (worst_part(s, p).0, waiting(p), p.usual_price());
    let (done, total) = first_features(p);
    let cash = pace(s, 0.0);
    let (solid, down, price) = (score >= SOLID_REVIEW, *p.outage_days > 0.0, *p.price);
    let bugs = || ("bugs", round(*p.bugs).into());
    let mut voices: Vec<Voice> = Vec::new();
    let mut missing = Vec::new();
    let mut hear = |domain, seat, needed: bool, path, why| match seat_holder(s, domain) {
        Some(x) => voices.push(Voice {
            domain,
            seat,
            who: x.id.clone(),
            you: is_founder(x),
            skill: leader_skill(x),
            path,
            why,
        }),
        None if needed => missing.push(seat),
        None => {}
    };
    let path = match () {
        () if done < total || worth < wants => "develop",
        () if solid => "launch",
        () => "polish",
    };
    let why = msg(
        "Shipped feature value {{value}} vs {{expected}} expected; {{done}}/{{total}} MVP features done.",
        &[
            ("value", fixed(worth, 1).into()),
            ("expected", fixed(wants, 1).into()),
            ("done", (done as f64).into()),
            ("total", (total as f64).into()),
        ],
    );
    hear("product", "CPO", true, path, why);
    let path = if worth < wants || !solid {
        "gtm"
    } else {
        "launch"
    };
    let why = msg(
        "Projected press score {{score}}/10 (solid from {{target}}); rating {{rating}}★.",
        &[
            ("score", fixed(score, 1).into()),
            ("target", fixed(SOLID_REVIEW, 1).into()),
            ("rating", fixed(*p.rating, 1).into()),
        ],
    );
    hear("marketing", "CMO", true, path, why);
    let path = match () {
        () if price < usual * 0.8 || price > usual * 1.25 => "gtm",
        () if solid => "launch",
        () => "polish",
    };
    let why = msg(
        "Price {{price}} vs market reference {{ref}} ({{pct}}%).",
        &[
            ("price", euros(price).into()),
            ("ref", euros(round(usual)).into()),
            ("pct", round((price / usual.max(1.0) - 1.0) * 100.0).into()),
        ],
    );
    hear("sales", "VP of Sales", true, path, why);
    let rough = matches!(weak, "bugs" | "quality" | "outages");
    let shaky = down || *p.bugs > 8.0 || *p.debt > 35.0 || rough;
    let why = msg(
        "{{bugs}} open bugs, {{debt}}% technical debt{{v1}}.",
        &[
            bugs(),
            ("debt", round(*p.debt).into()),
            (
                "v1",
                unless(down)(say(", outage affecting the beta")).into(),
            ),
        ],
    );
    let path = if shaky { "quality" } else { "launch" };
    hear("eng", "CTO", true, path, why);
    if cash.net < 0.0 || s.people.iter().any(|x| x.role == "accountant") {
        let short = cash.months < SAFE_MONTHS;
        let why = if cash.months < 99.0 {
            msg(
                "Runway {{run}} months at today's burn; a launch must not outrun cash.",
                &[("run", fixed(cash.months, 1).into())],
            )
        } else {
            one(
                "Cash is positive ({{v0}}); the launch can be funded from operations.",
                euros(*s.cash),
            )
        };
        let path = if short || !solid { "polish" } else { "launch" };
        hear("finance", "CFO", short, path, why);
    }
    let path = match () {
        () if wait > 2.0 || *p.bugs > 12.0 => "quality",
        () if solid => "launch",
        () => "gtm",
    };
    let why = msg(
        "Support queue wait ≈{{wait}} days; {{bugs}} bugs across the product.",
        &[("wait", fixed(wait, 1).into()), bugs()],
    );
    hear("coo", "COO", false, path, why);
    let mut support: Option<&Person> = None;
    let good = |x: &Person| *x.sk[3] + *x.lead;
    for x in s
        .people
        .iter()
        .filter(|x| x.role == "support" && !is_founder(x))
    {
        if support.is_none_or(|b| good(x) > good(b)) {
            support = Some(x);
        }
    }
    match support {
        Some(x) => voices.push(Voice {
            domain: "support",
            seat: "Support",
            who: x.id.clone(),
            you: false,
            skill: (0.5 * *x.sk[3] + 0.5 * *x.lead).min(100.0),
            path: if wait > 2.0 || *p.fx.backlog > 20.0 {
                "polish"
            } else {
                "launch"
            },
            why: msg(
                "Expected ticket load ≈{{rate}}/day; backlog {{n}} and ≈{{wait}} days' wait.",
                &[
                    ("rate", fixed(ticket_rate(p), 1).into()),
                    ("n", round(*p.fx.backlog).into()),
                    ("wait", fixed(wait, 1).into()),
                ],
            ),
        }),
        None => missing.push("Support"),
    }

    let mut votes: Vec<(&'static str, usize)> = Vec::new();
    for v in &voices {
        match votes.iter_mut().find(|x| x.0 == v.path) {
            Some(x) => x.1 += 1,
            None => votes.push((v.path, 1)),
        }
    }
    votes.sort_by_key(|x| std::cmp::Reverse(x.1));
    let tie = votes.len() > 1 && votes[0].1 == votes[1].1;
    let path = match votes.first() {
        Some((top, _)) if !tie => top,
        None => "polish",
        _ if solid => "launch",
        _ if down || matches!(weak, "bugs" | "outages") => "quality",
        _ if worth < wants => "develop",
        _ => "polish",
    };
    let agree = voices.iter().filter(|v| v.path == path).count();
    let count = |n: usize| Value::from(n as f64);
    let call = || ("path", say(path_name(path)).into());
    let total = voices.len();
    let note = if tie {
        msg(
            "Tie: the council split {{a}}–{{b}}; the CEO calls {{path}}.",
            &[("a", count(votes[0].1)), ("b", count(votes[1].1)), call()],
        )
    } else if agree == total {
        msg(
            "All {{n}} advisers agree: {{path}}.",
            &[("n", count(total)), call()],
        )
    } else {
        msg(
            "{{a}} of {{n}} advisers agree with the CEO's call: {{path}}.",
            &[("a", count(agree)), ("n", count(total)), call()],
        )
    };
    let conflict = agree < total;
    if let Some(x) = seat_holder(s, "exec") {
        voices.push(Voice {
            domain: "exec",
            seat: "CEO",
            who: x.id.clone(),
            you: is_founder(x),
            skill: leader_skill(x),
            path,
            why: note.clone(),
        });
    }
    let choice = |path, tradeoff, play| Choice {
        path,
        tradeoff: say(tradeoff),
        play,
    };
    Some(Council {
        path,
        agree,
        total,
        conflict,
        voices,
        missing,
        note,
        choices: vec![
            choice(
                "polish",
                "Improve rating and positioning before spending on launch; slower to charge.",
                tab("Review rating & positioning", "rating"),
            ),
            choice(
                "launch",
                "Start charging now; press and bugs risk an uneven first review.",
                act("Launch 1.0", json!({ "t": "launch", "id": p.id })),
            ),
            choice(
                "develop",
                "Raise delivered value while the market waits; no revenue yet.",
                tab("Open the backlog", "backlog"),
            ),
            choice(
                "quality",
                "Fewer bugs and outages before launch; delays release.",
                tab("Review quality & reliability", "quality"),
            ),
            choice(
                "gtm",
                "Positioning, pricing and press before launch; launch slips.",
                tab("Review sales & marketing", "sales"),
            ),
        ],
    })
}

// --- [M118] why users come and go

/// Days until advice you acted on is looked at again.
const LOOK_AGAIN: f64 = 30.0;
#[derive(Serialize)]
struct Play {
    l: FeedMessage,
    #[serde(skip_serializing_if = "Option::is_none")]
    act: Option<Json>,
    /// the screen to open, and its tabs
    #[serde(skip_serializing_if = "Option::is_none")]
    go: Option<(&'static str, Json)>,
    /// what the game remembers it by
    key: String,
    /// the day you did it, until it's looked at again on `again`
    done: Option<f64>,
    again: Option<f64>,
    /// already true, whoever did it
    covered: Option<Covered>,
}
#[derive(Serialize)]
struct Covered {
    text: FeedMessage,
    go: Option<(&'static str, Json)>,
}
#[derive(Serialize)]
struct Item {
    text: FeedMessage,
    plays: Vec<Play>,
}
#[derive(Serialize)]
pub struct Reading {
    who: String,
    skill: f64,
    items: Vec<Item>,
}
/// Who reads the market: the best marketing manager, or you if the seat is yours.
fn reader(s: &GameState) -> Option<&Person> {
    let mut best: Option<&Person> = None;
    let leads = s
        .people
        .iter()
        .filter(|p| department(&p.role) == "marketing" && p.track == "mgr" && *p.level >= 4.0);
    for p in leads {
        if best.is_none_or(|b| leader_skill(p) > leader_skill(b)) {
            best = Some(p);
        }
    }
    let me = || s.people.iter().find(|p| is_founder(p));
    best.or_else(|| (my_seat(s) == Some("marketing")).then(me).flatten())
}
/// A reader sees each number through noise, less of it the better they are (Green and Swets 1966). It's the same all
/// month for a product.
struct Eyes {
    skill: f64,
    month: String,
}
impl Eyes {
    fn new(s: &GameState, p: &Product, skill: f64) -> Self {
        let (y, m, _) = s.date().map_or((1996, 1, 1), |d| d.parts());
        Self {
            skill,
            month: format!("{y}-{}:{}", m - 1, p.id),
        }
    }
    fn blur(&self, key: &str, v: f64, most: f64) -> f64 {
        let luck = hash_gauss(&format!("{}:{key}", self.month));
        v * exp(most * (1.0 - self.skill / 100.0) * luck)
    }
    fn cause(&self, key: &str, v: f64) -> f64 {
        self.blur(key, v, 0.8)
    }
    fn number(&self, key: &str, v: f64) -> f64 {
        self.blur(&format!("n:{key}"), v, 0.3)
    }
}
struct Plays<'a> {
    s: &'a mut GameState,
    p: Product,
}
impl Plays<'_> {
    fn play(&self, k: Option<&str>, l: FeedMessage, act: Json) -> Play {
        let kind = act["t"].as_str().unwrap_or_default();
        let key = format!("{}:{}", self.p.id, k.unwrap_or(kind));
        let done = self.s.advice_done.as_ref().and_then(|all| all.get(&key));
        let done = done.map(|d| **d).filter(|d| *self.s.day - d < LOOK_AGAIN);
        Play {
            l,
            covered: covered(self.s, &self.p, &act),
            act: Some(act),
            go: None,
            key,
            again: done.map(|d| d + LOOK_AGAIN),
            done,
        }
    }
    fn open(&self, l: FeedMessage, screen: &'static str, tabs: Json) -> Play {
        Play {
            key: format!("{}:{}", self.p.id, l.key),
            l,
            act: None,
            go: Some((screen, tabs)),
            done: None,
            again: None,
            covered: None,
        }
    }
    /// Raises what a team does for the product, unless it's high already.
    fn high(&self, duty: &str, l: &str) -> Option<Play> {
        let p = &self.p;
        let now = p.focus.as_ref().and_then(|f| match duty {
            "build" => f.build,
            "support" => f.support,
            "marketing" => f.marketing,
            _ => f.sales,
        });
        if (p.frozen.is_some() && duty == "build") || now.map_or(1.0, |v| *v) >= 2.0 {
            return None;
        }
        let to = json!({ "t": "prodFocus", "id": p.id, "duty": duty, "v": 2 });
        Some(self.play(Some(&format!("focus-{duty}")), one(l, p.name.as_str()), to))
    }
    fn price(&self, k: &str, l: &str, to: f64) -> Play {
        let act = json!({ "t": "price", "id": self.p.id, "price": Num(to) });
        let l = msg(
            l,
            &[
                ("v0", euros(to).into()),
                ("name", self.p.name.as_str().into()),
            ],
        );
        self.play(Some(k), l, act)
    }
    fn split(&self, k: &str, l: &str, features: f64, bugs: f64) -> Play {
        let act = json!({
            "t": "priorities", "id": self.p.id, "features": features, "bugs": bugs, "debt": 0.1,
        });
        self.play(Some(k), say(l), act)
    }
    /// A job post, after a team for them when none fits.
    fn job(&mut self, k: &str, l: &str, role: &str) -> Vec<Play> {
        let id = self.p.id.clone();
        let mut all = Vec::new();
        if let Some(t) = new_team(self.s, role, Some(&id), false)
            && !self.s.teams.iter().any(|x| x.name == t.name)
        {
            let mut act = json!({ "t": "newDutyTeam", "name": t.name, "duties": [t.duty] });
            if let Some(pid) = &t.product {
                act["pid"] = json!(pid);
            }
            let l = one("Create a {{v0}} team", t.name.as_str());
            all.push(self.play(Some(&format!("team-{}", t.name)), l, act));
        }
        let act = post(self.s, role, &format!("auto:{id}:0"));
        all.push(self.play(Some(k), say(l), act));
        all
    }
}
/// What already covers a piece of advice, whoever did it: you, a leader, an earlier click.
fn covered(s: &GameState, p: &Product, act: &Json) -> Option<Covered> {
    let known = |text| Some(Covered { text, go: None });
    let name = || ("name", p.name.as_str().into());
    match act["t"].as_str()? {
        "freeze" if act["on"] == true => known(msg(
            "Development on {{name}} is frozen since {{v1}}",
            &[name(), ("v1", s.day_text(*p.frozen?).into())],
        )),
        "price" => {
            let to = act["price"].as_f64()?;
            let there = (*p.price - to).abs() <= (to * 0.03).max(0.01);
            let text = || {
                msg(
                    "{{name}} is already at {{v1}}",
                    &[name(), ("v1", euros(*p.price).into())],
                )
            };
            there.then(text).and_then(known)
        }
        "priorities" => {
            let near = |k: &str, now: Num| (*now - act[k].as_f64().unwrap_or(0.0)).abs() < 0.05;
            let set = near("bugs", p.priorities.bugs) && near("features", p.priorities.features);
            set.then(|| say("Those priorities are already set"))
                .and_then(known)
        }
        "postJob" => {
            let id = act["role"].as_str()?;
            let role = role_label(id).to_lowercase();
            let open: Vec<_> = s.jobs.iter().filter(|j| j.role == id).collect();
            if !open.is_empty() {
                let n = open.iter().map(|j| j.apps.len()).sum::<usize>();
                let one = open.len() == 1;
                return Some(Covered {
                    text: msg(
                        "{{v0}} {{role}} post{{v2}} open ({{n}} applicant{{v4}}); hire from it",
                        &[
                            (
                                "v0",
                                if one {
                                    "A".into()
                                } else {
                                    (open.len() as f64).into()
                                },
                            ),
                            ("role", role.into()),
                            (
                                "v2",
                                if one {
                                    " is".into()
                                } else {
                                    say("s are").into()
                                },
                            ),
                            ("n", (n as f64).into()),
                            ("v4", if n == 1 { "" } else { "s" }.into()),
                        ],
                    ),
                    go: Some(("team", json!({ "team": "hiring" }))),
                });
            }
            let mut newest: Option<&Person> = None;
            for x in s
                .people
                .iter()
                .filter(|x| x.role == id && *s.day - *x.hired < 60.0)
            {
                if newest.is_none_or(|b| *x.hired > *b.hired) {
                    newest = Some(x);
                }
            }
            let x = newest?;
            Some(Covered {
                text: msg(
                    "{{name}} joined as {{role}} {{v2}} days ago; the numbers catch up as they settle in",
                    &[
                        ("name", x.name.as_str().into()),
                        ("role", role.into()),
                        ("v2", (*s.day - *x.hired).into()),
                    ],
                ),
                go: Some(("team", json!({ "team": "people" }))),
            })
        }
        _ => None,
    }
}

pub fn reading(s: &mut GameState, id: &str) -> Option<Reading> {
    let p = s.products.iter().find(|p| p.id == id)?.clone();
    let lead = reader(s)?;
    let (who, skill) = (lead.id.clone(), leader_skill(lead));
    let w = p.fx.why.clone()?;
    let eyes = Eyes::new(s, &p, skill);
    let slow = eyes.cause("support", *w.support);
    let ads = eyes.cause("ads", *w.ads);
    let rating = eyes.cause("rating", w.rating.max(0.0));
    let pulled = eyes.cause("rivals", *w.rivals);
    let leave = *w.base + slow + ads + rating + pulled;
    let gone = *w.base + *w.support + *w.ads + *w.rating + *w.rivals;
    let net = *w.gain - gone;
    let full = *p.users / w.m.max(1.0);
    let part = |v: f64| Value::from(round((v / leave.max(1e-9)) * 100.0));
    let matters = |v: f64| v > leave * 0.2;
    let (frozen, usual, cat) = (p.frozen.is_some(), p.usual_price(), p.category());
    let label = cat.l.to_lowercase();
    let mut x = Plays { s, p };
    let mut items = Vec::new();
    let mut add = |text, plays: Vec<Play>| items.push(Item { text, plays });
    if net < 0.0 && full > 0.6 {
        let ours = |id: &str| x.s.products.iter().any(|q| q.cat == id);
        let next = openings(x.s).into_iter().find(|o| !ours(&o.cat.id));
        let mut plays = Vec::new();
        if let Some(o) = next {
            let l = one("Start a {{v0}}", o.cat.l.to_lowercase());
            plays.push(x.open(l, "products", json!({})));
        }
        plays.push(x.open(
            say("Companies for sale"),
            "world",
            json!({ "world": "buy" }),
        ));
        add(
            one(
                "The market is nearly full: {{v0}}% of the people who'd use a product like this, at your share, already do. Growth now means a new product or buying one.",
                round(full * 100.0),
            ),
            plays,
        );
    }
    if *w.hype < 0.9 {
        let act = json!({ "t": "freeze", "id": x.p.id, "on": true });
        let l = one("Freeze development on {{v0}}", x.p.name.as_str());
        add(
            msg(
                "Interest in {{v0}}s is past its peak ({{v1}}% of normal). Milk it: keep it running, stop investing in features.",
                &[("v0", label.into()), ("v1", round(*w.hype * 100.0).into())],
            ),
            vec![x.play(Some("freeze"), l, act)],
        );
    }
    let support = "Support priority High on {{v0}}";
    let build = "Development priority High on {{v0}}";
    if matters(slow) {
        let mut plays: Vec<_> = x.high("support", support).into_iter().collect();
        plays.extend(x.job("job-support", "Post a support job", "support"));
        let teams = json!({ "team": "teams" });
        plays.push(x.open(say("Give a team the support duty"), "team", teams));
        add(
            one(
                "Slow support drives about {{v0}}% of the people who leave. Another support person is the cheapest growth you can buy.",
                part(slow),
            ),
            plays,
        );
    }
    let cents = |v: f64| round(v * 100.0) / 100.0;
    if matters(ads) && x.p.ads() {
        let rate = cents(eyes.number("ad", x.p.best_ads())).max(0.01);
        add(
            msg(
                "The ad load drives about {{v0}}% of leavers. Each user is worth most over their stay at about {{v1}} a month.",
                &[("v0", part(ads)), ("v1", euros(rate).into())],
            ),
            vec![x.price("adrate", "Set the ad rate to {{v0}}", rate)],
        );
    }
    let all = pulls(x.s, cat);
    let whole = all.iter().fold(0.0, |a, v| a + v.1);
    let whole = if whole == 0.0 { 1.0 } else { whole };
    let theirs = |id: &str| x.s.rivals.iter().flatten().find(|r| r.id == id);
    let mut top = None;
    for (id, pull) in &all {
        if let Some(r) = theirs(id)
            && top.is_none_or(|(_, best)| *pull > best)
        {
            top = Some((r, *pull));
        }
    }
    if let Some((r, pull)) = top.filter(|_| matters(pulled)) {
        let ours = all.iter().find(|v| v.0 == x.p.id).map_or(0.0, |v| v.1);
        let share = |v: f64| Value::from(round((v / whole) * 100.0));
        let price = cents(eyes.number("match", x.p.price.min(*r.price * usual)));
        let text = msg(
            "{{name}} is pulling your users away ({{v1}}% of the market vs your {{v2}}%). Match their price, or ship what makes yours better.",
            &[
                ("name", r.name.as_str().into()),
                ("v1", share(pull)),
                ("v2", share(ours)),
            ],
        );
        let mut plays = Vec::new();
        if price < *x.p.price * 0.97 {
            plays.push(x.price("match", "Price {{name}} at {{v0}}", price));
        }
        if !frozen {
            plays.push(x.split("features", "Features first (70%)", 0.7, 0.2));
        }
        plays.extend(x.high("build", build));
        plays.extend(x.high("sales", "Sales priority High on {{v0}}"));
        add(text, plays);
    }
    if matters(rating) {
        let text = msg(
            "The rating ({{v0}}★) drives about {{v1}}% of leavers. {{v2}}",
            &[
                ("v0", fixed(stars(&x.p), 1).into()),
                ("v1", part(rating)),
                (
                    "v2",
                    say(if frozen {
                        " Development is frozen, so bugs stay: faster support softens it, or resume development."
                    } else {
                        " Fix what annoys people before adding more."
                    })
                    .into(),
                ),
            ],
        );
        let mut plays = Vec::new();
        if frozen {
            plays.extend(x.high("support", support));
            let l = one("Resume development on {{v0}}", x.p.name.as_str());
            let act = json!({ "t": "freeze", "id": x.p.id, "on": false });
            plays.push(x.play(Some("unfreeze"), l, act));
        } else {
            plays.push(x.split("bugs", "Bugs first (50%)", 0.4, 0.5));
            plays.extend(x.high("build", build));
            plays.extend(x.job("job-qa", "Post a QA job", "qa"));
        }
        add(text, plays);
    }
    let effort = x.p.gtm_avg.as_ref().map_or(0.0, |a| *a.marketing);
    let (now, then) = (reach(effort), reach(effort + 0.8));
    if then / now > 1.08 && full < 0.6 {
        let mut plays: Vec<_> = x
            .high("marketing", "Marketing priority High on {{v0}}")
            .into_iter()
            .collect();
        plays.extend(x.job("job-marketer", "Post a marketer job", "marketer"));
        add(
            msg(
                "Marketing multiplies how many people hear of {{name}} by ×{{v1}}; one more marketer would take it to ≈×{{v2}}.",
                &[
                    ("name", x.p.name.as_str().into()),
                    ("v1", fixed(now, 1).into()),
                    ("v2", fixed(then, 1).into()),
                ],
            ),
            plays,
        );
    }
    if !x.p.ads() && *x.p.price < usual * 0.75 {
        let to = round(eyes.number("raise", usual * 0.9));
        add(
            msg(
                "At {{v0}} you charge well under the market (≈{{v1}}).",
                &[
                    ("v0", euros(*x.p.price).into()),
                    ("v1", euros(round(usual)).into()),
                ],
            ),
            vec![x.price("raise", "Price at {{v0}}", to)],
        );
    }
    if items.is_empty() {
        let text = if net >= 0.0 {
            msg(
                "Healthy: about {{v0}} people join a month and {{v1}} leave. Keep the rating up and the market grows with you.",
                &[("v0", round(*w.gain).into()), ("v1", round(gone).into())],
            )
        } else {
            say("Normal churn: even happy users drift away. Nothing to fix right now.")
        };
        items.push(Item {
            text,
            plays: Vec::new(),
        });
    }
    Some(Reading { who, skill, items })
}

// --- [#226] who to hire next for a product's growth

/// Months until what a hire adds is counted.
const AHEAD: f64 = 6.0;
#[derive(Serialize)]
struct Hire {
    role: &'static str,
    /// what it adds a month by then, and what it costs with social security
    gain: f64,
    cost: f64,
}
#[derive(Serialize)]
pub struct NextHire {
    by: Option<String>,
    you: bool,
    skill: f64,
    months: f64,
    opts: Vec<Hire>,
    pick: Option<&'static str>,
    why: FeedMessage,
    /// the job post for the pick
    act: Option<Json>,
}
/// How many more people marketing reaches, from its effort (ADBUDG, Little 1970).
fn reach(effort: f64) -> f64 {
    1.0 + adbudg(effort, 0.0, 4.0, 1.4, 0.6)
}
/// One person's day in a department on this product: today's average, or a full-time 0.8.
fn a_head(s: &GameState, p: &Product, dept: &str, total: f64) -> f64 {
    let on = |x: &&Person| {
        let mut all = x.activities.iter().filter_map(|a| a.target.as_ref());
        department(&x.role) == dept
            && all.any(|t| t.kind == "product" && t.id.as_ref() == Some(&p.id))
    };
    let n = s.people.iter().filter(on).count();
    if n > 0 && total > 0.0 {
        (total / n as f64).max(0.3)
    } else {
        0.8
    }
}
/// Values each hire the same way, by the revenue it adds against its pay (marginal revenue product of labour).
pub fn next_hire(s: &mut GameState, id: &str) -> Option<NextHire> {
    let at = s.products.iter().position(|p| p.id == id)?;
    if s.products[at].stage == "dev" {
        return None;
    }
    let have = Needs::new(s).support_have(s, at);
    let s = &*s;
    let p = &s.products[at];
    let cat = p.category();
    let avg = p.gtm_avg.as_ref();
    let marketing = avg.map_or(*p.gtm.marketing, |a| *a.marketing);
    let sales = avg.map_or(*p.gtm.sales, |a| *a.sales);
    let faster = if *p.fx.churn == 0.0 { 1.0 } else { *p.fx.churn };
    let churn = (cat.churn * faster).clamp(0.005, 0.9);
    // of the users added each month, those still there by then
    let kept = (1.0 - pow(1.0 - churn, AHEAD)) / churn;
    let a_user = if *p.users > 0.0 {
        *p.mrr / *p.users
    } else {
        0.0
    };
    let lead = reader(s);
    let by = lead.or_else(|| s.people.iter().find(|x| is_founder(x)));
    let skill = by.map_or(50.0, leader_skill);
    let eyes = Eyes::new(s, p, skill);
    let social = 1.0 + security_rate(s.head_country(), s.year());
    let cost = |role: &str| round(s.job_market(role, 2.0) * social);

    let more = a_head(s, p, "marketing", *p.gtm.marketing);
    let new = p.fx.why.as_ref().and_then(|w| w.inn).map_or(0.0, |v| *v);
    let users = new * (reach(marketing + more) / reach(marketing) - 1.0);
    let marketer = Hire {
        role: "marketer",
        gain: round(eyes.cause("gtm:mkt", users * kept * a_user)),
        cost: cost("marketer"),
    };
    let more = a_head(s, p, "sales", *p.gtm.sales);
    let converts = |x: f64| 1.0 + adbudg(x, 0.0, if cat.b2b { 1.5 } else { 0.4 }, 1.2, 0.8);
    let converted = if p.ads() {
        0.0
    } else {
        *p.paying * *p.price * (converts(sales + more) / converts(sales) - 1.0)
    };
    let limit = deal_pace(s, p);
    let deals = |x: f64| 30.0 * deal_chance(cat, x, stars(p), limit);
    let deals = (deals(sales + more) - deals(sales)) * if cat.b2b { p.can_pay() } else { 1.0 };
    let from_deals = if cat.b2b {
        deals * DEAL_SEATS * *p.price * 0.8 * kept
    } else {
        deals * 1_500.0 * (1.0 + *p.users / 50_000.0)
    };
    let seller = Hire {
        role: "sales",
        gain: round(eyes.cause("gtm:sales", converted + from_deals)),
        cost: cost("sales"),
    };

    let (need, wait) = (support_need(p), waiting(p));
    let behind = ticket_rate(p) > 0.8 && need > have + 0.4;
    let money = |v: f64| Value::from(euros(v));
    let (pick, why) = if behind && (wait > 1.0 || churn > cat.churn * 1.1) {
        let why = msg(
            "Support first: customers wait {{wait}} days and leave faster for it. {{need}} effective agents would keep up with the tickets; {{have}} answer them now. New users would leave as fast as they come.",
            &[
                ("wait", fixed(wait, 1).into()),
                ("need", fixed(need, 1).into()),
                ("have", fixed(have, 1).into()),
            ],
        );
        (Some("support"), why)
    } else {
        let marketing_first = marketer.gain - marketer.cost >= seller.gain - seller.cost;
        let (best, other) = if marketing_first {
            (&marketer, &seller)
        } else {
            (&seller, &marketer)
        };
        if best.gain <= best.cost {
            let why = msg(
                "Neither pays for itself yet: six months on, another marketer would bring about {{mkt}} a month and another salesperson {{sales}}, against about {{cost}} a month in pay. Grow the product first (features, rating, price).",
                &[
                    ("mkt", money(marketer.gain)),
                    ("sales", money(seller.gain)),
                    ("cost", money(best.cost)),
                ],
            );
            (None, why)
        } else {
            let nums = [
                ("gain", money(best.gain)),
                ("cost", money(best.cost)),
                ("other", money(other.gain)),
                ("users", grouped(round(eyes.cause("gtm:mkt", users))).into()),
            ];
            let why = if marketing_first {
                msg(
                    "Another marketer: about {{users}} more users a month, worth about {{gain}} a month in six months, for {{cost}} a month. Another salesperson would add about {{other}}.",
                    &nums,
                )
            } else {
                msg(
                    "Another salesperson: about {{gain}} a month more in six months (more customers paying, more deals), for {{cost}} a month. Another marketer would add about {{other}}.",
                    &nums[..3],
                )
            };
            (Some(best.role), why)
        }
    };
    let room = p.fx.why.as_ref().map(|w| *w.m);
    let why = match room.filter(|m| pick != Some("support") && *m <= *p.users) {
        Some(m) => {
            let full = msg(
                "{{name}} already has more users than its share of the market (about {{m}}): marketing can't find new ones until you win share (rating, price, features) or the market grows.",
                &[
                    ("name", p.name.as_str().into()),
                    ("m", grouped(round(m)).into()),
                ],
            );
            msg("{{a}} {{b}}", &[("a", why.into()), ("b", full.into())])
        }
        None => why,
    };
    let support = Hire {
        role: "support",
        gain: 0.0,
        cost: cost("support"),
    };
    Some(NextHire {
        by: by.map(|x| x.id.clone()),
        you: lead.is_none_or(is_founder),
        skill,
        months: AHEAD,
        opts: vec![marketer, seller, support],
        act: pick.map(|role| post(s, role, &format!("auto:{id}:0"))),
        pick,
        why,
    })
}
