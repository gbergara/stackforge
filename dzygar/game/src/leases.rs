//! Giving up offices and listing them for rent (`src/engine/offices.ts`).
use crate::crew::is_founder;
use crate::desks::{self, NEARLY};
use crate::feed::msg;
use crate::js::{euros, round};
use crate::json::Num;
use crate::money::{earn, financing, spend};
use crate::offices::market_rent;
use crate::state::{CareerEv, FeedMessage, GameState, Office, OfficeLetting};

pub fn free(s: &GameState, o: &Office) -> f64 {
    desks::room(s, o) - desks::used(s, o)
}
fn find(s: &GameState, id: &str) -> Option<usize> {
    s.offices.iter().position(|o| o.id == id)
}

/// Sells or gives up an office; its people move to the others.
pub fn leave(s: &mut GameState, id: &str) -> Option<FeedMessage> {
    let at = find(s, id)?;
    let o = s.offices[at].clone();
    let people = |p: &crate::state::Person| {
        let main = s.headquarters().or(s.offices.first()).map(|h| &h.id);
        p.office.as_ref().or(main) == Some(&o.id)
    };
    let people: Vec<usize> = (0..s.people.len())
        .filter(|i| people(&s.people[*i]))
        .collect();
    let others = s.offices.iter().filter(|x| x.id != o.id);
    let room = others.clone().fold(0.0, |a, x| a + free(s, x));
    let need = |i: &usize| desks::need(s.people[*i].mode.as_deref());
    let needed = people.iter().fold(0.0, |a, i| a + need(i));
    let just_me = people.len() == 1 && is_founder(&s.people[people[0]]) && s.offices.len() == 1;
    if needed != 0.0 && room < needed && !just_me {
        return Some(msg(
            "People working there: {{length}}. Free desks in your other offices: {{room}}. Make room first.",
            &[
                ("length", (people.len() as f64).into()),
                ("room", room.into()),
            ],
        ));
    }
    // [#81] ending a lease that came with an acquisition early costs three months' rent
    let early = !o.own && o.lease_to.is_some_and(|d| *s.day < *d);
    let penalty = if early { *o.rent * 3.0 } else { 0.0 };
    if penalty != 0.0 {
        if *s.cash < penalty {
            return Some(msg(
                "Ending the lease early costs {{v0}} (three months' rent).",
                &[("v0", euros(penalty).into())],
            ));
        }
        let note = format!("Ended the lease on {} early", o.name);
        spend(s, "Office|Lease break", penalty, note, false);
    }
    if o.own {
        // the agency and the notary take about 5%
        let net = round(*o.value * 0.95 - o.loan.as_ref().map_or(0.0, |l| *l.bal));
        let paid = if o.loan.is_some() {
            ", mortgage repaid"
        } else {
            ""
        };
        let note = format!("Sold {} for {}{paid}", o.name, euros(*o.value));
        financing(s, "Office|Property sale", net, note);
    } else if *o.deposit != 0.0 {
        let note = format!("Deposit back: {}", o.name);
        earn(s, "Office|Deposits returned", *o.deposit, &note);
    }
    s.offices.remove(at);
    if s.hq == o.id {
        s.hq = s.offices.first().map_or_else(String::new, |x| x.id.clone());
    }
    for i in people {
        rehouse(s, i, &o.name);
    }
    let main = (!s.hq.is_empty()).then(|| s.hq.clone());
    for j in &mut s.jobs {
        if j.office.as_ref() == Some(&o.id) {
            j.office = main.clone();
        }
    }
    layout(s);
    let key = if o.own {
        "Sold {{name}}."
    } else {
        "You left {{name}}."
    };
    Some(msg(key, &[("name", o.name.into())]))
}
/// A desk elsewhere; without one, half a desk or working from home.
fn rehouse(s: &mut GameState, i: usize, left: &str) {
    let p = &s.people[i];
    let need = desks::need(p.mode.as_deref());
    let fits = |x: &&Office| free(s, x) >= need - NEARLY;
    let to = s.offices.iter().find(fits);
    if to.is_some() || s.offices.is_empty() || is_founder(p) {
        let to = to.or(s.offices.first()).map(|x| x.id.clone());
        s.people[i].office = to;
        return;
    }
    let roomier = |a, b| if free(s, b) > free(s, a) { b } else { a };
    let Some(best) = s.offices.iter().reduce(roomier) else {
        return;
    };
    let half = free(s, best) >= 0.5 - NEARLY && p.mode.as_deref() != Some("remote");
    let mode = if half { "hybrid" } else { "remote" };
    let (office, day) = (best.id.clone(), s.day);
    let p = &mut s.people[i];
    p.office = Some(office);
    if p.mode.as_deref() == Some(mode) {
        return;
    }
    p.mode = Some(mode.into());
    p.log.get_or_insert_default().push(CareerEv {
        d: day,
        k: "mode".into(),
        t: format!("Now works {mode} (no desk left when {left} closed)"),
        sal: p.salary,
        was: None,
    });
}
pub fn layout(s: &mut GameState) {
    let h = s.headquarters().or(s.offices.first());
    let kind = h.map(|h| (h.id.clone(), h.kind == "cowork"));
    s.layout = match &kind {
        None => "home",
        Some((_, true)) => "cowork",
        Some(_) => "office",
    }
    .into();
    if let Some((id, _)) = kind {
        s.hq = id;
    }
}

/// Why an office can't be let.
pub fn cant_let(s: &GameState, o: &Office) -> Option<FeedMessage> {
    let why = |key: &str| Some(msg(key, &[]));
    if o.kind == "cowork" {
        return why("Coworking desks can't be let.");
    }
    if let Some(x) = &o.sublet {
        if x.whole == Some(true) {
            return why(if o.own {
                "It's already let."
            } else {
                "It's already sublet."
            });
        }
        if x.flex != Some(true) {
            let who = x.who.clone().into();
            return Some(msg(
                "{{who}} sublets desks there: end that first.",
                &[("who", who)],
            ));
        }
    }
    if o.reno_until.is_some_and(|d| *d != 0.0 && *s.day < *d) {
        return why("Wait for the builders to finish.");
    }
    let there = desks::occupants(s, o).filter(|p| p.mode.as_deref() != Some("remote"));
    let n = there.count() as f64;
    if n > 0.0 {
        let work = if n == 1.0 {
            "person works"
        } else {
            "people work"
        };
        return Some(msg(
            "{{n}} {{v1}} there. Move them to another office first (or make them remote).",
            &[("n", n.into()), ("v1", msg(work, &[]).into())],
        ));
    }
    if s.hq == o.id {
        return why("It's your headquarters: make another office HQ first.");
    }
    None
}
/// Lists an office for rent, or takes it off the market when nothing is asked.
pub fn list(s: &mut GameState, id: &str, ask: f64) -> Option<FeedMessage> {
    let at = find(s, id)?;
    let o = &s.offices[at];
    let name = || ("name", o.name.clone().into());
    if ask <= 0.0 {
        let key = if o.own {
            "{{name}} is off the rental market."
        } else {
            "{{name}} is off the sublease market."
        };
        let reply = msg(key, &[name()]);
        s.offices[at].letting = None;
        return Some(reply);
    }
    if let Some(why) = cant_let(s, o) {
        return Some(why);
    }
    let market = market_rent(s, &o.city, *o.m2, *o.cond);
    let now = round(ask / 50.0) * 50.0;
    let hint = match ask / market {
        r if r > 1.15 => "That's well above market: expect a long wait.",
        r if r < 0.9 => "Below market: it should go quickly.",
        _ => "Typically a tenant within 2–3 months.",
    };
    let key = if o.own {
        "{{name}} listed at {{v1}} a month (market ≈ {{v2}}). {{v3}}"
    } else {
        "{{name}} listed for sublease at {{v1}} a month (market ≈ {{v2}}). {{v3}}"
    };
    let reply = msg(
        key,
        &[
            name(),
            ("v1", euros(now).into()),
            ("v2", euros(market).into()),
            ("v3", msg(hint, &[]).into()),
        ],
    );
    let since = o.letting.as_ref().map_or(s.day, |l| l.since);
    s.offices[at].letting = Some(OfficeLetting {
        ask: Num(now),
        since,
    });
    Some(reply)
}
/// [M120] A desk tenant leaves first, so the whole office goes on the market.
pub fn relist(s: &mut GameState, id: &str, ask: f64) -> Option<FeedMessage> {
    let at = find(s, id)?;
    let desk = |x: &crate::state::OfficeSublet| x.whole != Some(true) && x.flex != Some(true);
    if !s.offices[at].sublet.as_ref().is_some_and(desk) {
        return list(s, id, ask);
    }
    s.offices[at].sublet = None;
    let out = msg("The tenant is out.", &[]);
    let then = list(s, id, ask)?;
    Some(msg("{{a}} {{b}}", &[("a", out.into()), ("b", then.into())]))
}
