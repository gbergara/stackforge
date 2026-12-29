//! The whole game on the Dzygar kernel: it owns the state, the days, the commands and the saves.
use dzygar_core::hash::CanonicalHasher;
use dzygar_core::{Calendar, GameProfile};
use dzygar_flow::{
    Cadence, Command, MergeOutcome, RejectCode, RuleSet, SimError, TickConfig, TickCtx,
};
use dzygar_wasm::{WasmGame, export_game};
use dzygar_world::CanonicalState;

use crate::fatigue::fatigue;
use crate::learn::{course_ends, learn, sync_all};
use crate::products::{launch_ready, product_day};
use crate::state::GameState;
use crate::work::work;

const PROFILE: GameProfile = GameProfile::new(
    Calendar::new(1996, 1, 1),
    *b"SFDL",
    *b"SFSM",
    *b"SFSB",
    *b"SFPK",
    b"stackforge.packs.v1",
    b"stackforge.loc.v1",
);

pub struct World(pub GameState);

impl CanonicalState for World {
    fn write_canonical(&self, w: &mut CanonicalHasher) {
        w.write_bytes(&Rules::encode_snapshot(self));
    }
}

/// One ported step of a day, run on request while the port is compared with TypeScript.
#[derive(Clone, Copy, Debug)]
pub enum Step {
    Sync,
    Learn,
    Fatigue,
    Work,
    Products,
}

pub struct Rules;

impl RuleSet for Rules {
    type World = World;
    type Shard = ();
    type Patch = ();
    type Cmd = Step;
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
    fn apply_command(w: &mut World, c: &Command<Step>, _: &TickCtx) -> Result<(), RejectCode> {
        match &c.action {
            Step::Sync => sync_all(&mut w.0),
            Step::Learn if course_ends(&w.0) => return Err(RejectCode::Unsupported),
            Step::Fatigue => fatigue(&mut w.0),
            Step::Learn => learn(&mut w.0),
            Step::Work => {
                work(&mut w.0);
            }
            Step::Products => {
                for p in 0..w.0.products.len() {
                    product_day(&mut w.0, p);
                    launch_ready(&mut w.0, p);
                }
            }
        }
        Ok(())
    }
    fn hash_due(_: &TickCtx) -> bool {
        false
    }
    fn encode_snapshot(w: &World) -> Vec<u8> {
        serde_json::to_vec(&w.0).unwrap_or_default()
    }
    fn decode_snapshot(bytes: &[u8]) -> Result<World, SimError> {
        serde_json::from_slice(bytes)
            .map(World)
            .map_err(|_| SimError::Unsupported("game.badSave"))
    }
}

impl WasmGame for Rules {
    /// Start message: a game in the TypeScript engine's JSON.
    fn start(init: &[u8]) -> Result<(World, TickConfig), &'static str> {
        let world = Self::decode_snapshot(init).map_err(|e| e.key())?;
        Ok((world, Self::config(init)?))
    }
    fn config(_: &[u8]) -> Result<TickConfig, &'static str> {
        Ok(TickConfig::new(1, 1).with_profile(PROFILE))
    }
    /// Day `u64`, step `u8`.
    fn command(b: &[u8]) -> Result<Command<Step>, &'static str> {
        let (day, rest) = b.split_first_chunk::<8>().ok_or("game.badCommand")?;
        let step = match rest {
            [0] => Step::Sync,
            [2] => Step::Fatigue,
            [1] => Step::Learn,
            [3] => Step::Work,
            [4] => Step::Products,
            _ => return Err("game.badCommand"),
        };
        Ok(Command::new(0, 0, u64::from_le_bytes(*day), step))
    }
    /// 0: the whole state as JSON.
    fn query(w: &World, kind: u32, _: &[u8]) -> Result<Vec<u8>, &'static str> {
        match kind {
            0 => Ok(Self::encode_snapshot(w)),
            _ => Err("game.unknownQuery"),
        }
    }
}

export_game!(Rules);
