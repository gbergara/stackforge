//! Stackforge's rules in Rust. The TypeScript engine in `src/engine` stays the reference until every
//! rule here gives the same results; `scripts/dzygarParity.ts` compares them on real games.
#[rustfmt::skip]
pub mod data;
pub mod fatigue;
pub mod feed;
pub mod holidays;
mod host;
pub mod js;
pub mod json;
pub mod learn;
pub mod rng;
pub mod skills;
#[rustfmt::skip]
pub mod state;
pub mod tables;
