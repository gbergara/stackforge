//! Estate agencies looking for a home or an office for you (`src/engine/agents.ts`).
use crate::feed::{feed, msg};
use crate::homes;
use crate::js::round;
use crate::json::Num;
use crate::offices;
use crate::state::{Brief, BriefW, GameState, HomeListing, OfficeListing};
use crate::tables::tables;

enum Found {
    Home(HomeListing),
    Office(OfficeListing),
}
impl Found {
    fn discount(&mut self, d: f64) {
        match self {
            Self::Home(h) if h.sale => *h.f *= 1.0 - d,
            Self::Home(h) => *h.fr *= 1.0 - d * 0.6,
            Self::Office(o) => {
                *o.price = round((*o.price * (1.0 - d)) / 1_000.0) * 1_000.0;
                *o.rent = round((*o.rent * (1.0 - d * 0.6)) / 5.0) * 5.0;
            }
        }
    }
    /// Price, what it does for morale, condition and size.
    fn points(&self, s: &GameState, buying: bool) -> [f64; 4] {
        match self {
            Self::Home(h) => {
                let mor = tables().homes.get(&h.type_).map_or(0.0, |x| x.mor);
                let price = if h.sale {
                    homes::price(s, &h.type_) * *h.f
                } else {
                    s.rent_of(&h.type_) * *h.fr
                };
                let morale = mor + round((*h.cond - 60.0) / 20.0);
                [price, morale, *h.cond, *h.m2]
            }
            Self::Office(o) => {
                let price = match o.kind.as_str() {
                    _ if buying => *o.price,
                    "cowork" => *o.rent * *o.desks,
                    _ => *o.rent,
                };
                let base = if o.kind == "office" { 4.0 } else { 2.0 };
                [price, base + (*o.cond - 60.0) / 10.0, *o.cond, *o.desks]
            }
        }
    }
}
/// Multi-attribute utility (Keeney & Raiffa 1976): each measure from its worst to its best, by weight.
fn scores(all: &[[f64; 4]], w: &BriefW) -> Vec<f64> {
    let w = [*w.price, *w.morale, *w.cond, *w.size];
    let total = w.iter().fold(0.0, |a, v| a + v);
    let total = if total == 0.0 { 1.0 } else { total };
    let end = |k: usize, pick: fn(f64, f64) -> f64, from: f64| {
        all.iter().fold(from, |a, x| pick(a, x[k]))
    };
    let lo: [f64; 4] = std::array::from_fn(|k| end(k, f64::min, f64::INFINITY));
    let hi: [f64; 4] = std::array::from_fn(|k| end(k, f64::max, f64::NEG_INFINITY));
    let score = |x: &[f64; 4]| {
        let sum = (0..4).fold(0.0, |a, k| {
            let span = hi[k] - lo[k];
            let u = if span == 0.0 {
                0.5
            } else {
                (x[k] - lo[k]) / span
            };
            a + w[k] * if k == 0 { 1.0 - u } else { u }
        });
        sum / total
    };
    all.iter().map(score).collect()
}

pub fn agents(s: &mut GameState) {
    let day = *s.day;
    let Some(mut all) = s.briefs.take() else {
        return;
    };
    for b in &mut all {
        if b.done != Some(true) && day >= *b.due {
            search(s, b);
        }
    }
    if all.len() > 30 {
        all.retain(|b| b.done != Some(true) || day < *b.until || day - *b.at < 365.0);
        let extra = all.len().saturating_sub(30);
        all.drain(..extra);
    }
    s.briefs = Some(all);
}
fn search(s: &mut GameState, b: &mut Brief) {
    let t = tables();
    let Some(a) = t.agencies.iter().find(|a| a.id == b.ag) else {
        return;
    };
    let names = t.agency_names.get(&b.cc);
    let name = names.and_then(|n| n.get(&a.id)).unwrap_or(&a.name);
    let own = b.city.as_deref().filter(|c| !c.is_empty());
    let cities: Vec<&str> = match own {
        Some(c) => vec![c],
        None => {
            let there = t.cities.rows.iter().filter(|c| c.cc == b.cc);
            there.map(|c| c.id.as_str()).collect()
        }
    };
    let (home, buying) = (b.kind == "home", b.deal == "buy");
    let mut seen: Vec<Found> = Vec::new();
    for _ in 0..a.pool * 3 {
        if seen.len() >= a.pool {
            break;
        }
        let Some(c) = s.rng().pick(&cities).copied() else {
            break;
        };
        let mut l = if home {
            let mut h = homes::listing(s, Some(c));
            if h.sale != buying {
                let sold = t.homes.get(&h.type_).is_some_and(|x| x.buy);
                if buying && !sold {
                    continue;
                }
                h.sale = buying;
            }
            Found::Home(h)
        } else {
            let o = offices::listing(s, Some(c), buying.then_some("office"));
            if buying && *o.price == 0.0 {
                continue;
            }
            Found::Office(o)
        };
        // off the market: the agency knows the owner
        if s.rng().chance(a.off) {
            let d = round(s.rng().range(0.06, 0.18) * 100.0) / 100.0;
            l.discount(d);
            match &mut l {
                Found::Home(h) => h.hot = Some(Num(d)),
                Found::Office(o) => o.hot = Some(Num(d)),
            }
        }
        seen.push(l);
    }
    let screened = seen.len() as f64;
    let set = |v: Option<Num>| v.map(|v| v.0).filter(|v| *v != 0.0);
    let (most, size, cond) = (set(b.max), set(b.min_size), set(b.min_cond));
    let mut good: Vec<([f64; 4], Found)> = Vec::new();
    for l in seen {
        let x = l.points(s, buying);
        let fits = most.is_none_or(|m| x[0] <= m)
            && size.is_none_or(|m| x[3] >= m)
            && cond.is_none_or(|m| x[2] >= m);
        if fits {
            good.push((x, l));
        }
    }
    let n = good.len() as f64;
    let points: Vec<[f64; 4]> = good.iter().map(|g| g.0).collect();
    let error = 0.3 * (1.0 - a.skill);
    let guess = |u: f64| u + s.rng().gauss(0.0, error);
    let guesses: Vec<f64> = scores(&points, &b.w).into_iter().map(guess).collect();
    let mut ranked: Vec<(f64, Found)> = guesses
        .into_iter()
        .zip(good.into_iter().map(|g| g.1))
        .collect();
    ranked.sort_by(|a, b| b.0.total_cmp(&a.0));
    ranked.truncate(3);
    let mut found = Vec::new();
    let (until, day) = (Num(*s.day + 30.0), Some(s.day));
    for (_, mut l) in ranked {
        if a.neg != 0.0 {
            let d = a.neg * s.rng().range(0.5, 1.5);
            l.discount(d);
        }
        let (via, brief) = (Some(a.id.clone()), Some(b.id.clone()));
        match l {
            Found::Home(h) => {
                found.push(h.id.clone());
                s.home_market.get_or_insert_default().push(HomeListing {
                    via,
                    brief,
                    expires: until,
                    since: day,
                    ..h
                });
            }
            Found::Office(o) => {
                found.push(o.id.clone());
                s.office_market.push(OfficeListing {
                    via,
                    brief,
                    expires: until,
                    since: day,
                    ..o
                });
            }
        }
    }
    let place = match own.and_then(|c| t.cities.get(c)) {
        Some(c) => c.l.as_str(),
        None => t.country_name(&b.cc),
    };
    let kept = found.len() as f64;
    b.done = Some(true);
    b.found = Some(found);
    let head = if kept > 0.0 {
        let noun = if kept == 1.0 { "match" } else { "matches" };
        msg(
            "{{name}} found {{length}} {{v2}} in {{where}}",
            &[
                ("name", name.as_str().into()),
                ("length", kept.into()),
                ("v2", noun.into()),
                ("where", place.into()),
            ],
        )
    } else {
        msg(
            "{{name}} found nothing in {{where}}",
            &[("name", name.as_str().into()), ("where", place.into())],
        )
    };
    let body = if kept > 0.0 {
        let list = if home {
            "Personal → Home → Market"
        } else {
            "Company → Offices → Market"
        };
        msg(
            "They screened {{length}} places; {{v1}} met your limits. The shortlist is in {{v2}} for 30 days, marked with their name.",
            &[
                ("length", screened.into()),
                ("v1", n.into()),
                ("v2", msg(list, &[]).into()),
            ],
        )
    } else {
        msg(
            "They screened {{length}} places and none met your limits ({{v1}} of {{v2}}). Loosen the budget, size or condition, and try again.",
            &[
                ("length", screened.into()),
                ("v1", n.into()),
                ("v2", screened.into()),
            ],
        )
    };
    let kind = if kept > 0.0 { "good" } else { "" };
    feed(s, kind, head, body, None, None);
}
