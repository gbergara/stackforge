//! Banks, their loans and their fees (`src/engine/banks.ts`, `src/engine/finance.ts`, `src/engine/accounts.ts`,
//! `src/engine/abroad.ts`).
use crate::clients::logistic;
use crate::crew::{department, is_founder};
use crate::dayjob::{book_other, personal};
use crate::feed::{Value, feed, feed_by, msg};
use crate::js::{euros, fixed, pow, round, text};
use crate::json::Num;
use crate::managers::back_office_lead;
use crate::money::{demand, financing, reputation, spend};
use crate::state::{GameState, Loan};
use crate::tables::{Bank, HOME_CITY, Terms, tables};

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
    match id.filter(|x| !x.is_empty()) {
        Some(id) => named(id, s.year(), cc).cc,
        None => yours(s).cc,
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
fn knows(s: &GameState, id: &str) -> bool {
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
/// Altman's Z'' (1995) for a private company, between -5 and 8.
fn score(s: &GameState) -> f64 {
    let day = *s.day;
    let value = |a: f64, x: &crate::state::GameStateAsset| {
        a + (*x.cost * (1.0 - (day - *x.day) / *x.life)).max(0.0)
    };
    let owed = s.receivables.iter().fold(0.0, |a, i| a + *i.amt);
    let assets = (*s.cash + owed + s.assets.iter().fold(0.0, value)).max(1.0);
    let debt = s.loans.iter().fold(0.0, |a, l| a + *l.bal);
    let soon = s
        .loans
        .iter()
        .fold(0.0, |a, l| a + l.bal.min(12.0 * *l.pmt));
    let working = *s.cash + owed - soon;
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
    z.clamp(-5.0, 8.0)
}
/// The chance a lender says yes.
fn approval(s: &GameState, l: &Lender, z: f64) -> f64 {
    let known = l.bank.as_ref().is_some_and(|b| knows(s, b));
    let ok = |need: &String| match need.as_str() {
        "hist3" if known => true,
        "hist12" if known => meets(s, "hist6"),
        "hist6" if known => meets(s, "hist3"),
        need => meets(s, need),
    };
    if !l.terms.req.iter().all(ok) || *s.credit_ban > *s.day {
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
        let z = score(s);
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
    let runs = back_office_lead(s, "finance").is_some()
        || (s.people.iter()).any(|p| !is_founder(p) && department(&p.role) == "finance");
    if !runs || s.bfin == Some(false) {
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
/// Costs of living in one country with money in another.
fn abroad(s: &mut GameState, own: &Bank) {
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
        let by = bank.filter(|b| !b.is_empty());
        let by = by.map_or_else(|| own.clone(), |b| named(b, y, cc));
        let to = if by.cc == "*" { cc } else { &by.cc };
        if converts(payer(s, own, what), to) {
            repay += pay * ABROAD;
        }
        if by.id != own.id && !opened.contains(&by.id) && others.iter().all(|x| x.id != by.id) {
            others.push(by);
        }
    }
    let repay = round(repay);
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
        for (k, v) in &a.acc.take().unwrap_or_default() {
            let amount = round(**v * 100.0) / 100.0;
            if amount.abs() >= 0.5 {
                book_other(a, day - 1.0, amount, k.clone(), Some(1.0));
            }
        }
        a.acc = Some(Default::default());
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
