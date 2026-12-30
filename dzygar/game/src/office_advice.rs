//! When desks run out, the heads of People and Finance suggest an office (`src/engine/officeAdvice.ts`).
use crate::careers::role_label;
use crate::crew::{department, is_founder};
use crate::desks::{need, room, used, used_all};
use crate::feed::{FeedText, feed, msg};
use crate::js::{euros, fixed, pow, round};
use crate::leavers::first_word;
use crate::state::{FeedMessage, GameState, Office, OfficeListing, Person};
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

/// Desks kept for people on their way: moves and hires waiting for a permit.
fn pending(s: &GameState, o: &Office) -> f64 {
    let mut n = 0.0;
    for x in s.permits.iter().flatten() {
        if x.kind == "move" && x.office.as_ref() == Some(&o.id) {
            let p = s.people.iter().find(|p| Some(&p.id) == x.pid.as_ref());
            n += p.map_or(0.0, |p| need(p.mode.as_deref().filter(|m| *m != "remote")));
        } else if x.kind == "hire"
            && let Some(h) = &x.hire
            && h.office.as_ref().unwrap_or(&s.hq) == &o.id
        {
            n += need(Some(&h.mode));
        }
    }
    n
}
/// Desks left in an office after open posts and people on their way.
pub fn room_in(s: &GameState, o: &Office) -> f64 {
    if o.sublet.as_ref().is_some_and(|x| x.whole == Some(true)) {
        return 0.0;
    }
    let here = s
        .jobs
        .iter()
        .filter(|j| j.office.as_ref().unwrap_or(&s.hq) == &o.id);
    let posts = here.fold(0.0, |a, j| {
        a + need(Some(&j.remote)) * j.count.map_or(1.0, |c| c.0)
    });
    room(s, o) - used(s, o) - posts - pending(s, o)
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
pub struct Offer {
    pub office: OfficeListing,
    pub upfront: f64,
    pub monthly: f64,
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
        let left = s.offices.iter().fold(0.0, |a, o| a + room_in(s, o));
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
    /// The best office to buy for the team.
    pub fn best(&self, s: &GameState) -> Option<Offer> {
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
        let best = sale.min_by(|a, b| {
            let (a, b) = (key(a), key(b));
            let order = a.iter().zip(&b).map(|(x, y)| x.total_cmp(y));
            order.fold(std::cmp::Ordering::Equal, std::cmp::Ordering::then)
        })?;
        let (price, down) = (*best.price, 0.4);
        let loan = round(price * (1.0 - down));
        Some(Offer {
            office: best.clone(),
            upfront: round(price * down + price * 0.1),
            monthly: if loan == 0.0 {
                0.0
            } else {
                round(annuity(loan, office_rate(s), 180.0))
            },
        })
    }
}
/// Desks in all the offices.
pub fn total(s: &GameState) -> f64 {
    s.offices.iter().fold(0.0, |a, o| a + room(s, o))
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
    let who = match (lead(s, "people"), lead(s, "finance")) {
        (Some(a), Some(b)) => msg(
            "{{v0}} and {{v1}}",
            &[
                ("v0", speaker(a, "Head of People").into()),
                ("v1", speaker(b, "CFO").into()),
            ],
        ),
        (Some(a), None) => speaker(a, "Head of People"),
        (None, Some(b)) => speaker(b, "CFO"),
        (None, None) => msg("Your team", &[]),
    };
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
