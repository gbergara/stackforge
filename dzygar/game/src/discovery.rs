//! [#34] Product managers test ideas before they are built (`src/engine/discovery.ts`).
use crate::crew::{Crew, department, is_c_level};
use crate::feed::{feed, msg};
use crate::js::round;
use crate::json::Num;
use crate::products::fit;
use crate::state::{Feature, FeatureTest, GameState, Product, Team};
use crate::tables::tables;

/// An A/B test runs two weeks or more; talking to users takes four, and is right nine times in ten.
const AB_DAYS: f64 = 14.0;
const TALK_DAYS: f64 = 28.0;
const TALK_RIGHT: f64 = 0.9;
/// Smallest change worth detecting.
const EFFECT: f64 = 0.1;

/// How to test on this product, and how long it takes. Users needed: 16·variance/effect² (Lehr 1992).
fn plan(p: &Product) -> (&'static str, f64) {
    let c = tables()
        .models
        .get(&p.model)
        .map_or(0.5, |m| m.conv)
        .min(0.5);
    let d = EFFECT * c;
    let users = ((2.0 * 16.0 * c * (1.0 - c)) / (d * d)).ceil();
    if p.stage != "dev" && *p.users >= 1.0 {
        let days = ((AB_DAYS * users) / *p.users).max(AB_DAYS).ceil();
        if days <= TALK_DAYS {
            return ("ab", days);
        }
    }
    ("talk", TALK_DAYS)
}

fn works_on(t: &Team, p: &Product) -> bool {
    t.alloc
        .iter()
        .any(|a| a.target.kind == "product" && a.target.id.as_ref() == Some(&p.id))
}
fn testable(f: &Feature) -> bool {
    f.status == "todo"
        && f.origin != "compliance"
        && f.origin != "mvp"
        && f.seen.is_none()
        && f.test.is_none()
}

pub fn discovery(s: &mut GameState) {
    for p in 0..s.products.len() {
        for f in 0..s.products[p].features.len() {
            let day = *s.day;
            let test = &mut s.products[p].features[f].test;
            if let Some(t) = test.take_if(|t| day >= *t.from + *t.days) {
                result(s, p, f, &t);
            }
        }
    }
    start_tests(s);
}

fn result(s: &mut GameState, p: usize, f: usize, t: &FeatureTest) {
    let real = fit(&s.products[p], &s.products[p].features[f]);
    let seen = if t.how == "ab" || s.rng().chance(TALK_RIGHT) {
        real
    } else {
        let wrong: Vec<f64> = [0.0, 1.0, 2.0].into_iter().filter(|x| *x != real).collect();
        wrong[s.rng().int(0.0, 1.0) as usize]
    };
    let by = s
        .people
        .iter()
        .find(|x| x.id == t.by)
        .map_or("", |x| &x.name)
        .to_owned();
    let product = &mut s.products[p];
    product.features[f].seen = Some(Num(seen));
    if seen == 1.0 {
        return;
    }
    let names = [
        ("name", product.name.clone().into()),
        ("f", msg(&product.features[f].name, &[]).into()),
    ];
    let by = [("pm", by.into())];
    if seen == 2.0 {
        let body = msg(
            "{{pm}}'s test says it's worth about twice an average feature. It goes to the top of the backlog.",
            &by,
        );
        feed(
            s,
            "good",
            msg("{{name}}: “{{f}}” tested well", &names),
            body,
            None,
            None,
        );
    } else {
        let body = msg(
            "{{pm}}'s test says it wouldn't be used. It stays in the backlog, but the team won't build it unless you pick it.",
            &by,
        );
        feed(
            s,
            "",
            msg("{{name}}: users wouldn't use “{{f}}”", &names),
            body,
            None,
            None,
        );
    }
}

/// Each product manager with nothing to test picks the most wanted idea of their products.
fn start_tests(s: &mut GameState) {
    let managers: Vec<usize> = (0..s.people.len())
        .filter(|&i| s.people[i].role == "pm" && *s.people[i].hours > 0.0)
        .collect();
    if managers.is_empty() {
        return;
    }
    let crew = Crew::new(s);
    let team = |s: &GameState, i: usize| crew.team(i).map(|t| s.teams[t].clone());
    let head = |p: &crate::state::Person| is_c_level(p) && department(&p.role) == "product";
    let cpo = s.people.iter().position(head);
    // products some product manager looks after: the chief takes the others first
    let covered: Vec<bool> = {
        let teams: Vec<Team> = (0..s.people.len())
            .filter(|&i| s.people[i].role == "pm" && !is_c_level(&s.people[i]))
            .filter_map(|i| team(s, i))
            .collect();
        s.products
            .iter()
            .map(|p| teams.iter().any(|t| works_on(t, p)))
            .collect()
    };
    for i in managers {
        let me = s.people[i].id.clone();
        let busy = |f: &Feature| f.test.as_ref().is_some_and(|t| t.by == me);
        let chief = cpo == Some(i);
        if s.products.iter().any(|p| p.features.iter().any(busy))
            || (is_c_level(&s.people[i]) && !chief)
        {
            continue;
        }
        let mine = team(s, i);
        let looks_after = |p: &Product| chief || mine.as_ref().is_some_and(|t| works_on(t, p));
        let mut best: Option<(usize, usize, (bool, f64))> = None;
        for (at, p) in s
            .products
            .iter()
            .enumerate()
            .filter(|(_, p)| looks_after(p))
        {
            for (f, idea) in p.features.iter().enumerate().filter(|(_, f)| testable(f)) {
                let rank = (chief && !covered[at], *idea.votes);
                if best.is_none_or(|(.., top)| rank > top) {
                    best = Some((at, f, rank));
                }
            }
        }
        let Some((p, f, _)) = best else { continue };
        let (how, days) = plan(&s.products[p]);
        s.products[p].features[f].test = Some(FeatureTest {
            from: s.day,
            days: Num(round(days / crew.boost(i).max(1.0)).max(1.0)),
            how: how.to_owned(),
            by: me,
        });
    }
}
