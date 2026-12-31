//! Computers, monitors, desks, chairs and what makes the office nicer (`src/engine/gear.ts`).
use crate::actions::Reply;
use crate::crew::is_founder;
use crate::feed::{Value, feed, msg};
use crate::js::{euros, pow, round, text};
use crate::json::Num;
use crate::leavers::first_word;
use crate::money::{earn, spend};
use crate::state::{ExitRecSnapGear, GameState, Person};
use crate::tables::{Gear, tables};

/// The part of its price a machine keeps each year.
const KEEPS: f64 = 0.62;
const NONE: &str = "nokit";

fn say(key: &str) -> Reply {
    Some(msg(key, &[]))
}
fn short_of(v: f64) -> Reply {
    Some(msg("You need {{v0}}.", &[("v0", euros(v).into())]))
}
fn part<'a>(g: &'a ExitRecSnapGear, cat: &str) -> &'a str {
    match cat {
        "pc" => &g.pc,
        "mon" => &g.mon,
        "desk" => &g.desk,
        "chair" => &g.chair,
        _ => g.per.as_deref().unwrap_or(NONE),
    }
}
fn put(g: &mut ExitRecSnapGear, cat: &str, id: &str) {
    let id = id.to_owned();
    match cat {
        "pc" => g.pc = id,
        "mon" => g.mon = id,
        "desk" => g.desk = id,
        "chair" => g.chair = id,
        _ => g.per = Some(id),
    }
}
/// What someone used goes back to the store.
pub fn store(s: &mut GameState, g: &ExitRecSnapGear, cat: &str) {
    let item = tables().gear(part(g, cat));
    if item.price == 0.0 || item.cat != cat {
        return;
    }
    let n = if cat == "mon" { *g.mon_n } else { 1.0 };
    let stock = s.spares.get_or_insert_default();
    **stock.entry(item.id.clone()).or_default() += n;
}
fn give(s: &mut GameState, who: usize, g: &Gear) {
    let old = s.people[who].gear.clone();
    store(s, &old, &g.cat);
    put(&mut s.people[who].gear, &g.cat, &g.id);
}
fn cheer(p: &mut Person, by: f64) {
    p.morale = Num((*p.morale + by).clamp(1.0, 100.0));
}
/// What a used one sells for.
pub fn resale(s: &GameState, g: &Gear) -> f64 {
    let age = (s.year() - g.from).max(1.0);
    let value = g.price * pow(KEEPS, age);
    if g.cat == "pc" {
        (round(value / 10.0) * 10.0).max(60.0).min(g.price)
    } else {
        round(value).max(1.0)
    }
}
/// Whether someone sells one second-hand: computers one to six years old.
pub fn on_offer(g: &Gear, y: f64) -> bool {
    g.cat == "pc" && g.id != "nopc" && g.from < y && g.from >= y - 6.0
}
/// Buys someone a second-hand computer.
pub fn buy_used(s: &mut GameState, who: &str, id: &str) -> Reply {
    let y = s.year();
    let Some(g) = tables().gear.get(id).filter(|g| on_offer(g, y)) else {
        return say("Nobody is selling one of those right now.");
    };
    let i = s.people.iter().position(|p| p.id == who);
    let i = i.or_else(|| s.founder())?;
    if s.people[i].gear.pc == id {
        return say("Already have it.");
    }
    let price = resale(s, g);
    if *s.cash < price {
        return short_of(price);
    }
    let note = format!("Second-hand {} {}", g.brand, g.name);
    spend(s, "Office|Equipment", price, note, true);
    give(s, i, g);
    let p = &mut s.people[i];
    cheer(p, 2.0);
    let who = if is_founder(p) {
        msg("You get", &[])
    } else {
        msg("{{person}} gets", &[("person", first_word(&p.name).into())])
    };
    let age = y - g.from;
    let years = msg(if age == 1.0 { "year" } else { "years" }, &[]);
    Some(msg(
        "{{v0}} a second-hand {{brand}} {{name}} ({{age}} {{v4}} old).",
        &[
            ("v0", who.into()),
            ("brand", g.brand.as_str().into()),
            ("name", g.name.as_str().into()),
            ("age", age.into()),
            ("v4", years.into()),
        ],
    ))
}
/// Gives something in the store to someone, or sells it.
pub fn spare(s: &mut GameState, id: &str, who: Option<&str>) -> Reply {
    let g = tables().gear.get(id).filter(|g| g.price != 0.0)?;
    s.spares.as_ref()?.get(id).filter(|n| ***n > 0.0)?;
    if let Some(who) = who {
        let i = s.people.iter().position(|p| p.id == who)?;
        let mon = g.cat == "mon";
        let kit = &mut s.people[i].gear;
        if part(kit, &g.cat) == id {
            if !mon || *kit.mon_n != 1.0 {
                return say("Already have it.");
            }
            kit.mon_n = Num(2.0);
        } else {
            give(s, i, g);
            if mon {
                s.people[i].gear.mon_n = Num(1.0);
            }
        }
    } else {
        let price = resale(s, g);
        let name = [g.brand.as_str(), g.name.as_str()].join(" ");
        earn(s, "Office|Equipment sale", price, &name);
    }
    let stock = s.spares.as_mut()?;
    let n = stock.get_mut(id)?;
    **n -= 1.0;
    if **n == 0.0 {
        stock.shift_remove(id);
    }
    None
}
/// Buys something new for one person or for everybody.
pub fn buy(s: &mut GameState, who: &str, id: &str, n: f64) -> Reply {
    let y = s.year();
    let sold = |g: &&Gear| g.from <= y && g.to >= y;
    let Some(g) = tables().gear.get(id).filter(sold) else {
        return say("Not in the shops this year.");
    };
    let mon = g.cat == "mon";
    if mon && n != 1.0 && n != 2.0 {
        return None;
    }
    let lacks = |p: &Person| {
        (who == "all" || p.id == who)
            && (part(&p.gear, &g.cat) != id || (mon && *p.gear.mon_n != n))
    };
    let need: Vec<usize> = (0..s.people.len())
        .filter(|i| lacks(&s.people[*i]))
        .collect();
    let Some(&first) = need.first() else {
        return say("Already have it.");
    };
    let count = need.len() as f64;
    let cost = g.price * if mon { n } else { 1.0 } * count;
    if *s.cash < cost {
        return short_of(cost);
    }
    let each = if mon && n > 1.0 {
        format!(" (×{})", text(n))
    } else {
        String::new()
    };
    let note = format!("{} × {} {}{each}", need.len(), g.brand, g.name);
    spend(s, "Office|Equipment", cost, note, true);
    for i in need {
        give(s, i, g);
        let p = &mut s.people[i];
        if mon {
            p.gear.mon_n = Num(n);
        }
        cheer(p, 3.0);
    }
    let brand = || ("brand", Value::from(g.brand.as_str()));
    let name = || ("name", Value::from(g.name.as_str()));
    let p = &s.people[first];
    Some(if count > 1.0 {
        msg(
            "{{count}} people get the {{brand}} {{name}}.",
            &[brand(), name(), ("count", count.into())],
        )
    } else if is_founder(p) {
        msg("You get the {{brand}} {{name}}.", &[brand(), name()])
    } else {
        msg(
            "{{person}} gets the {{brand}} {{name}}.",
            &[brand(), name(), ("person", first_word(&p.name).into())],
        )
    })
}
fn size(place: &str) -> u8 {
    match place {
        "home" => 0,
        "cowork" => 1,
        _ => 2,
    }
}
/// Buys something for the office. One of each kind, except plants.
pub fn buy_perk(s: &mut GameState, id: &str) -> Reply {
    let all = &tables().perks;
    let Some(k) = all.get(id).filter(|k| k.from <= s.year()) else {
        return say("Not available yet.");
    };
    if size(&s.layout) < size(&k.place) {
        let need = if k.place == "office" {
            "a real office"
        } else {
            "a coworking space"
        };
        return Some(msg("Needs {{v0}}.", &[("v0", msg(need, &[]).into())]));
    }
    if s.perks.iter().any(|x| x == id) {
        return say("You already have it.");
    }
    if *s.cash < k.price {
        return short_of(k.price);
    }
    spend(s, "Office|Perks", k.price, k.name.clone(), true);
    let same = |x: &str| all.get(x).is_some_and(|y| y.group == k.group);
    s.perks.retain(|x| k.group == "plants" || !same(x));
    s.perks.push(id.to_owned());
    let head = msg(
        "New in the office: {{name}}",
        &[("name", k.name.as_str().into())],
    );
    feed(s, "good", head, msg(&k.note, &[]), None, None);
    None
}
