//! What the screens show of the group's companies: those bought, those for sale and the outsourcing ones, with their
//! people, clients and accounts.
use std::collections::{HashMap, HashSet};

use serde::Serialize;

use crate::actions::{services, sub_price, sub_worth};
use crate::clients::logistic;
use crate::companies::{MERGE_MAX, Trim, suggested_trim};
use crate::contracts::share_of;
use crate::crew::{department, is_founder};
use crate::deals::{PREMIUM, check_cost, products_of, worth};
use crate::js::Date;
use crate::json::Map;
use crate::market::category;
use crate::outsourcing::{costs, employer_security, is_outsourcing};
use crate::ranking::year_month;
use crate::rivals::leader_skill;
use crate::staff::seat_holder;
use crate::staffing::{Free, RENEWAL, free_for, md_skill, paid_time, standing, task_of};
use crate::state::{GameState, Person, Sub, TargetProduct};

/// Part of the days its people should be paid for (SPI Research).
pub const HEALTHY: f64 = 0.75;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Companies {
    arms: Vec<Arm>,
    owned: Vec<Owned>,
    review: Option<Review>,
    sale: Vec<Offer>,
    /// the price of a plain company, for each euro it sells a year
    typical: f64,
    /// what a buyer pays on top of its worth, to own it
    premium: f64,
    /// the most people a merger can take in at once
    merge_max: f64,
}
/// A company you bought.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Owned {
    id: String,
    worth: f64,
    /// what a buyer pays
    price: f64,
    young: bool,
    /// once the first year's integration costs are in
    margin: f64,
    monthly_profit: f64,
    action: &'static str,
    can_merge: bool,
    trim: Trim,
}
/// Who looks at them, how sure they are and in what order.
#[derive(Serialize)]
struct Review {
    advisor: String,
    seat: &'static str,
    confidence: &'static str,
    legal: Option<String>,
    coo: Option<String>,
    items: Vec<String>,
}
#[derive(Serialize)]
struct Offer {
    id: String,
    /// what looking at the books costs
    check: f64,
    items: Vec<TargetProduct>,
    /// what is wrong with each product
    risks: Vec<Vec<&'static str>>,
}
/// What someone at an outsourcing company is doing.
#[derive(Serialize)]
pub struct Working {
    id: String,
    pub state: &'static str,
    /// the clients they work for
    on: Vec<String>,
    /// a month
    pub cost: f64,
}
#[derive(Serialize)]
struct Month {
    y: i64,
    m: i64,
    revenue: f64,
    cost: f64,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Customer {
    name: String,
    cc: Option<String>,
    revenue: f64,
    share: f64,
    /// people working there
    seats: usize,
    contracts: usize,
    owed: f64,
    overdue: usize,
    satisfaction: Option<f64>,
    last_paid: Option<f64>,
}
#[derive(Serialize)]
struct Skilled {
    id: String,
    skill: f64,
}
#[derive(Serialize)]
struct Seats {
    id: String,
    /// people it could send
    free: Vec<Free>,
}
/// An outsourcing company.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Arm {
    id: String,
    /// everyone in its teams, once
    heads: usize,
    payroll: f64,
    office: f64,
    entity: f64,
    cost: f64,
    /// in the last twelve months, or since it was founded
    revenue: f64,
    monthly_revenue: f64,
    monthly_profit: f64,
    margin: f64,
    months: f64,
    /// signed work it hasn't sent an invoice for
    pipeline: f64,
    owed: f64,
    /// what a buyer pays
    price: f64,
    rep: f64,
    director: Option<String>,
    /// who could run it, the best first
    managers: Vec<Skilled>,
    people: Vec<Working>,
    bench: usize,
    bench_cost: f64,
    /// has people clients rent
    rents: bool,
    /// part of the days its people were paid for, and the part to aim at
    billed: Option<f64>,
    healthy: f64,
    asks: Vec<Seats>,
    deals: Vec<Seats>,
    /// the chance each client renews
    renews: Vec<f64>,
    history: Vec<Month>,
    clients: Vec<Customer>,
}

fn sum(all: impl Iterator<Item = f64>) -> f64 {
    all.fold(0.0, |a, x| a + x)
}
fn young(s: &GameState, x: &Sub) -> bool {
    *s.day - *x.since < 365.0
}
/// The first year of a company you bought costs six points of margin.
pub fn margin_now(s: &GameState, x: &Sub) -> f64 {
    *x.margin - if young(s, x) { 0.06 } else { 0.0 }
}
/// [#311] What to do with a company you bought: keep, merge, sell or trim.
pub fn advice(s: &GameState, x: &Sub) -> &'static str {
    let (margin, g) = (margin_now(s, x), *x.g);
    if margin < 0.05 && g >= 0.03 && *x.heads >= 2.0 {
        "trim"
    } else if (margin < 0.0 && g < 0.0) || (g < 0.03 && margin < 0.12) {
        "sell"
    } else if *x.heads > MERGE_MAX || (g >= 0.12 && margin >= 0.15) {
        "keep"
    } else {
        "merge"
    }
}
fn owned(s: &GameState, x: &Sub) -> Owned {
    let margin = margin_now(s, x);
    Owned {
        id: x.id.clone(),
        worth: sub_worth(s, x),
        price: sub_price(s, x),
        young: young(s, x),
        margin,
        monthly_profit: (*x.rev * margin) / 12.0,
        action: advice(s, x),
        can_merge: *x.heads <= MERGE_MAX,
        trim: suggested_trim(s, x),
    }
}
/// The CFO, or the best person in finance: without one nobody reviews them.
fn review(s: &GameState, all: &[Owned]) -> Option<Review> {
    s.company.as_ref()?;
    if all.is_empty() {
        return None;
    }
    let team = || {
        let ours = |p: &&Person| {
            let stays = p.notice.is_none_or(|d| *d == 0.0);
            !is_founder(p) && department(&p.role) == "finance" && stays
        };
        let all = s.people.iter().filter(ours);
        all.reduce(|a, b| {
            if leader_skill(b) > leader_skill(a) {
                b
            } else {
                a
            }
        })
    };
    let cfo = seat_holder(s, "finance").map(|p| (p, "CFO"));
    let (who, seat) = cfo.or_else(|| team().map(|p| (p, "Finance team")))?;
    let skill = leader_skill(who);
    let place = |x: &Owned| {
        ["sell", "trim", "merge", "keep"]
            .iter()
            .position(|a| *a == x.action)
    };
    let name = |x: &Owned| {
        let mut all = s.subs.iter().flatten();
        all.find(|v| v.id == x.id).map(|v| v.name.to_lowercase())
    };
    let mut order: Vec<&Owned> = all.iter().collect();
    order.sort_by(|a, b| {
        let first = place(a).cmp(&place(b));
        first
            .then(a.monthly_profit.total_cmp(&b.monthly_profit))
            .then_with(|| name(a).cmp(&name(b)))
    });
    let coo = |p: &&Person| p.role == "coo" && p.notice.is_none_or(|d| *d == 0.0);
    Some(Review {
        advisor: who.id.clone(),
        seat,
        confidence: match skill {
            v if v >= 75.0 => "confident",
            v if v >= 50.0 => "fairly sure",
            _ => "a hunch",
        },
        legal: seat_holder(s, "legal").map(|p| p.id.clone()),
        coo: s.people.iter().find(coo).map(|p| p.id.clone()),
        items: order.into_iter().map(|x| x.id.clone()).collect(),
    })
}
/// What the books of a product for sale warn about.
fn risks(s: &GameState, t: &TargetProduct) -> Vec<&'static str> {
    let a = &t.actual;
    let small = *t.headcount <= 2.0 && s.company.is_some() && s.people.len() > 10;
    let all = [
        (*a.churn > category(&t.cat).churn * 1.45, "highChurn"),
        (*a.bugs >= 10.0, "buggy"),
        (*a.debt >= 28.0, "techDebt"),
        (*a.uptime < 0.995, "unstable"),
        (*a.security < 55.0, "weakSecurity"),
        (small, "smallTeam"),
        (*a.rating < 3.3, "lowRating"),
        (*a.growth < 0.0, "shrinking"),
    ];
    all.into_iter().filter(|x| x.0).map(|x| x.1).collect()
}

/// What everyone in an outsourcing company's teams is doing.
pub fn working(s: &GameState, x: &Sub) -> Vec<Working> {
    let deals = s
        .subs
        .iter()
        .flatten()
        .flat_map(|x| x.deals.iter().flatten());
    let away: HashMap<&str, &str> = deals
        .flat_map(|a| a.people.iter().map(|id| (id.as_str(), a.client.as_str())))
        .collect();
    let known: HashMap<&str, &Person> = {
        let all = s.people.iter().rev();
        all.map(|p| (p.id.as_str(), p)).collect()
    };
    let mut out = Vec::new();
    for (t, team) in s.teams.iter().enumerate() {
        if team.sub.as_ref() != Some(&x.id) {
            continue;
        }
        let here = |id: &str| share_of(s, id).is_some_and(|(at, _)| at == t);
        let jobs: Vec<&String> = {
            let all = s.contracts.iter().filter(|c| here(&c.id));
            all.map(|c| &c.client).collect()
        };
        for p in team.members.iter().filter_map(|id| known.get(id.as_str())) {
            let waits = || {
                let waiting = |a: &crate::state::Activity| {
                    a.detail.as_ref().is_some_and(|d| d.kind == "waiting") && *a.share > 0.9
                };
                p.activities.iter().any(waiting)
            };
            let (state, on) = if let Some(client) = away.get(p.id.as_str()) {
                ("client", vec![(*client).to_owned()])
            } else if x.md.as_ref() == Some(&p.id) {
                ("lead", vec![])
            } else if task_of(&p.role).is_none() {
                ("other", vec![])
            } else if jobs.is_empty() || waits() {
                ("bench", vec![])
            } else {
                ("project", jobs.iter().map(|c| (*c).clone()).collect())
            };
            let cost = if p.service.is_some() {
                0.0
            } else {
                *p.salary * (1.0 + employer_security(s, p))
            };
            let id = p.id.clone();
            out.push(Working {
                id,
                state,
                on,
                cost,
            });
        }
    }
    out
}
fn history(s: &GameState, x: &Sub, heads_cost: f64) -> Vec<Month> {
    let of = |d: f64| {
        let date = Date::new(&s.start, d).map(|d| d.parts());
        date.map_or(0, |(y, m, _)| y * 12 + m - 1)
    };
    let (now, since) = (of(*s.day), of(*x.since));
    let cost = |at: i64| {
        if at < since {
            return 0.0;
        }
        let known = x.cost_log.iter().flatten().rev().find(|e| of(*e.d) == at);
        known.map_or(heads_cost, |e| *e.amt)
    };
    let revenue = |at: i64| {
        let log = x.rev_log.iter().flatten().filter(|e| of(*e.d) == at);
        sum(log.map(|e| *e.amt))
    };
    let row = |at: i64| Month {
        y: at.div_euclid(12),
        m: at.rem_euclid(12),
        revenue: revenue(at),
        cost: cost(at),
    };
    (now - 11..=now).map(row).collect()
}
fn customers(s: &GameState, x: &Sub) -> Vec<Customer> {
    let ours = |sub: &Option<String>| sub.as_ref() == Some(&x.id);
    let recent = |d: f64| d > *s.day - 365.0;
    let log = || x.rev_log.iter().flatten();
    let deals = || x.deals.iter().flatten();
    let jobs = || s.contracts.iter().filter(|c| ours(&c.sub));
    let bills = || s.receivables.iter().filter(|r| ours(&r.sub));
    let total = sum(log().filter(|e| recent(*e.d)).map(|e| *e.amt));
    // everyone who ever paid, has work, rents people or owes something, once
    let paid = log().filter_map(|e| e.client.as_ref().filter(|c| !c.is_empty()));
    let names = paid
        .chain(jobs().map(|c| &c.client))
        .chain(deals().map(|a| &a.client))
        .chain(bills().map(|r| &r.client));
    let mut seen: Map<()> = Map::new();
    for name in names {
        seen.insert(name.clone(), ());
    }
    let row = |name: &String| {
        let theirs = || log().filter(|e| e.client.as_ref() == Some(name));
        let revenue = sum(theirs().filter(|e| recent(*e.d)).map(|e| *e.amt));
        let open = || bills().filter(|r| r.client == *name && !r.bad);
        let known = s.clients.get(name);
        let last = theirs().map(|e| *e.d).reduce(f64::max);
        let left = |c: &crate::state::Contract| (*c.pay - *c.paid_dep).max(0.0);
        let work = jobs().filter(|c| c.client == *name);
        let order = (
            revenue,
            sum(theirs().map(|e| *e.amt)),
            sum(work.clone().map(left)),
        );
        let customer = Customer {
            name: name.clone(),
            cc: known.and_then(|c| c.cc.clone()),
            revenue,
            share: if total > 0.0 { revenue / total } else { 0.0 },
            seats: deals()
                .filter(|a| a.client == *name)
                .map(|a| a.people.len())
                .sum(),
            contracts: work.count(),
            owed: sum(open().map(|r| *r.amt)),
            overdue: open().filter(|r| r.due < s.day).count(),
            satisfaction: known.map(|c| crate::js::round(*c.sat)),
            last_paid: last,
        };
        (order, customer)
    };
    let mut all: Vec<_> = seen.keys().map(row).collect();
    all.sort_by(|((a, b, c), x), ((d, e, f), y)| {
        let most = d.total_cmp(a).then(e.total_cmp(b)).then(f.total_cmp(c));
        most.then(y.owed.total_cmp(&x.owed))
            .then_with(|| x.name.to_lowercase().cmp(&y.name.to_lowercase()))
    });
    all.into_iter().map(|x| x.1).collect()
}

fn arm(s: &mut GameState, at: usize, x: &Sub) -> Arm {
    let (asks, deals) = {
        let asked = x.requests.iter().flatten();
        let asked: Vec<_> = asked.map(|q| (&q.id, &q.role, *q.need)).collect();
        let open = x.deals.iter().flatten();
        let open: Vec<_> = open.map(|a| (&a.id, &a.role, *a.need)).collect();
        let mut seats = |all: Vec<(&String, &String, f64)>| {
            let one = |(id, role, need): (&String, &String, f64)| Seats {
                id: id.clone(),
                free: free_for(s, at, role, need),
            };
            all.into_iter().map(one).collect::<Vec<_>>()
        };
        (seats(asked), seats(open))
    };
    let s = &*s;
    let v = services(s, x);
    let all: HashMap<&str, usize> = {
        let all = s.people.iter().enumerate().rev();
        all.map(|(i, p)| (p.id.as_str(), i)).collect()
    };
    let month = costs(s, x, &all);
    let people = working(s, x);
    let away: HashSet<&String> = {
        let all = x.deals.iter().flatten();
        all.flat_map(|a| &a.people).collect()
    };
    let mut roster: Vec<&Person> = Vec::new();
    let mut seen = HashSet::new();
    for w in people.iter().filter(|w| seen.insert(w.id.as_str())) {
        roster.push(&s.people[all[w.id.as_str()]]);
    }
    let idle = || people.iter().filter(|w| w.state == "bench");
    let mut managers: Vec<Skilled> = {
        let stays = |p: &&&Person| !away.contains(&p.id) && p.notice.is_none_or(|d| *d == 0.0);
        let all = roster.iter().filter(stays);
        all.map(|p| Skilled {
            id: p.id.clone(),
            skill: md_skill(p),
        })
        .collect()
    };
    managers.sort_by(|a, b| b.skill.total_cmp(&a.skill));
    let ours = |sub: &Option<String>| sub.as_ref() == Some(&x.id);
    let jobs = s.contracts.iter().filter(|c| ours(&c.sub));
    let jobs = sum(jobs.map(|c| (*c.pay - *c.paid_dep).max(0.0)));
    let rented = sum(x.deals.iter().flatten().map(|a| {
        let left = ((*a.end - *s.day).max(0.0) / 30.4) * crate::staffing::MONTH;
        (*a.days + left * a.people.len() as f64) * *a.rate
    }));
    let bills = s.receivables.iter().filter(|r| ours(&r.sub) && !r.bad);
    Arm {
        id: x.id.clone(),
        heads: roster.len(),
        payroll: month.pay,
        office: month.rent,
        entity: month.entity,
        cost: month.all(),
        revenue: v.revenue,
        monthly_revenue: v.revenue / v.months,
        monthly_profit: v.revenue / v.months - v.usual_cost,
        margin: v.margin,
        months: v.months,
        pipeline: jobs + rented,
        owed: sum(bills.map(|r| *r.amt)),
        price: sub_price(s, x),
        rep: crate::js::round(standing(s, x)),
        director: {
            let md = roster.iter().find(|p| x.md.as_ref() == Some(&p.id));
            md.map(|p| p.id.clone())
        },
        managers,
        bench: idle().count(),
        bench_cost: sum(idle().map(|w| w.cost)),
        rents: roster.iter().any(|p| task_of(&p.role).is_some()),
        billed: paid_time(x),
        healthy: HEALTHY,
        asks,
        deals,
        renews: {
            let all = x.deals.iter().flatten();
            all.map(|a| logistic(*a.sat, RENEWAL.0, RENEWAL.1))
                .collect()
        },
        history: history(s, x, month.all()),
        clients: customers(s, x),
        people,
    }
}

/// Changes notes in the game (who fits what): ask with a copy.
pub fn companies(s: &mut GameState) -> Companies {
    let subs = s.subs.clone().unwrap_or_default();
    let arms = subs.iter().enumerate().filter(|(_, x)| is_outsourcing(x));
    let arms = arms.map(|(at, x)| arm(s, at, x)).collect();
    let bought = subs.iter().filter(|x| !is_outsourcing(x));
    let bought: Vec<Owned> = bought.map(|x| owned(s, x)).collect();
    let deals = s.world.iter().flat_map(|w| w.deals.iter().flatten());
    let sale = deals.map(|d| {
        let items = products_of(d, s.year());
        Offer {
            id: d.id.clone(),
            check: check_cost(d),
            risks: items.iter().map(|t| risks(s, t)).collect(),
            items,
        }
    });
    Companies {
        arms,
        review: review(s, &bought),
        sale: sale.collect(),
        owned: bought,
        typical: worth(year_month(s), 1.0, 0.0, 0.2),
        premium: PREMIUM,
        merge_max: MERGE_MAX,
    }
}
