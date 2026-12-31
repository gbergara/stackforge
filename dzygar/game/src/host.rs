//! The whole game on the Dzygar kernel: it owns the state, the days, the commands and the saves.
use std::sync::Mutex;

use dzygar_core::hash::CanonicalHasher;
use dzygar_core::{Calendar, GameProfile};
use dzygar_flow::{
    Cadence, Command, MergeOutcome, RejectCode, RuleSet, SimError, TickConfig, TickCtx,
};
use dzygar_wasm::{WasmGame, export_game};
use dzygar_world::CanonicalState;

use crate::actions::{Action, act};
use crate::ask;
use crate::begin::{Start, new_game};
use crate::careers::morale_and_careers;
use crate::discovery::discovery;
use crate::fatigue::fatigue;
use crate::feed::render;
use crate::fixtures::{Fixture, set_up};
use crate::home::{family, founder_seat};
use crate::learn::{learn, sync_all};
use crate::products::{launch_ready, product_day};
use crate::shown::Shown;
use crate::state::{FeedMessage, GameState};
use crate::suits::suits;
use crate::sunset::{market_view, sunset};
use crate::wages::wages;
use crate::work::work;
use crate::{
    accounts, agents, allhands, banks, board, budget, exec, jobhunt, layoffs, leadership, offices,
    orgs, personal, world,
};
use crate::{applicants, clients, collections, contracts, offers, outsourcing, staffing, visits};
use crate::{closing, insolvency, office_advice, privacy, relocation, retention, rivals, stalls};
use crate::{
    day, dayjob, payreview, permits, poach, ranking, staff, subsidiaries, unregistered, vacations,
};
use crate::{deals, employment, prop_history, property, pulse, registration, stocks, tax_returns};

const PROFILE: GameProfile = GameProfile::new(
    Calendar::new(1996, 1, 1),
    *b"SFDL",
    *b"SFSM",
    *b"SFSB",
    *b"SFPK",
    b"stackforge.packs.v1",
    b"stackforge.loc.v1",
);

pub struct World {
    pub game: GameState,
    /// what the last action answered
    said: Option<FeedMessage>,
    /// what the last fixture made
    made: serde_json::Value,
    /// what the screens have been told
    shown: Mutex<Shown>,
}
impl World {
    fn new(game: GameState) -> Self {
        Self {
            game,
            said: None,
            made: serde_json::Value::Null,
            shown: Mutex::default(),
        }
    }
}

/// What a command asks for.
#[derive(Clone)]
pub enum Order {
    Step(usize),
    Act(Box<Action>),
    SetUp(Box<Fixture>),
}

impl CanonicalState for World {
    fn write_canonical(&self, w: &mut CanonicalHasher) {
        w.write_bytes(&Rules::encode_snapshot(self));
    }
}

/// One part of a day, played on its own for a test (`src/testPlay.ts`).
type Step = fn(&mut GameState);
/// By the number the test asks for.
const STEPS: [Step; 79] = [
    sync_all,
    learn,
    fatigue,
    |s| drop(work(s)),
    |s| {
        for p in 0..s.products.len() {
            product_day(s, p);
            launch_ready(s, p);
        }
    },
    market_view,
    sunset,
    suits,
    family,
    discovery,
    wages,
    founder_seat,
    morale_and_careers,
    ranking::ending,
    payreview::pay_review,
    poach::poaching,
    staff::freelancers,
    dayjob::employment,
    dayjob::notice,
    staff::interns,
    staff::founder_title,
    |s| {
        vacations::vacations(s);
        staff::eresidency(s);
    },
    contracts::contracts,
    collections::receivables,
    clients::autopilot,
    outsourcing::outsourcing,
    visits::returning,
    visits::term_sheet,
    visits::russia,
    offers::offers,
    staffing::staffing,
    applicants::jobs,
    applicants::inbound,
    closing::fold_work,
    visits::ukraine,
    |s| {
        closing::close_month(s);
    },
    closing::economy,
    stalls::stalls,
    relocation::relocations,
    privacy::privacy,
    retention::warning,
    rivals::rivals,
    unregistered::unregistered,
    subsidiaries::subsidiaries,
    office_advice::office_advice,
    insolvency::month,
    rivals::founders,
    insolvency::day,
    closing::new_entities,
    closing::day_end,
    tax_returns::tax_returns,
    deals::deals,
    stocks::markets,
    property::offices_month,
    pulse::pulse,
    prop_history::prop_history,
    registration::registration,
    employment::employment_month,
    accounts::accrue,
    banks::bank_month,
    banks::loan_answers,
    banks::loan_payments,
    jobhunt::job_hunt,
    layoffs::layoffs,
    offices::offices,
    |s| {
        let first = s.date().is_some_and(|d| d.parts().2 == 1);
        budget::budget(s, first);
    },
    orgs::orgs,
    world::world_month,
    personal::personal_day,
    agents::agents,
    exec::latch,
    exec::week,
    exec::month,
    exec::quarter_start,
    leadership::leadership,
    permits::decided,
    board::board,
    allhands::all_hands,
    day::day,
];

pub struct Rules;

impl RuleSet for Rules {
    type World = World;
    type Shard = ();
    type Patch = ();
    type Cmd = Order;
    const PHASES: usize = 1;

    fn phase_key(_: usize) -> &'static str {
        "stackforge.day"
    }
    fn phase_cadence(_: usize) -> Cadence {
        Cadence::D
    }
    fn plan_phase(_: &World, _: usize, _: &TickCtx) -> Vec<()> {
        Vec::new()
    }
    fn eval_shard(_: &World, _: usize, (): &(), _: &TickCtx) {}
    fn merge_phase(_: &mut World, _: usize, _: Vec<()>, _: &TickCtx) -> MergeOutcome {
        MergeOutcome::default()
    }
    fn apply_command(w: &mut World, c: &Command<Order>, _: &TickCtx) -> Result<(), RejectCode> {
        match &c.action {
            Order::Step(n) => STEPS[*n](&mut w.game),
            Order::Act(a) => w.said = act(&mut w.game, (**a).clone()),
            Order::SetUp(f) => w.made = set_up(&mut w.game, (**f).clone()),
        }
        Ok(())
    }
    fn hash_due(_: &TickCtx) -> bool {
        false
    }
    fn encode_snapshot(w: &World) -> Vec<u8> {
        serde_json::to_vec(&w.game).unwrap_or_default()
    }
    fn decode_snapshot(bytes: &[u8]) -> Result<World, SimError> {
        serde_json::from_slice(bytes)
            .map(World::new)
            .map_err(|_| SimError::Unsupported("game.badSave"))
    }
}

impl WasmGame for Rules {
    /// Start message: a saved game's JSON, or 0 and what a new one starts from.
    fn start(init: &[u8]) -> Result<(World, TickConfig), &'static str> {
        let world = if let [0, new @ ..] = init {
            let new: Start = serde_json::from_slice(new).map_err(|_| "game.badStart")?;
            World::new(new_game(&new))
        } else {
            Self::decode_snapshot(init).map_err(|e| e.key())?
        };
        Ok((world, Self::config(init)?))
    }
    fn config(_: &[u8]) -> Result<TickConfig, &'static str> {
        Ok(TickConfig::new(1, 1).with_profile(PROFILE))
    }
    /// Day `u64`, then a step's `u8`, or 255 and an action in JSON, or 254 and a fixture.
    fn command(b: &[u8]) -> Result<Command<Order>, &'static str> {
        let (day, rest) = b.split_first_chunk::<8>().ok_or("game.badCommand")?;
        let order = match rest {
            [255, action @ ..] => {
                let action = serde_json::from_slice(action);
                Order::Act(Box::new(action.map_err(|_| "game.badAction")?))
            }
            [254, fixture @ ..] => {
                let fixture = serde_json::from_slice(fixture);
                Order::SetUp(Box::new(fixture.map_err(|_| "game.badFixture")?))
            }
            &[step] if usize::from(step) < STEPS.len() => Order::Step(step.into()),
            _ => return Err("game.badCommand"),
        };
        let day = u64::from_le_bytes(*day);
        // one command a tick, so its number is the tick's: the kernel drops a number it has seen
        Ok(Command::new(0, day as u32, day, order))
    }
    /// 0: the whole state as JSON. 1: what the last action answered, in English. 2: the same as a message to translate.
    /// 3 and 4: what changed in the state since it was last asked, for the screens. 5: a question of theirs (`ask.rs`).
    /// 6: what the last fixture made.
    fn query(w: &World, kind: u32, args: &[u8]) -> Result<Vec<u8>, &'static str> {
        match kind {
            0 => Ok(Self::encode_snapshot(w)),
            1 => Ok(w.said.as_ref().map(render).unwrap_or_default().into_bytes()),
            2 => serde_json::to_vec(&w.said).map_err(|_| "game.badAnswer"),
            3 => {
                let mut shown = w.shown.lock().map_err(|_| "game.badAnswer")?;
                shown.changes(&w.game).map_err(|_| "game.badAnswer")
            }
            4 => {
                let mut shown = w.shown.lock().map_err(|_| "game.badAnswer")?;
                shown.with_columns(&w.game).map_err(|_| "game.badAnswer")
            }
            5 => ask::answer(&w.game, args),
            6 => serde_json::to_vec(&w.made).map_err(|_| "game.badAnswer"),
            _ => Err("game.unknownQuery"),
        }
    }
}

export_game!(Rules);
