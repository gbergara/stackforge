//! People who said yes to moving and wait for a desk (`relocTick` in `src/engine/relocation.ts`).
use crate::careers::log_career;
use crate::crew::is_founder;
use crate::desks::{NEARLY, need, room, used};
use crate::feed::{feed, msg};
use crate::js::{euros, round};
use crate::json::Num;
use crate::money::spend;
use crate::state::{GameState, Office, Person, RelocHold};
use crate::tables::tables;

fn city_name(id: &str) -> &str {
    tables().cities.get(id).map_or(id, |c| &c.l)
}
/// The city someone lives in, if the game knows it.
pub fn lives_in(s: &GameState, p: &Person) -> Option<String> {
    if is_founder(p) {
        return Some(s.home_city().to_owned());
    }
    if let Some(c) = p.city.as_ref().filter(|c| !c.is_empty()) {
        return Some(c.clone());
    }
    if p.mode.as_deref() == Some("remote") {
        return None;
    }
    let own = s.offices.iter().find(|o| Some(&o.id) == p.office.as_ref());
    own.or_else(|| s.headquarters()).map(|o| o.city.clone())
}
/// A month's pay and the move, more from another country.
pub fn cost(s: &GameState, p: &Person, o: &Office, salary: f64) -> f64 {
    let t = tables();
    let to = t.city_country(&o.city);
    let from = lives_in(s, p);
    let abroad = from
        .as_ref()
        .map_or(p.cc != to, |c| t.city_country(c) != to);
    round(salary + 2_500.0 + if abroad { 1_500.0 } else { 0.0 })
}
/// Whether an office has a desk for someone.
pub fn fits(s: &GameState, p: &Person, o: &Office) -> bool {
    let mode = p.mode.as_deref().filter(|m| *m != "remote");
    let whole = o.sublet.as_ref().is_some_and(|x| x.whole == Some(true));
    !whole && room(s, o) - used(s, o) >= need(mode) - NEARLY
}
fn close_news(s: &mut GameState, h: &RelocHold) {
    let id = h.feed_id.as_ref().filter(|x| !x.is_empty());
    let Some(f) = id.and_then(|id| s.feed.iter_mut().find(|f| f.id == *id)) else {
        return;
    };
    if f.done != Some(true) {
        f.done = Some(true);
        f.read = Some(true);
    }
}

/// Moves someone to an office, with a new salary and their relocation paid.
pub fn complete(s: &mut GameState, i: usize, office: &str, salary: f64) {
    let Some(o) = s.offices.iter().find(|o| o.id == office) else {
        return;
    };
    let p = &s.people[i];
    let cost = cost(s, p, o, salary);
    let (was, from) = (*p.salary, lives_in(s, p));
    let (city, name) = (city_name(&o.city).to_owned(), p.name.clone());
    let place = o.city.clone();
    let note = format!("{name} relocates to {city}");
    spend(s, "Recruiting|Relocation", cost, note, false);
    let p = &mut s.people[i];
    let pay = round(salary / 50.0) * 50.0;
    p.salary = Num(pay);
    p.city = Some(place);
    if p.mode.as_deref() == Some("remote") {
        p.mode = Some("onsite".into());
    }
    p.office = Some(office.to_owned());
    p.morale = Num((*p.morale + 4.0).min(100.0));
    let from = from.map_or_else(String::new, |c| format!(" from {}", city_name(&c)));
    log_career(
        s,
        i,
        "office",
        format!("Relocated{from} to {city}"),
        Some(was),
    );
    let head = msg(
        "{{name}} moves to {{city}}",
        &[("name", name.into()), ("city", city.into())],
    );
    let body = msg(
        "New salary {{v0}}/month (was {{v1}}). Relocation package: {{v2}}.",
        &[
            ("v0", euros(pay).into()),
            ("v1", euros(was).into()),
            ("v2", euros(cost).into()),
        ],
    );
    feed(s, "good", head, body, None, None);
}

pub fn relocations(s: &mut GameState) {
    if s.reloc_holds.as_ref().is_none_or(Vec::is_empty) {
        return;
    }
    let mut keep = Vec::new();
    for h in s.reloc_holds.clone().unwrap_or_default() {
        let i = s.people.iter().position(|p| p.id == h.pid);
        let o = s.offices.iter().find(|o| o.id == h.office);
        let (Some(i), Some(o)) = (i, o) else {
            close_news(s, &h);
            continue;
        };
        let p = &s.people[i];
        // a newer office in the same city does as well
        let newer = |x: &&Office| x.id != o.id && x.city == o.city && *x.since >= *h.since;
        let seat = if fits(s, p, o) {
            Some(o)
        } else {
            s.offices.iter().filter(newer).find(|x| fits(s, p, x))
        };
        if let Some(id) = seat.map(|o| o.id.clone()) {
            complete(s, i, &id, *h.salary);
            close_news(s, &h);
            continue;
        }
        if *s.day < *h.until {
            keep.push(h);
            continue;
        }
        let city = city_name(&o.city).to_owned();
        close_news(s, &h);
        let text = format!("Relocation to {city} cancelled: no desk free");
        log_career(s, i, "office", text, None);
        let p = &s.people[i];
        let from = lives_in(s, p).map_or_else(
            || tables().country_name(&p.cc).to_owned(),
            |c| city_name(&c).to_owned(),
        );
        let head = msg("Relocation to {{city}} cancelled", &[("city", city.into())]);
        let body = msg(
            "{{name}} stays in {{from}}: no desk became free in time. You can try again from their card.",
            &[("name", p.name.clone().into()), ("from", from.into())],
        );
        feed(s, "bad", head, body, None, None);
    }
    s.reloc_holds = (!keep.is_empty()).then_some(keep);
}
