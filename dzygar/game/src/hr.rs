//! What the People, Finance and Legal departments can take on (`src/engine/hr.ts`).
use crate::careers::in_department;
use crate::crew::{Leadership, department, is_founder};
use crate::leavers::first_word;
use crate::skills::Roles;
use crate::state::GameState;

pub struct Department {
    /// in good full-timers
    pub cap: f64,
    /// skill of the best of them, 0 to 1
    pub best: f64,
    /// first name of the best of them
    pub who: String,
}
pub fn capacity(s: &GameState, dept: &str) -> Department {
    let mut out = Department {
        cap: 0.0,
        best: 0.0,
        who: String::new(),
    };
    let mut lead = None;
    for p in s.people.iter().filter(|p| in_department(s, p, dept)) {
        let lead = lead.get_or_insert_with(|| Leadership::new(s, &Roles::default()));
        let skill = (0.7 * *p.sk[3] + 0.3 * *p.sk[2]) / 100.0;
        let mood = (*p.morale / 75.0).min(1.15);
        out.cap += (0.3 + 0.7 * skill) * mood * lead.of(p, department(&p.role));
        if skill > out.best {
            out.best = skill;
            out.who = first_word(&p.name);
        }
    }
    out
}
/// What an HR team leaves of the chance of quitting: it takes off up to 20%.
pub fn keeps(s: &GameState) -> f64 {
    1.0 - 0.2 * coverage(s)
}
/// Whether there are enough of them, 0 to 1: about one for every 60 people.
pub fn coverage(s: &GameState) -> f64 {
    let staff = s.people.iter().filter(|p| !is_founder(p)).count() as f64;
    if staff == 0.0 {
        return 0.0;
    }
    ((capacity(s, "people").cap * 60.0) / staff).clamp(0.0, 1.0)
}

/// How much of the legal work is covered, and how well, from 0 to 1.
pub fn legal(s: &GameState) -> f64 {
    let staff = s.people.iter().filter(|p| !is_founder(p)).count() as f64;
    let d = capacity(s, "legal");
    if staff == 0.0 || d.cap == 0.0 {
        return 0.0;
    }
    ((d.cap * 150.0) / staff.max(10.0)).clamp(0.0, 1.0) * (0.5 + 0.5 * d.best)
}
