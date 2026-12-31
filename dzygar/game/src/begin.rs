//! A new game: January, fresh out of school, at your parents' place.
use serde::Deserialize;

use crate::feed::{feed, msg};
use crate::hiring::sex_of;
use crate::js::{euros, round};
use crate::json::Num;
use crate::learn::sync_all;
use crate::offers;
use crate::offices::city;
use crate::rng::Rng;
use crate::state::{
    Books, ExitRecSnapGear, GameState, GameStateHist, GameStateHome, GameStateInformal,
    GameStatePacctTx, GameStateResearch, GameStateSched, GuideState, Person, Team,
};
use crate::tables::HOME_CITY;
use crate::work::work;

/// The number of today's save format (`CONVERSIONS` in `src/engine/state.ts`).
pub const FORMAT: f64 = 2.0;

/// What a player chooses.
#[derive(Deserialize)]
pub struct Start {
    pub seed: u32,
    /// the game's own name, for its saves
    pub id: String,
    pub city: String,
    pub name: String,
    pub year: f64,
}

/// The first Monday after Epiphany: the web is a year old in Spain (Infovía opened in December 1995).
fn first_day(year: f64) -> String {
    let day = if year == 1_998.0 { 5 } else { 8 };
    format!("{year}-01-{day:02}T12:00:00")
}
fn founder(name: &str, cc: &str) -> Person {
    let name: String = name.trim().chars().take(40).collect();
    let name = if name.is_empty() { "You".into() } else { name };
    Person {
        id: "me".into(),
        sex: Some(sex_of(&name).into()),
        name,
        cc: cc.into(),
        role: "founder".into(),
        founder: Some(true),
        morale: Num(78.0),
        fatigue: Num(30.0),
        level: Num(1.0),
        track: "ic".into(),
        trait_: "Founder".into(),
        lead: Num(30.0),
        care: Some(Num(0.0)),
        rel: Some(Num(0.0)),
        sec: Some(Num(0.0)),
        db: Some(Num(0.0)),
        gear: ExitRecSnapGear {
            pc: "nopc".into(),
            mon: "crt15".into(),
            mon_n: Num(1.0),
            desk: "kitchen".into(),
            chair: "kchair".into(),
            per: None,
        },
        ..Person::default()
    }
}

pub fn new_game(o: &Start) -> GameState {
    let home = city(&o.city);
    // from summer jobs
    let saved = Num(round(2_400.0 * home.pay / 100.0) * 100.0);
    let away = home.id != HOME_CITY;
    let zero = || vec![Num(0.0)];
    let mut s = GameState {
        v: Num(2.0),
        format: Some(Num(FORMAT)),
        guide: Some(GuideState::default()),
        game_id: o.id.clone(),
        seed: Num(f64::from(o.seed)),
        rng: Rng::seeded(o.seed),
        start: first_day(o.year),
        acc: Num(0.375),
        speed: Num(1.0),
        sched: GameStateSched {
            days: "wk".into(),
            hours: Num(8.0),
            ffw: true,
        },
        layout: "home".into(),
        people: vec![founder(&o.name, &home.cc)],
        teams: vec![Team {
            id: "t0".into(),
            name: "Just me".into(),
            color: "#ffb547".into(),
            members: vec!["me".into()],
            ..Team::default()
        }],
        books: Books::default(),
        // [M121] 10% innovation time, automatic picks
        research: Some(GameStateResearch {
            auto: Some(true),
            time: Some(Num(0.1)),
            ..GameStateResearch::default()
        }),
        savings: saved,
        ptx: vec![GameStatePacctTx {
            amt: saved,
            note: "Savings from summer jobs".into(),
            ..GameStatePacctTx::default()
        }],
        informal: GameStateInformal {
            yr: Num(o.year),
            ..GameStateInformal::default()
        },
        home: GameStateHome {
            id: "parents".into(),
            city: away.then(|| home.id.clone()),
            ..GameStateHome::default()
        },
        hometown: Some(home.id.clone()),
        hist: GameStateHist {
            cash: zero(),
            mrr: zero(),
            users: zero(),
            savings: vec![saved],
        },
        next_id: Num(1.0),
        ..GameState::default()
    };
    sync_all(&mut s);
    for _ in 0..3 {
        let new = offers::offer(&mut s, false, None);
        s.offers.extend(new.filter(|x| *x.need <= 42.0));
    }
    let head = msg(
        "January {{startYear}}. Fresh out of school.",
        &[("startYear", o.year.into())],
    );
    let place = msg(" in {{area}}", &[("area", home.l.as_str().into())]);
    let body = msg(
        "No experience yet: {{v0}} saved up from summer jobs{{v1}}, a phone line and no computer of your own in your old bedroom at your parents' place. First get a computer (Personal → Equipment: second-hand is fine), then teach yourself in the evenings, land an internship or a junior job (Career → Jobs for you), take your first small gigs, and one day build something of your own.",
        &[
            ("v0", euros(*saved).into()),
            ("v1", if away { place.into() } else { "".into() }),
        ],
    );
    feed(&mut s, "", head, body, None, None);
    work(&mut s);
    s
}
