//! Stackforge's rules in Rust. The TypeScript engine in `src/engine` stays the reference until every
//! rule here gives the same results; `scripts/dzygarParity.ts` compares them on real games.
#[rustfmt::skip]
pub mod data;
pub mod activity;
pub mod assign;
pub mod crew;
pub mod fatigue;
pub mod feed;
pub mod holidays;
mod host;
pub mod js;
pub mod json;
pub mod learn;
pub mod living;
pub mod research;
pub mod rng;
pub mod skills;
pub mod split;
pub mod stack;
#[rustfmt::skip]
pub mod state;
pub mod tables;
pub mod work;
