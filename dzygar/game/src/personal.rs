//! The founder's own money each day: pay, living costs, the overdraft and what happens when it isn't paid
//! (`lifeTick` in `src/engine/life.ts`).
use crate::banks::yours;
use crate::dayjob::{payday, pending, personal};
use crate::feed::{feed, msg};
use crate::homes::{Worth, drift, home_market, lets, value};
use crate::js::{Date, euros, round};
use crate::json::Num;
use crate::living::net_monthly;
use crate::property::label;
use crate::state::{GameState, GameStatePacct, GameStatePdebt, GameStatePdebtPlan, Property};
use crate::stocks::ensure;
use crate::tables::tables;

/// A day's part of a month.
const DAY: f64 = 12.0 / 365.0;
/// Days until a debt goes to collectors, and until insolvency; months of the court's plan; the collectors' fee.
pub const COLLECT: f64 = 30.0;
pub const INSOLVENT: f64 = 180.0;
const PLAN: f64 = 60.0;
const FEE: f64 = 40.0;
/// What buying a home cost on top, and the tax on gains.
const BUYING: f64 = 0.1;
const GAINS: f64 = 0.19;
const FUND_GAINS: f64 = 0.21;

/// A daily amount in another account: pending until it's booked as one line on the 1st, which moves the balance.
fn flow(a: &mut GameStatePacct, k: &str, v: f64) {
    if v != 0.0 {
        **a.acc.get_or_insert_default().entry(k.into()).or_default() += v;
    }
}
fn unbooked(a: &GameStatePacct) -> f64 {
    let all = a.acc.iter().flat_map(|m| m.values());
    all.fold(0.0, |a, v| a + **v)
}

pub fn personal_day(s: &mut GameState) {
    let Some(me) = s.founder() else {
        return;
    };
    let business = s.company.is_some();
    let pay = if business {
        *s.people[me].salary * DAY
    } else {
        s.today.drawn.map_or(0.0, |v| v.0)
    };
    let housing = s.housing();
    let costs = [
        ("living", s.daily_living()),
        ("utilities", s.utilities()),
        ("housing", housing),
        ("car", s.car_cost()),
        ("kids", s.kids_cost()),
        ("partner", -s.partner_share(housing)),
    ];
    let out = s.living_cost() * DAY;
    // [#118] into and out of the accounts you chose, while they can cover it
    let route = s.route.clone().unwrap_or_default();
    let find = |s: &GameState, id: Option<String>| {
        let id = id.filter(|id| !id.is_empty())?;
        s.paccts.iter().flatten().position(|a| a.id == id)
    };
    let into = find(s, route.pay).filter(|_| business);
    let from = find(s, route.living);
    let from = from.filter(|i| {
        s.paccts
            .as_ref()
            .is_some_and(|a| *a[*i].bal + unbooked(&a[*i]) >= out)
    });
    match (into, &mut s.paccts) {
        (Some(i), Some(all)) => flow(&mut all[i], "pay", pay),
        _ => pending(s, "pay", pay),
    }
    for (k, v) in costs {
        match (from, &mut s.paccts) {
            (Some(i), Some(all)) => flow(&mut all[i], k, -v * DAY),
            _ => pending(s, k, -v * DAY),
        }
    }
    let date = s.date().map_or((1, 1, 1), Date::parts);
    if date.2 == 1 {
        payday(s, false);
    }
    // [M129] an overdraft is revolving credit, at your bank's rate
    let plan = s.pdebt.as_ref().is_some_and(|d| d.plan.is_some());
    if *s.savings < 0.0 && !plan {
        let interest = -*s.savings * (yours(s).od / 365.0);
        pending(s, "od", -interest);
        s.od_int = Some(Num(s.od_int.map_or(0.0, |v| v.0) + interest));
    }
    debt(s);
    lets(s);
    home_market(s);
    if let Some(e) = &s.employment {
        let month = Date::civil(date.0, date.1 + 1, 1).days_since(Date::civil(date.0, date.1, 1));
        let net = net_monthly(s.home_country(), s.year(), *e.salary) / month;
        if let Some(e) = &mut s.employment {
            e.accrued = Some(Num(e.accrued.map_or(0.0, |v| v.0) + net));
        }
    }
    own_home(s);
    let left = round(*s.savings);
    s.hist.savings.push(Num(left));
    if s.hist.savings.len() > 180 {
        s.hist.savings.remove(0);
    }
}
fn own_home(s: &mut GameState) {
    if !s.home.own {
        return;
    }
    let h = &s.home;
    let worth = Worth {
        kind: &h.id,
        city: h.city.as_deref(),
        f: h.f,
        cyc0: h.cyc0,
        since: Some(h.since),
        idio: h.idio,
        tenant: None,
    };
    let (now, cycle) = (value(s, &worth), drift(s, h.city.as_deref()));
    let month = *s.day % 30.0 == 0.0;
    let h = &mut s.home;
    h.value = Num(now);
    h.cyc0.get_or_insert(Num(cycle));
    let Some(l) = h.loan.as_mut().filter(|_| month) else {
        return;
    };
    let interest = (*l.bal * *l.rate) / 12.0;
    *l.left -= 1.0;
    *l.bal = if *l.left <= 0.0 {
        0.0
    } else {
        (*l.bal - (*l.pay - interest)).max(0.0)
    };
    if *l.bal > 0.0 {
        return;
    }
    let months = l.months.0;
    h.loan = None;
    let kind = tables().homes.get(&h.id).map(|x| x.l.to_lowercase());
    let head = msg("Mortgage paid off", &[]);
    let body = msg(
        "{{months}} payments later, the {{v1}} is all yours. No more monthly payment.",
        &[
            ("months", months.into()),
            ("v1", kind.unwrap_or_default().into()),
        ],
    );
    feed(s, "good", head, body, None, None);
}

/// How far below zero your bank lets you go.
pub fn limit(s: &GameState) -> f64 {
    let pay = match (&s.employment, &s.company) {
        (Some(e), _) => net_monthly(s.home_country(), s.year(), *e.salary),
        (None, Some(_)) => s.founder().map_or(0.0, |i| *s.people[i].salary),
        _ => 0.0,
    };
    round((600.0 * s.cpi()).max(pay) / 50.0) * 50.0
}
fn shaken(s: &mut GameState, points: f64) {
    if let Some(p) = s.people.first_mut() {
        *p.morale = (*p.morale - points).max(0.0);
    }
}
fn debt(s: &mut GameState) {
    let day = *s.day;
    let first = s.date().is_some_and(|d| d.parts().2 == 1);
    if s.pdebt.as_ref().is_some_and(|d| d.plan.is_some()) {
        plan_day(s, first);
        return;
    }
    let limit = limit(s);
    if *s.savings >= -limit {
        if s.pdebt.take().is_some() {
            let head = msg("Your account is back within its limit", &[]);
            let body = msg("The bank stops chasing you.", &[]);
            feed(s, "good", head, body, None, None);
        }
        return;
    }
    let Some(d) = &mut s.pdebt else {
        s.pdebt = Some(GameStatePdebt {
            since: Num(day),
            step: Num(0.0),
            plan: None,
        });
        let head = msg("Your bank refused a payment", &[]);
        let body = msg(
            "You're {{v0}} past your {{v1}} overdraft limit. Card payments and direct debits bounce from now on. Get back within the limit in {{collect}} days, or the bank passes the debt to a collection agency.",
            &[
                ("v0", euros(-*s.savings - limit).into()),
                ("v1", euros(limit).into()),
                ("collect", COLLECT.into()),
            ],
        );
        feed(s, "bad", head, body, None, None);
        shaken(s, 5.0);
        return;
    };
    let (step, age) = (*d.step, day - *d.since);
    if step == 0.0 && age >= COLLECT {
        d.step = Num(1.0);
        chased(s);
        let head = msg("A debt collector is chasing you", &[]);
        let body = msg(
            "Your bank sold the overdraft to a collection agency, and you're on the debtors' list (ASNEF): no mortgage or loan until it's paid. They add their fees. If it's still unpaid by day {{insolvent}}, you'll have to declare personal insolvency.",
            &[("insolvent", INSOLVENT.into())],
        );
        feed(s, "bad", head, body, None, None);
        shaken(s, 8.0);
    } else if step == 1.0 && age >= INSOLVENT {
        insolvent(s);
    } else if step >= 1.0 && first {
        chased(s);
    }
}
/// The debt collector's fee.
fn chased(s: &mut GameState) {
    let fee = FEE * s.cpi();
    personal(s, -fee, "Debt collector's fees".into());
}
/// The court's plan: a monthly payment from what you have; what's left at the end is written off.
fn plan_day(s: &mut GameState, first: bool) {
    let day = *s.day;
    let Some(p) = s.pdebt.as_mut().and_then(|d| d.plan.as_mut()) else {
        return;
    };
    if *s.savings < 0.0 {
        p.neg.get_or_insert(Num(day));
    } else {
        p.neg = None;
    }
    let below = p.neg.is_some_and(|d| day - *d >= COLLECT);
    if below || p.missed.is_some_and(|n| *n >= 3.0) {
        // [#194] revoked when the debtor doesn't keep to it (TRLC, art. 499)
        let left = *p.left;
        personal(s, -left, "Debt due again after the court's plan".into());
        s.pdebt = Some(GameStatePdebt {
            since: Num(day),
            step: Num(1.0),
            plan: None,
        });
        let head = msg("The court revoked your payment plan", &[]);
        let body = msg(
            "You didn't keep to it: the {{v0}} still owed is due again, and a debt collector is chasing you.",
            &[("v0", euros(left).into())],
        );
        feed(s, "bad", head, body, None, None);
        shaken(s, 12.0);
        return;
    }
    if !first {
        return;
    }
    let due = p.left.min(*p.monthly);
    let pay = due.min(s.savings.max(0.0));
    if pay < due - 0.5 {
        p.missed = Some(Num(p.missed.map_or(0.0, |n| n.0) + 1.0));
    }
    *p.left -= pay;
    *p.months -= 1.0;
    let (left, months) = (*p.left, *p.months);
    if pay > 0.0 {
        personal(s, -pay, "Debt repayment plan".into());
    }
    if left > 0.5 && months > 0.0 {
        return;
    }
    let off = left.max(0.0);
    let written = if off > 1.0 {
        msg(
            "The court wrote off the last {{v0}}. ",
            &[("v0", euros(off).into())],
        )
        .into()
    } else {
        "".into()
    };
    let head = msg("Your payment plan is finished", &[]);
    let body = msg(
        "{{v0}}You start again with a clean record. Banks will lend to you again.",
        &[("v0", written)],
    );
    feed(s, "good", head, body, None, None);
    s.pdebt = None;
}
/// [#194] [#215] The court sells what it needs, and freezes what's still owed.
fn insolvent(s: &mut GameState) {
    let before = *s.savings;
    seize(s);
    let raised = round(*s.savings - before);
    let sold = || msg("The court sold your assets", &[]);
    if *s.savings >= 0.0 {
        let body = msg(
            "Your property and investments raised {{v0}}: the debt is paid, and {{v1}} is left for you.",
            &[
                ("v0", euros(raised).into()),
                ("v1", euros(*s.savings).into()),
            ],
        );
        feed(s, "bad", sold(), body, None, None);
        s.pdebt = None;
        return;
    }
    if raised > 0.0 {
        let body = msg(
            "Your property and investments raised {{v0}} towards the debt.",
            &[("v0", euros(raised).into())],
        );
        feed(s, "bad", sold(), body, None, None);
    }
    let debt = -*s.savings;
    let monthly = (debt / PLAN).ceil();
    if let Some(d) = &mut s.pdebt {
        d.step = Num(2.0);
        d.plan = Some(GameStatePdebtPlan {
            left: Num(debt),
            monthly: Num(monthly),
            months: Num(PLAN),
            ..Default::default()
        });
    }
    personal(s, debt, "Debt frozen by the court".into());
    let head = msg("You declared personal insolvency", &[]);
    let body = msg(
        "Under the second-chance law the court froze your {{v0}} of debt: no more interest, and a five-year plan of {{v1}} a month from what you earn. What's left after five years is written off. Until then, no bank will lend to you.",
        &[("v0", euros(debt).into()), ("v1", euros(monthly).into())],
    );
    feed(s, "bad", head, body, None, None);
    shaken(s, 12.0);
}
/// Funds first, then homes: the cheapest that covers the debt, or the most valuable.
fn seize(s: &mut GameState) {
    for _ in 0..3 {
        if *s.savings >= 0.0 {
            break;
        }
        let funds: Vec<String> = s.port.iter().flatten().map(|(k, _)| k.clone()).collect();
        for id in funds {
            if *s.savings < 0.0 {
                let want = (-*s.savings * 1.05).ceil() + 10.0;
                sell_fund(s, &id, want);
            }
        }
    }
    while *s.savings < 0.0 {
        let owed = -*s.savings;
        let all = s.props.iter().flatten().enumerate();
        let all = all.map(|(i, p)| (i, net_sale(p).1)).filter(|x| x.1 > 0.0);
        let all: Vec<(usize, f64)> = all.collect();
        let covers = all.iter().filter(|x| x.1 >= owed);
        let least = covers.reduce(|a, b| if b.1 < a.1 { b } else { a });
        let most = || all.iter().reduce(|a, b| if b.1 > a.1 { b } else { a });
        let Some(i) = least.or_else(most).map(|x| x.0) else {
            break;
        };
        let Some(all) = &mut s.props else {
            break;
        };
        let p = all.remove(i);
        let (tax, net) = net_sale(&p);
        let more = if tax == 0.0 {
            String::new()
        } else {
            format!(" ({} capital gains tax)", euros(tax))
        };
        personal(s, net, format!("Sold {}{more}", label(&p)));
    }
}
/// Selling a home you let: the tax on the gain, and what's left after fees and the mortgage.
pub fn net_sale(p: &Property) -> (f64, f64) {
    let gross = round(*p.value * 0.97);
    let gain = (gross - *p.paid * (1.0 + BUYING)).max(0.0);
    let tax = round(gain * GAINS);
    let owed = p.loan.as_ref().map_or(0.0, |l| *l.bal);
    (tax, gross - owed - tax)
}
fn sell_fund(s: &mut GameState, id: &str, want: f64) {
    let y = s.year();
    let level = ensure(s, id);
    let all = &tables().exchanges;
    let e = all.iter().find(|e| e.id == id).unwrap_or(&all[0]);
    let Some(p) = s.port.as_mut().and_then(|all| all.get_mut(id)) else {
        return;
    };
    let value = *p.units * level;
    if y < e.from || value <= 0.0 {
        return;
    }
    let sell = want.min(value);
    let part = sell / value;
    let cost = *p.cost * part;
    let gain = (sell - cost).max(0.0);
    let net = round(sell * 0.995 - gain * FUND_GAINS);
    *p.units -= *p.units * part;
    *p.cost -= cost;
    if *p.units < 1e-9
        && let Some(all) = &mut s.port
    {
        all.shift_remove(id);
    }
    let more = if gain > 0.0 {
        format!(" (after tax on {} gain)", euros(round(gain)))
    } else {
        String::new()
    };
    personal(s, net, format!("Sold {} fund units{more}", e.index));
}
