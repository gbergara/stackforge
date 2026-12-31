//! People who said yes to moving and wait for a desk (`relocTick` in `src/engine/relocation.ts`).
use serde::Serialize;
use serde_json::json;

use crate::actions::Reply;
use crate::careers::log_career;
use crate::clients::logistic;
use crate::crew::is_founder;
use crate::desks::{NEARLY, need, room, used};
use crate::fatigue::work_country;
use crate::feed::{Value, feed, join, msg};
use crate::js::{euros, ln, round, text};
use crate::json::Num;
use crate::leavers::first_word;
use crate::living::Place;
use crate::money::spend;
use crate::offices::name;
use crate::payreview::manages;
use crate::permits::{Way, Worker, line, needed, start, today};
use crate::posting::room as room_in;
use crate::rng::fnv;
use crate::severance::{employment_country, has_or_awaits};
use crate::state::{FeedMessage, GameState, Office, Permit, Person, RelocHold};
use crate::tables::tables;
use crate::vacations::first_name;
use crate::visits::is_man;

/// The day the invasion of Ukraine starts.
const WAR: f64 = 20_220_224.0;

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

/// They move, or wait for a desk while you choose what to do. True when they moved.
pub fn granted(s: &mut GameState, i: usize, office: &str, salary: f64, permit: bool) -> bool {
    let Some(o) = s.offices.iter().find(|o| o.id == office) else {
        return false;
    };
    let p = &s.people[i];
    if fits(s, p, o) {
        complete(s, i, office, salary);
        return true;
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
        permit,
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
        return false;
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
    let body = if permit {
        "{{name}}'s work permit was granted, but {{office}} is full. They stay in {{from}}. You have {{days}} days to move them to another office in {{city}}, lease more space there, or wait for a desk."
    } else {
        "{{name}} accepted the move, but {{office}} is full. They stay in {{from}}. You have {{days}} days to move them to another office in {{city}}, lease more space there, or wait for a desk."
    };
    let body = msg(body, &v);
    feed(s, "decision", head, body, Some(choices), None);
    let news = s.feed.first_mut().map(|f| {
        f.mail = Some(true);
        f.id.clone()
    });
    if let Some(all) = &mut s.reloc_holds {
        all[at].feed_id = news;
    }
    false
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

fn needs_move(s: &GameState, p: &Person, o: &Office) -> bool {
    match lives_in(s, p) {
        Some(home) => home != o.city,
        None => tables().city_country(&o.city) != p.cc,
    }
}
/// What their job pays in the city of an office.
fn pay_there(s: &GameState, p: &Person, o: &Office) -> f64 {
    s.market_role(Place::City(&o.city), &p.role, *p.level, manages(p))
}
/// The same pay against the market there as they have here.
fn fair_offer(s: &GameState, p: &Person, o: &Office) -> f64 {
    let now = s.local_market(p, *p.level).max(1.0);
    (round((*p.salary * pay_there(s, p, o)) / now / 50.0) * 50.0).max(200.0)
}
/// Going home is the easiest move to accept, and leaving it the hardest (DaVanzo 1983; Dustmann 2003).
fn home_tie(s: &GameState, p: &Person, o: &Office) -> f64 {
    let (to, from) = (tables().city_country(&o.city), work_country(s, p));
    match (to == p.cc, from == p.cc) {
        (true, false) => 2.0,
        (false, true) => -0.6,
        _ => 0.0,
    }
}
/// Chance someone agrees to move: real pay, the city, roots and home against staying.
fn agrees(s: &GameState, p: &Person, o: &Office, salary: f64) -> f64 {
    let day = *s.day;
    let now = s.local_market(p, *p.level).max(1.0);
    let real = salary / pay_there(s, p, o).max(1.0) / (*p.salary / now);
    let there = s.pay_level(Place::City(&o.city));
    let pull = ln(there / s.pay_level(s.pay_place(p)).max(0.05));
    let nature = match p.trait_.as_str() {
        "Ambitious" => 0.6,
        "Calm" => -0.3,
        _ => 0.0,
    };
    let refused = p.reloc_no.is_some_and(|d| *d != 0.0 && day - *d < 180.0);
    let recent = if refused { -1.0 } else { 0.0 };
    let deep = f64::from(fnv(&format!("{}roots{}", p.id, text(*s.seed))) % 1_000) / 1_000.0;
    let years = (day - *p.hired) / 365.0;
    let roots = (deep * 0.7 + (years / 20.0).min(0.3)).min(1.0);
    let home = home_tie(s, p, o);
    let x = 0.8 + 7.0 * ln(real) + 0.6 * pull - 3.0 * roots
        + nature
        + recent
        + (*p.morale - 60.0) / 40.0
        + home;
    logistic(x, 1.0, 0.0)
}
/// The permit they need to work at an office in another country.
fn permit(s: &GameState, p: &Person, dest: &str, salary: f64) -> Option<Way> {
    let near = |id: &str| s.offices.iter().find(|o| o.id == id);
    let own = p.office.as_deref().and_then(near).or_else(|| near(&s.hq));
    let remote = p.mode.as_deref() == Some("remote");
    let own = own.filter(|_| !remote).map(|o| o.city.as_str());
    let now = p.city.as_deref().or(own);
    if now.map_or(p.cc.as_str(), |c| tables().city_country(c)) == dest {
        return None;
    }
    let who = Worker {
        cc: &p.cc,
        role: &p.role,
        salary,
        tenure: *s.day - *p.hired,
    };
    needed(s, &who, dest, true)
}

/// Where someone could move to.
#[derive(Serialize)]
pub struct Moves {
    /// the city they live in, if the game knows it
    home: Option<String>,
    /// offices in another city with a desk for them, and the desks free there
    to: Vec<(String, f64)>,
    /// more offices, full or let to a tenant
    full: usize,
}
pub fn moves(s: &GameState, id: &str) -> Option<Moves> {
    let p = s.people.iter().find(|p| p.id == id)?;
    let away: Vec<_> = s.offices.iter().filter(|o| needs_move(s, p, o)).collect();
    let desk = need(p.mode.as_deref().filter(|m| *m != "remote")) - NEARLY;
    let let_out = |o: &Office| o.sublet.as_ref().is_some_and(|x| x.whole == Some(true));
    let open = away.iter().filter(|o| !let_out(o));
    let open = open.map(|o| (o.id.clone(), room_in(s, o)));
    let to: Vec<_> = open.filter(|(_, free)| *free >= desk).collect();
    Some(Moves {
        home: lives_in(s, p),
        full: away.len() - to.len(),
        to,
    })
}
/// An offer to move, before you make it.
#[derive(Serialize)]
pub struct MoveOffer {
    /// the pay that leaves them as they are against the market, and what their job pays there
    fair: f64,
    market: f64,
    /// the chance of a yes at the pay on offer, and what the move costs you
    odds: f64,
    cost: f64,
    /// 1 when they go home, -1 when they leave it
    tie: f64,
    abroad: bool,
    permit: Option<FeedMessage>,
}
pub fn move_offer(s: &GameState, id: &str, office: &str, pay: Option<f64>) -> Option<MoveOffer> {
    let p = s.people.iter().find(|p| p.id == id)?;
    let o = s.offices.iter().find(|o| o.id == office)?;
    let fair = fair_offer(s, p, o);
    let pay = pay.unwrap_or(fair);
    let dest = tables().city_country(&o.city);
    let home = lives_in(s, p);
    let home = home
        .as_deref()
        .map_or(p.cc.as_str(), |c| tables().city_country(c));
    let way = permit(s, p, dest, pay);
    Some(MoveOffer {
        fair,
        market: pay_there(s, p, o),
        odds: agrees(s, p, o, pay),
        cost: cost(s, p, o, pay),
        tie: match home_tie(s, p, o) {
            v if v > 0.0 => 1.0,
            v if v < 0.0 => -1.0,
            _ => 0.0,
        },
        abroad: dest != home,
        permit: way.map(|w| line(&w, dest)),
    })
}

/// Asks someone to move to another office: what they say, and whether it was yes.
fn ask(s: &mut GameState, i: usize, office: &str, salary: f64) -> (bool, Reply) {
    let no = |key: &str, v: &[(&'static str, Value)]| (false, Some(msg(key, v)));
    let day = s.day;
    let p = &s.people[i];
    let Some(o) = s.offices.iter().find(|o| o.id == office) else {
        return (false, None);
    };
    if is_founder(p) || !needs_move(s, p, o) {
        return (false, None);
    }
    let first = Value::from(first_name(p));
    let called = || ("v0", first.clone());
    let label = || ("name", Value::from(name(o)));
    let dest = tables().city_country(&o.city);
    if today(s) >= WAR && employment_country(s, p) == "UA" && dest != "UA" && is_man(p) {
        return no(
            "Under martial law, men aged 18–60 can't leave Ukraine: {{v0}} can't move abroad.",
            &[("v0", first_word(&p.name).into())],
        );
    }
    let mut permits = s.permits.iter().flatten();
    if permits.any(|x| x.pid.as_ref() == Some(&p.id)) {
        return no("{{v0}} is already waiting for a work permit.", &[called()]);
    }
    if p.reloc_ask.is_some_and(|d| *d != 0.0 && *day - *d < 30.0) {
        return no("You asked {{v0}} less than a month ago.", &[called()]);
    }
    if let Some(x) = o.sublet.as_ref().filter(|x| x.whole == Some(true)) {
        let who = ("who", x.who.clone().into());
        return no("{{name}} is let to {{who}}.", &[label(), who]);
    }
    if room_in(s, o) < need(p.mode.as_deref().filter(|m| *m != "remote")) - NEARLY {
        return no("{{name}} is full.", &[label()]);
    }
    let employee = p.eng.as_deref().unwrap_or("employee") == "employee";
    if employee && s.entities.is_some() && !has_or_awaits(s, dest) {
        return no(
            "You have no legal entity in {{v0}} to employ {{v1}} there. Company → Employment: register one first.",
            &[
                ("v0", tables().country_name(dest).into()),
                ("v1", first.clone()),
            ],
        );
    }
    let price = cost(s, p, o, salary);
    if *s.cash < price {
        return no(
            "A relocation costs {{v0}}: not enough in the business account.",
            &[("v0", euros(price).into())],
        );
    }
    let place = city_name(&o.city).to_owned();
    let city = || ("city", Value::from(place.as_str()));
    let (odds, fair, label) = (agrees(s, p, o, salary), fair_offer(s, p, o), label());
    s.people[i].reloc_ask = Some(day);
    if !s.rng().chance(odds) {
        let p = &mut s.people[i];
        p.reloc_no = Some(day);
        p.morale = Num((*p.morale - 2.0).max(1.0));
        let note = format!("Turned down a move to {place} for {}", euros(salary));
        log_career(s, i, "no", note, None);
        let why = if salary < fair {
            " for that money"
        } else {
            ": their life is where they are"
        };
        return no(
            "{{v0}} doesn't want to move to {{city}}{{v2}}.",
            &[called(), city(), ("v2", msg(why, &[]).into())],
        );
    }
    let yes = |key: &str, v: &[(&'static str, Value)]| (true, Some(msg(key, v)));
    // moving to a country where they can't work without a permit: the move waits for it
    if let Some(way) = permit(s, &s.people[i], dest, salary) {
        let p = &s.people[i];
        let asked = Permit {
            kind: "move".into(),
            name: p.name.clone(),
            cc: p.cc.clone(),
            pid: Some(p.id.clone()),
            office: Some(office.to_owned()),
            salary: Some(Num(salary)),
            ..Permit::default()
        };
        let x = start(s, asked, dest, &way);
        let note = format!(
            "Agreed to move to {place}: waiting for a permit ({})",
            x.route_name
        );
        log_career(s, i, "office", note, None);
        return yes(
            "{{v0}} said yes. They need a permit to work in {{country}}: {{route}}, about {{days}} days.",
            &[
                called(),
                ("route", msg(&x.route_name, &[]).into()),
                ("country", tables().country_name(dest).into()),
                ("days", (*x.ready - *day).into()),
            ],
        );
    }
    if granted(s, i, office, salary, false) {
        return yes("{{v0}} said yes: moving to {{city}}.", &[called(), city()]);
    }
    yes(
        "{{v0}} said yes, but {{name}} has no free desk right now. They stay where they are while you choose another office or arrange more space.",
        &[called(), label],
    )
}
pub fn relocate(s: &mut GameState, id: &str, office: &str, salary: f64) -> Reply {
    let i = s.people.iter().position(|p| p.id == id)?;
    ask(s, i, office, salary).1
}

/// Someone who agreed to move has no desk: another office, more time, or nothing after all.
pub fn settle(s: &mut GameState, id: &str, op: &str, office: Option<&str>) -> Reply {
    let mut holds = s.reloc_holds.iter().flatten();
    let h = holds.find(|h| h.id == id)?.clone();
    let i = s.people.iter().position(|p| p.id == h.pid);
    let o = s.offices.iter().find(|o| o.id == h.office);
    let drop = |s: &mut GameState| {
        if let Some(all) = &mut s.reloc_holds {
            all.retain(|x| x.id != h.id);
        }
        close_news(s, &h);
    };
    let (Some(i), Some(o)) = (i, o) else {
        drop(s);
        return None;
    };
    let who = ("name", Value::from(first_name(&s.people[i])));
    if op == "office" {
        let Some(o) = s.offices.iter().find(|o| Some(o.id.as_str()) == office) else {
            return Some(msg("That office is gone.", &[]));
        };
        if !fits(s, &s.people[i], o) {
            return Some(msg("{{name}} is full.", &[("name", name(o).into())]));
        }
        let (to, city) = (o.id.clone(), city_name(&o.city).to_owned());
        complete(s, i, &to, *h.salary);
        drop(s);
        let v = [who, ("city", city.into())];
        return Some(msg("{{name}} moves to {{city}}.", &v));
    }
    if op == "wait" {
        let until = h.until.max(*s.day + 14.0);
        let label = name(o).to_owned();
        let mut all = s.reloc_holds.iter_mut().flatten();
        if let Some(x) = all.find(|x| x.id == h.id) {
            x.until = Num(until);
        }
        close_news(s, &h);
        let v = [
            who,
            ("office", label.into()),
            ("date", s.short_date(until).into()),
        ];
        return Some(msg(
            "{{name}} keeps waiting for a desk in {{office}} until {{date}}.",
            &v,
        ));
    }
    let city = city_name(&o.city).to_owned();
    drop(s);
    let note = format!("Relocation to {city} cancelled: no desk free");
    log_career(s, i, "office", note, None);
    Some(msg(
        "Relocation to {{city}} cancelled: {{name}} stays where they are.",
        &[("city", city.into()), who],
    ))
}

/// How someone gets from one office to another.
enum Kind {
    Desk,
    Founder,
    Move { cost: f64, pay: f64 },
}
/// Everyone at an office, and how each would get to another.
fn movers(s: &GameState, from: &str, b: &Office) -> Vec<(usize, Kind)> {
    let mut rows = Vec::new();
    let here = |p: &Person| p.office.as_ref().unwrap_or(&s.hq) == from;
    for (i, p) in s.people.iter().enumerate().filter(|(_, p)| here(p)) {
        let kind = if is_founder(p) {
            if s.home_city() == b.city {
                Kind::Desk
            } else {
                Kind::Founder
            }
        } else if p.mode.as_deref() == Some("remote") || !needs_move(s, p, b) {
            Kind::Desk
        } else {
            let pay = p.salary.max(fair_offer(s, p, b));
            Kind::Move {
                cost: cost(s, p, b, pay),
                pay,
            }
        };
        rows.push((i, kind));
    }
    rows
}
/// Moving a whole office, before you do it.
#[derive(Serialize, Default)]
pub struct MoveAll {
    /// people who only change desks, and people who move house
    desks: f64,
    moves: f64,
    /// you need a home there first
    founder: bool,
    /// relocations, and what they add to salaries a month
    cost: f64,
    raise: f64,
    /// desks they take, and desks free
    need: f64,
    free: f64,
}
pub fn move_all(s: &GameState, from: &str, to: &str) -> Option<MoveAll> {
    let find = |id: &str| s.offices.iter().find(|o| o.id == id);
    let b = find(to).filter(|_| find(from).is_some())?;
    let mut all = MoveAll {
        free: room_in(s, b),
        ..MoveAll::default()
    };
    for (i, kind) in movers(s, from, b) {
        let p = &s.people[i];
        match kind {
            Kind::Founder => {
                all.founder = true;
                continue;
            }
            Kind::Desk => all.desks += 1.0,
            Kind::Move { cost, pay } => {
                all.moves += 1.0;
                all.cost += cost;
                all.raise += pay - *p.salary;
            }
        }
        all.need += need(p.mode.as_deref());
    }
    Some(all)
}
/// Moves everyone of an office to another in the country: those who live elsewhere are asked.
pub fn everyone(s: &mut GameState, from: &str, to: &str) -> Reply {
    let find = |id: &str| s.offices.iter().find(|o| o.id == id);
    let (a, b) = (find(from)?.clone(), find(to)?.clone());
    let here = |s: &GameState, p: &Person| p.office.as_ref().unwrap_or(&s.hq) == from;
    let rows = movers(s, from, &b);
    let country = |o: &Office| tables().city_country(&o.city);
    if country(&a) != country(&b) {
        return Some(msg("Pick an office in the same country.", &[]));
    }
    let named = |o: &Office| ("name", Value::from(o.name.as_str()));
    if let Some(x) = b.sublet.as_ref().filter(|x| x.whole == Some(true)) {
        let who = ("who", x.who.clone().into());
        return Some(msg("{{name}} is let to {{who}}.", &[named(&b), who]));
    }
    let (mut moved, mut agreed, mut refused, mut full, mut broke) = (0.0, 0.0, 0.0, 0.0, 0.0);
    let mut founder = false;
    for (i, kind) in rows {
        if matches!(kind, Kind::Founder) {
            founder = true;
            continue;
        }
        if room_in(s, &b) < need(s.people[i].mode.as_deref()) - NEARLY {
            full += 1.0;
            continue;
        }
        match kind {
            Kind::Move { cost, .. } if *s.cash < cost => broke += 1.0,
            Kind::Move { pay, .. } => {
                if ask(s, i, to, pay).0 {
                    agreed += 1.0;
                } else {
                    refused += 1.0;
                }
            }
            _ => {
                let was = s.people[i].office.replace(to.to_owned());
                if was.as_deref() != Some(to) {
                    log_career(s, i, "office", format!("Moved to {}", b.name), None);
                    moved += 1.0;
                }
            }
        }
    }
    let count = |n: f64, key: &str| (n > 0.0).then(|| msg(key, &[("v0", n.into())]));
    let label = ("v1", b.name.clone().into());
    let home = [("v0", city_name(&b.city).into())];
    let parts = [
        count(moved, "{{v0}} moved desks"),
        count(agreed, "{{v0}} agreed to relocate"),
        count(
            refused,
            "{{v0}} said no or were asked too recently and stay",
        ),
        (full > 0.0).then(|| {
            msg(
                "{{v0}} didn't fit ({{v1}} is full)",
                &[("v0", full.into()), label],
            )
        }),
        count(broke, "{{v0}} couldn't be paid a relocation"),
        founder.then(|| msg("you'd need a home in {{v0}} first", &home)),
    ];
    let parts = join("{{a}}, {{b}}", parts.into_iter().flatten().collect());
    let left: Value = if s.people.iter().any(|p| here(s, p)) {
        "".into()
    } else {
        let key = " {{name}} is empty now: rent it out, sublet it or leave it.";
        msg(key, &[named(&a)]).into()
    };
    let parts = parts.unwrap_or_else(|| msg("nobody to move", &[]));
    let v = [named(&b), ("v1", parts.into()), ("v2", left)];
    Some(msg("To {{name}}: {{v1}}.{{v2}}", &v))
}
