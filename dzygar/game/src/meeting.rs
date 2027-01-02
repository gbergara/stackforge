//! [#415] The quarterly all-hands held live: how you tell the quarter, who you thank, the staff's own questions, and the
//! promises you then have to keep.
use serde::Serialize;

use crate::actions::Reply;
use crate::careers::next_step_ready;
use crate::crew::is_founder;
use crate::events::{self, event_cost, meeting_quarter, record};
use crate::feed::{feed, msg};
use crate::js::{euros, round};
use crate::json::Num;
use crate::layoffs::job_cuts_since;
use crate::morale::set_morale;
use crate::quarter::{Quarter, quarters};
use crate::showtime::{remembered, stir};
use crate::state::{
    FeedMessage, GameState, Person, StaffHand, StaffMark, StaffMeeting, StaffNews, StaffWinner, Vow,
};

/// What's on the table: what it multiplies the usual cost by, and how it goes down.
const FOOD: [(f64, f64); 3] = [(0.4, 0.0), (1.0, 4.0), (4.0, 9.0)];
/// Dinner for everybody at the end, a head, in 1998 euros.
const DINNER: f64 = 30.0;
/// Days to keep a promise: until the next all-hands.
const DUE: f64 = 85.0;
/// What a promise does to everybody's morale once it's broken or kept, and for how many days.
const BROKEN: (f64, f64) = (-3.0, 180.0);
const KEPT: (f64, f64) = (1.0, 90.0);
const LIFT: (f64, f64) = (-4.0, 3.0);
const ROUNDS: f64 = 2.0;
const HANDS: usize = 3;
const VOWS_KEPT: usize = 40;

fn is(key: &str) -> FeedMessage {
    msg(key, &[])
}
fn staff(s: &GameState) -> Vec<usize> {
    let all = s.people.iter().enumerate();
    all.filter(|(_, p)| !is_founder(p))
        .map(|(i, _)| i)
        .collect()
}
fn short_of(s: &GameState, cost: f64) -> Reply {
    (*s.cash < cost).then(|| msg("Needs {{v0}}.", &[("v0", euros(cost).into())]))
}
/// The profit and sales of the quarter the meeting is about, and of the one before.
fn results(s: &GameState, q: &str) -> Option<(Quarter, Option<Quarter>)> {
    let now = Quarter::new(s, q)?;
    let all = quarters(s);
    let at = all.iter().position(|x| x == q);
    let before = at.and_then(|i| Quarter::new(s, all.get(i + 1)?));
    Some((now, before))
}
/// People who quit or were hired away since a day.
fn quits(s: &GameState, since: f64) -> f64 {
    let quit = |x: &&crate::state::ExitRec| {
        *x.d >= since && matches!(x.kind.as_str(), "resigned" | "poached")
    };
    s.exits.iter().flatten().filter(quit).count() as f64
}
/// Enough people left for everybody to have noticed.
fn many_left(s: &GameState) -> Option<f64> {
    let n = quits(s, *s.day - 100.0);
    (n >= (0.05 * staff(s).len() as f64).max(2.0)).then_some(n)
}
fn broken(s: &GameState) -> Option<&Vow> {
    let mut all = s.vows.iter().flatten().rev();
    all.find(|v| v.kept == Some(false) && v.said != Some(true))
}
/// The news you'd rather not tell, the worst first.
fn news(s: &GameState) -> Option<StaffNews> {
    let tell = |k: &str, v: f64| {
        Some(StaffNews {
            k: k.into(),
            v: Num(v),
        })
    };
    let cut = job_cuts_since(s, *s.day - 120.0);
    if cut > 0.0 {
        return tell("cuts", cut);
    }
    let (now, before) = results(s, &meeting_quarter(s))?;
    if now.profit < 0.0 {
        return tell("loss", -now.profit);
    }
    if let Some(n) = many_left(s) {
        return tell("quits", n);
    }
    let was = before.map_or(0.0, |b| b.rev);
    if was > 0.0 && now.rev < 0.9 * was {
        return tell("sales", round(100.0 * (1.0 - now.rev / was)));
    }
    None
}
/// What the staff ask, by what weighs on them: a promise you broke, job cuts, people leaving, money, and then whoever is
/// paid least against the market, most tired or longest without the promotion they're ready for.
fn hands(s: &mut GameState) -> Vec<StaffHand> {
    let all = staff(s);
    let worst = |of: &dyn Fn(&Person) -> f64, least: f64| {
        let top = all.iter().map(|i| (*i, of(&s.people[*i])));
        let top = top.reduce(|a, b| if b.1 > a.1 { b } else { a });
        top.filter(|(_, v)| *v >= least).map(|(i, _)| i)
    };
    let under = |p: &Person| 1.0 - *p.salary / s.local_market(p, *p.level).max(1.0);
    let paid = worst(&under, 0.1);
    let tired = worst(&|p| *p.fatigue, 55.0);
    let waits = worst(&|p| next_step_ready(s, p), 60.0);
    let old = broken(s).map(|v| (v.id.clone(), v.who.clone()));
    let asked = |who: &Option<String>| s.people.iter().position(|p| Some(&p.id) == who.as_ref());
    let mut out: Vec<(&str, Option<usize>, f64, Option<String>)> = Vec::new();
    if let Some((id, who)) = old {
        out.push(("broken", asked(&who), 0.0, Some(id)));
    }
    let cut = job_cuts_since(s, *s.day - 180.0);
    if cut > 0.0 || s.layoff_notice.is_some() {
        out.push(("cuts", None, cut, None));
    }
    if let Some(n) = many_left(s) {
        out.push(("quits", None, n, None));
    }
    if results(s, &meeting_quarter(s)).is_some_and(|(q, _)| q.profit < 0.0) {
        out.push(("loss", None, 0.0, None));
    }
    for (k, i) in [("pay", paid), ("tired", tired), ("step", waits)] {
        if i.is_some() {
            out.push((k, i, 0.0, None));
        }
    }
    if s.products.iter().any(|p| p.closing.is_none()) {
        out.push(("plan", None, 0.0, None));
    }
    out.push(("next", None, 0.0, None));
    let mut free = all.clone();
    let mut hands = Vec::new();
    for (k, who, v, vow) in out {
        if hands.len() == HANDS || free.is_empty() {
            break;
        }
        let at = match who {
            Some(i) => match free.iter().position(|x| *x == i) {
                Some(at) => at,
                None => continue,
            },
            None => s.rng().int(0.0, free.len() as f64 - 1.0) as usize,
        };
        let p = &s.people[free.swap_remove(at)];
        hands.push(StaffHand {
            id: p.id.clone(),
            name: p.name.clone(),
            role: p.role.clone(),
            k: k.into(),
            v: Num(v),
            vow,
            said: None,
        });
    }
    hands
}
/// Who goes up on stage: the quarter's medals, or people who never get one, those who've been here longest first.
fn winners(s: &GameState, kind: &str) -> Vec<StaffWinner> {
    let q = meeting_quarter(s);
    let stars = s.q_stars.as_ref().and_then(|all| all.get(&q));
    let stars = stars.cloned().unwrap_or_else(|| crate::allhands::stars(s));
    let one = |id: &str, name: &str, role: &str| StaffWinner {
        id: id.into(),
        name: name.into(),
        role: role.into(),
    };
    if kind == "top" {
        let mut best: Vec<_> = stars
            .iter()
            .filter(|x| s.people.iter().any(|p| p.id == x.id))
            .collect();
        best.sort_by(|a, b| b.pct.total_cmp(&a.pct));
        let best = best.iter().take(3);
        return best.map(|x| one(&x.id, &x.name, &x.role)).collect();
    }
    if kind != "quiet" {
        return Vec::new();
    }
    let unseen = |p: &&Person| {
        let star = |e: &crate::state::CareerEv| e.k == "star" && *s.day - *e.d < 365.0;
        !is_founder(p) && !p.log.iter().flatten().any(star)
    };
    let mut all: Vec<_> = s.people.iter().filter(unseen).collect();
    all.sort_by(|a, b| a.hired.total_cmp(&b.hired));
    let all = all.iter().take(3);
    all.map(|p| one(&p.id, &p.name, &p.role)).collect()
}

#[derive(Serialize)]
struct Meal {
    cost: f64,
    why: Option<FeedMessage>,
}
#[derive(Serialize)]
pub struct Plan {
    /// the quarter it's about
    quarter: String,
    /// why it can't be held
    why: Option<FeedMessage>,
    n: f64,
    food: Vec<Meal>,
    /// the news you'd rather not tell
    news: Option<StaffNews>,
    top: Vec<StaffWinner>,
    quiet: Vec<StaffWinner>,
    /// what dinner for everybody would cost
    dinner: f64,
    /// how trusting they are as they come in
    trust: f64,
}
fn trust(s: &GameState) -> f64 {
    let all = staff(s);
    let sum = all.iter().fold(0.0, |a, i| a + *s.people[*i].morale);
    round(20.0 + 0.4 * sum / all.len().max(1) as f64)
}
fn dinner(s: &GameState) -> f64 {
    events::indexed(s, DINNER * staff(s).len() as f64)
}
/// What an all-hands could be.
pub fn plan(s: &GameState) -> Plan {
    let usual = event_cost(s, "allhands");
    let food = FOOD.iter().map(|(times, _)| {
        let cost = round(usual * times);
        let why = short_of(s, cost);
        Meal { cost, why }
    });
    Plan {
        quarter: meeting_quarter(s),
        why: events::block(s, "allhands", None),
        n: staff(s).len() as f64,
        food: food.collect(),
        news: news(s),
        top: winners(s, "top"),
        quiet: winners(s, "quiet"),
        dinner: dinner(s),
        trust: trust(s),
    }
}

fn open(s: &GameState) -> bool {
    s.meeting.as_ref().is_some_and(|m| m.at != "done")
}
impl StaffMeeting {
    fn felt(&mut self, k: &str, d: f64) {
        stir(&mut self.mood, &mut self.peak, d, self.flat == Some(true));
        self.marks.push(StaffMark {
            k: k.to_owned(),
            v: Num(round(*self.mood * 10.0) / 10.0),
        });
    }
}
/// You walk to the front: it's paid, and who has a question and whether somebody brings up what you leave out are
/// settled, so that loading the game again changes nothing.
pub fn begin(s: &mut GameState, asks: &str, medals: &str, food: f64) -> Reply {
    if open(s) {
        return None;
    }
    let why = events::block(s, "allhands", None);
    if why.is_some() {
        return why;
    }
    let food = food.clamp(0.0, 2.0) as usize;
    let cost = round(event_cost(s, "allhands") * FOOD[food].0);
    let why = short_of(s, cost);
    if why.is_some() {
        return why;
    }
    let (q, trust, news) = (meeting_quarter(s), trust(s), news(s));
    let winners = winners(s, medals);
    let hands = if asks == "none" { Vec::new() } else { hands(s) };
    let speaks_up = match asks {
        "open" => 0.65,
        "paper" => 0.45,
        _ => 0.25,
    };
    let caught = s.rng().chance(speaks_up);
    let n = staff(s).len() as f64;
    let event = record(s, "allhands", None, cost);
    if let Some(e) = s.events.iter_mut().flatten().find(|e| e.id == event) {
        e.lift = Some(Num(0.0));
    }
    let party = food == 2 && news.as_ref().is_some_and(|x| x.k == "cuts");
    let mut m = StaffMeeting {
        day: s.day,
        q,
        event,
        at: "story".into(),
        asks: match asks {
            "open" | "paper" => asks.into(),
            _ => "none".into(),
        },
        medals: if winners.is_empty() {
            "none".into()
        } else {
            medals.into()
        },
        food: Num(food as f64),
        n: Num(n),
        cost: Num(cost),
        news,
        caught,
        winners,
        hands,
        mood: Num(trust),
        peak: Num(trust),
        ..Default::default()
    };
    // a party weeks after people lost their jobs
    m.felt("walk", if party { -4.0 } else { FOOD[food].1 });
    s.meeting = Some(m);
    None
}
/// The next choice. "skip" chooses nothing, here and in what's left.
pub fn step(s: &mut GameState, k: &str) -> Reply {
    if !open(s) {
        return None;
    }
    if k == "skip" {
        overnight(s);
    } else {
        beat(s, k);
    }
    None
}
/// A meeting left halfway ends by itself before the next day.
pub fn overnight(s: &mut GameState) {
    if let Some(m) = s.meeting.as_mut().filter(|m| m.at != "done") {
        m.flat = Some(true);
    }
    while open(s) {
        beat(s, "");
    }
}
fn nudge(s: &mut GameState, id: &str, d: f64) {
    if let Some(p) = s.people.iter_mut().find(|p| p.id == id) {
        set_morale(p, d);
    }
}
fn vow(s: &mut GameState, k: &str, who: Option<&StaffHand>) {
    let person = who.and_then(|h| s.people.iter().find(|p| p.id == h.id));
    let q = meeting_quarter(s);
    let v = match k {
        "pay" => person.map_or(0.0, |p| *p.salary),
        "step" => person.map_or(0.0, |p| *p.level),
        "quits" => staff(s).len() as f64 + 1.0,
        "next" => results(s, &q).map_or(0.0, |(q, _)| q.rev),
        _ => 0.0,
    };
    let personal = matches!(k, "pay" | "step" | "tired");
    let of = who.filter(|_| personal);
    // the same promise twice is one promise
    let whose = of.map(|h| h.id.clone());
    let again = |v: &Vow| v.kept.is_none() && v.k == k && v.who == whose;
    if s.vows.iter().flatten().any(again) {
        return;
    }
    let id = s.uid("vow");
    let all = s.vows.get_or_insert_default();
    all.push(Vow {
        id,
        day: s.day,
        due: Num(*s.day + DUE),
        k: k.into(),
        who: whose,
        name: of.map(|h| h.name.clone()),
        v: Num(v),
        ..Default::default()
    });
    let extra = all.len().saturating_sub(VOWS_KEPT);
    all.drain(..extra);
}
/// What a question is about: a broken promise is about what was promised.
fn about(s: &GameState, h: &StaffHand) -> String {
    let all = s.vows.iter().flatten();
    let old = all.into_iter().find(|v| h.vow.as_ref() == Some(&v.id));
    old.map_or_else(|| h.k.clone(), |v| v.k.clone())
}
fn beat(s: &mut GameState, k: &str) {
    let Some(mut m) = s.meeting.take() else {
        return;
    };
    match m.at.as_str() {
        "story" => story(s, &mut m, k),
        "pick" => {
            let i = k.parse::<usize>().unwrap_or(0);
            let free = |i: usize| m.hands.get(i).is_some_and(|h| h.said.is_none());
            let i = if free(i) {
                Some(i)
            } else {
                (0..m.hands.len()).find(|i| free(*i))
            };
            m.now = i.map(|i| Num(i as f64));
            m.at = if i.is_some() { "answer" } else { "close" }.into();
        }
        "answer" => answer(s, &mut m, k),
        "close" => close(s, &mut m, k),
        _ => {}
    }
    s.meeting = Some(m);
}
fn story(s: &mut GameState, m: &mut StaffMeeting, k: &str) {
    m.story = Some(k.into());
    // bad news explained with care does half the harm (Greenberg 1990); the same news found out does more
    match (m.news.as_ref().map(|n| n.k.as_str()), k) {
        (Some("cuts"), "straight") => m.felt("straight", 14.0),
        (Some(_), "straight") => m.felt("straight", 10.0),
        (Some(_), "spin") => m.felt("spin", -6.0),
        (Some(_), "hide") if m.caught => m.felt("caught", -18.0),
        (Some(_), "hide") => m.felt("hide", 5.0),
        (None, "straight") => m.felt("straight", 8.0),
        (None, "spin") => {
            // the best is yet to come: say it, and it has to
            m.felt("spin", 11.0);
            vow(s, "next", None);
            m.vows = Num(*m.vows + 1.0);
        }
        _ => m.felt("told", 3.0),
    }
    if m.medals != "none" {
        let quiet = m.medals == "quiet";
        m.felt("medals", if quiet { 5.0 } else { 7.0 });
        for w in m.winners.clone() {
            nudge(s, &w.id, if quiet { 5.0 } else { 2.0 });
        }
    }
    if m.asks == "none" {
        m.felt("silence", -10.0);
    }
    m.at = if m.hands.is_empty() { "close" } else { "pick" }.into();
}
fn answer(s: &mut GameState, m: &mut StaffMeeting, k: &str) {
    let at = m.now.take().map_or(0, |i| *i as usize);
    let Some(h) = m.hands.get_mut(at) else {
        m.at = "close".into();
        return;
    };
    h.said = Some(k.into());
    let h = h.clone();
    let hard = matches!(h.k.as_str(), "broken" | "cuts" | "loss");
    // without a name it's easier to ask, and the answer reaches nobody in particular
    let (paper, quiet) = (m.asks == "paper", 0.7);
    let of = |d: f64| if paper { d * quiet } else { d };
    if let Some(id) = &h.vow {
        let old = s.vows.iter_mut().flatten().find(|v| v.id == *id);
        if let Some(v) = old {
            v.said = Some(true);
        }
    }
    match k {
        "honest" => {
            m.felt("honest", of(if hard { 9.0 } else { 5.0 }));
            nudge(s, &h.id, -3.0);
        }
        "promise" => {
            m.felt("promise", of(if h.k == "broken" { 4.0 } else { 12.0 }));
            nudge(s, &h.id, 4.0);
            let k = about(s, &h);
            vow(s, &k, Some(&h));
            m.vows = Num(*m.vows + 1.0);
        }
        "dodge" => {
            m.felt("dodge", of(if hard { -15.0 } else { -10.0 }));
            nudge(s, &h.id, -5.0);
        }
        _ => m.felt("answer", 2.0),
    }
    m.asked = Num(*m.asked + 1.0);
    let more = m.hands.iter().any(|h| h.said.is_none());
    let next = if more && *m.asked < ROUNDS {
        "pick"
    } else {
        "close"
    };
    m.at = next.into();
}
fn close(s: &mut GameState, m: &mut StaffMeeting, k: &str) {
    m.close = Some(k.into());
    match k {
        "change" => {
            // whatever nobody got to ask is what's on most of the notes
            let left = m.hands.iter().find(|h| h.said.is_none()).cloned();
            let k = left.as_ref().map_or("next".into(), |h| about(s, h));
            vow(s, &k, left.as_ref());
            m.vows = Num(*m.vows + 1.0);
            m.note = Some(k);
            m.felt("change", 9.0);
        }
        "dinner" if *s.cash >= dinner(s) => {
            let cost = dinner(s);
            let note = format!("Dinner after the all-hands ({} people)", *m.n);
            crate::money::spend(s, "Office|Perks", cost, note, true);
            m.cost = Num(*m.cost + cost);
            m.felt("dinner", 10.0);
        }
        _ => m.felt("work", 1.0),
    }
    finish(s, m);
}
/// Monday morning: what they remember becomes their morale for the quarter.
fn finish(s: &mut GameState, m: &mut StaffMeeting) {
    m.at = "done".into();
    let score = remembered(*m.peak, *m.mood);
    let lift = round((score - 50.0) / 10.0).clamp(LIFT.0, LIFT.1);
    m.score = Some(Num(score));
    m.lift = Some(Num(lift));
    let mut all = s.events.iter_mut().flatten();
    if let Some(e) = all.find(|e| e.id == m.event) {
        e.lift = Some(Num(lift));
    }
    let kind = if lift > 0.0 {
        "good"
    } else if lift < 0.0 {
        "bad"
    } else {
        ""
    };
    let head = msg("The {{q}} all-hands", &[("q", m.q.clone().into())]);
    let sign = if lift < 0.0 { "−" } else { "+" };
    let body = msg(
        "{{n}} people, {{v1}}. They left trusting you {{score}} out of 100. Morale {{lift}}, fading over {{days}} days.",
        &[
            ("n", (*m.n).into()),
            ("v1", euros(*m.cost).into()),
            ("score", score.into()),
            ("lift", format!("{sign}{}", lift.abs()).into()),
            ("days", 90.0.into()),
        ],
    );
    feed(s, kind, head, body, None, None);
}

/// Whether a promise has been kept: nothing while there's still time.
fn kept(s: &GameState, v: &Vow) -> Option<bool> {
    let due = *s.day >= *v.due;
    let who = || {
        let id = v.who.as_ref()?;
        s.people.iter().find(|p| p.id == *id)
    };
    let done = match v.k.as_str() {
        "pay" => who()?.salary.0 > *v.v * 1.03,
        "step" => who()?.level.0 > *v.v,
        "tired" => return due.then(|| who().is_some_and(|p| *p.fatigue < 45.0)),
        "cuts" => {
            if job_cuts_since(s, *v.day + 1.0) > 0.0 || s.layoff_notice.is_some() {
                return Some(false);
            }
            return due.then_some(true);
        }
        "quits" => staff(s).len() as f64 >= *v.v,
        "plan" => {
            let all = s.products.iter().flat_map(|p| &p.features);
            all.into_iter()
                .any(|f| f.shipped.is_some_and(|d| *d > *v.day))
        }
        "loss" | "next" => {
            if !due {
                return None;
            }
            let last = quarters(s).get(1).and_then(|q| Quarter::new(s, q));
            let last = last.or_else(|| Quarter::new(s, &quarters(s)[0]));
            last.is_some_and(|q| {
                if v.k == "loss" {
                    q.profit >= 0.0
                } else {
                    q.rev > *v.v
                }
            })
        }
        _ => true,
    };
    if done {
        Some(true)
    } else {
        due.then_some(false)
    }
}
/// Promises come due: everybody hears about the ones you broke, and remembers the ones you kept.
pub fn promises(s: &mut GameState) {
    let pending = |v: &Vow| v.kept.is_none();
    if !s.vows.iter().flatten().any(pending) {
        return;
    }
    let mut all = s.vows.take().unwrap_or_default();
    // whoever you promised it to isn't here any more
    all.retain(|v| {
        let here = |id: &String| s.people.iter().any(|p| p.id == *id);
        v.kept.is_some() || v.who.as_ref().is_none_or(here)
    });
    for v in all.iter_mut().filter(|v| v.kept.is_none()) {
        let Some(ok) = kept(s, v) else { continue };
        v.kept = Some(ok);
        v.end = Some(s.day);
        let who: FeedMessage = said(v);
        let (kind, head) = if ok {
            ("good", is("You kept your promise"))
        } else {
            ("bad", is("You broke a promise"))
        };
        let body = if ok {
            msg(
                "At the all-hands you said: {{promise}} You did it, and people noticed.",
                &[("promise", who.into())],
            )
        } else {
            msg(
                "At the all-hands you said: {{promise}} It didn't happen. Everybody's morale suffers for months, and somebody will bring it up at the next one.",
                &[("promise", who.into())],
            )
        };
        feed(s, kind, head, body, None, None);
    }
    s.vows = Some(all);
}
/// A promise, in words.
pub fn said(v: &Vow) -> FeedMessage {
    let name = || {
        let n = v.name.as_deref().unwrap_or_default();
        [("name", crate::leavers::first_word(n).into())]
    };
    match v.k.as_str() {
        "pay" => msg("“{{name}} gets a raise.”", &name()),
        "step" => msg("“{{name}} gets that promotion.”", &name()),
        "tired" => msg("“{{name}} gets a proper rest.”", &name()),
        "cuts" => is("“Nobody else loses their job this quarter.”"),
        "quits" => is("“Next quarter there will be more of us than today.”"),
        "loss" => is("“We'll be back in profit by next quarter.”"),
        "plan" => is("“You'll see a new feature out by next quarter.”"),
        _ => is("“Next quarter we'll sell more than this one.”"),
    }
}
/// What kept and broken promises do to someone's morale today. A promise broken costs more trust than one kept wins
/// (Robinson 1996).
pub fn word(s: &GameState, p: &Person) -> f64 {
    let all = s.vows.iter().flatten();
    let sum = all.fold(0.0, |a, v| {
        let (Some(ok), Some(end)) = (v.kept, v.end) else {
            return a;
        };
        if *p.hired > *end {
            return a;
        }
        let (most, days) = if ok { KEPT } else { BROKEN };
        a + most * (1.0 - (*s.day - *end) / days).clamp(0.0, 1.0)
    });
    sum.clamp(-8.0, 3.0)
}
/// The promises still to keep, and the broken ones, newest first, in words.
#[derive(Serialize)]
pub struct Promise {
    id: String,
    said: FeedMessage,
    due: Num,
    kept: Option<bool>,
}
pub fn list(s: &GameState) -> Vec<Promise> {
    let all = s.vows.iter().flatten().rev();
    let fresh = |v: &&Vow| v.end.is_none_or(|d| *s.day - *d < 180.0);
    let one = |v: &Vow| Promise {
        id: v.id.clone(),
        said: said(v),
        due: v.due,
        kept: v.kept,
    };
    all.filter(fresh).map(one).collect()
}
