//! One day of the game (`tick` in `src/engine/tick.ts`). The order matters: people's hours → work → markets → money → news.
use crate::accounts::accrue;
use crate::agents::agents;
use crate::allhands::all_hands;
use crate::careers::{log_career, manager_title};
use crate::crew::{TOP_MANAGER, is_founder};
use crate::feed::{feed, msg};
use crate::js::round;
use crate::json::Num;
use crate::leavers::{expire_decisions, first_word};
use crate::state::{GameState, GameStatePacctTx};
use crate::{applicants, clients, collections, contracts, offers, outsourcing, staffing, visits};
use crate::{
    banks, board, budget, careers, dayjob, deals, discovery, employment, exec, fatigue, home,
};
use crate::{closing, insolvency, jobhunt, layoffs, leadership, learn, office_advice};
use crate::{offices, orgs, payreview, permits, personal, poach, privacy, products, prop_history};
use crate::{property, pulse, ranking, registration, relocation, retention, rivals, staff, suits};
use crate::{
    stalls, stocks, subsidiaries, sunset, tax_returns, unregistered, vacations, wages, work, world,
};

/// Movements the statement keeps.
const LINES: usize = 600;

/// One CTO, one CFO…: whoever took the seat later steps down.
fn one_top_seat(s: &mut GameState) {
    let title = |role: &str| manager_title(role, TOP_MANAGER);
    let mut seats: Vec<(String, Vec<usize>)> = Vec::new();
    for (i, p) in s.people.iter().enumerate() {
        if is_founder(p) || p.track != "mgr" || *p.level < TOP_MANAGER {
            continue;
        }
        let t = title(&p.role);
        match seats.iter_mut().find(|x| x.0 == t) {
            Some(x) => x.1.push(i),
            None => seats.push((t, vec![i])),
        }
    }
    for (t, mut who) in seats {
        who.sort_by(|a, b| {
            s.people[*a]
                .level_since
                .total_cmp(&s.people[*b].level_since)
        });
        let keep = s.people[who[0]].name.clone();
        for &i in &who[1..] {
            let p = &mut s.people[i];
            p.level = Num(TOP_MANAGER - 1.0);
            p.level_since = s.day;
            let (other, now) = (p.name.clone(), manager_title(&p.role, TOP_MANAGER - 1.0));
            log_career(s, i, "seat", format!("Became {now}: {keep} is {t}"), None);
            let v = [("t", t.clone().into()), ("name", keep.clone().into())];
            let head = msg("One {{t}}: {{name}}", &v);
            let body = msg(
                "{{other}} becomes {{title}} under {{name}}, on the same pay. A department has one head.",
                &[
                    ("other", other.into()),
                    ("title", now.into()),
                    ("name", first_word(&keep).into()),
                ],
            );
            feed(s, "", head, body, None, None);
        }
    }
}
/// Payroll lines are booked by team name: no two teams share one.
fn unique_team_names(s: &mut GameState) {
    let mut seen: Vec<String> = Vec::new();
    for t in &mut s.teams {
        let numbered = t.name.rsplit_once(' ');
        let numbered =
            numbered.filter(|(_, n)| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit()));
        let base = numbered.map_or(t.name.as_str(), |x| x.0).to_owned();
        let mut k = 2;
        while seen.contains(&t.name.to_lowercase()) {
            t.name = format!("{base} {k}");
            k += 1;
        }
        seen.push(t.name.to_lowercase());
    }
}
/// On the 1st, last month's small flows become lines of your statement.
fn book_month(s: &mut GameState) {
    let Some(all) = s.stmt_acc.replace(Default::default()) else {
        s.stmt_acc = None;
        return;
    };
    let mut rest = 0.0;
    for (k, v) in &all {
        let amt = round(**v * 100.0) / 100.0;
        rest = rest + **v - amt;
        if amt.abs() >= 0.5 {
            s.ptx.push(GameStatePacctTx {
                day: Num(*s.day - 1.0),
                amt: Num(amt),
                note: k.clone(),
                dd: Some(Num(1.0)),
                k: None,
            });
        }
    }
    let old = s.ptx.len().saturating_sub(LINES);
    s.ptx.drain(..old);
    s.stmt_carry = Some(Num(s.stmt_carry.map_or(0.0, |v| v.0) + rest));
}
fn flows(s: &GameState) -> f64 {
    let all = s.stmt_acc.iter().flat_map(|m| m.iter());
    all.fold(0.0, |a, (_, v)| a + **v)
}

/// The next day. Every change to your account is explained by a line of the statement or a flow of the month.
pub fn day(s: &mut GameState) {
    one_top_seat(s);
    unique_team_names(s);
    learn::sync_all(s);
    *s.day += 1.0;
    if s.date().is_some_and(|d| d.parts().2 == 1) {
        book_month(s);
    }
    s.stmt_from.get_or_insert(s.day);
    let (savings, before) = (*s.savings, flows(s));
    events(s);
    let new = s
        .ptx
        .iter()
        .filter(|x| x.day == s.day && x.dd.is_none_or(|d| *d == 0.0));
    let told = new.fold(0.0, |a, x| a + *x.amt);
    let gap = *s.savings - savings - told - (flows(s) - before);
    if gap.abs() >= 0.005 {
        let all = s.stmt_acc.get_or_insert_default();
        **all.entry("other".into()).or_default() += gap;
    }
}
fn events(s: &mut GameState) {
    fatigue::fatigue(s);
    work::work(s);
    for p in 0..s.products.len() {
        products::product_day(s, p);
        products::launch_ready(s, p);
    }
    sunset::market_view(s);
    sunset::sunset(s);
    suits::suits(s);
    ranking::ending(s);
    home::family(s);
    discovery::discovery(s);
    visits::russia(s);
    wages::wages(s);
    payreview::pay_review(s);
    poach::poaching(s);
    home::founder_seat(s);
    contracts::contracts(s);
    staff::freelancers(s);
    offers::offers(s);
    clients::autopilot(s);
    outsourcing::outsourcing(s);
    staffing::staffing(s);
    visits::returning(s);
    collections::receivables(s);
    visits::term_sheet(s);
    stocks::markets(s);
    dayjob::employment(s);
    dayjob::notice(s);
    applicants::jobs(s);
    applicants::inbound(s);
    staff::interns(s);
    banks::loan_answers(s);
    learn::learn(s);
    careers::morale_and_careers(s);
    layoffs::layoffs(s);
    leadership::leadership(s);
    orgs::orgs(s);
    vacations::vacations(s);
    jobhunt::job_hunt(s);
    registration::registration(s);
    banks::bank_month(s);
    tax_returns::tax_returns(s);
    staff::eresidency(s);
    permits::decided(s);
    retention::warning(s);
    pulse::pulse(s);
    relocation::relocations(s);
    // the relocation and footprint reviews are switched off in the game (`src/engine/features.ts`)
    closing::economy(s);
    personal::personal_day(s);
    unregistered::unregistered(s);
    offices::offices(s);
    office_advice::office_advice(s);
    prop_history::prop_history(s);
    accrue(s);
    let closed = closing::close_month(s);
    exec::latch(s);
    exec::week(s);
    if closed {
        month(s);
    }
    insolvency::day(s);
    agents(s);
    closing::new_entities(s);
    staff::founder_title(s);
    budget::budget(s, closed);
    expire_decisions(s);
    closing::fold_work(s);
    closing::day_end(s);
}
/// The books of a month are closed.
fn month(s: &mut GameState) {
    banks::loan_payments(s);
    property::offices_month(s);
    rivals::rivals(s);
    rivals::founders(s);
    visits::ukraine(s);
    privacy::privacy(s);
    stalls::stalls(s);
    subsidiaries::subsidiaries(s);
    world::world_month(s);
    deals::deals(s);
    exec::quarter_start(s);
    board::board(s);
    exec::month(s);
    all_hands(s);
    insolvency::month(s);
    employment::employment_month(s);
}
