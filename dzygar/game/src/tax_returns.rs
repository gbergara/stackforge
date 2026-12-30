//! Tax returns: your Finance team, an outside accountant or you file them (`src/engine/gestoria.ts`).
use crate::actions::Reply;
use crate::crew::{department, is_founder};
use crate::feed::{feed, feed_by, msg};
use crate::js::{euros, pow, round};
use crate::json::Num;
use crate::living::Place;
use crate::managers::back_office_lead;
use crate::money::spend;
use crate::rng::fnv;
use crate::state::GameState;
use crate::tables::{Filing, tables};

/// Kinds of accountant: from which year, price against a usual firm, and how often they get a return wrong, and how
/// long registering a company takes with them.
const KINDS: [(&str, f64, f64, f64, f64); 4] = [
    ("small", 1990.0, 0.7, 0.06, 0.9),
    ("firm", 1990.0, 1.0, 0.03, 0.75),
    ("premium", 1990.0, 1.6, 0.01, 0.6),
    ("online", 2014.0, 0.55, 0.03, 0.8),
];
const FINE: f64 = 200.0;
const SURNAMES: [&str; 6] = ["Smith", "Garcia", "Novak", "Silva", "Meyer", "Rossi"];

/// A firm's name, from surnames of the country.
fn firm_name(kind: &str, cc: &str, f: &Filing) -> String {
    let own = tables().names.get(cc).filter(|n| !n.last.is_empty());
    let k = fnv(cc) as usize;
    let pick = |i: usize| {
        let name = match own {
            Some(n) => n.last[(k + i) % n.last.len()].as_str(),
            None => SURNAMES[(k + i) % SURNAMES.len()],
        };
        name.split(' ').next().unwrap_or_default()
    };
    match kind {
        "small" => format!("{} · {}", pick(1), f.adviser),
        "firm" => format!("{} & {}", pick(2), pick(3)),
        "premium" => format!("{} {} Partners", pick(4), pick(5)),
        _ => tables().online.get(cc).cloned().unwrap_or("TaxDesk".into()),
    }
}

/// On the day a return is due: files it, for a fee or for your own days. A mistake costs a fine.
pub fn tax_returns(s: &mut GameState) {
    let Some(c) = s.company.as_ref().filter(|_| s.employment.is_none()) else {
        return;
    };
    let sole = c.form == "sole";
    let cc = c.cc.clone().unwrap_or_else(|| s.head_country().into());
    let filings = &tables().filings;
    let Some(f) = filings.get(&cc).or_else(|| filings.get("*")) else {
        return;
    };
    let Some((_, month, date)) = s.date().map(|d| d.parts()) else {
        return;
    };
    let usual = f.per.contains(&(month, date));
    let what = if usual {
        f.ret.as_str()
    } else if (month, date) != if sole { f.sole } else { f.company } {
        return;
    } else if sole {
        "yearly income-tax return"
    } else {
        "corporate tax return and annual accounts"
    };
    let y = s.year();
    let prices = pow(1.025, y - 1998.0);
    let finance = |p: &&crate::state::Person| !is_founder(p) && department(&p.role) == "finance";
    let runs = back_office_lead(s, "finance").is_some() || s.people.iter().any(|p| finance(&p));
    let hired = s.gestor.as_ref().filter(|id| !id.is_empty());
    let hired = hired.and_then(|id| KINDS.iter().find(|k| k.0 == id && y >= k.1));
    let (wrong, by): (f64, String) = if runs {
        let staff = s.people.iter().filter(|p| !is_founder(p));
        let accountants = staff.filter(|p| p.role == "accountant");
        let best = accountants.fold(50.0, |a: f64, p| a.max(*p.sk[3]));
        (0.1 * (1.0 - best / 100.0), "your Finance team".into())
    } else if let Some((kind, _, k, wrong, _)) = hired {
        let name = firm_name(kind, &cc, f);
        let base = match (usual, sole) {
            (true, true) => 45.0,
            (true, false) => 110.0,
            (false, true) => 60.0,
            (false, false) => 320.0,
        };
        let level = s.pay_level(Place::Country(&cc)).max(0.15);
        let fee = round(base * k * prices * level);
        let note = format!("{name}: {what}");
        spend(s, "Legal & admin|Accountant", fee, note, false);
        (*wrong, name)
    } else {
        let part = if usual { 0.6 / f.per.len() as f64 } else { 0.4 };
        let hours = f.hours * if sole { 0.35 } else { 1.0 } * part;
        let days = round(hours / 8.0).max(1.0);
        let from = s.paper_until.map_or(0.0, |d| d.0).max(*s.day + 1.0);
        s.paper_until = Some(Num(from + days));
        let skill = s.founder().map_or(30.0, |i| *s.people[i].sk[3]);
        let body = msg(
            "Your {{what}}, filed yourself. An accountant ({{adviser}}) would do it for a fee.",
            &[
                ("what", what.into()),
                ("adviser", f.adviser.as_str().into()),
            ],
        );
        let head = msg("You spent {{d}} days on paperwork", &[("d", days.into())]);
        feed(s, "", head, body, None, None);
        (0.25 * (1.0 - skill / 100.0), "you".into())
    };
    if s.rng().chance(wrong) {
        let fine = round(FINE * prices);
        spend(
            s,
            "Taxes|Penalties",
            fine,
            format!("{what}: mistake"),
            false,
        );
        let body = msg(
            "Your {{what}}, filed by {{by}}, had a mistake. The fine for a wrong or late return: {{v}}.",
            &[
                ("what", what.into()),
                ("by", by.into()),
                ("v", euros(fine).into()),
            ],
        );
        feed_by(
            s,
            "bad",
            msg("A mistake in a tax return", &[]),
            body,
            &f.office,
        );
    }
}

/// Chooses who files your returns; nobody means you.
pub fn pick_accountant(s: &mut GameState, id: &str) -> Reply {
    if id.is_empty() {
        s.gestor = None;
        return Some(msg("You'll do the paperwork yourself.", &[]));
    }
    let y = s.year();
    let Some(k) = KINDS.iter().find(|k| k.0 == id && y >= k.1) else {
        return Some(msg("Unknown accountant.", &[]));
    };
    let cc = company_country(s);
    let all = &tables().filings;
    let f = all.get(&cc).or_else(|| all.get("*"))?;
    s.gestor = Some(k.0.into());
    Some(msg(
        "{{n}} will file your returns from now on.",
        &[("n", firm_name(k.0, &cc, f).into())],
    ))
}
fn company_country(s: &GameState) -> String {
    let own = s.company.as_ref().and_then(|c| c.cc.clone());
    own.unwrap_or_else(|| s.head_country().into())
}
/// What your accountant asks for registering a company, and how much of the time it takes with them.
pub fn registers(s: &GameState) -> Option<(f64, f64)> {
    let (id, y) = (s.gestor.as_ref()?, s.year());
    let k = KINDS.iter().find(|k| k.0 == id && y >= k.1)?;
    let level = s.pay_level(Place::Country(&company_country(s))).max(0.15);
    let fee = round(250.0 * k.2 * pow(1.025, y - 1998.0) * level);
    Some((fee, k.4))
}
