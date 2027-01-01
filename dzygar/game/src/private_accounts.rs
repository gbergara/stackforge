//! Your bank and your other private accounts.
use crate::actions::Reply;
use crate::banks::{ABROAD, bank, business, choice, currency, in_money, named, yours};
use crate::dayjob::{book_kind, book_other, note_kind, personal};
use crate::feed::msg;
use crate::js::{euros, round, text};
use crate::own_life::citizenship;
use crate::permits::today;
use crate::state::{GameState, GameStatePacct};
use crate::tables::{Bank, tables};

const MOST: usize = 3;
/// A transfer to another country, before the euro area charged the same as at home.
const WIRE: f64 = 24.0;
const MAIN: &str = "main";

fn say(key: &str) -> Reply {
    Some(msg(key, &[]))
}
pub fn pick_bank(s: &mut GameState, mine: bool, id: &str) -> Reply {
    let Some(b) = bank(id) else {
        return say("Unknown bank.");
    };
    let cc = if mine {
        s.home_country()
    } else {
        s.head_country()
    };
    let name = [("n", b.n.clone().into())];
    if choice(cc, s.year()).iter().all(|x| x.id != id) {
        return Some(msg("{{n}} doesn't open accounts there this year.", &name));
    }
    let day = s.day;
    if mine {
        // [#117] a mortgage stays with the bank that lent it
        let old = yours(s).id;
        let lets = s.props.iter_mut().flatten();
        let loans = lets.filter_map(|p| Some(&mut p.loan.as_mut()?.bank));
        let home = s.home.loan.as_mut().map(|l| &mut l.bank);
        for lender in loans.chain(home) {
            if lender.as_ref().is_none_or(String::is_empty) {
                *lender = Some(old.clone());
            }
        }
        if id != old {
            s.pbank_day = Some(day);
        }
        s.pbank = Some(id.into());
        return Some(msg("Your personal account moves to {{n}}.", &name));
    }
    if s.company.is_none() {
        return say("Register a business first.");
    }
    if id != business(s).id {
        s.bbank_day = Some(day);
    }
    s.bbank = Some(id.into());
    s.bfin = Some(false);
    Some(msg("The business account moves to {{n}}.", &name))
}

struct Account {
    bank: Bank,
    cc: String,
    bal: f64,
}
fn account(s: &GameState, id: &str) -> Option<Account> {
    if id == MAIN {
        let bank = yours(s);
        let cc = match bank.cc.as_str() {
            "*" => s.home_country(),
            cc => cc,
        };
        return Some(Account {
            cc: cc.into(),
            bal: *s.savings,
            bank,
        });
    }
    let a = s.paccts.iter().flatten().find(|a| a.id == id)?;
    Some(Account {
        bank: named(&a.bank, s.year(), &a.cc),
        cc: a.cc.clone(),
        bal: *a.bal,
    })
}
/// What a transfer costs: changing the currency, and sending it abroad.
fn transfer_cost(s: &GameState, from: &Account, to: &Account, amount: f64) -> (f64, f64) {
    let y = s.year();
    let neo = from.bank.kind == "neo";
    let (a, b) = (currency(&from.cc, y), currency(&to.cc, y));
    let change = if a != b && !neo {
        round(amount * ABROAD * 100.0) / 100.0
    } else {
        0.0
    };
    // Regulation (EC) 2560/2001: from July 2003 a transfer in euros costs the same as at home
    let euro = a == "EUR" && b == "EUR" && today(s) >= 20_030_701.0;
    let wire = if from.cc == to.cc || neo || euro {
        0.0
    } else {
        WIRE
    };
    (change, wire)
}

/// What moving money between two of your accounts costs: changing the currency, and sending it abroad.
pub fn cost(s: &GameState, from: &str, to: &str, amount: f64) -> Option<(f64, f64)> {
    let some = from != to && amount > 0.0;
    let (from, to) = (account(s, from)?, account(s, to)?);
    some.then(|| transfer_cost(s, &from, &to, amount))
}
/// Where you can open an account: where you live, where you own a home, and your own country.
pub fn countries(s: &GameState) -> Vec<&str> {
    let lets = s.props.iter().flatten().filter_map(|p| p.city.as_deref());
    let lets = lets.filter(|c| !c.is_empty());
    let mut all: Vec<&str> = vec![s.home_country()];
    for cc in lets
        .map(|c| tables().city_country(c))
        .chain([citizenship(s)])
    {
        if !all.contains(&cc) {
            all.push(cc);
        }
    }
    all
}
pub fn open(s: &mut GameState, id: &str, at: Option<&str>) -> Reply {
    let list = s.paccts.get_or_insert_default();
    if list.len() >= MOST {
        return Some(msg(
            "You already have {{n}} other accounts. Close one first.",
            &[("n", (MOST as f64).into())],
        ));
    }
    let y = s.year();
    let all = countries(s);
    let at = at.filter(|v| !v.is_empty());
    let found = all.into_iter().filter(|cc| at.is_none_or(|v| v == *cc));
    let found = found
        .filter_map(|cc| Some((cc, choice(cc, y).into_iter().find(|b| b.id == id)?)))
        .next();
    let Some((cc, b)) = found else {
        return say("That bank doesn't open accounts for you this year.");
    };
    if id == yours(s).id && cc == s.home_country() {
        return say("That's your main account.");
    }
    let mine = |a: &GameStatePacct| a.bank == id && a.cc == cc;
    if s.paccts.iter().flatten().any(mine) {
        return Some(msg(
            "You already have an account at {{n}}.",
            &[("n", b.n.into())],
        ));
    }
    let (cc, fee) = (cc.to_owned(), in_money(s, b.fee));
    let day = s.day;
    let list = s.paccts.get_or_insert_default();
    list.push(GameStatePacct {
        id: format!("pa{}_{}_{id}", text(*day), list.len()),
        bank: id.into(),
        cc: cc.clone(),
        ..GameStatePacct::default()
    });
    let country = msg(tables().country_name(&cc), &[]);
    Some(msg(
        "You opened an account at {{n}} ({{country}}): {{fee}} a month.",
        &[
            ("n", b.n.into()),
            ("country", country.into()),
            ("fee", euros(fee).into()),
        ],
    ))
}
/// Money in or out of an account of yours, with its line on the statement.
fn movement(s: &mut GameState, id: &str, amount: f64, note: String, kind: Option<&str>) {
    let day = *s.day;
    if id == MAIN {
        match kind {
            Some(k) => {
                *s.savings += amount;
                note_kind(s, amount, note, k);
            }
            None => personal(s, amount, note),
        }
        return;
    }
    let Some(a) = s.paccts.iter_mut().flatten().find(|a| a.id == id) else {
        return;
    };
    match kind {
        Some(k) => book_kind(a, day, amount, note, k),
        None => {
            *a.bal += amount;
            book_other(a, day, amount, note, None);
        }
    }
}
pub fn close(s: &mut GameState, id: &str) -> Reply {
    let a = s.paccts.iter().flatten().find(|a| a.id == id)?;
    let a = account(s, &a.id)?;
    let name = a.bank.n.clone();
    if a.bal > 0.0 {
        let main = account(s, MAIN)?;
        let (change, wire) = transfer_cost(s, &a, &main, a.bal);
        let left = (a.bal - (change + wire)).max(0.0);
        movement(s, MAIN, left, name.clone(), Some("xfrom"));
    }
    let shut = s.paccts.iter().flatten().find(|a| a.id == id);
    for (k, v) in shut.and_then(|a| a.acc.clone()).unwrap_or_default() {
        crate::dayjob::pending(s, &k, *v);
    }
    if let Some(all) = &mut s.paccts {
        all.retain(|a| a.id != id);
    }
    if let Some(r) = &mut s.route {
        r.pay.take_if(|x| x == id);
        r.living.take_if(|x| x == id);
        if let Some(all) = &mut r.props {
            all.retain(|_, v| v != id);
        }
    }
    Some(msg(
        "You closed your account at {{n}}.",
        &[("n", name.into())],
    ))
}
pub fn transfer(s: &mut GameState, from: &str, to: &str, amount: f64) -> Reply {
    let (Some(a), Some(b)) = (account(s, from), account(s, to)) else {
        return say("Pick two different accounts.");
    };
    if from == to {
        return say("Pick two different accounts.");
    }
    let amount = round(amount * 100.0) / 100.0;
    if amount.is_nan() || amount <= 0.0 {
        return say("Enter an amount.");
    }
    let (change, wire) = transfer_cost(s, &a, &b, amount);
    let total = change + wire;
    if a.bal < amount + total {
        return Some(msg(
            "That account has {{v}}.",
            &[("v", euros(a.bal).into())],
        ));
    }
    movement(s, from, -amount, b.bank.n.clone(), Some("xto"));
    if change != 0.0 {
        let note = "Currency conversion fees".into();
        movement(s, from, -change, note, None);
    }
    if wire != 0.0 {
        movement(s, from, -wire, a.bank.n.clone(), Some("xfee"));
    }
    movement(s, to, amount, a.bank.n, Some("xfrom"));
    let cost = match total {
        0.0 => "".into(),
        v => msg(" (costs {{v}})", &[("v", euros(v).into())]).into(),
    };
    Some(msg(
        "Sent {{v}} to {{n}}{{cost}}.",
        &[
            ("v", euros(amount).into()),
            ("n", b.bank.n.into()),
            ("cost", cost),
        ],
    ))
}
/// Chooses the account your pay goes into, or that pays for your life or a home you let.
pub fn route(s: &mut GameState, what: &str, id: &str) -> Reply {
    if id != MAIN && s.paccts.iter().flatten().all(|a| a.id != id) {
        return None;
    }
    let to = (id != MAIN).then(|| id.to_owned());
    let r = s.route.get_or_insert_default();
    match (what, to) {
        ("pay", to) => r.pay = to,
        ("living", to) => r.living = to,
        (what, Some(id)) => {
            r.props.get_or_insert_default().insert(what.into(), id);
        }
        (what, None) => {
            r.props.get_or_insert_default().shift_remove(what);
        }
    }
    None
}
