//! [#272] What each C-level seat and each organization's director does for the company right now: the lift to their
//! department's output, how many people it covers, and the numbers the seat moves.
use std::collections::BTreeMap;

use serde::Serialize;

use crate::applicants::recruiting;
use crate::budget::tier;
use crate::careers::role_label;
use crate::crew::{Leadership, department, family, is_c_level, is_founder};
use crate::exec::{coo_for, director, org_seats, step_now};
use crate::goals::{ideas_tested, least_secure, product_managers};
use crate::hr::{coverage, legal};
use crate::js::round;
use crate::leavers::first_word;
use crate::plans::at_risk;
use crate::rivals::openings;
use crate::skills::Roles;
use crate::staff::{SEATS, my_seat, seat_holder, seat_name, seat_title, top_role};
use crate::state::{GameState, Person, Product, Step};
use crate::strategy::{ceo, least_covered};

#[derive(Serialize)]
struct Fact {
    k: &'static str,
    v: f64,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Seat {
    d: &'static str,
    boost_pct: f64,
    facts: Vec<Fact>,
}
/// [#357] One organization's director at work: who they stand behind, their teams, and their part of the plan.
#[derive(Serialize)]
struct Director {
    org: String,
    name: String,
    who: Option<String>,
    /// the chief's title for that area, and whether that chief exists
    seat: &'static str,
    chief: bool,
    teams: usize,
    people: usize,
    /// steps of the plan they own or back up, still open; and done by them
    open: usize,
    done: usize,
}
#[derive(Serialize)]
pub struct Seats {
    seats: Vec<Seat>,
    directors: Vec<Director>,
    /// what each department's chief adds to its output, in %
    lifts: BTreeMap<&'static str, f64>,
}

/// To a tenth.
fn tenth(x: f64) -> f64 {
    round(x * 10.0) / 10.0
}
fn boost(s: &GameState, d: &str, chiefs: &Leadership) -> f64 {
    match d {
        "exec" => tenth((Leadership::for_company(s) - 1.0) * 100.0),
        "cso" => 0.0,
        "coo" => tenth(0.02 * seat_holder(s, d).map_or(0.0, |p| *p.lead)),
        _ => tenth((chiefs.chief(d).unwrap_or(1.0) - 1.0) * 100.0),
    }
}
fn is_manager_of(s: &GameState, p: &Product) -> bool {
    s.people.iter().any(|x| {
        let team = || s.teams.iter().find(|t| t.members.contains(&x.id));
        x.role == "pm"
            && !is_c_level(x)
            && team().is_some_and(|t| {
                let on = |a: &crate::state::Allocation| {
                    a.target.kind == "product" && a.target.id.as_ref() == Some(&p.id)
                };
                t.alloc.iter().any(on)
            })
    })
}
fn facts(s: &GameState, d: &'static str) -> Vec<Fact> {
    let hired = || s.people.iter().filter(|p| !is_founder(p));
    let of = |p: &Person| family(department(&p.role));
    let staff = match d {
        "exec" => hired().count() as f64,
        "coo" => {
            let alone = |p: &&Person| !is_c_level(p) && seat_holder(s, of(p)).is_none();
            hired().filter(alone).count() as f64
        }
        "product" => product_managers(s),
        "cso" => return Vec::new(),
        _ => {
            let theirs = |p: &&Person| !is_c_level(p) && of(p) == family(d);
            hired().filter(theirs).count() as f64
        }
    };
    let mut all = vec![("staff", staff)];
    let pct = |x: f64| round(x * 100.0);
    match d {
        "eng" => {
            let bugs = s.products.iter().fold(0.0, |a, p| a + *p.bugs);
            all.push(("openBugs", round(bugs)));
            all.push(("minCoverage", pct(least_covered(s))));
        }
        "marketing" => {
            let live = s.products.iter().filter(|p| p.stage != "dev");
            all.push(("users", round(live.map(|p| *p.users).fold(0.0, f64::max))));
            let new = |o: &crate::rivals::Opening| s.products.iter().all(|p| p.cat != o.cat.id);
            let open = openings(s).into_iter().filter(new).count();
            all.push(("openMarkets", open as f64));
        }
        "sales" => {
            let late = s.gig_hist.iter().filter(|g| *s.day - *g.day < 91.0);
            all.push(("clientRevenue", round(late.fold(0.0, |a, g| a + *g.pay))));
        }
        "finance" => all.push(("financeTier", tier(s) as f64)),
        "people" => {
            all.push(("hrCoverage", pct(coverage(s))));
            all.push(("recruitCoverage", pct(recruiting(s))));
        }
        "legal" => {
            let suits = s.suits.iter().flatten().filter(|x| x.done.is_none());
            all.push(("legalCoverage", pct(legal(s))));
            all.push(("atRiskContractors", at_risk(s).count() as f64));
            all.push(("openCases", suits.count() as f64));
        }
        "product" => {
            let alone = s.products.iter().filter(|p| !is_manager_of(s, p)).count();
            all.push(("ideasTested", ideas_tested(s)));
            all.push(("uncoveredProducts", alone as f64));
        }
        "security" => {
            all.push(("securityMaturity", least_secure(s)));
            all.push(("breaches", s.breaches.iter().flatten().count() as f64));
        }
        "coo" => {
            let now = s.exec.as_ref().map_or("", |e| &e.q);
            let w = coo_for(s, now);
            let empty = |x: &&(&str, f64)| {
                x.0 != "exec" && s.people.len() as f64 >= x.1 && seat_holder(s, x.0).is_none()
            };
            all.push(("pendingSteps", w.pending as f64));
            all.push(("doneSteps", w.done as f64));
            all.push(("emptySeats", SEATS.iter().filter(empty).count() as f64));
        }
        _ => {}
    }
    all.into_iter().map(|(k, v)| Fact { k, v }).collect()
}
fn directors(s: &mut GameState) -> Vec<Director> {
    let steps: Vec<Step> = match &s.exec {
        Some(e) if e.held => {
            let picked = e.props.iter().filter(|o| e.picked.contains(&o.id));
            picked
                .flat_map(|o| o.steps.iter().flatten().cloned())
                .collect()
        }
        _ => Vec::new(),
    };
    let steps: Vec<_> = steps.into_iter().map(|st| (step_now(s, &st), st)).collect();
    let orgs = s.orgs.iter().flatten().filter(|o| !o.teams.is_empty());
    orgs.map(|o| {
        let seats = org_seats(&o.duty);
        let who = s.people.iter().find(|p| Some(&p.id) == o.director.as_ref());
        let acts = who.filter(|p| {
            let mut all = seats.iter();
            all.any(|d| director(s, d).is_some_and(|x| x.id == p.id))
        });
        let count = |ok: &dyn Fn(&Person, &(crate::exec::StepNow, Step)) -> bool| {
            acts.map_or(0, |p| steps.iter().filter(|x| ok(p, x)).count())
        };
        let teams = s.teams.iter().filter(|t| o.teams.contains(&t.id));
        let mut people: Vec<&String> = teams.flat_map(|t| &t.members).collect();
        people.sort();
        people.dedup();
        Director {
            org: o.id.clone(),
            name: o.name.clone(),
            who: who.map(|p| p.id.clone()),
            seat: seats.first().and_then(|d| seat_name(d)).unwrap_or("CEO"),
            chief: seats.iter().any(|d| seat_holder(s, d).is_some()),
            teams: o.teams.len(),
            people: people.len(),
            open: count(&|p, (now, _)| now.waits_for(&p.id)),
            done: count(&|p, (_, st)| {
                let by = format!("{} (", first_word(&p.name));
                st.done == Some(true) && st.by.as_ref().is_some_and(|b| b.starts_with(&by))
            }),
        }
    })
    .collect()
}
pub fn seats(s: &mut GameState) -> Seats {
    let chiefs = Leadership::new(s, &Roles::default());
    let lifts = chiefs.chiefs().iter();
    let lifts = lifts.map(|&(d, v)| (d, tenth((v - 1.0) * 100.0))).collect();
    Seats {
        seats: SEATS
            .iter()
            .map(|&(d, _)| Seat {
                d,
                boost_pct: boost(s, d, &chiefs),
                facts: facts(s, d),
            })
            .collect(),
        directors: directors(s),
        lifts,
    }
}

/// The executive team: who holds each seat, and what they are called.
#[derive(Serialize)]
pub struct Chiefs {
    /// the seat you hold
    mine: Option<String>,
    /// your job title
    founder: String,
    /// a hired chief executive, and how good they are at it, out of 100
    ceo: Option<(String, f64)>,
    /// somebody hired is in it, or you hold a seat other than chief executive
    team: bool,
    holders: BTreeMap<&'static str, String>,
    /// the size from which a company usually has each
    from: BTreeMap<&'static str, f64>,
    /// seats a company of this size should have and doesn't
    missing: Vec<&'static str>,
    /// what everyone in it is called, by person
    titles: BTreeMap<String, String>,
}
/// The founder's job title: it depends on the seat they hold, and on whether somebody else runs the company.
fn founder_title(s: &GameState, p: &Person, mine: Option<&str>) -> String {
    let own = role_label(&p.role);
    let seat = mine.filter(|x| *x != "exec" && s.company.is_some());
    if top_role(&p.role) {
        p.role.to_uppercase()
    } else if let Some(seat) = seat {
        format!("Founder & {}", seat_name(seat).unwrap_or("Chair"))
    } else if s.people.iter().any(|x| x.role == "ceo") {
        match p.role == "founder" {
            true => "Founder & Chair".into(),
            false => format!("Founder & Chair · {own}"),
        }
    } else if p.role == "founder" {
        "Founder".into()
    } else {
        own.into()
    }
}
pub fn chiefs(s: &GameState) -> Chiefs {
    let mine = my_seat(s).filter(|x| !x.is_empty());
    let hired = ceo(s);
    let size = s.people.len() as f64;
    let held = |d: &str| match d {
        "exec" => hired.is_some(),
        _ => seat_holder(s, d).is_some(),
    };
    let missing = SEATS.iter().filter(|(d, from)| size >= *from && !held(d));
    let named = s.people.iter().filter(|p| is_founder(p) || is_c_level(p));
    let me = s.people.iter().find(|p| is_founder(p));
    Chiefs {
        mine: mine.map(Into::into),
        founder: me.map_or_else(|| "Founder".into(), |p| founder_title(s, p, mine)),
        ceo: hired.map(|p| (p.id.clone(), 0.6 * *p.sk[3] + 0.4 * *p.sk[2])),
        team: s.people.iter().any(is_c_level) || mine.is_some_and(|x| x != "exec"),
        holders: (SEATS.iter())
            .filter_map(|(d, _)| Some((*d, seat_holder(s, d)?.id.clone())))
            .collect(),
        from: SEATS.into(),
        missing: missing.map(|(d, _)| *d).collect(),
        titles: named
            .filter_map(|p| Some((p.id.clone(), seat_title(s, p)?)))
            .collect(),
    }
}
