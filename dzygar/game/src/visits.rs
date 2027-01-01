//! Small things that happen on their own: former staff who come back, a term sheet that runs out, and Russia's war.
use std::collections::BTreeMap;

use crate::actions::Reply;
use crate::careers::{level_name, role_label};
use crate::crew::is_founder;
use crate::feed::{feed, msg};
use crate::js::{euros, exp, fixed, pow, round, text};
use crate::json::Num;
use crate::leavers::{depart, first_word};
use crate::living::market_pay;
use crate::severance::employment_country;
use crate::state::{ExitRec, GameState, Inbound, Person};

/// The last level of each ladder.
const TOP: (f64, f64) = (8.0, 7.0);
/// People waiting for an answer: no more come after this many.
const WAITING: usize = 8;

pub fn key(e: &ExitRec) -> String {
    format!("{}@{}", e.id, text(*e.d))
}
pub fn away(s: &GameState, e: &ExitRec) -> String {
    let months = round((*s.day - *e.d) / 30.0);
    if months >= 18.0 {
        format!("{} years", fixed(months / 12.0, 1))
    } else {
        format!("{} months", text(months))
    }
}

/// On the 1st: people who left and would like to come back.
pub fn returning(s: &mut GameState) {
    let first = s.date().is_some_and(|d| d.parts().2 == 1);
    if s.company.is_none() || !first {
        return;
    }
    for i in 0..s.exits.as_ref().map_or(0, Vec::len) {
        let Some(e) = s.exits.as_ref().map(|all| &all[i]) else {
            return;
        };
        let gone = *s.day - *e.d;
        let left = !matches!(e.kind.as_str(), "probation" | "let go");
        let free = e.snap.is_some() && left && e.back.is_none_or(|b| *b == 0.0);
        if !free || !(120.0..=1_460.0).contains(&gone) || s.inbound.len() >= WAITING {
            continue;
        }
        let k = key(e);
        let here = s.people.iter().any(|p| p.id == e.id);
        if here || s.inbound.iter().any(|a| a.back.as_ref() == Some(&k)) {
            continue;
        }
        let chance = 0.006 * (*e.morale / 60.0).clamp(0.4, 1.5);
        if s.rng().chance(chance) {
            come_back(s, i, k, false);
        }
    }
}
fn come_back(s: &mut GameState, i: usize, back: String, asked: bool) {
    let Some(e) = s.exits.as_ref().map(|all| all[i].clone()) else {
        return;
    };
    let e = &e;
    let Some(p) = e.snap.clone() else { return };
    let months = (*s.day - *e.d) / 30.0;
    let grown = (months * 0.35).min(10.0);
    let best = p.sk.iter().fold(f64::MIN, |a, v| a.max(v.0));
    let sk = p.sk.map(|v| {
        let more = if *v == best { grown } else { grown * 0.3 };
        Num(round((*v + more).clamp(1.0, 100.0)))
    });
    let promoted = months > 14.0 && s.rng().chance(0.35);
    let top = if p.track == "mgr" { TOP.1 } else { TOP.0 };
    let level = (*p.level + if promoted { 1.0 } else { 0.0 }).min(top);
    let about_pay = e.reasons.iter().flatten().any(|x| {
        let k = x.k.to_lowercase();
        *x.v >= 25.0 && ["pay", "salary", "money"].iter().any(|w| k.contains(w))
    });
    let more = 1.08 + if about_pay { 0.1 } else { 0.0 } + if promoted { 0.12 } else { 0.0 };
    let ask = market_pay(level, s.year(), false).max(*p.salary * more);
    let ask = round(ask / 50.0) * 50.0;
    let gone = away(s, e);
    let to = e.to.as_ref().filter(|t| !t.is_empty());
    let new_job = |how: &str| to.map_or_else(String::new, |t| format!(" {how} {t}"));
    let note = if asked {
        let at = new_job("at");
        format!("Said yes to coming back. {}, away {gone}{at}.", e.role)
    } else {
        format!(
            "Used to work here ({}); left {gone} ago{}. Would like to come back.",
            e.role,
            new_job("for")
        )
    };
    let id = s.uid("a");
    s.inbound.push(Inbound {
        id,
        name: p.name,
        cc: p.cc,
        sk,
        techs: p.techs,
        tp: Some(p.tp),
        ask: Num(ask),
        trait_: p.trait_,
        iv: true,
        potential: p.potential,
        signal: p.potential,
        lead: Some(p.lead),
        cmp: Some(Num(1.02)),
        pref: Some(p.mode.unwrap_or_else(|| "onsite".into())),
        role: p.role.clone(),
        exp: Num(*s.day + 30.0),
        arr: s.day,
        note,
        back: Some(back),
        lvl: Some(Num(level)),
        ..Inbound::default()
    });
    let how = match e.kind.as_str() {
        "poached" => {
            let who =
                e.to.clone()
                    .map_or_else(|| msg("a rival", &[]).into(), Into::into);
            msg("left for {{v0}}", &[("v0", who)])
        }
        "let go" => msg("was let go", &[]),
        "contract ended" => msg("left when their contract ended", &[]),
        _ => msg("resigned", &[]),
    };
    let head = msg(
        if asked {
            "{{name}} is open to coming back"
        } else {
            "{{name}} would like to come back"
        },
        &[("name", e.name.clone().into())],
    );
    let body = msg(
        "{{v0}} {{v1}} {{v2}} ago. {{v3}} {{l}}, asks {{v5}}/month (was {{v6}}). You know their work: no interview needed. See Team → Hiring.",
        &[
            ("v0", first_word(&e.name).into()),
            ("v1", how.into()),
            ("v2", gone.into()),
            ("v3", level_name(level).into()),
            ("l", role_label(&p.role).into()),
            ("v5", euros(ask).into()),
            ("v6", euros(*p.salary).into()),
        ],
    );
    feed(s, "good", head, body, None, None);
}

/// An investor's offer runs out.
pub fn term_sheet(s: &mut GameState) {
    let day = *s.day;
    let Some(t) = s.term_sheet.take_if(|t| day >= *t.expires) else {
        return;
    };
    let head = msg("{{by}}'s term sheet expired", &[("by", t.by.into())]);
    let body = msg("You can pitch again in 30 days.", &[]);
    feed(s, "bad", head, body, None, None);
    s.pitch_after = Some(Num(day + 30.0));
}

/// Part of the men in IT, and of them the reservists who can be called up.
const MEN: f64 = 0.76;
const LIABLE: f64 = 150.0 / 307.0;
const CALLED_UP: f64 = 300_000.0 / 25e6;
const EMIGRATED: f64 = 0.1 * 0.2;
/// The same number for the same person every time, from 0 to 1.
fn draw(p: &Person) -> f64 {
    let mut h = p.id.chars().fold(2_166_136_261u32, |h, c| {
        let mut unit = [0; 2];
        (h ^ u32::from(c.encode_utf16(&mut unit)[0])).wrapping_mul(16_777_619)
    });
    h ^= h >> 16;
    h = h.wrapping_mul(0x85eb_ca6b);
    h ^= h >> 13;
    h = h.wrapping_mul(0xc2b2_ae35);
    h ^= h >> 16;
    f64::from(h) / 4_294_967_296.0
}
pub fn is_man(p: &Person) -> bool {
    match p.sex.as_deref().filter(|x| !x.is_empty()) {
        Some(x) => x == "m",
        None => draw(p) < MEN,
    }
}
/// Whether someone can be called up.
pub fn liable(p: &Person) -> bool {
    is_man(p) && draw(p) < LIABLE / MEN
}
/// Ukraine calls up part of its reservists every year of the war; some of them work for a protected company.
const MOBILISED: f64 = 5_000.0 / 150_000.0 / 1.72;
/// Staff in Ukraine during the war: each month some are called up, and their job waits for them.
pub fn ukraine(s: &mut GameState) {
    let Some((y, m, d)) = s.date().map(|d| d.parts()) else {
        return;
    };
    let today = y * 10_000 + m * 100 + d;
    if today < 20_220_224 {
        return;
    }
    let reserved = s.diia.is_some_and(|v| *v != 0.0) && today >= 20_230_127;
    let odds = 1.0
        - pow(
            1.0 - MOBILISED * if reserved { 0.5 } else { 1.0 },
            1.0 / 12.0,
        );
    for i in 0..s.people.len() {
        let p = &s.people[i];
        let there = !is_founder(p) && p.service.is_none() && employment_country(s, p) == "UA";
        if !there || !liable(p) || !s.rng().chance(odds) {
            continue;
        }
        s.people[i].service = Some(s.day);
        let name = s.people[i].name.clone();
        let short = name.split(' ').next().unwrap_or_default().to_owned();
        let head = msg("{{v0}} has been called up", &[("v0", name.into())]);
        let body = msg(
            "{{v0}} is mobilised into the armed forces. By law his job is kept for him while he serves, unpaid, and he can't be dismissed. His team works without him.",
            &[("v0", short.into())],
        );
        feed(s, "bad", head, body, None, None);
    }
}

/// Staff in Russia in 2022: some emigrate, and in the autumn some are called up.
pub fn russia(s: &mut GameState) {
    let wave = match s.date().map(|d| d.parts()) {
        Some((2022, 3, 24)) => false,
        Some((2022, 10, 1)) => true,
        _ => return,
    };
    let ids: Vec<String> = s.people.iter().map(|p| p.id.clone()).collect();
    for id in ids {
        let Some(i) = s.people.iter().position(|p| p.id == id) else {
            continue;
        };
        let p = &s.people[i];
        if is_founder(p) || p.service.is_some() || employment_country(s, p) != "RU" {
            continue;
        }
        let name = p.name.clone();
        let short = first_word(&name);
        if s.rng().chance(EMIGRATED / 2.0) {
            let head = msg("{{v0}} has emigrated", &[("v0", name.into())]);
            let body = msg(
                "Like many developers in Russia in 2022, {{v0}} has left the country and quit.",
                &[("v0", short.into())],
            );
            feed(s, "bad", head, body, None, None);
            depart(s, &id, "resigned");
            continue;
        }
        if wave && s.it_acc.is_none() && liable(&s.people[i]) && s.rng().chance(CALLED_UP) {
            s.people[i].service = Some(s.day);
            let head = msg("{{v0}} has been called up", &[("v0", name.into())]);
            let body = msg(
                "{{v0}} is called up in the partial mobilisation. His job is kept for him while he serves and he can't be dismissed. Accredited IT companies' staff are deferred.",
                &[("v0", short.into())],
            );
            feed(s, "bad", head, body, None, None);
        }
    }
}

/// Whether a former employee could come back at all.
fn free(s: &GameState, e: &ExitRec) -> bool {
    let k = key(e);
    e.snap.is_some()
        && e.kind != "probation"
        && e.back.is_none_or(|b| *b == 0.0)
        && !s.people.iter().any(|p| p.id == e.id)
        && !s.inbound.iter().any(|a| a.back.as_ref() == Some(&k))
}
/// The chance they say yes: good terms, recent, not fired, and not just started somewhere new.
fn back_odds(s: &GameState, e: &ExitRec) -> f64 {
    let months = (*s.day - *e.d) / 30.0;
    let terms = (*e.morale / 70.0).clamp(0.3, 1.3);
    let fired = if e.kind == "let go" { 0.3 } else { 1.0 };
    let settling = if months < 3.0 { 0.4 } else { 1.0 };
    (0.45 * terms * fired * settling * exp(-months / 48.0)).clamp(0.02, 0.8)
}
/// The chance each former employee who could come back says yes, by the key of their exit.
pub fn returns(s: &GameState) -> BTreeMap<String, f64> {
    let all = s.exits.iter().flatten().filter(|e| free(s, e));
    all.map(|e| (key(e), back_odds(s, e))).collect()
}
/// Asks someone who left to come back.
pub fn ask_back(s: &mut GameState, id: &str) -> Reply {
    let all = s.exits.as_deref().unwrap_or_default();
    let at = all.iter().rposition(|e| e.id == id);
    let e = at.and_then(|i| s.exits.as_ref().map(|all| all[i].clone()));
    let (Some(i), Some(e)) = (at, e.filter(|e| free(s, e))) else {
        return Some(msg("They can't come back.", &[]));
    };
    if let Some(d) = e.asked.filter(|d| *s.day - **d < 180.0) {
        return Some(msg(
            "You asked {{v0}} months ago. Give it time.",
            &[("v0", round((*s.day - *d) / 30.0).into())],
        ));
    }
    let day = s.day;
    if let Some(x) = s.exits.as_mut().map(|all| &mut all[i]) {
        x.asked = Some(day);
    }
    let odds = back_odds(s, &e);
    let first = ("v0", first_word(&e.name).into());
    if s.rng().chance(odds) {
        come_back(s, i, key(&e), true);
        return Some(msg(
            "{{v0}} is open to it: their application is in Team → Hiring.",
            &[first],
        ));
    }
    let head = msg("{{name}} said not now", &[("name", e.name.into())]);
    let body = match e.to.filter(|t| !t.is_empty()) {
        Some(to) => msg(
            "Happy where they are, at {{company}}. You can ask again in six months.",
            &[("company", to.into())],
        ),
        None => msg(
            "Happy where they are. You can ask again in six months.",
            &[],
        ),
    };
    feed(s, "", head, body, None, None);
    Some(msg("{{v0}} said not now.", &[first]))
}
