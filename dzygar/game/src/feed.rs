//! News and mail (`feed` in `src/engine/core.ts`, `src/i18n/messages.ts`). The rules write English and keep the
//! message with its values, so the game shows it in the player's language.
use std::sync::OnceLock;

use regex_lite::{Regex, RegexBuilder};
use serde::{Deserialize, Serialize};

use crate::js::text;
use crate::json::{Json, Map, Num};
use crate::state::{FeedItem, FeedItemChoice, FeedMessage, GameState};
use crate::tables::tables;

/// A message with its values: `msg("{{n}} people joined", &[("n", 3.0.into())])`.
pub fn msg(key: &str, params: &[(&str, Value)]) -> FeedMessage {
    let map = || -> Map<Json> {
        params
            .iter()
            .map(|(k, v)| ((*k).to_owned(), v.0.clone()))
            .collect()
    };
    FeedMessage {
        key: key.to_owned(),
        params: (!params.is_empty()).then(map),
    }
}

/// Text the game keeps: a message, or plain English from an older game.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum FeedText {
    Msg(FeedMessage),
    Text(String),
}
impl Default for FeedText {
    fn default() -> Self {
        Self::Text(String::new())
    }
}
impl From<FeedMessage> for FeedText {
    fn from(m: FeedMessage) -> Self {
        Self::Msg(m)
    }
}
impl From<String> for FeedText {
    fn from(t: String) -> Self {
        Self::Text(t)
    }
}
impl From<&str> for FeedText {
    fn from(t: &str) -> Self {
        Self::Text(t.to_owned())
    }
}
impl From<FeedText> for Value {
    fn from(t: FeedText) -> Self {
        Self(serde_json::to_value(t).unwrap_or_default())
    }
}
impl FeedText {
    /// In English, with its values filled in.
    pub fn plain(&self) -> String {
        match self {
            Self::Msg(m) => render(m),
            Self::Text(t) => t.clone(),
        }
    }
    pub fn is_empty(&self) -> bool {
        matches!(self, Self::Text(t) if t.is_empty())
    }
}

/// Texts as a list: `{{a}}, {{b}}`.
pub fn list(all: impl IntoIterator<Item = FeedText>) -> FeedText {
    let pair =
        |a: FeedText, b: FeedText| msg("{{a}}, {{b}}", &[("a", a.into()), ("b", b.into())]).into();
    all.into_iter().reduce(pair).unwrap_or_default()
}
/// Several messages as one, two at a time: `{{a}}, {{b}}`.
pub fn join(key: &str, all: Vec<FeedMessage>) -> Option<FeedMessage> {
    let pair = |a: FeedMessage, b: FeedMessage| msg(key, &[("a", a.into()), ("b", b.into())]);
    all.into_iter().reduce(pair)
}

#[derive(Clone)]
pub struct Value(pub Json);
impl From<&str> for Value {
    fn from(v: &str) -> Self {
        Self(Json::from(v))
    }
}
impl From<String> for Value {
    fn from(v: String) -> Self {
        Self(Json::from(v))
    }
}
impl From<usize> for Value {
    fn from(v: usize) -> Self {
        (v as f64).into()
    }
}
impl From<f64> for Value {
    fn from(v: f64) -> Self {
        Self(serde_json::to_value(Num(v)).unwrap_or_default())
    }
}
impl From<FeedMessage> for Value {
    fn from(v: FeedMessage) -> Self {
        Self(serde_json::to_value(v).unwrap_or_default())
    }
}

/// The message in English, with its values filled in.
pub fn render(m: &FeedMessage) -> String {
    match &m.params {
        Some(p) => fill(&m.key, |k| p.get(k).map(shown)),
        None => m.key.clone(),
    }
}
fn shown(v: &Json) -> String {
    match v {
        Json::String(s) => s.clone(),
        Json::Number(n) => text(n.as_f64().unwrap_or(f64::NAN)),
        Json::Object(o) => {
            let key = o.get("key").and_then(Json::as_str).unwrap_or_default();
            let params = o.get("params").and_then(Json::as_object);
            fill(key, |k| params.and_then(|p| p.get(k)).map(shown))
        }
        Json::Bool(b) => b.to_string(),
        Json::Null | Json::Array(_) => String::new(),
    }
}
fn fill(key: &str, value: impl Fn(&str) -> Option<String>) -> String {
    let mut out = String::with_capacity(key.len() + 16);
    let mut rest = key;
    while let Some((before, after)) = rest.split_once("{{") {
        out.push_str(before);
        let Some((name, tail)) = after.split_once("}}") else {
            out.push_str("{{");
            rest = after;
            continue;
        };
        out.push_str(&value(name.trim()).unwrap_or_default());
        rest = tail;
    }
    out + rest
}

struct Patterns {
    routine_mail: Regex,
    mail: Regex,
    senders: Vec<(Regex, &'static str)>,
    later: Vec<(Regex, &'static str)>,
    quiet: Vec<Regex>,
}
fn patterns() -> &'static Patterns {
    static P: OnceLock<Patterns> = OnceLock::new();
    P.get_or_init(|| {
        let re = |p: &str, any_case: bool| {
            RegexBuilder::new(p)
                .case_insensitive(any_case)
                .build()
                .expect("a fixed pattern")
        };
        Patterns {
            routine_mail: re(r"wants to work with you|asked for an internship|asks for \d+ days off|(approved|moved) \S+'s holiday|sent a request for proposal", false),
            mail: re(MAIL, true),
            senders: [
                (r"^Estate agent", false, "Estate agent"),
                (r"^New tenant in|^Your tenant in|eviction went through", false, "Letting agent"),
                (r"^Research complete", false, "R&D team"),
                (r"executive meeting$| review: \d+% of the plan| plan approved by |^The executive team worked", false, "Executive team"),
                (r"is fighting back|^Top [\d,]+ in the world|^You are the world|world.s podium|enters ", false, "Industry news"),
                (r"^New rival|cut its prices|raised money|shipped a big release", false, "Market watch"),
                (r"tax|social security", true, "Tax office"),
                (r"loan|bank|mortgage|credit", true, "Your bank"),
                (r"investor|term sheet|valuation|IPO|round", true, "Investors"),
            ]
            .map(|(p, any, who)| (re(p, any), who))
            .into(),
            later: [
                (r"pay review|probation|has left|notice|holiday|promotion", "People team"),
                (r"budget|invoice|deal|empty|rent", "Finance"),
                (r"wants|offer|proposal", "External"),
            ]
            .map(|(p, who)| (re(p, true), who))
            .into(),
            quiet: [
                r"holiday request lapsed$",
                r" wants to work with you$",
                r" asked for an internship$",
                r" is in public beta$",
                r" shipped ",
                r"^Users of .* want more$",
                r" never took \d+ days of holiday$",
            ]
            .map(|p| re(p, false))
            .into(),
        }
    })
}
const MAIL: &str = r"^New tenant in|^Your tenant in|eviction went through|executive meeting$| review: \d+% of the plan|is fighting back|^Top [\d,]+ in the world|^You are the world|: now a |enters |^Research complete|^New rival|cut its prices|raised money|pay review| hired |no match yet|budget|has left|accepted .* offer|hands in their notice|wants (you|\w+)\b|tax|loan|bank|mortgage|investor|term sheet|valuation|IPO|acquisition|property deal|has been empty|wants to rent|moved out|out of money|runway|lawsuit|court|invoice|bought|sold|paid off|you're|probation review|promotion|asks for|layoff|recession|closure|registered|is now a";

enum Sender {
    None,
    /// a name, as it is
    Named(String),
    Message(FeedMessage),
}

/// Important news arrives as an email too: decisions, money, people leaving, the yearly rituals.
fn mail_sender(s: &GameState, title: &str, asks: bool) -> Sender {
    let p = patterns();
    if p.routine_mail.is_match(title) || (!asks && !p.mail.is_match(title)) {
        return Sender::None;
    }
    let from = |list: &[(Regex, &'static str)]| {
        let hit = list.iter().find(|(r, _)| r.is_match(title));
        hit.map(|(_, who)| Sender::Message(msg(who, &[])))
    };
    if let Some(x) = from(&p.senders) {
        return x;
    }
    let first = title.split([' ', ':']).next().unwrap_or_default();
    let named = s.people.iter().find(|x| {
        x.founder != Some(true)
            && (x.name.split(' ').next() == Some(first) || title.starts_with(&x.name))
    });
    if let Some(x) = named {
        let role = if x.track == "mgr" && *x.level >= 3.0 {
            "Manager"
        } else {
            tables().roles.get(&x.role).map_or("", |r| &r.l)
        };
        return Sender::Named(format!("{} · {role}", x.name));
    }
    from(&p.later).unwrap_or_else(|| Sender::Named("Stackforge".into()))
}

const DIGEST_AT: usize = 25;

/// Adds a piece of news and returns where it is (always first).
pub fn feed(
    s: &mut GameState,
    kind: &str,
    title: FeedMessage,
    body: FeedMessage,
    choices: Option<Vec<(FeedMessage, Json)>>,
    from: Option<FeedMessage>,
) {
    post(s, kind, title, body, choices, from.map(Sender::Message));
}
/// News in the name of a client or an office: an email.
pub fn feed_by(s: &mut GameState, kind: &str, title: FeedMessage, body: FeedMessage, from: &str) {
    let from = Sender::Named(from.to_owned());
    post(s, kind, title, body, None, Some(from));
}
/// An email from a client that asks for an answer.
pub fn ask_by(
    s: &mut GameState,
    title: FeedMessage,
    body: FeedMessage,
    choices: Vec<(FeedMessage, Json)>,
    from: &str,
) {
    let from = Sender::Named(from.to_owned());
    post(s, "decision", title, body, Some(choices), Some(from));
}
fn post(
    s: &mut GameState,
    kind: &str,
    title: FeedMessage,
    body: FeedMessage,
    choices: Option<Vec<(FeedMessage, Json)>>,
    from: Option<Sender>,
) {
    let id = s.uid("f");
    let (title_text, body_text) = (render(&title), render(&body));
    let asks = choices.as_ref().is_some_and(|c| !c.is_empty());
    let sender = from.unwrap_or_else(|| mail_sender(s, &title_text, asks));
    let (from, from_msg) = match sender {
        Sender::None => (None, None),
        Sender::Named(n) => (Some(n), None),
        Sender::Message(m) => (Some(render(&m)), Some(m)),
    };
    let mail = from.is_some().then_some(true);
    let quiet = choices.is_none()
        && mail.is_none()
        && s.people.len() >= DIGEST_AT
        && patterns().quiet.iter().any(|r| r.is_match(&title_text));
    let choice = |(label, action): (FeedMessage, Json)| FeedItemChoice {
        label: render(&label),
        label_msg: Some(label),
        action,
    };
    s.feed.insert(
        0,
        FeedItem {
            title_msg: Some(title),
            text_msg: (!body.key.is_empty()).then_some(body),
            from_msg,
            id,
            day: s.day,
            type_: kind.to_owned(),
            title: title_text,
            text: body_text,
            choices: choices.map(|c| c.into_iter().map(choice).collect()),
            answer_index: None,
            done: None,
            mail,
            from,
            read: None,
            expired: None,
            quiet: quiet.then_some(true),
            en: None,
            from_en: None,
        },
    );
    trim(s);
}

/// Keep open decisions, the last 150 emails, 40 news items and 60 routine ones.
fn trim(s: &mut GameState) {
    if s.feed.len() <= 60 {
        return;
    }
    let (mut mails, mut news, mut quiet) = (0, 0, 0);
    let within = |n: &mut usize, most: usize| {
        *n += 1;
        *n <= most
    };
    s.feed.retain(|f| {
        (f.choices.is_some() && f.done != Some(true))
            || (f.mail == Some(true) && within(&mut mails, 150))
            || if f.quiet == Some(true) {
                within(&mut quiet, 60)
            } else {
                within(&mut news, 40)
            }
    });
}
