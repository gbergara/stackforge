//! What happened in a quarter: its numbers, the news worth telling, the leadership's goals and a word from each chief.
//! The quarterly mail and the all-hands page tell it from here.
use serde::Serialize;

use crate::advisor::Report;
use crate::closing::{before_tax, recurring};
use crate::crew::{department, is_founder};
use crate::exec::coo_for;
use crate::feed::{FeedText, Value, join, msg};
use crate::goals::{ideas_tested, least_secure, measure, product_managers, score};
use crate::hr::legal;
use crate::js::{Date, compact, euros, fixed, grouped, round};
use crate::json::Num;
use crate::ma_history::deals;
use crate::outsourcing::is_outsourcing;
use crate::planning::worries;
use crate::plans::at_risk;
use crate::runway::pace;
use crate::staff::{SEATS, seat_holder, seat_name};
use crate::state::{
    FeedMessage, FundingRound, GameState, GameStateStageHistory, MonthClose, Okr, Product,
    ProductHist,
};
use crate::tables::tables;

const MONTHS: [&str; 12] = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];
/// Quarters the page goes back.
const SHOWN: usize = 121;

fn is(key: &str) -> FeedMessage {
    msg(key, &[])
}
fn s_if(many: bool) -> Value {
    if many { "s" } else { "" }.into()
}
fn staff(s: &GameState) -> f64 {
    s.people.iter().filter(|p| !is_founder(p)).count() as f64
}
fn year_quarter(d: Date) -> (i64, i64) {
    let (y, m, _) = d.parts();
    (y, (m - 1) / 3)
}
fn name_of(y: i64, q: i64) -> String {
    format!("{y} Q{}", q + 1)
}
fn before(y: i64, q: i64) -> (i64, i64) {
    if q == 0 { (y - 1, 3) } else { (y, q - 1) }
}
/// Every quarter since the game began, the newest first.
pub fn quarters(s: &GameState) -> Vec<String> {
    let (Some(now), Some(first)) = (s.date(), Date::new(&s.start, 0.0)) else {
        return Vec::new();
    };
    let first = year_quarter(first);
    let all = std::iter::successors(Some(year_quarter(now)), |&(y, q)| Some(before(y, q)));
    let all = all.take_while(|x| *x >= first).take(SHOWN);
    all.map(|(y, q)| name_of(y, q)).collect()
}

#[derive(Serialize)]
struct Month {
    l: String,
    rev: f64,
    cost: f64,
}
#[derive(Serialize)]
struct Moment {
    id: String,
    name: String,
    day: Num,
}
#[derive(Serialize)]
struct Promotion {
    id: String,
    name: String,
    to: String,
    day: Num,
}
#[derive(Serialize)]
struct Leaver {
    id: String,
    kind: String,
}
#[derive(Serialize)]
struct Launch {
    name: String,
    what: &'static str,
    day: Num,
}
#[derive(Serialize)]
struct Shipped {
    product: String,
    feature: String,
    day: Num,
}
#[derive(Serialize)]
struct Job {
    client: String,
    pay: Num,
}
#[derive(Serialize)]
struct Jobs {
    n: usize,
    pay: f64,
    late: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    biggest: Option<Job>,
}
/// An office taken, bought or given up, or a subsidiary registered.
#[derive(Serialize)]
struct Place {
    what: &'static str,
    name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    city: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    cc: Option<String>,
    day: Num,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Acquisition {
    key: String,
    name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    cc: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    city: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    founded: Option<Num>,
    #[serde(skip_serializing_if = "Option::is_none")]
    what: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    price: Option<Num>,
    #[serde(skip_serializing_if = "Option::is_none")]
    heads: Option<Num>,
    products: Vec<String>,
    day: Num,
    kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    rationale: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    team_name: Option<String>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Quarter {
    pub q: String,
    from: f64,
    to: f64,
    /// not over yet
    live: bool,
    pub rev: f64,
    cost: f64,
    pub profit: f64,
    monthly: Vec<Month>,
    mrr_start: f64,
    mrr_end: f64,
    users: f64,
    users_start: f64,
    heads_start: f64,
    heads_end: f64,
    hires: Vec<Moment>,
    promos: Vec<Promotion>,
    leavers: Vec<Leaver>,
    launches: Vec<Launch>,
    shipped: Vec<Shipped>,
    gigs: Jobs,
    places: Vec<Place>,
    acquisitions: Vec<Acquisition>,
    stage_transitions: Vec<GameStateStageHistory>,
    rounds: Vec<FundingRound>,
    #[serde(skip_serializing_if = "Option::is_none")]
    rank_start: Option<Num>,
    #[serde(skip_serializing_if = "Option::is_none")]
    rank_end: Option<Num>,
    /// how much of its plan the leadership delivered, once it's reviewed
    #[serde(skip_serializing_if = "Option::is_none")]
    okr_avg: Option<Num>,
}

struct Span {
    from: f64,
    to: f64,
}
impl Span {
    fn has(&self, d: Num) -> bool {
        *d >= self.from && *d <= self.to
    }
    fn had(&self, d: Option<Num>) -> Option<Num> {
        d.filter(|d| self.has(*d))
    }
}
/// A number of the products on a day of the past.
fn on(s: &GameState, day: f64, of: fn(&ProductHist) -> Num) -> f64 {
    let last = |p: &Product| {
        let mut all = p.hist.iter().rev();
        all.find(|x| *x.d <= day).map_or(0.0, |x| *of(x))
    };
    s.products.iter().fold(0.0, |a, p| a + last(p))
}
fn by_day<T>(mut all: Vec<T>, day: fn(&T) -> Num) -> Vec<T> {
    all.sort_by(|a, b| day(a).total_cmp(&day(b)));
    all
}
fn launches(s: &GameState, span: &Span) -> Vec<Launch> {
    let mut all = Vec::new();
    for p in &s.products {
        let mut add = |what, day: Option<Num>| {
            all.extend(day.map(|day| Launch {
                name: p.name.clone(),
                what,
                day,
            }));
        };
        match span.had(p.acquired) {
            None => add("started", span.had(Some(p.created))),
            day => add("acquired", day),
        }
        add("beta", span.had(p.beta_day));
        add("launched", span.had(p.launch_day));
    }
    by_day(all, |x| x.day)
}
fn places(s: &GameState, span: &Span) -> Vec<Place> {
    let mut all = Vec::new();
    for (_, x) in s.prop_hist.iter().flat_map(|m| m.iter()) {
        if x.kind != "office" && x.kind != "cowork" {
            continue;
        }
        let place = |what, day| Place {
            what,
            name: x.name.split(',').next().unwrap_or_default().into(),
            city: x.city.clone(),
            cc: None,
            day,
        };
        if let Some(e) = x.ev.first().filter(|e| span.has(e.d)) {
            let what = if x.kind == "cowork" {
                "cowork"
            } else if e.t.starts_with("Bought") {
                "bought"
            } else {
                "leased"
            };
            all.push(place(what, e.d));
        }
        if let Some(d) = span.had(x.closed) {
            let sold = x.ev.last().is_some_and(|e| e.t.starts_with("Sold"));
            all.push(place(if sold { "sold" } else { "closed" }, d));
        }
    }
    let ours = s.entities.iter().flatten();
    let registered = ours.filter(|e| e.kind == "sub" && span.has(e.ready));
    all.extend(registered.map(|e| Place {
        what: "entity",
        name: String::new(),
        city: None,
        cc: Some(e.cc.clone()),
        day: e.ready,
    }));
    by_day(all, |x| x.day)
}
fn acquisitions(s: &GameState, span: &Span) -> Vec<Acquisition> {
    let mut all = Vec::new();
    for d in deals(s) {
        let told = |e: &&crate::state::MaEvent| {
            let kind = matches!(e.kind.as_str(), "bought" | "merged" | "sold" | "closed");
            kind && span.has(e.day)
        };
        let of = |k: &str| d.events.iter().filter(told).find(|e| e.kind == k);
        let first = d.events.iter().find(told);
        let Some(e) = of("merged").or_else(|| of("bought")).or(first) else {
            continue;
        };
        let came = e.employee_ids.as_ref().map_or(0, Vec::len);
        let name = |id: &String| {
            let p = s.products.iter().find(|p| p.id == *id)?;
            (!p.name.is_empty()).then(|| p.name.clone())
        };
        all.push(Acquisition {
            name: if d.target_name.is_empty() {
                "Acquired company".into()
            } else {
                d.target_name
            },
            heads: e.heads.or((came > 0).then_some(Num(came as f64))),
            products: if d.product_names.is_empty() {
                d.product_ids.iter().filter_map(name).collect()
            } else {
                d.product_names
            },
            day: e.day,
            kind: e.kind.clone(),
            key: d.key,
            cc: d.target_cc,
            city: d.target_city,
            founded: d.founded,
            what: d.what,
            price: d.price,
            rationale: d.rationale,
            team_name: d.team_name,
        });
    }
    by_day(all, |x| x.day)
}

impl Quarter {
    /// A quarter by its name; `None` for something else.
    pub fn new(s: &GameState, name: &str) -> Option<Self> {
        let (y, q) = name.split_once(" Q")?;
        let (y, q): (i64, i64) = (y.parse().ok()?, q.parse::<i64>().ok()? - 1);
        let today = s.date()?;
        let day_of = |d: Date| *s.day - today.days_since(d);
        let (next_y, next_q) = if q == 3 { (y + 1, 0) } else { (y, q + 1) };
        let end = day_of(Date::civil(next_y, next_q * 3 + 1, 1)) - 1.0;
        let live = *s.day <= end;
        let span = Span {
            from: day_of(Date::civil(y, q * 3 + 1, 1)).max(0.0),
            to: end.min(*s.day),
        };
        let first = (q.clamp(0, 3) * 3) as usize;
        let months = [0, 1, 2].map(|i| format!("{} {y}", MONTHS[first + i]));
        let (ty, tm, _) = today.parts();
        let this_month = format!("{} {ty}", MONTHS[(tm - 1) as usize]);
        let mut books: Vec<MonthClose> = s
            .monthly
            .iter()
            .filter(|m| months.contains(&m.label))
            .cloned()
            .collect();
        // the open month counts too, so far
        let open = live && months.contains(&this_month);
        if open && !books.iter().any(|m| m.label == this_month) {
            let sum = |all: &crate::json::Map<Num>| all.values().fold(0.0, |a, v| a + **v);
            books.push(MonthClose {
                label: this_month,
                rev: Num(sum(&s.books.rev)),
                cost: Num(sum(&s.books.exp)),
                books: s.books.clone(),
                ..MonthClose::default()
            });
        }
        let at = s.monthly.iter().position(|m| m.label == months[0]);
        let earlier = at.and_then(|i| s.monthly.get(i.checked_sub(1)?));
        let heads = |m: Option<&MonthClose>| m.and_then(|m| m.heads).map(|v| v.0);
        let exits = || s.exits.iter().flatten();
        let hired = s.people.iter().filter(|p| !is_founder(p));
        let mut hires: Vec<Moment> = hired
            .filter(|p| span.has(p.hired))
            .map(|p| Moment {
                id: p.id.clone(),
                name: p.name.clone(),
                day: p.hired,
            })
            .collect();
        hires.extend(exits().filter_map(|x| {
            Some(Moment {
                id: x.id.clone(),
                name: x.name.clone(),
                day: span.had(Some(Num(*x.d - *x.days)))?,
            })
        }));
        let promos = s.people.iter().flat_map(|p| {
            let log = p.log.iter().flatten();
            log.filter(|e| e.k == "promo" && span.has(e.d))
                .map(|e| Promotion {
                    id: p.id.clone(),
                    name: p.name.clone(),
                    to: e.t.strip_prefix("Promoted to ").unwrap_or(&e.t).into(),
                    day: e.d,
                })
        });
        let shipped = s.products.iter().flat_map(|p| {
            let done = p.features.iter().filter(|f| f.status == "done");
            done.filter_map(|f| {
                Some(Shipped {
                    product: p.name.clone(),
                    feature: f.name.clone(),
                    day: span.had(f.shipped)?,
                })
            })
        });
        let jobs = || s.gig_hist.iter().filter(|g| span.has(g.day));
        let biggest = jobs().reduce(|a, b| if b.pay > a.pay { b } else { a });
        let ranks = || s.world.iter().flat_map(|w| &w.rank_hist);
        let rank_start = ranks()
            .rfind(|x| *x[0] <= span.from)
            .or_else(|| ranks().find(|x| *x[0] >= span.from));
        let reviewed = s.exec.iter().flat_map(|e| &e.hist);
        let day_before = span.from - 1.0;
        Some(Self {
            q: name.into(),
            from: span.from,
            to: span.to,
            live,
            rev: books.iter().fold(0.0, |a, m| a + *m.rev),
            cost: books.iter().fold(0.0, |a, m| a + *m.cost),
            profit: books.iter().fold(0.0, |a, m| a + before_tax(m)),
            monthly: books
                .iter()
                .map(|m| Month {
                    l: m.label.split(' ').next().unwrap_or_default().into(),
                    rev: *m.rev,
                    cost: *m.cost,
                })
                .collect(),
            mrr_start: on(s, day_before, |x| x.mrr),
            mrr_end: if live {
                recurring(s)
            } else {
                on(s, span.to, |x| x.mrr)
            },
            users: if live {
                s.products.iter().fold(0.0, |a, p| a + *p.users)
            } else {
                on(s, span.to, |x| x.users)
            },
            users_start: on(s, day_before, |x| x.users),
            heads_start: heads(earlier)
                .or_else(|| heads(books.first()))
                .unwrap_or_else(|| staff(s)),
            heads_end: if live { None } else { heads(books.last()) }.unwrap_or_else(|| staff(s)),
            hires: by_day(hires, |x| x.day),
            promos: by_day(promos.collect(), |x| x.day),
            leavers: exits()
                .filter(|x| span.has(x.d))
                .map(|x| Leaver {
                    id: x.id.clone(),
                    kind: x.kind.clone(),
                })
                .collect(),
            launches: launches(s, &span),
            shipped: shipped.collect(),
            gigs: Jobs {
                n: jobs().count(),
                pay: jobs().fold(0.0, |a, g| a + *g.pay),
                late: jobs().filter(|g| g.late).count(),
                biggest: biggest.map(|g| Job {
                    client: g.client.clone(),
                    pay: g.pay,
                }),
            },
            places: places(s, &span),
            acquisitions: acquisitions(s, &span),
            stage_transitions: by_day(
                s.stage_history
                    .iter()
                    .flatten()
                    .filter(|e| span.has(e.day))
                    .cloned()
                    .collect(),
                |x| x.day,
            ),
            rounds: s
                .rounds
                .iter()
                .flatten()
                .filter(|r| span.has(r.day))
                .cloned()
                .collect(),
            rank_start: rank_start.map(|x| x[1]),
            rank_end: ranks().rfind(|x| *x[0] <= span.to).map(|x| x[1]),
            okr_avg: reviewed.into_iter().find(|h| h.q == name).map(|h| h.avg),
        })
    }
    fn quits(&self) -> usize {
        let quit = |x: &&Leaver| matches!(x.kind.as_str(), "resigned" | "poached");
        self.leavers.iter().filter(quit).count()
    }

    /// The news worth telling, the most important first.
    pub fn headlines(&self, s: &GameState, last: Option<&Self>) -> Vec<FeedMessage> {
        let mut h: Vec<(f64, FeedMessage)> = Vec::new();
        h.extend(self.acquisitions.iter().map(|x| bought(s, x)));
        for x in &self.rounds {
            let v = [
                ("inv", euros(*x.inv).into()),
                ("round", is(&x.l).into()),
                ("by", x.by.clone().into()),
                ("pre", euros(*x.pre).into()),
                ("pct", round((*x.inv / (*x.pre + *x.inv)) * 100.0).into()),
            ];
            let key = "🎉 Raised {{inv}} in the {{round}} from {{by}}, at {{pre}} pre-money ({{pct}}% of the company).";
            h.push((100.0, msg(key, &v)));
        }
        let mut new = |what: &str, weight, key| {
            let of = self.launches.iter().filter(|x| x.what == what);
            h.extend(of.map(|x| (weight, msg(key, &[("name", x.name.clone().into())]))));
        };
        new("launched", 90.0, "{{name}} launched.");
        let key = "{{name}} joined us through an acquisition.";
        new("acquired", 85.0, key);
        h.extend(self.places.iter().map(moved));
        let ranks = self.rank_start.zip(self.rank_end);
        let ranks = ranks.filter(|(a, b)| **a != 0.0 && **b != 0.0);
        let rank = ranks.map(|(a, b)| (*a - *b, *b));
        if let Some((up, now)) = rank.filter(|x| x.0 > 0.0) {
            let v = [("n", grouped(up).into()), ("rank", grouped(now).into())];
            let key = "Up {{n}} places in the world ranking, to #{{rank}}.";
            h.push((80.0, msg(key, &v)));
        }
        let (a, b) = (self.mrr_start, self.mrr_end);
        if a > 0.0 && b > a * 1.1 {
            let v = [
                ("pct", round((b / a - 1.0) * 100.0).into()),
                ("mrr", euros(b).into()),
            ];
            let key = "Recurring revenue grew {{pct}}%, to {{mrr}} a month.";
            h.push((75.0, msg(key, &v)));
        }
        if self.profit > 0.0 && last.is_some_and(|x| x.profit < 0.0) {
            h.push((70.0, is("Back in profit.")));
        }
        let (a, b) = (self.heads_start, self.heads_end);
        if b - a >= 3.0 {
            let v = [("a", a.into()), ("b", b.into())];
            h.push((60.0, msg("The team grew from {{a}} to {{b}} people.", &v)));
        }
        h.extend(self.work());
        if let Some(avg) = self.okr_avg {
            let v = [("pct", round(*avg * 100.0).into())];
            let key = "The executive team delivered {{pct}}% of the quarter's plan.";
            h.push((30.0, msg(key, &v)));
        }
        if let Some((up, _)) = rank.filter(|x| x.0 < 0.0) {
            let v = [("n", grouped(-up).into())];
            h.push((20.0, msg("Down {{n}} places in the world ranking.", &v)));
        }
        if self.quits() >= 3 {
            let v = [("n", (self.quits() as f64).into())];
            h.push((15.0, msg("{{n}} people quit or were hired away.", &v)));
        }
        h.sort_by(|a, b| b.0.total_cmp(&a.0));
        h.into_iter().map(|x| x.1).collect()
    }
    /// Features, client jobs and promotions.
    fn work(&self) -> Vec<(f64, FeedMessage)> {
        let mut h = Vec::new();
        let many = |n: usize| ("n", Value::from(n as f64));
        let list = || {
            let all = self.shipped.iter();
            let all: Vec<_> = all
                .map(|f| format!("{} ({})", f.feature, f.product))
                .collect();
            ("list", Value::from(all.join(", ")))
        };
        match self.shipped.len() {
            0 => {}
            1 => h.push((50.0, msg("1 feature shipped: {{list}}.", &[list()]))),
            n @ (2 | 3) => h.push((
                50.0,
                msg("{{n}} features shipped: {{list}}.", &[many(n), list()]),
            )),
            n => h.push((50.0, msg("{{n}} features shipped.", &[many(n)]))),
        }
        if let Some(big) = &self.gigs.biggest {
            let pay = ("pay", euros(self.gigs.pay).into());
            let job = if self.gigs.n == 1 {
                msg("1 client job delivered for {{pay}}.", &[pay])
            } else {
                let key = "{{n}} client jobs delivered for {{pay}}; the biggest for {{client}}.";
                let client = ("client", big.client.clone().into());
                msg(key, &[many(self.gigs.n), pay, client])
            };
            h.push((40.0, job));
        }
        match self.promos.len() {
            0 => {}
            1 => h.push((35.0, is("1 promotion."))),
            n => h.push((35.0, msg("{{n}} promotions.", &[many(n)]))),
        }
        h
    }
}
/// The news of a company bought, merged, sold or closed.
fn bought(s: &GameState, x: &Acquisition) -> (f64, FeedMessage) {
    let more: Value = match x.what.as_ref().filter(|w| !w.is_empty()) {
        Some(w) => msg(" ({{v0}})", &[("v0", w.clone().into())]).into(),
        None => "".into(),
    };
    let or_none = |v: Option<Num>| v.map_or(0.0, |v| v.0);
    let n = x.products.len() as f64;
    let price = || ("price", Value::from(euros(or_none(x.price))));
    let mut v: Vec<(&str, Value)> = vec![("name", x.name.clone().into())];
    let joined = [
        ("what", more),
        ("heads", or_none(x.heads).into()),
        ("n", n.into()),
        ("v1", s_if(n != 1.0)),
    ];
    let (weight, key) = match x.kind.as_str() {
        "bought" => {
            v.extend(joined);
            v.push(price());
            (
                96.0,
                "🤝 We acquired {{name}}{{what}} for {{price}}: {{heads}} people and {{n}} product{{v1}} joined the group.",
            )
        }
        "merged" => {
            v.extend(joined);
            let us = s.company.as_ref().map(|c| c.name.clone());
            let us = us.filter(|n| !n.is_empty());
            let us = us.map_or_else(|| is("the company").into(), Value::from);
            v.push(("company", us));
            (
                96.0,
                "🤝 {{name}}{{what}} merged into {{company}}: {{heads}} people and {{n}} product{{v1}} joined us.",
            )
        }
        "sold" => {
            v.push(price());
            (70.0, "We sold {{name}} for {{price}}.")
        }
        _ => (40.0, "{{name}} was wound up."),
    };
    (weight, msg(key, &v))
}
/// The news of an office or a subsidiary.
fn moved(x: &Place) -> (f64, FeedMessage) {
    if let Some(cc) = &x.cc {
        let key =
            "We registered a subsidiary in {{country}}: we can employ people there ourselves.";
        let country = tables().country_name(cc).into();
        return (82.0, msg(key, &[("country", country)]));
    }
    let (weight, key) = match x.what {
        "bought" => (78.0, "We bought an office: {{name}}, in {{city}}."),
        "leased" => (72.0, "We moved into a new office: {{name}}, in {{city}}."),
        "cowork" => (45.0, "We took coworking desks at {{name}}, in {{city}}."),
        "sold" => (42.0, "We sold our office {{name}}, in {{city}}."),
        _ => (25.0, "We gave up {{name}}, in {{city}}."),
    };
    let city: Value = match x.city.as_deref().filter(|c| !c.is_empty()) {
        Some(c) => is(&crate::offices::city(c).l).into(),
        None => "".into(),
    };
    (
        weight,
        msg(key, &[("name", x.name.clone().into()), ("city", city)]),
    )
}

/// One of the leadership's goals, live or as it ended.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Goal {
    title: FeedText,
    kind: String,
    who_id: String,
    /// nobody once they have left
    who: Option<String>,
    seat: String,
    pct: f64,
    base: Num,
    now: Num,
    target: Num,
    /// done, of how many
    steps: [usize; 2],
    done: bool,
    note: Option<FeedMessage>,
}
#[derive(Default, Serialize)]
pub struct Goals {
    goals: Vec<Goal>,
    pub avg: Option<f64>,
    strategy: Option<FeedText>,
    why: Option<FeedText>,
    misread: Option<FeedText>,
}
/// [M120] A goal on headcount counts the group, as the world ranking does.
fn group_note(s: &GameState) -> FeedMessage {
    let subs = s.subs.iter().flatten().filter(|x| !is_outsourcing(x));
    let subs = subs.fold(0.0, |a, x| a + *x.heads);
    let more: Value = if subs > 0.0 {
        let v = [("sub", subs.into())];
        msg(" + {{sub}} at companies you acquired", &v).into()
    } else {
        "".into()
    };
    msg(
        "Counts the whole group, as the world ranking does: {{emp}} employees + you{{v1}}.",
        &[("emp", staff(s).into()), ("v1", more)],
    )
}
pub fn goals(s: &mut GameState, q: &str) -> Goals {
    let Some(e) = &s.exec else {
        return Goals::default();
    };
    let past = e.hist.iter().find(|h| h.q == q).cloned();
    let live = past.is_none() && e.q == q;
    let okrs: Vec<Okr> = match &past {
        Some(h) => h.okrs.clone(),
        None if live => {
            let picked = e.props.iter().filter(|o| e.picked.contains(&o.id));
            picked.cloned().collect()
        }
        None => Vec::new(),
    };
    let strategy = e.strategy.clone().filter(|_| live);
    let mut goals = Vec::new();
    for o in okrs {
        let (now, pct) = if live {
            let now = measure(s, &o);
            (Num(now), score(&o, now))
        } else {
            (o.end.unwrap_or(o.base), o.score.map_or(0.0, |v| v.0))
        };
        let steps = o.steps.as_deref().unwrap_or_default();
        let who = s.people.iter().find(|p| p.id == o.who);
        goals.push(Goal {
            who: who.map(|p| p.name.clone()),
            note: (o.kind == "heads").then(|| group_note(s)),
            steps: [
                steps.iter().filter(|x| x.done == Some(true)).count(),
                steps.len(),
            ],
            title: o.title,
            kind: o.kind,
            who_id: o.who,
            seat: o.seat,
            pct,
            base: o.base,
            now,
            target: o.target,
            done: !live,
        });
    }
    let n = goals.len() as f64;
    Goals {
        avg: (n > 0.0).then(|| goals.iter().fold(0.0, |a, g| a + g.pct) / n),
        goals,
        strategy: strategy.as_ref().map(|x| x.title.clone()),
        why: strategy.map(|x| x.why),
        misread: past.and_then(|h| h.misread),
    }
}

/// [M120] A word from a chief about their part of the quarter; an empty seat has nothing to say.
#[derive(Serialize)]
pub struct Note {
    d: &'static str,
    seat: &'static str,
    who: Option<String>,
    you: bool,
    lines: Vec<FeedMessage>,
}
struct Notes<'a> {
    s: &'a GameState,
    r: &'a Quarter,
    last: Option<&'a Quarter>,
    lines: Vec<FeedMessage>,
}
impl Notes<'_> {
    fn say(&mut self, key: &str, v: &[(&str, Value)]) {
        self.lines.push(msg(key, v));
    }
    fn ceo(&mut self) {
        let r = self.r;
        if let Some(x) = self.s.exec.as_ref().and_then(|e| e.strategy.as_ref()) {
            let v = [
                ("v0", x.title.clone().into()),
                ("why", x.why.clone().into()),
            ];
            self.say("Our focus: {{v0}}. {{why}}", &v);
        }
        let key = if r.profit >= 0.0 {
            "{{q}}: {{rev}} revenue, {{v0}} profit."
        } else {
            "{{q}}: {{rev}} revenue, {{v0}} loss."
        };
        let v = [
            ("q", r.q.clone().into()),
            ("rev", euros(r.rev).into()),
            ("v0", euros(r.profit.abs()).into()),
        ];
        self.say(key, &v);
        if let Some(x) = self.last.filter(|x| x.rev != 0.0) {
            let sign = if r.rev >= x.rev { "+" } else { "−" };
            let by = round((r.rev / x.rev - 1.0) * 100.0).abs();
            let v = [
                ("v0", format!("{sign}{}%", crate::js::text(by)).into()),
                ("q", x.q.clone().into()),
            ];
            self.say("Revenue is {{v0}} on {{q}}.", &v);
        }
        let Some(end) = r.rank_end.map(|x| x.0).filter(|x| *x != 0.0) else {
            return;
        };
        let start = r.rank_start.map_or(0.0, |x| x.0);
        let key = if start == 0.0 || start == end {
            "We're #{{n}} in the world."
        } else if end < start {
            "We're #{{n}} in the world, up {{by}} places."
        } else {
            "We're #{{n}} in the world, down {{by}} places."
        };
        let v = [
            ("n", grouped(end).into()),
            ("by", grouped((start - end).abs()).into()),
        ];
        let still = start == 0.0 || start == end;
        self.say(key, if still { &v[..1] } else { &v });
    }
    fn technology(&mut self) {
        let r = self.r;
        let n = ("n", (r.shipped.len() as f64).into());
        self.say("Features shipped: {{n}}.", &[n]);
        let new = r.launches.iter().filter(|x| x.what == "launched");
        let new: Vec<&str> = new.map(|x| x.name.as_str()).collect();
        if !new.is_empty() {
            let v = [("names", new.join(", ").into())];
            self.say("We launched {{names}}.", &v);
        }
        let bugs = round(self.s.products.iter().fold(0.0, |a, p| a + *p.bugs));
        let key = "Open bugs across our products: {{n}}.";
        self.say(key, &[("n", bugs.into())]);
    }
    fn market(&mut self) {
        let r = self.r;
        let v = [
            ("a", compact(r.users_start).into()),
            ("b", compact(r.users).into()),
        ];
        self.say("Users {{a}} → {{b}}.", &v);
        let v = [
            ("a", euros(r.mrr_start).into()),
            ("b", euros(r.mrr_end).into()),
        ];
        self.say("Recurring revenue {{a}} → {{b}} a month.", &v);
    }
    fn sales(&mut self) {
        let r = self.r;
        let v = [
            ("n", (r.gigs.n as f64).into()),
            ("pay", euros(r.gigs.pay).into()),
            ("late", (r.gigs.late as f64).into()),
        ];
        let key = "Client jobs delivered: {{n}}, for {{pay}}. Late: {{late}}.";
        self.say(key, &v);
        if let Some(x) = &r.gigs.biggest {
            let v = [
                ("client", x.client.clone().into()),
                ("pay", euros(*x.pay).into()),
            ];
            self.say("The biggest: {{client}}, {{pay}}.", &v);
        }
    }
    fn money(&mut self) {
        let r = self.r;
        let v = [
            ("a", euros(r.cost).into()),
            ("b", euros(r.rev).into()),
            ("c", euros(*self.s.cash).into()),
        ];
        let key = "Costs {{a}} against {{b}} revenue; cash today {{c}}.";
        self.say(key, &v);
        let left = pace(self.s, 0.0).months;
        if left.is_infinite() {
            self.say("We cover our costs every month.", &[]);
        } else {
            let left = if left > 120.0 {
                "120+".into()
            } else {
                fixed(left, 1)
            };
            let key = "Runway: {{v0}} months at today's pace.";
            self.say(key, &[("v0", left.into())]);
        }
        for x in &r.rounds {
            let v = [
                ("l", is(&x.l).into()),
                ("v0", euros(*x.inv).into()),
                ("by", x.by.clone().into()),
            ];
            self.say("We closed the {{l}}: {{v0}} from {{by}}.", &v);
        }
    }
    fn people(&mut self) {
        let r = self.r;
        let v = [
            ("a", r.heads_start.into()),
            ("b", r.heads_end.into()),
            ("v0", (r.hires.len() as f64).into()),
            ("v1", (r.leavers.len() as f64).into()),
            ("v2", (r.promos.len() as f64).into()),
        ];
        let key = "{{a}} → {{b}} people. Joined {{v0}}, left {{v1}}, promoted {{v2}}.";
        self.say(key, &v);
        let all = self.s.people.iter().filter(|p| !is_founder(p));
        let morale = match staff(self.s) {
            0.0 => 0.0,
            n => round(all.fold(0.0, |a, p| a + *p.morale) / n),
        };
        self.say("Average morale {{v0}}%.", &[("v0", morale.into())]);
        if morale < 45.0 {
            let key = "That's my top worry: pay against market and workload first.";
            self.say(key, &[]);
        }
    }
    fn law(&mut self) {
        let risky = at_risk(self.s).count() as f64;
        let suits = self.s.suits.iter().flatten();
        let open = suits.filter(|x| x.done.is_none()).count() as f64;
        let covered = legal(self.s);
        let v = [
            ("v0", round(covered * 100.0).into()),
            ("v1", risky.into()),
            ("v2", s_if(risky != 1.0)),
            ("v3", open.into()),
            ("v4", s_if(open != 1.0)),
        ];
        let key =
            "Legal coverage {{v0}}%: {{v1}} at-risk contractor{{v2}}, {{v3}} open case{{v4}}.";
        self.say(key, &v);
        if covered < 0.3 {
            let key = "With little in-house counsel, inspections and subsidiaries carry full risk and cost.";
            self.say(key, &[]);
        }
    }
    fn product(&mut self) {
        let managers = product_managers(self.s);
        let v = [
            ("v0", managers.into()),
            ("v1", s_if(managers != 1.0)),
            ("v2", ideas_tested(self.s).into()),
        ];
        let key = "{{v0}} product manager{{v1}}, {{v2}} ideas tested so far.";
        self.say(key, &v);
        match self.r.shipped.len() {
            0 => self.say("No features shipped this quarter.", &[]),
            n => {
                let key = "Features shipped this quarter: {{v0}}.";
                self.say(key, &[("v0", (n as f64).into())]);
            }
        }
    }
    fn security(&mut self) {
        let all = self.s.people.iter().filter(|p| !is_founder(p));
        let engineers = all.filter(|p| department(&p.role) == "security").count() as f64;
        let breaches = self.s.breaches.iter().flatten().count() as f64;
        let v = [
            ("v0", least_secure(self.s).into()),
            ("v1", engineers.into()),
            ("v2", s_if(engineers != 1.0)),
            ("v3", breaches.into()),
            ("v4", s_if(breaches != 1.0)),
        ];
        let key = "Security maturity of the least secure live product: {{v0}}%. {{v1}} security engineer{{v2}}, {{v3}} breach{{v4}} on record.";
        self.say(key, &v);
        if engineers == 0.0 {
            let key = "No security engineers yet: the seat proposes the hire, but no security work happens until one joins.";
            self.say(key, &[]);
        }
    }
    fn operations(&mut self) {
        let w = coo_for(self.s, &self.r.q);
        let v = [
            ("v0", (w.done as f64).into()),
            ("v1", s_if(w.done != 1)),
            ("v2", (w.pending as f64).into()),
        ];
        let key =
            "Carried {{v0}} plan step{{v1}} for empty seats this quarter; {{v2}} still waiting.";
        self.say(key, &v);
        if w.seats > 0 {
            let v = [("v0", (w.seats as f64).into()), ("v1", s_if(w.seats != 1))];
            let key = "Covering {{v0}} empty seat{{v1}} on the executive team.";
            self.say(key, &v);
        }
    }
    fn strategist(&mut self, problems: usize) {
        if problems == 0 {
            let key = "I see no problem that needs a plan across the company.";
            return self.say(key, &[]);
        }
        let n = ("n", (problems as f64).into());
        self.say("Problems I see across the company: {{n}}.", &[n]);
    }
}
pub fn notes(s: &mut GameState, r: &Quarter, last: Option<&Quarter>, goals: &Goals) -> Vec<Note> {
    let seen = Report::new(s).seen(s, None);
    let worries = worries(&seen);
    let s = &*s;
    let mut out = Vec::new();
    for (d, usual) in SEATS {
        let who = seat_holder(s, d);
        if who.is_none() && (s.people.len() as f64) < usual {
            continue;
        }
        let mut n = Notes {
            s,
            r,
            last,
            lines: Vec::new(),
        };
        match d {
            "exec" => n.ceo(),
            "eng" => n.technology(),
            "marketing" => n.market(),
            "sales" => n.sales(),
            "finance" => n.money(),
            "people" => n.people(),
            "legal" => n.law(),
            "product" => n.product(),
            "security" => n.security(),
            "coo" => n.operations(),
            _ if who.is_some() => n.strategist(seen.problems().count()),
            _ => {}
        }
        if let Some(p) = who {
            let theirs = goals.goals.iter().filter(|g| g.who_id == p.id);
            let theirs = theirs.map(|g| {
                let pct = round(g.pct * 100.0).into();
                msg(
                    "{{title}} {{pct}}%",
                    &[("title", g.title.clone().into()), ("pct", pct)],
                )
            });
            if let Some(all) = join("{{a}}; {{b}}", theirs.collect()) {
                n.say("My goals: {{v0}}.", &[("v0", all.into())]);
            }
            // [#352] the same worry the advisor and the Leadership screen show for this seat
            let worry = worries.iter().find(|w| w.0 == d);
            let worry = worry.and_then(|w| seen.problems().find(|f| f.id == w.1));
            if let Some(f) = worry {
                let v = [("v0", f.title.clone().into())];
                n.say("What worries me now: {{v0}}.", &v);
            }
        }
        out.push(Note {
            d,
            seat: seat_name(d).unwrap_or_default(),
            you: who.is_some_and(is_founder),
            who: who.map(|p| p.id.clone()),
            lines: n.lines,
        });
    }
    out
}

/// The all-hands page of a quarter.
#[derive(Serialize)]
pub struct Page {
    report: Quarter,
    /// the quarter before it, unless the game began in this one
    prev: Option<Quarter>,
    headlines: Vec<FeedMessage>,
    goals: Goals,
    notes: Vec<Note>,
    /// top performers so far, or the medals it closed with
    stars: Vec<crate::state::QStar>,
}
pub fn page(s: &mut GameState, name: &str) -> Option<Page> {
    let report = Quarter::new(s, name)?;
    let all = quarters(s);
    let at = all.iter().position(|q| q == name);
    let prev = at.and_then(|i| Quarter::new(s, all.get(i + 1)?));
    let goals = goals(s, name);
    Some(Page {
        headlines: report.headlines(s, prev.as_ref()),
        notes: notes(s, &report, prev.as_ref(), &goals),
        stars: if report.live {
            crate::allhands::stars(s)
        } else {
            let kept = s.q_stars.as_ref().and_then(|all| all.get(name));
            kept.cloned().unwrap_or_default()
        },
        report,
        prev,
        goals,
    })
}
