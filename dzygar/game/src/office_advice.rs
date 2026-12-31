//! When desks run out, the heads of People and Finance suggest an office (`src/engine/officeAdvice.ts`).
use serde::Serialize;

use crate::careers::role_label;
use crate::crew::{department, is_founder};
use crate::desks::{need, room, used_all};
use crate::feed::{FeedText, feed, msg};
use crate::js::{euros, fixed, pow};
use crate::leavers::first_word;
use crate::premises::mortgage;
use crate::state::{FeedMessage, GameState, OfficeListing, Person};
use crate::tables::interp;

/// The top of the managers' ladder.
const TOP: f64 = 7.0;
/// Days before they say it again.
const AGAIN: f64 = 90.0;

fn chief(p: &Person) -> bool {
    p.track == "mgr" && *p.level >= TOP
}
fn lead<'a>(s: &'a GameState, dept: &str) -> Option<&'a Person> {
    let free = |p: &&Person| {
        let leaving = p.notice.is_some_and(|d| *d != 0.0);
        !is_founder(p) && !leaving && department(&p.role) == dept
    };
    let best = |p: &Person| p.sk.iter().fold(f64::MIN, |a, v| a.max(v.0));
    let pick = |chiefs: bool| {
        let key = |p: &Person| {
            let second = if chiefs { *p.lead } else { best(p) };
            (if chiefs { *p.level } else { *p.lead }, second)
        };
        let better = |a: (f64, f64), b: (f64, f64)| a.0 > b.0 || (a.0 == b.0 && a.1 > b.1);
        let all = s.people.iter().filter(free);
        all.filter(|p| !chiefs || chief(p))
            .reduce(|a, b| if better(key(b), key(a)) { b } else { a })
    };
    pick(true).or_else(|| pick(false))
}
fn speaker(p: &Person, title: &str) -> FeedMessage {
    let role = if chief(p) { title } else { role_label(&p.role) };
    msg(
        "{{name}} ({{role}})",
        &[
            ("name", first_word(&p.name).into()),
            ("role", msg(role, &[]).into()),
        ],
    )
}

/// Equal monthly payments for a loan.
pub fn annuity(amount: f64, yearly: f64, months: f64) -> f64 {
    let r = yearly / 12.0;
    if r == 0.0 {
        amount / months
    } else {
        (amount * r) / (1.0 - pow(1.0 + r, -months))
    }
}
/// Interest on office mortgages by year.
pub fn office_rate(s: &GameState) -> f64 {
    let path = [
        (1998.0, 6.5),
        (2003.0, 4.5),
        (2008.0, 6.5),
        (2013.0, 5.0),
        (2016.0, 3.0),
        (2021.0, 2.5),
        (2023.0, 5.0),
        (2025.0, 4.2),
    ];
    interp(&path.to_vec(), s.year_part()) / 100.0
}

/// An office for sale that would do, and what it costs with a mortgage.
#[derive(Serialize)]
pub struct Offer {
    #[serde(rename = "id", serialize_with = "id_of")]
    pub office: OfficeListing,
    pub upfront: f64,
    pub monthly: f64,
    /// why the bank won't lend for it
    why: Option<FeedMessage>,
}
fn id_of<S: serde::Serializer>(l: &OfficeListing, out: S) -> Result<S::Ok, S::Error> {
    out.serialize_str(&l.id)
}
/// Where the company stands with desks.
pub struct Desks {
    pub short: bool,
    /// free today, before the open posts
    pub free: f64,
    /// taken by the open posts
    pub promised: f64,
    /// more desks for the posts and the next hires
    pub needed: f64,
}
impl Desks {
    pub fn new(s: &GameState) -> Self {
        let none = s.offices.is_empty();
        let free = if none { 0.0 } else { total(s) - used_all(s) };
        let left = s
            .offices
            .iter()
            .fold(0.0, |a, o| a + crate::posting::room(s, o));
        let promised = s.jobs.iter().fold(0.0, |a, j| {
            a + need(Some(&j.remote)) * j.count.map_or(1.0, |c| c.0)
        });
        Self {
            short: s.company.is_some() && !none && (left <= 0.0 || free < 1.0),
            free,
            promised,
            needed: (promised + 4.0 - free).ceil().max(1.0),
        }
    }
    /// " (2.5 already promised to open posts)"
    pub fn posts(&self) -> FeedText {
        if self.promised == 0.0 {
            return "".into();
        }
        let n = fixed(self.promised, 1).into();
        msg(" ({{n}} already promised to open posts)", &[("n", n)]).into()
    }
    /// The offices to buy for the team, the best first.
    fn options(&self, s: &GameState, n: usize) -> Vec<Offer> {
        let main = s.headquarters().or(s.offices.first()).map(|o| &o.city);
        let key = |l: &OfficeListing| {
            let fit = if *l.desks >= self.needed {
                0.0
            } else {
                1_000.0 + (*l.desks - self.needed).abs()
            };
            let abroad = f64::from(Some(&l.city) != main);
            [fit, abroad, *l.price / l.desks.max(1.0)]
        };
        let sale = s.office_market.iter();
        let sale = sale.filter(|l| l.kind == "office" && *l.expires > *s.day);
        let mut sale: Vec<_> = sale.map(|l| (key(l), l)).collect();
        sale.sort_by(|(a, _), (b, _)| {
            let order = a.iter().zip(b).map(|(x, y)| x.total_cmp(y));
            order.fold(std::cmp::Ordering::Equal, std::cmp::Ordering::then)
        });
        let offer = |l: &OfficeListing| {
            let m = mortgage(s, *l.price, 0.4, 15.0);
            Offer {
                office: l.clone(),
                upfront: m.upfront,
                monthly: m.pay,
                why: m.why,
            }
        };
        sale.into_iter().take(n).map(|(_, l)| offer(l)).collect()
    }
    pub fn best(&self, s: &GameState) -> Option<Offer> {
        self.options(s, 1).pop()
    }
}
/// Desks in all the offices.
pub fn total(s: &GameState) -> f64 {
    s.offices.iter().fold(0.0, |a, o| a + room(s, o))
}

/// What the heads of People and Finance say when desks run out.
#[derive(Serialize)]
pub struct Advice {
    who: Option<FeedMessage>,
    free: f64,
    posts: FeedText,
    needed: f64,
    options: Vec<Offer>,
}
pub fn advice(s: &GameState, desks: &Desks) -> Option<Advice> {
    desks.short.then(|| Advice {
        who: speakers(s),
        free: desks.free.max(0.0),
        posts: desks.posts(),
        needed: desks.needed,
        options: desks.options(s, 3),
    })
}
/// The heads of People and Finance, or whoever does it best there.
fn speakers(s: &GameState) -> Option<FeedMessage> {
    let people = lead(s, "people").map(|p| speaker(p, "Head of People"));
    let finance = lead(s, "finance").map(|p| speaker(p, "CFO"));
    match (people, finance) {
        (Some(a), Some(b)) => Some(msg(
            "{{v0}} and {{v1}}",
            &[("v0", a.into()), ("v1", b.into())],
        )),
        (a, b) => a.or(b),
    }
}

pub fn office_advice(s: &mut GameState) {
    if s.company.is_none() {
        return;
    }
    let desks = Desks::new(s);
    if !desks.short {
        s.office_advice_at = None;
        return;
    }
    if s.office_advice_at.is_some_and(|d| *s.day - *d < AGAIN) {
        return;
    }
    s.office_advice_at = Some(s.day);
    let who = speakers(s).unwrap_or_else(|| msg("Your team", &[]));
    let option = desks.best(s).map_or_else(
        || {
            msg(
                "No office is for sale right now: search the listings or lease space.",
                &[],
            )
        },
        |x| {
            msg(
                "Best option on the market: {{name}}, {{desks}} desks, {{price}} ({{upfront}} upfront, {{monthly}}/month).",
                &[
                    ("name", x.office.name.into()),
                    ("desks", (*x.office.desks).into()),
                    ("price", euros(*x.office.price).into()),
                    ("upfront", euros(x.upfront).into()),
                    ("monthly", euros(x.monthly).into()),
                ],
            )
        },
    );
    let body = msg(
        "{{who}}: {{free}} desks free for {{people}} people{{posts}}. You need about {{needed}} more desks for open roles and planned growth. {{cand}} Buy for your team to use, not as an investment. Open Company → Offices.",
        &[
            ("who", who.clone().into()),
            ("free", desks.free.max(0.0).into()),
            ("people", (s.people.len() as f64).into()),
            ("posts", desks.posts().into()),
            ("needed", desks.needed.into()),
            ("cand", option.into()),
        ],
    );
    let head = msg("Office space is running short", &[]);
    feed(s, "bad", head, body, None, Some(who));
}
