//! Running out of money: late wages, insolvency and the end of a company (`src/engine/insolvency.ts`).
use crate::crew::is_founder;
use crate::feed::{Value, feed, msg};
use crate::js::{euros, round};
use crate::json::Num;
use crate::leavers::{Why, expire_decisions, forget, record};
use crate::outsourcing::is_outsourcing;
use crate::state::{
    CvJob, CvJobRole, ExitRecReason, GameState, GameStatePastCo, GameStatePastCoClientWork,
    GameStateRetired, Insolv, Loan, MaEvent, Team,
};

/// Days the law gives to file.
const FILE_DAYS: f64 = 61.0;
/// Purchases and closures on record.
const DEALS: usize = 400;

/// Whether a loan is yours to repay even without the company.
pub fn guaranteed(s: &GameState, l: &Loan) -> bool {
    let yours = match l.guar.as_deref() {
        Some(g) => matches!(
            g,
            "Personal guarantee from you" | "Personal guarantee" | "You are personally liable"
        ),
        None => matches!(l.lid.as_str(), "med" | "coop" | "pers" | "card"),
    };
    yours || s.company.as_ref().is_none_or(|c| c.form == "sole")
}

/// At the close of a month: wages went out late, or the company can pay again.
pub fn month(s: &mut GameState) {
    let Some(company) = &s.company else {
        s.insolv = None;
        return;
    };
    let (name, sole) = (company.name.clone(), company.form == "sole");
    let staff = s.people.iter().any(|p| !is_founder(p));
    let cash = *s.cash;
    let filing = |v: &Insolv| v.deadline.is_some_and(|d| *d != 0.0);
    if cash >= 0.0 {
        let trouble = s.insolv.take();
        if let Some(v) = trouble.filter(|v| *v.late != 0.0 || filing(v)) {
            let body = if filing(&v) {
                "The company can pay its debts again: no insolvency filing. Wages go out on time."
            } else {
                "Wages went out on time this month."
            };
            let head = msg("Back above zero", &[]);
            feed(s, "good", head, msg(body, &[]), None, None);
        }
        return;
    }
    let day = s.day;
    let v = s.insolv.get_or_insert_default();
    *v.late += 1.0;
    v.since.get_or_insert(day);
    if *v.late == 1.0 {
        let late: Value = if staff {
            msg(" Salaries went out late and in part: everyone's morale drops, and keeps dropping until it's fixed.", &[]).into()
        } else {
            "".into()
        };
        let head = if staff {
            "Wages paid late"
        } else {
            "The company is below zero"
        };
        let body = msg(
            "{{name}} closed the month at {{v1}}.{{v2}} Another month-end below zero and the company is insolvent: raise money, borrow, move your own money in, pay yourself less, cut costs or sell something (Finance, Personal → Bank account).",
            &[
                ("name", name.into()),
                ("v1", euros(cash).into()),
                ("v2", late),
            ],
        );
        feed(s, "bad", msg(head, &[]), body, None, None);
        return;
    }
    if let Some(d) = v.deadline.filter(|d| **d != 0.0) {
        let body = msg(
            "{{v0}}. {{v1}} days left before the company is wound up.",
            &[
                ("v0", euros(cash).into()),
                ("v1", (*d - *day).max(0.0).into()),
            ],
        );
        feed(s, "bad", msg("Wages late again", &[]), body, None, None);
        return;
    }
    let deadline = *day + FILE_DAYS;
    v.deadline = Some(Num(deadline));
    let yours: Value = if sole {
        msg(
            ", and as a sole trader you answer for its debts with your own savings",
            &[],
        )
        .into()
    } else if s.loans.iter().any(|l| guaranteed(s, l)) {
        msg(
            ", and you still have to repay the loans you guaranteed",
            &[],
        )
        .into()
    } else {
        "".into()
    };
    let body = msg(
        "Two month-ends below zero ({{v0}} now). The law gives you two months, until {{v1}}, to get back above zero: raise a round, take a loan, move your own money in, pay yourself less, cut costs or sell a product. After that an administrator winds the company up{{v2}}.",
        &[
            ("v0", euros(cash).into()),
            ("v1", s.day_text(deadline).into()),
            ("v2", yours),
        ],
    );
    let head = msg("{{name}} is insolvent", &[("name", name.into())]);
    feed(s, "bad", head, body, None, None);
}

/// The day the law's deadline ends.
pub fn day(s: &mut GameState) {
    let due = s.insolv.as_ref().and_then(|v| v.deadline);
    let due = due.is_some_and(|d| *d != 0.0 && *s.day >= *d);
    if !due || s.company.is_none() {
        return;
    }
    if *s.cash >= 0.0 {
        s.insolv = None;
        let body = msg("Cash is above zero: no filing.", &[]);
        feed(s, "good", msg("Insolvency avoided", &[]), body, None, None);
        return;
    }
    wind_up(s);
}

/// Keeps a purchase, sale or closure in the company's history.
pub fn record_deal(s: &mut GameState, mut e: MaEvent) {
    e.id = s.uid("ma");
    e.day = s.day;
    if e.buyer.is_none() {
        e.buyer = s.company.as_ref().map(|c| c.name.clone());
    }
    let all = s.ma_history.get_or_insert_default();
    all.push(e);
    if all.len() > DEALS {
        all.drain(..all.len() - DEALS);
    }
}

/// An administrator closes the company: everyone leaves and what it owns goes to its creditors.
pub fn wind_up(s: &mut GameState) {
    let city = s.headquarters().map(|o| o.city.clone());
    let Some(company) = s.company.clone() else {
        return;
    };
    let sole = company.form == "sole";
    crate::closing::book_pending(s, "Total until the company closed");
    let debt = (-*s.cash).max(0.0);
    for i in 0..s.people.len() {
        if is_founder(&s.people[i]) {
            continue;
        }
        let reasons = vec![ExitRecReason {
            k: "The company was wound up".into(),
            v: Num(0.0),
        }];
        let why = Why {
            kind: "let go",
            pay: 1.0,
            reasons: Some(reasons),
            ..Why::default()
        };
        record(s, i, why);
    }
    let me = s.people.iter().position(is_founder);
    let me = me.map(|i| s.people.remove(i));
    let staff = std::mem::take(&mut s.people);
    let staff: Vec<_> = staff.into_iter().filter(|p| !is_founder(p)).collect();
    s.people.extend(me);
    for p in &staff {
        forget(s, p);
    }
    let products = std::mem::take(&mut s.products);
    let made = products.len() as f64;
    let day = s.day;
    let gone = products.into_iter().map(|p| GameStateRetired {
        name: p.name,
        from: p.created,
        to: day,
        revenue: Num(round(*p.revenue)),
    });
    s.retired.get_or_insert_default().extend(gone);
    let mut work = GameStatePastCoClientWork::default();
    for k in s.clients.values_mut() {
        *work.paid += *k.paid;
        *work.gigs += *k.gigs;
        *work.on_time += *k.on_time;
        *work.late += *k.late;
        *work.cancelled += k.cancelled.map_or(0.0, |v| v.0);
        // clients remember you, but the tallies belong to the old company
        let zero = Num(0.0);
        (k.gigs, k.paid, k.days, k.on_time) = (zero, zero, zero, zero);
        (k.late, k.late_pay, k.cancelled) = (zero, zero, Some(zero));
    }
    let past = GameStatePastCo {
        name: company.name.clone(),
        founded: company.founded,
        closed: day,
        staff: Num(staff.len() as f64),
        products: Num(made),
        debt: Num(round(debt)),
        form: Some(company.form.clone()),
        monthly: Some(std::mem::take(&mut s.monthly)),
        gig_hist: Some(std::mem::take(&mut s.gig_hist)),
        gigs_done: Some(std::mem::take(&mut s.gigs_done)),
        client_work: Some(work),
    };
    s.past_cos.get_or_insert_default().push(past);
    s.offices.clear();
    s.hq.clear();
    s.layout = "home".into();
    s.teams = vec![Team {
        id: "t0".into(),
        name: "Just me".into(),
        color: "#ffb547".into(),
        members: s.people.iter().map(|p| p.id.clone()).collect(),
        ..Team::default()
    }];
    s.orgs = Some(Vec::new());
    s.jobs.clear();
    s.inbound.clear();
    s.offers.clear();
    s.contracts.clear();
    s.receivables.clear();
    let loans = std::mem::take(&mut s.loans).into_iter();
    s.loans = loans.filter(|l| guaranteed(s, l)).collect();
    let owed = s.loans.iter().fold(0.0, |a, l| a + *l.bal);
    s.loan_apps.clear();
    s.assets.clear();
    s.kit = Default::default();
    s.perks.clear();
    let subs = s.subs.replace(Vec::new()).unwrap_or_default();
    for x in subs.into_iter().filter(|x| !is_outsourcing(x)) {
        let closed = MaEvent {
            kind: "closed".into(),
            target_id: Some(x.id.clone()),
            target_name: Some(x.name),
            target_cc: x.cc,
            target_city: x.city,
            founded: x.founded,
            what: x.what,
            price: Some(Num(0.0)),
            rev: Some(x.rev),
            heads: Some(x.heads),
            products: Some(x.products),
            sub_id: Some(x.id),
            status: Some("closed".into()),
            ..MaEvent::default()
        };
        record_deal(s, closed);
    }
    (s.budget, s.exec, s.term_sheet) = (None, None, None);
    (s.auto_clients, s.cap, s.me_seat) = (None, None, None);
    if let Some(me) = s.people.first_mut() {
        me.salary = Num(0.0);
        (me.office, me.mode) = (None, None);
    }
    if sole {
        crate::dayjob::personal(s, -debt, "Your closed business's debts".into());
    }
    // written off, or paid by you: booked so the books match the cash
    *s.books.fin += debt;
    let registered = s.reg_day.unwrap_or_default();
    let roles = s.my_roles.take().filter(|r| !r.is_empty());
    let roles = roles.map_or_else(
        || {
            vec![CvJobRole {
                day: registered,
                title: "Founder".into(),
            }]
        },
        |all| {
            let role = |r: crate::state::GameStateMyRole| CvJobRole {
                day: r.day,
                title: r.title,
            };
            all.into_iter().map(role).collect()
        },
    );
    s.cv.push(CvJob {
        company: company.name.clone(),
        ctype: "Your company".into(),
        from: roles[0].day,
        to: Some(day),
        why: Some("Wound up".into()),
        roles,
        city,
        remote: None,
    });
    s.cash = Num(0.0);
    s.company = None;
    s.bank = false;
    s.insolv = None;
    expire_decisions(s);
    // [M134] a listed company's shares are worthless, and the cap table goes with it
    if let Some(x) = s.stock.take() {
        let head = msg("{{ticker}} is delisted", &[("ticker", x.ticker.into())]);
        let body = msg(
            "Trading in the shares stopped. Shareholders get nothing back.",
            &[],
        );
        feed(s, "bad", head, body, None, None);
    }
    (s.rounds, s.last_post) = (None, None);
    let empty = || Value::from("");
    let debts = |key| msg(key, &[("v0", euros(debt).into())]);
    let jobs = msg(
        "{{length}} people lost their jobs (the wage guarantee fund pays what they were owed). ",
        &[("length", (staff.len() as f64).into())],
    );
    let assets = msg("The products and offices went to the creditors. ", &[]);
    let had = s.retired.as_ref().is_some_and(|r| !r.is_empty());
    let yours = msg(
        " You still owe {{v0}} on loans you signed for yourself: the payments now come out of your own account.",
        &[("v0", euros(owed).into())],
    );
    let whose = if sole {
        "As a sole trader you answer for the debts: {{v0}} came out of your savings."
    } else {
        "It was a limited company: its {{v0}} of debts died with it. Your savings are yours."
    };
    let when = |yes: bool, m: crate::state::FeedMessage| if yes { m.into() } else { empty() };
    let body = msg(
        "An administrator closed the company in {{v0}}. {{v1}}{{v2}}{{v3}}{{v4}} You can start again: take client work, then register a new company.",
        &[
            ("v0", s.year().into()),
            ("v1", when(!staff.is_empty(), jobs)),
            ("v2", when(had, assets)),
            ("v3", debts(whose).into()),
            ("v4", when(owed != 0.0, yours)),
        ],
    );
    let head = msg("{{name}} was wound up", &[("name", company.name.into())]);
    feed(s, "bad", head, body, None, None);
}
