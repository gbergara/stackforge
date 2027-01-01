//! What the screens show of your banks: your accounts and the company's, the ones you could open, and what living between
//! countries costs.
use std::collections::HashMap;

use serde::Serialize;

use crate::banks::{business, choice, crossing, in_money, knows, yours};
use crate::personal::limit;
use crate::private_accounts::countries;
use crate::state::GameState;
use crate::tables::Bank;
use crate::tax_returns::finance_files;

/// A bank, with what it charges a month today: you, and a company.
#[derive(Serialize)]
pub struct Shown {
    pub id: String,
    n: String,
    cc: String,
    kind: String,
    fee: f64,
    biz: f64,
    /// overdraft rate a year
    od: f64,
    /// it has had an account of yours for half a year
    known: bool,
}
pub fn shown(s: &GameState, b: Bank) -> Shown {
    Shown {
        fee: in_money(s, b.fee),
        biz: in_money(s, b.biz),
        known: knows(s, &b.id),
        id: b.id,
        n: b.n,
        cc: b.cc,
        kind: b.kind,
        od: b.od,
    }
}
#[derive(Serialize)]
struct There {
    cc: String,
    banks: Vec<Shown>,
}
fn there(s: &GameState, cc: &str) -> There {
    let all = choice(cc, s.year()).into_iter();
    There {
        cc: cc.into(),
        banks: all.map(|b| shown(s, b)).collect(),
    }
}
#[derive(Serialize)]
pub struct Page {
    /// your bank and the country of your account there, and the company's
    mine: Shown,
    cc: String,
    company: Shown,
    /// how far below zero you can go
    limit: f64,
    /// the banks of your country, those for the company, and where you could open another account
    personal: Vec<Shown>,
    business: Vec<Shown>,
    openable: Vec<There>,
    /// someone at the company can look after its bank
    finance: bool,
    /// the banks of your other accounts
    others: HashMap<String, Shown>,
    /// a month of paying in another currency: to live, and mortgages; and the accounts at foreign lenders
    living: f64,
    repay: f64,
    lenders: Vec<Shown>,
}
pub fn page(s: &GameState) -> Page {
    let mine = yours(s);
    let across = crossing(s, &mine);
    let others = s.paccts.iter().flatten().map(|a| {
        let b = crate::banks::named(&a.bank, s.year(), &a.cc);
        (a.id.clone(), shown(s, b))
    });
    Page {
        cc: match mine.cc.as_str() {
            "*" => s.home_country().into(),
            cc => cc.into(),
        },
        company: shown(s, business(s)),
        limit: limit(s),
        personal: there(s, s.home_country()).banks,
        business: there(s, s.head_country()).banks,
        openable: countries(s).into_iter().map(|cc| there(s, cc)).collect(),
        finance: finance_files(s),
        others: others.collect(),
        living: across.living,
        repay: across.repay,
        lenders: across.others.into_iter().map(|b| shown(s, b)).collect(),
        mine: shown(s, mine),
    }
}
