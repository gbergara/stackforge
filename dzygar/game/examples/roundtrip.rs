//! Reads saved games and writes them back: nothing may be lost or changed.
//! cargo run --release --example roundtrip -- save.json…
use std::collections::BTreeMap;

use stackforge_game::{json::Json, state::GameState};

/// Every place where the copy differs, with list positions left out so repeats collapse.
fn differences(a: &Json, b: &Json, at: &str, out: &mut BTreeMap<String, String>) {
    match (a, b) {
        (Json::Object(x), Json::Object(y)) => {
            for (k, v) in x {
                match y.get(k) {
                    Some(w) => differences(v, w, &format!("{at}.{k}"), out),
                    // JavaScript writes some unset fields as null
                    None if v.is_null() => {}
                    None => {
                        let shown = v.to_string().chars().take(60).collect::<String>();
                        out.entry(format!("{at}.{k} lost")).or_insert(shown);
                    }
                }
            }
            for k in y.keys().filter(|k| !x.contains_key(*k)) {
                out.entry(format!("{at}.{k} added")).or_default();
            }
        }
        (Json::Array(x), Json::Array(y)) if x.len() == y.len() => {
            for (v, w) in x.iter().zip(y) {
                differences(v, w, &format!("{at}[]"), out);
            }
        }
        (Json::Number(x), Json::Number(y)) if x.as_f64() == y.as_f64() => {}
        _ if a == b => {}
        _ => {
            out.entry(format!("{at} changed"))
                .or_insert(format!("{a} → {b}"));
        }
    }
}

fn main() {
    let mut found = BTreeMap::new();
    let mut files = 0;
    for file in std::env::args().skip(1) {
        files += 1;
        let text = std::fs::read_to_string(&file).expect("readable file");
        let mut json = serde_json::Deserializer::from_str(&text);
        match serde_path_to_error::deserialize::<_, GameState>(&mut json) {
            Err(e) => {
                found.insert(format!("s.{} unreadable", e.path()), e.inner().to_string());
            }
            Ok(state) => {
                let back = serde_json::to_string(&state).expect("serializable");
                let a = serde_json::from_str(&text).expect("json");
                differences(
                    &a,
                    &serde_json::from_str(&back).expect("json"),
                    "s",
                    &mut found,
                );
            }
        }
    }
    for (at, what) in &found {
        println!("{at}: {what}");
    }
    println!("{files} games, {} differences", found.len());
    std::process::exit(i32::from(!found.is_empty()));
}
