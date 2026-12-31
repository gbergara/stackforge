//! The end of a day and of a month: the books, corporate tax, and what happens in the world
//! (`src/engine/ledger.ts`, `src/engine/macro.ts`).
use crate::crew::is_founder;
use crate::feed::{feed, msg};
use crate::js::{MONTHS, euros, fixed, round, text};
use crate::json::{Map, Num};
use crate::money::{log, of_year, spend};
use crate::state::{Books, GameState, MonthClose};
use crate::tables::{EmployerRate, tables};

/// Months kept in the books: twenty years.
const MONTHS_KEPT: usize = 240;
/// Days in the charts.
const CHART: usize = 180;
const CORPORATE_TAX: &str = "Taxes|Corporate tax";

/// Before a company, what's left in the till goes to your own account.
pub fn fold_work(s: &mut GameState) {
    if s.company.is_none() && *s.cash != 0.0 {
        *s.savings += *s.cash;
        s.cash = Num(0.0);
    }
}

fn sum(all: &Map<Num>) -> f64 {
    all.values().fold(0.0, |a, v| a + **v)
}
/// What products bring in every month.
pub fn recurring(s: &GameState) -> f64 {
    s.products.iter().fold(0.0, |a, p| a + *p.mrr)
}
/// A month's profit before corporate tax.
pub fn before_tax(m: &MonthClose) -> f64 {
    let tax = m.books.exp.get(CORPORATE_TAX);
    *m.rev - *m.cost + tax.map_or(0.0, |v| v.0)
}
fn debts(s: &GameState) -> f64 {
    let loans = s.loans.iter().fold(0.0, |a, l| a + *l.bal);
    let homes = s.offices.iter().filter_map(|o| o.loan.as_ref());
    loans + homes.fold(0.0, |a, l| a + *l.bal)
}

impl GameState {
    /// The company's money with what's pending this month: what plans, forecasts and valuations count on.
    pub fn funds(&self) -> f64 {
        *self.cash + self.cash_acc.as_ref().map_or(0.0, sum)
    }
}
/// Books what was pending in the company's account: a line each, and only then the balance moves.
pub fn book_pending(s: &mut GameState, note: &str) {
    for (k, v) in s.cash_acc.take().unwrap_or_default() {
        *s.cash += *v;
        log(s, &k, *v, note.to_owned(), "recurring");
    }
}

/// Before a company, the ledger says what the month's running income and costs were.
fn unregistered_lines(s: &mut GameState, books: &Books, note: &str) {
    for (k, v) in &books.rev {
        let steady = ["Subscriptions|", "Employment|", "Office|Sublet income"];
        if steady.iter().any(|x| k.starts_with(x)) {
            log(s, k, **v, note.to_owned(), "recurring");
        }
    }
    for (k, v) in &books.exp {
        let pay = k.starts_with("Salaries|") || k.starts_with("Living costs|");
        let steady = [
            "Office|Rent",
            "Infrastructure|Hosting",
            "Taxes|Social security (RETA)",
        ];
        if (pay && k != "Salaries|Severance") || steady.contains(&k.as_str()) {
            log(s, k, -**v, note.to_owned(), "recurring");
        }
    }
}

/// On the 1st: the books of last month are closed. Says whether it did.
pub fn close_month(s: &mut GameState) -> bool {
    let Some(date) = s.date().filter(|d| d.parts().2 == 1) else {
        return false;
    };
    if *s.day == 0.0 {
        return false;
    }
    let (year, month, _) = date.plus(-1).parts();
    let label = format!("{} {year}", MONTHS[month as usize - 1]);
    let books = std::mem::take(&mut s.books);
    let note = || format!("Monthly total · {label}");
    if s.company.is_some() {
        book_pending(s, &note());
    } else {
        unregistered_lines(s, &books, &note());
    }
    let (rev, cost) = (sum(&books.rev), sum(&books.exp));
    s.monthly.push(MonthClose {
        label,
        rev: Num(rev),
        cost: Num(cost),
        books,
        heads: Some(Num(
            s.people.iter().filter(|p| !is_founder(p)).count() as f64
        )),
        cash: Some(Num(round(*s.cash))),
        savings: Some(Num(round(*s.savings))),
        mrr: Some(Num(round(recurring(s)))),
        debt: Some(Num(round(debts(s)))),
        day: Some(s.day),
    });
    if s.monthly.len() > MONTHS_KEPT {
        s.monthly.remove(0);
    }
    *s.retained += rev - cost;
    if month == 12 {
        corporate_tax(s, year as f64);
    }
    true
}

pub fn tax_law(cc: &str) -> &'static EmployerRate {
    let all = &tables().employers;
    let law = all.get(cc).or_else(|| all.get("ES"));
    law.expect("Spain is listed")
}
/// The part of its profits a company pays that year, after some years in profit. None: nothing until it pays them out.
pub fn tax_rate(s: &GameState, y: f64, good_years: f64) -> Option<f64> {
    let cc = s.head_country();
    // Tax Code art. 284 §1.15: accredited software companies
    if cc == "RU" && s.it_acc.is_some() && y >= 2022.0 {
        return Some(if y >= 2025.0 { 0.05 } else { 0.0 });
    }
    let law = tax_law(cc);
    if law.kept.is_some_and(|from| y >= from) {
        return None;
    }
    if cc == "ES" && y >= 2013.0 && good_years < 2.0 {
        return Some(0.15);
    }
    let now = law.cit.iter().rev().find(|(from, _)| y >= *from);
    Some(now.unwrap_or(&law.cit[0]).1 / 100.0)
}
/// Tax on last year's profit where the company is based; losses are carried forward.
pub fn corporate_tax(s: &mut GameState, y: f64) {
    if s.company.as_ref().is_none_or(|c| c.form == "sole") {
        return;
    }
    let year = format!(" {}", text(y));
    let months = s.monthly.iter().filter(|m| m.label.ends_with(&year));
    let before_tax = |m: &MonthClose| {
        let tax = m.books.exp.get(CORPORATE_TAX).map_or(0.0, |v| v.0);
        *m.rev - *m.cost + tax
    };
    let profit = months.fold(0.0, |a, m| a + before_tax(m)) - s.tax_loss.map_or(0.0, |v| v.0);
    if profit <= 0.0 {
        s.tax_loss = Some(Num(-profit));
        return;
    }
    s.tax_loss = Some(Num(0.0));
    let cc = s.head_country();
    let law = tax_law(cc);
    let good_years = s.profit_years.map_or(0.0, |v| v.0);
    let Some(rate) = tax_rate(s, y, good_years) else {
        let head = msg("No corporate tax in {{l}}", &[("l", law.l.as_str().into())]);
        let body = msg(
            "{{v0}} profit in {{yr}}, kept in the company: Estonia taxes profits only when they're paid out.",
            &[("v0", euros(profit).into()), ("yr", y.into())],
        );
        feed(s, "", head, body, None, None);
        return;
    };
    s.profit_years = Some(Num(good_years + 1.0));
    let tax = round(profit * rate);
    let shown = round(rate * 100.0);
    let note = format!(
        "Corporate tax {} ({}, {}% of {})",
        text(y),
        law.l,
        text(shown),
        euros(profit)
    );
    if tax > 0.0 {
        spend(s, CORPORATE_TAX, tax, note, false);
    }
    let head = msg(
        "Corporate tax for {{yr}}: {{v1}}",
        &[("yr", y.into()), ("v1", euros(tax).into())],
    );
    let body = msg(
        "{{v0}}% of {{v1}} profit, in {{l}}.",
        &[
            ("v0", shown.into()),
            ("v1", euros(profit).into()),
            ("l", law.l.as_str().into()),
        ],
    );
    feed(s, "bad", head, body, None, None);
}

/// What happens in the world that day, and every January how the economy is doing.
pub fn economy(s: &mut GameState) {
    let Some((y, m, d)) = s.date().map(|d| d.parts()) else {
        return;
    };
    let today = format!("{y}-{m:02}-{d:02}");
    for (_, title, body) in tables().news.iter().filter(|n| n.0 == today) {
        feed(s, "", msg(title, &[]), msg(body, &[]), None, None);
    }
    if (m, d) != (1, 2) {
        return;
    }
    let growth = of_year(&tables().gdp, y as f64);
    let head = msg(
        "The economy in {{v0}}: {{v1}}{{v2}}%",
        &[
            ("v0", (y as f64).into()),
            ("v1", if growth > 0.0 { "+" } else { "" }.into()),
            ("v2", fixed(growth, 1).into()),
        ],
    );
    let (kind, body) = if growth < 0.0 {
        ("bad", "Recession. Expect fewer gigs and tougher banks.")
    } else if growth > 4.0 {
        ("", "Booming. Clients are spending.")
    } else {
        ("", "Steady growth.")
    };
    feed(s, kind, head, msg(body, &[]), None, None);
}

/// Companies you opened in other countries that are ready today.
pub fn new_entities(s: &mut GameState) {
    let ready = s.entities.iter().flatten();
    let ready = ready.filter(|e| e.kind == "sub" && *e.ready == *s.day);
    let ready: Vec<String> = ready.map(|e| e.cc.clone()).collect();
    for cc in ready {
        let head = msg(
            "Your {{v0}} subsidiary is ready",
            &[("v0", tables().country_name(&cc).into())],
        );
        let body = msg(
            "You can now employ people there directly, with local contracts. Company → Employment: move EOR staff or contractors there to save fees and risk.",
            &[],
        );
        feed(s, "good", head, body, None, None);
    }
}
/// The last thing each day: a warning when the money runs out, and the charts.
pub fn day_end(s: &mut GameState) {
    let before = s.hist.cash.last().is_some_and(|v| **v >= 0.0);
    if *s.cash < 0.0 && before {
        let body = if s.company.is_some() {
            "Cut costs, take client work, or borrow to stay alive."
        } else {
            "Take a freelance gig fast."
        };
        let head = msg("You're out of money", &[]);
        feed(s, "bad", head, msg(body, &[]), None, None);
    }
    let users = s.products.iter().fold(0.0, |a, p| a + *p.users);
    let today = [round(*s.cash), recurring(s), round(users)];
    let h = &mut s.hist;
    for (list, v) in [&mut h.cash, &mut h.mrr, &mut h.users]
        .into_iter()
        .zip(today)
    {
        list.push(Num(v));
        if list.len() > CHART {
            list.remove(0);
        }
    }
}
