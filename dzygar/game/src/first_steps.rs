//! The first-hour guide: six goals every new player meets, read from the game itself, so older saves have them too.
use serde::Serialize;

use crate::feed::msg;
use crate::own_life::too_young;
use crate::state::{FeedMessage, GameState};

#[derive(Serialize)]
struct Goal {
    id: &'static str,
    #[serde(skip)]
    done: bool,
    title: FeedMessage,
    detail: FeedMessage,
    button: FeedMessage,
    screen: &'static str,
    tab: Option<&'static str>,
}
#[derive(Serialize)]
pub struct FirstSteps {
    total: usize,
    completed: usize,
    /// the first one that isn't done or skipped
    next: Option<Goal>,
    hidden: bool,
}
fn is(key: &str) -> FeedMessage {
    msg(key, &[])
}
fn goals(s: &GameState) -> [Goal; 6] {
    let me = s.founder().map(|i| &s.people[i]);
    let pc = me.is_some_and(|p| p.gear.pc != "nopc");
    let active = !s.contracts.is_empty();
    let form = s.company.as_ref().map(|c| c.form.as_str());
    let sole = form.is_none_or(|f| f == "sole");
    let paperwork = sole || !s.bank;
    let past = || s.past_cos.iter().flatten();
    let gear = if form.is_some() { "company" } else { "life" };
    let pick = |a: bool, x, y| if a { x } else { y };
    [
        Goal {
            id: "computer",
            done: pc,
            title: is("Get a computer"),
            detail: is(
                "A used computer lets you start working while keeping more savings for living costs.",
            ),
            button: is("Browse equipment"),
            screen: gear,
            tab: Some("gear"),
        },
        Goal {
            id: "learn",
            done: me.is_some_and(|p| p.sk.iter().any(|x| **x >= 1.0)),
            title: is("Earn your first skill point"),
            detail: is(pick(
                pc,
                "Let time run on workdays. Between jobs you study on your own. Check your skills on your team card.",
                "Get a computer first so you can practice between jobs.",
            )),
            button: is(pick(pc, "View skills", "Browse equipment")),
            screen: pick(pc, "team", gear),
            tab: Some(pick(pc, "people", "gear")),
        },
        Goal {
            id: "gig",
            done: *s.gigs_done > 0.0 || past().any(|c| c.gigs_done.is_some_and(|n| *n > 0.0)),
            title: is("Deliver your first gig"),
            detail: is(pick(
                active,
                "Watch the deadline and let your team finish the work. Delivery counts even before payment arrives.",
                "Look for a small job that matches your skills. Check the deadline before accepting.",
            )),
            button: is(pick(active, "Track delivery", "Browse offers")),
            screen: "work",
            tab: Some(pick(active, "active", "offers")),
        },
        Goal {
            id: "register",
            done: form.is_some() || past().next().is_some(),
            title: is("Register your business"),
            detail: is(if s.incorp.is_some() {
                "Finish the remaining paperwork to complete registration."
            } else if too_young(s, "lease", s.home_country()).is_some() {
                "You're under 18: register as a sole trader now (with your parents' consent); a limited company waits until you come of age."
            } else {
                "Compare setup costs and monthly expenses. Choose a limited company if you plan to hire."
            }),
            button: is("Open paperwork"),
            screen: "company",
            tab: Some("paper"),
        },
        Goal {
            id: "product",
            done: !s.products.is_empty()
                || s.retired.iter().flatten().next().is_some()
                || past().any(|c| *c.products > 0.0),
            title: is("Start your first product"),
            detail: is(
                "Pick one essential feature, choose a technology stack and a business model, then start development.",
            ),
            button: is("Design a product"),
            screen: "products",
            tab: None,
        },
        Goal {
            id: "hire",
            done: s.people.iter().any(|p| p.founder != Some(true))
                || s.exits.iter().flatten().next().is_some(),
            title: is("Make your first hire"),
            detail: is(if sole {
                "Register or convert to a limited company before hiring."
            } else if paperwork {
                "Open a business bank account before posting a job."
            } else {
                "Post a job, review applicants and hire someone. Choose remote work if you have no spare desks."
            }),
            button: is(pick(paperwork, "Open paperwork", "Open hiring")),
            screen: pick(paperwork, "company", "team"),
            tab: Some(pick(paperwork, "paper", "hiring")),
        },
    ]
}
pub fn first_steps(s: &GameState) -> FirstSteps {
    let all = goals(s);
    let skipped = |id: &str| {
        let mut skipped = s.guide.iter().flat_map(|g| g.skipped.iter().flatten());
        skipped.any(|x| x == id)
    };
    FirstSteps {
        total: all.len(),
        completed: all.iter().filter(|x| x.done).count(),
        next: all.into_iter().find(|x| !x.done && !skipped(x.id)),
        hidden: s.guide.as_ref().is_some_and(|g| g.hidden == Some(true)),
    }
}
