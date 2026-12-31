//! Says why the kernel refuses a saved game (`game.badSave`): the first field that is missing or wrong, and what is
//! around it. `cargo run --example why -- game.json`
use stackforge_game::state::GameState;

fn main() {
    for file in std::env::args().skip(1) {
        let text = std::fs::read(&file).expect("the file can't be read");
        match serde_json::from_slice::<GameState>(&text) {
            Ok(_) => println!("{file}: loads"),
            Err(e) => {
                let at = e.column().min(text.len());
                let near = String::from_utf8_lossy(&text[at.saturating_sub(200)..at]);
                println!("{file}: {e}\n   …{near}");
            }
        }
    }
}
