//! Client work you handle yourself: signing offers, negotiating them, their clauses, and looking for more
//! (`src/engine/contracts.ts` and `askClause` in `src/engine/collections.ts`).
use serde::Deserialize;

use crate::actions::Reply;
use crate::clients::{Desk, answered, logistic, more_time, seller_talks, sooner, take, upfront};
use crate::collections::{owed, settled};
use crate::feed::msg;
use crate::js::{euros, round};
use crate::json::Num;
use crate::offers::offer;
use crate::settings::told;
use crate::state::GameState;

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Ask {
    P10,
    P25,
    T,
    Dep,
    Net,
}
#[derive(Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Clause {
    Late,
    Keep,
    Settle,
}

fn say(key: &str) -> Reply {
    Some(msg(key, &[]))
}
pub fn sign(s: &mut GameState, id: &str, team: &str, share: f64) -> Reply {
    let o = s.offers.iter().find(|x| x.id == id).cloned();
    let t = s.teams.iter().position(|t| t.id == team);
    let (Some(o), Some(t)) = (o, t) else {
        return say("That offer is gone.");
    };
    if let Some(e) = &s.employment {
        return Some(msg(
            "You work full time for {{client}}. Quit first to take client work.",
            &[("client", e.client.clone().into())],
        ));
    }
    if o.kind == "project" && s.company.is_none() {
        return say("Projects need a registered company.");
    }
    if o.big && s.company.is_none() {
        return Some(msg(
            "{{client}} only works with suppliers who can issue a proper invoice. Register as self-employed first.",
            &[("client", o.client.into())],
        ));
    }
    if o.big && !s.bank {
        return Some(msg(
            "{{client}} pays larger invoices through a business bank account. Open one first.",
            &[("client", o.client.into())],
        ));
    }
    let mut desk = Desk::new(s);
    if !take(s, &mut desk, id, t, share) {
        return Some(msg(
            "{{name}} isn't skilled enough for this one yet.",
            &[("name", s.teams[t].name.clone().into())],
        ));
    }
    say("Contract signed. The team is on it.")
}

pub fn negotiate(s: &mut GameState, id: &str, ask: Ask) -> Reply {
    let at = s.offers.iter().position(|x| x.id == id)?;
    let o = s.offers[at].clone();
    let done = |v: Option<bool>| v == Some(true);
    match ask {
        Ask::T if !done(o.neg.t) => told(more_time(&mut s.offers[at])),
        Ask::Dep if !done(o.neg.d) => told(upfront(s, at)),
        Ask::Net if !done(o.neg.n) && *o.net != 0.0 => told(sooner(s, at)),
        Ask::P10 if !done(o.neg.p) => price(s, at, 1.1),
        Ask::P25 if !done(o.neg.p) => price(s, at, 1.25),
        _ => None,
    }
}
fn price(s: &mut GameState, at: usize, k: f64) -> Reply {
    s.offers[at].neg.p = Some(true);
    let (now, top) = (*s.offers[at].pay, *s.offers[at].res);
    let ask = round((now * k) / 10.0) * 10.0;
    if ask <= top {
        s.offers[at].pay = Num(ask);
        return told(answered(s, at, format!("Accepted {}.", euros(ask))));
    }
    if s.rng().chance(logistic(ask / top - 1.0, 12.0, 0.15)) {
        let client = s.offers.remove(at).client;
        if let Some(c) = s.clients.get_mut(&client) {
            c.sat = Num((*c.sat - 5.0).max(0.0));
        }
        return Some(msg(
            "{{client}} withdrew the offer. They found someone cheaper.",
            &[("client", client.into())],
        ));
    }
    let pay = round(top / 10.0) * 10.0;
    s.offers[at].pay = Num(pay);
    let said = format!("Countered: {} is as high as they go.", euros(pay));
    told(answered(s, at, said))
}
pub fn by_seller(s: &mut GameState, id: &str, team: Option<&str>) -> Reply {
    let notes = seller_talks(s, id, team);
    if notes.is_empty() {
        return say("Nothing left to negotiate.");
    }
    let notes = notes.join("; ");
    Some(msg("Negotiated: {{v0}}.", &[("v0", notes.into())]))
}

/// Asks for a clause in the contract, or for the invoices they owe before you start.
pub fn clause(s: &mut GameState, id: &str, what: Clause) -> Reply {
    let at = s.offers.iter().position(|x| x.id == id)?;
    let key = match what {
        Clause::Late => "late",
        Clause::Keep => "keep",
        Clause::Settle => "settle",
    };
    let o = &mut s.offers[at];
    o.cl.get_or_insert_default();
    let asked = o.neg.c.get_or_insert_default();
    if asked.get(key) == Some(&true) {
        return None;
    }
    asked.insert(key.into(), true);
    let (client, big) = (o.client.clone(), o.big);
    let owes = owed(s, &client);
    if what == Clause::Settle {
        if owes.is_empty() {
            return None;
        }
        let p = if owes.iter().any(|i| i.bad) {
            0.4
        } else {
            0.75
        };
        let said = if s.rng().chance(p) {
            let all = settled(s, &owes);
            format!(
                "“Fair enough. We've just paid the {} we owed you.”",
                euros(all)
            )
        } else {
            "“We'll sort that out, but separately.”".into()
        };
        return told(answered(s, at, said));
    }
    let unpaid = s
        .clients
        .get(&client)
        .is_some_and(|c| c.unpaid.is_some_and(|v| *v > 0.0));
    let weak = !owes.is_empty() || unpaid;
    let late = what == Clause::Late;
    let p = match (late, weak) {
        (true, true) => 0.9,
        (true, false) => 0.65,
        (false, true) => 0.75,
        (false, false) => 0.4,
    };
    let yes = s.rng().chance(if !late && big { p - 0.2 } else { p });
    let o = &mut s.offers[at];
    if !yes {
        o.patience = Num((*o.patience - 0.1).max(0.0));
    } else if late {
        o.cl.get_or_insert_default().late = Some(true);
    } else {
        o.cl.get_or_insert_default().keep = Some(true);
    }
    let said = match (late, yes) {
        (true, true) => "“OK, late fees in the contract.”",
        (true, false) => "“We don't sign that kind of clause.”",
        (false, true) => "“Fine: you hand over the code once we've paid.”",
        (false, false) => "“We need the code when it's delivered, not later.”",
    };
    told(answered(s, at, said.into()))
}

pub fn prospect(s: &mut GameState) -> Reply {
    if *s.prospect_until > *s.day {
        return say("You're already networking.");
    }
    s.prospect_until = Num(*s.day + 3.0);
    say("You call old contacts and visit businesses. Offers come three times as fast for 3 days.")
}
/// Keeps in touch with a client who may have more work.
pub fn court(s: &mut GameState, name: &str) -> Reply {
    let day = *s.day;
    let c = s.clients.get_mut(name)?;
    if day - *c.asked < 60.0 || *c.sat < 50.0 {
        return None;
    }
    c.asked = Num(day);
    c.courted = Num(day + 30.0);
    let (p, big) = ((*c.sat / 100.0) * 0.5, c.big);
    let who = [("name", name.into())];
    if s.rng().chance(p)
        && s.offers.len() < 8
        && let Some(o) = offer(s, big, Some(name))
    {
        s.offers.push(o);
        return Some(msg(
            "{{name}} has something for you. Check the open offers.",
            &who,
        ));
    }
    Some(msg("{{name}} will keep you in mind.", &who))
}
