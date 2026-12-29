//! [#321] People of a very large company on the Dzygar kernel. `scripts/dzygarBench.ts` runs the same
//! rules in TypeScript, which stays the reference: both must give the same bytes.
//!
//! Every day each person learns (the game's rule: a share of what is left to 100) and their morale moves
//! back towards its base (exponential decay). Payroll is kept per team.

use dzygar_core::hash::CanonicalHasher;
use dzygar_core::{Calendar, Cents, GameProfile};
use dzygar_decimal::{Real, Reals};
use dzygar_flow::{
    Cadence, Command, MergeOutcome, RejectCode, RuleSet, SimError, TickConfig, TickCtx,
};
use dzygar_snapshot::{ByteReader, ByteWriter};
use dzygar_wasm::{WasmGame, export_game};
use dzygar_world::CanonicalState;

const PROFILE: GameProfile = GameProfile::new(
    Calendar::new(1996, 1, 1),
    *b"SFDL",
    *b"SFSM",
    *b"SFSB",
    *b"SFPK",
    b"stackforge.packs.v1",
    b"stackforge.loc.v1",
);
const RULES: u16 = 1;
const FULL: f64 = 100.0;
const LEARN: f64 = 0.05;
const MORALE_BASE: f64 = 65.0;
const MORALE_DAYS: f64 = 90.0;

fn real(v: f64) -> Real {
    Real::new(v).unwrap_or_default()
}

#[derive(Default)]
pub struct Workforce {
    salary: Vec<Cents>,
    team: Vec<u32>,
    skill: Reals,
    morale: Reals,
    teams: u32,
}

impl CanonicalState for Workforce {
    fn write_canonical(&self, w: &mut CanonicalHasher) {
        self.salary.write_canonical(w);
        self.team.write_canonical(w);
        self.skill.write_canonical(w);
        self.morale.write_canonical(w);
        w.write_u32(self.teams);
    }
}

pub struct Rules;

impl RuleSet for Rules {
    type World = Workforce;
    type Shard = ();
    type Patch = ();
    /// A raise: person, new monthly salary.
    type Cmd = (u32, Cents);
    const PHASES: usize = 1;

    fn phase_key(_: usize) -> &'static str {
        "workforce.day"
    }
    fn phase_cadence(_: usize) -> Cadence {
        Cadence::D
    }
    fn plan_phase(_: &Workforce, _: usize, _: &TickCtx) -> Vec<()> {
        Vec::new()
    }
    fn eval_shard(_: &Workforce, _: usize, (): &(), _: &TickCtx) {}
    fn merge_phase(_: &mut Workforce, _: usize, _: Vec<()>, _: &TickCtx) -> MergeOutcome {
        MergeOutcome::default()
    }
    /// Nobody's day depends on anyone else's, so the columns are updated directly.
    fn run_in_place(w: &mut Workforce, _: usize, _: &TickCtx) -> Option<MergeOutcome> {
        let keep = (-real(1.0 / MORALE_DAYS)).exp().get();
        w.skill.update(|s| s + LEARN * (FULL - s) / FULL);
        w.morale.update(|m| MORALE_BASE + (m - MORALE_BASE) * keep);
        Some(MergeOutcome::default())
    }
    /// Once a month: hashing every person every day would cost more than the day itself.
    fn hash_due(cx: &TickCtx) -> bool {
        cx.tick % 30 == 0
    }
    fn apply_command(
        w: &mut Workforce,
        c: &Command<Self::Cmd>,
        _: &TickCtx,
    ) -> Result<(), RejectCode> {
        let slot = w
            .salary
            .get_mut(c.action.0 as usize)
            .ok_or(RejectCode::InvalidTarget)?;
        *slot = c.action.1;
        Ok(())
    }
    fn encode_snapshot(w: &Workforce) -> Vec<u8> {
        let mut out = ByteWriter::with_capacity(16 + w.salary.len() * 28);
        out.write_u32(w.teams);
        let pay: Vec<i64> = w.salary.iter().map(|c| c.0).collect();
        // Lengths fit in u32: `start` reads the number of people from one.
        let _ = out.write_i64_slice(&pay);
        let _ = out.write_u32_slice(&w.team);
        for column in [&w.skill, &w.morale] {
            out.write_raw(&column.encode().unwrap_or_default());
        }
        out.into_vec()
    }
    fn decode_snapshot(bytes: &[u8]) -> Result<Workforce, SimError> {
        let bad = |_| SimError::Unsupported("workforce.badSave");
        let mut r = ByteReader::new(bytes);
        let teams = r.read_u32().map_err(bad)?;
        let salary: Vec<Cents> = r
            .read_i64_vec()
            .map_err(bad)?
            .into_iter()
            .map(Cents)
            .collect();
        let team = r.read_u32_vec().map_err(bad)?;
        let (skill, rest) = Reals::decode(&bytes[r.position()..]).map_err(bad)?;
        let (morale, rest) = Reals::decode(rest).map_err(bad)?;
        let n = salary.len();
        let fits = rest.is_empty()
            && [team.len(), skill.len(), morale.len()] == [n; 3]
            && team.iter().all(|t| *t < teams);
        fits.then_some(Workforce {
            salary,
            team,
            skill,
            morale,
            teams,
        })
        .ok_or(SimError::Unsupported("workforce.badSave"))
    }
}

impl WasmGame for Rules {
    /// Start message: people and teams, both `u32`. The people are the benchmark's fixed company.
    fn start(init: &[u8]) -> Result<(Workforce, TickConfig), &'static str> {
        let (n, teams) = init.split_first_chunk::<4>().ok_or("workforce.badStart")?;
        let n = u32::from_le_bytes(*n);
        let teams = u32::from_le_bytes(teams.try_into().map_err(|_| "workforce.badStart")?);
        if teams == 0 {
            return Err("workforce.badStart");
        }
        let world = Workforce {
            salary: (0..n)
                .map(|i| Cents(i64::from(1_500 + i % 6_000) * 100))
                .collect(),
            team: (0..n).map(|i| i % teams).collect(),
            skill: (0..n).map(|i| real(f64::from(i % 97))).collect(),
            morale: (0..n).map(|i| real(f64::from(20 + i % 80))).collect(),
            teams,
        };
        Ok((world, Self::config(init)?))
    }
    fn config(_: &[u8]) -> Result<TickConfig, &'static str> {
        Ok(TickConfig::new(1, RULES).with_profile(PROFILE))
    }
    /// A raise: day `u64`, order `u32`, person `u32`, cents `i64`.
    fn command(b: &[u8]) -> Result<Command<Self::Cmd>, &'static str> {
        let mut r = ByteReader::new(b);
        let bad = |_| "workforce.badCommand";
        let (day, seq) = (r.read_u64().map_err(bad)?, r.read_u32().map_err(bad)?);
        let (who, pay) = (r.read_u32().map_err(bad)?, r.read_i64().map_err(bad)?);
        Ok(Command::new(0, seq, day, (who, Cents(pay))))
    }
    /// 0: monthly payroll per team, `f64` euros. 1: skills. 2: morale.
    fn query(w: &Workforce, kind: u32, _: &[u8]) -> Result<Vec<u8>, &'static str> {
        let column = |c: &Reals| c.iter().flat_map(|v| v.to_le_bytes()).collect();
        match kind {
            0 => {
                let mut pay = vec![0i64; w.teams as usize];
                for (t, c) in w.team.iter().zip(&w.salary) {
                    pay[*t as usize] += c.0;
                }
                Ok(pay
                    .into_iter()
                    .flat_map(|c| Real::from_cents(Cents(c)).to_le_bytes())
                    .collect())
            }
            1 => Ok(column(&w.skill)),
            2 => Ok(column(&w.morale)),
            _ => Err("workforce.unknownQuery"),
        }
    }
}

export_game!(Rules);
