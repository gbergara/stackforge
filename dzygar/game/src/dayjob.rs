//! The founder's job elsewhere: raises, offers, leaving it, and money paid to a private account
//! (`src/engine/contracts.ts`, `src/engine/life.ts`, `src/engine/jobContract.ts`).
use serde_json::json;

use crate::actions::Reply;
use crate::feed::{ask_by, feed_by, msg};
use crate::jobhunt::range_top;
use crate::js::{euros, round, text};
use crate::json::Num;
use crate::living::net_monthly;
use crate::state::{CvJob, CvJobRole, Employment, GameState, GameStatePacct, GameStatePacctTx};
use crate::tables::tables;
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
/// A small daily amount, in or out: it's booked with the rest of the month's in one line, and only then moves the balance.
pub fn pending(s: &mut GameState, k: &str, v: f64) {
    if v != 0.0 {
        let all = s.stmt_acc.get_or_insert_default();
        **all.entry(k.into()).or_default() += v;
    }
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
/// Writes a month of small daily movements.
pub fn note_month(s: &mut GameState, amount: f64, note: String) {
    let day = Num(*s.day - 1.0);
    book(&mut s.ptx, day, amount, note, MAIN);
    if let Some(x) = s.ptx.last_mut() {
        x.dd = Some(Num(1.0));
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

pub fn quit(s: &mut GameState) {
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

/// Notice by law when you resign, in days (`src/engine/data/jobLaw.ts`).
fn notice_days(cc: &str, years: f64) -> f64 {
    match cc {
        "US" | "MX" => 0.0,
        "GB" | "IE" => 7.0,
        "CA" | "UA" => 14.0,
        "ES" | "AR" => 15.0,
        "DE" | "RO" => 28.0,
        "PT" if years >= 2.0 => 60.0,
        "CH" if years >= 1.0 => 60.0,
        "BE" => match years {
            0.25..2.0 => 14.0,
            2.0.. => 28.0,
            _ => 7.0,
        },
        "PL" => match years {
            0.5..3.0 => 30.0,
            3.0.. => 90.0,
            _ => 14.0,
        },
        "FI" if years < 5.0 => 14.0,
        "CZ" => 60.0,
        _ => 30.0,
    }
}
pub fn job_country(s: &GameState, e: &Employment) -> &'static str {
    let city = e.city.as_deref().unwrap_or_else(|| s.home_city());
    tables().city_country(city)
}
/// The notice you owe today: none on probation.
pub fn owed_notice(s: &GameState, e: &Employment) -> f64 {
    if *s.day < probation_end(s, e).1 {
        return 0.0;
    }
    let years = (*s.day - *e.since) / 365.0;
    notice_days(job_country(s, e), years.max(0.0))
}
/// How many months probation lasts, and the day it ends.
pub fn probation_end(s: &GameState, e: &Employment) -> (f64, f64) {
    let law = &tables().probation;
    let months = match e.intern {
        Some(true) => 0.0,
        _ => law.get(job_country(s, e)).copied().unwrap_or(3.0),
    };
    (months, *e.since + round(months * 30.4))
}
pub fn resign(s: &mut GameState) -> Reply {
    let e = s.employment.as_ref()?;
    if e.leaving.is_some() {
        return Some(msg("You've already handed in your notice.", &[]));
    }
    let days = owed_notice(s, e);
    if days == 0.0 {
        quit(s);
        return None;
    }
    let (last, client) = (*s.day + days, e.client.clone());
    if let Some(e) = &mut s.employment {
        e.leaving = Some(Num(last));
    }
    let head = msg(
        "You handed in your notice at {{client}}",
        &[("client", client.as_str().into())],
    );
    let body = msg(
        "Your last day is in {{days}} days. You keep working and being paid until then.",
        &[("days", days.into())],
    );
    feed_by(s, "", head, body, &client);
    None
}
pub fn stay(s: &mut GameState) -> Reply {
    s.employment.as_mut()?.leaving = None;
    None
}
/// Leaves today: the notice you don't work comes off your last pay.
pub fn leave_now(s: &mut GameState) -> Reply {
    let e = s.employment.as_ref()?;
    let left = e.leaving.map(|d| (*d - *s.day).max(0.0));
    let owed = left.unwrap_or_else(|| owed_notice(s, e));
    if owed > 0.0 {
        let net = net_monthly(job_country(s, e), s.year(), *e.salary);
        if let Some(e) = &mut s.employment {
            let paid = e.accrued.map_or(0.0, |v| v.0);
            e.accrued = Some(Num(paid - (owed * net * 12.0) / 365.0));
        }
    }
    quit(s);
    None
}

/// Takes the job you were offered.
pub fn accept(s: &mut GameState) -> Reply {
    let day = s.day;
    let say = |key: &str| Some(msg(key, &[]));
    let Some(o) = s.job_offer.clone().filter(|o| *day <= *o.expires) else {
        return say("That offer has expired.");
    };
    if s.people.len() != 1 {
        return say("You have employees. You can't take a job and leave them.");
    }
    if !s.contracts.is_empty() {
        return say("Finish your client work first: you can't leave a client halfway.");
    }
    if s.employment.is_some() {
        payday(s, true);
        if let Some(j) = s.cv.last_mut().filter(|j| j.to.is_none()) {
            j.to = Some(day);
            j.why = Some(format!("Left for {}", o.client));
        }
    }
    let intern = o.intern == Some(true);
    let city = o.city.unwrap_or_else(|| s.home_city().to_owned());
    let role = o.role.unwrap_or_else(|| "Web developer".into());
    s.employment = Some(Employment {
        client: o.client.clone(),
        salary: o.salary,
        since: day,
        side_share: o.side_share,
        raise_at: Num(*day + if intern { 182.0 } else { 365.0 }),
        lvl: o.lvl.or(Some(Num(1.0))),
        role: Some(role.clone()),
        reviews: Some(Num(0.0)),
        intern: o.intern,
        track: o.track.or(Some(Num(0.0))),
        techs: o.techs,
        remote: o.remote,
        city: Some(city.clone()),
        ..Employment::default()
    });
    s.cv.push(CvJob {
        company: o.client.clone(),
        ctype: o.ctype,
        from: day,
        roles: vec![CvJobRole { day, title: role }],
        city: Some(city),
        remote: Some(o.remote == Some(true)),
        ..CvJob::default()
    });
    s.job_offer = None;
    s.offers.clear();
    let me = &mut s.people[0];
    me.vac_used = Some(Num(0.0)); // a new job, a new holiday count
    let was = std::mem::replace(&mut me.salary, Num(0.0));
    let head = msg(
        "You joined {{client}}",
        &[("client", o.client.as_str().into())],
    );
    let body = msg(
        "Full time, {{v0}}, paid into your own account monthly. You stopped paying yourself from the business (was {{v1}}); change it on the Life screen. Your products get your evenings ({{v2}}% of your time). Quit any time from the Client work screen.",
        &[
            ("v0", pay_text(s, *o.salary).into()),
            ("v1", euros(*was).into()),
            ("v2", round(*o.side_share * 100.0).into()),
        ],
    );
    feed_by(s, "good", head, body, &o.client);
    None
}
/// Asks for 15% more than they offer.
pub fn counter(s: &mut GameState) -> Reply {
    let o = s.job_offer.clone()?;
    let client = || ("client", o.client.as_str().into());
    let known = s.clients.get(&o.client);
    let p = 0.25 + known.map_or(0.0, |c| (*c.sat - 70.0) / 100.0);
    let choices = |yes| {
        vec![
            (yes, json!({ "t": "acceptJob" })),
            (msg("Decline", &[]), json!({ "t": "declineJob" })),
        ]
    };
    // [#389] up to the top of their pay range
    let level = o.lvl.map_or(1.0, |l| l.0);
    let (intern, remote) = (o.intern == Some(true), o.remote == Some(true));
    let top = range_top(s, level, intern, o.city.as_deref(), remote);
    let pay = (round((*o.salary * 1.15) / 50.0) * 50.0).min(top);
    if s.rng().chance(p) && pay > *o.salary {
        if let Some(o) = &mut s.job_offer {
            o.salary = Num(pay);
        }
        let head = msg(
            "{{client}} agreed to {{v1}} a year",
            &[client(), ("v1", euros(pay * 12.0).into())],
        );
        let yes = msg("Accept ({{v0}}/mo)", &[("v0", euros(pay).into())]);
        let body = msg("The offer stands for a few more days.", &[]);
        ask_by(s, head, body, choices(yes), &o.client);
        return Some(msg(
            "{{client}} agreed to {{v1}}.",
            &[client(), ("v1", euros(pay).into())],
        ));
    }
    if s.rng().chance(0.3) {
        s.job_offer = None;
        return Some(msg(
            "{{client}} withdrew the offer. They hired someone else.",
            &[client()],
        ));
    }
    let yearly = euros(*o.salary * 12.0);
    let yes = msg("Accept ({{v0}}/yr)", &[("v0", yearly.into())]);
    let best = pay_text(s, *o.salary);
    let body = msg("{{v0}} is their best offer.", &[("v0", best.into())]);
    let head = msg("{{client}} can't go higher", &[client()]);
    ask_by(s, head, body, choices(yes), &o.client);
    Some(msg("{{client}} can't go higher.", &[client()]))
}
