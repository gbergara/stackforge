//! Job offers: what a candidate says, on what terms they join, and their first day (`src/engine/hiring.ts`,
//! `src/engine/clauses.ts`, `src/engine/employment.ts`).
use serde::{Deserialize, Serialize};

use crate::applicants::applicant;
use crate::careers::{LEVEL_BAR, title};
use crate::crew::{department, is_c_level, is_founder, role_of};
use crate::desks;
use crate::exec::ceo_arrives;
use crate::feed::{Value, feed, msg};
use crate::js::{euros, exp, ln, pow, round};
use crate::json::Num;
use crate::leadership::{is_manager, warn_extra_managers};
use crate::leavers::first_word;
use crate::living::Place;
use crate::money::spend;
use crate::outsourcing::security_rate;
use crate::permits::{self, Way, Worker};
use crate::posting::Post;
use crate::severance::{engaged, has_entity, has_or_awaits};
use crate::skills::{Roles, sync};
use crate::staff::top_role;
use crate::state::{
    Applicant, CareerEv, ExitRecSnapGear, ExitRecSnapSkills, FeedMessage, GameState,
    GameStateEorAcc, Inbound, JobClauses, JobPost, Office, PendingHire, PendingHireA, Permit,
    Person, Team,
};
use crate::tables::{Provider, tables};
use crate::visits::{away, key};

/// Four months, the same as src/engine/data/internLaw.ts (ES/FR legal caps are six months, so the default stands).
const INTERNSHIP: f64 = 120.0;
const FREELANCE: f64 = 182.0;
/// How much likelier someone who wrote to you is to say yes.
const KEEN: f64 = 0.15;
/// A recruitment agency's fee, as a part of the yearly salary.
const AGENCY: f64 = 0.15;

fn some(x: &Option<String>) -> Option<&str> {
    x.as_deref().filter(|v| !v.is_empty())
}
/// The city a post hires for: its office's or the main one's.
fn city<'a>(s: &'a GameState, office: Option<&str>) -> Option<&'a str> {
    let by = |id: &str| s.offices.iter().find(|o| o.id == id);
    let o = office.and_then(by).or_else(|| by(&s.hq));
    o.map(|o| o.city.as_str())
}
/// The country a post hires in.
pub fn country<'a>(s: &'a GameState, j: &'a JobPost) -> &'a str {
    if let Some(from) = some(&j.from).filter(|_| j.remote != "onsite") {
        return from;
    }
    let here = city(s, j.office.as_deref());
    here.map_or_else(|| s.home_country(), |c| tables().city_country(c))
}
/// What the market pays for a post, where the hire will work.
pub fn market(s: &GameState, j: &JobPost, mode: &str, from: Option<&str>) -> f64 {
    let far = from.filter(|cc| !cc.is_empty() && mode != "onsite");
    let place = match (far, city(s, j.office.as_deref())) {
        (Some(cc), _) => Place::Country(cc),
        (_, Some(c)) => Place::City(c),
        _ => Place::Country(s.home_country()),
    };
    let role = if j.role.is_empty() {
        "backend"
    } else {
        &j.role
    };
    s.market_role(place, role, *j.lvl, j.mgr == Some(true))
}

/// Why nobody can be hired.
pub fn blocked(s: &GameState, mode: &str) -> Option<FeedMessage> {
    let why = |key: &str| Some(msg(key, &[]));
    if let Some(e) = &s.employment {
        return Some(msg(
            "You work full time for {{client}}. Quit before building a team.",
            &[("client", e.client.clone().into())],
        ));
    }
    let Some(company) = &s.company else {
        return why("Register a company first (Company screen).");
    };
    if company.form == "sole" {
        return why("A sole proprietor can't hire. Convert to a limited company.");
    }
    if !s.bank {
        return why("Open a business bank account first.");
    }
    let full = desks::used_all(s) + desks::need(Some(mode)) > desks::capacity(s) + desks::NEARLY;
    if !full || mode == "remote" {
        return None;
    }
    if s.offices.is_empty() {
        return why(
            "There's no room at home. Hire remote, or rent coworking desks or an office (Company → Offices).",
        );
    }
    if s.offices.iter().any(|o| o.sublet.is_some()) {
        let sublet =
            |a: f64, o: &crate::state::Office| a + o.sublet.as_ref().map_or(0.0, |x| *x.desks);
        return Some(msg(
            "Every desk is taken. Rent more space or open a branch (Company → Offices), or hire remote. You sublet {{desks}} desks: you can end that on Team → Hiring.",
            &[("desks", s.offices.iter().fold(0.0, sublet).into())],
        ));
    }
    why(
        "Every desk is taken. Rent more space or open a branch (Company → Offices), or hire remote.",
    )
}
/// There is one CEO, one COO and one CSO.
pub fn seat_taken(s: &GameState, role: &str) -> Option<FeedMessage> {
    if !top_role(role) {
        return None;
    }
    let who = s.people.iter().find(|p| p.role == role && !is_founder(p))?;
    Some(msg(
        "You already have a {{top}}: {{name}}.",
        &[
            ("top", role.to_uppercase().into()),
            ("name", who.name.clone().into()),
        ],
    ))
}

/// The clauses new staff sign.
pub fn clauses(s: &GameState) -> JobClauses {
    s.job_clauses.clone().unwrap_or_default()
}
/// How much a non-compete puts people off, as a part of the pay.
fn noncompete_cost(s: &GameState, cc: &str) -> f64 {
    let n = *clauses(s).nc;
    if n == 0.0 {
        return 0.0;
    }
    let law = tables()
        .noncompete
        .get(cc)
        .or_else(|| tables().noncompete.get(""));
    let paid = law.is_some_and(|l| l.pay > 0.0);
    if paid {
        0.03 * (n / 12.0)
    } else {
        0.06 * (n / 12.0)
    }
}
/// What they would earn elsewhere, and everything besides pay that counts (McFadden 1974).
fn choice(s: &GameState, a: &Applicant, mode: &str, real: bool, place: &str) -> (f64, f64) {
    let cmp = a.cmp.map_or(1.0, |v| v.0);
    let outside = *a.ask * if real || a.iv { cmp } else { 1.02 };
    let known = (real || a.iv) && a.pref.is_some();
    let far = match mode {
        _ if a.cc == place && known => 0.0,
        "onsite" if a.cc == place => -0.1,
        _ if a.cc == place => 0.15,
        "remote" => 0.4,
        "hybrid" => -0.3,
        _ => -1.2,
    };
    let nature = match a.trait_.as_str() {
        "Ambitious" => -0.3,
        "Eager" => 0.4,
        _ => 0.0,
    };
    let at = |m: &str| match m {
        "onsite" => 0_usize,
        "hybrid" => 1,
        _ => 2,
    };
    let wants = a.pref.as_deref().filter(|_| real || a.iv);
    let fit = wants.map_or(0.0, |w| [0.35, -0.15, -0.85][at(w).abs_diff(at(mode))]);
    (outside, 0.015 * (*s.rep - 30.0) + far + nature + fit + 0.6)
}
/// The salary they'd surely say yes to.
pub fn ask_for(s: &GameState, a: &Applicant, mode: &str, real: bool, place: &str) -> f64 {
    let (outside, other) = choice(s, a, mode, real, place);
    ((outside * exp((ln(19.0) - other) / 14.0)) / 50.0).ceil() * 50.0
}
fn named(a: &Applicant) -> Option<f64> {
    a.counter.map(|v| v.0).filter(|v| *v != 0.0)
}
/// The chance they say yes; `real` counts what you only learn in an interview too.
fn accepts(s: &GameState, a: &Applicant, pay: f64, mode: &str, real: bool, place: &str) -> f64 {
    if named(a).is_some_and(|c| pay >= c) {
        return 1.0;
    }
    if pay >= ask_for(s, a, mode, a.iv || named(a).is_some(), place) {
        return 1.0;
    }
    let (outside, other) = choice(s, a, mode, real, place);
    if pay <= 0.0 {
        return 0.0;
    }
    if outside <= 0.0 {
        return 1.0;
    }
    let feel = pay / (1.0 + noncompete_cost(s, place));
    1.0 / (1.0 + exp(-(14.0 * ln(feel / outside) + other)))
}

/// What a candidate says about working for you one way.
#[derive(Serialize)]
pub struct Answer {
    /// the country they'd work for
    cc: String,
    /// what they'd surely sign for, and whether they said so
    ask: f64,
    said: bool,
    /// the chance of a yes at the pay on offer
    odds: f64,
    /// the work permit they'd need first
    permit: Option<FeedMessage>,
}
/// Someone who applied or wrote to you, by how they'd work and, if you have one in mind, a salary.
pub fn answer(s: &GameState, id: &str, mode: &str, pay: Option<f64>) -> Option<Answer> {
    let post = |j: &'_ &JobPost| j.apps.iter().any(|a| a.id == id);
    let post = s.jobs.iter().find(post);
    let wrote = s.inbound.iter().find(|a| a.id == id);
    let at = |o: Option<&str>| match city(s, o) {
        Some(c) => tables().city_country(c),
        None => s.head_country(),
    };
    let (a, role, cc, here) = if let Some(j) = post {
        let a = j.apps.iter().find(|a| a.id == id)?.clone();
        let there = JobPost {
            remote: mode.into(),
            from: j.from.clone(),
            office: j.office.clone(),
            ..JobPost::default()
        };
        let cc = country(s, &there).to_owned();
        (a, &j.role, cc, at(j.office.as_deref()))
    } else {
        let a = wrote?;
        let own = usual_office(s, mode).filter(|_| mode != "remote");
        let cc = at(own.map(|o| o.id.as_str()));
        (as_applicant(a), &a.role, cc.to_owned(), cc)
    };
    let said = a.iv || named(&a).is_some();
    let ask = named(&a).unwrap_or_else(|| ask_for(s, &a, mode, said, &cc));
    let pay = pay.unwrap_or(ask);
    let odds = accepts(s, &a, pay, mode, false, &cc);
    let asks = Worker {
        cc: &a.cc,
        role,
        salary: pay,
        tenure: 0.0,
    };
    let free = mode == "remote" || wrote.is_some_and(|a| a.intern);
    let way = if free {
        None
    } else {
        permits::needed(s, &asks, here, false)
    };
    Some(Answer {
        ask,
        said,
        // whoever writes to you wants the job
        odds: if odds < 1.0 && post.is_none() {
            (odds + KEEN).min(0.99)
        } else {
            odds
        },
        permit: way.map(|w| permits::line(&w, here)),
        cc,
    })
}

/// Contractors ask for the social security they pay themselves; freelancers for a bit more.
pub fn invoice_rate(kind: &str, cc: &str, y: f64) -> f64 {
    let own = 1.0 + 0.5 * security_rate(cc, y);
    match kind {
        "contractor" => own,
        "freelance" => own * 1.15,
        _ => 1.0,
    }
}
pub fn covers(p: &Provider, cc: &str, y: f64) -> bool {
    let banned = matches!(cc, "KP" | "IR" | "SY" | "CU")
        || (y >= 2_022.0 && matches!(cc, "RU" | "BY"))
        || (y >= 2_021.0 && cc == "AF");
    if banned || p.from > y {
        return false;
    }
    let grown = if p.from < 2_012.0 {
        (1.0 + (y - p.from) / 25.0).min(1.6)
    } else {
        1.0
    };
    let n = round(p.n * grown) as usize;
    tables().pool.iter().take(n).any(|(c, _)| c == cc)
}
pub fn fee(s: &GameState, p: &Provider) -> f64 {
    let ours = |x: &&Person| x.eor.as_ref() == Some(&p.id) && engaged(s, x) == "eor";
    fee_for(s, p, s.people.iter().filter(ours).count() as f64)
}
pub fn fee_for(s: &GameState, p: &Provider, heads: f64) -> f64 {
    let plan = s.eor_acc.as_ref().and_then(|a| a.get(&p.id));
    let yearly = plan.is_some_and(|a| a.plan == "annual");
    let volume = match heads {
        50.0.. => 0.8,
        10.0.. => 0.9,
        _ => 1.0,
    };
    let year = pow(0.98, (s.year() - p.from).max(0.0));
    round(p.fee * year * volume * if yearly { 0.85 } else { 1.0 })
}
/// How someone is taken on when you don't say: your own staff where you have a company, else through a provider if
/// that's delegated, else as a contractor.
fn engagement(s: &GameState, cc: &str) -> (&'static str, Option<String>) {
    if has_entity(s, cc) {
        return ("employee", None);
    }
    let y = s.year();
    let people = |p: &Person| p.role == "recruiter" || p.role == "lawyer";
    if s.delegate.employment == Some(true) && s.people.iter().any(people) {
        let all = tables().providers.iter().filter(|p| covers(p, cc, y));
        if let Some(p) = all.min_by(|a, b| fee(s, a).total_cmp(&fee(s, b))) {
            return ("eor", Some(p.id.clone()));
        }
    }
    ("contractor", None)
}

/// What someone on invoices gets for a salary: they pay their own social security.
fn invoiced(s: &GameState, eng: &str, cc: &str, pay: f64) -> f64 {
    if matches!(eng, "contractor" | "freelance") {
        round(pay * invoice_rate(eng, cc, s.year()))
    } else {
        pay
    }
}
/// Hires someone who wrote to you: they want the job.
pub fn take_in(s: &mut GameState, id: &str, team: String, terms: Terms) -> Option<FeedMessage> {
    let a = s.inbound.iter().find(|x| x.id == id)?.clone();
    let mode = terms.mode.as_deref().unwrap_or("onsite");
    let taken = |s: &GameState| {
        let post = Post {
            role: a.role.clone(),
            ..Post::default()
        };
        crate::posting::taken(s, &post)
    };
    if let Some(why) = blocked(s, mode).or_else(|| taken(s)) {
        return Some(why);
    }
    let pay = round(terms.salary.unwrap_or(*a.ask));
    let remote = mode == "remote";
    let office = usual_office(s, mode);
    let own = office.map(|o| tables().city_country(&o.city));
    let here = own.unwrap_or_else(|| s.head_country()).to_owned();
    let place = if remote {
        let hq = s.headquarters().map(|o| tables().city_country(&o.city));
        hq.unwrap_or_else(|| s.head_country()).to_owned()
    } else {
        here.clone()
    };
    let cc = if remote { a.cc.clone() } else { here };
    let own = if terms.eng.is_none() && !has_entity(s, &cc) {
        // a provider first, then on invoices
        let by = Terms {
            eng: Some("eor".into()),
            ..terms.clone()
        };
        let by = by.engagement(s, &cc);
        by.or_else(|_| Ok(("contractor".into(), None)))
    } else {
        let first = terms.eng.clone().or(Some("employee".into()));
        Terms {
            eng: first,
            ..terms.clone()
        }
        .engagement(s, &cc)
    };
    let (eng, provider) = match own {
        Ok(x) => x,
        Err(why) => return Some(why),
    };
    let paid = invoiced(s, &eng, &cc, pay);
    let first = || first_word(&a.name).into();
    let who = as_applicant(&a);
    if let Some(c) = named(&who).filter(|c| pay < *c) {
        return Some(msg(
            "{{v0}} already turned that down: they'd sign for {{v1}}.",
            &[("v0", first()), ("v1", euros(c).into())],
        ));
    }
    let odds = accepts(s, &who, pay, mode, true, &place);
    if odds < 1.0 && !s.rng().chance((odds + KEEN).min(0.99)) {
        let want = ask_for(s, &who, mode, a.iv || named(&who).is_some(), &place);
        if named(&who).is_none() && want > pay {
            for x in s.inbound.iter_mut().filter(|x| x.id == id) {
                x.counter = Some(Num(want));
            }
            return Some(msg(
                "{{v0}} turned down {{v1}}, but would sign for {{v2}}.",
                &[
                    ("v0", first()),
                    ("v1", euros(pay).into()),
                    ("v2", euros(want).into()),
                ],
            ));
        }
        s.inbound.retain(|x| x.id != id);
        return Some(msg(
            "{{v0}} declined and took another job.",
            &[("v0", first())],
        ));
    }
    s.inbound.retain(|x| x.id != id);
    let asks = Worker {
        cc: &a.cc,
        role: &a.role,
        salary: paid,
        tenure: 0.0,
    };
    let free = remote || a.intern;
    let permit = (!free).then(|| permits::needed(s, &asks, &place, false));
    let h = PendingHire {
        src: "inbound".into(),
        role: a.role.clone(),
        sal: Num(paid),
        eng: Some(eng),
        provider,
        mode: mode.into(),
        team,
        a: all_of(a),
        ..PendingHire::default()
    };
    if let Some(way) = permit.flatten() {
        return Some(wait(s, h, &place, &way, 0.0));
    }
    admit(s, h, 0.0);
    None
}
/// Where someone new sits when nobody says.
pub fn usual_office<'a>(s: &'a GameState, mode: &str) -> Option<&'a Office> {
    let by = |id: &str| s.offices.iter().find(|o| o.id == id);
    if let Some(id) = crate::posting::place(s, mode, None).office {
        return by(&id);
    }
    let prefs = desks::Preferences::new(s);
    let allowed = |o: &&Office| {
        let whole = o.sublet.as_ref().is_some_and(|x| x.whole == Some(true));
        !whole && prefs.allows(tables().city_country(&o.city))
    };
    let mut all = s.offices.iter().filter(allowed);
    let first = all.clone().next();
    let room = |o: &&Office| crate::posting::room(s, o) >= desks::need(Some(mode)) - desks::NEARLY;
    all.find(room).or(first).or_else(|| by(&s.hq))
}
fn as_applicant(a: &Inbound) -> Applicant {
    Applicant {
        cc: a.cc.clone(),
        ask: a.ask,
        iv: a.iv,
        cmp: a.cmp,
        counter: a.counter,
        pref: a.pref.clone(),
        trait_: a.trait_.clone(),
        ..Applicant::default()
    }
}
fn all_of(a: Inbound) -> PendingHireA {
    PendingHireA {
        role: Some(a.role),
        intern: Some(a.intern),
        exp: Some(a.exp),
        arr: Some(a.arr),
        note: Some(a.note),
        back: a.back,
        lvl: a.lvl,
        screened: a.screened,
        sex: a.sex,
        id: a.id,
        name: a.name,
        cc: a.cc,
        sk: a.sk,
        techs: a.techs,
        tp: a.tp,
        ask: a.ask,
        trait_: a.trait_,
        iv: a.iv,
        potential: a.potential,
        signal: a.signal,
        lead: a.lead,
        cmp: a.cmp,
        counter: a.counter,
        flagged: a.flagged,
        pref: a.pref,
    }
}

fn job<'a>(s: &'a mut GameState, id: &str) -> Option<&'a mut JobPost> {
    s.jobs.iter_mut().find(|j| j.id == id)
}
/// Offers someone a job. They join, or this says what happened instead.
pub fn offer(
    s: &mut GameState,
    id: &str,
    who: &str,
    pay: f64,
    mode: &str,
) -> Result<(), FeedMessage> {
    let terms = Terms {
        salary: Some(pay),
        mode: Some(mode.into()),
        ..Terms::default()
    };
    offer_as(s, id, who, terms)
}
/// What you put in an offer; the post says the rest.
#[derive(Clone, Default, Deserialize)]
pub struct Terms {
    salary: Option<f64>,
    mode: Option<String>,
    eng: Option<String>,
    provider: Option<String>,
}
impl Terms {
    /// How they are taken on in a country, or why that can't be.
    fn engagement(&self, s: &GameState, cc: &str) -> Result<(String, Option<String>), FeedMessage> {
        let Some(eng) = &self.eng else {
            let (eng, by) = engagement(s, cc);
            return Ok((
                eng.into(),
                self.provider.clone().filter(|_| by.is_some()).or(by),
            ));
        };
        let place = || ("v0", Value::from(tables().country_name(cc)));
        let (own, y) = (has_entity(s, cc), s.year());
        if eng == "employee" && !own {
            return Err(if has_or_awaits(s, cc) {
                msg("Your {{v0}} entity isn't ready yet", &[place()])
            } else {
                msg(
                    "No entity in {{v0}}: register one (Company → Employment), or use an EOR",
                    &[place()],
                )
            });
        }
        if eng != "eor" {
            return Ok((eng.clone(), None));
        }
        if own {
            return Err(msg(
                "You have your own entity there: employ them directly",
                &[],
            ));
        }
        let all = || tables().providers.iter();
        let open = all().filter(|p| covers(p, cc, y));
        match open.min_by(|a, b| fee(s, a).total_cmp(&fee(s, b))) {
            Some(p) => Ok((eng.clone(), self.provider.clone().or(Some(p.id.clone())))),
            None if y < 1_998.0 => Err(msg("", &[])),
            None => {
                let yet = if all().any(|p| p.from <= y) {
                    "yet"
                } else {
                    ""
                };
                let yet = ("v1", yet.into());
                Err(msg("No provider covers {{v0}} {{v1}}", &[place(), yet]))
            }
        }
    }
}
/// Why someone can't be taken on this way in a country.
pub fn refused(s: &GameState, eng: &str, cc: &str) -> Option<FeedMessage> {
    let terms = Terms {
        eng: Some(eng.into()),
        ..Terms::default()
    };
    terms.engagement(s, cc).err()
}
pub fn offer_as(s: &mut GameState, id: &str, who: &str, terms: Terms) -> Result<(), FeedMessage> {
    let Some(j) = s.jobs.iter().find(|j| j.id == id).cloned() else {
        return Ok(());
    };
    let Some(a) = j.apps.iter().find(|a| a.id == who).cloned() else {
        return Ok(());
    };
    let mode = terms.mode.as_deref().unwrap_or(&j.remote);
    if let Some(why) = blocked(s, mode) {
        return Err(why);
    }
    let pay = round(terms.salary.unwrap_or(*j.sal));
    let remote = mode == "remote";
    let from = if remote {
        Some(a.cc.as_str())
    } else {
        j.from.as_deref()
    };
    let floor = (round((market(s, &j, mode, from) * 0.4) / 50.0) * 50.0).max(50.0);
    if pay < floor {
        let v = [("v0", euros(floor).into())];
        return Err(msg("Offer at least {{v0}} a month.", &v));
    }
    let office = city(s, j.office.as_deref()).map(|c| tables().city_country(c));
    let work = office.unwrap_or_else(|| s.head_country()).to_owned();
    let cc = if remote { a.cc.clone() } else { work.clone() };
    let (eng, provider) = terms.engagement(s, &cc)?;
    let mut post = j.clone();
    post.remote = mode.into();
    let place = country(s, &post).to_owned();
    let paid = invoiced(s, &eng, &cc, pay);
    if let Some(taken) = seat_taken(s, &j.role) {
        return Err(taken);
    }
    let first = || first_word(&a.name).into();
    if let Some(c) = named(&a).filter(|c| pay < *c) {
        return Err(msg(
            "{{v0}} already turned that down: they'd sign for {{v1}}.",
            &[("v0", first()), ("v1", euros(c).into())],
        ));
    }
    let odds = accepts(s, &a, pay, mode, true, &place);
    if !s.rng().chance(odds) {
        let want = ask_for(s, &a, mode, a.iv || named(&a).is_some(), &place);
        let Some(now) = job(s, id) else { return Ok(()) };
        if named(&a).is_none() && want > pay {
            for x in now.apps.iter_mut().filter(|x| x.id == who) {
                x.counter = Some(Num(want));
            }
            return Err(msg(
                "{{v0}} turned down {{v1}}, but would sign for {{v2}}.",
                &[
                    ("v0", first()),
                    ("v1", euros(pay).into()),
                    ("v2", euros(want).into()),
                ],
            ));
        }
        now.apps.retain(|x| x.id != who);
        return Err(msg(
            "{{v0}} declined and took another job.",
            &[("v0", first())],
        ));
    }
    if j.chan == "recruiter" {
        let note = format!("Recruiter fee for hiring {}", a.name);
        let cost = round(*j.sal * 12.0 * AGENCY);
        spend(s, "Recruiting|Recruiter fees", cost, note, false);
    }
    // a post for several people stays open until the last one
    let left = j.count.map_or(1.0, |n| n.0) - 1.0;
    if left <= 0.0 {
        s.jobs.retain(|x| x.id != id);
    } else if let Some(now) = job(s, id) {
        now.count = (left > 1.0).then_some(Num(left));
        now.apps.retain(|x| x.id != who);
    }
    let asks = Worker {
        cc: &a.cc,
        role: &j.role,
        salary: pay,
        tenure: 0.0,
    };
    let permit = if remote {
        None
    } else {
        permits::needed(s, &asks, &work, false)
    };
    let h = PendingHire {
        src: "offer".into(),
        a: a.into(),
        role: j.role,
        sal: Num(paid),
        eng: Some(eng),
        provider,
        mode: mode.into(),
        mgr: j.mgr,
        lvl: Some(j.lvl),
        office: j.office,
        team: j.team,
    };
    if let Some(way) = permit {
        return Err(wait(s, h, &work, &way, left));
    }
    admit(s, h, left);
    Ok(())
}
impl From<Applicant> for PendingHireA {
    fn from(a: Applicant) -> Self {
        Self {
            screened: a.screened,
            sex: a.sex,
            id: a.id,
            name: a.name,
            cc: a.cc,
            sk: a.sk,
            techs: a.techs,
            tp: a.tp,
            ask: a.ask,
            trait_: a.trait_,
            iv: a.iv,
            potential: a.potential,
            signal: a.signal,
            lead: a.lead,
            cmp: a.cmp,
            counter: a.counter,
            flagged: a.flagged,
            pref: a.pref,
            ..Self::default()
        }
    }
}
/// They said yes, and wait for a work permit.
fn wait(s: &mut GameState, h: PendingHire, dest: &str, way: &Way, left: f64) -> FeedMessage {
    let asked = Permit {
        kind: "hire".into(),
        name: h.a.name.clone(),
        cc: h.a.cc.clone(),
        hire: Some(h),
        ..Permit::default()
    };
    let p = permits::start(s, asked, dest, way);
    let facts = || -> Vec<(&str, Value)> {
        vec![
            ("name", p.name.clone().into()),
            ("route", msg(&p.route_name, &[]).into()),
            ("days", (*p.ready - *p.start).into()),
            ("country", tables().country_name(dest).into()),
        ]
    };
    let head = msg(
        "{{name}} accepted: waiting for a work permit",
        &facts()[..1],
    );
    let more: Value = if left > 0.0 {
        msg(
            "{{left}} more to hire on this post. ",
            &[("left", left.into())],
        )
        .into()
    } else {
        "".into()
    };
    let mut all = facts();
    all.push(("v0", more));
    let body = msg(
        "{{v0}}{{name}} needs a permit to work in {{country}}: {{route}}. The decision takes about {{days}} days; they join the day it's granted. Team → Hiring shows it.",
        &all,
    );
    feed(s, "good", head, body, None, None);
    msg(
        "{{name}} said yes. They need a permit first: {{route}}, about {{days}} days.",
        &facts(),
    )
}

/// The highest level whose bar someone clears.
pub fn level_for(x: f64) -> f64 {
    let top = LEVEL_BAR.iter().rposition(|bar| x >= *bar);
    top.unwrap_or(0) as f64
}
/// Care for customers someone starts with.
pub fn care_start(role: &str, level: f64, sales: f64) -> f64 {
    round(if role == "support" {
        25.0 + level * 12.0
    } else {
        4.0 + sales * 0.25
    })
}
/// Reliability, security and database skills someone starts with.
pub fn starts(role: &str, level: f64, code: f64, ops: f64) -> [f64; 3] {
    let dept = department(role);
    let tech = matches!(dept, "eng" | "ops" | "qa" | "founder");
    let rel = match dept {
        _ if role == "sre" => 40.0 + level * 10.0,
        "ops" => 20.0 + level * 10.0,
        "eng" | "qa" | "founder" => 0.2 * ops,
        _ => 0.0,
    };
    let sec = match dept {
        "security" => 20.0 + level * 10.0,
        _ if tech => 0.1 * (code + ops),
        _ => 0.0,
    };
    let db = match role {
        "dba" => 30.0 + level * 10.0,
        _ if tech => 0.25 * (code + ops),
        _ => 0.0,
    };
    [rel, sec, db].map(round)
}
/// The thirteen skills an applicant would bring on their first day.
pub fn first_day_skills(role: &str, sk: [Num; 4], lead: f64) -> ExitRecSnapSkills {
    let level = level_for(best(&sk));
    let [rel, sec, db] = starts(role, level, *sk[0], *sk[2]).map(|v| Some(Num(v)));
    let mut p = Person {
        role: role.into(),
        sk,
        lead: Num(lead),
        care: Some(Num(care_start(role, level, *sk[3]))),
        rel,
        sec,
        db,
        ..Person::default()
    };
    let roles = Roles::default();
    sync(&mut p, roles.get(roles.index(role)));
    p.skills.unwrap_or_default()
}
pub fn best(sk: &[Num; 4]) -> f64 {
    sk.iter().fold(f64::MIN, |a, v| a.max(v.0))
}
pub fn person(s: &mut GameState, a: &PendingHireA, role: &str, pay: f64) -> Person {
    let id = s.uid("h");
    let top = best(&a.sk);
    let level = level_for(top);
    let [code, _, ops, sales] = a.sk.map(|v| v.0);
    let care = care_start(role, level, sales);
    let [rel, sec, db] = starts(role, level, code, ops);
    let tp = a.tp.clone().unwrap_or_else(|| {
        let known = |i: usize| round((top * if i > 0 { 0.75 } else { 0.95 }).max(20.0));
        let all = a.techs.iter().enumerate();
        all.map(|(i, t)| (t.clone(), Num(known(i)))).collect()
    });
    let sex = a.sex.clone().unwrap_or_else(|| sex_of(&a.name).into());
    let mut p = Person {
        id,
        name: a.name.clone(),
        sex: Some(sex),
        cc: a.cc.clone(),
        role: role.into(),
        sk: a.sk,
        techs: a.techs.clone(),
        tp,
        morale: Num(86.0),
        fatigue: Num(20.0),
        salary: Num(pay),
        level: Num(level_for(role_of(role).craft_of(&a.sk, care))),
        track: "ic".into(),
        level_since: s.day,
        hired: s.day,
        trait_: a.trait_.clone(),
        lead: a.lead.unwrap_or(Num(10.0)),
        care: Some(Num(care)),
        rel: Some(Num(rel)),
        sec: Some(Num(sec)),
        db: Some(Num(db)),
        rec_since: s.day,
        gear: ExitRecSnapGear {
            pc: "presario".into(),
            mon: "crt15".into(),
            mon_n: Num(1.0),
            desk: "galant".into(),
            chair: "basic".into(),
            per: None,
        },
        ..Person::default()
    };
    p.joined_as = Some(title(&p));
    p
}
/// The sex a first name belongs to in the game's lists.
pub fn sex_of(name: &str) -> &'static str {
    let first = name.split(' ').next().unwrap_or_default();
    if tables().female.contains(first) {
        "f"
    } else {
        "m"
    }
}
/// Someone who worked here before gets their old card back.
fn welcome_back(s: &mut GameState, a: &PendingHireA, p: &mut Person) {
    let all = s.exits.iter().flatten();
    let Some(i) = all.clone().position(|e| Some(key(e)) == a.back) else {
        return;
    };
    let Some(e) = all.clone().nth(i).cloned() else {
        return;
    };
    let Some(old) = &e.snap else { return };
    let gone = away(s, &e);
    if let Some(e) = s.exits.as_mut().and_then(|all| all.get_mut(i)) {
        e.back = Some(s.day);
    }
    let at = some(&e.to).map_or_else(String::new, |t| format!(" at {t}"));
    let mut log = old.log.clone().unwrap_or_default();
    log.push(CareerEv {
        d: s.day,
        k: "stay".into(),
        t: format!("Came back after {gone}{at}"),
        sal: p.salary,
        was: Some(old.salary),
    });
    p.id.clone_from(&e.id);
    p.log = Some(log);
    (p.paid, p.potential) = (old.paid, old.potential);
    p.level = a.lvl.unwrap_or(p.level);
    p.morale = Num(88.0);
}
/// Takes someone on: their card, desk, team, equipment, and the news.
pub fn admit(s: &mut GameState, h: PendingHire, left: f64) {
    let a = &h.a;
    let mut p = person(s, a, &h.role, *h.sal);
    let inbound = h.src == "inbound";
    let eng = h
        .eng
        .clone()
        .or_else(|| (!inbound).then(|| "employee".into()));
    if eng.as_deref() == Some("eor") {
        p.eor.clone_from(&h.provider);
        let day = s.day;
        if let Some(id) = &h.provider {
            let all = s.eor_acc.get_or_insert_default();
            all.entry(id.clone()).or_insert_with(|| GameStateEorAcc {
                since: day,
                plan: "monthly".into(),
                ..GameStateEorAcc::default()
            });
        }
    }
    if eng.as_deref() == Some("freelance") {
        p.until = Some(Num(*s.day + FREELANCE));
    }
    p.eng = eng;
    p.mode = (h.mode != "onsite").then(|| h.mode.clone());
    if inbound {
        desks::seat(s, &mut p, None);
        p.potential = a.potential;
        if a.intern == Some(true) {
            p.intern_until = Some(Num(*s.day + INTERNSHIP));
            p.level = Num(0.0);
        }
        if some(&a.back).is_some() {
            welcome_back(s, a, &mut p);
        }
    } else {
        if let Some(level) = h.lvl.filter(|l| h.mgr == Some(true) && **l >= 3.0) {
            p.track = "mgr".into();
            p.level = level;
        }
        desks::seat(s, &mut p, h.office.as_deref());
    }
    let own = s.teams.iter().position(|t| t.id == h.team);
    let team = own.unwrap_or(0);
    let team = (!is_c_level(&p) && team < s.teams.len()).then_some(team);
    let back = inbound && some(&a.back).is_some();
    join(s, p, team, left, back);
}
/// A search firm finds a manager from outside, paid at least this. Returns their name and pay.
pub fn hire_outside(s: &mut GameState, role: &str, level: f64, floor: f64) -> (String, f64) {
    let post = JobPost {
        id: "board".into(),
        role: role.into(),
        lvl: Num(level),
        remote: "onsite".into(),
        chan: "recruiter".into(),
        mgr: Some(true),
        posted: s.day,
        ..JobPost::default()
    };
    let a = applicant(s, &post);
    let pay = a.ask.max(floor);
    let mut p = person(s, &a.into(), role, pay);
    p.eng = Some("employee".into());
    p.track = "mgr".into();
    p.level = Num(p.level.max(level));
    let main = s.hq.clone();
    desks::seat(s, &mut p, Some(&main));
    let name = p.name.clone();
    join(s, p, None, 0.0, false);
    (name, pay)
}
/// Signs their clauses and joins: a team, equipment and the news.
fn join(s: &mut GameState, mut p: Person, team: Option<usize>, left: f64, back: bool) {
    let mut c = clauses(s);
    if *c.nc != 0.0 || c.ip || c.conf {
        if matches!(p.eng.as_deref(), Some("contractor" | "freelance")) {
            c.nc = Num(0.0);
        }
        p.clauses = Some(c);
    }
    if let Some(t) = team {
        s.teams[t].members.push(p.id.clone());
    }
    if p.role == "ceo" {
        s.people.push(p.clone());
        ceo_arrives(s);
        p = s.people.pop().unwrap_or(p);
    }
    let (cost, note) = desks::equip(s, &mut p);
    s.people.push(p.clone());
    spend(s, "Office|Equipment", cost, note, true);
    news(s, &p, team, left, back);
    if let Some(t) = team.filter(|_| is_manager(&p)) {
        warn_extra_managers(s, t);
    }
}
fn news(s: &mut GameState, p: &Person, team: Option<usize>, left: f64, back: bool) {
    let head = if back {
        "{{name}} is back"
    } else {
        "{{name}} joined"
    };
    let more: Value = if left > 0.0 {
        msg(
            " {{left}} more to hire on this post.",
            &[("left", left.into())],
        )
        .into()
    } else {
        "".into()
    };
    let mut v = vec![
        ("role", title(p).into()),
        ("pay", euros(*p.salary).into()),
        ("more", more),
    ];
    let body = match team {
        Some(t) => {
            v.push(("team", team_name(&s.teams[t])));
            msg(
                "{{role}}. Team: {{team}}. Monthly pay: {{pay}}.{{more}}",
                &v,
            )
        }
        None => msg("{{role}}. Monthly pay: {{pay}}.{{more}}", &v),
    };
    let head = msg(head, &[("name", p.name.clone().into())]);
    feed(s, "good", head, body, None, Some(msg("People team", &[])));
}

/// Names the game gives to teams.
const NAMES: [&str; 14] = [
    "Just me",
    "Founding team",
    "New team",
    "Client delivery",
    "Product",
    "Support",
    "Growth",
    "Platform",
    "Client work",
    "Finance",
    "People",
    "Legal",
    "Security",
    "SRE",
];
/// How a director names teams after their products.
const ENDINGS: [&str; 11] = [
    "squad",
    "support",
    "growth",
    "platform",
    "security",
    "SRE",
    "client delivery",
    "finance",
    "people",
    "legal",
    "reserve",
];
/// A team's name to translate, or as the player wrote it.
pub fn team_name(t: &Team) -> Value {
    if t.user_named == Some(true) {
        return t.name.clone().into();
    }
    let digits = |n: &str| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit());
    let split = t.name.rsplit_once(' ').filter(|(_, n)| digits(n));
    let numbered = |m: FeedMessage, n: Option<&str>| -> Value {
        let Some(n) = n.and_then(|n| n.parse::<f64>().ok()) else {
            return m.into();
        };
        msg("{{name}} {{n}}", &[("name", m.into()), ("n", n.into())]).into()
    };
    let tries = [
        Some((t.name.as_str(), None)),
        split.map(|(base, n)| (base, Some(n))),
    ];
    for (name, n) in tries.iter().flatten() {
        let base = |end: &&str| {
            name.strip_suffix(*end)?
                .strip_suffix(' ')
                .filter(|b| !b.is_empty())
        };
        if let Some((end, base)) = ENDINGS.iter().find_map(|e| Some((e, base(e)?))) {
            let m = msg(&format!("{{{{base}}}} {end}"), &[("base", base.into())]);
            return numbered(m, *n);
        }
    }
    let (name, n) = split.map_or((t.name.as_str(), None), |(b, n)| (b, Some(n)));
    if NAMES.contains(&name) {
        return numbered(msg(name, &[]), n);
    }
    t.name.clone().into()
}
