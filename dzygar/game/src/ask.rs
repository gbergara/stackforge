//! What the screens ask about the game: answers for them to show, worked out by the same rules that play it. Asking
//! changes nothing. The other side is `src/engine/ask.ts`.
use std::collections::HashMap;

use serde::{Deserialize, Serialize};

use crate::advisor::Report;
use crate::founders::Offices;
use crate::funding::funding;
use crate::json::Num;
use crate::living::Place;
use crate::permits::{self, Worker};
use crate::products::fit;
use crate::ranking::{rank_at, year_month};
use crate::state::{GameState, Okr, ProductStack};
use crate::{
    account_page, alerts, banks, books_page, budget, careers, client_page, clients, collections,
    companies, country_page, cuts, employment_page, equipment_page, events, exec, first_steps,
    forecast, goals, group_page, hiring, homes_page, hosting, job_market, layoffs, league,
    life_page, ma_history, market_page, meeting, movers, my_job, office_page, offices, orgs,
    payreview, people_page, plans, premises, privacy, private_accounts, product_advice,
    product_page, pulse, quarter, registration_page, reliability, relocation, research, role_page,
    seats, severance, showtime, stocks, strategist, strategy, suits, tax_returns, team_page,
    turnover, vacations, visits,
};

#[derive(Deserialize)]
#[serde(tag = "q", rename_all = "camelCase")]
enum Question {
    /// what to charge for every product, and who says so
    Pricing,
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
    Night {
        id: String,
    },
    /// the all-hands you could hold live, and the promises made at the last ones
    Meeting,
    Promises,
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
    /// who holds the executive seats, and what they are called
    Chiefs,
    /// the months promotions are decided in, and the next of them
    Rounds,
    /// what each role can do, and at what pace
    RoleMap,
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
    /// everyone's pay against the market
    Pay,
    /// the raises a budget suggests, with your changes; and what one raise makes of a salary
    Raises {
        budget: Num,
        edits: HashMap<String, Num>,
    },
    Raise {
        id: String,
        pct: Num,
    },
    /// what a job pays in every country, with the history since a day for some
    Markets {
        role: String,
        level: Num,
        from: Num,
        shown: Vec<String>,
    },
    HireCosts {
        role: String,
        level: Num,
    },
    /// what a job post would pay, and the skill it asks for
    Terms(job_market::Draft),
    /// whether you can hire, and who does it
    Hiring,
    /// what someone who applied or wrote to you would say
    Candidate {
        id: String,
        mode: String,
        salary: Option<Num>,
    },
    /// what each role earns against a back-end developer in a year
    RolePays {
        year: Num,
    },
    /// what someone's job paid on some days, at a level
    PastPay {
        id: String,
        at: Vec<(Num, Num)>,
    },
    /// pay in a country against Spain in 2024
    PayLevel {
        cc: String,
    },
    /// pay in a city against yours
    CityPay {
        city: String,
    },
    /// the offices someone could move to, an offer to do it, and moving a whole office
    Moves {
        id: String,
    },
    MoveOffer {
        id: String,
        office: String,
        salary: Option<Num>,
    },
    MoveAll {
        from: String,
        to: String,
    },
    /// client work: offers, jobs and the rules for new ones; a job for a team with a part of its time; more days for one
    ClientWork,
    JobQuote {
        id: String,
        team: String,
        share: Num,
    },
    MoreTime {
        id: String,
        days: Num,
    },
    /// who could work on a product's move to another technology
    Movers {
        id: String,
    },
    /// every organization: its work, how loaded its teams are and who could direct it; and the teams without a lead
    Orgs,
    /// the companies you own and those for sale
    Companies,
    /// the client teams that could become a company of their own
    SpinOuts,
    /// what letting some of a company's people go does to it
    Trim {
        id: String,
        n: Num,
    },
    /// your own day job, and your chances at the ones on the board
    MyJob,
    Chances,
    /// paid holidays by law after some years in a job
    HolidayLaw {
        cc: String,
        years: Num,
    },
    /// the public holidays of a country in a year
    Holidays {
        cc: String,
        year: Num,
    },
    /// the ways to a work permit open in a year to someone from another country
    PermitRoutes {
        cc: String,
        role: String,
        salary: Num,
        dest: String,
        year: Num,
    },
    /// the day some working days end, where the company is
    Due {
        days: Num,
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
    /// the offices: desks, costs, letting and the ones on the market; what those for sale cost with a mortgage;
    /// and the weeks a tenant takes at a rent
    Offices,
    ToBuy {
        down: Num,
        years: Num,
    },
    LetWait {
        id: String,
        ask: Num,
    },
    /// office prices in every city
    CityPrices,
    /// what a home you let is worth, or your own
    HomeWorth {
        id: Option<String>,
    },
    /// how everyone is employed, your companies abroad and the ones that employ people for you
    Employment,
    /// a month's running costs, what the company owns, its tax and why the last months went as they did
    Books,
    /// what running and selling a product costs, in some year and for some yearly sales
    Hosting {
        product: hosting::Sold,
        year: Option<Num>,
        annual: Option<Num>,
    },
    /// everyone's equipment, what's in the shop does, and what new people get
    Equipment,
    /// every product: its rating, price, market and technology
    Products,
    /// every market open today, and how the big ones may grow, as your marketer sees them
    Openings,
    Outlook {
        cat: String,
    },
    /// the wave a product built on this would ride
    Era {
        stack: ProductStack,
    },
    /// the stack your engineers would pick for a kind of product
    StackFor {
        cat: String,
        team: Option<String>,
    },
    /// what can be studied, and who studies
    Research,
    /// the stock markets, and the company's shares
    Stocks,
    /// chasing overdue invoices
    Collecting,
    /// who could file your tax returns
    Accountants,
    /// where and how to register a company, and what working without one has built up
    Registering,
    /// who left, why, and who still has to be replaced
    Leavers,
    /// the chance each former employee would come back
    Returns,
    /// what a lawsuit has cost
    Lawsuit {
        id: String,
    },
    /// your private life: money, homes, mortgages, the car and your family; and what you'd leave behind
    Life,
    Legacy,
    /// the estate agencies in a country: what they charge, and why one can't search in a city
    Agencies {
        cc: String,
        city: Option<String>,
    },
    /// homes on the market, paid with a mortgage of some years and a part down
    HomeMarket {
        years: Num,
        down: Num,
    },
    /// your banks and the company's; and what sending money from one account to another costs
    Banking,
    TransferCost {
        from: String,
        to: String,
        amount: Num,
    },
    /// what a year's pay loses to taxes, where you live or somewhere else, this year or another
    Taxes {
        gross: Num,
        cc: Option<String>,
        year: Option<Num>,
    },
    /// the day a country joins the EU in this game, for the tests
    Accession {
        cc: String,
    },
    /// every country in a table; all about one, and the years behind it
    Countries,
    Country {
        cc: String,
    },
    CountryHistory {
        cc: String,
    },
    /// the events the company could hold, or one of its teams
    Events {
        team: Option<String>,
    },
    /// employing people in a country
    Abroad {
        cc: String,
    },
    /// the ways to take someone on, for where they live and how they'd work
    Ways {
        cc: String,
        mode: String,
        salary: Num,
        office: Option<String>,
    },
    /// all of it, for the tests
    Everything,
    // What the chiefs would say, for the tests and the bots (`src/testPlay.ts`); the game shows it once a meeting is held.
    /// the focus the CEO would set
    Strategy,
    /// the goals they would bring; a focus is the kind of goal it asks for
    Proposals {
        focus: Option<String>,
    },
    /// what a product's features are worth to users: 0, 1 or 2
    Fits {
        id: String,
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
        Question::Meeting => json(&meeting::plan(s)),
        Question::Promises => json(&meeting::list(s)),
        Question::Night { id } => json(&showtime::plan(s, &id)),
        Question::Launch { id } => json(&product_advice::launch(s, &id)),
        Question::Market { id } => json(&product_advice::reading(&mut s.clone(), &id)),
        Question::NextHire { id } => json(&product_advice::next_hire(&mut s.clone(), &id)),
        Question::Seats => json(&seats::seats(&mut s.clone())),
        Question::Chiefs => json(&seats::chiefs(s)),
        Question::Rounds => json(&careers::rounds(s)),
        Question::RoleMap => json(&role_page::page(s.year())),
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
        Question::Pay => json(&job_market::pay(s)),
        Question::Raises { budget, edits } => json(&payreview::plan(s, *budget, &edits)),
        Question::Raise { id, pct } => json(&payreview::raise_to(s, &id, *pct)),
        Question::Markets {
            role,
            level,
            from,
            shown,
        } => json(&job_market::markets(s, &role, *level, *from, &shown)),
        Question::HireCosts { role, level } => json(&job_market::hire_costs(s, &role, *level)),
        Question::Terms(draft) => json(&job_market::terms(s, draft)),
        Question::Hiring => json(&job_market::hiring(s)),
        Question::Candidate { id, mode, salary } => {
            json(&hiring::answer(s, &id, &mode, salary.map(|v| *v)))
        }
        Question::RolePays { year } => json(&job_market::role_pays(*year)),
        Question::PastPay { id, at } => json(&job_market::past_pay(s, &id, &at)),
        Question::PayLevel { cc } => json(&s.pay_level(Place::Country(&cc))),
        Question::CityPay { city } => json(&job_market::city_pay(s, &city)),
        Question::Moves { id } => json(&relocation::moves(s, &id)),
        Question::MoveOffer { id, office, salary } => {
            json(&relocation::move_offer(s, &id, &office, salary.map(|v| *v)))
        }
        Question::MoveAll { from, to } => json(&relocation::move_all(s, &from, &to)),
        Question::MyJob => json(&my_job::my_job(s)),
        Question::Chances => json(&my_job::chances(s)),
        Question::HolidayLaw { cc, years } => json(&vacations::by_law(&cc, s.year(), *years)),
        Question::Holidays { cc, year } => json(&my_job::holidays(&cc, year)),
        Question::PermitRoutes {
            cc,
            role,
            salary,
            dest,
            year,
        } => {
            let who = Worker {
                cc: &cc,
                role: &role,
                salary: *salary,
                tenure: 0.0,
            };
            json(&permits::routes(s, &who, &dest, *year))
        }
        Question::Due { days } => {
            json(&(*s.day + clients::calendar_days(s, *days, s.head_country())))
        }
        Question::Severance { cc, salary, years } => {
            json(&severance::by_law(s, &cc, *salary, *years, false))
        }
        Question::Asking { id } => json(&offices::asking(s, &id)),
        Question::Deals => json(&ma_history::deals(s)),
        Question::ClientWork => json(&client_page::page(&mut s.clone())),
        Question::JobQuote { id, team, share } => {
            json(&client_page::quote(&mut s.clone(), &id, &team, *share))
        }
        Question::MoreTime { id, days } => json(&client_page::more_time(s, &id, *days)),
        Question::Movers { id } => json(&movers::movers(&mut s.clone(), &id)),
        Question::Orgs => json(&orgs::page(s)),
        Question::Companies => json(&group_page::companies(&mut s.clone())),
        Question::SpinOuts => json(&companies::spin_outs(s)),
        Question::Trim { id, n } => {
            let x = s.subs.iter().flatten().find(|x| x.id == id);
            json(&x.map(|x| companies::trim_plan(s, x, *n)))
        }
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
        Question::Offices => json(&office_page::page(s)),
        Question::ToBuy { down, years } => json(&office_page::to_buy(s, *down, *years)),
        Question::LetWait { id, ask } => json(&office_page::weeks(s, &id, *ask)),
        Question::CityPrices => json(&office_page::city_prices(s)),
        Question::HomeWorth { id } => json(&office_page::home_worth(s, id.as_deref())),
        Question::Employment => json(&employment_page::page(s)),
        Question::Books => json(&books_page::page(s)),
        Question::Hosting {
            product,
            year,
            annual,
        } => json(&hosting::costs(
            s,
            product,
            year.map(|y| *y),
            annual.map(|v| *v),
        )),
        Question::Equipment => json(&equipment_page::page(s)),
        Question::Products => json(&product_page::products(s)),
        Question::Pricing => json(&crate::pricing::pricing(s)),
        Question::Openings => json(&market_page::page(s)),
        Question::Outlook { cat } => json(&market_page::outlook(s, &cat)),
        Question::Era { stack } => json(&crate::market::era(s, &stack)),
        Question::StackFor { cat, team } => json(&market_page::stack_for(s, &cat, team.as_deref())),
        Question::Research => json(&research::page(s)),
        Question::Stocks => json(&stocks::page(s)),
        Question::Collecting => json(&collections::page(s)),
        Question::Accountants => json(&tax_returns::page(s)),
        Question::Registering => json(&registration_page::page(s)),
        Question::Leavers => json(&turnover::page(s)),
        Question::Returns => json(&visits::returns(s)),
        Question::Lawsuit { id } => json(&suits::bill(s, &id)),
        Question::Life => json(&life_page::page(s)),
        Question::Agencies { cc, city } => json(&premises::there(s, &cc, city.as_deref())),
        Question::Legacy => json(&life_page::legacy(s)),
        Question::HomeMarket { years, down } => json(&homes_page::page(s, *years, *down)),
        Question::Banking => json(&account_page::page(s)),
        Question::TransferCost { from, to, amount } => {
            json(&private_accounts::cost(s, &from, &to, *amount))
        }
        Question::Taxes { gross, cc, year } => json(&life_page::taxes(
            cc.as_deref().unwrap_or_else(|| s.home_country()),
            year.map_or_else(|| s.year(), |y| *y),
            *gross,
        )),
        Question::Accession { cc } => json(&permits::accession(s, &cc)),
        Question::Countries => json(&country_page::rows(s)),
        Question::Country { cc } => json(&country_page::facts(s, &cc)),
        Question::CountryHistory { cc } => json(&country_page::history(s, &cc)),
        Question::Events { team } => json(&events::page(s, team.as_deref())),
        Question::Abroad { cc } => json(&employment_page::abroad(s, &cc)),
        Question::Ways {
            cc,
            mode,
            salary,
            office,
        } => json(&employment_page::ways(
            s,
            &cc,
            &mode,
            *salary,
            office.as_deref(),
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
        Question::Fits { id } => {
            let p = s.products.iter().find(|p| p.id == id);
            let fits = |p: &crate::state::Product| -> Vec<f64> {
                p.features.iter().map(|f| fit(p, f)).collect()
            };
            json(&p.map(fits))
        }
        Question::Steps { goal } => json(&plans::plan_for(&mut s.clone(), &goal)),
        Question::Goal { goal } => json(&exec::goal_now(&mut s.clone(), &goal)),
    }
}
