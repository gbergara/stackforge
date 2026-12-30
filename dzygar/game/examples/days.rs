//! Plays whole days of a saved game and prints how long each takes: some work only happens weekly or monthly, and
//! running the steps one by one never reaches it.
//! CARGO_PROFILE_RELEASE_DEBUG=1 CARGO_PROFILE_RELEASE_STRIP=false cargo run --release --example days -- save.json 90
use stackforge_game::{day::day, state::GameState};

fn main() {
    let mut args = std::env::args().skip(1);
    let (Some(file), Some(days)) = (args.next(), args.next().and_then(|n| n.parse::<u32>().ok()))
    else {
        eprintln!("usage: days save.json 90");
        return;
    };
    let text = std::fs::read(file).expect("a saved game");
    let mut s: GameState = serde_json::from_slice(&text).expect("a saved game");
    for _ in 0..days {
        let start = std::time::Instant::now();
        day(&mut s);
        println!("{} {:.1} ms", *s.day, start.elapsed().as_secs_f64() * 1e3);
    }
    println!("{} people", s.people.len());
}
