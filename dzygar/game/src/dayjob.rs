//! The founder's job elsewhere: raises, offers, leaving it, and money paid to a private account
//! (`src/engine/contracts.ts`, `src/engine/life.ts`, `src/engine/jobContract.ts`).
use crate::feed::{feed_by, msg};
use crate::js::{euros, round, text};
use crate::json::Num;
use crate::living::net_monthly;
use crate::state::{GameState, GameStatePacct, GameStatePacctTx};
use crate::vacations::job_holidays;

/// Movements kept in the main private account, and in each of the others.
const MAIN: usize = 600;
const OTHER: usize = 200;

/// Money in or out of the main private account.
pub fn personal(s: &mut GameState, amount: f64, note: String) {
    *s.savings += amount;
    let day = s.day;
    book(&mut s.ptx, day, amount, note, MAIN);
}
/// Writes a movement in the main private account that was already counted.
pub fn note_private(s: &mut GameState, amount: f64, note: String) {
    let day = s.day;
    book(&mut s.ptx, day, amount, note, MAIN);
}
/// Writes a movement in another private account; `dd` is 1 for a month of daily ones.
pub fn book_other(a: &mut GameStatePacct, day: f64, amount: f64, note: String, dd: Option<f64>) {
    book(&mut a.tx, Num(day), amount, note, OTHER);
    if let Some(x) = a.tx.last_mut() {
        x.dd = dd.map(Num);
    }
}
/// The same with the kind of movement, so the account can group them.
pub fn note_kind(s: &mut GameState, amount: f64, note: String, k: &str) {
    note_private(s, amount, note);
    if let Some(x) = s.ptx.last_mut() {
        x.k = Some(k.into());
    }
}
/// Moves money in another private account.
pub fn book_kind(a: &mut GameStatePacct, day: f64, amount: f64, note: String, k: &str) {
    *a.bal += amount;
    book_other(a, day, amount, note, None);
    if let Some(x) = a.tx.last_mut() {
        x.k = Some(k.into());
    }
}
fn book(tx: &mut Vec<GameStatePacctTx>, day: Num, amount: f64, note: String, most: usize) {
    tx.push(GameStatePacctTx {
        day,
        amt: Num(amount),
        note,
        ..GameStatePacctTx::default()
    });
    let extra = tx.len().saturating_sub(most);
    tx.drain(..extra);
}
/// Keeps the newest movements of the main account.
pub fn trim(tx: &mut Vec<GameStatePacctTx>) {
    let extra = tx.len().saturating_sub(MAIN);
    tx.drain(..extra);
}
fn net(s: &GameState, monthly: f64) -> f64 {
    net_monthly(s.home_country(), s.year(), monthly)
}
/// A salary, in words.
pub fn pay_text(s: &GameState, monthly: f64) -> String {
    format!(
        "{} gross a year (≈ {} net a month)",
        euros(monthly * 12.0),
        euros(net(s, monthly))
    )
}
/// Pays what the job owes; at the end, unused holidays too.
pub fn payday(s: &mut GameState, last: bool) {
    let Some(e) = &s.employment else { return };
    let owed = e.accrued.map_or(0.0, |v| v.0);
    if owed <= 0.0 && !last {
        return;
    }
    let unused = if last { job_holidays(s, *s.day) } else { 0.0 };
    let amount = round(owed) + round((unused * net(s, *e.salary)) / 22.0);
    let client = &e.client;
    let note = match unused {
        _ if !last => format!("Salary from {client}"),
        0.0 => format!("Final pay from {client}"),
        n => format!(
            "Final pay from {client} (incl. {} unused holiday days)",
            text(n)
        ),
    };
    if let Some(e) = &mut s.employment {
        e.accrued = Some(Num(0.0));
    }
    // [#118] into the account chosen for pay
    let to = s.route.as_ref().and_then(|r| r.pay.clone());
    let to = to.and_then(|id| s.paccts.iter_mut().flatten().find(|a| a.id == id));
    match to {
        Some(a) => {
            *a.bal += amount;
            book(&mut a.tx, s.day, amount, note, OTHER);
        }
        None => personal(s, amount, note),
    }
}

fn quit(s: &mut GameState) {
    let day = *s.day;
    payday(s, true);
    let Some(e) = s.employment.take() else { return };
    let served = day - *e.since;
    if served < 180.0
        && let Some(c) = s.clients.get_mut(&e.client)
    {
        *c.sat = (*c.sat - 15.0).max(0.0);
    }
    if let Some(j) = s.cv.last_mut().filter(|j| j.to.is_none()) {
        j.to = Some(Num(day));
        j.why = Some("Resigned".into());
    }
    let head = msg(
        "You left {{client}}",
        &[("client", e.client.clone().into())],
    );
    let body = msg(
        "Back to being your own boss after {{v0}} months. Clients will start calling again.",
        &[("v0", round(served / 30.0).into())],
    );
    feed_by(s, "", head, body, &e.client);
}

/// The yearly raise, and an offer that ran out.
pub fn employment(s: &mut GameState) {
    let day = *s.day;
    if let Some(e) = s.employment.as_mut().filter(|e| day >= *e.raise_at) {
        *e.raise_at += 365.0;
        e.reviews = Some(Num(e.reviews.map_or(0.0, |v| v.0) + 1.0));
        *e.salary = round((*e.salary * 1.03) / 10.0) * 10.0;
        let (client, pay) = (e.client.clone(), *e.salary);
        let head = msg(
            "{{client}} gave you a raise",
            &[("client", client.clone().into())],
        );
        let pay = pay_text(s, pay);
        let body = msg("Now {{v0}}.", &[("v0", pay.into())]);
        feed_by(s, "good", head, body, &client);
    }
    if let Some(o) = s.job_offer.take_if(|o| day > *o.expires) {
        let head = msg(
            "{{client}}'s job offer expired",
            &[("client", o.client.clone().into())],
        );
        feed_by(s, "", head, msg("They found someone else.", &[]), &o.client);
    }
}
/// [#95] The last day after handing in your notice.
pub fn notice(s: &mut GameState) {
    let leaving = s.employment.as_ref().and_then(|e| e.leaving);
    if leaving.is_some_and(|d| *s.day >= *d) {
        quit(s);
    }
}
