//! The money ahead: how this month will close, the next twelve, and what your accountants say about it.
use serde::Serialize;

use crate::accounts::{entities, hosting, hosting_now, month_year, providers, rent};
use crate::banks::best_lender;
use crate::budget::tier;
use crate::closing::{recurring, tax_rate};
use crate::contracts::{percent, reliability};
use crate::crew::is_founder;
use crate::feed::{Value, msg};
use crate::js::{MONTHS, euros, fixed, pow, round};
use crate::json::Num;
use crate::league::{Sales, sales};
use crate::outsourcing::employer_security;
use crate::payreview::suggested_budget;
use crate::runway::{burn, pace, payroll};
use crate::state::{FeedMessage, GameState, Product, Receivable};
use crate::tables::tables;

/// Damped trend (Gardner & McKenzie 1985): what is left of the growth each month.
const DAMP: f64 = 0.9;
/// Raises spend this part of the suggested budget.
const RAISED: f64 = 0.85;

/// [M39] Holt's linear exponential smoothing (1957): level and trend of a series.
fn holt(all: &[f64]) -> (f64, f64) {
    let [first, rest @ ..] = all else {
        return (0.0, 0.0);
    };
    let (a, b) = (0.5, 0.3);
    let mut level = *first;
    let mut trend = rest.first().map_or(0.0, |x| x - first);
    for x in rest {
        let next = a * x + (1.0 - a) * (level + trend);
        trend = b * (next - level) + (1.0 - b) * trend;
        level = next;
    }
    (level, trend)
}
/// Where a series of months is heading: its value some months ahead, and how far off it may be (one standard
/// deviation: the error of a month, adding up like a random walk). Nothing under four months of history.
pub fn ahead(all: &[f64], months: f64) -> Option<(f64, f64)> {
    if all.len() < 4 {
        return None;
    }
    let miss = (2..all.len()).map(|k| {
        let (level, trend) = holt(&all[..k]);
        all[k] - (level + DAMP * trend)
    });
    let miss: Vec<f64> = miss.collect();
    let off = (miss.iter().map(|x| x * x).sum::<f64>() / miss.len() as f64).sqrt();
    let (level, trend) = holt(all);
    Some((level + trend * damped(months), off * months.sqrt()))
}
/// How many months of today's growth the next ones bring.
fn damped(months: f64) -> f64 {
    (DAMP * (1.0 - pow(DAMP, months))) / (1.0 - DAMP)
}
/// The money expected at the end of each of the next months, and how far off it may be.
pub fn cash_ahead(s: &GameState, months: usize) -> Vec<(f64, f64)> {
    let rows = projection(s, months).map_or_else(Vec::new, |p| p.rows);
    let rows = rows
        .iter()
        .map(|r| (r.expected, (r.hi - r.lo) / 2.0 / 1.28));
    rows.collect()
}
/// Every thirtieth day, ending today.
pub fn monthly(daily: &[Num]) -> Vec<f64> {
    let mut out: Vec<f64> = daily.iter().rev().step_by(30).map(|v| v.0).collect();
    out.reverse();
    out
}
/// When a client is likely to pay: up to 23 days late, by how reliable they are.
fn paid_on(s: &GameState, i: &Receivable) -> f64 {
    *i.due + (1.0 - reliability(s, &i.client)) * 23.0
}

/// What this month will look like when it closes.
#[derive(Serialize)]
struct Month {
    label: String,
    rev: f64,
    exp: f64,
    net: f64,
    /// days
    left: f64,
    /// likely to be paid before it ends
    invoices: f64,
}
fn month(s: &GameState) -> Option<Month> {
    let today = s.date()?;
    let (y, m, d) = today.parts();
    let next = crate::js::Date::civil(y, m + 1, 1);
    let days = next.days_since(crate::js::Date::civil(y, m, 1));
    let left = days - d as f64;
    // depreciation is not money going out
    let cash = s
        .books
        .exp
        .iter()
        .filter(|(k, _)| !k.contains("(non-cash)"));
    let spent = cash.fold(0.0, |a, (_, v)| a + **v);
    let earned = s.books.rev.values().fold(0.0, |a, v| a + **v);
    let open = |i: &&Receivable| {
        let stage = i.stage.as_deref().unwrap_or_default();
        !i.bad && matches!(stage, "" | "letter") && paid_on(s, i) <= *s.day + left
    };
    let invoices = s.receivables.iter().filter(open);
    let invoices = invoices.fold(0.0, |a, i| a + *i.amt);
    let rev = earned + recurring(s) * (left / days) + invoices;
    let exp = spent + burn(s) * (left / days);
    Some(Month {
        label: format!("{} {y}", MONTHS[m as usize - 1]),
        rev,
        exp,
        net: rev - exp,
        left,
        invoices,
    })
}

#[derive(Serialize)]
struct Ahead {
    label: String,
    /// recurring income, known invoices and contracts, minus all costs
    committed: f64,
    /// with the usual client work, and between which two amounts 8 times in 10
    expected: f64,
    lo: f64,
    hi: f64,
    rev: f64,
    cost: f64,
    /// corporate tax on last year's profit
    tax: f64,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Projection {
    rows: Vec<Ahead>,
    /// when committed money runs out
    out_date: Option<String>,
    /// what subscriptions grow a month
    trend: f64,
}
fn projection(s: &GameState, months: usize) -> Option<Projection> {
    let today = s.date()?;
    let (level, trend) = holt(&monthly(&s.hist.mrr));
    let n = s.monthly.len();
    let last = |k: usize| &s.monthly[n.saturating_sub(k)..];
    let mean = |all: &[f64]| all.iter().sum::<f64>() / all.len().max(1) as f64;
    let work = |m: &crate::state::MonthClose| {
        let all = m
            .books
            .rev
            .iter()
            .filter(|(k, _)| k.starts_with("Client work"));
        all.fold(0.0, |a, (_, v)| a + **v)
    };
    let usual = mean(&last(6).iter().map(work).collect::<Vec<_>>());
    let gigs = usual
        * if s.contracts.is_empty() && s.offers.is_empty() {
            0.6
        } else {
            1.0
        };
    let costs = burn(s);
    let nets: Vec<f64> = last(12).iter().map(|m| *m.rev - *m.cost).collect();
    let deviation = if nets.len() > 2 {
        let mid = mean(&nets);
        let all = nets.iter().fold(0.0, |a, v| a + (v - mid) * (v - mid));
        (all / (nets.len() as f64 - 1.0)).sqrt()
    } else {
        (costs * 0.25).max(500.0)
    };

    // [M71] corporate tax falls due in January on last year's profit; [M85] January's pay review lifts payroll
    let taxed = s.company.as_ref().is_some_and(|c| c.form != "sole");
    let mut year = today.year();
    let this_year = format!(" {year}");
    let sum = |all: &crate::json::Map<Num>| all.values().fold(0.0, |a, v| a + **v);
    let closed = s.monthly.iter().filter(|m| m.label.ends_with(&this_year));
    let mut profit = closed.fold(0.0, |a, m| a + *m.rev - *m.cost) + sum(&s.books.rev)
        - sum(&s.books.exp)
        - s.tax_loss.map_or(0.0, |v| v.0);
    let mut good_years = s.profit_years.map_or(0.0, |v| v.0);
    let staff = s.people.iter().filter(|p| !is_founder(p));
    let pay = staff.fold(0.0, |a, p| a + *p.salary * (1.0 + employer_security(s, p)));
    let raises = (pay + providers(s) + entities(s)) * (suggested_budget(s) / 100.0) * RAISED;
    let mut raise = 0.0;

    let (mut committed, mut expected) = (s.funds(), s.funds());
    let mut out_date = None;
    let mut rows = Vec::new();
    for k in 1..=months {
        let kth = k as f64;
        let (from, to) = (*s.day + (kth - 1.0) * 30.0, *s.day + kth * 30.0);
        let within = |d: f64| d > from && d <= to;
        let grown = trend * damped(kth);
        let subscriptions = (level + grown).max(0.0);
        let due = s.receivables.iter();
        let due = due.filter(|i| !i.bad && within(paid_on(s, i)));
        let due = due.fold(0.0, |a, i| a + *i.amt);
        // jobs in progress: what's left to invoice, when they're likely to finish
        let jobs = s.contracts.iter().filter(|c| {
            let ends = *c.start + (*s.day - *c.start) * (100.0 / percent(c).max(5.0));
            within(ends + *c.net + 5.0)
        });
        let jobs = jobs.fold(0.0, |a, c| a + (*c.pay - *c.paid_dep));
        let loans = s.loans.iter().filter(|l| *l.left >= kth);
        let debt = loans.fold(0.0, |a, l| a + *l.pmt);
        let day = today.plus(k as i64 * 30);
        let mut tax = 0.0;
        if day.year() > year {
            let rate = tax_rate(s, year as f64, good_years);
            if let Some(rate) = rate.filter(|_| taxed && profit > 0.0) {
                tax = profit * rate;
                good_years += 1.0;
            }
            profit = profit.min(0.0);
            year = day.year();
            let review = s.review.as_ref();
            let done = review.is_some_and(|r| *r.y == year as f64 && r.done == Some(true));
            if !done {
                raise = raises;
            }
        }
        let paid_off = s.offices.iter().filter_map(|o| o.loan.as_ref());
        let paid_off = paid_off.filter(|l| *l.left < kth);
        let paid_off = paid_off.fold(0.0, |a, l| a + *l.pay);
        let cost = costs - paid_off + raise + debt + tax;
        let rev = subscriptions + due + jobs;
        profit += rev + gigs - (cost - debt - tax);
        committed += rev - cost;
        expected += rev + gigs - cost;
        // 80% interval: errors add up like a random walk
        let band = 1.28 * deviation * kth.sqrt();
        let (y, m, _) = day.parts();
        let name = MONTHS[m as usize - 1];
        if out_date.is_none() && committed < 0.0 {
            out_date = Some(format!("{name} {y}"));
        }
        rows.push(Ahead {
            label: format!("{name} {:02}", y % 100),
            committed,
            expected,
            lo: expected - band,
            hi: expected + band,
            rev: rev + gigs,
            cost,
            tax,
        });
    }
    Some(Projection {
        rows,
        out_date,
        trend,
    })
}

/// [M40] What a customer is worth in all (Gupta & Lehmann 2003), and what it costs to win one.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Unit {
    id: String,
    arpu: f64,
    churn: f64,
    margin: f64,
    ltv: f64,
    cac: f64,
    ratio: f64,
    /// months; null: never
    payback: f64,
    gtm_cost: f64,
}
fn unit(s: &GameState, p: &Product) -> Unit {
    let sells = |a: &&crate::state::Activity| {
        let on = a.target.as_ref();
        on.is_some_and(|t| t.kind == "product" && t.id.as_ref() == Some(&p.id))
            && a.detail
                .as_ref()
                .is_some_and(|d| matches!(d.kind.as_str(), "marketing" | "sales"))
    };
    let gtm_cost = s.people.iter().fold(0.0, |a, x| {
        let all = x.activities.iter().filter(sells);
        a + *x.salary * all.fold(0.0, |a, y| a + *y.share)
    });
    let last = &p.hist[p.hist.len().saturating_sub(5)..];
    let won = match last {
        [first, .., now] => {
            (*now.users - *first.users) * (30.0 / ((last.len() as f64 - 1.0) * 7.0))
        }
        _ => 0.0,
    };
    let over = |a: f64, b: f64| if b == 0.0 { 0.0 } else { a / b };
    let arpu = over(*p.mrr, *p.paying);
    let churn = tables().cats.get(&p.cat).map_or(0.0, |c| c.churn);
    let margin = if *p.mrr == 0.0 {
        0.0
    } else {
        (1.0 - hosting(p, month_year(s)) / *p.mrr).max(0.0)
    };
    let ltv = over(arpu * margin, churn);
    let cac = gtm_cost / (won.max(0.0) * over(*p.paying, *p.users).max(0.02)).max(1.0);
    Unit {
        id: p.id.clone(),
        arpu,
        churn,
        margin,
        ltv,
        cac,
        ratio: over(ltv, cac),
        payback: if arpu * margin == 0.0 {
            f64::INFINITY
        } else {
            cac / (arpu * margin)
        },
        gtm_cost,
    }
}

#[derive(Serialize)]
struct Advice {
    level: &'static str,
    text: FeedMessage,
}
/// What your accountant and your head of finance tell you.
fn advice(
    s: &GameState,
    tier: usize,
    me: &Month,
    ahead: &Projection,
    units: &[Unit],
) -> Vec<Advice> {
    let mut out = Vec::new();
    let mut add = |level, key: &str, params: &[(&str, Value)]| {
        out.push(Advice {
            level,
            text: msg(key, params),
        });
    };
    let part = |a: f64, b: f64| -> Value { round((a / b) * 100.0).into() };
    let (cash, burn, sales) = (s.funds(), burn(s), recurring(s));
    let last = ahead.rows.last().map_or(cash, |r| r.committed);
    if let Some(when) = &ahead.out_date {
        add(
            "bad",
            "On committed income alone, cash runs out in {{outDate}}. Cut costs, raise prices, take client work or borrow before then.",
            &[("outDate", when.clone().into())],
        );
    } else if last > cash * 1.5 && cash > burn * 6.0 {
        let more = ((last - burn * 6.0) / 12.0 / 3_200.0).floor();
        add(
            "good",
            "Cash keeps growing. You could afford about {{v0}} more hires and still keep six months of runway.",
            &[("v0", more.into())],
        );
    }
    let up = me.net >= 0.0;
    let counted: Value = if me.invoices == 0.0 {
        "".into()
    } else {
        msg(
            ", counting {{v0}} of invoices expected in",
            &[("v0", euros(me.invoices).into())],
        )
        .into()
    };
    add(
        if up { "good" } else { "warn" },
        "{{label}} should close at {{v1}}{{v2}}{{v3}}.",
        &[
            ("label", me.label.clone().into()),
            ("v1", if up { "+" } else { "−" }.into()),
            ("v2", euros(me.net.abs()).into()),
            ("v3", counted),
        ],
    );
    let late: Vec<_> = s.receivables.iter().filter(|i| *s.day > *i.due).collect();
    if !late.is_empty() {
        let mut who: Vec<&str> = Vec::new();
        for i in &late {
            if who.len() < 2 && !who.contains(&i.client.as_str()) {
                who.push(&i.client);
            }
        }
        let plural = if late.len() > 1 {
            msg("s are", &[]).into()
        } else {
            " is".into()
        };
        let owed = late.iter().fold(0.0, |a, i| a + *i.amt);
        add(
            "warn",
            "{{length}} invoice{{v1}} overdue ({{v2}}). I'm chasing them; ask for deposits from {{v3}} next time.",
            &[
                ("length", (late.len() as f64).into()),
                ("v1", plural),
                ("v2", euros(owed).into()),
                ("v3", who.join(" and ").into()),
            ],
        );
    }
    let pay = payroll(s);
    if pay > 0.0 && sales > 0.0 && pay / sales > 1.2 && s.people.len() > 3 {
        add(
            "warn",
            "Salaries are {{v0}}% of recurring revenue. Healthy software companies keep it under 60–70%.",
            &[("v0", part(pay, sales))],
        );
    }
    let servers = hosting_now(s);
    if servers > 0.0 && sales > 0.0 && servers / sales > 0.25 {
        add(
            "warn",
            "Hosting eats {{v0}}% of subscription revenue. An ops engineer or a better stack would help margins.",
            &[("v0", part(servers, sales))],
        );
    }
    let rent = rent(s);
    if rent > 0.0 && rent > burn * 0.3 {
        add(
            "warn",
            "Rent is {{v0}}% of costs. That's high for your size.",
            &[("v0", part(rent, burn))],
        );
    }
    let dear = s.loans.iter().find(|l| *l.apr > 12.0);
    if let Some(l) = dear.filter(|_| cash > burn * 6.0) {
        add(
            "warn",
            "{{lender}} charges {{v1}}%. You have the cash to repay it early and save the interest.",
            &[
                ("lender", l.lender.clone().into()),
                ("v1", fixed(*l.apr, 1).into()),
            ],
        );
    }
    if (ahead.out_date.is_some() || cash < burn * 3.0)
        && s.loans.is_empty()
        && let Some(n) = best_lender(s)
    {
        add(
            "warn",
            "You qualify for {{n}}. Apply before you need it: banks lend to companies that don't look desperate.",
            &[("n", n.into())],
        );
    }
    let debt = s.loans.iter().fold(0.0, |a, l| a + *l.pmt);
    if debt > 0.0 {
        add(
            if debt > sales * 0.4 { "warn" } else { "good" },
            "Loan payments: {{v0}} a month.",
            &[("v0", euros(debt).into())],
        );
    }
    if tier < 2 {
        return out;
    }
    for u in units {
        let Some(p) = s.products.iter().find(|p| p.id == u.id) else {
            continue;
        };
        let name = || ("name", p.name.clone().into());
        if u.gtm_cost > 0.0 && u.ratio > 0.0 && u.ratio < 1.0 {
            add(
                "bad",
                "{{name}}: each paying customer costs {{v1}} to win and is worth {{v2}}. Growth loses money: raise the price or cut acquisition spend.",
                &[
                    name(),
                    ("v1", euros(u.cac).into()),
                    ("v2", euros(u.ltv).into()),
                ],
            );
        } else if u.ratio >= 3.0 {
            add(
                "good",
                "{{name}}: lifetime value is {{v1}}× acquisition cost. Spend more on marketing and sales.",
                &[name(), ("v1", fixed(u.ratio, 1).into())],
            );
        }
        if p.model != "once" && *p.rating >= 4.2 && u.churn < 0.04 {
            add(
                "good",
                "{{name}} is well rated and sticky: there is room to raise the price ~10%.",
                &[name()],
            );
        }
    }
    out
}

#[derive(Serialize)]
pub struct Forecast {
    month: Option<Month>,
    ahead: Option<Projection>,
    advice: Vec<Advice>,
    /// per product, for a head of finance
    units: Vec<Unit>,
    /// when each open invoice is likely to be paid
    expected: Vec<f64>,
}
pub fn forecast(s: &GameState, months: usize) -> Forecast {
    let tier = tier(s);
    let (month, ahead) = (month(s), projection(s, months));
    let live = s.products.iter().filter(|p| p.stage != "dev");
    let units: Vec<Unit> = live.filter(|_| tier >= 2).map(|p| unit(s, p)).collect();
    let says = month.as_ref().zip(ahead.as_ref()).filter(|_| tier > 0);
    Forecast {
        advice: says.map_or_else(Vec::new, |(m, a)| advice(s, tier, m, a, &units)),
        month,
        ahead,
        units,
        expected: s.receivables.iter().map(|i| paid_on(s, i)).collect(),
    }
}

/// The money at a glance, for the bar at the top.
#[derive(Serialize)]
pub struct Money {
    /// 0 no finance staff, 1 an accountant, 2 a head of finance
    tier: usize,
    month: Option<Month>,
    cash: f64,
    earned: f64,
    /// what the money changes by in a month
    net: f64,
    /// until it runs out; null when it doesn't shrink
    months: f64,
    sales: Sales,
}
pub fn money(s: &GameState) -> Money {
    let now = pace(s, 0.0);
    Money {
        tier: tier(s),
        month: month(s),
        cash: now.cash,
        earned: now.earned,
        net: now.net,
        months: now.months,
        sales: sales(s),
    }
}
