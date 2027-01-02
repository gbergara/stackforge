//! One day of the game. The order matters: people's hours → work → markets → money → news.
use crate::accounts::accrue;
use crate::actions;
use crate::agents::agents;
use crate::allhands::all_hands;
use crate::careers::{log_career, manager_title};
use crate::crew::{TOP_MANAGER, is_founder};
use crate::feed::{feed, msg};
use crate::js::round;
use crate::json::Num;
use crate::leavers::{expire_decisions, first_word};
use crate::state::GameState;
use crate::{applicants, clients, collections, contracts, offers, outsourcing, staffing, visits};
use crate::{
    banks, board, budget, careers, dayjob, deals, discovery, employment, exec, fatigue, home,
};
use crate::{closing, insolvency, jobhunt, layoffs, leadership, learn, market, office_advice};
use crate::{meeting, showtime};
use crate::{
    offices, orgs, payreview, permits, personal, poach, pricing, privacy, products, prop_history,
};
use crate::{property, pulse, ranking, registration, relocation, retention, rivals, staff, suits};
use crate::{
    stalls, stocks, subsidiaries, sunset, tax_returns, unregistered, vacations, wages, work, world,
};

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
/// On the 1st, last month's small movements become lines of your statement, and move the balance.
fn book_month(s: &mut GameState) {
    for (k, v) in s.stmt_acc.replace(Default::default()).unwrap_or_default() {
        let amt = round(*v * 100.0) / 100.0;
        if amt.abs() < 0.5 {
            dayjob::pending(s, &k, *v);
            continue;
        }
        *s.savings += amt;
        dayjob::note_month(s, amt, k.clone());
        dayjob::pending(s, &k, *v - amt);
    }
}

/// The next day. Your balance only changes with a line of the statement; small amounts are pending until the 1st.
pub fn day(s: &mut GameState) {
    one_top_seat(s);
    unique_team_names(s);
    learn::sync_all(s);
    *s.day += 1.0;
    if s.date().is_some_and(|d| d.parts().2 == 1) {
        book_month(s);
    }
    s.stmt_from.get_or_insert(s.day);
    let savings = *s.savings;
    events(s);
    let new = s
        .ptx
        .iter()
        .filter(|x| x.day == s.day && x.dd.is_none_or(|d| *d == 0.0));
    let told = new.fold(0.0, |a, x| a + *x.amt);
    let gap = *s.savings - savings - told;
    actions::settle(s, gap, "Other movements");
}
fn events(s: &mut GameState) {
    showtime::overnight(s);
    meeting::overnight(s);
    meeting::promises(s);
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
    market::prices_month(s);
    rivals::founders(s);
    visits::ukraine(s);
    privacy::privacy(s);
    stalls::stalls(s);
    subsidiaries::subsidiaries(s);
    world::world_month(s);
    deals::deals(s);
    exec::quarter_start(s);
    pricing::quarter(s);
    board::board(s);
    exec::month(s);
    all_hands(s);
    insolvency::month(s);
    employment::employment_month(s);
}
