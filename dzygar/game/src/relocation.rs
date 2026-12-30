//! People who said yes to moving and wait for a desk (`relocTick` in `src/engine/relocation.ts`).
use serde_json::json;

use crate::careers::log_career;
use crate::crew::is_founder;
use crate::desks::{NEARLY, need, room, used};
use crate::feed::{feed, msg};
use crate::js::{euros, round};
use crate::json::Num;
use crate::money::spend;
use crate::office_advice::room_in;
use crate::offices::name;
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

/// A permit came through: they move, or wait for a desk while you choose what to do.
pub fn granted(s: &mut GameState, i: usize, office: &str, salary: f64) {
    let Some(o) = s.offices.iter().find(|o| o.id == office) else {
        return;
    };
    let p = &s.people[i];
    if fits(s, p, o) {
        return complete(s, i, office, salary);
    }
    let from = lives_in(s, p).map_or_else(
        || tables().country_name(&p.cc).to_owned(),
        |c| city_name(&c).to_owned(),
    );
    let desk = need(p.mode.as_deref().filter(|m| *m != "remote")) - NEARLY;
    let near = |x: &&Office| x.id != o.id && x.city == o.city && room_in(s, x) >= desk;
    let near = s.offices.iter().filter(near).take(2);
    let near: Vec<_> = near.map(|x| (name(x).to_owned(), x.id.clone())).collect();
    let v = [
        ("name", p.name.clone().into()),
        ("office", name(o).into()),
        ("from", from.into()),
        ("city", city_name(&o.city).into()),
        ("days", 14.0.into()),
    ];
    let pid = p.id.clone();
    let holds = s.reloc_holds.get_or_insert_default();
    let at = holds.iter().position(|h| h.pid == pid);
    let hold = RelocHold {
        id: String::new(),
        pid,
        office: office.to_owned(),
        salary: Num(salary),
        since: s.day,
        until: Num(*s.day + 14.0),
        permit: true,
        feed_id: None,
    };
    let at = if let Some(at) = at {
        let id = std::mem::take(&mut holds[at].id);
        holds[at] = RelocHold { id, ..hold };
        at
    } else {
        let id = s.uid("rh");
        let holds = s.reloc_holds.get_or_insert_default();
        holds.push(RelocHold { id, ..hold });
        holds.len() - 1
    };
    let Some(id) = s.reloc_holds.as_ref().map(|all| all[at].id.clone()) else {
        return;
    };
    let act = |op: &str| json!({ "t": "relocHold", "id": id, "op": op });
    let mut choices = Vec::new();
    for (label, to) in near {
        let act = json!({ "t": "relocHold", "id": id, "op": "office", "office": to });
        choices.push((msg("Move to {{office}}", &[("office", label.into())]), act));
    }
    let more = msg(
        "Keep looking for {{days}} more days",
        &[("days", 14.0.into())],
    );
    choices.push((more, act("wait")));
    choices.push((msg("Cancel the relocation", &[]), act("cancel")));
    let head = msg("No desk free for {{name}} in {{office}}", &v[..2]);
    let body = msg(
        "{{name}}'s work permit was granted, but {{office}} is full. They stay in {{from}}. You have {{days}} days to move them to another office in {{city}}, lease more space there, or wait for a desk.",
        &v,
    );
    feed(s, "decision", head, body, Some(choices), None);
    let news = s.feed.first_mut().map(|f| {
        f.mail = Some(true);
        f.id.clone()
    });
    if let Some(all) = &mut s.reloc_holds {
        all[at].feed_id = news;
    }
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
