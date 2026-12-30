//! [M120] The quarterly all-hands: the closed quarter's top performers and its headlines
//! (`allHandsTick` in `src/engine/allhands.ts`; the acquisitions come from `maDeals` in `src/engine/maHistory.ts`).
use serde_json::json;

use crate::careers::{log_career, standings};
use crate::crew::{department, is_founder};
use crate::feed::{Value, feed, join, msg};
use crate::goals::{measure, score};
use crate::js::{Date, euros, grouped, pow, round};
use crate::json::Num;
use crate::outsourcing::is_outsourcing;
use crate::state::{FeedMessage, GameState, MaEvent, Product, ProductHist, QStar};
use crate::tables::tables;

const MEDALS: [&str; 3] = ["🥇", "🥈", "🥉"];
const MONTHS: [&str; 12] = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];
/// Quarters whose stars are kept.
const KEPT: usize = 40;
/// What an all-hands costs a head, in 1998.
const PER_HEAD: f64 = 10.0;

fn is(key: &str) -> FeedMessage {
    msg(key, &[])
}
fn s_if(many: bool) -> Value {
    if many { "s" } else { "" }.into()
}
fn group_of(dept: &str) -> &'static str {
    match dept {
        "eng" | "qa" => "Engineering",
        "design" => "Design",
        "support" => "Support",
        "marketing" => "Marketing",
        "sales" => "Sales",
        "ops" => "Operations",
        "product" => "Product",
        "finance" => "Finance",
        "people" => "People",
        _ => "Other",
    }
}
/// The best three of each organisation, or of each department outside one, by how far they stand out in their own.
fn stars(s: &GameState) -> Vec<QStar> {
    let all = standings(s);
    let mut out = Vec::new();
    for p in s.people.iter().filter(|p| !is_founder(p)) {
        let Some(x) = all.of(p) else { continue };
        let team = s.teams.iter().find(|t| t.members.contains(&p.id));
        let org = team.and_then(|t| s.orgs.iter().flatten().find(|o| o.teams.contains(&t.id)));
        out.push(QStar {
            id: p.id.clone(),
            name: p.name.clone(),
            role: p.role.clone(),
            group: org.map_or_else(|| group_of(department(&p.role)).into(), |o| o.name.clone()),
            pct: Num(x.pct),
            peers: Num(x.peers),
            why: String::new(),
        });
    }
    out.sort_by(|a, b| b.pct.total_cmp(&a.pct));
    let mut by: Vec<Vec<QStar>> = Vec::new();
    for x in out {
        match by.iter_mut().find(|g| g[0].group == x.group) {
            Some(g) if g.len() < MEDALS.len() => g.push(x),
            Some(_) => {}
            None => by.push(vec![x]),
        }
    }
    by.concat()
}

/// What is known about one company you bought, merged with, sold or closed.
struct Deal {
    key: String,
    events: Vec<MaEvent>,
}
fn add_to(list: &mut Option<Vec<String>>, x: &str) {
    let all = list.get_or_insert_default();
    if !all.iter().any(|y| y == x) {
        all.push(x.to_owned());
    }
}
fn known(x: Option<&String>) -> Option<&String> {
    x.filter(|x| !x.is_empty())
}
impl Deal {
    /// The first event that says it.
    fn first(&self, f: fn(&MaEvent) -> Option<&String>) -> Option<String> {
        self.events.iter().find_map(|e| known(f(e))).cloned()
    }
    fn price(&self) -> f64 {
        let deal = |e: &&MaEvent| matches!(e.kind.as_str(), "bought" | "merged");
        let last = self.events.iter().rev().filter(deal).find_map(|e| e.price);
        let any = || self.events.iter().find_map(|e| e.price);
        last.or_else(any).map_or(0.0, |v| v.0)
    }
    /// How many products came with it.
    fn products(&self, s: &GameState) -> usize {
        let count = |f: fn(&MaEvent) -> &Option<Vec<String>>, ok: &dyn Fn(&str) -> bool| {
            let mut all: Option<Vec<String>> = None;
            for x in self.events.iter().flat_map(|e| f(e).iter().flatten()) {
                if ok(x) {
                    add_to(&mut all, x);
                }
            }
            all.map_or(0, |a| a.len())
        };
        let live = |id: &str| s.products.iter().any(|p| p.id == id && !p.name.is_empty());
        match count(|e| &e.product_names, &|_| true) {
            0 => count(|e| &e.product_ids, &live),
            n => n,
        }
    }
}
/// Every company you dealt with, the newest first; what older saves don't record is worked out.
fn deals(s: &GameState) -> Vec<Deal> {
    let mut all: Vec<Deal> = Vec::new();
    let add = |all: &mut Vec<Deal>, key: String, e: MaEvent| match all
        .iter_mut()
        .find(|d| d.key == key)
    {
        Some(d) => d.events.push(e),
        None => all.push(Deal {
            key,
            events: vec![e],
        }),
    };
    let past = || s.ma_history.iter().flatten();
    for e in past().filter(|e| e.kind != "footprint") {
        let ids = [&e.sub_id, &e.target_id, &e.target_name];
        let key = ids.into_iter().flatten().next().unwrap_or(&e.id);
        add(&mut all, key.clone(), e.clone());
    }
    for x in s.subs.iter().flatten().filter(|x| !is_outsourcing(x)) {
        let same = |id: &Option<String>| id.as_ref() == Some(&x.id);
        let mut events = all.iter().flat_map(|d| &d.events);
        if events.any(|e| same(&e.sub_id) || same(&e.target_id)) {
            continue;
        }
        let names = x.items.iter().flatten().map(|t| t.name.clone());
        let e = MaEvent {
            day: x.since,
            kind: "bought".into(),
            target_id: Some(x.id.clone()),
            target_name: Some(x.name.clone()),
            what: x.what.clone(),
            price: Some(x.paid),
            heads: Some(x.heads),
            product_names: Some(names.collect()),
            sub_id: Some(x.id.clone()),
            ..MaEvent::default()
        };
        add(&mut all, x.id.clone(), e);
    }
    let office = |day: Num| {
        let mut all = s.offices.iter();
        all.find(|o| o.lease_to.is_some() && o.since == day)
    };
    let derived = |key: &str, day: Num, from: &Option<String>| MaEvent {
        day,
        kind: "merged".into(),
        target_id: Some(key.to_owned()),
        target_name: from.clone().or_else(|| office(day).map(|o| o.name.clone())),
        what: match known(from.as_ref()) {
            Some(_) => None,
            None => office(day).map(|o| o.name.clone()),
        },
        ..MaEvent::default()
    };
    let key_of = |deal: &Option<String>, from: &Option<String>, day: Num| {
        let named = deal.as_ref().or(from.as_ref()).cloned();
        named.unwrap_or_else(|| format!("acq:{}", crate::js::text(*day)))
    };
    let mut covered: Vec<&String> = past()
        .flat_map(|e| e.product_ids.iter().flatten())
        .collect();
    for p in &s.products {
        let Some(day) = p.acquired.filter(|_| !covered.contains(&&p.id)) else {
            continue;
        };
        covered.push(&p.id);
        let key = key_of(&p.acq_deal, &p.acq_from, day);
        if let Some(d) = all.iter_mut().find(|d| d.key == key) {
            add_to(&mut d.events[0].product_ids, &p.id);
            add_to(&mut d.events[0].product_names, &p.name);
            continue;
        }
        let with = s.people.iter().filter(|x| {
            let from = known(x.acq_from.as_ref());
            let other = known(x.acq_deal.as_ref());
            x.acquired == Some(day)
                && (x.acq_deal.as_ref() == Some(&key)
                    || (other.is_none() && (from.is_none() || x.acq_from == p.acq_from)))
        });
        let e = MaEvent {
            product_ids: Some(vec![p.id.clone()]),
            product_names: Some(vec![p.name.clone()]),
            employee_ids: Some(with.map(|x| x.id.clone()).collect()),
            ..derived(&key, day, &p.acq_from)
        };
        add(&mut all, key, e);
    }
    for p in s.people.iter().filter(|p| !is_founder(p)) {
        let Some(day) = p.acquired else { continue };
        let mut staff = all.iter().flat_map(|d| &d.events);
        if staff.any(|e| e.employee_ids.iter().flatten().any(|id| *id == p.id)) {
            continue;
        }
        let key = key_of(&p.acq_deal, &p.acq_from, day);
        if let Some(d) = all.iter_mut().find(|d| d.key == key) {
            add_to(&mut d.events[0].employee_ids, &p.id);
            continue;
        }
        let e = MaEvent {
            employee_ids: Some(vec![p.id.clone()]),
            ..derived(&key, day, &p.acq_from)
        };
        add(&mut all, key, e);
    }
    for d in &mut all {
        d.events.sort_by(|a, b| a.day.total_cmp(&b.day));
    }
    let name = |d: &Deal| {
        d.first(|e| e.target_name.as_ref())
            .or_else(|| d.first(|e| e.what.as_ref()))
    };
    all.sort_by(|a, b| {
        let day = |d: &Deal| d.events[0].day;
        day(b)
            .total_cmp(&day(a))
            .then_with(|| name(a).cmp(&name(b)))
    });
    all
}

/// A closed quarter.
struct Quarter {
    name: String,
    from: f64,
    to: f64,
    months: [String; 3],
}
impl Quarter {
    fn has(&self, d: Num) -> bool {
        *d >= self.from && *d <= self.to
    }
    fn had(&self, d: Option<Num>) -> bool {
        d.is_some_and(|d| self.has(d))
    }
}
/// The quarter that ended yesterday, on the first day of a new one.
fn just_closed(s: &GameState) -> Option<Quarter> {
    let today = s.date()?;
    let (y, m, d) = today.parts();
    if d != 1 || (m - 1) % 3 != 0 {
        return None;
    }
    let (y, q) = if m == 1 {
        (y - 1, 3)
    } else {
        (y, (m - 1) / 3 - 1)
    };
    let start = Date::civil(y, q * 3 + 1, 1);
    let first = (q * 3) as usize;
    Some(Quarter {
        name: format!("{y} Q{}", q + 1),
        from: (*s.day - today.days_since(start)).max(0.0),
        to: *s.day - 1.0,
        months: [0, 1, 2].map(|i| format!("{} {y}", MONTHS[first + i])),
    })
}
/// The quarter's headlines, the most important first.
fn headlines(s: &GameState, q: &Quarter) -> Vec<FeedMessage> {
    let mut h: Vec<(f64, FeedMessage)> = Vec::new();
    let mut bought = Vec::new();
    for d in deals(s) {
        let told = |e: &&MaEvent| q.has(e.day) && e.kind != "footprint";
        let of = |k: &str| d.events.iter().filter(told).find(|e| e.kind == k);
        let first = d.events.iter().find(told);
        let Some(e) = of("merged").or_else(|| of("bought")).or(first) else {
            continue;
        };
        let staff = e.employee_ids.as_ref().map_or(0.0, |x| x.len() as f64);
        let what = d.first(|e| e.what.as_ref());
        let name = d.first(|e| e.target_name.as_ref()).or_else(|| what.clone());
        let name = name.unwrap_or_else(|| "Acquired company".into());
        let more: Value = match what {
            Some(w) => msg(" ({{v0}})", &[("v0", w.into())]).into(),
            None => "".into(),
        };
        let n = d.products(s) as f64;
        let price = || ("price", Value::from(euros(d.price())));
        let mut v: Vec<(&str, Value)> = vec![("name", name.into())];
        let joined = [
            ("what", more),
            ("heads", e.heads.map_or(staff, |x| x.0).into()),
            ("n", n.into()),
            ("v1", s_if(n != 1.0)),
        ];
        let (weight, key) = match e.kind.as_str() {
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
        bought.push((e.day, weight, msg(key, &v)));
    }
    bought.sort_by(|a, b| a.0.total_cmp(&b.0));
    h.extend(bought.into_iter().map(|(_, w, m)| (w, m)));
    for x in s.rounds.iter().flatten().filter(|r| q.has(r.day)) {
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
    let mut new = |day: fn(&Product) -> Option<Num>, weight, key| {
        let of = s.products.iter().filter(|p| q.had(day(p)));
        let mut all: Vec<_> = of.map(|p| (day(p).unwrap_or_default(), &p.name)).collect();
        all.sort_by(|a, b| a.0.total_cmp(&b.0));
        let say = |(_, n): (Num, &String)| (weight, msg(key, &[("name", n.clone().into())]));
        h.extend(all.into_iter().map(say));
    };
    new(|p| p.launch_day, 90.0, "{{name}} launched.");
    let key = "{{name}} joined us through an acquisition.";
    new(|p| p.acquired, 85.0, key);
    h.extend(places(s, q));
    ranking(s, q, &mut h);
    money(s, q, &mut h);
    people(s, q, &mut h);
    h.sort_by(|a, b| b.0.total_cmp(&a.0));
    h.into_iter().map(|x| x.1).collect()
}
/// Offices bought, taken and given up, and subsidiaries registered.
fn places(s: &GameState, q: &Quarter) -> Vec<(f64, FeedMessage)> {
    let mut all = Vec::new();
    for (_, x) in s.prop_hist.iter().flat_map(|m| m.iter()) {
        if x.kind != "office" && x.kind != "cowork" {
            continue;
        }
        let city = x.city.as_deref().filter(|c| !c.is_empty());
        let at = || match city {
            Some(c) => is(&crate::offices::city(c).l).into(),
            None => Value::from(""),
        };
        let name = || Value::from(x.name.split(',').next().unwrap_or_default());
        let mut add = |day: Num, weight, key| {
            all.push((day, weight, msg(key, &[("name", name()), ("city", at())])));
        };
        if let Some(e) = x.ev.first().filter(|e| q.has(e.d)) {
            if x.kind == "cowork" {
                add(
                    e.d,
                    45.0,
                    "We took coworking desks at {{name}}, in {{city}}.",
                );
            } else if e.t.starts_with("Bought") {
                add(e.d, 78.0, "We bought an office: {{name}}, in {{city}}.");
            } else {
                add(
                    e.d,
                    72.0,
                    "We moved into a new office: {{name}}, in {{city}}.",
                );
            }
        }
        if let Some(d) = x.closed.filter(|d| q.has(*d)) {
            if x.ev.last().is_some_and(|e| e.t.starts_with("Sold")) {
                add(d, 42.0, "We sold our office {{name}}, in {{city}}.");
            } else {
                add(d, 25.0, "We gave up {{name}}, in {{city}}.");
            }
        }
    }
    let ours = s.entities.iter().flatten();
    for e in ours.filter(|e| e.kind == "sub" && q.has(e.ready)) {
        let key =
            "We registered a subsidiary in {{country}}: we can employ people there ourselves.";
        let v = [("country", tables().country_name(&e.cc).into())];
        all.push((e.ready, 82.0, msg(key, &v)));
    }
    all.sort_by(|a, b| a.0.total_cmp(&b.0));
    all.into_iter().map(|(_, w, m)| (w, m)).collect()
}
fn ranking(s: &GameState, q: &Quarter, h: &mut Vec<(f64, FeedMessage)>) {
    let all = || s.world.iter().flat_map(|w| &w.rank_hist);
    let before = all().rfind(|x| *x[0] <= q.from);
    let start = before.or_else(|| all().find(|x| *x[0] >= q.from));
    let end = all().rfind(|x| *x[0] <= q.to);
    let (Some(a), Some(b)) = (start.map(|x| *x[1]), end.map(|x| *x[1])) else {
        return;
    };
    if a == 0.0 || b == 0.0 {
        return;
    }
    let n = || ("n", Value::from(grouped((a - b).abs())));
    if b < a {
        let v = [n(), ("rank", grouped(b).into())];
        let key = "Up {{n}} places in the world ranking, to #{{rank}}.";
        h.push((80.0, msg(key, &v)));
    } else if b > a {
        h.push((20.0, msg("Down {{n}} places in the world ranking.", &[n()])));
    }
}
fn money(s: &GameState, q: &Quarter, h: &mut Vec<(f64, FeedMessage)>) {
    let on = |day: f64| {
        let last = |p: &Product| {
            let mut all = p.hist.iter().rev();
            all.find(|x: &&ProductHist| *x.d <= day)
                .map_or(0.0, |x| *x.mrr)
        };
        s.products.iter().fold(0.0, |a, p| a + last(p))
    };
    let (a, b) = (on(q.from - 1.0), on(q.to));
    if a > 0.0 && b > a * 1.1 {
        let v = [
            ("pct", round((b / a - 1.0) * 100.0).into()),
            ("mrr", euros(b).into()),
        ];
        let key = "Recurring revenue grew {{pct}}%, to {{mrr}} a month.";
        h.push((75.0, msg(key, &v)));
    }
    let jobs = || s.gig_hist.iter().filter(|g| q.has(g.day));
    let n = jobs().count() as f64;
    let Some(big) = jobs().reduce(|a, b| if b.pay > a.pay { b } else { a }) else {
        return;
    };
    let pay = ("pay", euros(jobs().fold(0.0, |a, g| a + *g.pay)).into());
    let job = if n == 1.0 {
        msg("1 client job delivered for {{pay}}.", &[pay])
    } else {
        let key = "{{n}} client jobs delivered for {{pay}}; the biggest for {{client}}.";
        let client = ("client", big.client.clone().into());
        msg(key, &[("n", n.into()), pay, client])
    };
    h.push((40.0, job));
}
fn people(s: &GameState, q: &Quarter, h: &mut Vec<(f64, FeedMessage)>) {
    let staff = s.people.iter().filter(|p| !is_founder(p)).count() as f64;
    let month = |l: &String| s.monthly.iter().position(|m| m.label == *l);
    let before = month(&q.months[0]).and_then(|i| s.monthly.get(i.checked_sub(1)?));
    let ours = || s.monthly.iter().filter(|m| q.months.contains(&m.label));
    let heads = |m: Option<&crate::state::MonthClose>| m.and_then(|m| m.heads).map(|v| v.0);
    let a = heads(before)
        .or_else(|| heads(ours().next()))
        .unwrap_or(staff);
    let b = heads(ours().next_back()).unwrap_or(staff);
    if b - a >= 3.0 {
        let v = [("a", a.into()), ("b", b.into())];
        h.push((60.0, msg("The team grew from {{a}} to {{b}} people.", &v)));
    }
    let done = |p: &&crate::state::Feature| p.status == "done" && q.had(p.shipped);
    let of = |p: &'_ Product| -> Vec<String> {
        let all = p.features.iter().filter(done);
        all.map(|f| format!("{} ({})", f.name, p.name)).collect()
    };
    let shipped: Vec<_> = s.products.iter().flat_map(of).collect();
    let n = shipped.len();
    let count = || ("n", Value::from(n as f64));
    let list = || ("list", Value::from(shipped.join(", ")));
    match n {
        0 => {}
        1 => h.push((50.0, msg("1 feature shipped: {{list}}.", &[list()]))),
        2 | 3 => h.push((
            50.0,
            msg("{{n}} features shipped: {{list}}.", &[count(), list()]),
        )),
        _ => h.push((50.0, msg("{{n}} features shipped.", &[count()]))),
    }
    let log = s.people.iter().flat_map(|p| p.log.iter().flatten());
    match log.filter(|e| e.k == "promo" && q.has(e.d)).count() {
        0 => {}
        1 => h.push((35.0, is("1 promotion."))),
        n => h.push((35.0, msg("{{n}} promotions.", &[("n", (n as f64).into())]))),
    }
    let plan = s.exec.iter().flat_map(|e| &e.hist).find(|x| x.q == q.name);
    if let Some(x) = plan {
        let v = [("pct", round(*x.avg * 100.0).into())];
        let key = "The executive team delivered {{pct}}% of the quarter's plan.";
        h.push((30.0, msg(key, &v)));
    }
    let left = s.exits.iter().flatten().filter(|x| q.has(x.d));
    let quits = left.filter(|x| matches!(x.kind.as_str(), "resigned" | "poached"));
    let quits = quits.count() as f64;
    if quits >= 3.0 {
        let v = [("n", quits.into())];
        h.push((15.0, msg("{{n}} people quit or were hired away.", &v)));
    }
}
/// How much of its goals for the quarter the leadership reached.
fn delivered(s: &mut GameState, q: &str) -> Option<f64> {
    let e = s.exec.as_ref()?;
    let all: Vec<f64> = if let Some(h) = e.hist.iter().find(|x| x.q == q) {
        h.okrs
            .iter()
            .map(|o| o.score.map_or(0.0, |v| v.0))
            .collect()
    } else if e.q == q {
        let picked = e.props.iter().filter(|o| e.picked.contains(&o.id));
        let goals: Vec<_> = picked.cloned().collect();
        let now = |o: &crate::state::Okr| score(o, measure(s, o));
        goals.iter().map(now).collect()
    } else {
        Vec::new()
    };
    let n = all.len() as f64;
    (n > 0.0).then(|| all.iter().fold(0.0, |a, v| a + v) / n)
}

/// On the first day of a quarter: medals for the one that closed, and an invitation to hold the all-hands.
pub fn all_hands(s: &mut GameState) {
    let Some(q) = just_closed(s).filter(|_| s.company.is_some() && *s.day >= 2.0) else {
        return;
    };
    if s.q_stars
        .as_ref()
        .is_some_and(|all| all.contains_key(&q.name))
    {
        return;
    }
    let best = stars(s);
    let kept = s.q_stars.get_or_insert_default();
    kept.insert(q.name.clone(), best.clone());
    if kept.len() > KEPT {
        let oldest = kept.iter().map(|(k, _)| k).min().cloned();
        oldest.map(|k| kept.shift_remove(&k));
    }
    let mut medal = 0;
    for (n, x) in best.iter().enumerate() {
        medal = if n > 0 && best[n - 1].group == x.group {
            medal + 1
        } else {
            0
        };
        if let Some(i) = s.people.iter().position(|p| p.id == x.id) {
            let place = medal + 1;
            let t = format!(
                "{} Top {place} in {} · {} all-hands",
                MEDALS[medal], x.group, q.name
            );
            log_career(s, i, "star", t, None);
        }
    }
    let staff = s.people.iter().filter(|p| !is_founder(p)).count() as f64;
    if staff == 0.0 {
        return;
    }
    let mut top = headlines(s, &q);
    top.truncate(3);
    let first = |i: &usize| *i == 0 || best[*i - 1].group != best[*i].group;
    let first = (0..best.len()).filter(first).take(4);
    let medals: Vec<_> = first
        .map(|i| format!("{} {} ({})", MEDALS[0], best[i].name, best[i].group))
        .collect();
    let goals: Value = match delivered(s, &q.name) {
        Some(v) => {
            let v = [("v0", round(v * 100.0).into())];
            msg(" Leadership delivered {{v0}}% of its goals.", &v).into()
        }
        None => "".into(),
    };
    let rest = best.len() - medals.len();
    let more: Value = if rest > 0 {
        msg(" and {{v0}} more", &[("v0", (rest as f64).into())]).into()
    } else {
        "".into()
    };
    let winners: Value = if medals.is_empty() {
        "".into()
    } else {
        let v = [("v0", medals.join(", ").into()), ("v1", more)];
        msg("\n\nTop performers: {{v0}}{{v1}}.", &v).into()
    };
    let cost = round((PER_HEAD * pow(1.025, s.year() - 1998.0) * staff) / 10.0) * 10.0;
    let said = join("{{a}} {{b}}", top).unwrap_or_else(|| is("A quiet quarter."));
    let body = msg(
        "{{v0}}{{v1}}{{v2}}\n\nCompany → All hands has the numbers, products, goals, notes from each C-level and the medals. Hold it to share them with everyone: {{v3}}, morale up to +3 for everyone.",
        &[
            ("v0", said.into()),
            ("v1", goals),
            ("v2", winners),
            ("v3", euros(cost).into()),
        ],
    );
    let head = msg("Your {{q}} all-hands is ready", &[("q", q.name.into())]);
    let hold = json!({ "t": "holdEvent", "k": "allhands" });
    let choices = vec![
        (is("Hold the all-hands"), hold),
        (is("Not this time"), json!({ "t": "noop" })),
    ];
    feed(s, "decision", head, body, Some(choices), None);
}
