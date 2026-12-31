//! What the Client work screen shows: the offers for each team, the jobs under way, the rules for new work and what
//! the sales autopilot would take next.
use serde::Serialize;

use crate::clients::{Desk, Policy, decides, jobs_of, next_share, pay_for, pick, policy, seller};
use crate::contracts::{eta, penalty, percent, share_of, total_share, traits};
use crate::data::TECH_K;
use crate::feed::msg;
use crate::js::{pow, round};
use crate::money::demand;
use crate::offers::{Arrivals, arrivals};
use crate::premises::{agrees, bend, typical_bend};
use crate::state::{Contract, FeedMessage, GameState, Offer, Person};

#[derive(Serialize)]
struct Seller {
    id: String,
    name: String,
    skill: f64,
}
/// Who decides about client work.
#[derive(Serialize)]
struct Decides {
    name: String,
    role: FeedMessage,
    skill: f64,
}
/// How readily a client moves a deadline, from 0 to 1.
#[derive(Serialize)]
struct Bend {
    v: f64,
    /// from working with them, not from their kind
    known: bool,
}
#[derive(Serialize)]
struct TeamWork {
    id: String,
    /// the teams new client work goes to
    client: bool,
    allowed: bool,
    jobs: usize,
    limit: f64,
    /// the part of its time on client jobs, and the days until it is done with them
    committed: f64,
    free: f64,
    /// the part the next job gets, on a team with its own percentages
    next: Option<f64>,
}
#[derive(Serialize)]
struct Job {
    id: String,
    team: Option<String>,
    share: f64,
    eta: Option<f64>,
    pct: f64,
    bend: Bend,
}
/// A part of a job: what it uses, how well the best of your team knows it, and what they would learn.
#[derive(Serialize)]
struct Part {
    kind: String,
    share: f64,
    tech: Option<String>,
    level: Option<f64>,
    gain: f64,
}
/// How good the best of a team is at the main part of a job.
#[derive(Serialize)]
struct Fit {
    team: String,
    ok: bool,
    best: f64,
}
#[derive(Serialize)]
struct Trait {
    l: FeedMessage,
    good: bool,
}
#[derive(Serialize)]
struct Open {
    id: String,
    pay: f64,
    /// what being late costs, a day
    penalty: f64,
    parts: Vec<Part>,
    fits: Vec<Fit>,
    bend: Bend,
    /// how they negotiate and pay, once you've worked for them
    traits: Option<Vec<Trait>>,
    /// why no client team may take it by the rules
    blocked: Option<Vec<FeedMessage>>,
}
/// What the client may be asked to change.
#[derive(Serialize)]
struct Asks {
    price: bool,
    time: bool,
    pay: bool,
}
/// The rules for new work, with the usual ones where you set nothing.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Rules {
    max_jobs: f64,
    max_share: f64,
    min_day: f64,
    min_days: f64,
    max_days: f64,
    risk: String,
    neg: Asks,
    teams: Vec<String>,
    spread: &'static str,
}
impl From<Policy> for Rules {
    fn from(p: Policy) -> Self {
        Self {
            max_jobs: p.most_jobs,
            max_share: p.most_share,
            min_day: p.day,
            min_days: p.days.0,
            max_days: p.days.1,
            risk: p.risk,
            neg: Asks {
                price: p.price,
                time: p.time,
                pay: p.pay,
            },
            teams: p.teams,
            spread: if p.fill { "fill" } else { "even" },
        }
    }
}
#[derive(Serialize)]
pub struct Page {
    /// how much work the economy brings this year, 1 being an ordinary one
    demand: f64,
    arrivals: Arrivals,
    seller: Option<Seller>,
    policy: Rules,
    decides: Option<Decides>,
    /// what the autopilot would take today, or why nothing
    pick: Option<String>,
    why: Option<FeedMessage>,
    teams: Vec<TeamWork>,
    jobs: Vec<Job>,
    offers: Vec<Open>,
}

/// What you know of a client: their own habit once you've worked with them, or the usual one for their kind.
fn known_bend(s: &GameState, client: &str, kind: &str, big: bool) -> Bend {
    match s.clients.get(client) {
        Some(c) if c.flex_known == Some(true) || *c.gigs > 0.0 => Bend {
            v: bend(c),
            known: true,
        },
        Some(c) => Bend {
            v: typical_bend(&c.type_, c.big),
            known: false,
        },
        None => Bend {
            v: typical_bend(kind, big),
            known: false,
        },
    }
}
fn job(s: &GameState, c: &Contract) -> Job {
    let on = share_of(s, &c.id);
    Job {
        id: c.id.clone(),
        team: on.map(|(t, _)| s.teams[t].id.clone()),
        share: on.map_or(0.0, |x| x.1),
        eta: on.and_then(|(_, now)| eta(s, c, now, Some(now))),
        pct: percent(c),
        bend: known_bend(s, &c.client, &c.ctype, c.big == Some(true)),
    }
}
fn team_work(s: &GameState, pol: &Policy, t: usize) -> TeamWork {
    let team = &s.teams[t];
    let on = |c: &Contract| share_of(s, &c.id).filter(|(at, _)| *at == t);
    let ends = |c: &Contract| {
        on(c).map_or(0.0, |(_, now)| {
            let left = (*c.dl - (*s.day - *c.start)).max(0.0);
            eta(s, c, now, Some(now)).unwrap_or(left)
        })
    };
    let jobs = team.alloc.iter().filter(|a| a.target.kind == "contract");
    TeamWork {
        id: team.id.clone(),
        client: crate::clients::client_team(team),
        allowed: pol.allows(team),
        jobs: jobs_of(s, t),
        limit: pol.limit(team),
        committed: jobs.fold(0.0, |a, x| a + *x.share) / total_share(&team.alloc),
        free: s.contracts.iter().map(ends).fold(0.0, f64::max),
        next: next_share(team),
    }
}
/// What a job is made of, the largest part first. [M57] Practice closes the gap to 100 a little every day.
fn parts(s: &GameState, desk: &Desk, o: &Offer) -> Vec<Part> {
    let team = s.teams.iter().find(|t| t.id == "t0");
    let people: Vec<&Person> = team
        .map(|t| desk.crew.members(t))
        .into_iter()
        .flatten()
        .map(|i| &s.people[i])
        .collect();
    let mut all: Vec<_> = o.mix.iter().filter(|(_, w)| ***w > 0.0).collect();
    all.sort_by(|a, b| b.1.total_cmp(a.1));
    let part = |(kind, w): (&String, &crate::json::Num)| {
        let tech = crate::clients::task_tech(o, kind).filter(|t| !t.is_empty());
        let level = tech.as_deref().map(|tech| {
            let of = people.iter().map(|p| crate::crew::tech_level(p, tech));
            of.fold(0.0, f64::max)
        });
        let learnt = 1.0 - pow(1.0 - TECH_K, *o.d * **w);
        Part {
            kind: kind.clone(),
            share: **w,
            gain: level.map_or(0.0, |v| round((100.0 - v) * learnt)),
            tech,
            level,
        }
    };
    all.into_iter().map(part).collect()
}
fn open(s: &mut GameState, desk: &mut Desk, pol: &Policy, clients: &[usize], o: &Offer) -> Open {
    let mut blocked: Option<Vec<FeedMessage>> = None;
    let mut free = false;
    for t in clients {
        let why = pol.objections(s, desk, o, *t);
        free |= why.is_empty();
        blocked.get_or_insert(why);
    }
    let fits = (0..s.teams.len()).map(|t| {
        let best = desk.best(s, t, o);
        Fit {
            team: s.teams[t].id.clone(),
            ok: best >= *o.need * 0.9,
            best,
        }
    });
    let fits = fits.collect();
    Open {
        id: o.id.clone(),
        pay: pay_for(s, o),
        penalty: penalty(Some(o.big), &o.client),
        parts: parts(s, desk, o),
        fits,
        bend: known_bend(s, &o.client, &o.ctype, o.big),
        traits: s.clients.contains_key(&o.client).then(|| {
            let all = traits(s, &o.client).into_iter();
            all.map(|(l, good)| Trait {
                l: msg(l, &[]),
                good,
            })
            .collect()
        }),
        blocked: (!free).then(|| blocked.unwrap_or_default()),
    }
}
/// Why the autopilot takes nothing today.
fn idle(
    s: &mut GameState,
    desk: &mut Desk,
    pol: &Policy,
    teams: &[TeamWork],
    sells: bool,
) -> FeedMessage {
    let plain = |key: &str| msg(key, &[]);
    if !sells {
        return plain("No salesperson: hire one to run it.");
    }
    if !teams.iter().any(|t| t.client) {
        return plain("No client team: make a team responsible for client work.");
    }
    let able: Vec<usize> = (0..teams.len())
        .filter(|t| teams[*t].client && teams[*t].allowed)
        .collect();
    let Some(first) = able.first() else {
        return plain("No client team is allowed by the policy.");
    };
    let full = |t: &TeamWork| t.jobs as f64 >= t.limit;
    if able.iter().all(|t| full(&teams[*t])) {
        if able.len() > 1 {
            return msg(
                "All {{length}} client teams are at their limit.",
                &[("length", able.len().into())],
            );
        }
        let n = teams[*first].jobs;
        let many = if n == 1 { "" } else { "s" };
        return msg(
            "{{name}} has {{v1}} job{{v2}}: the limit.",
            &[
                ("name", s.teams[*first].name.as_str().into()),
                ("v1", n.into()),
                ("v2", many.into()),
            ],
        );
    }
    if s.offers.is_empty() {
        return plain("No offers open.");
    }
    let next = crate::clients::next_team(s, pol).map_or(*first, |x| x.0);
    let offers: Vec<Offer> = s
        .offers
        .iter()
        .filter(|o| o.skip != Some(true))
        .cloned()
        .collect();
    let blocked = |o: &&Offer| !pol.objections(s, desk, o, next).is_empty();
    match offers.iter().filter(blocked).count() {
        0 => plain("Nothing open fits the rules right now."),
        1 => plain("1 open offer blocked by the intake policy."),
        n => msg(
            "{{n}} open offers blocked by the intake policy.",
            &[("n", n.into())],
        ),
    }
}
pub fn page(s: &mut GameState) -> Page {
    let mut desk = Desk::new(s);
    let pol = policy(s);
    let who = seller(s, &mut desk.crew);
    let teams: Vec<TeamWork> = (0..s.teams.len()).map(|t| team_work(s, &pol, t)).collect();
    let on = s.auto_clients.as_ref().is_some_and(|a| a.on);
    let next = who
        .filter(|_| on)
        .and_then(|_| pick(s, &mut desk, &pol))
        .map(|(o, _)| o.id);
    let why = (on && next.is_none()).then(|| idle(s, &mut desk, &pol, &teams, who.is_some()));
    let of = |allowed: bool| -> Vec<usize> {
        (0..teams.len())
            .filter(|t| teams[*t].client && (teams[*t].allowed || !allowed))
            .collect()
    };
    let mut clients = of(true);
    if clients.is_empty() {
        clients = of(false);
    }
    let offers = s.offers.clone();
    let offers = offers.iter().map(|o| open(s, &mut desk, &pol, &clients, o));
    let offers = offers.collect();
    let head = decides(s).map(|(i, role)| Decides {
        name: s.people[i].name.clone(),
        role: msg(role, &[]),
        skill: round(0.5 * *s.people[i].lead + 0.5 * *s.people[i].sk[3]),
    });
    Page {
        demand: demand(s.year()),
        arrivals: arrivals(s),
        seller: who.map(|i| Seller {
            id: s.people[i].id.clone(),
            name: s.people[i].name.clone(),
            skill: round(*s.people[i].sk[3]),
        }),
        decides: head,
        pick: next,
        why,
        teams,
        jobs: s.contracts.iter().map(|c| job(s, c)).collect(),
        offers,
        policy: pol.into(),
    }
}

/// Another job of the team: its days left, and the days to finish it now and with the new one.
#[derive(Serialize)]
struct Slower {
    id: String,
    left: f64,
    now: Option<f64>,
    after: Option<f64>,
}
/// Giving a job to a team, with a part of its time.
#[derive(Serialize)]
pub struct Quote {
    /// working days; nothing when nobody can do it
    days: Option<f64>,
    /// what the rules say against it
    against: Vec<FeedMessage>,
    others: Vec<Slower>,
}
pub fn quote(s: &mut GameState, id: &str, team: &str, share: f64) -> Option<Quote> {
    let o = s.offers.iter().find(|o| o.id == id)?.clone();
    let t = s.teams.iter().position(|t| t.id == team)?;
    let (mut desk, pol) = (Desk::new(s), policy(s));
    let slower = |c: &Contract| {
        let (_, now) = share_of(s, &c.id).filter(|(at, _)| *at == t)?;
        Some(Slower {
            id: c.id.clone(),
            left: *c.dl - (*s.day - *c.start),
            now: eta(s, c, now, Some(now)),
            after: eta(s, c, now * (1.0 - share), Some(now)),
        })
    };
    let others = s.contracts.iter().filter_map(slower).collect();
    Some(Quote {
        days: Some(desk.days(s, &o, t, share)).filter(|d| d.is_finite()),
        against: pol.objections(s, &mut desk, &o, t),
        others,
    })
}
/// The chance that a client gives you some more days.
pub fn more_time(s: &GameState, id: &str, days: f64) -> f64 {
    let k = s.contracts.iter().find(|c| c.id == id);
    let ask = |k: &Contract| Some(agrees(*s.day, k, s.clients.get(&k.client)?, days));
    k.and_then(ask).unwrap_or(0.0)
}
