//! What changes for everybody every day, for the screens of a big company: columns of numbers, one row a person, and the
//! few parts that aren't numbers as text. Nothing is compared and the screens read only the people they show
//! (`src/ui/columns.ts`).
use serde_json::Error;

use crate::json::Num;
use crate::state::Person;

/// The fields of a person sent this way, which `shown.rs` then leaves out.
pub const DAILY: [&str; 11] = [
    "sk",
    "skills",
    "morale",
    "fatigue",
    "paid",
    "lead",
    "workDays",
    "hours",
    "activities",
    "gains",
    "rec",
];
/// Numbers a person: the four skills, whether there are detailed ones and the thirteen, and the six single numbers.
const WIDTH: usize = 24;

/// Adds the people to the changes: `[bytes of the changes, people]` before them, and after them the numbers, where each
/// text starts and where the last one ends, and the texts (`[activities,gains,rec]`). A number that isn't there is NaN.
pub fn with_people(changes: &[u8], people: &[Person]) -> Result<Vec<u8>, Error> {
    let start = (8 + changes.len()).next_multiple_of(8);
    let texts = start + people.len() * WIDTH * 8;
    let head = texts + (people.len() + 1) * 4;
    let mut out = Vec::with_capacity(head + people.len() * 256);
    out.extend_from_slice(&(changes.len() as u32).to_le_bytes());
    out.extend_from_slice(&(people.len() as u32).to_le_bytes());
    out.extend_from_slice(changes);
    out.resize(start, b' ');
    for p in people {
        for v in numbers(p) {
            out.extend_from_slice(&v.to_le_bytes());
        }
    }
    out.resize(head, 0);
    for (i, p) in people.iter().enumerate() {
        note(&mut out, texts + i * 4, head);
        serde_json::to_writer(&mut out, &(&p.activities, &p.gains, &p.rec))?;
    }
    note(&mut out, texts + people.len() * 4, head);
    Ok(out)
}
fn note(out: &mut [u8], at: usize, head: usize) {
    let end = (out.len() - head) as u32;
    out[at..at + 4].copy_from_slice(&end.to_le_bytes());
}

fn numbers(p: &Person) -> [f64; WIDTH] {
    // JavaScript's text of −0 is 0
    let one = |v: Num| *v + 0.0;
    let maybe = |v: Option<Num>| v.map_or(f64::NAN, one);
    let k = p.skills.as_ref();
    let skill = |f: fn(&crate::state::ExitRecSnapSkills) -> Option<Num>| maybe(k.and_then(f));
    [
        one(p.sk[0]),
        one(p.sk[1]),
        one(p.sk[2]),
        one(p.sk[3]),
        f64::from(u8::from(k.is_some())),
        skill(|k| k.ops),
        skill(|k| k.sales),
        skill(|k| k.prog),
        skill(|k| k.test),
        skill(|k| k.design),
        skill(|k| k.rel),
        skill(|k| k.db),
        skill(|k| k.sec),
        skill(|k| k.mkt),
        skill(|k| k.serv),
        skill(|k| k.mgmt),
        skill(|k| k.fin),
        skill(|k| k.law),
        one(p.morale),
        one(p.fatigue),
        maybe(p.paid),
        one(p.lead),
        one(p.work_days),
        one(p.hours),
    ]
}
