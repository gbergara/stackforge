//! What the player decides about how the company runs: seats, delegation, posts, mail.
use serde::Deserialize;

use crate::actions::Reply;
use crate::applicants;
use crate::careers::{log_career, role_label};
use crate::crew::is_founder;
use crate::dayjob::personal;
use crate::desks::{NEARLY, need, room, used};
use crate::exec;
use crate::feed::{FeedText, Value, feed, join, list, msg};
use crate::hr;
use crate::js::{euros, round, to_places};
use crate::json::Num;
use crate::leadership;
use crate::leavers::first_word;
use crate::money::{financing, spend};
use crate::orgs::clip;
use crate::posting::{Post, post_job};
use crate::products::start_feature;
use crate::relocation::lives_in;
use crate::severance::has_or_awaits;
use crate::state::{
    GameState, GameStateAck, GameStateHiringPrefs, GuideState, JobClauses, JobPostBrief, Office,
};
use crate::tables::tables;

const MONTHS: [&str; 12] = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
];

fn say(key: &str) -> Reply {
    Some(msg(key, &[]))
}
fn more(n: f64) -> Value {
    if n == 1.0 { "" } else { "s" }.into()
}
fn person(s: &GameState, id: &str) -> Option<usize> {
    s.people.iter().position(|p| p.id == id)
}
fn city(id: &str) -> &str {
    tables().cities.get(id).map_or(id, |c| &c.l)
}

pub fn guide(s: &mut GameState, op: &str, goal: Option<String>) -> Reply {
    let g = s.guide.get_or_insert_with(GuideState::default);
    match (op, goal) {
        ("skip", Some(goal)) => {
            let all = g.skipped.get_or_insert_default();
            if !all.contains(&goal) {
                all.push(goal);
            }
        }
        ("skip", None) => {}
        ("reset", _) => g.skipped = Some(Vec::new()),
        _ => g.hidden = Some(op == "hide"),
    }
    None
}
/// The seat the founder keeps in the executive team; none is a seat too.
pub fn my_seat(s: &mut GameState, seat: Option<String>) -> Reply {
    if seat.as_deref() == Some("cso") {
        return say(
            "A strategic advisor has to be someone else: nobody sees their own blind spots.",
        );
    }
    if seat.as_deref() == Some("exec") && crate::strategy::ceo(s).is_some() {
        return say("You've hired a CEO: you can't hold that seat too.");
    }
    s.me_seat = Some(seat);
    None
}
/// Hands a kind of decision to the managers, or takes it back.
pub fn delegate(s: &mut GameState, key: &str, v: bool) -> Reply {
    let d = &mut s.delegate;
    match key {
        "vacation" => d.vacation = v,
        "promotions" => d.promotions = v,
        "headcount" => d.headcount = v,
        "retention" => d.retention = Some(v),
        "hiring" => d.hiring = Some(v),
        "probation" => d.probation = Some(v),
        "budget" => d.budget = Some(v),
        "payreview" => d.payreview = Some(v),
        "rebalance" => d.rebalance = Some(v),
        "employment" => d.employment = Some(v),
        _ => return None,
    }
    if key == "headcount" && v {
        let n = leadership::delegated(s) as f64;
        if n > 0.0 {
            return Some(msg(
                "Your leads opened {{n}} post{{v1}} for what their teams asked.",
                &[("n", n.into()), ("v1", more(n))],
            ));
        }
    }
    if key == "hiring" {
        let led = |b: &JobPostBrief| b.by.as_ref().is_some_and(|x| !x.is_empty());
        if !v {
            for j in &mut s.jobs {
                j.brief = j.brief.take().filter(|b| !led(b));
            }
            return say("Hiring is back with you.");
        }
        applicants::delegate(s);
        let n = s.jobs.iter().filter_map(|j| j.brief.as_ref());
        let n = n.filter(|b| led(b)).count() as f64;
        let mine = s.jobs.len() as f64 - n;
        let stay = msg(
            "; {{mine}} stay with you (no team lead)",
            &[("mine", mine.into())],
        );
        let stay = if mine > 0.0 { stay.into() } else { "".into() };
        return Some(msg(
            "Team leads now run {{n}} post{{v1}}{{v2}}. They interview weekly.",
            &[("n", n.into()), ("v1", more(n)), ("v2", stay)],
        ));
    }
    say(if v {
        "Delegated to your managers."
    } else {
        "You decide again."
    })
}
/// The People team hires for a post: from this skill, up to this pay.
#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Handover {
    id: String,
    min_sk: Option<f64>,
    max_sal: Option<f64>,
    modes: Option<Vec<String>>,
    office: Option<String>,
}
pub fn hand_over(s: &mut GameState, o: Handover) -> Reply {
    let at = s.jobs.iter().position(|j| j.id == o.id)?;
    let Some(bar) = o.min_sk else {
        s.jobs[at].brief = None;
        return say("You'll review this job's applicants yourself.");
    };
    let hr = hr::capacity(s, "people");
    if hr.cap == 0.0 {
        return say("You need a recruiter to hand jobs over.");
    }
    let open = |x: &Office| {
        let whole = x.sublet.as_ref().is_some_and(|l| l.whole == Some(true));
        Some(&x.id) == o.office.as_ref() && !whole
    };
    let day = s.day;
    let to = s.offices.iter().find(|x| open(x)).map(|x| x.id.clone());
    let j = &mut s.jobs[at];
    if to.is_some() {
        j.office = to;
    }
    let mut modes = o.modes.unwrap_or_default();
    modes.retain(|m| matches!(m.as_str(), "onsite" | "hybrid" | "remote"));
    if modes.is_empty() {
        modes.push(j.remote.clone());
    }
    let brief = JobPostBrief {
        min_sk: Num(round(bar).clamp(0.0, 100.0)),
        max_sal: Num(round(o.max_sal.unwrap_or(*j.sal)).max(*j.sal)),
        day,
        modes: Some(modes.clone()),
        ..JobPostBrief::default()
    };
    let reply = msg(
        "{{v0}} will interview applicants weekly and hire the best with skill {{minSk}}+ for up to {{v2}}/month, {{v3}}.",
        &[
            ("v0", first_word(&hr.who).into()),
            ("minSk", (*brief.min_sk).into()),
            ("v2", euros(*brief.max_sal).into()),
            ("v3", modes.join(" or ").into()),
        ],
    );
    j.brief = Some(brief);
    Some(reply)
}
pub fn promotion_rounds(s: &mut GameState, months: Vec<f64>) -> Reply {
    let mut m = months;
    m.retain(|x| x.fract() == 0.0 && (0.0..12.0).contains(x));
    m.sort_by(f64::total_cmp);
    m.dedup();
    let names: Vec<&str> = m.iter().map(|x| MONTHS[*x as usize]).collect();
    s.promo_rounds = Some(m.iter().map(|x| Num(*x)).collect());
    if names.is_empty() {
        return say("People can ask for a promotion any time they're ready.");
    }
    Some(msg(
        "Promotions are decided in {{v0}}. People wait for the round.",
        &[("v0", names.join(" and ").into())],
    ))
}
pub fn lead_yourself(s: &mut GameState, v: bool) -> Reply {
    let me = s.founder()?;
    let id = &s.people[me].id;
    if v && !s
        .teams
        .iter()
        .any(|t| t.members.contains(id) && t.members.len() >= 3)
    {
        return say("Lead a team of at least 3: with fewer, there is nothing to lead.");
    }
    s.people[me].leads = Some(v);
    say(if v {
        "You lead your team now: 30% of your time goes to leading, 70% stays hands-on."
    } else {
        "You're back to full-time hands-on work."
    })
}
pub fn read_mail(s: &mut GameState, id: &str, all: bool) -> Reply {
    for f in s.feed.iter_mut().filter(|f| all || f.id == id) {
        let asks = f.choices.as_ref().is_some_and(|c| !c.is_empty());
        if f.mail == Some(true) || (!asks && f.quiet != Some(true)) {
            f.read = Some(true);
        }
    }
    None
}
/// [M120] Posts what the teams ask for, at the market's pay.
pub fn post_asks(s: &mut GameState, team: Option<&str>, role: Option<&str>) -> Reply {
    let mut all = leadership::asked_for(s);
    let same = |want: Option<&str>, is: &str| want.is_none_or(|w| w.is_empty() || w == is);
    all.retain(|x| same(team, &s.teams[x.team].id) && same(role, &x.role));
    let (mut posted, mut wrong) = (false, Vec::new());
    for x in all {
        let label = role_label(&x.role);
        let (id, name) = (s.teams[x.team].id.clone(), s.teams[x.team].name.clone());
        let post = Post {
            count: Some(x.n),
            auto: true,
            sal: s.job_market(&x.role, 1.0),
            role: x.role,
            lvl: 1.0,
            remote: "hybrid".into(),
            chan: "board".into(),
            team: id,
            ..Post::default()
        };
        if let Err(why) = post_job(s, post) {
            let what = msg(
                "{{role}}: {{why}}",
                &[("role", label.into()), ("why", why.into())],
            );
            if !wrong.contains(&what) {
                wrong.push(what);
            }
            continue;
        }
        posted = true;
        if let Some(j) = s.jobs.first_mut() {
            let by = [("team", name.into()), ("why", x.why.into())];
            j.src = Some(msg("{{team}} asked: {{why}}", &by).into());
        }
    }
    match (wrong.is_empty(), posted) {
        (false, _) => join("{{a}} {{b}}", wrong),
        (true, true) => None,
        _ => say("Nothing to post."),
    }
}
pub fn interview(s: &mut GameState, job: &str, who: &str) -> Reply {
    let j = s.jobs.iter().position(|j| j.id == job)?;
    let a = s.jobs[j].apps.iter().position(|a| a.id == who)?;
    let x = &s.jobs[j].apps[a];
    let (signal, potential) = (x.signal, x.potential.map_or(1.0, |v| v.0));
    let signal = signal.unwrap_or_else(|| {
        let seen = potential + s.rng().gauss(0.0, 0.25);
        Num(seen.clamp(0.4, 2.8))
    });
    let x = &mut s.jobs[j].apps[a];
    (x.iv, x.signal) = (true, Some(signal));
    let note = format!("Interview: {}", x.name);
    spend(s, "Recruiting|Interviews", 50.0, note, false);
    None
}
/// Countries you like to hire in, or not.
pub fn hiring_country(s: &mut GameState, cc: String, pref: &str) -> Reply {
    if cc.len() != 2 || !cc.bytes().all(|b| b.is_ascii_uppercase()) {
        return None;
    }
    let old = s.hiring_prefs.take().unwrap_or_default();
    let rest = |all: Option<Vec<String>>| {
        let mut all = all.unwrap_or_default();
        all.retain(|x| *x != cc);
        all
    };
    let (mut prefer, mut avoid) = (rest(old.prefer), rest(old.avoid));
    match pref {
        "prefer" => prefer.push(cc),
        "avoid" => avoid.push(cc),
        _ => {}
    }
    if !prefer.is_empty() || !avoid.is_empty() {
        s.hiring_prefs = Some(GameStateHiringPrefs {
            prefer: Some(prefer),
            avoid: Some(avoid),
        });
    }
    say("Hiring preferences updated.")
}
/// What new hires get to work with.
pub fn kit(s: &mut GameState, cat: &str, id: String, n: Option<f64>) -> Reply {
    let k = &mut s.kit;
    let part = match cat {
        "pc" => &mut k.pc,
        "mon" => &mut k.mon,
        "desk" => &mut k.desk,
        "chair" => &mut k.chair,
        "per" => &mut k.per,
        _ => return None,
    };
    *part = Some(id);
    if cat == "mon" {
        k.mon_n = Some(Num(n.unwrap_or(1.0)));
    }
    say("New hires get this from now on.")
}
pub fn acknowledge(s: &mut GameState, key: String, level: String) -> Reply {
    let day = s.day;
    s.ack.insert(key, GameStateAck { day, level });
    None
}
pub fn my_name(s: &mut GameState, v: &str) -> Reply {
    let v = clip(v.trim(), 40);
    let me = s.founder().filter(|_| !v.is_empty())?;
    let reply = Some(msg("You're {{name}}.", &[("name", v.as_str().into())]));
    s.people[me].name = v;
    reply
}
pub fn my_salary(s: &mut GameState, v: f64) -> Reply {
    let me = s.founder()?;
    let pay = (round(v / 50.0) * 50.0).max(0.0);
    s.people[me].salary = Num(pay);
    Some(msg(
        "You now pay yourself {{v0}} a month.",
        &[("v0", euros(pay).into())],
    ))
}
/// Your own savings into the company.
pub fn invest(s: &mut GameState, amount: f64) -> Reply {
    let Some(co) = &s.company else {
        return say("No business yet: your money is all in your personal account.");
    };
    let v = round(amount).min(s.savings.floor());
    if v <= 0.0 {
        return say("No savings to put in.");
    }
    let note = format!("Capital into {}", co.name);
    personal(s, -v, note);
    let note = "You put your own savings into the company".into();
    financing(s, "Financing|Founder capital", v, note);
    let to = ("v1", Value::from("company"));
    Some(msg(
        "{{v0}} moved to the {{v1}} account.",
        &[("v0", euros(v).into()), to],
    ))
}
pub fn withdraw(s: &GameState) -> Reply {
    say(if s.company.is_none() {
        "No business yet: your money is all in your personal account."
    } else {
        "The company's money isn't yours any more: pay yourself a salary instead."
    })
}
pub fn listing_exchange(s: &mut GameState, id: &str) -> Reply {
    if s.stock.is_some() {
        return say("You're already listed.");
    }
    let all = &tables().exchanges;
    let e = all.iter().find(|e| e.id == id).or(all.first())?;
    s.ipo_ex = Some(e.id.clone());
    Some(msg(
        "You'll list on the {{name}}.",
        &[("name", e.name.as_str().into())],
    ))
}
/// The clauses of new contracts, within the law's longest non-compete.
pub fn set_clauses(s: &mut GameState, nc: f64, ip: bool, conf: bool) -> Reply {
    let law = &tables().noncompete;
    let law = law.get(s.head_country()).or_else(|| law.get(""));
    let nc = round(nc).min(law.map_or(0.0, |l| l.max)).max(0.0);
    let first = if nc > 0.0 {
        msg("{{n}}-month non-compete", &[("n", nc.into())])
    } else {
        msg("no non-compete", &[])
    };
    let all = [
        first,
        msg(
            if ip {
                "IP assignment"
            } else {
                "no IP assignment"
            },
            &[],
        ),
        msg(
            if conf {
                "confidentiality"
            } else {
                "no confidentiality"
            },
            &[],
        ),
    ];
    s.job_clauses = Some(JobClauses {
        nc: Num(nc),
        ip,
        conf,
    });
    Some(msg(
        "New contracts: {{v0}}.",
        &[("v0", list(all.map(FeedText::from)).into())],
    ))
}

pub fn next_feature(s: &mut GameState, id: &str, feature: &str) -> Reply {
    let at = s.products.iter().position(|p| p.id == id)?;
    let all = &s.products[at].features;
    let f = all.iter().position(|f| f.id == feature)?;
    if all[f].status != "todo" {
        return None;
    }
    let name = all[f].name.clone();
    start_feature(s, at, f);
    Some(msg(
        "Next up: {{name}}. Work on the previous feature is parked.",
        &[("name", name.into())],
    ))
}
/// Whether features stop when a product is down more than it promised.
pub fn error_budget(s: &mut GameState, id: &str, on: bool) -> Reply {
    let p = s.products.iter_mut().find(|p| p.id == id)?;
    p.eb_policy = Some(on);
    if !on {
        p.eb_halt = None;
    }
    None
}
pub fn promise_uptime(s: &mut GameState, id: &str, v: Option<f64>) -> Reply {
    let p = s.products.iter_mut().find(|p| p.id == id)?;
    p.slo = v.map(Num);
    let name = ("name", Value::from(p.name.as_str()));
    let v = v.unwrap_or_default();
    Some(if v == 0.0 {
        msg("{{name}} promises no uptime.", &[name])
    } else {
        msg(
            "{{name}} now promises {{v1}}% uptime.",
            &[name, ("v1", to_places(v * 100.0, 2).into())],
        )
    })
}
pub fn mark_step(s: &mut GameState, okr: &str, step: &str, v: bool) -> Reply {
    let goals = s.exec.iter_mut().flat_map(|e| &mut e.props);
    let mut steps = goals
        .filter(|o| o.id == okr)
        .take(1)
        .flat_map(|o| o.steps.iter_mut().flatten());
    let st = steps.find(|x| x.id == step)?;
    st.done = Some(v);
    st.by = v.then(|| "you".into());
    if v {
        st.fail = None;
    }
    None
}
pub fn pick_goals(s: &mut GameState, ids: &[String]) -> Reply {
    exec::pick(s, ids)
}
pub fn decline_job(s: &mut GameState) -> Reply {
    let o = s.job_offer.take()?;
    let head = msg("You turned down {{client}}", &[("client", o.client.into())]);
    let body = msg("Freedom has a price. So does a salary.", &[]);
    feed(s, "", head, body, None, None);
    None
}

pub fn office_name(o: &Office) -> &str {
    let label = o.label.as_deref().filter(|l| !l.is_empty());
    label.unwrap_or(&o.name)
}
pub fn name_office(s: &mut GameState, id: &str, label: &str) -> Reply {
    let o = s.offices.iter_mut().find(|o| o.id == id)?;
    let v = clip(label.trim(), 40);
    o.label = (!v.is_empty() && v != o.name).then_some(v);
    None
}
pub fn headquarters(s: &mut GameState, id: &str) -> Reply {
    let o = s.offices.iter().find(|o| o.id == id)?;
    if let Some(l) = o.sublet.as_ref().filter(|l| l.whole == Some(true)) {
        return Some(msg(
            "{{name}} is let to {{who}}.",
            &[
                ("name", office_name(o).into()),
                ("who", l.who.as_str().into()),
            ],
        ));
    }
    // people without a set office sat at the old headquarters: moving the title doesn't move desks
    if let Some(old) = s.headquarters().map(|h| h.id.clone()) {
        for p in &mut s.people {
            if p.office.as_ref().is_none_or(|o| o.is_empty()) {
                p.office = Some(old.clone());
            }
        }
    }
    s.hq = id.to_owned();
    for o in s.offices.iter_mut().filter(|o| o.id == id) {
        o.letting = None;
    }
    crate::leases::layout(s);
    say("Headquarters moved.")
}
pub fn assign_office(s: &mut GameState, id: &str, to: &str) -> Reply {
    let i = person(s, id)?;
    let was = s.people[i].office.clone();
    let reply = sit(s, i, to);
    let o = s.offices.iter().find(|o| o.id == to)?;
    if s.people[i].office.as_deref() == Some(to) && was.as_deref() != Some(to) {
        let note = format!("Moved to {}, {}", office_name(o), city(&o.city));
        log_career(s, i, "office", note, None);
    }
    reply
}
/// Gives someone a desk at an office near their home.
fn sit(s: &mut GameState, i: usize, to: &str) -> Reply {
    let p = &s.people[i];
    let o = s.offices.iter().find(|o| o.id == to)?;
    let (founder, home) = (is_founder(p), lives_in(s, p));
    let name = || ("name", Value::from(o.name.as_str()));
    if founder && o.city != s.home_city() {
        return Some(msg(
            "You live in {{l}}: to work at {{name}}, rent or buy a home in {{v2}} first (Personal → Home lists places in every city where you have an office).",
            &[
                ("l", city(s.home_city()).into()),
                name(),
                ("v2", city(&o.city).into()),
            ],
        ));
    }
    let cc = tables().city_country(&o.city);
    let far = home.as_ref().map_or(p.cc != cc, |h| *h != o.city);
    if !founder && far {
        let place = home.map_or("elsewhere".into(), |h| format!("in {}", city(&h)));
        return Some(msg(
            "{{v0}} lives {{v1}}: working at {{name}} means relocating. Offer it from their card (Manage → Relocate).",
            &[
                ("v0", first_word(&p.name).into()),
                ("v1", place.into()),
                name(),
            ],
        ));
    }
    let remote = p.mode.as_deref() == Some("remote");
    let staff = p.eng.as_deref().is_none_or(|e| e == "employee");
    // [M123] an employee can only work from a country where you have an entity, or one being registered
    if !founder && staff && !remote && s.entities.is_some() && !has_or_awaits(s, cc) {
        return Some(msg(
            "You have no legal entity in {{v0}} to employ {{v1}} there. Company → Employment: register one first.",
            &[
                ("v0", tables().country_name(cc).into()),
                ("v1", first_word(&p.name).into()),
            ],
        ));
    }
    // a remote founder who picks an office comes in
    let come_in = founder && remote;
    let mode = if come_in { None } else { p.mode.as_deref() };
    let moves = p.office.as_deref() != Some(to) || come_in;
    if moves && room(s, o) - used(s, o) < need(mode) {
        return Some(msg("{{name}} is full.", &[name()]));
    }
    let who = if founder {
        "You".into()
    } else {
        first_word(&p.name)
    };
    let reply = msg(
        "{{v0}} now {{v1}} at {{name}}.",
        &[
            ("v0", who.into()),
            ("v1", if founder { "work" } else { "works" }.into()),
            name(),
        ],
    );
    let p = &mut s.people[i];
    p.office = Some(to.to_owned());
    if come_in {
        p.mode = Some("onsite".into());
        s.me_auto_remote = Some(false);
    }
    Some(reply)
}
/// On-site, hybrid or remote.
pub fn work_mode(s: &mut GameState, id: &str, mode: &str) -> Reply {
    let i = person(s, id)?;
    let now = |s: &GameState| s.people[i].mode.clone().unwrap_or("onsite".into());
    let was = now(s);
    let reply = change_mode(s, i, &was, mode);
    let new = now(s);
    if new != was {
        let shown = if new == "onsite" { "on-site" } else { &new };
        log_career(s, i, "mode", format!("Now works {shown}"), None);
    }
    reply
}
fn change_mode(s: &mut GameState, i: usize, was: &str, mode: &str) -> Reply {
    if was == mode {
        return None;
    }
    let founder = is_founder(&s.people[i]);
    if founder {
        s.me_auto_remote = Some(false);
    }
    // [M77] you can only come in if you live in a city with one of your offices
    if founder && mode != "remote" && !s.offices.is_empty() {
        let near = s.offices.iter().find(|o| o.city == s.home_city());
        let Some(near) = near.map(|o| o.id.clone()) else {
            return Some(msg(
                "You live in {{l}} and none of your offices is there. Move to a city with an office (Personal → Home) to work on-site or hybrid.",
                &[("l", city(s.home_city()).into())],
            ));
        };
        s.people[i].office = Some(near);
    }
    let p = &s.people[i];
    let who = first_word(&p.name);
    let own = s.offices.iter().find(|o| Some(&o.id) == p.office.as_ref());
    let own = own.or_else(|| s.headquarters()).or(s.offices.first());
    let extra = need(Some(mode)) - need(Some(was));
    let free = |o: &Office| room(s, o) - used(s, o);
    if extra > 0.0 && own.is_none_or(|o| free(o) < extra - NEARLY) {
        let other = s.offices.iter().find(|o| free(o) >= need(Some(mode)));
        let Some(other) = other.map(|o| o.id.clone()) else {
            let who = if founder { "you".into() } else { who };
            return Some(msg(
                "No free desk for {{v0}}. Rent more space first.",
                &[("v0", who.into())],
            ));
        };
        s.people[i].office = Some(other);
    }
    s.people[i].mode = (mode != "onsite").then(|| mode.to_owned());
    let who = ("who", if founder { "You".into() } else { who }.into());
    let ends = ("v1", if founder { "" } else { "s" }.into());
    Some(match mode {
        "remote" => msg(
            "{{who}} now work{{v1}} from home: no desk needed.",
            &[who, ends],
        ),
        "hybrid" => msg(
            "{{who}} now come{{v1}} in part of the week and share a desk.",
            &[who, ends],
        ),
        _ => {
            let at = &s.people[i].office;
            let o = s.offices.iter().find(|o| Some(&o.id) == at.as_ref());
            let place: Value = match o {
                Some(o) => o.name.as_str().into(),
                None => msg("the office", &[]).into(),
            };
            msg(
                "{{who}} now work{{v1}} at {{v2}} every day.",
                &[who, ends, ("v2", place)],
            )
        }
    })
}
/// Plain words from another part of the rules.
pub fn told(what: String) -> Reply {
    if what.is_empty() {
        return None;
    }
    Some(msg(&what, &[]))
}
