//! Registering the company, one step of the paperwork after another (`src/engine/incorporation.ts`,
//! `src/engine/registry.ts`).
use crate::actions::Reply;
use crate::dayjob::personal;
use crate::feed::{feed, feed_by, msg};
use crate::js::{euros, round, text};
use crate::json::Num;
use crate::living::pay_index;
use crate::money::spend;
use crate::orgs::clip;
use crate::own_life::{citizenship, too_young};
use crate::permits::{free_to_settle, today};
use crate::state::{
    GameState, GameStateCompany, GameStateCompanyHist, GameStateCompanyStep, GameStateEres,
    IncStep, Incorp,
};
use crate::tables::{Forming, Path, tables};
use crate::tax_returns::registers;
use crate::unregistered::{first_entity, settle};

const FEES: &str = "Legal & admin|Registration";

fn pay(s: &mut GameState, fee: f64, what: String) {
    if fee <= 0.0 {
        return;
    }
    if s.company.is_some() {
        spend(s, FEES, fee, what, false);
    } else {
        personal(s, -fee, what);
    }
}

/// Moves the paperwork on: each step starts, and is paid, when the one before is done.
pub fn registration(s: &mut GameState) {
    let day = s.day;
    let Some(mut p) = s.incorp.take() else {
        return;
    };
    while let Some(at) = p.steps.iter().position(|x| x.done.is_none()) {
        let step = &mut p.steps[at];
        if *day < **step.start.get_or_insert(day) + *step.days {
            s.incorp = Some(p);
            return;
        }
        step.done = Some(day);
        if let Some(next) = p.steps.iter_mut().find(|x| x.done.is_none()) {
            next.start = Some(day);
            let (fee, what) = (*next.fee, next.l.clone());
            pay(s, fee, what);
        }
    }
    complete(s, p);
}

/// Coming forward late: contributions and tax owed, with a surcharge.
fn register(s: &mut GameState) {
    s.reg_day = Some(s.day);
    if *s.informal.owed <= 0.0 && *s.informal.untaxed <= 0.0 {
        return;
    }
    s.no_plana = true;
    let total = settle(s, 0.1, 0.0, "late-registration surcharge");
    let body = msg(
        "You registered late, so you paid {{v0}} of back social security and tax with a 10% surcharge. No penalty for coming forward, but no new-registrant discount either.",
        &[("v0", euros(total).into())],
    );
    feed(s, "", msg("Back payments settled", &[]), body, None, None);
}

fn complete(s: &mut GameState, p: Incorp) {
    let (day, y) = (s.day, s.year());
    if let Some(c) = &mut s.company {
        c.form.clone_from(&p.form);
    } else {
        s.company = Some(GameStateCompany {
            name: p.name,
            form: p.form.clone(),
            founded: Num(y),
            ..Default::default()
        });
        first_entity(s);
        register(s);
        if let Some(t) = s.teams.first_mut().filter(|t| t.name == "Just me") {
            t.name = "Founding team".into();
        }
    }
    let known = s.company.as_ref().is_some_and(|c| c.cc.is_some());
    if !known && !p.cc.is_empty() {
        let c = s.company.as_mut().expect("made above");
        c.cc = Some(p.cc);
        c.city = Some(p.city);
    }
    let (cc, city) = (s.head_country(), s.home_city().to_owned());
    let c = s.company.as_mut().expect("made above");
    let cc = c.cc.get_or_insert_with(|| cc.into()).clone();
    let city = c.city.get_or_insert(city).clone();
    c.reg_day.get_or_insert(day);
    let past = c.hist.get_or_insert_default();
    if past.last().is_none_or(|h| h.form != c.form) {
        past.push(GameStateCompanyHist {
            day,
            form: c.form.clone(),
        });
    }
    let step = |x: crate::state::IncStep| GameStateCompanyStep {
        l: x.l,
        day: x.done.unwrap_or(day),
        fee: x.fee,
    };
    c.steps = Some(p.steps.into_iter().map(step).collect());
    let form = form_name(&p.form);
    let head = msg(
        "{{name}} is now a {{l}}",
        &[
            ("name", c.name.clone().into()),
            ("l", msg(form, &[]).into()),
        ],
    );
    if p.form == "sole" {
        let body = msg("Paperwork filed. You can invoice as a business.", &[]);
        feed(s, "good", head, body, None, None);
        return;
    }
    let body = msg(
        "Registered on {{d}}. You can hire people now, once you have a bank account.",
        &[("d", s.day_text(*day).into())],
    );
    feed_by(s, "good", head, body, &registry(&cc, &city));
}
fn form_name(form: &str) -> &'static str {
    match form {
        "sole" => "Sole proprietor",
        "llc" => "Limited company",
        _ => "Corporation",
    }
}
/// The company, with its paperwork done and paid today: for tests, which don't wait for it.
pub fn register_now(s: &mut GameState, name: &str, form: &str) {
    let (cc, city) = (s.head_country().to_owned(), s.home_city().to_owned());
    let mut steps = paperwork(s, form, &cc, &city);
    for x in &mut steps {
        (x.start, x.done) = (Some(s.day), Some(s.day));
    }
    let fee = steps.iter().fold(0.0, |a, x| a + *x.fee);
    pay(s, fee, format!("Registered as {}", form_name(form)));
    let p = Incorp {
        name: name.into(),
        form: form.into(),
        start: s.day,
        steps,
        ..Incorp::default()
    };
    complete(s, p);
}
/// How a country registers companies.
fn forming(cc: &str) -> &'static Forming {
    let all = &tables().forming;
    all.get(cc).unwrap_or_else(|| &all[""])
}
fn registry(cc: &str, city: &str) -> String {
    let city = tables().cities.get(city).map_or(city, |c| &c.l);
    forming(cc).registry.replacen("{city}", city, 1)
}
/// The value in force that year.
fn since(all: &Path, y: f64) -> f64 {
    let now = all.iter().rev().find(|(from, _)| y >= *from);
    now.unwrap_or(&all[0]).1
}

/// What registering costs: a sole trader, a limited company or a corporation.
pub fn fee(i: usize, cc: &str, y: f64) -> f64 {
    let usual = [50.0, 500.0, 1_800.0][i];
    match tables().reg_fees.get(cc) {
        _ if cc == "ES" => usual,
        Some(own) => round((own[i] * pay_index(cc, y)) / pay_index(cc, 2024.0)),
        None => round((usual * pay_index(cc, y)) / pay_index("ES", y)),
    }
}
/// [M145] The paperwork of a country, step by step: days, and part of the fee.
fn paperwork(s: &GameState, form: &str, cc: &str, city: &str) -> Vec<IncStep> {
    let (y, spain, changes) = (s.year(), cc == "ES", s.company.is_some());
    let i = ["sole", "llc", "corp"].iter().position(|f| *f == form);
    let i = i.unwrap_or(2);
    let fee = fee(i, cc, y);
    let step = |id: &str, l: String, days: f64, fee: f64| IncStep {
        id: id.into(),
        l,
        days: Num(days),
        fee: Num(fee),
        ..IncStep::default()
    };
    if form == "sole" {
        let l = if spain {
            "Register as self-employed: modelo 036 at the Agencia Tributaria and RETA at Social Security"
        } else {
            "Register as self-employed with the tax office"
        };
        return vec![step("tax", l.into(), 0.0, fee)];
    }
    let f = forming(cc);
    let (deed, notary) = (&f.deed, since(&f.notary, y) != 0.0);
    let capital = since(if form == "corp" { &f.corp } else { &f.llc }, y);
    let place = format!("Registration at the {}", registry(cc, city));
    let or = |a: &str, b: &str| if spain { a.to_owned() } else { b.to_owned() };
    let mut raw: Vec<(&str, String, f64, f64)> = Vec::new();
    if changes {
        let l = if notary {
            "Sign the change of legal form before a notary"
        } else {
            "File the change of legal form"
        };
        raw.push(("deed", l.into(), 0.3, 0.55));
        raw.push(("registry", place, 0.7, 0.45));
    } else {
        let name = "Name certificate from the Registro Mercantil Central";
        raw.push(("name", or(name, "Check and reserve the name"), 0.1, 0.03));
        if cc == "EE" && s.head_country() != "EE" {
            let l = "Contract a contact person and legal address in Estonia";
            raw.push(("address", l.into(), 0.2, 0.2));
        }
        if capital > 0.0 {
            let l = "Deposit the share capital at a bank";
            raw.push(("bank", l.into(), 0.05, 0.0));
        }
        let before = if notary { " before a notary" } else { "" };
        raw.push(("deed", format!("Sign the {deed}{before}"), 0.15, 0.45));
        let id = "Tax ID (NIF) and modelo 036 at the Agencia Tributaria";
        raw.push(("tax", or(id, "Get the company's tax ID"), 0.1, 0.0));
        // Real Decreto-ley 13/2010 freed new companies from the 1% duty
        if spain && y < 2011.0 && capital > 0.0 {
            let l = "Pay the 1% capital duty (ITP-AJD)";
            raw.push(("itp", l.into(), 0.05, 0.0));
        }
        raw.push(("registry", place, 0.45, 0.4));
        let staff = "Register as an employer with Social Security (TGSS)";
        let l = or(staff, "Register as an employer with social security");
        raw.push(("ss", l, 0.1, 0.12));
    }
    let (extra, quicker) = registers(s).unwrap_or((0.0, 1.0));
    let setup = tables().employers.get(cc);
    let setup = setup.or_else(|| tables().employers.get("ES"));
    let days = setup.map_or(0.0, |c| since(&c.setup, y))
        * if form == "corp" { 1.3 } else { 1.0 }
        * if changes { 0.6 } else { 1.0 }
        * quicker;
    let days = round(days).max(1.0);
    let (all_days, all_fee) = raw.iter().fold((0.0, 0.0), |(d, f), x| (d + x.2, f + x.3));
    let (mut part, mut before) = (0.0, 0.0);
    let steps = raw.into_iter().map(|(id, l, d, f)| {
        part += d / all_days;
        let end = round(part * days);
        let takes = end - before;
        before = end;
        let cost = match id {
            "itp" => round(capital * 0.01),
            "deed" => round((fee * f) / all_fee) + extra,
            _ => round((fee * f) / all_fee),
        };
        step(id, l, takes, cost)
    });
    steps.collect()
}

fn say(key: &str) -> Reply {
    Some(msg(key, &[]))
}
/// Whether your e-residency card has arrived.
pub fn has_card(s: &GameState) -> bool {
    s.eres.as_ref().is_some_and(|e| *s.day >= *e.ready)
}
/// Whether you may register a company in Estonia from elsewhere.
pub fn estonia(s: &GameState) -> bool {
    has_card(s) && s.head_country() != "EE" && s.company.is_none()
}
/// What a company there would be registered in: yours, or Tallinn.
fn city_in(s: &GameState, cc: &str) -> String {
    if cc != s.head_country() && cc == "EE" {
        "tll".to_owned()
    } else {
        s.home_city().to_owned()
    }
}
/// The steps to become some kind of company in a country, with their days and fees.
pub fn steps(s: &GameState, form: &str, cc: &str) -> Vec<IncStep> {
    paperwork(s, form, cc, &city_in(s, cc))
}
/// Money that can pay for it: before a company, yours too.
pub fn funds(s: &GameState) -> f64 {
    *s.cash + if s.company.is_some() { 0.0 } else { *s.savings }
}
/// Starts registering a company, or changing the form of yours.
pub fn start(s: &mut GameState, name: &str, form: &str, at: Option<&str>) -> Reply {
    let home = s.head_country();
    let at = at.filter(|v| !v.is_empty());
    if form != "sole" {
        let young = too_young(s, "director", at.unwrap_or(home));
        if young.is_some() {
            return young;
        }
    }
    if s.incorp.is_some() {
        return say("Your registration is already under way.");
    }
    if s.stock.is_some() && form != "corp" {
        return say(
            "A listed company has to stay a corporation: only an SA can have listed shares.",
        );
    }
    if form == "sole" && s.cap.as_ref().is_some_and(|c| c.len() > 1) {
        return say(
            "A sole trader has no shares, and you have other shareholders: you can't go back to being one.",
        );
    }
    let day = s.day;
    let cc = match at {
        Some("EE") if form != "sole" && estonia(s) => "EE",
        Some(v) if v != home => return say("You can't register there yet."),
        _ => home,
    };
    let stay = s.residence.as_ref().and_then(|r| r.get(cc));
    let nomad = stay.is_some_and(|r| r.kind == "nomad");
    if s.company.is_none() && nomad && !free_to_settle(s, citizenship(s), cc) {
        let country = msg(tables().country_name(cc), &[]);
        return Some(msg(
            "Your digital nomad visa doesn't let you run a company in {{country}}: apply for a self-employment or start-up permit there.",
            &[("country", country.into())],
        ));
    }
    let city = city_in(s, cc);
    let mut steps = paperwork(s, form, cc, &city);
    let (days, fee) = steps
        .iter()
        .fold((0.0, 0.0), |(d, f), x| (d + *x.days, f + *x.fee));
    let conv = s.company.is_some();
    let funds = funds(s);
    if funds < fee {
        return Some(msg(
            "You need {{v0}}; you have {{v1}}",
            &[("v0", euros(fee).into()), ("v1", euros(funds).into())],
        ));
    }
    let name = match &s.company {
        Some(c) => c.name.clone(),
        None => match clip(name.trim(), 28).as_str() {
            "" => "Halfbyte Labs".into(),
            n => n.to_owned(),
        },
    };
    let made = Incorp {
        name: name.clone(),
        form: form.into(),
        start: day,
        conv: Some(conv),
        ..Incorp::default()
    };
    if form == "sole" && !conv {
        spend(s, FEES, fee, "Registered as Sole proprietor".into(), false);
        for x in &mut steps {
            (x.start, x.done) = (Some(day), Some(day));
        }
        complete(s, Incorp { steps, ..made });
        let form = msg("Sole proprietor", &[]).into();
        return Some(msg(
            "{{name}}: {{l}}",
            &[("name", name.into()), ("l", form)],
        ));
    }
    steps[0].start = Some(day);
    let (first, what, n) = (*steps[0].fee, steps[0].l.clone(), steps.len());
    s.incorp = Some(Incorp {
        cc: cc.into(),
        city,
        steps,
        ..made
    });
    if first != 0.0 {
        spend(s, FEES, first, what, false);
    }
    let long = match days {
        d if d < 1.0 => msg("less than a day", &[]),
        1.0 => msg("about a day", &[]),
        d => msg("about {{d}} days", &[("d", d.into())]),
    };
    Some(msg(
        "Registration started. Steps: {{n}}. It should take {{v0}}.",
        &[("n", (n as f64).into()), ("v0", long.into())],
    ))
}
pub fn cancel(s: &mut GameState) -> Reply {
    s.incorp.take()?;
    say("Registration cancelled. The fees already paid are gone.")
}

/// Estonia's e-Residency: a digital identity to run a company there from abroad.
pub fn card_fee(y: f64) -> f64 {
    match y {
        2024.0.. => 150.0,
        2021.0.. => 120.0,
        2017.0.. => 100.0,
        _ => 50.0,
    }
}
/// Estonia's e-Residency has begun.
pub fn cards_exist(s: &GameState) -> bool {
    today(s) >= 20_141_201.0
}
pub fn apply_eresidency(s: &mut GameState) -> Reply {
    if !cards_exist(s) {
        return say("Estonia's e-Residency opens on 1 December 2014.");
    }
    let day = *s.day;
    if let Some(e) = &s.eres {
        return say(if day >= *e.ready {
            "You're already an e-resident."
        } else {
            "Your application is being processed."
        });
    }
    if s.head_country() == "EE" {
        return say("You live in Estonia: you can register a company there directly.");
    }
    let fee = card_fee(s.year());
    if *s.savings < fee {
        let fee = format!("€{}", text(fee));
        return Some(msg("The state fee is {{v}}.", &[("v", fee.into())]));
    }
    personal(s, -fee, "e-Residency state fee".into());
    // about 30 days, and a week to collect the card at the embassy
    s.eres = Some(GameStateEres {
        applied: Num(day),
        ready: Num(day + 37.0),
        ..GameStateEres::default()
    });
    say(
        "Applied for e-Residency. The digital ID card should be ready to collect in about five weeks.",
    )
}

/// Whether you have a company in a country.
fn present(s: &GameState, cc: &str) -> bool {
    let own = s.company.as_ref().and_then(|c| c.cc.as_deref());
    own == Some(cc) || s.entities.iter().flatten().any(|e| e.cc == cc)
}
/// Ukraine's tax regime for software companies.
pub fn join_diia(s: &mut GameState) -> Reply {
    if s.diia.is_some_and(|d| *d != 0.0) {
        return None;
    }
    if today(s) < 20_220_208.0 {
        return say("Diia City opens on 8 February 2022.");
    }
    if !present(s, "UA") {
        return say("You need a company or entity in Ukraine to join Diia City.");
    }
    s.diia = Some(s.day);
    let body = "Your Ukrainian staff now cost 22% of the minimum wage in social contribution instead of 22% of their pay.";
    let head = msg("Joined Diia City", &[]);
    feed(s, "good", head, msg(body, &[]), None, None);
    say("Joined Diia City.")
}
/// Russia's accreditation of software companies.
pub fn accredit(s: &mut GameState) -> Reply {
    if s.it_acc.is_some() {
        return None;
    }
    if today(s) < 20_221_010.0 {
        return say("IT accreditation under the new rules opens on 10 October 2022.");
    }
    if !present(s, "RU") {
        return say("You need a company or entity in Russia for IT accreditation.");
    }
    s.it_acc = Some(s.day);
    let body = "Your Russian company pays 0% profit tax until 2024 and 5% after, and 7.6% employer contributions. Its staff are deferred from mobilisation.";
    let head = msg("IT accreditation granted", &[]);
    feed(s, "good", head, msg(body, &[]), None, None);
    say("IT accreditation granted.")
}
