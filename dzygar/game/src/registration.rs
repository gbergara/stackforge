//! Registering the company, one step of the paperwork after another (`src/engine/incorporation.ts`,
//! `src/engine/registry.ts`).
use crate::dayjob::personal;
use crate::feed::{feed, feed_by, msg};
use crate::js::euros;
use crate::json::Num;
use crate::money::spend;
use crate::state::{
    GameState, GameStateCompany, GameStateCompanyHist, GameStateCompanyStep, Incorp,
};
use crate::tables::tables;
use crate::unregistered::{first_entity, settle};

fn pay(s: &mut GameState, fee: f64, what: String) {
    if fee <= 0.0 {
        return;
    }
    if s.company.is_some() {
        spend(s, "Legal & admin|Registration", fee, what, false);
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
    let form = match p.form.as_str() {
        "sole" => "Sole proprietor",
        "llc" => "Limited company",
        _ => "Corporation",
    };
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
    let t = tables();
    let registry = t.registries.get(&cc).or_else(|| t.registries.get(""));
    let city = t.cities.get(&city).map_or(city.as_str(), |c| &c.l);
    let registry = registry.map_or(String::new(), |r| r.replacen("{city}", city, 1));
    feed_by(s, "good", head, body, &registry);
}
