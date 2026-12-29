//! [#321] People of a very large company on the Dzygar kernel. `scripts/dzygarBench.ts` runs the same
//! rules in TypeScript, which stays the reference: both must give the same bytes.
//!
//! Every day each person learns (the game's rule: a share of what is left to 100) and their morale moves
//! back towards its base (exponential decay). Payroll is kept per team.

use dzygar_core::hash::CanonicalHasher;
use dzygar_core::{Calendar, Cents, GameProfile};
use dzygar_decimal::{Real, Reals};
use dzygar_flow::{
    Cadence, Command, MergeOutcome, RejectCode, RuleSet, SimError, SnapshotLoader, TickConfig,
    TickCtx,
};
use dzygar_snapshot::ByteReader;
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
/// People saved at a time.
const BLOCK: usize = 4096;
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
        let mut out = Vec::with_capacity(20 + w.salary.len() * 28);
        let mut n = 0;
        while Self::encode_snapshot_part(w, n, &mut out) {
            n += 1;
        }
        out
    }
    /// The number of teams, then each column in blocks, its length first.
    fn encode_snapshot_part(w: &Workforce, n: u32, out: &mut Vec<u8>) -> bool {
        if n == 0 {
            out.extend(w.teams.to_le_bytes());
            return true;
        }
        let rows = w.salary.len();
        let blocks = rows.div_ceil(BLOCK).max(1);
        let (column, block) = ((n as usize - 1) / blocks, (n as usize - 1) % blocks);
        if column < 4 && block == 0 {
            // `start` reads the number of people from a u32, so it always fits
            out.extend((rows as u32).to_le_bytes());
        }
        let range = (block * BLOCK).min(rows)..((block + 1) * BLOCK).min(rows);
        match column {
            0 => out.extend(w.salary[range].iter().flat_map(|v| v.0.to_le_bytes())),
            1 => out.extend(w.team[range].iter().flat_map(|v| v.to_le_bytes())),
            2 => out.extend(w.skill[range].iter().flat_map(|v| v.to_le_bytes())),
            3 => out.extend(w.morale[range].iter().flat_map(|v| v.to_le_bytes())),
            _ => return false,
        }
        true
    }
    fn snapshot_loader() -> Option<Box<dyn SnapshotLoader<Workforce>>> {
        Some(Box::new(Loader::default()))
    }
    fn decode_snapshot(bytes: &[u8]) -> Result<Workforce, SimError> {
        let mut loader = Box::new(Loader::default());
        loader.push(bytes)?;
        loader.finish()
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

/// Fills the columns as the bytes arrive, so a restore never holds the save and the company at once.
#[derive(Default)]
struct Loader {
    world: Workforce,
    /// Bytes of a value that was cut in two.
    rest: Vec<u8>,
    /// 0 is the number of teams; then each column's length and its values.
    step: u8,
    left: usize,
}

const BAD_SAVE: SimError = SimError::Unsupported("workforce.badSave");

impl Loader {
    fn width(&self) -> usize {
        if matches!(self.step, 0 | 1 | 3 | 4 | 5 | 7) {
            4
        } else {
            8
        }
    }
    fn take(&mut self, b: &[u8]) -> Result<(), SimError> {
        let four = || b.try_into().map(u32::from_le_bytes).map_err(|_| BAD_SAVE);
        let eight = || <[u8; 8]>::try_from(b).map_err(|_| BAD_SAVE);
        let decimal = || eight().and_then(|b| Real::from_le_bytes(b).ok_or(BAD_SAVE));
        match self.step {
            0 => self.world.teams = four()?,
            2 => self.world.salary.push(Cents(i64::from_le_bytes(eight()?))),
            4 => {
                let team = four()?;
                if team >= self.world.teams {
                    return Err(BAD_SAVE);
                }
                self.world.team.push(team);
            }
            6 => self.world.skill.push(decimal()?),
            8 => self.world.morale.push(decimal()?),
            1 | 3 | 5 | 7 => {
                self.left = four()? as usize;
                // Reserved once, so a growing column is never copied. The save's checksum was checked, and every
                // column must be as long as the first.
                match self.step {
                    1 => self.world.salary.reserve_exact(self.left),
                    _ if self.left != self.world.salary.len() => return Err(BAD_SAVE),
                    3 => self.world.team.reserve_exact(self.left),
                    5 => self.world.skill.reserve_exact(self.left),
                    _ => self.world.morale.reserve_exact(self.left),
                }
                self.step += if self.left == 0 { 2 } else { 1 };
                return Ok(());
            }
            _ => return Err(BAD_SAVE),
        }
        self.left = self.left.saturating_sub(1);
        if self.left == 0 {
            self.step += 1;
        }
        Ok(())
    }
}

impl SnapshotLoader<Workforce> for Loader {
    fn push(&mut self, mut bytes: &[u8]) -> Result<(), SimError> {
        while !bytes.is_empty() {
            let width = self.width();
            if self.rest.is_empty() && bytes.len() >= width {
                self.take(&bytes[..width])?;
                bytes = &bytes[width..];
                continue;
            }
            let n = (width - self.rest.len()).min(bytes.len());
            self.rest.extend_from_slice(&bytes[..n]);
            bytes = &bytes[n..];
            if self.rest.len() == width {
                let value = core::mem::take(&mut self.rest);
                self.take(&value)?;
            }
        }
        Ok(())
    }
    fn finish(self: Box<Self>) -> Result<Workforce, SimError> {
        (self.step == 9 && self.rest.is_empty())
            .then_some(self.world)
            .ok_or(BAD_SAVE)
    }
}

export_game!(Rules);
