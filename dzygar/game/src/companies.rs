//! Companies you buy, merge or set up, and the clients of your outsourcing companies (`src/engine/acquisitions.ts`,
//! `src/engine/outsourcing.ts` and `src/engine/staffing.ts`).
use std::collections::HashSet;

use serde::{Deserialize, Serialize};

use crate::actions::{NewProduct, Reply, create};
use crate::applicants::applicant;
use crate::crew::is_founder;
use crate::deals::{COLORS, products_of};
use crate::desks;
use crate::employment::{known_entities, setup_cost, setup_days};
use crate::feed::{Value, feed, msg};
use crate::hiring::person;
use crate::insolvency::record_deal;
use crate::js::{euros, pow, round, text};
use crate::json::Num;
use crate::money::spend;
use crate::offices::{city, cycle};
use crate::outsourcing::is_outsourcing;
use crate::severance::{has_or_awaits, severance};
use crate::staff::top_role;
use crate::staffing;
use crate::state::{
    ActivityTarget, Allocation, Deal, Feature, FeedMessage, GameState, GameStateEntitie, JobPost,
    MaEvent, Office, Person, ProductHist, Sub, TargetProduct, Team,
};
use crate::subsidiaries::refresh;
use crate::tables::{City, tables};
use crate::world::big_money;

/// The most people a merger can take in at once.
pub const MERGE_MAX: f64 = 60.0;
/// The staff of a typical software company, about half of it engineering.
const MIX: [(&str, f64); 11] = [
    ("backend", 0.2),
    ("frontend", 0.14),
    ("fullstack", 0.12),
    ("mobile", 0.05),
    ("qa", 0.07),
    ("ops", 0.06),
    ("designer", 0.06),
    ("support", 0.12),
    ("sales", 0.08),
    ("marketer", 0.06),
    ("accountant", 0.04),
];
/// Staff in the costs of a company, and how much its sales follow its staff.
const STAFF: f64 = 0.7;
const ELASTICITY: f64 = 0.75;
const GOODWILL: f64 = 3_650.0;
const STANCES: [&str; 3] = ["value", "market", "premium"];
const TAKEN: &str = "There's already a company with that name.";
const GONE: &str = "That subsidiary is gone.";

#[derive(Clone, Deserialize)]
pub struct Settings {
    id: String,
    name: Option<String>,
    color: Option<String>,
    md: Option<String>,
    stance: Option<String>,
}

fn say(key: &str) -> Reply {
    Some(msg(key, &[]))
}
fn sub<'a>(s: &'a GameState, id: &str) -> Option<&'a Sub> {
    s.subs.iter().flatten().find(|x| x.id == id)
}
fn services<'a>(s: &'a GameState, id: &str) -> Option<&'a Sub> {
    sub(s, id).filter(|x| is_outsourcing(x))
}
fn change(s: &mut GameState, id: &str, f: impl FnOnce(&mut Sub)) {
    if let Some(x) = s.subs.iter_mut().flatten().find(|x| x.id == id) {
        f(x);
    }
}
fn cant_pay(s: &GameState, key: &str, cost: f64) -> Reply {
    let v = [("v0", euros(cost).into()), ("v1", euros(*s.cash).into())];
    (*s.cash < cost).then(|| msg(key, &v))
}

/// The product you get from a company, as it is.
fn take_over(s: &mut GameState, t: &TargetProduct) -> String {
    let done = |f: &&crate::state::TargetFeature| f.status == "done";
    let first = t.features.iter().filter(done).take(3);
    let o = NewProduct {
        name: t.name.clone(),
        cat: t.cat.clone(),
        model: t.model.clone(),
        stack: t.stack.clone(),
        features: first.map(|f| f.name.clone()).collect(),
        team: String::new(),
        industry: t.industry.clone(),
    };
    let id = create(s, o, &t.name);
    let day = *s.day;
    let mut features = Vec::with_capacity(t.features.len());
    for f in &t.features {
        let ready = f.status == "done";
        features.push(Feature {
            id: s.uid("ft"),
            name: f.name.clone(),
            status: if ready { "done" } else { "todo" }.into(),
            origin: "mvp".into(),
            votes: f.votes,
            shipped: ready.then_some(Num(day - 90.0)),
            ..Feature::default()
        });
    }
    let Some(p) = s.products.last_mut() else {
        return id;
    };
    let now = &t.actual;
    if let Some(c) = &t.color {
        p.color.clone_from(c);
    }
    p.stage.clone_from(&t.stage);
    let usual = *p.price;
    p.price = now.price;
    let paying = (*now.paying / now.users.max(1.0)).clamp(0.005, 0.5);
    p.conv = Num(if t.model == "ads" { 1.0 } else { paying });
    (p.users, p.paying, p.mrr, p.revenue) = (now.users, now.paying, now.mrr, now.revenue);
    p.stack_quality = now.stack_quality;
    (p.bugs, p.debt) = (now.bugs, now.debt);
    p.latent = Num(round(*now.bugs * 1.4));
    (p.rating, p.rating_now) = (now.rating, now.rating);
    p.votes = Num(200.0);
    p.rsum = Num(*now.rating * 200.0);
    p.uptime = now.uptime;
    p.outage_days = Num(0.0);
    p.features = features;
    p.tasks = None;
    let releases = t.history.iter().filter(|h| h.kind == "release").count() as f64;
    let major = round(1.0 + releases / 3.0).max(1.0);
    p.ver = [Num(major), Num(releases % 10.0), Num(0.0)];
    p.created = Num(day - 365.0 * 3.0);
    let launch = t.history.iter().find(|h| h.kind == "launch");
    p.launch_day = Some(Num(day - launch.map_or(730.0, |h| *h.ago_days)));
    if t.stage == "beta" {
        p.beta_day = Some(Num(day - 60.0));
    }
    p.acquired = Some(Num(day));
    let week = |w: &crate::state::TargetWeek| ProductHist {
        d: Num(day - *w.ago_weeks * 7.0),
        users: w.users,
        paying: Some(w.paying),
        mrr: w.mrr,
        rating: w.rating,
        bugs: w.bugs,
        debt: Some(w.debt),
        churn: Some(w.churn),
        ..ProductHist::default()
    };
    p.hist = t.weeks.iter().map(week).collect();
    p.changelog = Some(t.history.clone());
    p.fx.backlog = Num(round(*now.backlog * 2.0).max(0.0));
    if !usual.is_finite() || usual <= 0.0 {
        p.price = Num(now.price.max(1.0));
    }
    id
}
fn for_sale(x: &Sub) -> Deal {
    Deal {
        id: x.id.clone(),
        name: x.name.clone(),
        what: x.what.clone().unwrap_or_default(),
        rev: x.rev,
        heads: x.heads,
        products: x.products,
        g: x.g,
        items: x.items.clone(),
        ..Deal::default()
    }
}
/// Why a company buys another.
pub fn reason(
    s: &GameState,
    margin: f64,
    g: f64,
    products: f64,
    items: Option<&[TargetProduct]>,
) -> String {
    let items = items.unwrap_or_default();
    let known = |t: &TargetProduct| s.products.iter().any(|p| p.cat == t.cat);
    let why = if margin < 0.02 {
        "turnaround"
    } else if g >= 0.18 {
        "growth"
    } else if !items.is_empty() && !items.iter().any(known) {
        "market"
    } else if items.len() as f64 + products > 2.0 {
        "products"
    } else {
        "expansion"
    };
    why.into()
}

/// Its office becomes yours, with the rest of the lease to run: about 10 m² for each person.
fn their_office(s: &mut GameState, x: &Sub) -> Option<String> {
    let known = |c: &&String| tables().cities.get(c).is_some();
    let place = x.city.as_ref().filter(known).cloned().or_else(|| {
        let cc = x.cc.as_deref().unwrap_or_default();
        let all = tables().cities.rows.iter().filter(|c| c.cc == cc);
        let named = |c: &&City| Some(&c.l) == x.city.as_ref();
        let place = all.clone().find(named).or_else(|| all.clone().next());
        place.map(|c| c.id.clone())
    })?;
    let id = s.uid("of");
    let c = city(&place);
    let rent = round((c.rent * cycle(s, c) * *x.heads * 10.0) / 10.0) * 10.0;
    let left = round(s.rng().range(1.0, 4.0) * 365.0);
    s.offices.push(Office {
        id: id.clone(),
        kind: "office".into(),
        name: x.name.clone(),
        m2: Num(*x.heads * 10.0),
        desks: x.heads,
        cond: Num(60.0),
        rent: Num(rent),
        since: s.day,
        lease_to: Some(Num(*s.day + left)),
        city: place,
        ..Office::default()
    });
    if s.hq.is_empty() {
        s.hq.clone_from(&id);
    }
    // the company you bought is a local one: no set-up to pay
    if s.company.is_some() {
        if s.entities.is_none() {
            s.entities = Some(known_entities(s));
        }
        let day = s.day;
        let all = s.entities.get_or_insert_default();
        if !all.iter().any(|e| e.cc == c.cc) {
            all.push(GameStateEntitie {
                cc: c.cc.clone(),
                kind: "sub".into(),
                opened: day,
                ready: day,
            });
        }
    }
    Some(id)
}
/// Someone of the company, at their market pay and with their years there.
fn colleague(s: &mut GameState, x: &Sub, team: &str, office: Option<&String>, i: usize) -> Person {
    let mut u = (i as f64 + 0.5) / *x.heads;
    let mut role = "fullstack";
    for (r, w) in MIX {
        if u < w {
            role = r;
            break;
        }
        u -= w;
    }
    let lvl = if i == 0 { 4.0 } else { 1.0 + (i % 4) as f64 };
    let post = JobPost {
        id: "merge".into(),
        role: role.into(),
        lvl: Num(lvl),
        remote: "remote".into(),
        chan: "board".into(),
        team: team.into(),
        posted: s.day,
        from: x.cc.clone(),
        ..JobPost::default()
    };
    let a = applicant(s, &post);
    let ask = *a.ask;
    let mut p = person(s, &a.into(), role, ask);
    let mode = if office.is_some() { "onsite" } else { "remote" };
    p.mode = Some(mode.into());
    p.office = office.cloned();
    p.morale = Num(62.0);
    p.acquired = Some(s.day);
    p.acq_from = Some(x.name.clone());
    p.acq_deal = Some(x.id.clone());
    p.hired = Num(*s.day - round(s.rng().range(0.5, 6.0) * 365.0));
    if i == 0 {
        p.track = "mgr".into();
        p.level = Num(p.level.max(4.0));
    }
    p
}
/// Folds a company you own into yours: its products, people and office.
pub fn merge(s: &mut GameState, id: &str) -> Reply {
    let x = sub(s, id)?.clone();
    if is_outsourcing(&x) {
        return say(
            "An outsourcing subsidiary already shares your people and offices; there is nothing to merge in.",
        );
    }
    if *x.heads > MERGE_MAX {
        return Some(msg(
            "{{name}} has {{heads}} people: too many to fold in at once (up to {{MERGE_MAX}}). Keep it as a subsidiary.",
            &[
                ("name", x.name.into()),
                ("heads", x.heads.0.into()),
                ("MERGE_MAX", MERGE_MAX.into()),
            ],
        ));
    }
    let items = products_of(&for_sale(&x), s.year());
    let mut made = Vec::new();
    for t in &items {
        made.push(take_over(s, t));
        if let Some(p) = s.products.last_mut() {
            p.acq_from = Some(x.name.clone());
            p.acq_deal = Some(x.id.clone());
        }
    }
    let share = 1.0 / made.len() as f64;
    let works = |id: &String| Allocation {
        target: ActivityTarget {
            kind: "product".into(),
            id: Some(id.clone()),
        },
        share: Num(share),
        ..Allocation::default()
    };
    let mut team = Team {
        id: s.uid("tm"),
        name: x.name.clone(),
        color: COLORS[s.teams.len() % COLORS.len()].into(),
        alloc: made.iter().map(works).collect(),
        ..Team::default()
    };
    let office = their_office(s, &x);
    for i in 0..*x.heads as usize {
        let mut p = colleague(s, &x, &team.id, office.as_ref(), i);
        team.members.push(p.id.clone());
        let (cost, note) = desks::equip(s, &mut p);
        s.people.push(p);
        spend(s, "Office|Equipment", cost, note, true);
    }
    let (team_id, people) = (team.id.clone(), team.members.clone());
    s.teams.push(team);
    if let Some(all) = &mut s.subs {
        all.retain(|v| v.id != x.id);
    }
    let us: Value = match &s.company {
        Some(c) => c.name.clone().into(),
        None => msg("the company", &[]).into(),
    };
    let head = msg(
        "{{name}} is now part of {{v1}}",
        &[("name", x.name.clone().into()), ("v1", us)],
    );
    let body = msg(
        "Products joining: {{length}}. People joining: {{v2}}, in a new team called {{name}}, with their office. Review who stays on the Acquisitions screen: they keep their years of service, so letting someone go costs severance. Expect a rough first year: acquired staff leave about twice as often, and morale starts low.",
        &[
            ("length", (made.len() as f64).into()),
            ("v2", (people.len() as f64).into()),
            ("name", x.name.clone().into()),
        ],
    );
    feed(s, "good", head, body, None, None);
    let rationale = reason(s, *x.margin, *x.g, *x.products, Some(&items));
    let event = MaEvent {
        kind: "merged".into(),
        target_id: Some(x.id.clone()),
        target_name: Some(x.name.clone()),
        target_cc: x.cc.clone(),
        target_city: x.city.clone(),
        founded: x.founded,
        what: x.what.clone(),
        price: Some(x.paid),
        rev: Some(x.rev),
        heads: Some(x.heads),
        products: Some(x.products),
        product_ids: Some(made),
        product_names: Some(items.iter().map(|t| t.name.clone()).collect()),
        product_count: Some(Num(items.len() as f64)),
        employee_ids: Some(people),
        team_id: Some(team_id),
        team_name: Some(x.name),
        office_id: office,
        rationale: Some(rationale),
        sub_id: Some(x.id),
        status: Some("merged".into()),
        ..MaEvent::default()
    };
    record_deal(s, event);
    None
}

/// Buys a company for sale; a small one can join yours the same day.
pub fn buy(s: &mut GameState, id: &str, merged: bool) -> Reply {
    let world = s.world.as_ref();
    let deals = world.and_then(|w| w.deals.as_ref()).into_iter().flatten();
    let Some(d) = deals.into_iter().find(|d| d.id == id).cloned() else {
        return say("That deal is gone.");
    };
    let Some(company) = s.company.as_ref().map(|c| c.name.clone()) else {
        return say("Register a business first.");
    };
    let short = "It costs {{v0}}. Your business has {{v1}}.";
    if let Some(no) = cant_pay(s, short, *d.price) {
        return Some(no);
    }
    let cat = format!("Acquisitions|{}", d.name);
    spend(s, &cat, *d.price, d.what.clone(), true);
    if let Some(a) = s.assets.last_mut() {
        a.life = Num(GOODWILL);
    }
    let from = d.id.chars().count().saturating_sub(4);
    let tail: String = d.id.chars().skip(from).collect();
    let bought = format!("sub{}{tail}", text(*s.day));
    let items = products_of(&d, s.year());
    let day = s.day;
    s.subs.get_or_insert_default().push(Sub {
        id: bought.clone(),
        name: d.name.clone(),
        cc: Some(d.cc.clone()),
        what: Some(d.what.clone()),
        rev: d.rev,
        margin: d.margin,
        heads: d.heads,
        products: d.products,
        since: day,
        paid: d.price,
        g: d.g,
        earned: Some(Num(0.0)),
        city: Some(d.city.clone()),
        items: Some(items.clone()),
        founded: d.founded,
        ..Sub::default()
    });
    if let Some(w) = &mut s.world {
        if let Some(all) = &mut w.deals {
            all.retain(|v| v.id != d.id);
        }
        let firm = d.firm.as_ref().filter(|f| !f.is_empty());
        if let Some(f) = firm.and_then(|id| w.firms.iter_mut().find(|f| f.id == *id)) {
            f.gone = Some(day);
            f.fate = Some(format!("bought by {company}"));
        }
    }
    let head = msg("You bought {{name}}", &[("name", d.name.clone().into())]);
    if merged && *d.heads <= MERGE_MAX {
        let body = msg(
            "{{v0}} for {{what}}.",
            &[
                ("v0", euros(*d.price).into()),
                ("what", d.what.clone().into()),
            ],
        );
        feed(s, "good", head, body, None, None);
        return merge(s, &bought);
    }
    let margin = if d.dd == Some(true) {
        let known = round(*d.margin * 100.0);
        msg("Margin {{v0}}% (checked).", &[("v0", known.into())])
    } else {
        msg("You'll find out the real margin in the first months.", &[])
    };
    let body = msg(
        "{{v0}} for {{what}}: {{v2}} a year in revenue. Products: {{products}}. People: {{heads}}. {{v6}} The first year carries integration costs.",
        &[
            ("v0", euros(*d.price).into()),
            ("what", d.what.clone().into()),
            ("v2", big_money(*d.rev).into()),
            ("heads", d.heads.0.into()),
            ("products", d.products.0.into()),
            ("v6", margin.into()),
        ],
    );
    feed(s, "good", head, body, None, None);
    let rationale = reason(s, *d.margin, *d.g, *d.products, d.items.as_deref());
    let event = MaEvent {
        kind: "bought".into(),
        target_id: Some(bought.clone()),
        target_name: Some(d.name),
        target_cc: Some(d.cc),
        target_city: Some(d.city),
        founded: d.founded,
        what: Some(d.what),
        price: Some(d.price),
        rev: Some(d.rev),
        heads: Some(d.heads),
        products: Some(d.products),
        product_names: Some(items.iter().map(|t| t.name.clone()).collect()),
        product_count: Some(Num(items.len() as f64)),
        rationale: Some(rationale),
        sub_id: Some(bought),
        status: Some("subsidiary".into()),
        ..MaEvent::default()
    };
    record_deal(s, event);
    None
}
/// What letting some of a subsidiary's people go does to it.
#[derive(Clone, Copy, Serialize)]
pub struct Trim {
    /// how many leave
    pub n: f64,
    pub cost: f64,
    pub rev: f64,
    pub margin: f64,
}
/// Sales fall less than the staff (Cobb–Douglas); severance is the law's for someone with three years there.
pub fn trim_plan(s: &GameState, x: &Sub, n: f64) -> Trim {
    let n = round(n).min(*x.heads - 1.0).max(0.0);
    let k = (*x.heads - n) / x.heads.max(1.0);
    let (sales, margin) = (*x.rev, *x.margin);
    let typical = Person {
        salary: Num((sales * (1.0 - margin) * STAFF) / x.heads.max(1.0) / 12.0),
        hired: Num(*s.day - 3.0 * 365.0),
        cc: x.cc.clone().unwrap_or_else(|| "ES".into()),
        eng: Some("eor".into()),
        mode: Some("remote".into()),
        ..Person::default()
    };
    let cost = round(severance(s, &typical, false, false) * n);
    let rev = sales * pow(k, ELASTICITY);
    let costs = sales * (1.0 - margin) * (STAFF * k + (1.0 - STAFF) * (rev / sales.max(1.0)));
    let margin = (1.0 - costs / rev.max(1.0)).clamp(-0.5, 0.6);
    Trim {
        n,
        cost,
        rev,
        margin,
    }
}
/// The smallest cut that gets it past the review's thin margin, with the first year's integration costs in.
pub fn suggested_trim(s: &GameState, x: &Sub) -> Trim {
    if *x.heads < 2.0 {
        return trim_plan(s, x, 0.0);
    }
    let young = *s.day - *x.since < 365.0;
    let penalty = if young { 0.06 } else { 0.0 };
    let clears = |n: f64| {
        let p = trim_plan(s, x, n);
        p.margin - penalty >= 0.05 - 1e-9 || p.n >= *x.heads - 1.0
    };
    let (mut lo, mut hi) = (1.0, *x.heads - 1.0);
    while lo < hi {
        let mid = ((lo + hi) / 2.0_f64).floor();
        if clears(mid) {
            hi = mid;
        } else {
            lo = mid + 1.0;
        }
    }
    trim_plan(s, x, lo)
}
/// Lets some of a subsidiary's people go.
pub fn trim(s: &mut GameState, id: &str, n: f64) -> Reply {
    let x = sub(s, id)?.clone();
    if is_outsourcing(&x) {
        return say(
            "Its staff are real people in your teams: manage them from Team instead of the acquired-company trimmer.",
        );
    }
    let Trim {
        n,
        cost,
        rev,
        margin,
    } = trim_plan(s, &x, n);
    if n == 0.0 {
        return say("Keep at least one person.");
    }
    let k = (*x.heads - n) / *x.heads;
    if let Some(no) = cant_pay(
        s,
        "Severance would cost {{v0}}. Your business has {{v1}}.",
        cost,
    ) {
        return Some(no);
    }
    let note = format!("Severance at {}", x.name);
    spend(s, "Salaries|Severance", cost, note, false);
    change(s, id, |x| {
        x.heads = Num(*x.heads - n);
        x.rev = Num(rev);
        x.margin = Num(margin);
        x.lean = Some(Num(x.lean.map_or(1.0, |v| v.0) * k));
    });
    let head = msg(
        "{{name}} cut its staff by {{n}}",
        &[("name", x.name.into()), ("n", n.into())],
    );
    let body = msg(
        "Severance {{v0}}. Revenue now {{v1}} a year, margin {{v2}}%.",
        &[
            ("v0", euros(cost).into()),
            ("v1", big_money(rev).into()),
            ("v2", round(margin * 100.0).into()),
        ],
    );
    feed(s, "bad", head, body, None, None);
    None
}

/// A place where a team's people already work.
struct Place {
    cc: String,
    city: String,
    members: usize,
    desks: usize,
}
fn places(s: &GameState, t: &Team) -> Vec<Place> {
    let mut all: Vec<Place> = Vec::new();
    let mut add = |city: &str, cc: &str, desk: bool| {
        let at = all.iter().position(|l| l.cc == cc && l.city == city);
        let at = at.unwrap_or_else(|| {
            all.push(Place {
                cc: cc.into(),
                city: city.into(),
                members: 0,
                desks: 0,
            });
            all.len() - 1
        });
        all[at].members += 1;
        all[at].desks += usize::from(desk);
    };
    let of = |c: &str| tables().city_country(c);
    for id in &t.members {
        let Some(p) = s.people.iter().find(|p| p.id == *id) else {
            continue;
        };
        if p.mode.as_deref() == Some("remote") && !p.cc.is_empty() {
            let own = p.city.as_deref().filter(|c| !c.is_empty() && of(c) == p.cc);
            let office = || s.offices.iter().find(|o| of(&o.city) == p.cc);
            let office = || office().map(|o| o.city.as_str());
            let first = || {
                let mut all = tables().cities.rows.iter();
                all.find(|c| c.cc == p.cc).map(|c| c.id.as_str())
            };
            if let Some(c) = own.or_else(office).or_else(first) {
                add(c, &p.cc, false);
            }
            continue;
        }
        let at = p.office.as_ref().unwrap_or(&s.hq);
        let office = s.offices.iter().find(|o| o.id == *at);
        if let Some(o) = office.or_else(|| s.offices.iter().find(|o| o.id == s.hq)) {
            add(&o.city, of(&o.city), true);
            continue;
        }
        let base = s.company.as_ref().and_then(|c| c.city.as_deref());
        let base = base.unwrap_or(s.home_city());
        add(base, of(base), false);
    }
    all.sort_by(|a, b| {
        let most = b.members.cmp(&a.members).then(b.desks.cmp(&a.desks));
        most.then_with(|| a.cc.cmp(&b.cc))
            .then_with(|| a.city.cmp(&b.city))
    });
    all
}
fn delivers(t: &Team) -> bool {
    let clients = |a: &Allocation| {
        matches!(a.target.kind.as_str(), "contract" | "bizdev") && *a.share > 0.001
    };
    t.focus.as_deref() == Some("clients")
        || t.duties.iter().flatten().any(|d| d == "clients")
        || t.alloc.iter().any(clients)
}
struct Plan {
    team: usize,
    members: usize,
    city: String,
    cc: String,
}
/// Whether a team can work for an outsourcing company, and where that company would be.
fn plan(s: &GameState, team: &str, place: Option<&str>) -> Result<Plan, Reply> {
    let no = |key| Err(say(key));
    let Some(company) = &s.company else {
        return no("Register a business first.");
    };
    let Some(at) = s.teams.iter().position(|t| t.id == team) else {
        return no("That team is gone.");
    };
    let t = &s.teams[at];
    if t.sub.as_ref().is_some_and(|x| !x.is_empty()) {
        return no("This team already belongs to a subsidiary.");
    }
    if !delivers(t) {
        return no(
            "Only client-delivery teams can be spun out; product, Finance, PeopleOps and Legal teams stay in the parent company.",
        );
    }
    let find = |id: &String| s.people.iter().find(|p| p.id == *id);
    let members: Vec<&Person> = t.members.iter().filter_map(find).collect();
    if members.is_empty() {
        return no("This team has nobody in it.");
    }
    let leads = |p: &&&Person| {
        is_founder(p) || top_role(&p.role) || (p.track == "mgr" && *p.level >= TOP_MANAGER)
    };
    let leaders = members.iter().filter(leads).map(|p| p.name.as_str());
    let leaders: Vec<&str> = leaders.collect();
    if !leaders.is_empty() {
        return Err(Some(msg(
            "{{names}} must stay in the parent company: move them to another team first.",
            &[("names", leaders.join(", ").into())],
        )));
    }
    let builds = |a: &Allocation| a.target.kind == "product" && *a.share > 0.001;
    if t.alloc.iter().any(builds) {
        return no(
            "Move its product work to another team first: an outsourcing subsidiary delivers client work and services.",
        );
    }
    let known = places(s, t);
    let place = place.filter(|p| !p.is_empty());
    let chosen = match place {
        Some(key) => known.iter().find(|l| format!("{}:{}", l.cc, l.city) == key),
        None => known.first(),
    };
    if place.is_some() && chosen.is_none() {
        return no(
            "The subsidiary can't start there yet: move someone to an office there first, or make them remote in that country.",
        );
    }
    let (city, cc) = match chosen {
        Some(l) => (l.city.clone(), l.cc.clone()),
        None => {
            let city = company.city.as_deref().unwrap_or(s.home_city());
            (city.to_owned(), tables().city_country(city).to_owned())
        }
    };
    Ok(Plan {
        team: at,
        members: members.len(),
        city,
        cc,
    })
}
/// A client team that could become a company, or what stops it.
#[derive(Serialize)]
pub struct SpinOut {
    team: String,
    error: Option<FeedMessage>,
    /// where it could be based, the best first
    places: Vec<SpinPlace>,
}
#[derive(Serialize)]
struct SpinPlace {
    key: String,
    cc: String,
    city: String,
    members: usize,
    cost: f64,
}
pub fn spin_outs(s: &GameState) -> Vec<SpinOut> {
    let ours = |t: &&Team| t.sub.as_ref().is_none_or(String::is_empty) && delivers(t);
    let one = |t: &Team| {
        let (error, places) = match plan(s, &t.id, None) {
            Err(why) => (why, Vec::new()),
            Ok(p) => {
                let mut all = places(s, t);
                if all.is_empty() {
                    all.push(Place {
                        cc: p.cc,
                        city: p.city,
                        members: p.members,
                        desks: 0,
                    });
                }
                (None, all)
            }
        };
        let place = |l: Place| SpinPlace {
            key: format!("{}:{}", l.cc, l.city),
            cost: setup_cost(s, &l.cc),
            cc: l.cc,
            city: l.city,
            members: l.members,
        };
        SpinOut {
            team: t.id.clone(),
            error,
            places: places.into_iter().map(place).collect(),
        }
    };
    s.teams.iter().filter(ours).map(one).collect()
}
/// Level of an executive.
const TOP_MANAGER: f64 = 7.0;

fn taken(s: &GameState, name: &str, but: &str) -> bool {
    let same = |x: &str| x.to_lowercase() == name.to_lowercase();
    let mut subs = s.subs.iter().flatten();
    subs.any(|x| x.id != but && same(&x.name)) || s.company.as_ref().is_some_and(|c| same(&c.name))
}
fn short(name: &str) -> String {
    name.trim().chars().take(40).collect()
}
/// The team and its client work belong to a company of the group from now on.
fn belongs(s: &mut GameState, team: usize, sub: Option<&str>) {
    let sub = sub.map(str::to_owned);
    let t = &mut s.teams[team];
    t.sub.clone_from(&sub);
    let id = t.id.clone();
    let jobs = t.alloc.iter().filter(|a| a.target.kind == "contract");
    let jobs: HashSet<String> = jobs.filter_map(|a| a.target.id.clone()).collect();
    if sub.is_some() {
        for o in s.orgs.iter_mut().flatten() {
            o.teams.retain(|t| *t != id);
        }
    }
    for c in s.contracts.iter_mut().filter(|c| jobs.contains(&c.id)) {
        c.sub.clone_from(&sub);
    }
}
/// A client team becomes a company of its own.
pub fn spin_out(s: &mut GameState, team: &str, name: &str, place: Option<&str>) -> Reply {
    let plan = match plan(s, team, place) {
        Ok(plan) => plan,
        Err(why) => return why,
    };
    let (label, color) = (
        s.teams[plan.team].name.clone(),
        s.teams[plan.team].color.clone(),
    );
    let mut name = short(name);
    if name.is_empty() {
        let us = s.company.as_ref().map_or(label.as_str(), |c| &c.name);
        name = short(&format!("{us} {label}"));
    }
    if taken(s, &name, "") {
        return say(TAKEN);
    }
    let cost = setup_cost(s, &plan.cc);
    if let Some(no) = cant_pay(
        s,
        "Setting up the subsidiary costs {{v0}}. Your business has {{v1}}.",
        cost,
    ) {
        return Some(no);
    }
    // where you have no company yet, employing people waits for the registration
    let waits = !has_or_awaits(s, &plan.cc);
    let note = format!("Setting up {name}");
    spend(s, "Admin|Entity set-up", cost, note, false);
    let (id, day) = (s.uid("sub"), s.day);
    let ready = waits.then(|| Num(*day + setup_days(s, &plan.cc)));
    let heads = plan.members as f64;
    let zero = Some(Num(0.0));
    let x = Sub {
        id: id.clone(),
        name: name.clone(),
        cc: Some(plan.cc),
        city: Some(plan.city),
        what: Some("an outsourcing delivery company".into()),
        heads: Num(heads),
        since: day,
        paid: Num(cost),
        earned: zero,
        earned_rev: zero,
        rev_log: Some(Vec::new()),
        cost_log: Some(Vec::new()),
        auto: Some(true),
        kind: Some("outsourcing".into()),
        color: Some(color),
        stance: Some("market".into()),
        rep: Some(Num(round(*s.rep * 0.5))),
        acct: Some(Num(-cost)),
        deals: Some(Vec::new()),
        requests: Some(Vec::new()),
        ready,
        ..Sub::default()
    };
    s.subs.get_or_insert_default().push(x);
    belongs(s, plan.team, Some(&id));
    let named = || ("name", Value::from(name.as_str()));
    let head = msg("Spun out {{name}}", &[named()]);
    let body = msg(
        "{{team}} now delivers client work through the subsidiary: {{heads}} people, with dedicated teams, hiring and its own P&L.",
        &[("team", label.into()), ("heads", heads.into())],
    );
    feed(s, "good", head, body, None, None);
    Some(msg(
        "{{name}} is now an outsourcing subsidiary with {{heads}} people.",
        &[named(), ("heads", heads.into())],
    ))
}
pub fn move_team(s: &mut GameState, team: &str, id: &str) -> Reply {
    let Some(name) = services(s, id).map(|x| x.name.clone()) else {
        return say(GONE);
    };
    let at = match plan(s, team, None) {
        Ok(plan) => plan.team,
        Err(why) => return why,
    };
    belongs(s, at, Some(id));
    let team = s.teams[at].name.clone();
    let v = [("team", team.into()), ("name", name.into())];
    Some(msg("{{team}} now works for {{name}}.", &v))
}
pub fn return_team(s: &mut GameState, team: &str) -> Reply {
    let at = s.teams.iter().position(|t| t.id == team)?;
    let id = s.teams[at].sub.clone().filter(|x| !x.is_empty())?;
    let Some(name) = services(s, &id).map(|x| x.name.clone()) else {
        s.teams[at].sub = None;
        return None;
    };
    let ours = |t: &&Team| t.sub.as_ref() == Some(&id);
    if s.teams.iter().filter(ours).count() <= 1 {
        return Some(msg(
            "{{name}} needs at least one team: close the subsidiary instead.",
            &[("name", name.into())],
        ));
    }
    belongs(s, at, None);
    refresh(s, &id);
    let team = s.teams[at].name.clone();
    let v = [("team", team.into())];
    Some(msg("{{team}} returned to the parent company.", &v))
}
/// Closes an outsourcing company: its teams and jobs come back.
pub fn dissolve(s: &mut GameState, id: &str) -> Reply {
    let name = services(s, id)?.name.clone();
    staffing::end_all(s, id);
    let ours = |x: &Option<String>| x.as_deref() == Some(id);
    for t in s.teams.iter_mut().filter(|t| ours(&t.sub)) {
        t.sub = None;
    }
    for c in s.contracts.iter_mut().filter(|c| ours(&c.sub)) {
        c.sub = None;
    }
    for i in s.receivables.iter_mut().filter(|i| ours(&i.sub)) {
        i.sub = None;
    }
    if let Some(all) = &mut s.subs {
        all.retain(|x| x.id != id);
    }
    let named = [("name", name.into())];
    let body = msg(
        "Its teams and client contracts moved back to the parent company.",
        &[],
    );
    feed(s, "", msg("Closed {{name}}", &named), body, None, None);
    Some(msg(
        "{{name}} closed; its teams are back in the parent company.",
        &named,
    ))
}
pub fn auto(s: &mut GameState, id: &str, on: bool) -> Reply {
    let name = services(s, id)?.name.clone();
    change(s, id, |x| x.auto = Some(on));
    let key = if on {
        "{{name}} will take fitting client work automatically."
    } else {
        "{{name}} paused automatic client work."
    };
    Some(msg(key, &[("name", name.into())]))
}
fn is_color(c: &str) -> bool {
    let hex = c.strip_prefix('#');
    hex.is_some_and(|h| h.len() == 6 && h.bytes().all(|b| b.is_ascii_hexdigit()))
}
/// Its name, colour, prices and director.
pub fn set(s: &mut GameState, v: Settings) -> Reply {
    let id = v.id;
    if services(s, &id).is_none() {
        return say(GONE);
    }
    if let Some(name) = v.name.map(|n| short(&n)) {
        if name.is_empty() {
            return say("Give the company a name.");
        }
        if taken(s, &name, &id) {
            return say(TAKEN);
        }
        change(s, &id, |x| x.name = name);
    }
    if let Some(c) = v.color.filter(|c| is_color(c)) {
        change(s, &id, |x| x.color = Some(c));
    }
    if let Some(k) = v.stance.filter(|k| STANCES.contains(&k.as_str())) {
        change(s, &id, |x| x.stance = Some(k));
    }
    let md = v.md?;
    if md.is_empty() {
        change(s, &id, |x| x.md = None);
        return None;
    }
    let mut teams = s.teams.iter().filter(|t| t.sub.as_ref() == Some(&id));
    let works = teams.any(|t| t.members.contains(&md));
    let who = s.people.iter().find(|p| p.id == md).filter(|_| works);
    let Some(name) = who.map(|p| p.name.clone()) else {
        return say("The director must work at the company.");
    };
    let mut deals = s
        .subs
        .iter()
        .flatten()
        .flat_map(|x| x.deals.iter().flatten());
    if deals.any(|a| a.people.contains(&md)) {
        return Some(msg(
            "{{name}} works at a client: bring them back before they run the company.",
            &[("name", name.into())],
        ));
    }
    change(s, &id, |x| x.md = Some(md));
    let company = services(s, &id).map_or_else(String::new, |x| x.name.clone());
    Some(msg(
        "{{name}} runs {{company}} now.",
        &[("name", name.into()), ("company", company.into())],
    ))
}
