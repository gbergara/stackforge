//! What the screens know of the game: only what changed is sent to them, down to the fields of each person, message,
//! product and team.
use std::collections::HashMap;

use serde::Serialize;
use serde::ser::{
    Error as _, Impossible, SerializeMap, SerializeSeq, SerializeStruct, SerializeStructVariant,
    SerializeTuple, SerializeTupleStruct, SerializeTupleVariant, Serializer,
};
use serde_json::Error;

use crate::columns;
use crate::ids::mix;
use crate::state::GameState;

/// Sent row by row.
const LISTS: [&str; 4] = ["people", "feed", "products", "teams"];

/// In place of the hash of a field that is sent another way.
const SKIPPED: u64 = 1;
/// The hash of each field, in the order of the struct, as last sent; 0 when it wasn't there.
type Fields = Vec<u64>;
/// The rows of a list as last sent, with their ids.
type Rows = Vec<(String, Fields)>;

#[derive(Default)]
pub struct Shown {
    game: Fields,
    lists: [Rows; 4],
}

impl Shown {
    /// The changes of a big company, where what changes for everybody every day goes apart (`columns.rs`).
    pub fn with_columns(&mut self, s: &GameState) -> Result<Vec<u8>, Error> {
        columns::with_people(&self.but(s, &columns::DAILY)?, &s.people)
    }
    /// `{"game":{"set":{field:value…},"gone":[field…]},"lists":{list:rows…}}`
    pub fn changes(&mut self, s: &GameState) -> Result<Vec<u8>, Error> {
        self.but(s, &[])
    }
    /// The changes without some fields of the people.
    fn but(&mut self, s: &GameState, skip: &[&str]) -> Result<Vec<u8>, Error> {
        let mut out = br#"{"game":"#.to_vec();
        fields(s, &mut self.game, &LISTS, &mut out)?;
        out.extend_from_slice(br#","lists":{"#);
        let [people, feed, products, teams] = &mut self.lists;
        rows("people", &s.people, |x| &x.id, people, skip, &mut out)?;
        rows("feed", &s.feed, |x| &x.id, feed, &[], &mut out)?;
        rows("products", &s.products, |x| &x.id, products, &[], &mut out)?;
        rows("teams", &s.teams, |x| &x.id, teams, &[], &mut out)?;
        out.extend_from_slice(b"}}");
        Ok(out)
    }
}

/// `list:{"was":[where each row was, or -1…],"now":[[row,its fields]…]}`, without `was` when they're the same rows, and
/// nothing at all when nothing changed.
fn rows<T: Serialize>(
    name: &str,
    list: &[T],
    id: fn(&T) -> &str,
    shown: &mut Rows,
    skip: &[&str],
    out: &mut Vec<u8>,
) -> Result<(), Error> {
    let start = out.len();
    if out.last() != Some(&b'{') {
        out.push(b',');
    }
    serde_json::to_writer(&mut *out, name)?;
    out.extend_from_slice(b":{");
    let same = shown.len() == list.len() && shown.iter().zip(list).all(|(r, x)| r.0 == id(x));
    if !same {
        let mut old = core::mem::take(shown);
        let mut at: HashMap<String, usize> = HashMap::with_capacity(old.len());
        for (i, r) in old.iter().enumerate() {
            at.entry(r.0.clone()).or_insert(i);
        }
        let mut was = Vec::with_capacity(list.len());
        for x in list {
            // each row is used once, even if two had the same id
            let i = at.remove(id(x));
            let known = i.map_or_else(Vec::new, |i| core::mem::take(&mut old[i].1));
            was.push(i.map_or(-1, |i| i as i64));
            shown.push((id(x).to_owned(), known));
        }
        out.extend_from_slice(br#""was":"#);
        serde_json::to_writer(&mut *out, &was)?;
        out.push(b',');
    }
    out.extend_from_slice(br#""now":["#);
    let mut any = !same;
    for (i, (x, (_, known))) in list.iter().zip(shown).enumerate() {
        let start = out.len();
        if out.last() != Some(&b'[') {
            out.push(b',');
        }
        out.extend_from_slice(format!("[{i},").as_bytes());
        if fields(x, known, skip, out)? {
            out.push(b']');
            any = true;
        } else {
            out.truncate(start);
        }
    }
    out.extend_from_slice(b"]}");
    if !any {
        out.truncate(start);
    }
    Ok(())
}

/// Writes the fields of a struct that are new since the last time; whether there are any.
fn fields<T: Serialize>(
    x: &T,
    shown: &mut Fields,
    skip: &[&str],
    out: &mut Vec<u8>,
) -> Result<bool, Error> {
    out.extend_from_slice(br#"{"set":{"#);
    let (mut gone, mut any) = (Vec::new(), false);
    x.serialize(Parts {
        shown,
        at: 0,
        skip,
        out,
        gone: &mut gone,
        any: &mut any,
    })?;
    out.push(b'}');
    if !gone.is_empty() {
        out.extend_from_slice(br#","gone":"#);
        serde_json::to_writer(&mut *out, &gone)?;
    }
    out.push(b'}');
    Ok(any || !gone.is_empty())
}

struct Parts<'a> {
    shown: &'a mut Fields,
    at: usize,
    skip: &'a [&'a str],
    out: &'a mut Vec<u8>,
    gone: &'a mut Vec<&'static str>,
    any: &'a mut bool,
}
impl Parts<'_> {
    /// Notes the hash of the next field, and gives the one it had.
    fn note(&mut self, now: u64) -> u64 {
        if self.at == self.shown.len() {
            self.shown.push(0);
        }
        self.at += 1;
        core::mem::replace(&mut self.shown[self.at - 1], now)
    }
}
impl SerializeStruct for Parts<'_> {
    type Ok = ();
    type Error = Error;
    fn serialize_field<T: Serialize + ?Sized>(
        &mut self,
        key: &'static str,
        value: &T,
    ) -> Result<(), Error> {
        if self.skip.contains(&key) {
            self.note(SKIPPED); // the next fields keep their places
            return Ok(());
        }
        let mut now = Hash(0);
        value.serialize(&mut now)?;
        let now = now.0.max(1);
        if self.note(now) == now {
            return Ok(());
        }
        if self.out.last() != Some(&b'{') {
            self.out.push(b',');
        }
        *self.any = true;
        serde_json::to_writer(&mut *self.out, key)?;
        self.out.push(b':');
        serde_json::to_writer(&mut *self.out, value)
    }
    fn skip_field(&mut self, key: &'static str) -> Result<(), Error> {
        if self.skip.contains(&key) {
            self.note(SKIPPED);
        } else if self.note(0) != 0 {
            self.gone.push(key);
        }
        Ok(())
    }
    fn end(self) -> Result<(), Error> {
        Ok(())
    }
}

/// A value's hash (FxHash, `ids::mix`), without writing it as text. Each
/// step is one to one, so a single number that changes always changes it.
struct Hash(u64);
impl Hash {
    fn add(&mut self, x: u64) {
        self.0 = mix(self.0, x);
    }
}
macro_rules! hash {
    ($($name:ident($t:ty)),*) => {
        $(fn $name(self, v: $t) -> Result<(), Error> { self.add(v as u64); Ok(()) })*
    };
}
impl Serializer for &mut Hash {
    type Ok = ();
    type Error = Error;
    type SerializeSeq = Self;
    type SerializeTuple = Self;
    type SerializeTupleStruct = Self;
    type SerializeTupleVariant = Self;
    type SerializeMap = Self;
    type SerializeStruct = Self;
    type SerializeStructVariant = Self;
    hash! {
        serialize_bool(bool), serialize_i8(i8), serialize_i16(i16), serialize_i32(i32), serialize_i64(i64),
        serialize_u8(u8), serialize_u16(u16), serialize_u32(u32), serialize_u64(u64), serialize_char(char)
    }
    fn serialize_f32(self, v: f32) -> Result<(), Error> {
        self.serialize_f64(v.into())
    }
    fn serialize_f64(self, v: f64) -> Result<(), Error> {
        self.add(v.to_bits());
        Ok(())
    }
    fn serialize_str(self, v: &str) -> Result<(), Error> {
        self.serialize_bytes(v.as_bytes())
    }
    fn serialize_bytes(self, v: &[u8]) -> Result<(), Error> {
        self.add(v.len() as u64);
        for part in v.chunks(8) {
            let mut word = [0; 8];
            word[..part.len()].copy_from_slice(part);
            self.add(u64::from_le_bytes(word));
        }
        Ok(())
    }
    fn serialize_none(self) -> Result<(), Error> {
        self.serialize_unit()
    }
    fn serialize_some<T: Serialize + ?Sized>(self, v: &T) -> Result<(), Error> {
        v.serialize(self)
    }
    fn serialize_unit(self) -> Result<(), Error> {
        self.add(NOTHING);
        Ok(())
    }
    fn serialize_unit_struct(self, _: &'static str) -> Result<(), Error> {
        self.serialize_unit()
    }
    fn serialize_unit_variant(self, _: &'static str, _: u32, v: &'static str) -> Result<(), Error> {
        self.serialize_str(v)
    }
    fn serialize_newtype_struct<T: Serialize + ?Sized>(
        self,
        _: &'static str,
        v: &T,
    ) -> Result<(), Error> {
        v.serialize(self)
    }
    fn serialize_newtype_variant<T: Serialize + ?Sized>(
        self,
        _: &'static str,
        _: u32,
        name: &'static str,
        v: &T,
    ) -> Result<(), Error> {
        self.serialize_str(name)?;
        v.serialize(self)
    }
    fn serialize_seq(self, _: Option<usize>) -> Result<Self, Error> {
        self.add(LIST);
        Ok(self)
    }
    fn serialize_tuple(self, _: usize) -> Result<Self, Error> {
        self.serialize_seq(None)
    }
    fn serialize_tuple_struct(self, _: &'static str, _: usize) -> Result<Self, Error> {
        self.serialize_seq(None)
    }
    fn serialize_tuple_variant(
        self,
        _: &'static str,
        _: u32,
        name: &'static str,
        _: usize,
    ) -> Result<Self, Error> {
        self.serialize_str(name)?;
        self.serialize_seq(None)
    }
    fn serialize_map(self, _: Option<usize>) -> Result<Self, Error> {
        self.add(OBJECT);
        Ok(self)
    }
    fn serialize_struct(self, _: &'static str, _: usize) -> Result<Self, Error> {
        self.serialize_map(None)
    }
    fn serialize_struct_variant(
        self,
        _: &'static str,
        _: u32,
        name: &'static str,
        _: usize,
    ) -> Result<Self, Error> {
        self.serialize_str(name)?;
        self.serialize_map(None)
    }
}
/// Marks of what isn't a number or a text.
const NOTHING: u64 = u64::MAX;
const LIST: u64 = u64::MAX - 1;
const OBJECT: u64 = u64::MAX - 2;
const END: u64 = u64::MAX - 3;
macro_rules! parts_of_list {
    ($($kind:ident $each:ident),*) => {
        $(impl $kind for &mut Hash {
            type Ok = ();
            type Error = Error;
            fn $each<T: Serialize + ?Sized>(&mut self, v: &T) -> Result<(), Error> {
                v.serialize(&mut **self)
            }
            fn end(self) -> Result<(), Error> {
                self.add(END);
                Ok(())
            }
        })*
    };
}
parts_of_list!(
    SerializeSeq serialize_element,
    SerializeTuple serialize_element,
    SerializeTupleStruct serialize_field,
    SerializeTupleVariant serialize_field
);
macro_rules! parts_of_object {
    ($($kind:ident),*) => {
        $(impl $kind for &mut Hash {
            type Ok = ();
            type Error = Error;
            fn serialize_field<T: Serialize + ?Sized>(&mut self, key: &'static str, v: &T) -> Result<(), Error> {
                key.serialize(&mut **self)?;
                v.serialize(&mut **self)
            }
            fn end(self) -> Result<(), Error> {
                self.add(END);
                Ok(())
            }
        })*
    };
}
parts_of_object!(SerializeStruct, SerializeStructVariant);
impl SerializeMap for &mut Hash {
    type Ok = ();
    type Error = Error;
    fn serialize_key<T: Serialize + ?Sized>(&mut self, key: &T) -> Result<(), Error> {
        key.serialize(&mut **self)
    }
    fn serialize_value<T: Serialize + ?Sized>(&mut self, v: &T) -> Result<(), Error> {
        v.serialize(&mut **self)
    }
    fn end(self) -> Result<(), Error> {
        self.add(END);
        Ok(())
    }
}

type No = Impossible<(), Error>;
fn never<T>() -> Result<T, Error> {
    Err(Error::custom("only a struct has parts"))
}
macro_rules! no {
    ($($name:ident($($t:ty),*) -> $out:ty;)*) => {
        $(fn $name(self $(, _: $t)*) -> Result<$out, Error> { never() })*
    };
}
impl<'a> Serializer for Parts<'a> {
    type Ok = ();
    type Error = Error;
    type SerializeSeq = No;
    type SerializeTuple = No;
    type SerializeTupleStruct = No;
    type SerializeTupleVariant = No;
    type SerializeMap = No;
    type SerializeStruct = Parts<'a>;
    type SerializeStructVariant = No;
    fn serialize_struct(self, _: &'static str, _: usize) -> Result<Self, Error> {
        Ok(self)
    }
    no! {
        serialize_bool(bool) -> ();
        serialize_i8(i8) -> ();
        serialize_i16(i16) -> ();
        serialize_i32(i32) -> ();
        serialize_i64(i64) -> ();
        serialize_u8(u8) -> ();
        serialize_u16(u16) -> ();
        serialize_u32(u32) -> ();
        serialize_u64(u64) -> ();
        serialize_f32(f32) -> ();
        serialize_f64(f64) -> ();
        serialize_char(char) -> ();
        serialize_str(&str) -> ();
        serialize_bytes(&[u8]) -> ();
        serialize_none() -> ();
        serialize_unit() -> ();
        serialize_unit_struct(&'static str) -> ();
        serialize_unit_variant(&'static str, u32, &'static str) -> ();
        serialize_seq(Option<usize>) -> No;
        serialize_tuple(usize) -> No;
        serialize_tuple_struct(&'static str, usize) -> No;
        serialize_tuple_variant(&'static str, u32, &'static str, usize) -> No;
        serialize_map(Option<usize>) -> No;
        serialize_struct_variant(&'static str, u32, &'static str, usize) -> No;
    }
    fn serialize_some<T: Serialize + ?Sized>(self, _: &T) -> Result<(), Error> {
        never()
    }
    fn serialize_newtype_struct<T: Serialize + ?Sized>(
        self,
        _: &'static str,
        _: &T,
    ) -> Result<(), Error> {
        never()
    }
    fn serialize_newtype_variant<T: Serialize + ?Sized>(
        self,
        _: &'static str,
        _: u32,
        _: &'static str,
        _: &T,
    ) -> Result<(), Error> {
        never()
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;
    use crate::json::{Json, Num};
    use crate::state::Team;

    fn ask(shown: &mut Shown, s: &GameState) -> Json {
        let all = shown.changes(s).expect("a game has fields");
        serde_json::from_slice(&all).expect("the changes are JSON")
    }

    #[test]
    fn only_what_changed_is_sent() {
        let mut s = GameState {
            tax_loss: Some(Num(3.0)),
            ..GameState::default()
        };
        let mut shown = Shown::default();
        let mut whole = serde_json::to_value(&s).expect("a game is JSON");
        for list in LISTS {
            whole.as_object_mut().expect("an object").remove(list);
        }
        assert_eq!(ask(&mut shown, &s)["game"]["set"], whole);
        let nothing = json!({ "game": { "set": {} }, "lists": {} });
        assert_eq!(ask(&mut shown, &s), nothing);
        s.cash = Num(5.0);
        s.tax_loss = None;
        let now = json!({ "game": { "set": { "cash": 5 }, "gone": ["taxLoss"] }, "lists": {} });
        assert_eq!(ask(&mut shown, &s), now);
    }

    #[test]
    fn a_list_sends_the_rows_that_moved_and_the_fields_that_changed() {
        let team = |id: &str| Team {
            id: id.into(),
            ..Team::default()
        };
        let mut s = GameState {
            teams: vec![team("a"), team("b"), team("c")],
            ..GameState::default()
        };
        let mut shown = Shown::default();
        assert_eq!(
            ask(&mut shown, &s)["lists"]["teams"]["was"],
            json!([-1, -1, -1])
        );
        s.teams[1].name = "Web".into();
        let now = json!({ "teams": { "now": [[1, { "set": { "name": "Web" } }]] } });
        assert_eq!(ask(&mut shown, &s)["lists"], now);
        s.teams.remove(0);
        s.teams.insert(0, team("d"));
        s.teams[2].name = "Apps".into();
        let teams = &ask(&mut shown, &s)["lists"]["teams"];
        assert_eq!(teams["was"], json!([-1, 1, 2]));
        assert_eq!(teams["now"][0][1]["set"]["id"], "d");
        assert_eq!(teams["now"][1], json!([2, { "set": { "name": "Apps" } }]));
    }
}
