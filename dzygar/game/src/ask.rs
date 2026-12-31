//! What the screens ask about the game: answers for them to show, worked out by the same rules that play it. Asking
//! changes nothing. The other side is `src/engine/ask.ts`.
use serde::{Deserialize, Serialize};

use crate::advisor::Report;
use crate::founders::Offices;
use crate::funding::funding;
use crate::json::Num;
use crate::ranking::{rank_at, year_month};
use crate::state::{GameState, Okr};
use crate::{
    alerts, banks, budget, cuts, exec, first_steps, forecast, goals, hiring, layoffs, league,
    ma_history, offices, people_page, plans, privacy, product_advice, pulse, quarter, reliability,
    seats, severance, strategist, strategy, team_page,
};

#[derive(Deserialize)]
#[serde(tag = "q", rename_all = "camelCase")]
enum Question {
    /// investors: the next round, its odds and the advice on it
    Funding,
    /// how reliable and how safe every product is
    Reliability,
    /// the data protection law of the day
    Privacy,
    /// how the quarter's goals and their steps are going
    Goals,
    /// what the quarterly meeting starts from
    Agenda,
    /// what needs you now
    Alerts,
    /// a product: whether to launch it, why users come and go, and who to hire for it
    Launch {
        id: String,
    },
    Market {
        id: String,
    },
    NextHire {
        id: String,
    },
    /// every team: its lead, who it is missing and what it asks for
    Teams,
    /// the executive seats and the directors at work
    Seats,
    /// the first-hour guide
    FirstSteps,
    /// the company's good news of the last days
    News {
        days: Num,
    },
    /// the money at a glance: this month, how long it lasts, sales and who looks after it
    Money,
    /// the money ahead, for some months
    Forecast {
        months: Num,
    },
    /// the yearly budget, line by line
    Budget,
    /// your credit, who lends, and who you owe
    Lending,
    /// what a loan would cost
    LoanQuote {
        id: String,
        amount: Num,
        months: Num,
    },
    /// the world's software companies and your place among them
    League,
    /// the place in the world of a yearly revenue
    RankAt {
        revenue: Num,
    },
    /// the countries where a rival has offices
    RivalOffices {
        id: String,
    },
    /// the names of every quarter so far
    Quarters,
    /// a quarter's all-hands page
    AllHands {
        quarter: String,
    },
    /// everyone at the company: what they are doing, their risk of leaving and how they compare
    Staff,
    /// all about one person
    Person {
        id: String,
    },
    /// the chance someone takes a promotion at a pay
    OfferOdds {
        id: String,
        salary: Num,
    },
    /// who may leave, why, and what would help
    Care,
    /// who does the most work
    Stars,
    /// what People, Finance and Legal can take on
    BackOffice,
    /// what each way of working does to people
    Paces,
    /// the thirteen skills of an applicant
    ApplicantSkills {
        role: String,
        sk: [Num; 4],
        lead: Num,
    },
    /// reliability, security and database skills of a role on a first day, for a level and its four skills
    Starts {
        role: String,
        level: Num,
        sk: [Num; 4],
    },
    /// whether to talk about staff cuts, and the plan for some people or the one it suggests
    CutsDue,
    CutPlan {
        ids: Option<Vec<String>>,
        care: bool,
    },
    /// what the law of a country asks for when someone goes
    Severance {
        cc: String,
        salary: Num,
        years: Num,
    },
    /// the rent finance would ask for an office
    Asking {
        id: String,
    },
    /// every company bought, merged, sold or closed
    Deals,
    /// the team someone hired for a role would join
    TeamFor {
        role: String,
        product: Option<String>,
        #[serde(default)]
        clients: bool,
    },
    /// savings that cost nobody their job
    Cuts,
    /// what holds the company back, as far as your advisor sees
    Advisor,
    /// all of it, for the tests
    Everything,
    // What the chiefs would say, for the tests and the bots (`src/testPlay.ts`); the game shows it once a meeting is held.
    /// the focus the CEO would set
    Strategy,
    /// the goals they would bring; a focus is the kind of goal it asks for
    Proposals {
        focus: Option<String>,
    },
    /// the steps to a goal
    Steps {
        goal: Box<Okr>,
    },
    /// how any goal and its steps are going
    Goal {
        goal: Box<Okr>,
    },
}

fn json(x: &impl Serialize) -> Result<Vec<u8>, &'static str> {
    serde_json::to_vec(x).map_err(|_| "game.badAnswer")
}
/// The answer to a question, both in JSON.
pub fn answer(s: &GameState, question: &[u8]) -> Result<Vec<u8>, &'static str> {
    // some answers work with a copy: the rules keep notes in the game while they think
    match serde_json::from_slice(question).map_err(|_| "game.badQuestion")? {
        Question::Funding => json(&funding(s)),
        Question::Reliability => json(&reliability::reports(s)),
        Question::Privacy => json(&privacy::shown(s)),
        Question::Goals => json(&exec::progress_now(&mut s.clone())),
        Question::Agenda => json(&exec::agenda(&mut s.clone())),
        Question::Alerts => json(&alerts::alerts(s)),
        Question::Launch { id } => json(&product_advice::launch(s, &id)),
        Question::Market { id } => json(&product_advice::reading(&mut s.clone(), &id)),
        Question::NextHire { id } => json(&product_advice::next_hire(&mut s.clone(), &id)),
        Question::Seats => json(&seats::seats(&mut s.clone())),
        Question::FirstSteps => json(&first_steps::first_steps(s)),
        Question::News { days } => json(&pulse::news(s, *days)),
        Question::Money => json(&forecast::money(s)),
        Question::Forecast { months } => json(&forecast::forecast(s, *months as usize)),
        Question::Budget => json(&budget::page(s)),
        Question::Lending => json(&banks::lending(s)),
        Question::LoanQuote { id, amount, months } => json(&banks::quote(s, &id, *amount, *months)),
        Question::League => json(&league::league(s)),
        Question::RankAt { revenue } => json(&rank_at(year_month(s), *revenue)),
        Question::RivalOffices { id } => {
            let rival = s.rivals.iter().flatten().find(|x| x.id == id);
            let mut all = Offices::new(s.year());
            json(&rival.map(|x| league::rival_offices(s, x, &mut all)))
        }
        Question::Quarters => json(&quarter::quarters(s)),
        Question::AllHands { quarter } => json(&quarter::page(&mut s.clone(), &quarter)),
        Question::Staff => json(&people_page::staff(s)),
        Question::Person { id } => json(&people_page::card(s, &id)),
        Question::OfferOdds { id, salary } => json(&people_page::offer_odds(s, &id, *salary)),
        Question::Care => json(&people_page::care(s)),
        Question::Stars => json(&people_page::stars(s)),
        Question::BackOffice => json(&people_page::back_office(s)),
        Question::Paces => json(&people_page::paces()),
        Question::ApplicantSkills { role, sk, lead } => {
            json(&hiring::first_day_skills(&role, sk, *lead))
        }
        Question::Starts { role, level, sk } => {
            json(&hiring::starts(&role, *level, *sk[0], *sk[2]))
        }
        Question::CutsDue => json(&layoffs::cuts(s)),
        Question::CutPlan { ids, care } => json(&layoffs::plan(s, ids, care)),
        Question::Severance { cc, salary, years } => {
            json(&severance::by_law(s, &cc, *salary, *years, false))
        }
        Question::Asking { id } => json(&offices::asking(s, &id)),
        Question::Deals => json(&ma_history::deals(s)),
        Question::Teams => json(&team_page::teams(&mut s.clone())),
        Question::TeamFor {
            role,
            product,
            clients,
        } => json(&team_page::place_for(
            &mut s.clone(),
            &role,
            product.as_deref(),
            clients,
        )),
        Question::Cuts => json(&cuts::cost_cuts(s)),
        Question::Advisor => {
            let report = Report::new(&mut s.clone()).seen(s, None);
            json(&strategist::page(s, &report))
        }
        Question::Everything => json(&strategist::page(s, &Report::new(&mut s.clone()))),
        Question::Strategy => json(&strategy::strategy(s)),
        Question::Proposals { focus } => {
            let ours = s.exec.as_ref().and_then(|e| e.strategy.as_ref());
            let focus = focus.or_else(|| ours?.kinds.first().cloned());
            json(&goals::proposals(&mut s.clone(), focus.as_deref()))
        }
        Question::Steps { goal } => json(&plans::plan_for(&mut s.clone(), &goal)),
        Question::Goal { goal } => json(&exec::goal_now(&mut s.clone(), &goal)),
    }
}
