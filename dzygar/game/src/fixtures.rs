//! What the tests and the bots set a game up with, without playing the days that would lead to it
//! (`src/testPlay.ts`). The game itself never sends these.
use serde::Deserialize;
use serde_json::{Value as Json, json};

use crate::actions::{NewProduct, create};
use crate::feed::feed;
use crate::json::Num;
use crate::state::{FeedMessage, GameState, JobPost, Org, PendingHireA, Person};
use crate::{
    applicants, careers, closing, contracts, deals, desks, draft, hiring, homes, insolvency,
    leadership, leavers, market, notice, offers, offices, orgs, own_life, poach, registration,
    staffing, stocks, teams, vacations, world,
};

#[derive(Clone, Deserialize)]
#[serde(tag = "f", rename_all = "camelCase")]
pub enum Fixture {
    /// the company, registered on the spot
    Company {
        name: String,
        form: String,
    },
    /// a product in development
    Product {
        o: Box<NewProduct>,
    },
    /// somebody to put on the team
    Person {
        a: Box<PendingHireA>,
        role: String,
        pay: Num,
    },
    /// somebody who applies for a post
    Applicant {
        job: Box<JobPost>,
    },
    /// a client's offer
    Offer {
        project: bool,
        from: Option<String>,
    },
    /// a home and an office for sale or rent
    Home {
        city: Option<String>,
    },
    Office {
        city: Option<String>,
        kind: Option<String>,
    },
    /// the ranked companies of the world, and those for sale
    World,
    Deals,
    /// a market's first rivals
    Rivals {
        cat: String,
    },
    /// a listed company, worth this much
    Listed {
        worth: Num,
    },
    /// the company is closed by an administrator
    WindUp,
    /// a client who wants people from an outsourcing company, and how often one asks
    Request {
        sub: String,
    },
    Demand {
        sub: String,
    },
    /// a message for the player
    News(Box<News>),
    // Rules a day plays with others, on their own.
    /// decisions nobody took in time
    Expire,
    /// somebody hands in their notice; has an offer from another company
    Notice {
        id: String,
    },
    Poached {
        id: String,
    },
    /// their probation ends; they ask for a holiday
    Probation {
        id: String,
    },
    Holiday {
        id: String,
    },
    /// a new hire gets a desk
    Seat {
        p: Box<Person>,
    },
    /// your home is in another city now
    Moved,
    CorporateTax {
        year: Num,
    },
    /// managers post what their teams ask for, move people, and send posts to the right team
    TeamPosts,
    Rebalance,
    Rehome,
    /// a job is over
    Release {
        id: String,
    },
    /// a team splits its time again
    Reshare {
        team: String,
    },
    /// a director looks at the teams, and moves people
    Direct {
        org: String,
    },
    MovePeople {
        org: String,
    },
    /// what a product manager would build in a category
    Draft {
        cat: String,
    },
}

#[derive(Clone, Deserialize)]
pub struct News {
    kind: String,
    title: FeedMessage,
    text: FeedMessage,
    choices: Option<Vec<(FeedMessage, Json)>>,
    from: Option<FeedMessage>,
}

fn at(s: &GameState, id: &str) -> usize {
    let at = s.people.iter().position(|p| p.id == id);
    at.expect("somebody in the company")
}
/// An organization is out of the game while it changes it.
fn organize(s: &mut GameState, id: &str, how: fn(&mut GameState, &mut Org)) {
    let Some(mut all) = s.orgs.take() else { return };
    for o in all.iter_mut().filter(|o| o.id == id) {
        how(s, o);
    }
    s.orgs = Some(all);
}

/// Sets it up, and says what was made.
pub fn set_up(s: &mut GameState, f: Fixture) -> Json {
    match f {
        Fixture::Company { name, form } => registration::register_now(s, &name, &form),
        Fixture::Product { o } => {
            let name = o.name.clone();
            create(s, *o, &name);
            return json!(s.products.last());
        }
        Fixture::Person { a, role, pay } => return json!(hiring::person(s, &a, &role, *pay)),
        Fixture::Applicant { job } => return json!(applicants::applicant(s, &job)),
        Fixture::Offer { project, from } => {
            return json!(offers::offer(s, project, from.as_deref()));
        }
        Fixture::Home { city } => return json!(homes::listing(s, city.as_deref())),
        Fixture::Office { city, kind } => {
            return json!(offices::listing(s, city.as_deref(), kind.as_deref()));
        }
        Fixture::World => world::begin(s),
        Fixture::Deals => deals::deals(s),
        Fixture::Rivals { cat } => market::seed_rivals(s, &cat),
        Fixture::Listed { worth } => stocks::list_company(s, *worth),
        Fixture::WindUp => insolvency::wind_up(s),
        Fixture::Request { sub } => return json!(staffing::ask_for(s, &sub)),
        Fixture::Demand { sub } => return json!(staffing::demand_for(s, &sub)),
        Fixture::News(x) => feed(s, &x.kind, x.title, x.text, x.choices, x.from),
        Fixture::Expire => leavers::expire_decisions(s),
        Fixture::Notice { id } => notice::ask(s, at(s, &id)),
        Fixture::Poached { id } => return json!(poach::delegated(s, at(s, &id))),
        Fixture::Probation { id } => careers::probation_review(s, at(s, &id)),
        Fixture::Holiday { id } => return json!(vacations::asked(s, at(s, &id))),
        Fixture::Seat { mut p } => {
            desks::seat(s, &mut p, None);
            return json!(p);
        }
        Fixture::Moved => {
            own_life::after_move(s);
        }
        Fixture::CorporateTax { year } => closing::corporate_tax(s, *year),
        Fixture::TeamPosts => return json!(leadership::delegated(s)),
        Fixture::Rebalance => leadership::rebalance(s),
        Fixture::Rehome => return json!(teams::jobs_home(s)),
        Fixture::Release { id } => contracts::release(s, &id),
        Fixture::Reshare { team } => {
            if let Some(t) = s.teams.iter().position(|t| t.id == team) {
                teams::split_again(s, t);
            }
        }
        Fixture::Direct { org } => organize(s, &org, orgs::apply),
        Fixture::MovePeople { org } => organize(s, &org, orgs::move_people),
        Fixture::Draft { cat } => return json!(draft::product(s, &cat)),
    }
    Json::Null
}
