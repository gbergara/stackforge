//! Where each person is in the list, to find many of them without going through it each time.
use std::collections::HashMap;
use std::hash::{BuildHasherDefault, Hasher};

use crate::state::Person;

/// A step of the hash Firefox and the Rust compiler use for their tables (FxHash).
pub fn mix(hash: u64, x: u64) -> u64 {
    (hash.rotate_left(5) ^ x).wrapping_mul(0x517c_c1b7_2722_0a95)
}
/// That hash for tables by id: ids are short and the game makes them itself, so nobody can pick ones that collide.
#[derive(Default)]
pub struct Fast(u64);
impl Fast {
    fn add(&mut self, x: u64) {
        self.0 = mix(self.0, x);
    }
}
impl Hasher for Fast {
    fn write(&mut self, bytes: &[u8]) {
        for part in bytes.chunks(8) {
            let mut word = [0; 8];
            word[..part.len()].copy_from_slice(part);
            self.add(u64::from_le_bytes(word));
        }
    }
    fn write_u8(&mut self, x: u8) {
        self.add(x.into());
    }
    fn finish(&self) -> u64 {
        // the table takes its place from the low bits, which the multiplication mixes least
        self.0.rotate_left(26)
    }
}
pub type Table<K, V> = HashMap<K, V, BuildHasherDefault<Fast>>;

pub type Ids<'a> = Table<&'a str, usize>;
/// Where these people are, those who are still there: the first with each id, as when they're looked for one by one.
pub fn ids<'a>(people: &[Person], wanted: impl Iterator<Item = &'a str>) -> Ids<'a> {
    let mut all: Ids = wanted.map(|id| (id, usize::MAX)).collect();
    if all.is_empty() {
        return all;
    }
    for (i, p) in people.iter().enumerate() {
        if let Some(at) = all.get_mut(p.id.as_str()) {
            *at = (*at).min(i);
        }
    }
    all.retain(|_, at| *at != usize::MAX);
    all
}
/// Everybody, to keep while people change (but nobody joins or leaves).
pub type Places = Table<String, usize>;
pub fn places(people: &[Person]) -> Places {
    let mut all = Places::with_capacity_and_hasher(people.len(), Default::default());
    for (i, p) in people.iter().enumerate() {
        all.entry(p.id.clone()).or_insert(i);
    }
    all
}
/// Someone in the list while others may leave it: looks from where the one before was, which is next to them.
pub fn next_to(people: &[Person], near: &mut usize, id: &str) -> Option<usize> {
    let from = (*near).min(people.len());
    let i = (from..people.len())
        .chain(0..from)
        .find(|i| people[*i].id == id)?;
    *near = i;
    Some(i)
}
