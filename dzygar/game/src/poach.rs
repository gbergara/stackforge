//! Rivals who offer your people a job (`src/engine/poach.ts`, `delegatedPoach` in `src/engine/leadership.ts`).
use serde_json::json;

use crate::careers::{log_career, performance, standings, title};
use crate::crew::is_founder;
use crate::fatigue::work_country;
use crate::feed::{feed, msg};
use crate::founders::{founder, has_office};
use crate::js::{euros, exp, round};
use crate::json::{Json, Num};
use crate::leavers::{first_word, noncompete};
use crate::managers::{back_office_lead, judgement, manager};
use crate::payreview::{close_questions, pay_percentile, pay_spread};
use crate::ranking::rival_revenue;
use crate::state::{ExitRecSnapPoach, FeedMessage, GameState, Person, Rival};
use crate::wages::heat;

/// Local companies that hire away people when no rival does.
const OTHERS: [&str; 16] = [
    "Nubetec",
    "Datalia",
    "Pixelmar",
    "Kodaro",
    "Vantix",
    "Lumbra Software",
    "Orbe Digital",
    "Quantia",
    "Telaris",
    "Brisa Labs",
    "Nexora",
    "Sendero Tech",
    "Cobalto",
    "Mirador Systems",
    "Ferrovia Data",
    "Alto Cloud",
];
/// The upper quarter of a normal spread.
const UPPER_QUARTER: f64 = 0.6745;

fn to_50(v: f64) -> f64 {
    round(v / 50.0) * 50.0
}
/// What a non-compete leaves of the chance of an offer.
fn shielded(s: &GameState, p: &Person) -> f64 {
    let months = p.clauses.as_ref().map_or(0.0, |c| *c.nc);
    if months == 0.0 {
        return 1.0;
    }
    let holds = noncompete(s, p).map_or(0.0, |l| l.enforce);
    1.0 - 0.6 * holds * (months / 12.0).min(1.0)
}
/// This month's chance that someone gets an offer. `pct` is where their output stands among colleagues.
fn chance(s: &GameState, p: &Person, pct: impl Fn(&Person) -> Option<f64>) -> f64 {
    let leaving = p.notice.is_some_and(|d| *d != 0.0);
    if is_founder(p)
        || leaving
        || p.poach.is_some()
        || p.intern_until.is_some()
        || *s.day - *p.hired < 180.0
    {
        return 0.0;
    }
    let output = match pct(p).unwrap_or(0.5) {
        v if v >= 0.85 => 1.8,
        v if v >= 0.55 => 1.3,
        _ => 0.8,
    };
    let pay = match pay_percentile(s, p) {
        v if v < 0.25 => 2.0,
        v if v < 0.5 => 1.0,
        _ => 0.3,
    };
    let known = if *p.level >= 2.0 { 1.5 } else { 1.0 };
    let base = 0.012 * exp(4.0 * heat(s, work_country(s, p))) * output * pay * known;
    shielded(s, p) * base.min(0.15)
}
/// The rival who calls: prospectors hire more, and those with an office in your country.
fn poacher(s: &mut GameState) -> Option<String> {
    let mut cats: Vec<&str> = Vec::new();
    for p in s.products.iter().filter(|p| p.stage != "dev") {
        if !cats.contains(&p.cat.as_str()) {
            cats.push(&p.cat);
        }
    }
    let rivals = s.rivals.as_deref().unwrap_or_default();
    let mut list = Vec::new();
    for c in cats {
        let here = |x: &(usize, &Rival)| x.1.cat == c && x.1.gone.is_none();
        list.extend(rivals.iter().enumerate().filter(here).map(|x| x.0));
    }
    if list.is_empty() {
        return None;
    }
    let home = if s.company.is_some() {
        s.head_country()
    } else {
        ""
    };
    let y = s.year();
    let mut weights = Vec::with_capacity(list.len());
    for i in &list {
        let known = |s: &GameState| s.rivals.as_ref()?.get(*i)?.founder.clone();
        let who = known(s).unwrap_or_else(|| founder(s));
        let from = s.day.0 - 365.0;
        let Some(x) = s.rivals.as_mut().and_then(|all| all.get_mut(*i)) else {
            continue;
        };
        let (cc, eager) = (who.cc.clone(), who.style == "prospector");
        x.founder = Some(who);
        // offices follow the size they had a year ago
        let then = x.hist.iter().flatten().find(|e| *e[0] >= from);
        let users = then.map_or(*x.users, |e| *e[1]);
        let near = has_office(&cc, home, rival_revenue(x, users), y);
        weights.push((if eager { 3.0 } else { 1.0 }) * if near { 1.0 } else { 0.3 });
    }
    let total = weights.iter().fold(0.0, |a, w| a + w);
    let mut left = s.rng().range(0.0, total);
    let hit = weights.iter().position(|w| {
        left -= w;
        left <= 0.0
    });
    let i = list[hit.unwrap_or(list.len() - 1)];
    s.rivals.as_ref()?.get(i).map(|x| x.name.clone())
}

/// The chance someone stays for a salary instead of taking the offer they have.
fn accepts(p: &Person, pay: f64) -> f64 {
    let Some(offer) = &p.poach else { return 0.0 };
    let matched = (pay - *p.salary) / (*offer.sal - *p.salary).max(1.0);
    if matched >= 1.0 {
        return (0.75 + (*p.morale - 50.0) / 200.0).clamp(0.5, 0.95);
    }
    (1.0 / (1.0 + exp(-(6.0 * matched - 3.6 + (*p.morale - 60.0) / 20.0)))).clamp(0.03, 0.9)
}
fn close(s: &mut GameState, id: &str) {
    close_questions(s, |a: &Json| a["t"] == "poach" && a["id"] == id);
}
/// Answers an offer with a salary, or 0 to let them go. Returns what they say.
pub fn answer(s: &mut GameState, i: usize, pay: f64) -> Option<FeedMessage> {
    let stays = accepts(&s.people[i], pay);
    let offer = s.people[i].poach.clone()?;
    let (id, name) = (s.people[i].id.clone(), first_word(&s.people[i].name));
    close(s, &id);
    s.people[i].poach = None;
    let by = offer.by;
    if pay > 0.0 && s.rng().chance(stays) {
        let before = *s.people[i].salary;
        s.people[i].salary = Num(pay);
        let text = format!("Turned down {by}: stayed for {}", euros(pay));
        log_career(s, i, "stay", text, Some(before));
        let p = &mut s.people[i];
        *p.morale = (*p.morale + 6.0).clamp(1.0, 100.0);
        return Some(msg(
            "{{v0}} stays for {{v1}} a month.",
            &[("v0", name.into()), ("v1", euros(pay).into())],
        ));
    }
    let day = *s.day;
    let p = &mut s.people[i];
    p.notice = Some(Num(day + 14.0));
    p.left_for = Some(by.clone());
    log_career(s, i, "notice", format!("Left for {by}"), None);
    let both = [("v0", name.into()), ("by", by.into())];
    if pay <= 0.0 {
        return Some(msg(
            "{{v0}} takes the job at {{by}} and leaves in 14 days.",
            &both,
        ));
    }
    let p = &mut s.people[i];
    *p.morale = (*p.morale - 5.0).clamp(1.0, 100.0);
    Some(msg(
        "{{v0}} thanks you, but takes {{by}}'s offer. They leave in 14 days.",
        &both,
    ))
}
/// Someone's manager answers for you: worth it when keeping them is worth more than a year of the raise.
pub fn delegated(s: &mut GameState, i: usize) -> bool {
    let p = &s.people[i];
    if s.delegate.retention != Some(true) || is_founder(p) {
        return false;
    }
    let decider = manager(s, p).or_else(|| back_office_lead(s, "people"));
    let (Some(m), Some(offer)) = (decider.filter(|m| m.id != p.id), &p.poach) else {
        return false;
    };
    let (f, lead, n) = (first_word(&m.name), *m.lead, first_word(&p.name));
    let (by, full, pay) = (offer.by.clone(), *offer.sal, *p.salary);
    let worth = match performance(s, p).map_or(0.5, |x| x.pct) {
        v if v >= 0.8 => 2.0,
        v if v >= 0.5 => 1.2,
        v if v < 0.25 => 0.3,
        _ => 0.8,
    };
    let keep = pay * 12.0 * 0.21 * worth;
    let half = to_50((pay + full) / 2.0);
    let value = |to: f64| accepts(p, to) * (keep - (to - pay) * 12.0);
    let (all, some) = (value(full), value(half));
    let (best, gain) = if some > all {
        (half, some)
    } else {
        (full, all)
    };
    let doubt = judgement(s, lead) * keep;
    let to = if gain + doubt > 0.0 { best } else { 0.0 };
    let Some(r) = answer(s, i, to) else {
        return false;
    };
    let kind = if to != 0.0 && s.people[i].notice.is_none() {
        "good"
    } else {
        ""
    };
    let what = if to == 0.0 {
        msg("Let them go: matching wasn't worth it. ", &[])
    } else {
        let how = if to == full {
            msg(" (matched)", &[])
        } else {
            msg(" (halfway)", &[])
        };
        msg(
            "Countered with {{v0}}{{v1}}. ",
            &[("v0", euros(to).into()), ("v1", how.into())],
        )
    };
    let head = msg(
        "{{f}} answered {{by}}'s offer to {{v2}}",
        &[("f", f.into()), ("by", by.into()), ("v2", n.into())],
    );
    let body = msg(
        "{{v0}}{{r}} Replacing them costs about {{v2}}. Delegated: resignations and offers.",
        &[
            ("v0", what.into()),
            ("r", r.into()),
            ("v2", euros(keep).into()),
        ],
    );
    feed(s, kind, head, body, None, None);
    true
}

/// Offers nobody answered in time, and, once a month, new ones.
pub fn poaching(s: &mut GameState) {
    let day = *s.day;
    for i in 0..s.people.len() {
        let p = &mut s.people[i];
        let Some(by) = p.poach.take_if(|o| day >= *o.until).map(|o| o.by) else {
            continue;
        };
        p.notice = Some(Num(day + 14.0));
        p.left_for = Some(by.clone());
        let (id, name) = (p.id.clone(), p.name.clone());
        log_career(s, i, "notice", format!("Took an offer from {by}"), None);
        close(s, &id);
        let head = msg(
            "{{name}} accepted {{by}}'s offer",
            &[("name", name.into()), ("by", by.into())],
        );
        let body = msg(
            "Nobody answered, so they took it. They leave in 14 days.",
            &[],
        );
        feed(s, "bad", head, body, None, None);
    }
    if day % 30.0 != 21.0 || s.company.is_none() {
        return;
    }
    let peers = standings(s);
    for i in 0..s.people.len() {
        let odds = chance(s, &s.people[i], |p| peers.of(p).map(|x| x.pct));
        if !s.rng().chance(odds) {
            continue;
        }
        let p = &s.people[i];
        let (pay, median) = (*p.salary, s.local_market(p, *p.level));
        let upper = median * exp(pay_spread(p) * UPPER_QUARTER);
        let above = s.rng().range(0.4, 1.3);
        let offer = to_50(pay * 1.08).max(to_50(median + (upper - median) * above));
        let by = match poacher(s) {
            Some(by) => by,
            None => s.rng().pick(&OTHERS).map_or("", |x| x).to_owned(),
        };
        s.people[i].poach = Some(ExitRecSnapPoach {
            sal: Num(offer),
            by: by.clone(),
            until: Num(day + 7.0),
            asked: None,
        });
        if !delegated(s, i) {
            ask(s, i, by, offer, median);
        }
    }
}
fn ask(s: &mut GameState, i: usize, by: String, offer: f64, median: f64) {
    let p = &s.people[i];
    let pay = *p.salary;
    let half = to_50((pay + offer) / 2.0);
    let action = |pay: f64| json!({ "t": "poach", "id": p.id, "sal": Num(pay) });
    let choices = vec![
        (
            msg("Match {{v0}}", &[("v0", euros(offer).into())]),
            action(offer),
        ),
        (
            msg(
                "Meet halfway {{v0}} ({{v1}}%)",
                &[
                    ("v0", euros(half).into()),
                    ("v1", round(accepts(p, half) * 100.0).into()),
                ],
            ),
            action(half),
        ),
        (msg("Let them go", &[]), action(0.0)),
    ];
    let head = msg(
        "{{by}} wants {{name}}",
        &[
            ("by", by.clone().into()),
            ("name", first_word(&p.name).into()),
        ],
    );
    let body = msg(
        "{{v0}}. {{by}} offered {{v2}} a month (+{{v3}}%); you pay {{v4}}, the market median is {{v5}}. They'll decide within 7 days. Replacing them costs about {{v6}} in hiring and lost output.",
        &[
            ("v0", title(p).into()),
            ("by", by.into()),
            ("v2", euros(offer).into()),
            ("v3", round((offer / pay - 1.0) * 100.0).into()),
            ("v4", euros(pay).into()),
            ("v5", euros(median).into()),
            ("v6", euros(pay * 12.0 * 0.2).into()),
        ],
    );
    feed(s, "decision", head, body, Some(choices), None);
}
