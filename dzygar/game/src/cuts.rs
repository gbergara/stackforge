//! [M117] Costs the company could do without, the biggest saving first (`costCuts` in `src/engine/exec.ts`).
use serde_json::json;

use crate::accounts::{hosting, month_year};
use crate::desks::occupants;
use crate::feed::{FeedText, Value, msg};
use crate::js::{euros, round};
use crate::json::{Json, Map, Num};
use crate::offices::{market_rent, name};
use crate::outsourcing::{is_outsourcing, office_monthly};
use crate::state::{FeedMessage, GameState, Office, Step};
use crate::tables::tables;

/// A step of a plan; its id comes with the goal it joins.
pub fn step(key: String, l: FeedMessage, why: impl Into<FeedText>) -> Step {
    Step {
        l: l.into(),
        why: why.into(),
        key,
        ..Step::default()
    }
}
impl Step {
    pub fn act(self, act: Json) -> Self {
        Self {
            act: Some(act),
            ..self
        }
    }
    /// The screen to open, and the tab in it.
    pub fn go(self, screen: &str, tab: Option<(&str, &str)>) -> Self {
        let tabs: Map<String> = tab
            .into_iter()
            .map(|(k, v)| (k.to_owned(), v.to_owned()))
            .collect();
        Self {
            go: Some((screen.to_owned(), Some(tabs))),
            ..self
        }
    }
    fn saves(self, a_month: f64) -> Self {
        Self {
            save: Some(Num(a_month)),
            ..self
        }
    }
}

fn office(s: &GameState, o: &Office) -> Option<Step> {
    let used = occupants(s, o).count() as f64;
    let (full, cost) = (used / o.desks.max(1.0), office_monthly(o));
    let v0 = || ("v0", Value::from(name(o)));
    let of = || [("used", used.into()), ("desks", (*o.desks).into())];
    if o.id != s.hq && !o.own && full < 0.4 && cost > 0.0 {
        let who = if used == 0.0 {
            msg("nobody sits there", &[])
        } else {
            let who = if used == 1.0 {
                "person moves"
            } else {
                "people move"
            };
            msg(
                "{{used}} {{v1}} to another office or go remote",
                &[("used", used.into()), ("v1", msg(who, &[]).into())],
            )
        };
        let [a, b] = of();
        let why = msg(
            "{{used}} of {{desks}} desks used; {{v2}}.",
            &[a, b, ("v2", who.into())],
        );
        let l = msg("Leave {{v0}}", &[v0()]);
        let act = json!({ "t": "leaveOffice", "id": o.id });
        return Some(
            step(format!("office:{}", o.id), l, why)
                .act(act)
                .saves(round(cost)),
        );
    }
    if !o.own || full >= 0.25 {
        return None;
    }
    let part = |x: &&crate::state::OfficeSublet| {
        x.whole != Some(true) && x.flex != Some(true)
    };
    let tenant: FeedText = match o.sublet.as_ref().filter(part) {
        Some(x) => msg(
            " {{who}} rents {{desks}} desks there now: their sublet ends and the whole office is listed.",
            &[
                ("who", x.who.clone().into()),
                ("desks", (*x.desks).into()),
            ],
        )
        .into(),
        None => "".into(),
    };
    let [a, b] = of();
    let why = msg(
        "{{used}} of {{desks}} desks used: a tenant pays you rent instead. Listed at the market rent; offers come over the next weeks (Company → Offices), and you accept the one you like.{{v2}}",
        &[a, b, ("v2", tenant.into())],
    );
    let ask = round(market_rent(s, &o.city, *o.m2, *o.cond) / 50.0) * 50.0;
    let act = json!({ "t": "listForRent", "id": o.id, "ask": Num(ask), "relist": true });
    let l = msg("List {{v0}} for rent", &[v0()]);
    Some(
        step(format!("let:{}", o.id), l, why)
            .act(act)
            .saves(round(*o.desks * 150.0)),
    )
}

pub fn cost_cuts(s: &GameState) -> Vec<Step> {
    let mut out = Vec::new();
    if s.offices.len() > 1 {
        out.extend(s.offices.iter().filter_map(|o| office(s, o)));
    }
    for id in &s.perks {
        let Some(k) = tables().perks.get(id).filter(|k| k.monthly > 0.0) else {
            continue;
        };
        let l = msg("Drop the perk: {{v0}}", &[("v0", k.name.as_str().into())]);
        let why = msg("Saves its monthly cost; morale dips a little.", &[]);
        let act = json!({ "t": "dropPerk", "id": id });
        out.push(
            step(format!("perk:{id}"), l, why)
                .act(act)
                .saves(k.monthly),
        );
    }
    let y = month_year(s);
    let v0 = |n: &str| ("v0", Value::from(n));
    for p in s.products.iter().filter(|p| p.stage != "dev") {
        let bill = hosting(p, y);
        if *p.mrr < bill * 0.8 && *p.users < 2_000.0 {
            let why = msg(
                "It earns {{v0}} a month and its servers cost {{v1}}.",
                &[
                    ("v0", euros(round(*p.mrr)).into()),
                    ("v1", euros(bill).into()),
                ],
            );
            let l = msg("Shut down {{v0}}", &[v0(&p.name)]);
            out.push(
                step(format!("nav:shut:{}", p.id), l, why)
                    .go("products", None)
                    .saves(round(bill - *p.mrr)),
            );
        }
    }
    for p in s.products.iter().filter(|p| p.stage != "dev") {
        if p.frozen.is_none() && *p.mrr < 200.0 && s.products.len() > 1 {
            let l = msg("Freeze development on {{v0}}", &[v0(&p.name)]);
            let why = msg(
                "Its builders move to work that pays; it stays live.",
                &[],
            );
            let act = json!({ "t": "freeze", "id": p.id, "on": true });
            out.push(step(format!("freeze:{}", p.id), l, why).act(act).saves(0.0));
        }
    }
    let losing = s.subs.iter().flatten();
    for x in losing.filter(|x| !is_outsourcing(x) && *x.margin < 0.0) {
        let loss = round((-*x.margin * *x.rev) / 12.0);
        let l = msg("Sell {{v0}}", &[v0(&x.name)]);
        let why = msg(
            "It loses ≈{{v0}} a month.",
            &[("v0", euros(loss).into())],
        );
        let act = json!({ "t": "sellSub", "id": x.id });
        out.push(step(format!("sub:{}", x.id), l, why).act(act).saves(loss));
    }
    let save = |x: &Step| x.save.map_or(0.0, |v| v.0);
    out.sort_by(|a, b| save(b).total_cmp(&save(a)));
    out
}
/// What the four biggest come to in a month.
pub fn could_save(s: &GameState) -> f64 {
    let all = cost_cuts(s);
    all.iter()
        .take(4)
        .fold(0.0, |a, x| a + x.save.map_or(0.0, |v| v.0))
}
