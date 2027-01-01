//! Banks, their loans and their fees.
use serde::Serialize;

use crate::actions::Reply;
use crate::clients::logistic;
use crate::dayjob::{book_other, note_month, personal};
use crate::feed::{Value, feed, feed_by, join, msg};
use crate::js::{euros, fixed, pow, round, text};
use crate::json::Num;
use crate::managers::back_office_lead;
use crate::money::{demand, financing, of_year, reputation, spend};
use crate::own_life::too_young;
use crate::state::{FeedMessage, GameState, Loan, LoanApp};
use crate::tables::{Bank, HOME_CITY, Terms, tables};
use crate::tax_returns::finance_files;

/// Days with a bank before it knows you.
const KNOWS: f64 = 180.0;
/// What a card abroad adds to every payment.
pub const ABROAD: f64 = 0.02;

pub fn bank(id: &str) -> Option<&'static Bank> {
    tables().banks.get(id)
}
fn open(b: &Bank, y: f64) -> bool {
    y >= b.from && b.to.is_none_or(|to| y < to)
}
/// The bank an account is with today, after mergers.
fn now(id: &str, y: f64) -> &str {
    let mut id = id;
    for _ in 0..6 {
        let Some(b) = bank(id).filter(|b| b.to.is_some_and(|to| y >= to)) else {
            break;
        };
        let Some(next) = &b.next else { break };
        id = next;
    }
    id
}
/// The usual bank of a country, by its name there.
fn local(b: &Bank, cc: &str) -> Bank {
    let mut b = b.clone();
    if b.id == "local" {
        let firms = &tables().firms;
        let there = firms.local.iter().find(|x| x.cc == cc);
        let name = match there {
            Some(x) => {
                let banks = x.big.iter().find(|(t, _)| t == "bank");
                banks.and_then(|(_, names)| names.first())
            }
            None => firms.big.iter().find(|(t, _)| t == "bank").map(|x| &x.1),
        };
        if let Some(name) = name {
            b.n.clone_from(name);
        }
    }
    b
}
/// The bank with an id, as it's called today in a country.
pub fn named(id: &str, y: f64, cc: &str) -> Bank {
    let b = bank(now(id, y)).or_else(|| bank("local"));
    local(b.expect("the tables list a local bank"), cc)
}
fn usual(cc: &str, y: f64) -> &'static str {
    if cc == "ES" {
        return now("lacaixa", y);
    }
    let mut all = tables().banks.rows.iter();
    let own = all.find(|b| b.cc == cc && open(b, y) && b.kind != "neo");
    own.map_or("local", |b| &b.id)
}
/// The banks you can choose in a country.
pub fn choice(cc: &str, y: f64) -> Vec<Bank> {
    let all = || tables().banks.rows.iter().filter(|b| open(b, y));
    let mut out: Vec<Bank> = all().filter(|b| b.cc == cc).cloned().collect();
    let some = !out.is_empty();
    let rest = all().filter(|b| b.cc == "*" && !(some && (b.id == "local" || b.id == "localsav")));
    out.extend(rest.map(|b| local(b, cc)));
    out
}
/// The bank a new mortgage comes from: yours at home, the country's main one abroad.
pub fn new_lender(s: &GameState, cc: &str) -> String {
    if cc == s.home_country() {
        yours(s).id
    } else {
        usual(cc, s.year()).into()
    }
}
/// The country whose law a mortgage follows: its bank's.
pub fn lender_country(s: &GameState, id: Option<&str>, cc: &str) -> String {
    lender_of(s, id, cc).cc
}
/// Who a mortgage on a home in a country is with: yours, when nobody wrote it down.
pub fn lender_of(s: &GameState, id: Option<&str>, cc: &str) -> Bank {
    match id.filter(|x| !x.is_empty()) {
        Some(id) => named(id, s.year(), cc),
        None => yours(s),
    }
}
pub fn yours(s: &GameState) -> Bank {
    let (cc, y) = (s.home_country(), s.year());
    named(s.pbank.as_deref().unwrap_or_else(|| usual(cc, y)), y, cc)
}
pub fn business(s: &GameState) -> Bank {
    let (cc, y) = (s.head_country(), s.year());
    let id = s.bbank.as_deref().or(s.pbank.as_deref());
    named(id.unwrap_or_else(|| usual(cc, y)), y, cc)
}
pub fn in_money(s: &GameState, fee: f64) -> f64 {
    round(fee * s.cpi() * 100.0) / 100.0
}
/// Where the money is: the company's country, or yours without one.
fn money_country(s: &GameState) -> &'static str {
    match s.company {
        Some(_) => s.head_country(),
        None => s.home_country(),
    }
}

/// Whether a bank has had your account for half a year.
pub fn knows(s: &GameState, id: &str) -> bool {
    let since = |d: Option<Num>| *s.day - d.map_or(0.0, |d| d.0) >= KNOWS;
    (yours(s).id == id && since(s.pbank_day))
        || (s.company.is_some() && s.bank && business(s).id == id && since(s.bbank_day))
}

/// Who lends, and on what terms.
struct Lender {
    id: String,
    n: String,
    terms: Terms,
    bank: Option<String>,
}
fn lender(s: &GameState, id: &str) -> Option<Lender> {
    let y = s.year();
    let cc = money_country(s);
    let mut parts = id.split('/');
    let bank_id = parts.next().unwrap_or_default();
    let Some(prod) = parts.next().filter(|p| !p.is_empty()) else {
        let l = tables().lenders.iter().find(|l| l.id == id)?;
        // Spain's public lender to new firms
        let spain = l.id == "gov" && y >= l.from && cc == "ES";
        return Some(Lender {
            id: l.id.clone(),
            n: if spain { "ENISA".into() } else { l.n.clone() },
            terms: l.terms.clone(),
            bank: None,
        });
    };
    let b = local(bank(now(bank_id, y))?, cc);
    let of = |kind: &str| {
        let all = tables().loans.iter().find(|x| x.kind == kind)?;
        all.all.iter().find(|t| t.prod == prod)
    };
    let terms = of(&b.kind).or_else(|| of("bank"))?.clone();
    Some(Lender {
        id: format!("{}/{prod}", b.id),
        n: b.n,
        terms,
        bank: Some(b.id),
    })
}
fn meets(s: &GameState, need: &str) -> bool {
    let months = s
        .first_rev_day
        .map_or(0.0, |d| ((*s.day - *d) / 30.0).floor());
    match need {
        "business" => s.company.as_ref().is_some_and(|c| c.form != "sole"),
        "registered" => s.company.is_some(),
        "hist12" => months >= 12.0,
        "hist6" => months >= 6.0,
        "hist3" => months >= 3.0,
        "product" => !s.products.is_empty(),
        _ => false,
    }
}
/// How a lender sees your books.
struct Books {
    /// Altman's Z'' (1995) for a private company, between -5 and 8
    z: f64,
    /// income a month before interest
    income: f64,
}
fn books(s: &GameState) -> Books {
    let day = *s.day;
    let value = |a: f64, x: &crate::state::GameStateAsset| {
        a + (*x.cost * (1.0 - (day - *x.day) / *x.life)).max(0.0)
    };
    let owed = s.receivables.iter().fold(0.0, |a, i| a + *i.amt);
    let assets = (s.funds() + owed + s.assets.iter().fold(0.0, value)).max(1.0);
    let debt = s.loans.iter().fold(0.0, |a, l| a + *l.bal);
    let soon = s
        .loans
        .iter()
        .fold(0.0, |a, l| a + l.bal.min(12.0 * *l.pmt));
    let working = s.funds() + owed - soon;
    let last = &s.monthly[s.monthly.len().saturating_sub(12)..];
    let (rev, cost) = last
        .iter()
        .fold((0.0, 0.0), |(r, c), m| (r + *m.rev, c + *m.cost));
    let year = |x: &&crate::state::Tx| x.cat == "Finance|Interest" && day - *x.day <= 365.0;
    let interest = s.ledger.iter().filter(year).fold(0.0, |a, x| a - *x.amt);
    let earned = if last.is_empty() {
        0.0
    } else {
        ((rev - cost) * 12.0) / last.len() as f64 + interest
    };
    let own = if debt > 0.0 {
        ((assets - debt) / debt).min(4.0)
    } else {
        4.0
    };
    let z = 6.56 * (working / assets)
        + 3.26 * (*s.retained / assets)
        + 6.72 * (earned / assets)
        + 1.05 * own;
    let months = last.len().max(1) as f64;
    let income = if last.is_empty() {
        0.0
    } else {
        (rev - cost) / months + interest / 12.0
    };
    Books {
        z: z.clamp(-5.0, 8.0),
        income,
    }
}
/// What a lender asks for: a customer of the bank for half a year needs less history.
fn asks(s: &GameState, l: &Lender) -> Vec<&'static str> {
    let known = l.bank.as_ref().is_some_and(|b| knows(s, b));
    let all = l.terms.req.iter().map(|need| match need.as_str() {
        "hist3" if known => "",
        "hist12" if known => "hist6",
        "hist6" if known => "hist3",
        "hist3" => "hist3",
        "hist6" => "hist6",
        "hist12" => "hist12",
        "business" => "business",
        "registered" => "registered",
        "product" => "product",
        _ => "vc",
    });
    all.filter(|need| !need.is_empty()).collect()
}
/// The chance a lender says yes.
fn approval(s: &GameState, l: &Lender, z: f64) -> f64 {
    let ok = asks(s, l).into_iter().all(|need| meets(s, need));
    if !ok || *s.credit_ban > *s.day {
        return 0.0;
    }
    let base = if l.terms.min < -50.0 {
        0.9
    } else {
        logistic(z - l.terms.min, 2.2, 0.0)
    };
    // credit tightens in recessions
    (base * demand(s.year()).min(1.0)).clamp(0.0, 0.97)
}

/// The monthly payment of a loan at a monthly rate.
fn annuity(amount: f64, rate: f64, months: f64) -> f64 {
    if months <= 0.0 {
        amount
    } else if rate > 0.0 {
        (amount * rate) / (1.0 - pow(1.0 + rate, -months))
    } else {
        amount / months
    }
}

/// Lenders answer.
pub fn loan_answers(s: &mut GameState) {
    let day = *s.day;
    for a in s.loan_apps.clone() {
        if day < *a.decide {
            continue;
        }
        s.loan_apps.retain(|x| x.id != a.id);
        let Some(l) = lender(s, &a.lid) else {
            continue;
        };
        let z = books(s).z;
        let chance = approval(s, &l, z);
        if !s.rng().chance(chance) {
            let why = if z < 1.1 {
                "is in the distress zone"
            } else {
                "could be stronger"
            };
            let head = msg("{{n}} declined your loan", &[("n", l.n.into())]);
            let body = msg(
                "Their risk team said no. Your credit score (Altman Z'' {{v0}}) {{v1}}.",
                &[("v0", fixed(z, 2).into()), ("v1", msg(why, &[]).into())],
            );
            feed(s, "bad", head, body, None, None);
            continue;
        }
        let rate = *a.apr / 1_200.0;
        let payment = if l.terms.grace > 0.0 {
            *a.amt * rate
        } else {
            annuity(*a.amt, rate, *a.term)
        };
        let id = s.uid("ln");
        s.loans.push(Loan {
            id,
            lid: l.id,
            lender: l.n.clone(),
            kind: l.terms.kind.clone(),
            guar: Some(l.terms.guar),
            p: a.amt,
            bal: a.amt,
            apr: a.apr,
            term: a.term,
            left: a.term,
            grace: Num(l.terms.grace),
            pmt: Num(payment),
            start: Num(day),
            missed: Num(0.0),
        });
        let amount = euros(*a.amt);
        let note = format!(
            "{}: {amount} at {}% over {} months",
            l.terms.kind,
            fixed(*a.apr, 2),
            text(*a.term)
        );
        financing(s, &format!("Financing|Loan from {}", l.n), *a.amt, note);
        if l.terms.fee > 0.0 {
            let fee = round(*a.amt * l.terms.fee);
            let note = format!(
                "{}: arrangement fee {}%",
                l.n,
                fixed(l.terms.fee * 100.0, 1)
            );
            spend(s, "Finance|Loan fees", fee, note, false);
        }
        let head = msg("{{n}} approved your loan", &[("n", l.n.into())]);
        let body = msg(
            "{{v0}} is in your account. Payments of about {{v1}} are taken on the 1st of each month.",
            &[("v0", amount.into()), ("v1", euros(payment).into())],
        );
        feed(s, "good", head, body, None, None);
    }
}

/// The month's payments; without a company, from your own account.
pub fn loan_payments(s: &mut GameState) {
    if s.company.is_some() || s.loans.is_empty() {
        return pay_loans(s);
    }
    let before = *s.savings;
    *s.cash += before;
    s.savings = Num(0.0);
    pay_loans(s);
    *s.savings += *s.cash;
    s.cash = Num(0.0);
    if *s.savings != before {
        let paid = *s.savings - before;
        crate::dayjob::note_private(s, paid, "Loan payments".into());
    }
}
fn pay_loans(s: &mut GameState) {
    let day = *s.day;
    for i in 0..s.loans.len() {
        let l = &s.loans[i];
        let merged = l.lid.contains('/').then(|| lender(s, &l.lid)).flatten();
        let name = merged.map_or_else(|| l.lender.clone(), |x| x.n);
        let rate = *l.apr / 1_200.0;
        let interest = *l.bal * rate;
        let pay = if day - *l.start < *l.grace * 30.0 {
            interest
        } else {
            (*l.bal + interest).min(annuity(*l.bal, rate, l.left.max(1.0)))
        };
        s.loans[i].lender.clone_from(&name);
        if *s.cash >= pay {
            let note = format!("{name}: interest");
            spend(s, "Finance|Interest", interest, note, false);
            let back = pay - interest;
            if back > 0.0 {
                let note = format!("{name}: principal");
                financing(s, "Financing|Loan repayment", -back, note);
            } else {
                *s.cash -= back;
                *s.books.fin -= back;
            }
            let l = &mut s.loans[i];
            l.bal = Num((*l.bal - back).max(0.0));
            *l.left -= 1.0;
            l.pmt = Num(pay);
            l.missed = Num(0.0);
            continue;
        }
        *s.loans[i].missed += 1.0;
        let missed = *s.loans[i].missed;
        let fee = round(pay * 0.05);
        spend(
            s,
            "Finance|Late fees",
            fee,
            format!("{name}: missed payment"),
            false,
        );
        let more: Value = if 3.0 - missed > 0.0 {
            let left = [("v0", (3.0 - missed).into())];
            msg("{{v0}} more and the loan defaults.", &left).into()
        } else {
            "".into()
        };
        let who = [("lender", name.as_str().into())];
        let body = msg(
            "Not enough cash for {{v0}}. Late fee {{v1}}. {{v2}}",
            &[
                ("v0", euros(pay).into()),
                ("v1", euros(fee).into()),
                ("v2", more),
            ],
        );
        let head = msg("Missed a loan payment to {{lender}}", &who);
        feed(s, "bad", head, body, None, None);
        if missed >= 3.0 {
            s.credit_ban = Num(day + 365.0);
            reputation(s, -10.0, format!("Defaulted on a loan from {name}"));
            let until = s.day_text(day + 365.0);
            let body = msg(
                "They've passed it to collections. No lender will talk to you until {{v0}}.",
                &[("v0", until.into())],
            );
            let head = msg("Your loan from {{lender}} defaulted", &who);
            feed(s, "bad", head, body, None, None);
            s.loans[i].missed = Num(0.0);
        }
    }
    let (left, done) = std::mem::take(&mut s.loans)
        .into_iter()
        .partition(|l: &Loan| *l.bal >= 1.0);
    s.loans = left;
    for l in done {
        let head = msg(
            "Loan from {{lender}} paid off",
            &[("lender", l.lender.into())],
        );
        let body = msg("One less monthly payment.", &[]);
        feed(s, "good", head, body, None, None);
    }
}

/// On the 1st: mergers, account fees, and the cheapest account for the company.
pub fn bank_month(s: &mut GameState) {
    if s.date().is_none_or(|d| d.parts().2 != 1) {
        return;
    }
    let pbank = s.pbank.take();
    s.pbank = merged(s, pbank, "personal");
    let bbank = s.bbank.take();
    s.bbank = merged(s, bbank, "business");
    let b = yours(s);
    let fee = in_money(s, b.fee);
    if fee > 0.0 {
        personal(s, -fee, format!("{}: account fee", b.n));
    }
    abroad(s, &b);
    accounts(s);
    if s.company.is_none() || !s.bank {
        return;
    }
    cheapest(s);
    let b = business(s);
    let fee = in_money(s, b.biz);
    if fee > 0.0 {
        spend(
            s,
            "Finance|Bank fees",
            fee,
            format!("{}: account fee", b.n),
            false,
        );
    }
}
fn merged(s: &mut GameState, id: Option<String>, which: &str) -> Option<String> {
    let id = id?;
    let next = now(&id, s.year()).to_owned();
    if id.is_empty() || next == id {
        return Some(id);
    }
    if let (Some(a), Some(b)) = (bank(&id), bank(&next)) {
        let head = msg(
            "Your {{w}} account is now with {{n}}",
            &[("w", msg(which, &[]).into()), ("n", b.n.as_str().into())],
        );
        let body = msg(
            "{{a}} is now part of {{n}}. Same money, new name on the card.",
            &[("a", a.n.as_str().into()), ("n", b.n.as_str().into())],
        );
        feed_by(s, "", head, body, &b.n);
    }
    Some(next)
}
/// Finance moves the company to the cheapest account, unless you chose one.
fn cheapest(s: &mut GameState) {
    if !finance_files(s) || s.bfin == Some(false) {
        return;
    }
    let all = choice(s.head_country(), s.year());
    let best = all.into_iter().min_by(|a, b| {
        let fee = a.biz.total_cmp(&b.biz);
        fee.then(a.od.total_cmp(&b.od))
    });
    let cur = business(s);
    let Some(best) = best.filter(|b| b.id != cur.id) else {
        return;
    };
    let (was, less) = (in_money(s, cur.biz), in_money(s, best.biz));
    if was - less < 3.0 {
        return;
    }
    s.bbank = Some(best.id);
    s.bbank_day = Some(s.day);
    let head = msg(
        "Finance moved the business account to {{n}}",
        &[("n", best.n.as_str().into())],
    );
    let body = msg(
        "{{cur}} charged {{a}} a month; {{n}} charges {{b}}.",
        &[
            ("cur", cur.n.into()),
            ("a", euros(was).into()),
            ("n", best.n.into()),
            ("b", euros(less).into()),
        ],
    );
    match back_office_lead(s, "finance").map(|p| p.name.clone()) {
        Some(who) => feed_by(s, "", head, body, &who),
        None => feed(s, "", head, body, None, None),
    }
}

/// A country's money that year.
pub fn currency(cc: &str, y: f64) -> &str {
    match tables().currencies.get(cc) {
        Some(c) if c.euro.is_some_and(|from| y >= from) => "EUR",
        Some(c) => &c.code,
        None => cc,
    }
}
/// The account that pays for something: its bank and country.
fn payer(s: &GameState, own: &Bank, what: &str) -> (Bank, String) {
    let route = s.route.as_ref();
    let id = match what {
        "living" => route.and_then(|r| r.living.as_ref()),
        id => route.and_then(|r| r.props.as_ref()?.get(id)),
    };
    let other = id.and_then(|id| s.paccts.iter().flatten().find(|a| a.id == *id));
    if let Some(a) = other {
        return (named(&a.bank, s.year(), &a.cc), a.cc.clone());
    }
    let cc = match own.cc.as_str() {
        "*" => s.home_country(),
        cc => cc,
    };
    (own.clone(), cc.to_owned())
}
/// What a month between countries costs: converting what you pay to live and your mortgages, and the accounts at
/// foreign lenders.
pub struct Crossing {
    pub living: f64,
    pub repay: f64,
    pub others: Vec<Bank>,
}
pub fn crossing(s: &GameState, own: &Bank) -> Crossing {
    let (y, here) = (s.year(), s.home_country());
    let converts =
        |(b, cc): (Bank, String), to: &str| b.kind != "neo" && currency(&cc, y) != currency(to, y);
    let living = if converts(payer(s, own, "living"), here) {
        round(s.running_costs() * ABROAD)
    } else {
        0.0
    };
    let mut loans: Vec<(&str, f64, Option<&String>, &str)> = Vec::new();
    if let Some(l) = &s.home.loan {
        loans.push((
            "living",
            *l.pay,
            l.bank.as_ref(),
            s.home.city.as_deref().unwrap_or(HOME_CITY),
        ));
    }
    let lets = s.props.iter().flatten();
    let lent = lets.filter_map(|p| Some((p, p.loan.as_ref()?)));
    loans.extend(lent.map(|(p, l)| {
        let city = p.city.as_deref().unwrap_or(HOME_CITY);
        (p.id.as_str(), *l.pay, l.bank.as_ref(), city)
    }));
    let mut others: Vec<Bank> = Vec::new();
    let opened = s.paccts.iter().flatten();
    let opened: Vec<String> = opened.map(|a| now(&a.bank, y).to_owned()).collect();
    let mut repay = 0.0;
    for (what, pay, bank, city) in loans {
        let cc = tables().city_country(city);
        let by = lender_of(s, bank.map(String::as_str), cc);
        let to = if by.cc == "*" { cc } else { &by.cc };
        if converts(payer(s, own, what), to) {
            repay += pay * ABROAD;
        }
        if by.id != own.id && !opened.contains(&by.id) && others.iter().all(|x| x.id != by.id) {
            others.push(by);
        }
    }
    Crossing {
        living,
        repay: round(repay),
        others,
    }
}
/// Costs of living in one country with money in another.
fn abroad(s: &mut GameState, own: &Bank) {
    let here = s.home_country();
    let Crossing {
        living,
        repay,
        others,
    } = crossing(s, own);
    if living + repay > 0.0 {
        personal(s, -(living + repay), "Currency conversion fees".into());
    }
    for b in others {
        let fee = in_money(s, b.fee);
        if fee > 0.0 {
            personal(s, -fee, format!("{}: account fee", b.n));
        }
    }
    if s.fx_notice.as_deref() == Some(here) {
        return;
    }
    s.fx_notice = Some(here.into());
    if living > 0.0 {
        let head = msg(
            "Paying in another currency costs you {{v}} a month",
            &[("v", euros(living).into())],
        );
        let body = msg(
            "Your card is from {{bank}}, so payments where you live now are converted with a {{p}}% markup. A local account (Bank account → Change bank) avoids it.",
            &[
                ("bank", own.n.as_str().into()),
                ("p", (ABROAD * 100.0).into()),
            ],
        );
        feed_by(s, "", head, body, &own.n);
    }
}
/// Your other accounts: the month's daily movements in one line each, and the fee.
fn accounts(s: &mut GameState) {
    let (day, y) = (*s.day, s.year());
    let mut all = s.paccts.take();
    for a in all.iter_mut().flatten() {
        let month = a.acc.replace(Default::default()).unwrap_or_default();
        let sum = month.values().fold(0.0, |a, v| a + **v);
        let covered = *a.bal + sum >= 0.0;
        for (k, v) in month {
            let amount = round(*v * 100.0) / 100.0;
            if amount.abs() < 0.5 {
                **a.acc.get_or_insert_default().entry(k).or_default() += *v;
            } else if covered {
                *a.bal += amount;
                book_other(a, day - 1.0, amount, k, Some(1.0));
            } else {
                // you moved the money out since: your main account pays
                *s.savings += amount;
                note_month(s, amount, k);
            }
        }
        let b = named(&a.bank, y, &a.cc);
        let fee = in_money(s, b.fee);
        if fee <= 0.0 {
            continue;
        }
        let note = format!("{}: account fee", b.n);
        if *a.bal >= fee {
            *a.bal -= fee;
            book_other(a, day, -fee, note, None);
        } else {
            personal(s, -fee, note);
        }
    }
    s.paccts = all;
}

/// A loan someone offers here today.
fn on_offer(s: &GameState, id: &str) -> Option<Lender> {
    let l = lender(s, id)?;
    let Some(b) = &l.bank else {
        let from = tables().lenders.iter().find(|x| x.id == id)?.from;
        let open = matches!(id, "online" | "gov") && s.year() >= from;
        return open.then_some(l);
    };
    let kind = choice(money_country(s), s.year())
        .into_iter()
        .find(|x| x.id == *b)?
        .kind;
    let all = tables().loans.iter().find(|x| x.kind == kind)?;
    let has = all.all.iter().any(|t| t.prod == l.terms.prod);
    Some(l).filter(|l| has && l.id == id)
}
fn rate(s: &GameState, l: &Lender, z: f64) -> f64 {
    let risk = if l.terms.min < -50.0 {
        0.0
    } else {
        (2.6 - z).max(0.0) * 1.2
    };
    (of_year(&tables().base, s.year()) + l.terms.spread + risk).max(0.5)
}
/// The most they'd lend you now.
fn most(s: &GameState, l: &Lender, b: &Books, months: f64) -> f64 {
    let t = &l.terms;
    let kind = |id: &str| id.rsplit('/').next() == Some(&t.prod);
    let asked = s.loan_apps.iter().map(|a| (&a.lid, *a.amt));
    // [#366] what you already owe or asked for at any bank: lenders see it in the credit register
    let same = if matches!(t.prod.as_str(), "biz" | "" | "other") {
        asked
            .filter(|(id, _)| **id != l.id)
            .fold(0.0, |a, x| a + x.1)
    } else {
        let owed = s.loans.iter().map(|x| (&x.lid, *x.bal));
        let all = owed.chain(asked).filter(|(id, _)| kind(id));
        all.fold(0.0, |a, x| a + x.1)
    };
    let mut cap = t.most - same;
    if t.dscr {
        let (r, n) = (rate(s, l, b.z) / 1_200.0, months - t.grace);
        let pays = s.loans.iter().fold(0.0, |a, l| a + *l.pmt);
        let room = b.income.max(0.0) / 1.25 - pays;
        cap = cap.min(match room {
            v if v <= 0.0 => 0.0,
            v if r > 0.0 => (v * (1.0 - pow(1.0 + r, -n))) / r,
            v => v * n,
        });
    }
    if t.sales > 0.0 {
        let last = &s.monthly[s.monthly.len().saturating_sub(3)..];
        cap = cap.min(t.sales * last.iter().fold(0.0, |a, m| a + *m.rev));
    }
    if t.own > 0.0 {
        cap = cap.min(s.funds() / t.own);
    }
    ((cap / 500.0).floor() * 500.0).max(0.0)
}
/// What a lender asks for, in words.
fn need_label(need: &str) -> &'static str {
    match need {
        "business" => "A limited company or corporation",
        "registered" => "A registered business",
        "hist12" => "12 months of income history",
        "hist6" => "6 months of income history",
        "hist3" => "3 months of income history",
        "product" => "A product in development",
        _ => "Venture-backed",
    }
}
/// Asks for a loan.
pub fn apply(s: &mut GameState, id: &str, amount: f64, months: f64) -> Reply {
    let young = too_young(s, "loan", "");
    if young.is_some() {
        return young;
    }
    let say = |key: &str| Some(msg(key, &[]));
    let Some(l) = on_offer(s, id) else {
        return say("Unknown lender.");
    };
    let name = || ("n", l.n.clone().into());
    if s.loan_apps.iter().any(|a| a.lid == id) {
        return Some(msg(
            "You already have an application pending at {{n}}.",
            &[name()],
        ));
    }
    if *s.credit_ban > *s.day {
        return say("After a default, lenders won't talk to you for a while.");
    }
    let missing = asks(s, &l).into_iter().filter(|need| !meets(s, need));
    let missing = missing.map(|need| msg(need_label(need), &[]));
    if let Some(all) = join("{{a}}, {{b}}", missing.collect()) {
        return Some(msg("{{n}} needs: {{v1}}.", &[name(), ("v1", all.into())]));
    }
    if !l.terms.terms.contains(&months) {
        return say("Pick one of the terms they offer.");
    }
    let b = books(s);
    let (least, top) = (l.terms.least, l.terms.most.min(most(s, &l, &b, months)));
    if top < least {
        return Some(msg(
            "Your income doesn't support a loan from {{n}} yet (they lend from {{v1}}).",
            &[name(), ("v1", euros(least).into())],
        ));
    }
    if !(least..=top).contains(&amount) {
        return Some(msg(
            "Choose an amount between {{v0}} and {{v1}}.",
            &[("v0", euros(least).into()), ("v1", euros(top).into())],
        ));
    }
    let (apr, p) = (rate(s, &l, b.z), approval(s, &l, b.z));
    let (soon, late) = l.terms.days;
    let id = s.uid("la");
    // your own bank already has your papers
    let known = l.bank.as_ref().is_some_and(|b| knows(s, b));
    let wait = if known {
        0.0
    } else {
        s.rng().int(0.0, late - soon)
    };
    let day = *s.day;
    s.loan_apps.push(LoanApp {
        id,
        lid: l.id.clone(),
        amt: Num(amount),
        term: Num(months),
        day: Num(day),
        decide: Num(day + soon + wait),
        p: Num(p),
        apr: Num(apr),
    });
    let body = msg(
        "{{v0}} over {{term}} months. They usually answer within {{v2}} day{{v3}}.",
        &[
            ("v0", euros(amount).into()),
            ("term", months.into()),
            ("v2", late.into()),
            ("v3", if late == 1.0 { "" } else { "s" }.into()),
        ],
    );
    let head = msg("Loan application sent to {{n}}", &[name()]);
    feed(s, "", head, body, None, None);
    if soon + wait <= 0.0 {
        loan_answers(s); // a card balance is decided on the spot
    }
    say("Application sent. You'll hear back in the news feed.")
}
/// Pays a loan back early, for 1% of what's left.
pub fn repay(s: &mut GameState, id: &str) -> Reply {
    let done = Some(msg("Loan repaid.", &[]));
    let Some(at) = s.loans.iter().position(|l| l.id == id) else {
        return done;
    };
    let l = &s.loans[at];
    let card = l.lid.rsplit('/').next() == Some("card");
    let (left, name) = (*l.bal, l.lender.clone());
    let fee = if card { 0.0 } else { round(left * 0.01) };
    if *s.cash < left + fee {
        return Some(msg(
            "You need {{v0}} to repay it.",
            &[("v0", euros(left + fee).into())],
        ));
    }
    let why = format!("{name}: 1% early repayment fee");
    spend(s, "Finance|Early repayment fees", fee, why, false);
    let why = format!("{name}: repaid early");
    financing(s, "Financing|Loan repayment", -left, why);
    s.loans.remove(at);
    done
}

/// How lenders see you.
#[derive(Serialize)]
struct Credit {
    /// Altman's Z'', and what it means
    z: f64,
    zone: &'static str,
    /// income a month before interest
    income: f64,
}
#[derive(Serialize)]
struct Asked {
    label: FeedMessage,
    ok: bool,
}
/// What one lender asks and gives.
#[derive(Serialize)]
struct Offer {
    id: String,
    n: String,
    bank: Option<String>,
    /// its terms are in the table of this kind of bank ("" for lenders that aren't banks)
    kind: String,
    prod: String,
    /// it has had your account for half a year
    known: bool,
    needs: Vec<Asked>,
    /// for its longest loan
    cap: f64,
    ok: bool,
    /// real cost a year, fees included
    eff: f64,
}
#[derive(Serialize)]
struct Owed {
    id: String,
    /// who it is owed to now: banks merge and change their names
    lender: String,
    /// you answer for it yourself
    yours: bool,
}
#[derive(Serialize)]
pub struct Lending {
    credit: Credit,
    lenders: Vec<Offer>,
    loans: Vec<Owed>,
}
/// What a loan pays each month: interest alone at first, then the same amount every month.
fn schedule(amount: f64, apr: f64, months: f64, grace: f64) -> Vec<f64> {
    let rate = apr / 1_200.0;
    let mut left = amount;
    let month = |m: usize| {
        let interest = left * rate;
        let pay = if m as f64 <= grace {
            interest
        } else {
            annuity(left, rate, months - m as f64 + 1.0)
        };
        left -= pay - interest;
        pay
    };
    (1..=months as usize).map(month).collect()
}
/// [M21] The real yearly cost: the rate that makes the payments worth what you got, found by halving.
fn real_rate(amount: f64, pays: &[f64], fee: f64) -> f64 {
    let got = amount * (1.0 - fee);
    let over = |i: f64| {
        let worth = |(a, k): (f64, i32), p: &f64| (a + p / pow(1.0 + i, f64::from(k)), k + 1);
        got - pays.iter().fold((0.0, 1), worth).0
    };
    let (mut low, mut high) = (0.0, 0.2);
    let at_low = over(low);
    for _ in 0..60 {
        let mid = (low + high) / 2.0;
        if (over(mid) < 0.0) == (at_low < 0.0) {
            low = mid;
        } else {
            high = mid;
        }
    }
    (pow(1.0 + (low + high) / 2.0, 12.0) - 1.0) * 100.0
}
/// Everyone who lends here today.
fn all_lenders(s: &GameState) -> Vec<(Lender, String)> {
    let mut ids: Vec<(String, String)> = Vec::new();
    for b in choice(money_country(s), s.year()) {
        let all = tables().loans.iter().find(|x| x.kind == b.kind);
        let all = all.iter().flat_map(|x| &x.all);
        ids.extend(all.map(|t| (format!("{}/{}", b.id, t.prod), b.kind.clone())));
    }
    ids.extend(
        tables()
            .lenders
            .iter()
            .map(|l| (l.id.clone(), String::new())),
    );
    let open = ids.into_iter();
    open.filter_map(|(id, kind)| Some((on_offer(s, &id)?, kind)))
        .collect()
}
fn offer(s: &GameState, l: Lender, kind: String, b: &Books) -> Offer {
    let needs = asks(s, &l).into_iter();
    let needs: Vec<Asked> = needs
        .map(|need| Asked {
            label: msg(need_label(need), &[]),
            ok: meets(s, need),
        })
        .collect();
    let t = &l.terms;
    let months = t.terms.last().copied().unwrap_or_default();
    let cap = t.most.min(most(s, &l, b, months));
    let ok = *s.credit_ban <= *s.day && cap >= t.least && needs.iter().all(|n| n.ok);
    let amount = t.least.max(cap.min(10_000.0));
    let pays = schedule(amount, rate(s, &l, b.z), months, t.grace);
    Offer {
        eff: real_rate(amount, &pays, t.fee),
        known: l.bank.as_ref().is_some_and(|b| knows(s, b)),
        prod: t.prod.clone(),
        id: l.id,
        n: l.n,
        bank: l.bank,
        kind,
        needs,
        cap,
        ok,
    }
}
pub fn lending(s: &GameState) -> Lending {
    let b = books(s);
    let sole = s.company.as_ref().is_none_or(|c| c.form == "sole");
    let yours = |l: &Loan| {
        let old = tables().lenders.iter().find(|x| x.id == l.lid);
        let signed = l.guar.as_deref().or(old.map(|x| x.terms.guar.as_str()));
        // Código Civil art. 1911: trading as yourself, you answer with all you have
        sole || matches!(
            signed,
            Some(
                "Personal guarantee from you" | "Personal guarantee" | "You are personally liable"
            )
        )
    };
    let owed = |l: &Loan| Owed {
        id: l.id.clone(),
        lender: Some(&l.lid)
            .filter(|id| id.contains('/'))
            .and_then(|id| lender(s, id))
            .map_or_else(|| l.lender.clone(), |x| x.n),
        yours: yours(l),
    };
    let all = all_lenders(s).into_iter();
    Lending {
        lenders: all.map(|(l, kind)| offer(s, l, kind, &b)).collect(),
        loans: s.loans.iter().map(owed).collect(),
        credit: Credit {
            zone: match b.z {
                z if z > 2.6 => "Safe",
                z if z > 1.1 => "Grey zone",
                _ => "Distress",
            },
            z: b.z,
            income: b.income,
        },
    }
}
/// The cheapest loan you could ask for today: for the company, or else for yourself.
pub fn best_lender(s: &GameState) -> Option<String> {
    let all = lending(s).lenders.into_iter();
    let all = all.filter(|x| x.ok && x.prod != "card");
    let best = all.min_by(|a, b| {
        let own = |x: &Offer| x.prod == "pers";
        own(a).cmp(&own(b)).then(a.eff.total_cmp(&b.eff))
    });
    best.map(|x| x.n)
}
/// What a loan from one of them would cost.
#[derive(Serialize)]
pub struct Quote {
    apr: f64,
    eff: f64,
    /// each month: while it's interest alone, and after
    first: f64,
    later: f64,
    /// interest and fees in all
    cost: f64,
    /// the chance they say yes
    p: f64,
    /// the most they'd lend over this term
    cap: f64,
}
pub fn quote(s: &GameState, id: &str, amount: f64, months: f64) -> Option<Quote> {
    let l = lender(s, id)?;
    let (b, t) = (books(s), &l.terms);
    let apr = rate(s, &l, b.z);
    let pays = schedule(amount, apr, months, t.grace);
    let total = pays.iter().fold(0.0, |a, p| a + p);
    let first = pays.first().copied().unwrap_or_default();
    Some(Quote {
        apr,
        eff: real_rate(amount, &pays, t.fee),
        first,
        later: pays.get(t.grace as usize).copied().unwrap_or(first),
        cost: total - amount + amount * t.fee,
        p: approval(s, &l, b.z),
        cap: t.most.min(most(s, &l, &b, months)),
    })
}
