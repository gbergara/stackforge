//! What investors ask for, and when the CFO or the CEO says to go and see them (`src/engine/funding.ts`).
use serde::Serialize;

use crate::actions::Reply;
use crate::board::{after_round, ask};
use crate::closing::{before_tax, recurring};
use crate::crew::is_founder;
use crate::feed::{FeedText, Value, feed, join, msg};
use crate::js::{euros, exp, fixed, grouped, ln, pow, round, tenths, text, to_places};
use crate::json::Num;
use crate::leavers::first_word;
use crate::market::{logistic, wave};
use crate::money::financing;
use crate::rng::fnv;
use crate::runway::{EASY_MONTHS, pace};
use crate::stack::GROUPS;
use crate::state::{
    FeedMessage, FundingRound, GameState, GameStateCap, GameStatePitche, GameStateTermSheet, Person,
};
use crate::stocks::{list_company, own_part};
use crate::sunset::multiple;

/// A funding round: what it usually brings, and the least a company is worth at it.
pub struct Round {
    pub k: &'static str,
    pub l: &'static str,
    pub brings: f64,
    floor: f64,
    /// recurring revenue a month investors ask for
    pub asks: f64,
    /// people they expect to find
    people: f64,
}
const ROUNDS: [Round; 6] = [
    round_of("angel", "Angel round", 150_000.0, 600_000.0, 0.0, 0.0),
    round_of("seed", "Seed", 600_000.0, 2_500_000.0, 5_000.0, 3.0),
    round_of("A", "Series A", 4_000_000.0, 12_000_000.0, 50_000.0, 8.0),
    round_of(
        "B",
        "Series B",
        15_000_000.0,
        50_000_000.0,
        2e6 / 12.0,
        25.0,
    ),
    round_of(
        "C",
        "Series C",
        40_000_000.0,
        150_000_000.0,
        1e7 / 12.0,
        0.0,
    ),
    round_of("ipo", "IPO", 150_000_000.0, 800_000_000.0, 5e7 / 12.0, 0.0),
];
const fn round_of(
    k: &'static str,
    l: &'static str,
    brings: f64,
    floor: f64,
    asks: f64,
    people: f64,
) -> Round {
    Round {
        k,
        l,
        brings,
        floor,
        asks,
        people,
    }
}
const LOCAL: [&str; 3] = [
    "Two local angels",
    "A former telecom executive",
    "A business angels network",
];
const EARLY: [&str; 4] = [
    "Northgate Seed",
    "Sprout Capital",
    "Lighthouse Seed",
    "Faro Ventures",
];
const LATER: [&str; 5] = [
    "Ironwood Ventures",
    "Bluefin Partners",
    "Cedar Street VC",
    "Halcyon Fund",
    "Meseta Capital",
];
/// Who holds the shares anybody can buy.
pub const PUBLIC: &str = "Public shareholders";
/// The colours of the owners' chart.
const SHARES: [&str; 7] = [
    "#a98bff", "#5ad49a", "#ff8f6b", "#f2c94c", "#ff6b9e", "#8fb3ff", "#5fd3e6",
];
/// How easy money was each year from 1998 to 2025, and what people said of it.
const CLIMATE: [(f64, &str); 28] = [
    (
        0.5,
        "Venture capital is scarce outside the US, but the internet is the talk of the town.",
    ),
    (
        1.1,
        "Dot-com fever: investors fund anything with .com in the name.",
    ),
    (
        1.3,
        "The bubble's peak. Money is everywhere, until it isn't.",
    ),
    (
        0.3,
        "The dot-com crash: funds have frozen and want profits.",
    ),
    (0.25, "Nuclear winter for startups. Very few deals."),
    (0.4, "Slowly thawing. Investors want revenue."),
    (0.5, "Web 2.0 is stirring."),
    (0.6, "Web 2.0: investors are back, carefully."),
    (0.7, "Social networks are hot."),
    (0.8, "A good year to raise."),
    (
        0.5,
        "The financial crisis: rounds are pulled at the last minute.",
    ),
    (0.3, "Europe's debt crisis bites. Little money around."),
    (0.4, "Apps and the cloud are attracting money again."),
    (0.45, "European startups look to the US for funding."),
    (0.4, "Southern Europe's credit crunch: angels are cautious."),
    (0.55, "European startup scenes are picking up."),
    (0.7, "Unicorn hunting begins."),
    (0.85, "Plenty of money for growth."),
    (0.85, "Investors want a path to profit."),
    (0.95, "Large funds, large rounds."),
    (1.0, "Record funding."),
    (1.05, "Mega-rounds everywhere."),
    (1.0, "The pandemic: software is booming."),
    (1.5, "Peak frenzy: the easiest year ever to raise."),
    (0.9, "Rates are rising: valuations are falling."),
    (0.6, "Funding winter: profit over growth."),
    (0.65, "AI attracts the money, others struggle."),
    (0.7, "A selective market."),
];

pub fn next_round(s: &GameState) -> Option<&'static Round> {
    let closed = |k: &str| s.rounds.iter().flatten().any(|r| r.k == k);
    ROUNDS.iter().find(|r| !closed(r.k))
}
fn this_year(s: &GameState) -> (f64, &'static str) {
    CLIMATE[s.year().clamp(1998.0, 2025.0) as usize - 1998]
}
/// What the strongest wave your live products ride adds to investors' interest.
fn interest(s: &GameState) -> f64 {
    let live = s.products.iter().filter(|p| p.stage == "live");
    live.fold(1.0, |a, p| f64::max(a, wave(s, &p.stack).1))
}
fn climate(s: &GameState) -> f64 {
    this_year(s).0 * interest(s)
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
/// What investors would say the company is worth today.
fn worth(s: &GameState) -> f64 {
    let sales = recurring(s) * 12.0 * multiple(s.year());
    let last = s.last_post.map_or(0.0, |v| v.0);
    round(sales.max(last) / 1e4) * 1e4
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
/// What angels think of you.
struct Angels {
    /// chance of a term sheet
    p: f64,
    /// what sets it
    why: FeedMessage,
    /// what would help most
    hint: FeedMessage,
}
fn angels(s: &GameState, cl: f64) -> Angels {
    let me = s.people.iter().find(|p| is_founder(p));
    let repeat = s.clients.values().any(|c| *c.gigs >= 2.0);
    // each signal investors see doubles the odds; the best product is the one shown
    let signs = |p: &crate::state::Product| {
        let knows = GROUPS.iter().filter_map(|g| p.tech.part(g));
        let knows = knows
            .filter(|t| !t.is_empty())
            .any(|t| me.is_some_and(|m| m.techs.iter().any(|x| x == t)));
        let demo = matches!(p.stage.as_str(), "beta" | "live");
        [demo, p.stage == "live", repeat, knows]
    };
    let count = |x: &[bool; 4]| x.iter().filter(|v| **v).count();
    let mut best: Option<(&String, [bool; 4])> = None;
    for p in &s.products {
        let x = signs(p);
        if best.is_none_or(|(_, b)| count(&x) > count(&b)) {
            best = Some((&p.name, x));
        }
    }
    let score = best.map_or(0, |(_, x)| count(&x)) as f64;
    let x = ln(0.45 / 0.55) + ln(cl) + score * ln(2.0);
    let p = logistic(x, 1.0, 0.0).clamp(0.05, 0.95);
    let none = || msg("No product", &[]).into();
    let why = msg(
        "{{product}} · {{score}}/4 angel criteria · market ×{{climate}}",
        &[
            (
                "product",
                best.map_or_else(none, |(n, _)| n.as_str().into()),
            ),
            ("score", score.into()),
            ("climate", fixed(cl, 2).into()),
        ],
    );
    let Some((product, signs)) = best else {
        let hint = msg("Start a product to show investors.", &[]);
        return Angels { p, why, hint };
    };
    let missing = match signs.iter().position(|v| !v) {
        Some(0) => "Finish the first version of {{product}} to show a beta demo.",
        Some(1) => "Launch {{product}} so investors can see it in use.",
        Some(2) => "Complete two contracts for the same client to show repeat business.",
        Some(_) => "Have the founder learn a technology used by {{product}}.",
        None => "You meet all four criteria. Even a strong pitch can be turned down.",
    };
    let v = [("product", product.as_str().into())];
    let hint = msg(missing, &v);
    Angels { p, why, hint }
}
/// Chance that a pitch ends in a term sheet today.
fn pitch_odds(s: &GameState, r: &Round) -> f64 {
    let cl = climate(s);
    match r.k {
        "angel" => angels(s, cl).p,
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

#[derive(Serialize)]
pub struct Advice {
    /// go and raise it now
    pub raise: bool,
    pub title: FeedMessage,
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
    let seat = if cfo.is_some() { "CFO" } else { "CEO" };
    let name = format!("{} ({seat})", first_word(&who.name));
    let title = |key: &str| msg(key, &[("name", name.as_str().into()), ("l", r.l.into())]);
    let asked = needs(s, r.k);
    if asked.iter().all(|x| x.1) {
        let (raise, text) = qualified(s, r, cl, seen, run);
        let title = title(if raise {
            "{{name}} recommends raising the {{l}} now"
        } else {
            "{{name}} suggests waiting before the {{l}}"
        });
        return Some(Advice { raise, title, text });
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
        title: title("{{name}} on the {{l}}: not yet"),
        text: msg(
            "Still missing: {{v0}}.{{v1}}",
            &[
                ("v0", join("{{a}}; {{b}}", missing)?.into()),
                ("v1", when.into()),
            ],
        ),
    })
}
fn qualified(s: &GameState, r: &Round, cl: f64, seen: f64, run: f64) -> (bool, FeedMessage) {
    let rich = run >= 24.0 && s.funds() > r.brings;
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
        let floor = r.floor * cl.clamp(0.4, 1.5);
        msg(
            "You qualify. {{v0}} Roughly {{v1}} at a valuation near {{v2}}. About {{v3}}% of pitches get a term sheet: expect to try more than once. Pitch in Finance → Investors.",
            &[
                ("v0", v0.into()),
                ("v1", short(r.brings).into()),
                ("v2", short(floor.max(worth(s))).into()),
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
    (raise, text)
}

/// Something investors want before they take a meeting.
#[derive(Serialize)]
struct Need {
    text: FeedMessage,
    ok: bool,
}
/// How far the next round's figures are.
#[derive(Serialize)]
struct Progress {
    l: &'static str,
    now: f64,
    need: f64,
    money: bool,
}
#[derive(Serialize)]
struct Odds {
    p: f64,
    why: FeedMessage,
    hint: Option<FeedMessage>,
}
#[derive(Serialize)]
struct Next {
    k: &'static str,
    l: &'static str,
    brings: f64,
    /// recurring revenue a month they ask for
    asks: f64,
    needs: Vec<Need>,
    progress: Vec<Progress>,
    odds: Odds,
}
/// Everything the investors' screen shows.
#[derive(Serialize)]
pub struct Funding {
    climate: f64,
    interest: f64,
    mood: &'static str,
    multiple: f64,
    worth: f64,
    next: Option<Next>,
    advice: Option<Advice>,
}
fn progress(s: &GameState, r: &Round) -> Vec<Progress> {
    let m = recurring(s);
    let mut all = Vec::new();
    if r.asks > 0.0 {
        let yearly = matches!(r.k, "B" | "C" | "ipo");
        let (l, times) = if yearly {
            ("ARR (MRR × 12)", 12.0)
        } else {
            ("MRR", 1.0)
        };
        all.push(Progress {
            l,
            now: m * times,
            need: r.asks * times,
            money: true,
        });
    }
    if r.people > 0.0 {
        all.push(Progress {
            l: "People",
            now: s.people.len() as f64,
            need: r.people,
            money: false,
        });
    }
    all
}
pub fn funding(s: &GameState) -> Funding {
    let cl = climate(s);
    let next = next_round(s).map(|r| {
        let (why, hint) = if r.k == "angel" {
            let a = angels(s, cl);
            (a.why, Some(a.hint))
        } else {
            (reasons(s, r, cl), None)
        };
        let needs = needs(s, r.k).into_iter();
        Next {
            k: r.k,
            l: r.l,
            brings: r.brings,
            asks: r.asks,
            needs: needs.map(|(text, ok)| Need { text, ok }).collect(),
            progress: progress(s, r),
            odds: Odds {
                p: pitch_odds(s, r),
                why,
                hint,
            },
        }
    });
    Funding {
        climate: cl,
        interest: interest(s),
        mood: this_year(s).1,
        multiple: multiple(s.year()),
        worth: worth(s),
        next,
        advice: advice(s),
    }
}

fn say(key: &str) -> Reply {
    Some(msg(key, &[]))
}
/// Why the odds are what they are, from the seed round on.
fn reasons(s: &GameState, r: &Round, cl: f64) -> FeedMessage {
    if r.k == "ipo" {
        return msg("the market's mood ({{v0}})", &[("v0", cl.into())]);
    }
    let fit = (recurring(s) / r.asks - 1.0).clamp(0.0, 1.0);
    let more = if fit < 1.0 {
        let twice = euros(r.asks * 2.0);
        msg(
            ": traction maxes out at MRR {{v0}} (2× the bar)",
            &[("v0", twice.into())],
        )
    } else {
        msg(": traction is maxed", &[])
    };
    msg(
        "investor climate {{v0}} × (0.45 + 0.5 × traction {{v1}}){{v2}}",
        &[
            ("v0", cl.into()),
            ("v1", fixed(fit, 2).into()),
            ("v2", more.into()),
        ],
    )
}
/// Asks investors for money.
pub fn pitch(s: &mut GameState) -> Reply {
    if s.company.is_none() {
        return say("Register a company first.");
    }
    let Some(r) = next_round(s) else {
        return say("You're already public.");
    };
    if s.term_sheet.is_some() {
        return say("You already have a term sheet on the table.");
    }
    let missing = needs(s, r.k).into_iter().filter(|x| !x.1);
    if let Some(all) = join("{{a}}, {{b}}", missing.map(|x| x.0).collect()) {
        return Some(msg("Investors want: {{v0}}.", &[("v0", all.into())]));
    }
    let day = *s.day;
    let wait = s.pitch_after.map_or(0.0, |d| *d) - day;
    if wait > 0.0 {
        return Some(msg(
            "Investors remember your last pitch. Try again in {{v0}} days.",
            &[("v0", wait.into())],
        ));
    }
    let (cl, p) = (climate(s), pitch_odds(s, r));
    let yes = s.rng().chance(p);
    // [M120] every pitch is logged with its odds, so a run of bad luck can be told from a bug
    let all = s.pitches.get_or_insert_default();
    all.push(GameStatePitche {
        day: Num(day),
        round: r.k.into(),
        p: Num(round(p * 100.0) / 100.0),
        ok: yes,
    });
    let extra = all.len().saturating_sub(30);
    all.drain(..extra);
    if !yes {
        s.pitch_after = Some(Num(day + 30.0));
        let odds: Value = round(p * 100.0).into();
        if r.k == "angel" {
            let hint = angels(s, cl).hint;
            return Some(msg(
                "Angels passed ({{chance}}% chance). {{hint}} Try again in 30 days.",
                &[("chance", odds), ("hint", hint.into())],
            ));
        }
        let mood = msg(this_year(s).1, &[]);
        return Some(msg(
            "No term sheet this time (the odds were {{v0}}%: {{why}}). {{mood}} Try again in 30 days.",
            &[
                ("v0", odds),
                ("why", reasons(s, r, cl).into()),
                ("mood", mood.into()),
            ],
        ));
    }
    let worth = recurring(s) * 12.0 * multiple(s.year());
    let g = &mut s.rng();
    let by = match r.k {
        "ipo" => "The stock exchange",
        "angel" => LOCAL[g.index(LOCAL.len())],
        "seed" => EARLY[g.index(EARLY.len())],
        _ => LATER[g.index(LATER.len())],
    };
    let mood = (0.6 + 0.4 * cl).clamp(0.6, 1.4);
    let inv = round((r.brings * mood * g.range(0.85, 1.15)) / 1e4) * 1e4;
    let least = (r.floor * cl.clamp(0.4, 1.5)).max(worth);
    let pre = round((least * g.gauss(1.0, 0.12).clamp(0.7, 1.4)) / 1e4) * 1e4;
    s.term_sheet = Some(GameStateTermSheet {
        k: r.k.into(),
        l: r.l.into(),
        by: by.into(),
        inv: Num(inv),
        pre: Num(pre),
        expires: Num(day + 14.0),
        countered: false,
    });
    let from = [("by", by.into())];
    let body = msg(
        "{{l}}: {{v1}} at {{v2}} pre-money, for {{v3}}% of the company. It expires in 14 days: Finance → Investors.",
        &[
            ("l", r.l.into()),
            ("v1", euros(inv).into()),
            ("v2", euros(pre).into()),
            ("v3", round((100.0 * inv) / (pre + inv)).into()),
        ],
    );
    let head = msg("{{by}} sent a term sheet", &from);
    feed(s, "decision", head, body, None, None);
    Some(msg("{{by}} sent a term sheet.", &from))
}
/// Accepts an investor's offer, asks for more, or leaves it.
pub fn answer_terms(s: &mut GameState, a: &str) -> Reply {
    let mut o = s.term_sheet.clone()?;
    let day = *s.day;
    let by = || ("by", Value::from(o.by.as_str()));
    if a == "walk" {
        s.term_sheet = None;
        s.pitch_after = Some(Num(day + 30.0));
        return Some(msg(
            "You walked away. {{by}} may fund a rival instead.",
            &[by()],
        ));
    }
    if a == "counter" {
        if o.countered {
            return None;
        }
        let who = by();
        o.countered = true;
        let agreed = s.rng().chance(0.3);
        if agreed {
            o.pre = Num(round((*o.pre * 4.0) / 3.0 / 1e4) * 1e4);
        }
        let v1 = ("v1", euros(*o.pre).into());
        s.term_sheet = Some(o);
        return Some(if agreed {
            msg("{{by}} agreed to {{v1}} pre-money.", &[who, v1])
        } else {
            msg("{{by}} declined. The original offer stands.", &[who])
        });
    }
    // [#27] listing needs the board's approval
    if o.k == "ipo"
        && let Some((yes, no)) = ask(s, 0.0)
        && yes < no
    {
        s.term_sheet = None;
        s.pitch_after = Some(Num(day + 90.0));
        return Some(msg(
            "The board voted {{v0}}–{{v1}} against listing now. Raise their confidence and try again in 90 days.",
            &[("v0", no.into()), ("v1", yes.into())],
        ));
    }
    let post = *o.pre + *o.inv;
    let keep = *o.pre / post;
    let theirs = (100.0 * *o.inv) / post;
    let cap = s.cap.get_or_insert_with(|| {
        vec![GameStateCap {
            n: "You".into(),
            pct: Num(100.0),
            color: SHARES[0].into(),
        }]
    });
    for x in cap.iter_mut() {
        x.pct = Num(to_places(*x.pct * keep, 2));
    }
    let who = if o.k == "ipo" { PUBLIC } else { &o.by };
    cap.push(GameStateCap {
        n: who.into(),
        pct: Num(to_places(theirs, 2)),
        color: SHARES[cap.len() % SHARES.len()].into(),
    });
    let mine = *cap[0].pct;
    s.rounds.get_or_insert_default().push(FundingRound {
        k: o.k.clone(),
        l: o.l.clone(),
        day: Num(day),
        inv: o.inv,
        pre: o.pre,
        by: o.by.clone(),
    });
    s.last_post = Some(Num(post));
    after_round(s, &o.k, &o.by);
    let inv = euros(*o.inv);
    let note = format!("{}: {inv} at {} pre-money", o.by, euros(*o.pre));
    financing(s, &format!("Financing|{}", o.l), *o.inv, note);
    s.term_sheet = None;
    if o.k == "ipo" {
        list_company(s, post);
    }
    let head = msg("{{l}} closed", &[("l", msg(&o.l, &[]).into())]);
    let body = msg(
        "+{{v0}} from {{by}}. They now own {{v2}}% of the company; you keep {{v3}}%.",
        &[
            ("v0", inv.clone().into()),
            by(),
            ("v2", own_part(theirs).into()),
            ("v3", own_part(mine).into()),
        ],
    );
    feed(s, "good", head, body, None, None);
    Some(msg(
        "{{l}} closed: +{{v1}}.",
        &[("l", o.l.as_str().into()), ("v1", inv.into())],
    ))
}
