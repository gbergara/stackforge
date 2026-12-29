//! Stackforge's rules in Rust. The TypeScript engine in `src/engine` stays the reference until every
//! rule here gives the same results; `scripts/dzygarParity.ts` compares them on real games.
pub mod activity;
pub mod assign;
pub mod careers;
pub mod crew;
#[rustfmt::skip]
pub mod data;
pub mod dayjob;
pub mod discovery;
pub mod fatigue;
pub mod feed;
pub mod founders;
pub mod holidays;
pub mod home;
mod host;
pub mod hr;
pub mod js;
pub mod json;
pub mod learn;
pub mod leavers;
pub mod living;
pub mod managers;
pub mod market;
pub mod money;
pub mod morale;
pub mod notice;
pub mod payreview;
pub mod poach;
pub mod products;
pub mod ranking;
pub mod reliability;
pub mod research;
pub mod rng;
pub mod severance;
pub mod skills;
pub mod split;
pub mod stack;
pub mod staff;
#[rustfmt::skip]
pub mod state;
pub mod suits;
pub mod sunset;
pub mod tables;
pub mod vacations;
pub mod wages;
pub mod work;
