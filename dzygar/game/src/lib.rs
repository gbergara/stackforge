//! Stackforge's rules in Rust. The TypeScript engine in `src/engine` stays the reference until every
//! rule here gives the same results; `scripts/dzygarParity.ts` compares them on real games.
pub mod activity;
pub mod assign;
pub mod crew;
#[rustfmt::skip]
pub mod data;
pub mod discovery;
pub mod fatigue;
pub mod feed;
pub mod founders;
pub mod holidays;
pub mod home;
mod host;
pub mod js;
pub mod json;
pub mod learn;
pub mod living;
pub mod market;
pub mod money;
pub mod products;
pub mod reliability;
pub mod research;
pub mod rng;
pub mod skills;
pub mod split;
pub mod stack;
#[rustfmt::skip]
pub mod state;
pub mod suits;
pub mod sunset;
pub mod tables;
pub mod wages;
pub mod work;
