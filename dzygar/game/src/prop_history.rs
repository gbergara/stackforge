//! The history of every office and home: what happened, what it cost and what it was worth
//! (`src/engine/prophist.ts`).
use std::collections::HashSet;

use serde_json::{Value, json};

use crate::js::{euros, round, text};
use crate::json::{Map, Num};
use crate::outsourcing::office_monthly;
use crate::property::{condition, home_kind, label, month};
use crate::state::{GameState, Office, PropCF, PropEv, PropRec, Property};
use crate::tables::tables;

/// Months of values, and events, kept for each.
const VALUES: usize = 240;
const EVENTS: usize = 120;
/// A day's part of a month.
const DAY: f64 = 12.0 / 365.0;

/// What was paid for something since yesterday, from the company's or your own account.
fn paid(s: &GameState, cat: &str, name: &str) -> Option<f64> {
    let recent = s.ledger.iter().rev().take_while(|x| *x.day >= *s.day - 1.0);
    let mut hits = recent.filter(|x| x.cat == cat && x.note.contains(name));
    hits.next().map(|x| x.amt.abs())
}
fn paid_by_you(s: &GameState, start: &str, name: &str) -> f64 {
    let recent = s.ptx.iter().rev().take_while(|x| *x.day >= *s.day - 1.0);
    let mut hits = recent.filter(|x| x.note.starts_with(start) && x.note.contains(name));
    hits.next().map_or(0.0, |x| x.amt.abs())
}
fn number(v: f64) -> Value {
    serde_json::to_value(Num(v)).unwrap_or_default()
}

impl PropRec {
    fn add(&mut self, t: String, v: Option<f64>, day: f64) {
        self.ev.push(PropEv {
            d: Num(day),
            t,
            v: v.map(|v| Num(round(v))),
        });
        if self.ev.len() > EVENTS {
            self.ev.drain(..self.ev.len() - EVENTS);
        }
    }
    fn value(&mut self, day: Num, v: f64, first: bool) {
        if first || self.vals.is_empty() {
            self.vals.push([day, Num(v)]);
            if self.vals.len() > VALUES {
                self.vals.remove(0);
            }
        }
    }
    /// Money in and out since a day; part of the story when the record is older than the count.
    fn flows(&mut self, day: Num, part: bool) -> &mut PropCF {
        self.cf.get_or_insert_with(|| PropCF {
            from: day,
            part: part.then_some(true),
            ..Default::default()
        })
    }
}

/// The record of a place, made the first time.
fn take(s: &mut GameState, id: &str, kind: &str, city: Option<&String>, name: &str) -> PropRec {
    let all = s.prop_hist.get_or_insert_default();
    let new = || PropRec {
        id: id.into(),
        name: name.into(),
        kind: kind.into(),
        city: city.cloned(),
        ..Default::default()
    };
    std::mem::take(all.entry(id.into()).or_insert_with(new))
}
fn put(s: &mut GameState, id: String, r: PropRec) {
    s.prop_hist.get_or_insert_default().insert(id, r);
}
fn snapshot(v: Value) -> Option<Map<Value>> {
    serde_json::from_value(v).ok()
}

pub fn prop_history(s: &mut GameState) {
    let first = s.date().is_some_and(|d| d.parts().2 == 1);
    let mut seen = HashSet::new();
    let offices = std::mem::take(&mut s.offices);
    for o in &offices {
        let id = format!("o:{}", o.id);
        let city = tables().cities.get(&o.city).map_or("", |c| &c.l);
        let name = format!("{}, {city}", o.name);
        let kind = if o.kind == "cowork" {
            "cowork"
        } else {
            "office"
        };
        let mut r = take(s, &id, kind, Some(&o.city), &name);
        office(s, o, &mut r, first);
        r.name = name;
        put(s, id.clone(), r);
        seen.insert(id);
    }
    s.offices = offices;
    let props = s.props.take();
    for p in props.iter().flatten() {
        let id = format!("p:{}", p.id);
        let mut r = take(s, &id, "rental", p.city.as_ref(), &label(p));
        rental(s, p, &mut r, first);
        put(s, id.clone(), r);
        seen.insert(id);
    }
    s.props = props;
    seen.insert(home(s, first));
    gone(s, &seen);
}

fn office(s: &GameState, o: &Office, r: &mut PropRec, first: bool) {
    let day = s.day;
    let sublet = o.sublet.as_ref().map_or(String::new(), |x| {
        let whole = u8::from(x.whole == Some(true));
        format!("{}|{}|{whole}", x.who, text(*x.rent))
    });
    let ask = o.letting.as_ref().map_or(0.0, |l| *l.ask);
    let cowork = o.kind == "cowork";
    if let Some(was) = r.snap.take() {
        let yes = |k: &str| was.get(k).and_then(Value::as_bool) == Some(true);
        let num = |k: &str| was.get(k).and_then(Value::as_f64);
        let cf = r.flows(day, true);
        *cf.run += office_monthly(o) * DAY;
        if let Some(x) = &o.sublet {
            *cf.inc += *x.rent * DAY;
        }
        let mut add = |t: String, v: Option<f64>| r.add(t, v, *day);
        if o.own && !yes("own") {
            add(format!("Bought for {}", euros(*o.value)), Some(*o.value));
        }
        let mut works = 0.0;
        if num("cond").is_some_and(|c| *o.cond > c + 2.0) {
            let cost = paid(s, "Office|Renovation", &o.name);
            works = cost.unwrap_or_default();
            let after = if works == 0.0 {
                String::new()
            } else {
                format!(" (cost {})", euros(works))
            };
            let now = condition(*o.cond).0.to_lowercase();
            add(format!("Renovated: now {now}{after}"), cost);
        }
        if num("rent") != Some(*o.rent) && !o.own && !cowork {
            let up = num("rent").is_some_and(|v| *o.rent > v);
            let way = if up { "up" } else { "down" };
            let t = format!("Rent {way} to {} a month", euros(*o.rent));
            add(t, Some(*o.rent));
        }
        if cowork && num("desks") != Some(*o.desks) {
            let before = num("desks").map_or("undefined".into(), text);
            add(format!("{} desks (was {before})", text(*o.desks)), None);
        }
        let before = was.get("sub").and_then(Value::as_str);
        if before != Some(&sublet) {
            match &o.sublet {
                Some(x) if x.whole == Some(true) => {
                    let t = format!("Let whole to {} at {} a month", x.who, euros(*x.rent));
                    add(t, Some(*x.rent));
                }
                Some(x) => {
                    let (desks, rent) = (text(*x.desks), euros(*x.rent));
                    let t = format!("{} sublets {desks} desks at {rent} a month", x.who);
                    add(t, Some(*x.rent));
                }
                None => {
                    let who = before.unwrap_or("undefined").split('|').next();
                    add(format!("{} moved out", who.unwrap_or_default()), None);
                }
            }
        }
        if ask != 0.0 && num("let") != Some(ask) {
            add(
                format!("Listed for rent at {} a month", euros(ask)),
                Some(ask),
            );
        }
        if yes("loan") && o.loan.is_none() && o.own {
            add("Mortgage paid off".into(), None);
        }
        *r.flows(day, true).reno += works;
    } else {
        let bought = paid(s, "Office|Property purchase", &o.name).unwrap_or_default();
        let deposit = paid(s, "Office|Deposits", &o.name).unwrap_or_default();
        *r.flows(day, false).up += bought + deposit;
        let t = if o.own {
            let loan = o.loan.as_ref().map(|l| euros(*l.bal));
            let loan = loan.map_or(String::new(), |l| format!(", with a mortgage of {l}"));
            format!("Bought for {}{loan}", euros(*o.value))
        } else if cowork {
            let (desks, rent) = (text(*o.desks), euros(*o.rent));
            format!("Took {desks} coworking desks at {rent}/desk")
        } else {
            format!("Leased at {} a month", euros(*o.rent))
        };
        r.add(t, Some(if o.own { *o.value } else { *o.rent }), *o.since);
    }
    r.snap = snapshot(json!({
        "own": o.own,
        "cond": number(*o.cond),
        "rent": number(*o.rent),
        "desks": number(*o.desks),
        "sub": sublet,
        "let": number(ask),
        "loan": o.loan.is_some(),
    }));
    r.closed = None;
    let value = match o.own {
        true => *o.value,
        false if cowork => *o.rent * *o.desks,
        false => *o.rent,
    };
    r.value(day, value, first);
}

/// A home you let: bought for that, or an old home you kept.
fn rental(s: &GameState, p: &Property, r: &mut PropRec, first: bool) {
    let day = s.day;
    let tenant = p.tenant.as_ref();
    let who = tenant.map_or(String::new(), |t| {
        format!("{}|{}", text(*t.rent), text(*t.since))
    });
    let owed = tenant.map_or(0.0, |t| *t.arrears);
    if let Some(was) = r.snap.take() {
        let cf = r.flows(day, true);
        if first {
            let m = month(s, p);
            *cf.inc += m.rent;
            *cf.run += m.costs + m.pay + m.tax;
        }
        let owed_before = was.get("arr").and_then(Value::as_f64).unwrap_or_default();
        if was.get("ten").and_then(Value::as_str) != Some(&who) {
            match tenant {
                Some(t) => {
                    let line = format!("New tenant at {} a month", euros(*t.rent));
                    r.add(line, Some(*t.rent), *day);
                }
                None if owed_before > 0.0 => r.add("Eviction went through".into(), None, *day),
                None => r.add("Tenant moved out".into(), None, *day),
            }
        }
        if owed > 0.0 && owed_before == 0.0 {
            r.add("Tenant stopped paying".into(), None, *day);
        }
        if was.get("loan").and_then(Value::as_bool) == Some(true) && p.loan.is_none() {
            r.add("Mortgage paid off".into(), None, *day);
        }
    } else {
        *r.flows(day, false).up += paid_by_you(s, "Bought", &label(p));
        let (t, v) = if *p.paid == 0.0 {
            let t = format!("Kept as a rental (worth {})", euros(*p.value));
            (t, *p.value)
        } else {
            let loan = p.loan.as_ref().map(|l| euros(*l.bal));
            let loan = loan.map_or(String::new(), |l| format!(", mortgage {l}"));
            (format!("Bought for {}{loan}", euros(*p.paid)), *p.paid)
        };
        r.add(t, Some(v), *p.since);
    }
    r.snap = snapshot(json!({ "ten": who, "arr": number(owed), "loan": p.loan.is_some() }));
    r.closed = None;
    r.value(day, *p.value, first);
}

/// Where you live. Returns its id.
fn home(s: &mut GameState, first: bool) -> String {
    let h = s.home.clone();
    let id = format!("h:{}:{}", h.id, text(*h.since));
    let what = home_kind(&h.id).unwrap_or("Home");
    let whose = if h.own { "Your home" } else { "Rented home" };
    let area = h.area.as_ref().filter(|a| !a.is_empty());
    let area = area.map_or(String::new(), |a| format!(" in {a}"));
    let name = format!("{whose}: {what}{area}");
    let mut r = take(s, &id, "home", h.city.as_ref(), &name);
    if let Some(was) = &r.snap {
        let had = was.get("loan").and_then(Value::as_bool) == Some(true);
        if had && h.loan.is_none() && h.own {
            r.add("Mortgage paid off".into(), None, *s.day);
        }
    } else if h.own {
        let loan = h.loan.as_ref().map(|l| euros(*l.bal));
        let loan = loan.map_or(String::new(), |l| format!(", mortgage {l}"));
        let t = format!("Bought for {}{loan}", euros(*h.value));
        r.add(t, Some(*h.value), *h.since);
    } else {
        r.add("Moved in (renting)".into(), None, *h.since);
    }
    r.snap = snapshot(json!({ "loan": h.loan.is_some() }));
    r.closed = None;
    if h.own {
        r.value(s.day, *h.value, first);
    }
    put(s, id.clone(), r);
    id
}

/// Gone since yesterday: sold, the lease ended, or you moved out.
fn gone(s: &mut GameState, seen: &HashSet<String>) {
    let day = s.day;
    let mut all = s.prop_hist.take().unwrap_or_default();
    let left = |r: &&mut PropRec| !seen.contains(&r.id) && r.closed.is_none();
    for r in all.values_mut().filter(left) {
        let name = r.name.split(',').next().unwrap_or_default().to_owned();
        let office = r.kind == "office";
        let sold = office.then(|| paid(s, "Office|Property sale", &name));
        let sold = sold.flatten();
        let back = match r.kind.as_str() {
            "office" => {
                let deposit = paid(s, "Office|Deposits returned", &name);
                sold.unwrap_or_default() + deposit.unwrap_or_default()
            }
            "rental" => paid_by_you(s, "Sold", &r.name),
            _ => 0.0,
        };
        if let Some(cf) = &mut r.cf {
            *cf.back += back;
        }
        let owned = r.snap.as_ref().and_then(|x| x.get("own")?.as_bool());
        let t = match r.kind.as_str() {
            "home" => "Moved out".into(),
            "rental" => "Sold".into(),
            _ if owned == Some(true) => match sold.filter(|v| *v != 0.0) {
                Some(v) => format!("Sold ({} to you after 5% fees and the mortgage)", euros(v)),
                None => "Sold".into(),
            },
            _ => "Gave it up".into(),
        };
        r.add(t, sold, *day);
        r.closed = Some(day);
    }
    s.prop_hist = Some(all);
}
