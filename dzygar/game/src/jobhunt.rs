//! Looking for a job, reviews, promotions and layoffs in your day job (`src/engine/career.ts`).
use serde::Serialize;
use serde_json::json;

use crate::actions::Reply;
use crate::clients::logistic;
use crate::contracts::{job_title, level_in};
use crate::crew::tech_level;
use crate::dayjob::{pay_text, payday, personal};
use crate::feed::{ask_by, feed_by, msg};
use crate::js::{euros, pow, round};
use crate::json::Num;
use crate::living::{band, market_pay};
use crate::money::demand;
use crate::payreview::pay_draw;
use crate::state::{
    Client, CvJobRole, Employment, GameState, GameStateApplication, JobOffer, Opening, Person,
};
use crate::tables::{City, tables};

/// The skill each level asks for.
const NEED: [f64; 9] = [15.0, 40.0, 60.0, 80.0, 85.0, 90.0, 94.0, 97.0, 99.0];
const TOP: f64 = 8.0;
const SKILLS: [&str; 7] = [
    "Programming",
    "Design",
    "Operations",
    "Sales",
    "Reliability",
    "Security",
    "Databases",
];
/// Countries that hire remotely, the biggest first.
const ABROAD: [&str; 20] = [
    "US", "GB", "DE", "NL", "CH", "IE", "CA", "SE", "IL", "AU", "FR", "DK", "NO", "SG", "AE", "FI",
    "AT", "BE", "LU", "JP",
];

/// The skill a kind of job is judged on.
fn skill(p: &Person, track: usize) -> f64 {
    match track {
        0..4 => *p.sk[track],
        4 => p.rel.map_or(0.0, |v| v.0),
        5 => p.sec.map_or(0.0, |v| v.0),
        _ => p.db.map_or(0.0, |v| v.0),
    }
}
fn best(p: &Person) -> f64 {
    p.sk.iter().fold(f64::MIN, |a, v| a.max(v.0))
}

pub fn job_hunt(s: &mut GameState) {
    let day = *s.day;
    let at = s.employment.as_ref().map(|e| e.client.clone());
    s.job_board
        .retain(|o| *o.expires > day && Some(&o.company) != at.as_ref());
    let Some(me) = s.founder() else {
        return;
    };
    if day % 7.0 == 3.0 && s.job_board.len() < 6 {
        // companies hire many more interns and juniors than seniors
        let new = if best(&s.people[me]) < NEED[0] {
            0.6
        } else {
            0.0
        };
        let mean = (0.6 + new) * demand(s.year()) * (1.0 + *s.rep / 100.0);
        let n = s.rng().poisson(mean) as usize;
        for _ in 0..n {
            if let Some(o) = opening(s, me) {
                s.job_board.push(o);
            }
        }
    }
    for a in s.applications.clone() {
        if day >= *a.decide {
            decide(s, me, a);
        }
    }
    review(s, me);
}

/// The kind of job you're likely to be offered: by your skills, squared.
fn kind_of_job(s: &mut GameState, me: usize) -> usize {
    let (p, y) = (&s.people[me], s.year());
    let weight = |k: usize| match k {
        0..4 => pow(skill(p, k) + 5.0, 2.0),
        // site reliability jobs exist from 2003
        4 if y < 2_003.0 => 0.0,
        _ => pow(skill(p, k), 2.0),
    };
    let all: [f64; 7] = std::array::from_fn(weight);
    let total = all.iter().fold(0.0, |a, w| a + w);
    let odds = all.map(|w| w / total);
    let mut u = s.rng().next();
    let mut track = 0;
    while track < 6 && u > odds[track] {
        u -= odds[track];
        track += 1;
    }
    while track > 0 && odds[track] == 0.0 {
        track -= 1;
    }
    track
}
/// Where a client is.
fn client_place(s: &GameState, c: &Client) -> (String, String) {
    let given = |v: &Option<String>| v.clone().filter(|v| !v.is_empty());
    if let (Some(cc), Some(city)) = (given(&c.cc), given(&c.city)) {
        return (cc, city);
    }
    let (firms, home) = (&tables().firms, s.home_city());
    if firms
        .small
        .iter()
        .chain(&firms.big)
        .any(|(_, n)| *n == c.name)
    {
        let spain = |id: &str| tables().city_country(id) == "ES";
        let lets = s.props.iter().flatten().filter_map(|p| p.city.as_ref());
        let own = lets.map(String::as_str).find(|c| !c.is_empty() && spain(c));
        let own = own.or_else(|| spain(home).then_some(home));
        let city = own.or_else(|| cities("ES").next().map(|c| c.id.as_str()));
        return ("ES".into(), city.unwrap_or(home).into());
    }
    (tables().city_country(home).into(), home.into())
}
fn cities(cc: &str) -> impl Iterator<Item = &'static City> {
    tables().cities.rows.iter().filter(move |c| c.cc == cc)
}
/// The large companies and other employers of a country: type and name.
fn employers(cc: &str) -> Vec<(&'static str, &'static str)> {
    let f = &tables().firms;
    let local = f.local.iter().find(|x| x.cc == cc);
    let mut out: Vec<_> = match local {
        Some(x) => {
            let of = |(t, names): &'static (String, Vec<String>)| {
                names.iter().map(move |n| (t.as_str(), n.as_str()))
            };
            x.big.iter().flat_map(of).collect()
        }
        None => f
            .big
            .iter()
            .map(|(t, n)| (t.as_str(), n.as_str()))
            .collect(),
    };
    let more = local.map_or(&f.emp, |x| &x.emp);
    out.extend(more.iter().map(|(t, n)| (t.as_str(), n.as_str())));
    out
}
/// The technologies a job asks for: one of the main ones, and some of the others.
fn stack(track: usize, y: f64) -> (&'static [&'static str], &'static [&'static str]) {
    match track {
        0 if y < 2_004.0 => (
            &["PHP", "Java", "Perl", "VBScript", "C++"],
            &["SQL", "JavaScript", "HTML/CSS", "Linux"],
        ),
        0 if y < 2_012.0 => (
            &["Java", "PHP", "C#", "Python", "Ruby"],
            &["SQL", "JavaScript", "HTML/CSS", "Linux"],
        ),
        0 => (
            &["JavaScript", "Python", "Java", "Go", "C#"],
            &["SQL", "HTML/CSS", "Linux", "Cloud VMs"],
        ),
        1 if y < 2_010.0 => (&["HTML/CSS"], &["ActionScript", "JavaScript"]),
        1 => (&["HTML/CSS"], &["JavaScript"]),
        2 | 4 if y >= 2_008.0 => (&["Linux"], &["SQL", "Cloud VMs"]),
        2 | 4 => (&["Linux"], &["SQL", "Perl"]),
        5 => (&["Linux"], &["SQL"]),
        6 if y >= 2_012.0 => (
            &["PostgreSQL", "MySQL", "Oracle", "MongoDB"],
            &["SQL", "Linux"],
        ),
        6 => (&["Oracle", "MySQL", "PostgreSQL"], &["SQL", "Linux"]),
        _ => (&[], &[]),
    }
}

/// [#389] The top of an employer's pay range: 120% of the going rate for the level where the job is.
const RANGE_TOP: f64 = 1.2;
pub fn range_top(s: &GameState, level: f64, intern: bool, city: Option<&str>, remote: bool) -> f64 {
    let Some(home) = tables().cities.get(s.home_city()) else {
        return 0.0;
    };
    let at = city.and_then(|c| tables().cities.get(c)).unwrap_or(home);
    let local = if at.cc == home.cc {
        home.pay
    } else {
        at.pay * if remote { 0.8 } else { 1.0 }
    };
    let half = if intern { 0.5 } else { 1.0 };
    round(market_pay(level, s.year(), false) * local * half * RANGE_TOP / 50.0) * 50.0
}
/// A job post, from a client who thinks of you or another employer, here or further away.
fn opening(s: &mut GameState, me: usize) -> Option<Opening> {
    let track = kind_of_job(s, me);
    let y = s.year();
    let going = level_in(skill(&s.people[me], track));
    let raw = round(s.rng().gauss(going, 0.6)).clamp(-1.0, TOP);
    let (intern, level) = (raw < 0.0, raw.max(0.0) + 0.0);
    let half = if intern { 0.5 } else { 1.0 };
    let job = s.employment.as_ref();
    let yours = job.map(|e| (e.client.clone(), *e.salary, e.intern, e.lvl));
    let mine = |n: &str| yours.as_ref().is_some_and(|e| e.0 == n);
    let happy = s
        .clients
        .values()
        .filter(|c| *c.gigs > 0.0 && *c.sat >= 65.0);
    let happy: Vec<Client> = happy.filter(|c| !mine(&c.name)).cloned().collect();
    let home = tables().cities.get(s.home_city())?;
    let mut others = employers(&home.cc);
    others.retain(|(_, n)| !mine(n));
    let r = &mut s.rng();
    let fan = (!happy.is_empty() && r.chance(0.3)).then(|| r.pick(&happy).cloned());
    let fan = fan.flatten();
    let (mut kind, mut company) = match &fan {
        Some(c) => (c.type_.clone(), c.name.clone()),
        None => r.pick(&others).map(|(t, n)| ((*t).into(), (*n).into()))?,
    };
    let to_50 = |v: f64| round(v / 50.0) * 50.0;
    let pay = market_pay(level, y, false);
    let mut salary = to_50(pay * home.pay * half * pay_draw(r, level, false));
    let mut raise = 0.0;
    if let Some((_, now, was_intern, at)) = &yours {
        let least = match was_intern {
            Some(true) => 0.0,
            _ => at.map_or(0.0, |v| v.0),
        };
        if intern || level < least {
            return None;
        }
        // to poach you they aim for 10–25% more than you earn, as far as their pay range goes
        raise = to_50(now * r.range(1.1, 1.25));
    }
    // [M122] mostly your own city; some elsewhere in the country, and a few abroad
    let far = match y {
        _ if y >= 2_020.0 => 0.5,
        _ if y >= 2_010.0 => 0.15,
        _ => 0.04,
    };
    let mut remote = y >= 2_020.0 && r.chance(0.5);
    let mut city = home;
    let u = r.next();
    if u < far * 0.35 && !intern {
        let continent = |cc: &str| tables().continents.get(cc);
        let near = |cc: &&str| y >= 2_008.0 || continent(cc) == continent(&home.cc);
        let big: Vec<&str> = ABROAD.into_iter().filter(|cc| *cc != home.cc).collect();
        let big: Vec<&str> = big.into_iter().filter(near).collect();
        let cc = if big.is_empty() {
            home.cc.as_str()
        } else {
            // the biggest markets most often
            let i = (pow(r.next(), 1.6) * big.len() as f64).floor() as usize;
            big[i.min(big.len() - 1)]
        };
        let there: Vec<&City> = cities(cc).collect();
        if let Some(c) = r.pick(&there).filter(|c| c.cc != home.cc) {
            city = c;
            remote = true;
            let pay = pay * c.pay * 0.8 * pay_draw(r, level, false);
            salary = salary.max(to_50(pay));
        }
    } else if u < far {
        let there: Vec<&City> = cities(&home.cc).filter(|c| c.id != home.id).collect();
        if let Some(c) = r.pick(&there) {
            city = c;
            remote = true;
        }
    }
    if let Some(c) = &fan {
        // [#116] a former client abroad hires where it is, at that market's pay
        let (cc, at) = client_place(s, c);
        if cc != home.cc {
            let r = &mut s.rng();
            city = tables().cities.get(&at)?;
            remote = r.chance(far);
            let part = if remote { 0.8 } else { 1.0 };
            salary = to_50(pay * city.pay * half * part * pay_draw(r, level, false));
            raise = yours.as_ref().map_or(0.0, |e| to_50(e.1 * 1.1));
        }
    }
    if let Some((_, now, ..)) = &yours {
        // [#389] nobody pays over the top of the range to poach you; an offer that doesn't beat your pay isn't made
        let top = range_top(s, level, intern, Some(&city.id), remote);
        salary = salary.max(raise.min(top));
        if salary <= *now {
            return None;
        }
    }
    let r = &mut s.rng();
    let (main, extra) = stack(track, y);
    let mut techs: Vec<String> = Vec::new();
    if let Some(t) = (!main.is_empty()).then(|| r.pick(main)).flatten() {
        techs.push((*t).into());
        let also: Vec<&&str> = extra.iter().filter(|_| r.chance(0.35)).collect();
        techs.extend(also.into_iter().take(2).map(|t| (*t).into()));
    }
    if fan.is_none() && city.cc != home.cc {
        let names = tables().names.get(&city.cc).map(|n| &n.last);
        let kinds = [
            "software house",
            "startup",
            "SaaS company",
            "agency",
            "consultancy",
        ];
        let ends = [
            "Labs",
            "Software",
            "Digital",
            "Systems",
            "Technologies",
            "& Partners",
        ];
        kind = r.pick(&kinds)?.to_string();
        let global = vec!["Global".to_owned()];
        let name = r.pick(names.unwrap_or(&global))?.clone();
        company = format!("{name} {}", r.pick(&ends)?);
    }
    let id = s.uid("op");
    let day = *s.day;
    let lasts = s.rng().int(14.0, 40.0);
    Some(Opening {
        id,
        city: Some(city.id.clone()),
        company,
        ctype: kind,
        role: job_title(track, level, intern, y),
        lvl: Num(level),
        intern: Some(intern),
        track: Some(Num(track as f64)),
        techs: Some(techs),
        salary: Num(salary),
        need: Num(if intern { 0.0 } else { NEED[level as usize] }),
        expires: Num(day + lasts),
        remote,
    })
}

/// What a client who knows your work adds to your skill: how happy they are, and up to three jobs together.
pub fn known(s: &GameState, company: &str) -> f64 {
    let client = s.clients.get(company).filter(|c| *c.gigs > 0.0);
    client.map_or(0.0, |c| {
        ((*c.sat - 50.0) / 3.0).max(0.0) + 3.0 * c.gigs.min(3.0)
    })
}
/// The next step of the ladder in your job: its level, the skill it asks for and yours.
#[derive(Serialize)]
pub struct Step {
    to: f64,
    need: f64,
    have: f64,
    /// there is none
    top: bool,
}
pub fn next_step(s: &GameState, e: &Employment) -> Option<Step> {
    let (intern, level) = (e.intern == Some(true), e.lvl.map_or(1.0, |v| v.0));
    let track = e.track.map_or(0.0, |t| t.0) as usize;
    let to = if intern { 0.0 } else { level + 1.0 };
    Some(Step {
        to,
        need: NEED[to.min(TOP) as usize],
        have: skill(&s.people[s.founder()?], track),
        top: !intern && level >= TOP,
    })
}
/// The chance of getting a job: your skill against the level, your name, and the technologies you know.
pub fn passes(s: &GameState, me: usize, o: &Opening) -> f64 {
    let p = &s.people[me];
    let have = o.track.map_or_else(|| best(p), |t| skill(p, *t as usize));
    let intern = o.intern == Some(true);
    let known = known(s, &o.company);
    let techs = o.techs.iter().flatten();
    let (n, sum) = techs.fold((0.0, 0.0), |(n, a), t| (n + 1.0, a + tech_level(p, t)));
    let stack = if n == 0.0 {
        0.0
    } else {
        (sum / n / 100.0 - 0.25) * 24.0 * if intern { 0.5 } else { 1.0 }
    };
    let ease = if intern { 4.0 } else { 0.0 };
    logistic(
        have - *o.need + *s.rep / 20.0 + ease + known + stack,
        0.18,
        0.0,
    )
}
fn decide(s: &mut GameState, me: usize, a: GameStateApplication) {
    s.applications.retain(|x| x.id != a.id);
    let o = a.opening;
    if s.employment.as_ref().is_some_and(|e| e.client == o.company) {
        return;
    }
    let chance = passes(s, me, &o);
    let company = ("company", o.company.as_str().into());
    if !s.rng().chance(chance) {
        let head = msg("{{company}} said no", &[company]);
        let body = msg(
            "They went with another candidate for {{role}}.",
            &[("role", o.role.into())],
        );
        feed_by(s, "", head, body, &o.company);
        return;
    }
    let id = s.uid("jo");
    let until = *s.day + 10.0;
    let home = s.home_city().to_owned();
    s.job_offer = Some(JobOffer {
        id,
        client: o.company.clone(),
        ctype: o.ctype,
        salary: o.salary,
        expires: Num(until),
        side_share: Num(0.2),
        lvl: Some(o.lvl),
        role: Some(o.role.clone()),
        intern: o.intern,
        track: o.track,
        techs: o.techs,
        remote: Some(o.remote),
        city: Some(o.city.unwrap_or(home)),
    });
    let remote = if o.remote {
        msg(", remote", &[]).into()
    } else {
        "".into()
    };
    let body = msg(
        "{{role}}, {{v1}}{{v2}}. Answer by {{v3}}.",
        &[
            ("role", o.role.into()),
            ("v1", pay_text(s, *o.salary).into()),
            ("v2", remote),
            ("v3", s.day_text(until).into()),
        ],
    );
    let choices = vec![
        (msg("Accept", &[]), json!({ "t": "acceptJob" })),
        (msg("Ask for 15% more", &[]), json!({ "t": "counterJob" })),
        (msg("Decline", &[]), json!({ "t": "declineJob" })),
    ];
    let head = msg("{{company}} offers you a job", &[company]);
    ask_by(s, head, body, choices, &o.company);
}

/// The yearly review, or the end of an internship; and layoffs in bad times.
fn review(s: &mut GameState, me: usize) {
    let (day, y) = (*s.day, s.year());
    let Some(e) = &mut s.employment else {
        return;
    };
    let level = **e.lvl.get_or_insert(Num(1.0));
    let (client, intern) = (e.client.clone(), e.intern == Some(true));
    if day == *e.raise_at - 1.0 {
        e.reviews = Some(Num(e.reviews.map_or(0.0, |v| v.0) + 1.0));
        *e.raise_at += if intern { 182.0 } else { 365.0 };
        let track = e.track.map_or(0.0, |t| t.0) as usize;
        let to = if intern { 0.0 } else { level + 1.0 };
        let need = NEED[to.min(TOP) as usize];
        let have = round(skill(&s.people[me], track));
        let title = job_title(track, to, false, y);
        let what = SKILLS[track];
        if (intern || level < TOP) && have >= need {
            let when = if intern {
                "End of the internship"
            } else {
                "Annual review"
            };
            let why = format!("{when}: your {what} {have} meets the bar ({need}).");
            promoted(s, to, title, why);
        } else if intern {
            let head = msg(
                "{{client}} extends your internship",
                &[("client", client.as_str().into())],
            );
            let body = msg(
                "{{title}} needs {{skill}} {{need}}; you're at {{v3}}. Another six months.",
                &[
                    ("title", title.into()),
                    ("skill", msg(what, &[]).into()),
                    ("need", need.into()),
                    ("v3", have.into()),
                ],
            );
            feed_by(s, "", head, body, &client);
        }
    }
    let Some(e) = &s.employment else {
        return;
    };
    let (salary, long) = (*e.salary, day - *e.since > 730.0);
    if day % 30.0 != 20.0 {
        return;
    }
    // [M51] hardly ever outside a recession
    let bad = pow((2.0 - demand(y)).max(0.0), 2.0);
    if !s.rng().chance(0.004 * bad * if long { 0.6 } else { 1.0 }) {
        return;
    }
    payday(s, true);
    s.employment = None;
    if let Some(j) = s.cv.last_mut().filter(|j| j.to.is_none()) {
        j.to = Some(Num(day));
        j.why = Some("Laid off in a downturn".into());
    }
    let head = msg(
        "{{client}} let you go",
        &[("client", client.as_str().into())],
    );
    let body = msg(
        "Cutbacks: the economy is bad. Two months' severance: {{v0}}.",
        &[("v0", euros(salary * 2.0).into())],
    );
    feed_by(s, "bad", head, body, &client);
    personal(s, salary * 2.0, format!("Severance from {client}"));
}
fn promoted(s: &mut GameState, to: f64, title: String, why: String) {
    let (day, y) = (s.day, s.year());
    let Some(e) = &mut s.employment else {
        return;
    };
    let now = *e.salary;
    let salary = if e.intern == Some(true) {
        (round((now * 1.7) / 50.0) * 50.0).max(market_pay(0.0, y, false))
    } else {
        round((now * band(to, false)) / band(to - 1.0, false) / 10.0) * 10.0
    };
    e.salary = Num(salary);
    e.intern = Some(false);
    e.lvl = Some(Num(to));
    e.role = Some(title.clone());
    let client = e.client.clone();
    if let Some(j) = s.cv.last_mut().filter(|j| j.to.is_none()) {
        j.roles.push(CvJobRole {
            day,
            title: title.clone(),
        });
    }
    let head = msg(
        "{{client}}: you're now {{title}}",
        &[("client", client.as_str().into()), ("title", title.into())],
    );
    let body = msg(
        "{{why}} Now {{v1}}.",
        &[("why", why.into()), ("v1", pay_text(s, salary).into())],
    );
    feed_by(s, "good", head, body, &client);
}

/// Applies for a job on the board.
pub fn apply(s: &mut GameState, id: &str) -> Reply {
    let Some(at) = s.job_board.iter().position(|x| x.id == id) else {
        return Some(msg("That opening has closed.", &[]));
    };
    if s.people.len() != 1 {
        let why = "You have employees. You can't take a job and leave them.";
        return Some(msg(why, &[]));
    }
    let opening = s.job_board.remove(at);
    let company = [("company", opening.company.clone().into())];
    let here = |c: &String| *c == opening.company;
    if s.employment.as_ref().is_some_and(|e| here(&e.client)) {
        return Some(msg(
            "You already work at {{company}}. Ask for a promotion instead.",
            &company,
        ));
    }
    if s.applications.iter().any(|a| here(&a.opening.company)) {
        return Some(msg(
            "You're already waiting to hear from {{company}}.",
            &company,
        ));
    }
    let id = s.uid("ap");
    let decide = Num(*s.day + s.rng().int(5.0, 14.0));
    s.applications.push(GameStateApplication {
        id,
        opening,
        decide,
    });
    Some(msg(
        "Applied to {{company}}. Interviews take a week or two.",
        &company,
    ))
}
/// Asks your manager for the next level.
pub fn ask_promotion(s: &mut GameState) -> Reply {
    let e = s.employment.as_ref()?;
    let (intern, level) = (e.intern == Some(true), e.lvl.map_or(1.0, |v| v.0));
    if !intern && level >= TOP {
        return Some(msg("You're at the top of the ladder.", &[]));
    }
    let track = e.track.map_or(0.0, |t| t.0) as usize;
    let to = if intern { 0.0 } else { level + 1.0 };
    let need = NEED[to.min(TOP) as usize];
    let me = s.founder()?;
    let have = round(skill(&s.people[me], track));
    let title = job_title(track, to, false, s.year());
    if have < need {
        return Some(msg(
            "Your manager says not yet: {{title}} needs {{skill}} {{need}} (you're at {{v3}}).",
            &[
                ("title", title.into()),
                ("skill", msg(SKILLS[track], &[]).into()),
                ("need", need.into()),
                ("v3", have.into()),
            ],
        ));
    }
    let (least, months) = if intern { (90.0, 3.0) } else { (180.0, 6.0) };
    if *s.day - *e.since < least {
        return Some(msg(
            "Too soon: you joined less than {{v0}} months ago.",
            &[("v0", months.into())],
        ));
    }
    let why = "You asked, and your work backs it up.";
    promoted(s, to, title, why.into());
    None
}
