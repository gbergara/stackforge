//! How people are employed in each country, month by month (`employmentMonth` in `src/engine/employment.ts`).
use crate::actions::Reply;
use crate::careers::is_lead;
use crate::crew::is_founder;
use crate::feed::{Value, feed, join, msg};
use crate::hiring::{covers, fee, fee_for, invoice_rate};
use crate::hr::legal;
use crate::ids::next_to;
use crate::js::{euros, pow, round};
use crate::json::Num;
use crate::leavers::{depart, first_word};
use crate::managers::manager;
use crate::money::spend;
use crate::outsourcing::{best_pay, entity_monthly, security_rate};
use crate::registration::has_card;
use crate::severance::{employment_country, engaged, has_entity, has_or_awaits, office_country};
use crate::state::{FeedMessage, GameState, GameStateEntitie, GameStateEorAcc, Person};
use crate::tables::{Provider, tables};

/// The highest risk a year of being taken for an employee that HR lets pass.
pub const RISKY: f64 = 0.08;
const HALF_YEAR: f64 = 182.0;

/// Whether Legal or People can handle contracts.
fn handled(s: &GameState) -> bool {
    let can = |p: &Person| p.role == "recruiter" || p.role == "lawyer";
    s.delegate.employment == Some(true) && s.people.iter().any(can)
}
fn on_invoice(kind: &str) -> bool {
    matches!(kind, "contractor" | "freelance")
}
fn provider(id: Option<&String>) -> Option<&'static Provider> {
    tables().providers.iter().find(|p| Some(&p.id) == id)
}
/// The cheapest provider that employs people in a country.
fn cheapest(s: &GameState, cc: &str) -> Option<&'static Provider> {
    let y = s.year();
    let all = tables().providers.iter().filter(|p| covers(p, cc, y));
    all.min_by(|a, b| fee(s, a).total_cmp(&fee(s, b)))
}
fn through(s: &GameState, id: &str) -> f64 {
    let ours = |p: &&Person| p.eor.as_deref() == Some(id) && engaged(s, p) == "eor";
    s.people.iter().filter(ours).count() as f64
}
fn account(s: &mut GameState, id: &str) {
    let day = s.day;
    let all = s.eor_acc.get_or_insert_default();
    all.entry(id.into()).or_insert_with(|| GameStateEorAcc {
        since: day,
        plan: "monthly".into(),
        ..Default::default()
    });
}

/// How closely a country's inspectors look at people on invoices, from 0 to 1.
pub fn strictness(cc: &str, y: f64) -> f64 {
    tables().strict.get(cc).map_or(0.35, |t| {
        let now = t.iter().rev().find(|(from, _)| y >= *from);
        now.unwrap_or(&t[0]).1
    })
}
/// What an inspector sees of someone on invoices.
pub struct Contract<'a> {
    cc: &'a str,
    strict: f64,
    years: f64,
    freelance: bool,
    /// leads others, works on site, and has their paperwork run by a provider
    manages: bool,
    on_site: bool,
    platform: bool,
    legal: f64,
}
impl<'a> Contract<'a> {
    pub fn new(s: &'a GameState, p: &'a Person) -> Option<Self> {
        let kind = engaged(s, p);
        if !on_invoice(kind) {
            return None;
        }
        let cc = employment_country(s, p);
        let reports = |x: &Person| x.id != p.id && manager(s, x).is_some_and(|m| m.id == p.id);
        Some(Self {
            cc,
            strict: strictness(cc, s.year()),
            years: (*s.day - *p.hired) / 365.0,
            freelance: kind == "freelance",
            manages: p.track == "mgr" || (is_lead(p) && s.people.iter().any(reports)),
            on_site: p.mode.as_deref() != Some("remote"),
            platform: p.cman.as_ref().is_some_and(|c| !c.is_empty()),
            legal: legal(s),
        })
    }
    /// Chance a year that an inspector finds they work like an employee.
    pub fn risk(&self) -> f64 {
        let or = |yes: bool, k: f64| if yes { k } else { 1.0 };
        let mut r = 0.1
            * self.strict
            * or(self.years > 1.0, 1.5)
            * or(self.years > 3.0, 1.4)
            * or(self.manages, 2.0)
            * or(self.on_site, 2.2);
        if self.freelance && self.years < 1.0 {
            r *= 0.2;
        }
        if self.platform {
            r *= 0.6;
        }
        (r * (1.0 - 0.5 * self.legal)).min(0.6)
    }
    /// What makes it so.
    pub fn why(&self) -> Vec<FeedMessage> {
        let mut out = vec![match (self.freelance, self.years < 1.0) {
            (true, true) => "a short freelance contract (under a year) looks like real freelancing",
            (true, false) => {
                "freelancing only for you for over a year, renewed again and again: that looks like a job"
            }
            _ => "a contractor working only for you",
        }];
        if self.years > 3.0 {
            out.push("with you for over three years");
        } else if self.years > 1.0 {
            out.push("with you for over a year");
        }
        if self.manages {
            out.push("manages people, like an employee would");
        }
        if self.on_site {
            out.push("works at your office, on your hours");
        }
        let mut out: Vec<_> = out.into_iter().map(|k| msg(k, &[])).collect();
        if self.strict >= 0.7 {
            let country = msg(tables().country_name(self.cc), &[]);
            out.push(msg(
                "{{country}} inspects disguised employment strictly",
                &[("country", country.into())],
            ));
        }
        if self.platform {
            out.push(msg("contractor-management platform: lower risk", &[]));
        }
        if self.legal > 0.0 {
            out.push(msg(
                "your legal counsel keeps the paperwork clean: lower risk",
                &[],
            ));
        }
        out
    }
}
pub fn risk(s: &GameState, p: &Person) -> f64 {
    Contract::new(s, p).map_or(0.0, |c| c.risk())
}
/// What it costs then: social security for the months worked, and a fine.
pub fn exposure(s: &GameState, p: &Person) -> f64 {
    let months = ((*s.day - *p.hired) / 30.4).clamp(1.0, 48.0);
    let rate = security_rate(employment_country(s, p), s.year());
    round(*p.salary * rate * months * (1.3 - 0.25 * legal(s)))
}

/// Registering a company in Estonia as an e-resident is cheap and quick: the state's fee with a year of legal address, and
/// days.
pub const ONLINE: (f64, f64) = (465.0, 11.0);
fn as_eresident(s: &GameState, cc: &str) -> bool {
    let home = s.company.as_ref().and_then(|c| c.cc.as_deref());
    cc == "EE" && has_card(s) && home != Some("EE")
}
pub fn setup_cost(s: &GameState, cc: &str) -> f64 {
    if as_eresident(s, cc) {
        return ONLINE.0;
    }
    let base = 2_500.0 + 4_000.0 * best_pay(cc).clamp(0.25, 3.0);
    round((base * (1.0 - 0.4 * legal(s))) / 100.0) * 100.0
}
pub fn setup_days(s: &GameState, cc: &str) -> f64 {
    if as_eresident(s, cc) {
        return ONLINE.1;
    }
    let (all, y) = (&tables().employers, s.year());
    let law = all.get(cc).or_else(|| all.get("ES")).map(|c| &c.setup);
    let days = law.map_or(0.0, |t| {
        let now = t.iter().rev().find(|(from, _)| y >= *from);
        now.unwrap_or(&t[0]).1
    });
    round((days + 35.0) * (1.0 - 0.3 * legal(s)))
}
pub fn can_open(s: &GameState, cc: &str) -> bool {
    let y = s.year();
    let banned = matches!(cc, "KP" | "IR" | "SY" | "CU")
        || (y >= 2_022.0 && matches!(cc, "RU" | "BY"))
        || (y >= 2_021.0 && cc == "AF");
    !banned && tables().cities.rows.iter().any(|c| c.cc == cc)
}
/// The companies a game had before it kept a list: at home, and wherever there's an office.
pub fn known_entities(s: &GameState) -> Vec<GameStateEntitie> {
    let home = s.company.as_ref().map(|_| s.head_country());
    let offices = s.offices.iter().map(|o| tables().city_country(&o.city));
    let mut all: Vec<GameStateEntitie> = Vec::new();
    for cc in home.into_iter().chain(offices) {
        if !all.iter().any(|e| e.cc == cc) {
            all.push(GameStateEntitie {
                cc: cc.into(),
                kind: if all.is_empty() { "hq" } else { "sub" }.into(),
                ..Default::default()
            });
        }
    }
    all
}
/// Pays for the paperwork of a subsidiary and starts it.
fn open_entity(s: &mut GameState, cc: &str, cost: f64) -> FeedMessage {
    let name = tables().country_name(cc);
    let note = format!("Registering a subsidiary in {name}");
    spend(s, "Admin|Entity set-up", cost, note, false);
    let days = setup_days(s, cc);
    let new = GameStateEntitie {
        cc: cc.into(),
        kind: "sub".into(),
        opened: s.day,
        ready: Num(*s.day + days),
    };
    if s.entities.is_none() {
        s.entities = Some(known_entities(s));
    }
    s.entities.get_or_insert_default().push(new);
    msg(
        "Registering your {{v0}} subsidiary: about {{days}} days, then {{v2}} a month to keep it.",
        &[
            ("v0", name.into()),
            ("days", days.into()),
            ("v2", euros(entity_monthly(cc)).into()),
        ],
    )
}
/// A company where you now need one, if you can pay for it.
pub fn ensure_entity(s: &mut GameState, cc: &str) -> Option<FeedMessage> {
    if s.company.is_none() || has_or_awaits(s, cc) {
        return None;
    }
    if s.entities.is_none() {
        s.entities = Some(known_entities(s));
    }
    if !can_open(s, cc) {
        return None;
    }
    let cost = setup_cost(s, cc);
    (*s.cash >= cost).then(|| open_entity(s, cc, cost))
}

/// Changes how someone is employed, if the law and the providers allow it.
fn employ(s: &mut GameState, i: usize, kind: &str) {
    let p = &s.people[i];
    let cc = if p.mode.as_deref() == Some("remote") {
        p.cc.clone()
    } else {
        office_country(s, p).to_owned()
    };
    let was = engaged(s, p).to_owned();
    let by = match kind {
        "employee" if !has_entity(s, &cc) => return,
        "eor" => match cheapest(s, &cc) {
            None => return,
            by => by,
        },
        _ => None,
    };
    if let Some(by) = by {
        account(s, &by.id);
    }
    let rate = invoice_rate(&was, &cc, s.year());
    let p = &mut s.people[i];
    p.eor = by.map(|x| x.id.clone());
    if on_invoice(&was) {
        // an invoice includes their own social security: pay on a contract doesn't
        p.salary = Num(round(*p.salary / rate / 50.0) * 50.0);
    }
    p.eng = Some(kind.into());
    p.until = None;
    p.cman = None;
}
/// A proper contract for someone on invoices: your own, or a provider's.
fn proper(s: &GameState, cc: &str) -> Option<&'static str> {
    if has_entity(s, cc) {
        return Some("employee");
    }
    cheapest(s, cc).map(|_| "eor")
}
fn called(kind: &str) -> &'static str {
    match kind {
        "employee" => "employee",
        _ => "through an EOR",
    }
}

pub fn employment_month(s: &mut GameState) {
    let day = *s.day;
    let due = |a: &GameStateEorAcc| a.plan == "annual" && a.until.is_some_and(|d| day >= *d);
    let accounts = s.eor_acc.iter().flatten().filter(|(_, a)| due(a));
    let accounts: Vec<(String, f64)> = accounts
        .map(|(id, _)| (id.clone(), through(s, id)))
        .collect();
    for (id, n) in accounts {
        if let Some(a) = s.eor_acc.as_mut().and_then(|all| all.get_mut(&id)) {
            a.until = Some(Num(day + 365.0));
            a.seats = Some(Num(n.max(3.0)));
        }
    }
    if s.entities.is_some() {
        misplaced(s);
    }
    let ids: Vec<String> = s.people.iter().map(|p| p.id.clone()).collect();
    let mut near = 0; // someone may leave on the way
    for id in ids {
        let Some(i) = next_to(&s.people, &mut near, &id) else {
            continue;
        };
        if !is_founder(&s.people[i]) {
            one_month(s, i);
        }
    }
    if handled(s) {
        tidy(s);
    }
}

/// A move can leave an employee working where you have no company: put it right.
fn misplaced(s: &mut GameState) {
    for i in 0..s.people.len() {
        let p = &s.people[i];
        if is_founder(p) || engaged(s, p) != "employee" {
            continue;
        }
        let cc = employment_country(s, p).to_owned();
        if has_or_awaits(s, &cc) {
            continue;
        }
        let name = p.name.clone();
        let country = tables().country_name(&cc);
        if let Some(reg) = ensure_entity(s, &cc) {
            let head = msg("Registered a {{v0}} subsidiary", &[("v0", country.into())]);
            let body = msg(
                "{{name}} works there now and needs a local employer. {{reg}}",
                &[("name", name.into()), ("reg", reg.into())],
            );
            feed(s, "", head, body, None, None);
            continue;
        }
        let by = cheapest(s, &cc);
        if let Some(by) = by {
            s.people[i].eng = Some("eor".into());
            s.people[i].eor = Some(by.id.clone());
            account(s, &by.id);
        } else {
            s.people[i].eng = Some("contractor".into());
        }
        let head = msg(
            "{{name}} now works in {{v1}}, where you have no entity",
            &[("name", name.into()), ("v1", country.into())],
        );
        let body = match by {
            Some(by) => msg(
                "Employed through {{name}} from now on ({{v1}} a month). Register a subsidiary there to employ them directly.",
                &[
                    ("name", by.name.as_str().into()),
                    ("v1", euros(fee(s, by)).into()),
                ],
            ),
            None => msg(
                "Moved to a contractor agreement: no EOR provider covers that country yet.",
                &[],
            ),
        };
        feed(s, "bad", head, body, None, None);
    }
}

fn one_month(s: &mut GameState, i: usize) {
    let kind = engaged(s, &s.people[i]).to_owned();
    if kind == "eor" {
        if let Some(by) = provider(s.people[i].eor.as_ref())
            && !s.rng().chance(pow(by.q, 1.0 / 3.0))
        {
            let p = &mut s.people[i];
            p.morale = Num((*p.morale - 6.0).max(1.0));
            let first: Value = first_word(&p.name).into();
            let head = msg(
                "{{name}} got {{v1}}'s pay wrong",
                &[("name", by.name.as_str().into()), ("v1", first)],
            );
            let body = msg(
                "A payroll mistake: {{v0}} was paid late or short this month. {{name}} is fixing it, but it hurt (morale −6).",
                &[
                    ("v0", first_word(&p.name).into()),
                    ("name", by.name.as_str().into()),
                ],
            );
            feed(s, "bad", head, body, None, None);
        }
        return;
    }
    if !on_invoice(&kind) {
        return;
    }
    let odds = risk(s, &s.people[i]) / 12.0;
    if s.rng().chance(odds) {
        inspected(s, i);
        return;
    }
    let p = &s.people[i];
    let Some(until) = p.until.filter(|_| kind == "freelance") else {
        return;
    };
    if handled(s) && *until - *s.day < 31.0 {
        s.people[i].until = Some(Num(*until + HALF_YEAR));
        return;
    }
    if *s.day >= *until {
        let (id, name) = (p.id.clone(), p.name.clone());
        let head = msg(
            "{{v0}}'s freelance contract ended",
            &[("v0", first_word(&name).into())],
        );
        let body = msg(
            "{{name}} has moved on. Renew contracts before they end (Company → Employment).",
            &[("name", name.into())],
        );
        feed(s, "", head, body, None, None);
        depart(s, &id, "contract ended");
    }
}
/// The inspectors rule that someone on invoices is an employee.
fn inspected(s: &mut GameState, i: usize) {
    let p = &s.people[i];
    let (id, name, cost) = (p.id.clone(), p.name.clone(), exposure(s, p));
    let cc = employment_country(s, p).to_owned();
    let note = format!("Disguised employment: {name}");
    spend(s, "Taxes|Labour inspection", cost, note, false);
    let to = proper(s, &cc);
    if let Some(to) = to {
        employ(s, i, to);
    }
    let after = match to {
        Some(to) => msg("They're now {{v0}}.", &[("v0", called(to).into())]),
        None => msg("With no way to employ them there, the contract ends.", &[]),
    };
    let head = msg(
        "Labour inspection: {{v0}} was a disguised employee",
        &[("v0", first_word(&name).into())],
    );
    let body = msg(
        "{{v0}}'s inspectors ruled that {{name}} works for you like an employee. You pay {{v2}}: back social security and a fine. {{v3}}",
        &[
            ("v0", tables().country_name(&cc).into()),
            ("name", name.into()),
            ("v2", euros(cost).into()),
            ("v3", after.into()),
        ],
    );
    feed(s, "bad", head, body, None, None);
    if to.is_none() {
        depart(s, &id, "contract ended");
    }
}

/// HR or Legal puts contracts in order: proper ones for risky contractors, your own where you have a company,
/// yearly plans, and a subsidiary where providers' fees cost more than running one.
fn tidy(s: &mut GameState) {
    let mut done = Vec::new();
    for i in 0..s.people.len() {
        let p = &s.people[i];
        if is_founder(p) {
            continue;
        }
        let cc = if p.mode.as_deref() == Some("remote") {
            p.cc.clone()
        } else {
            office_country(s, p).to_owned()
        };
        let kind = engaged(s, p);
        let name = first_word(&p.name);
        if kind == "contractor" && risk(s, p) >= RISKY {
            if let Some(to) = proper(s, &cc) {
                employ(s, i, to);
                done.push(msg(
                    "{{name}} → {{to}}",
                    &[("name", name.into()), ("to", called(to).into())],
                ));
            }
        } else if kind == "eor" && has_entity(s, &cc) {
            employ(s, i, "employee");
            let country = tables().country_name(&cc);
            done.push(msg(
                "{{name}} → your {{cc}} entity",
                &[("name", name.into()), ("cc", country.into())],
            ));
        }
    }
    let y = s.year();
    for by in &tables().providers {
        let n = through(s, &by.id);
        let day = *s.day;
        let own = s.eor_acc.as_mut().and_then(|all| all.get_mut(&by.id));
        let Some(a) = own.filter(|a| n >= 3.0 && a.plan == "monthly") else {
            continue;
        };
        if by.from <= y {
            a.plan = "annual".into();
            a.seats = Some(Num(n));
            a.until = Some(Num(day + 365.0));
        }
        done.push(msg(
            "{{name}}: annual plan",
            &[("name", by.name.as_str().into())],
        ));
    }
    if legal(s) > 0.0 {
        subsidiaries(s, &mut done);
    }
    let who = if legal(s) > 0.0 { "Legal" } else { "HR" };
    let Some(list) = join("{{a}}; {{b}}", done) else {
        return;
    };
    let head = msg(
        "{{v0}} sorted out employment contracts",
        &[("v0", msg(who, &[]).into())],
    );
    let body = msg("{{list}}.", &[("list", list.into())]);
    feed(s, "", head, body, None, None);
}
fn subsidiaries(s: &mut GameState, done: &mut Vec<FeedMessage>) {
    let mut countries: Vec<String> = Vec::new();
    for p in s.people.iter().filter(|p| engaged(s, p) == "eor") {
        if !countries.contains(&p.cc) {
            countries.push(p.cc.clone());
        }
    }
    for cc in countries {
        let there = |p: &&Person| p.cc == cc && engaged(s, p) == "eor";
        let there: Vec<&Person> = s.people.iter().filter(there).collect();
        if !can_open(s, &cc) || there.len() < 4 {
            continue;
        }
        let n = there.len() as f64;
        let each = |p: &&Person| provider(p.eor.as_ref()).map_or(0.0, |x| fee(s, x));
        let fees = there.iter().map(each).fold(0.0, |a, v| a + v);
        let cost = setup_cost(s, &cc);
        let worth = fees > 1.5 * entity_monthly(&cc) && s.funds() > 3.0 * cost;
        if worth && !has_or_awaits(s, &cc) {
            if s.company.is_some() {
                open_entity(s, &cc, cost);
            }
            let name = tables().country_name(&cc);
            done.push(msg(
                "a {{cc}} subsidiary for {{n}} people",
                &[("cc", name.into()), ("n", n.into())],
            ));
        }
    }
}

/// Registers a company in a country.
pub fn start_entity(s: &mut GameState, cc: &str) -> Reply {
    if s.company.is_none() {
        return Some(msg("Register your company first.", &[]));
    }
    if !tables().cities.rows.iter().any(|c| c.cc == cc) {
        return None;
    }
    if s.entities.is_none() {
        s.entities = Some(known_entities(s));
    }
    let place = ("v0", Value::from(tables().country_name(cc)));
    if s.entities.iter().flatten().any(|e| e.cc == cc) {
        return Some(msg("You already have an entity in {{v0}}.", &[place]));
    }
    let cost = setup_cost(s, cc);
    if *s.cash < cost {
        return Some(msg(
            "Setting up in {{v0}} costs {{v1}}.",
            &[place, ("v1", euros(cost).into())],
        ));
    }
    if !can_open(s, cc) {
        return Some(msg(
            "Sanctions: you can't set up a company in {{v0}}.",
            &[place],
        ));
    }
    Some(open_entity(s, cc, cost))
}
pub fn close_entity(s: &mut GameState, cc: &str) -> Reply {
    if s.entities.is_none() {
        s.entities = Some(known_entities(s));
    }
    let e = s.entities.iter().flatten().find(|e| e.cc == cc)?;
    if e.kind == "hq" {
        return None;
    }
    let here = |p: &&Person| {
        !is_founder(p) && engaged(s, p) == "employee" && employment_country(s, p) == cc
    };
    let staff = s.people.iter().filter(here).count() as f64;
    if staff > 0.0 {
        let are = msg(
            if staff == 1.0 {
                "person is"
            } else {
                "people are"
            },
            &[],
        );
        return Some(msg(
            "{{staff}} {{v1}} employed there: move them first.",
            &[("staff", staff.into()), ("v1", are.into())],
        ));
    }
    let there = |o: &crate::state::Office| tables().city_country(&o.city) == cc;
    if s.offices.iter().any(there) {
        return Some(msg("You still have an office there.", &[]));
    }
    let cost = round(setup_cost(s, cc) * 0.6);
    let name = tables().country_name(cc);
    let note = format!("Winding up the {name} subsidiary");
    spend(s, "Admin|Entity set-up", cost, note, false);
    let mut first = true;
    s.entities.get_or_insert_default().retain(|e| {
        let gone = first && e.cc == cc;
        first &= !gone;
        !gone
    });
    Some(msg(
        "{{v0}} subsidiary wound up ({{v1}}).",
        &[("v0", name.into()), ("v1", euros(cost).into())],
    ))
}
/// How you pay a provider that employs people for you.
pub fn provider_plan(s: &mut GameState, id: &str, plan: &str) -> Reply {
    let id = id.to_owned();
    let pv = provider(Some(&id)).filter(|p| p.from <= s.year())?;
    let name = ("name", Value::from(pv.name.as_str()));
    let heads = through(s, &id);
    if plan == "close" {
        if heads == 1.0 {
            return Some(msg("One person is employed through {{name}}.", &[name]));
        }
        if heads > 0.0 {
            return Some(msg(
                "{{v0}} people are employed through {{name}}.",
                &[("v0", heads.into()), name],
            ));
        }
        s.eor_acc.get_or_insert_default().shift_remove(&id);
        return Some(msg("{{name}} account closed.", &[name]));
    }
    let (day, yearly, seats) = (s.day, plan == "annual", heads.max(3.0));
    let all = s.eor_acc.get_or_insert_default();
    let since = all.get(&id).map_or(day, |a| a.since);
    let new = GameStateEorAcc {
        since,
        plan: plan.into(),
        seats: yearly.then_some(Num(seats)),
        until: yearly.then(|| Num(*day + 365.0)),
    };
    all.insert(id, new);
    if !yearly {
        return Some(msg(
            "{{name}}: pay as you go, {{v1}} a person a month.",
            &[name, ("v1", euros(fee(s, pv)).into())],
        ));
    }
    Some(msg(
        "{{name}}: annual plan for {{seats}} seats at {{v2}} each a month (−15%), for a year.",
        &[
            name,
            ("seats", seats.into()),
            ("v2", euros(fee_for(s, pv, seats)).into()),
        ],
    ))
}
/// Runs a contractor's paperwork through a provider, or with your own contract.
pub fn contract_through(s: &mut GameState, id: &str, by: Option<String>) -> Reply {
    let y = s.year();
    let by = by.filter(|b| !b.is_empty());
    let pv = provider(by.as_ref());
    let p = s.people.iter_mut().find(|p| p.id == id)?;
    if by.is_some() && pv.is_none_or(|p| p.cm == 0.0 || p.from > y) {
        return None;
    }
    p.cman = pv.map(|p| p.id.clone());
    let who = ("v0", crate::vacations::first_name(p).into());
    Some(match pv {
        Some(pv) => msg(
            "{{v0}}'s contract now runs through {{name}} ({{v2}}/month): compliant paperwork, lower risk.",
            &[
                who,
                ("name", pv.name.as_str().into()),
                ("v2", euros(pv.cm).into()),
            ],
        ),
        None => msg("{{v0}}: back to your own contract.", &[who]),
    })
}
pub fn renew(s: &mut GameState, id: &str) -> Reply {
    let i = s.people.iter().position(|p| p.id == id)?;
    if engaged(s, &s.people[i]) != "freelance" {
        return None;
    }
    let day = *s.day;
    let p = &mut s.people[i];
    p.until = Some(Num(p.until.map_or(day, |u| u.max(day)) + HALF_YEAR));
    Some(msg(
        "{{v0}}'s contract renewed for six months.",
        &[("v0", crate::vacations::first_name(p).into())],
    ))
}
