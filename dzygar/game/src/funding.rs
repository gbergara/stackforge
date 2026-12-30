//! What investors ask for, and when the CFO or the CEO says to go and see them (`src/engine/funding.ts`).
use crate::closing::{before_tax, recurring};
use crate::crew::is_founder;
use crate::feed::{FeedText, join, msg};
use crate::js::{euros, exp, fixed, grouped, ln, pow, round, tenths, text};
use crate::market::{logistic, platform};
use crate::rng::fnv;
use crate::runway::{EASY_MONTHS, pace};
use crate::stack::GROUPS;
use crate::state::{FeedMessage, GameState, Person};
use crate::sunset::multiple;

/// A funding round: what it usually brings, and the least a company is worth at it.
pub struct Round {
    pub k: &'static str,
    pub l: &'static str,
    pub brings: f64,
    floor: f64,
    /// recurring revenue a month investors ask for
    pub asks: f64,
}
const ROUNDS: [Round; 6] = [
    round_of("angel", "Angel round", 150_000.0, 600_000.0, 0.0),
    round_of("seed", "Seed", 600_000.0, 2_500_000.0, 5_000.0),
    round_of("A", "Series A", 4_000_000.0, 12_000_000.0, 50_000.0),
    round_of("B", "Series B", 15_000_000.0, 50_000_000.0, 2e6 / 12.0),
    round_of("C", "Series C", 40_000_000.0, 150_000_000.0, 1e7 / 12.0),
    round_of("ipo", "IPO", 150_000_000.0, 800_000_000.0, 5e7 / 12.0),
];
const fn round_of(k: &'static str, l: &'static str, brings: f64, floor: f64, asks: f64) -> Round {
    Round {
        k,
        l,
        brings,
        floor,
        asks,
    }
}
/// How easy money was each year from 1998 to 2025.
const CLIMATE: [f64; 28] = [
    0.5, 1.1, 1.3, 0.3, 0.25, 0.4, 0.5, 0.6, 0.7, 0.8, 0.5, 0.3, 0.4, 0.45, 0.4, 0.55, 0.7, 0.85,
    0.85, 0.95, 1.0, 1.05, 1.0, 1.5, 0.9, 0.6, 0.65, 0.7,
];

pub fn next_round(s: &GameState) -> Option<&'static Round> {
    let closed = |k: &str| s.rounds.iter().flatten().any(|r| r.k == k);
    ROUNDS.iter().find(|r| !closed(r.k))
}
fn climate(s: &GameState) -> f64 {
    let year = s.year().clamp(1998.0, 2025.0) as usize - 1998;
    let live = s.products.iter().filter(|p| p.stage == "live");
    CLIMATE[year] * live.fold(1.0, |a, p| f64::max(a, platform(s, p)))
}
/// Money in short: €1.2M, €27k, €950.
fn short(n: f64) -> String {
    let sign = if n < 0.0 { "−" } else { "" };
    match n.abs() {
        a if a >= 1e6 => {
            let (whole, part) = tenths(a / 1e6);
            format!("{sign}€{}.{part}M", grouped(whole))
        }
        a if a >= 1e4 => format!("{sign}€{}k", text(round(a / 1e3))),
        _ => euros(n),
    }
}
/// Closed quarters in a row with a profit, up to three.
fn profit_quarters(s: &GameState) -> usize {
    let Some(from) = s.monthly.len().checked_sub(9) else {
        return 0;
    };
    let quarters = s.monthly[from..].chunks(3).rev();
    let profit = |q: &&[_]| q.iter().fold(0.0, |a, m| a + before_tax(m)) > 0.0;
    quarters.take_while(profit).count()
}
fn finance_head(p: &Person) -> bool {
    p.role == "accountant" && p.track == "mgr" && *p.level >= 4.0
}
/// What investors want before they take a meeting, and whether it's there.
fn needs(s: &GameState, k: &str) -> Vec<(FeedMessage, bool)> {
    let (team, m) = (s.people.len() as f64, recurring(s));
    let form = s.company.as_ref().map(|c| c.form.as_str());
    let monthly = |goal: &str, least: f64| {
        let now = short(m).into();
        let l = msg(
            "{{goal}} MRR (now {{now}})",
            &[("goal", goal.into()), ("now", now)],
        );
        (l, m >= least)
    };
    let yearly = |goal: &str, least: f64| {
        let now = short(m * 12.0).into();
        let l = msg(
            "{{goal}} ARR (now {{now}})",
            &[("goal", goal.into()), ("now", now)],
        );
        (l, m * 12.0 >= least)
    };
    let people = |n: f64| {
        let l = msg(
            "{{n}} or more people (now {{now}})",
            &[("n", n.into()), ("now", team.into())],
        );
        (l, team >= n)
    };
    let is = |key: &str, ok: bool| (msg(key, &[]), ok);
    match k {
        "angel" => vec![
            is(
                "A limited company or a corporation: investors buy shares",
                matches!(form, Some("llc" | "corp")),
            ),
            is(
                "A product in development or launched",
                !s.products.is_empty(),
            ),
        ],
        "seed" => vec![monthly("€5k", 5_000.0), people(3.0)],
        "A" => vec![monthly("€50k", 50_000.0), people(8.0)],
        "B" => vec![yearly("€2M", 2e6), people(25.0)],
        "C" => vec![yearly("€10M", 1e7)],
        "ipo" => vec![
            yearly("€50M", 5e7),
            is("3 profitable quarters in a row", profit_quarters(s) >= 3),
            is(
                "A CFO (Finance Manager or above)",
                s.people.iter().any(finance_head),
            ),
            is(
                "A corporation (SA): only an SA can list",
                form == Some("corp"),
            ),
        ],
        _ => Vec::new(),
    }
}
/// Chance that a pitch ends in a term sheet today.
fn pitch_odds(s: &GameState, r: &Round) -> f64 {
    let cl = climate(s);
    match r.k {
        "angel" => {
            let me = s.people.iter().find(|p| is_founder(p));
            let repeat = s.clients.values().any(|c| *c.gigs >= 2.0);
            // each signal investors see doubles the odds; the best product is the one shown
            let score = |p: &crate::state::Product| {
                let knows = GROUPS.iter().filter_map(|g| p.tech.part(g));
                let knows = knows
                    .filter(|t| !t.is_empty())
                    .any(|t| me.is_some_and(|m| m.techs.iter().any(|x| x == t)));
                let (demo, live) = (
                    matches!(p.stage.as_str(), "beta" | "live"),
                    p.stage == "live",
                );
                [demo, live, knows, repeat].iter().filter(|v| **v).count()
            };
            let best = s.products.iter().map(score).max().unwrap_or(0) as f64;
            let x = ln(0.45 / 0.55) + ln(cl) + best * ln(2.0);
            logistic(x, 1.0, 0.0).clamp(0.05, 0.95)
        }
        "ipo" => cl.clamp(0.2, 0.95),
        _ => {
            let fit = (recurring(s) / r.asks - 1.0).clamp(0.0, 1.0);
            (cl * (0.45 + 0.5 * fit)).clamp(0.05, 0.95)
        }
    }
}
/// Months until recurring revenue gets somewhere at the recent growth.
fn months_to(s: &GameState, target: f64) -> Option<f64> {
    let m = recurring(s);
    if m >= target {
        return Some(0.0);
    }
    let last = &s.monthly[s.monthly.len().saturating_sub(7)..];
    let last = last.iter().map(|x| x.mrr.map_or(0.0, |v| v.0));
    let h: Vec<f64> = last.filter(|v| *v > 0.0).collect();
    if h.len() < 3 || m <= 0.0 {
        return None;
    }
    let g = pow(h[h.len() - 1] / h[0], 1.0 / (h.len() - 1) as f64) - 1.0;
    (g > 0.002).then(|| (ln(target / m) / ln(1.0 + g)).ceil())
}
/// A normal draw for a text, as the funding advice has always drawn it.
fn noise(key: &str) -> f64 {
    let part = |h: u32| (f64::from(h % 1_000_000) + 0.5) / 1e6;
    let h = fnv(key);
    let v = part(h.wrapping_mul(2_654_435_761));
    (-2.0 * ln(part(h))).sqrt() * (2.0 * core::f64::consts::PI * v).cos()
}

pub struct Advice {
    /// go and raise it now
    pub raise: bool,
    pub text: FeedMessage,
}
/// [M120] What the CFO, or the CEO, says about the next round. A weak one misreads how easy money is.
pub fn advice(s: &GameState) -> Option<Advice> {
    let r = next_round(s)?;
    s.company.as_ref()?;
    let mut staff = s.people.iter().filter(|p| !is_founder(p));
    let cfo = staff.clone().find(|p| finance_head(p));
    let (who, second) = match cfo {
        Some(p) => (p, *p.lead),
        None => staff.find(|p| p.role == "ceo").map(|p| (p, *p.sk[2]))?,
    };
    let skill = 0.5 * *who.sk[3] + 0.5 * second;
    let cl = climate(s);
    let key = format!("{}:{}:fund", *s.day as i64 >> 5, who.id);
    let seen = cl * exp(0.25 * (1.0 - skill / 100.0) * noise(&key));
    let run = pace(s, 0.0).months.min(99.0);
    let asked = needs(s, r.k);
    if asked.iter().all(|x| x.1) {
        return Some(qualified(s, r, cl, seen, run));
    }
    let missing = asked.into_iter().filter(|x| !x.1).map(|x| x.0).collect();
    let months = (r.asks > 0.0).then(|| months_to(s, r.asks)).flatten();
    let when: FeedText = match months.filter(|t| *t > 0.0) {
        Some(t) => msg(
            " At the recent growth, revenue gets there in about {{t}} month{{v1}}.",
            &[
                ("t", t.into()),
                ("v1", if t == 1.0 { "" } else { "s" }.into()),
            ],
        )
        .into(),
        None if r.asks > 0.0 => msg(
            " Recurring revenue isn't growing fast enough to get there on its own: grow it first.",
            &[],
        )
        .into(),
        None => "".into(),
    };
    Some(Advice {
        raise: false,
        text: msg(
            "Still missing: {{v0}}.{{v1}}",
            &[
                ("v0", join("{{a}}; {{b}}", missing)?.into()),
                ("v1", when.into()),
            ],
        ),
    })
}
fn qualified(s: &GameState, r: &Round, cl: f64, seen: f64, run: f64) -> Advice {
    let rich = run >= 24.0 && *s.cash > r.brings;
    let raise = !rich && (seen >= 0.6 || run < EASY_MONTHS);
    let text = if raise {
        let v0 = if run < EASY_MONTHS {
            msg(
                "With {{v0}} months of runway, money first.",
                &[("v0", fixed(run, 1).into())],
            )
        } else {
            let mood = if seen >= 1.0 { "keen" } else { "open" };
            msg("Investors are {{v0}} this year.", &[("v0", mood.into())])
        };
        let sales = recurring(s) * 12.0 * multiple(s.year());
        let last = s.last_post.map_or(0.0, |v| v.0);
        let worth = round(sales.max(last) / 1e4) * 1e4;
        let floor = r.floor * cl.clamp(0.4, 1.5);
        msg(
            "You qualify. {{v0}} Roughly {{v1}} at a valuation near {{v2}}. About {{v3}}% of pitches get a term sheet: expect to try more than once. Pitch in Finance → Investors.",
            &[
                ("v0", v0.into()),
                ("v1", short(r.brings).into()),
                ("v2", short(floor.max(worth)).into()),
                ("v3", round(pitch_odds(s, r) * 100.0).into()),
            ],
        )
    } else if rich {
        msg(
            "You qualify, but the company has more money than this round would bring. Raising now only gives shares away.",
            &[],
        )
    } else {
        let left = if run >= 99.0 {
            msg("no money worries", &[])
        } else {
            msg("{{v0}} months of runway", &[("v0", fixed(run, 0).into())])
        };
        msg(
            "You qualify, but the market for funding looks cold this year and you have {{v0}}. A better climate means a better price and less of the company given away.",
            &[("v0", left.into())],
        )
    };
    Advice { raise, text }
}
