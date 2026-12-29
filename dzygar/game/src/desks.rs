//! Desks: how many an office has, who uses them, and where someone new sits (`src/engine/offices.ts`).
use crate::crew::is_founder;
use crate::json::Num;
use crate::state::{CareerEv, GameState, Office, Person};
use crate::tables::tables;

/// Room for rounding when comparing half desks.
pub const NEARLY: f64 = 1e-9;

/// Desks someone needs: hybrid staff share theirs.
pub fn need(mode: Option<&str>) -> f64 {
    match mode {
        Some("remote") => 0.0,
        Some("hybrid") => 0.5,
        _ => 1.0,
    }
}
pub fn room(s: &GameState, o: &Office) -> f64 {
    let let_out = o.sublet.as_ref().map_or(0.0, |x| *x.desks);
    let works = o.reno_until.is_some_and(|d| *d != 0.0 && *s.day < *d);
    ((*o.desks - let_out) * if works { 0.5 } else { 1.0 })
        .floor()
        .max(0.0)
}
/// Who belongs to an office; people without one are at the headquarters.
pub fn occupants<'a>(s: &'a GameState, o: &'a Office) -> impl Iterator<Item = &'a Person> {
    let main = s.headquarters().or(s.offices.first()).map(|h| &h.id);
    let here = move |p: &&Person| p.office.as_ref().or(main) == Some(&o.id);
    s.people.iter().filter(here)
}
pub fn used(s: &GameState, o: &Office) -> f64 {
    occupants(s, o).fold(0.0, |a, p| a + need(p.mode.as_deref()))
}
pub fn used_all(s: &GameState) -> f64 {
    s.people
        .iter()
        .fold(0.0, |a, p| a + need(p.mode.as_deref()))
}
pub fn capacity(s: &GameState) -> f64 {
    if s.offices.is_empty() {
        return 1.0;
    }
    s.offices.iter().fold(0.0, |a, o| a + room(s, o))
}

/// Countries you like to hire in, and those you don't.
pub struct Preferences {
    pub prefer: Vec<String>,
    pub avoid: Vec<String>,
}
impl Preferences {
    pub fn new(s: &GameState) -> Self {
        let own = s.hiring_prefs.as_ref();
        let list = |all: Option<&Vec<String>>| {
            let mut out: Vec<String> = Vec::new();
            for cc in all.into_iter().flatten() {
                let code = cc.len() == 2 && cc.bytes().all(|b| b.is_ascii_uppercase());
                if code && !out.contains(cc) {
                    out.push(cc.clone());
                }
            }
            out
        };
        let prefer = list(own.and_then(|x| x.prefer.as_ref()));
        let mut avoid = list(own.and_then(|x| x.avoid.as_ref()));
        avoid.retain(|cc| !prefer.contains(cc));
        Self { prefer, avoid }
    }
    pub fn any(&self) -> bool {
        !self.prefer.is_empty() || !self.avoid.is_empty()
    }
    pub fn allows(&self, cc: &str) -> bool {
        let on = |all: &[String]| all.iter().any(|x| x == cc);
        !on(&self.avoid) && (self.prefer.is_empty() || on(&self.prefer))
    }
}
/// The office for someone new: the wanted one, the main one or any, whichever has a desk.
fn seat_for<'a>(s: &'a GameState, mode: Option<&str>, want: Option<&str>) -> Option<&'a Office> {
    let fits = |o: &&&Office| room(s, o) - used(s, o) >= need(mode) - NEARLY;
    let prefs = Preferences::new(s);
    let want = want.filter(|w| !w.is_empty());
    let list: Vec<&Office> = if want.is_none() && prefs.any() {
        let allowed = |o: &&Office| prefs.allows(tables().city_country(&o.city));
        s.offices.iter().filter(allowed).collect()
    } else {
        let asked = s.offices.iter().find(|o| Some(o.id.as_str()) == want);
        asked
            .into_iter()
            .chain(s.headquarters())
            .chain(&s.offices)
            .collect()
    };
    list.iter().find(fits).or(list.first()).copied()
}
/// Gives someone who isn't on the books yet a desk; without one they work from home.
pub fn seat(s: &GameState, p: &mut Person, want: Option<&str>) {
    let note = |p: &mut Person, mode: &str, why: &str| {
        p.mode = Some(mode.into());
        p.log.get_or_insert_default().push(CareerEv {
            d: s.day,
            k: "mode".into(),
            t: format!("Now works {mode} ({why})"),
            sal: p.salary,
            was: None,
        });
    };
    let Some(o) = seat_for(s, p.mode.as_deref(), want) else {
        p.office = None;
        if !is_founder(p) && p.mode.as_deref() != Some("remote") && Preferences::new(s).any() {
            note(p, "remote", "no allowed hiring office");
        }
        return;
    };
    p.office = Some(o.id.clone());
    let free = room(s, o) - used(s, o);
    if is_founder(p) || free >= need(p.mode.as_deref()) - NEARLY {
        return;
    }
    let half = free >= 0.5 - NEARLY && p.mode.as_deref() != Some("remote");
    let mode = if half { "hybrid" } else { "remote" };
    note(p, mode, "no free desk when they joined");
}
/// Desks a post's office has free now.
pub fn free_at(s: &GameState, office: Option<&str>) -> f64 {
    let id = office.unwrap_or(&s.hq);
    let o = s.offices.iter().find(|o| o.id == id);
    let whole = |o: &&Office| o.sublet.as_ref().is_some_and(|x| x.whole == Some(true));
    o.filter(|o| !whole(o))
        .map_or(0.0, |o| room(s, o) - used(s, o))
}

/// The equipment a new hire gets, for the asset's note: pays for it too.
pub fn equip(s: &mut GameState, p: &mut Person) -> (f64, String) {
    let y = s.year();
    let all = &tables().gear.rows;
    let named = |id: &str| tables().gear(id);
    let kit = &s.kit;
    let pick = |cat: &str, own: Option<&String>| {
        let own = own.filter(|id| !id.is_empty());
        let own = own.and_then(|id| all.iter().find(|g| g.id == *id));
        if let Some(g) = own.filter(|g| g.from <= y && g.to >= y) {
            return g;
        }
        match cat {
            "desk" if y >= 2014.0 => named("bekant"),
            "desk" => named("galant"),
            "chair" => named("basic"),
            _ => {
                let now = all
                    .iter()
                    .filter(|g| g.cat == cat && g.from <= y && g.to >= y);
                let best = now.min_by(|a, b| a.price.total_cmp(&b.price));
                best.or_else(|| all.iter().find(|g| g.cat == cat))
                    .unwrap_or(&all[0])
            }
        }
    };
    let (pc, mon) = (pick("pc", kit.pc.as_ref()), pick("mon", kit.mon.as_ref()));
    let (desk, chair) = (
        pick("desk", kit.desk.as_ref()),
        pick("chair", kit.chair.as_ref()),
    );
    let per = pick("per", kit.per.as_ref());
    let n = kit.mon_n.map_or(1.0, |v| v.0);
    let g = &mut p.gear;
    (g.pc, g.mon, g.mon_n) = (pc.id.clone(), mon.id.clone(), Num(n));
    (g.desk, g.chair, g.per) = (desk.id.clone(), chair.id.clone(), Some(per.id.clone()));
    let cost = pc.price + mon.price * n + desk.price + chair.price + per.price;
    let note = format!("{} {} and desk setup for {}", pc.brand, pc.name, p.name);
    (cost, note)
}
