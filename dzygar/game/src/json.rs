//! How the game's state is read and written: the same JSON the screens and the saves use.
use core::ops::{Deref, DerefMut};

use serde::{Deserialize, Deserializer, Serialize, Serializer};

pub type Json = serde_json::Value;
/// Keeps insertion order, like a JavaScript object: some rules depend on it.
pub type Map<T> = indexmap::IndexMap<String, T>;

/// A JavaScript number. Whole values are written without a decimal point, as JavaScript does.
#[derive(Copy, Clone, Debug, Default, PartialEq, PartialOrd)]
#[repr(transparent)]
pub struct Num(pub f64);

impl Deref for Num {
    type Target = f64;
    fn deref(&self) -> &f64 {
        &self.0
    }
}
impl DerefMut for Num {
    fn deref_mut(&mut self) -> &mut f64 {
        &mut self.0
    }
}
impl From<f64> for Num {
    fn from(v: f64) -> Self {
        Self(v)
    }
}

/// Above this a whole `f64` may not be an exact integer.
const EXACT: f64 = 9_007_199_254_740_992.0;

impl Serialize for Num {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        if self.0.abs() < EXACT && self.0 == self.0.trunc() {
            s.serialize_i64(self.0 as i64)
        } else {
            s.serialize_f64(self.0)
        }
    }
}
impl<'de> Deserialize<'de> for Num {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        f64::deserialize(d).map(Self)
    }
}

/// For fields that may be missing or null: a value that is there, even null, is `Some`.
pub fn present<'de, D: Deserializer<'de>, T: Deserialize<'de>>(
    d: D,
) -> Result<Option<Option<T>>, D::Error> {
    Option::<T>::deserialize(d).map(Some)
}
