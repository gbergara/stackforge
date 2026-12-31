//! What the company should focus on this quarter, as its CEO reads it (`strategyOf` in `src/engine/exec.ts`).
use crate::crew::is_founder;
use crate::feed::msg;
use crate::js::{fixed, pow, text};
use crate::reliability::coverage;
use crate::rivals::{best_opening, leader_skill};
use crate::rng::hash_gauss;
use crate::runway::{SAFE_MONTHS, pace};
use crate::state::{FeedMessage, GameState, Person, Product, Strategy};
use crate::world::{STAGES, big_money, company_size, my_revenue};

/// Revenue a head a software company made in 1998, and how it has grown a year.
const PER_HEAD: f64 = 60_000.0;

pub fn ceo(s: &GameState) -> Option<&Person> {
    s.people.iter().find(|p| p.role == "ceo" && !is_founder(p))
}
/// Products people can use already.
pub fn used(s: &GameState) -> impl Iterator<Item = &Product> {
    s.products.iter().filter(|p| p.stage != "dev")
}
/// The first product with the most of something.
pub fn top<'a>(
    all: impl Iterator<Item = &'a Product>,
    by: impl Fn(&Product) -> f64,
) -> Option<&'a Product> {
    all.reduce(|a, b| if by(b) > by(a) { b } else { a })
}
/// How well operations cover the worst covered product.
pub fn least_covered(s: &GameState) -> f64 {
    used(s).map(coverage).reduce(f64::min).unwrap_or(1.0)
}
/// Months the money lasts; 99 stands for "the money doesn't shrink".
pub fn months_left(s: &GameState) -> f64 {
    pace(s, 0.0).months.min(99.0)
}
/// Revenue a head in a good software company today.
pub fn per_head(s: &GameState) -> f64 {
    PER_HEAD * pow(1.025, s.year() - 1998.0) * 1.5
}

/// Every possible focus with its urgency.
fn scores(s: &GameState) -> Vec<(f64, Strategy)> {
    let mut all = Vec::new();
    let mut add = |urgency: f64, focus: &str, title, why: FeedMessage, kinds: &[&str]| {
        if urgency > 0.0 {
            let plan = Strategy {
                focus: focus.into(),
                title: FeedMessage::into(title),
                why: why.into(),
                since: s.day,
                kinds: kinds.iter().map(|k| (*k).to_owned()).collect(),
                misread: None,
            };
            all.push((urgency, plan));
        }
    };
    let (net, run) = (pace(s, 0.0).net, months_left(s));
    let st = company_size(s).stage;
    let next = STAGES.get(st + 1);
    let safe = run >= SAFE_MONTHS;
    let months = || ("v0", fixed(run, 1).into());
    if !safe {
        let why = msg(
            "The money lasts {{v0}} months. Everything else waits: cut burn, raise prices, win client work.",
            &[months()],
        );
        let title = msg("Survive: reach break-even", &[]);
        let kinds = ["runway", "profit", "clientRev", "mrr"];
        add(2.0 * SAFE_MONTHS - run, "survive", title, why, &kinds);
    }
    let most = used(s).map(|p| *p.bugs).fold(0.0, f64::max);
    let (low, any) = (least_covered(s), used(s).next().is_some());
    let (urgency, why) = if most > 25.0 {
        (
            6.0 + (most / 20.0).min(3.0),
            "Bugs are piling up: users leave faster than marketing brings them. Quality first.",
        )
    } else {
        (
            if any && low < 0.4 {
                6.5 - low * 5.0
            } else {
                0.0
            },
            "Servers are barely watched: users leave faster than marketing brings them. Quality first.",
        )
    };
    let title = msg("Fix the foundations", &[]);
    let kinds = ["bugs", "cover", "rating"];
    add(urgency, "foundations", title, msg(why, &[]), &kinds);

    let mine = my_revenue(s).0;
    let good = |year: f64| year > (mine * 0.5).max(50_000.0);
    if let Some(o) = best_opening(s).filter(|o| safe && good(o.rev * 12.0) && o.momentum > 1.0) {
        let year = o.rev * 12.0;
        let title = msg("Enter {{v0}}", &[("v0", o.cat.l.to_lowercase().into())]);
        let why = msg(
            "The best opening on the market: ≈{{v0}} a year for a good product, and growing. Build for it now, before it's crowded.",
            &[("v0", big_money(year).into())],
        );
        let urgency = 4.5 + (year / mine.max(1.0)).min(2.0);
        add(urgency, "enter", title, why, &["enter", "heads", "rev"]);
    }
    let deals = s.world.iter().flat_map(|w| w.deals.iter().flatten());
    let mut deals = deals.filter(|d| *d.price < s.funds() * 0.5 && *d.g > 0.0);
    if let Some(d) = deals.next().filter(|_| safe && st >= 2) {
        let why = msg(
            "We have the cash for {{v0}} ({{v1}} a year) and similar deals: faster than building.",
            &[
                ("v0", d.name.clone().into()),
                ("v1", big_money(*d.rev).into()),
            ],
        );
        let title = msg("Buy growth", &[]);
        add(4.5, "acquire", title, why, &["acquire", "rev", "profit"]);
    }
    if net < 0.0 && run < 12.0 {
        let why = msg(
            "Burn is {{v0}} a month and runway {{v1}} months: growth must pay for itself.",
            &[("v0", big_money(-net).into()), ("v1", fixed(run, 1).into())],
        );
        let title = msg("Grow, but profitably", &[]);
        let kinds = ["profit", "mrr", "runway", "rev"];
        add(5.5 + (12.0 - run) / 6.0, "profit", title, why, &kinds);
    }
    if let Some(p) = top(used(s), |p| *p.users).filter(|_| st < 3) {
        let why = match next {
            Some((l, _)) => msg(
                "Our best product is where growth is cheapest. Next stage: {{v0}}.",
                &[("v0", msg(l, &[]).into())],
            ),
            None => msg("Our best product is where growth is cheapest.", &[]),
        };
        let title = msg("Grow {{v0}}", &[("v0", p.name.clone().into())]);
        let kinds = ["users", "mrr", "rev", "rating"];
        add(4.0, "grow", title, why, &kinds);
    }
    let (title, why) = match next {
        Some((l, d)) => (
            msg("Scale to {{v0}}", &[("v0", l.to_lowercase().into())]),
            msg(d, &[]),
        ),
        None => (
            msg("Stay on top", &[]),
            msg("Keep the lead: grow faster than the giants.", &[]),
        ),
    };
    let kinds = ["heads", "rev", "mrr", "acquire", "clientRev"];
    add(3.0, "scale", title, why, &kinds);
    all
}
/// The most urgent plan with a focus, if it fits the company today.
/// What the company could focus on this quarter, most urgent first.
pub fn options(s: &GameState) -> Vec<Strategy> {
    let mut all = scores(s);
    all.sort_by(|a, b| b.0.total_cmp(&a.0));
    all.into_iter().map(|x| x.1).collect()
}
pub fn focused(s: &GameState, focus: &str) -> Option<Strategy> {
    let all = scores(s).into_iter().filter(|x| x.1.focus == focus);
    let best = all.reduce(|a, b| if b.0 > a.0 { b } else { a });
    best.map(|x| x.1)
}
/// The focus for the quarter. A hired CEO reads the numbers with noise that shrinks with their skill (bounded
/// rationality, Simon 1955; noisy choice between options, McFadden 1974), so a weak one misreads them more often.
pub fn strategy(s: &GameState) -> Strategy {
    let ceo = ceo(s);
    let noise = ceo.map_or(0.0, |p| 3.0 * (1.0 - leader_skill(p) / 100.0));
    let who = ceo.map_or("", |p| &p.id);
    let mut all = scores(s);
    let seen = |i: usize, urgency: f64| {
        let key = format!("{}:{who}:{i}", text(*s.day));
        urgency + noise * hash_gauss(&key)
    };
    let first = |of: &dyn Fn(usize) -> f64| {
        (0..all.len()).fold(0, |a, b| if of(b) > of(a) { b } else { a })
    };
    let best = first(&|i| all[i].0);
    let pick = first(&|i| seen(i, all[i].0));
    let right = all[best].1.title.clone();
    let mut out = all.swap_remove(pick).1;
    if pick != best {
        out.misread = Some(right);
    }
    out
}
/// "1998 Q2"
pub fn quarter(s: &GameState) -> String {
    let month = s.date().map_or(1, |d| d.parts().1);
    format!("{} Q{}", text(s.year()), (month - 1) / 3 + 1)
}
