//! [#27] The board of directors' quarterly meeting: a revenue target, its confidence in you, and its votes on the
//! budget and the CEO (`boardMonth` in `src/engine/board.ts`).
use crate::closing::recurring;
use crate::crew::{TOP_MANAGER, is_founder};
use crate::feed::{Value, feed, msg};
use crate::founders::full_name;
use crate::hiring::hire_outside;
use crate::js::{euros, pow, round};
use crate::json::Num;
use crate::leavers::replaced;
use crate::living::Place;
use crate::money::spend;
use crate::ranking::private_value;
use crate::runway::pace;
use crate::state::{Board, BoardHist, BoardTarget, GameState, Seat};
use crate::strategy::ceo;
use crate::tables::tables;

const LISTED: &str = "A listed company answers to its shareholders: your board now has {{n}} seats, {{v2}} of them independent. It meets every quarter, sets a revenue target and votes on budgets, the CEO and any sale: Finance → Investors.";
const PRICED: [&str; 4] = ["seed", "A", "B", "C"];
/// Below these the board warns you, and may bring in a new CEO.
const WORRIED: f64 = 45.0;
const LOST: f64 = 35.0;
/// Months of runway a budget has to leave.
const SAFE: f64 = 12.0;

fn seat(name: String, k: &str, firm: Option<&String>) -> Seat {
    Seat {
        n: name,
        k: k.into(),
        firm: firm.cloned(),
    }
}
fn stranger(s: &mut GameState) -> String {
    let names = &tables().names;
    let cc = match &s.company {
        Some(_) => s.head_country(),
        None => "ES",
    };
    let (of, cc) = match names.get(cc) {
        Some(n) => (n, cc),
        None => (names.get("ES").unwrap_or(&names.rows[0]), "ES"),
    };
    let r = &mut s.rng();
    let first = r.index(of.first.len());
    let last = r.index(of.last.len());
    full_name(cc, &of.first[first], &of.last[last])
}
/// Saves from before boards that raised a priced round get the one those rounds would have formed.
fn rebuild(s: &mut GameState) {
    let priced = s.rounds.iter().flatten();
    let priced: Vec<_> = priced
        .filter(|r| PRICED.contains(&r.k.as_str()))
        .cloned()
        .collect();
    let Some(first) = priced.first() else { return };
    let founders = s.people.iter().filter(|p| is_founder(p)).take(2);
    let mut seats: Vec<_> = founders
        .map(|p| seat(p.name.clone(), "founder", None))
        .collect();
    for r in &priced {
        seats.push(seat(stranger(s), "investor", Some(&r.by)));
        if r.k == "B" || r.k == "C" {
            seats.push(seat(stranger(s), "independent", None));
        }
    }
    s.board = Some(Board {
        seats,
        conf: Num(70.0),
        since: first.day,
        ..Board::default()
    });
}
/// Months of money if a month cost this much more; 99 stands for "the money doesn't shrink".
fn months(s: &GameState, extra: f64) -> f64 {
    pace(s, extra).months.min(99.0)
}
/// Founders vote for you, the others with some probability; the chair (you) decides a tie. For and against.
pub fn vote(s: &mut GameState, b: &Board, p: f64) -> (f64, f64) {
    let p = p.clamp(0.03, 0.97);
    let yes = b
        .seats
        .iter()
        .filter(|x| x.k == "founder" || s.rng().chance(p));
    let yes = yes.count() as f64;
    (yes, b.seats.len() as f64 - yes)
}

/// Monthly, once the books are closed: a meeting when a quarter has ended.
pub fn board(s: &mut GameState) {
    if s.board.is_none() {
        rebuild(s);
    }
    let month = s.date().map_or(1, |d| d.parts().1);
    if (month - 1) % 3 != 0 {
        return;
    }
    let Some(mut b) = s.board.take() else { return };
    meeting(s, &mut b);
    budget(s, &mut b);
    new_ceo(s, &mut b);
    s.board = Some(b);
}
fn meeting(s: &mut GameState, b: &mut Board) {
    let now = recurring(s);
    let before = b.target.take();
    if let Some(t) = &before {
        let short = months(s, 0.0) < 6.0;
        let met = (now / t.mrr.max(1.0)).min(1.0) * 100.0;
        let result = met * if short { 0.5 } else { 1.0 };
        b.conf = Num(round(0.6 * *b.conf + 0.4 * result));
        b.hist.push(BoardHist {
            d: s.day,
            mrr: Num(round(now)),
            target: Num(round(*t.mrr)),
            conf: b.conf,
        });
        let old = b.hist.len().saturating_sub(12);
        b.hist.drain(..old);
    }
    // ×3 a year for two years, then ×2 (T2D3)
    let years = (*s.day - *b.since) / 365.0;
    let growth = pow(if years < 2.0 { 3.0 } else { 2.0 }, 0.25);
    let next = round(now.max(1_000.0) * growth);
    b.target = Some(BoardTarget {
        from: s.day,
        mrr0: Num(round(now)),
        mrr: Num(next),
    });
    let head = msg(
        "Board meeting: confidence {{v0}}/100",
        &[("v0", (*b.conf).into())],
    );
    let Some(t) = before else {
        let v = [("v0", euros(next).into())];
        let body = msg("The board's first target: MRR {{v0}} by next quarter.", &v);
        return feed(s, "", head, body, None, None);
    };
    let met = now >= *t.mrr;
    let body = msg(
        "MRR {{v0}} against a target of {{v1}} ({{v2}}). Next quarter's target: {{v3}}.",
        &[
            ("v0", euros(now).into()),
            ("v1", euros(*t.mrr).into()),
            ("v2", msg(if met { "met" } else { "missed" }, &[]).into()),
            ("v3", euros(next).into()),
        ],
    );
    feed(s, if met { "" } else { "bad" }, head, body, None, None);
}
/// A budget that leaves under a year of money needs their vote.
fn budget(s: &mut GameState, b: &mut Board) {
    let y = s.year();
    let this_year = s.budget.as_ref().filter(|x| *x.y == y);
    let Some(plan) = this_year.filter(|_| b.budget_ok != Some(Num(y))) else {
        return;
    };
    let monthly = plan.lines.iter().fold(0.0, |a, (_, v)| a + **v);
    let left = months(s, monthly - crate::runway::burn(s));
    if left >= SAFE {
        b.budget_ok = Some(Num(y));
        return;
    }
    let (yes, no) = vote(s, b, *b.conf / 100.0);
    let votes = [("v0", yes.into()), ("v1", no.into())];
    if yes >= no {
        b.budget_ok = Some(Num(y));
        let head = msg("The board approved your budget, {{v0}}–{{v1}}", &votes);
        let v = [("v0", round(left).into())];
        let body = msg("It leaves {{v0}} months of runway.", &v);
        return feed(s, "", head, body, None, None);
    }
    b.conf = Num((*b.conf - 5.0).max(0.0));
    let head = msg("The board rejected your budget, {{v0}}–{{v1}}", &votes);
    let body = msg(
        "At {{v0}} a month it leaves only {{v1}} months of runway; they want at least 12. Cut it (Finance → Budget) or raise money, and they'll vote again next quarter.",
        &[("v0", euros(monthly).into()), ("v1", round(left).into())],
    );
    feed(s, "bad", head, body, None, None);
}
/// Investors and independents with most seats may vote you out as CEO.
fn new_ceo(s: &mut GameState, b: &mut Board) {
    let outside = b.seats.iter().filter(|x| x.k != "founder").count();
    if outside * 2 <= b.seats.len() || *b.conf >= WORRIED {
        return;
    }
    if *b.conf >= LOST || b.warned.is_none() {
        b.warned = Some(s.day);
        let body = msg(
            "Confidence is {{v0}}/100. Below 35, and with investors holding most seats, they can vote to bring in an outside CEO.",
            &[("v0", (*b.conf).into())],
        );
        let head = msg("The board is losing patience", &[]);
        return feed(s, "bad", head, body, None, None);
    }
    let (yes, no) = vote(s, b, *b.conf / 100.0);
    if yes >= no {
        return;
    }
    let old = ceo(s).map(|p| p.id.clone());
    let old = old.and_then(|id| s.people.iter().position(|p| p.id == id));
    let old = old.map(|i| {
        let reason = msg("The board replaced them as CEO.", &[]);
        replaced(s, i, reason)
    });
    let market = s.market_role(Place::Country(s.head_country()), "ceo", TOP_MANAGER, true);
    let (name, pay) = hire_outside(s, "ceo", TOP_MANAGER, market);
    let fee = round((pay * 12.0) / 3.0);
    let note = format!("Executive search for a CEO ({name})");
    spend(s, "Recruiting|Recruiter fees", fee, note, false);
    b.conf = Num(60.0);
    b.warned = None;
    let head = msg(
        "The board voted {{v0}}–{{v1}} to bring in a new CEO",
        &[("v0", no.into()), ("v1", yes.into())],
    );
    let mut v = vec![("name", name.into()), ("v2", euros(fee).into())];
    let body = if let Some(old) = old {
        v.push(("old", old.into()));
        "{{name}} is your new CEO, replacing {{old}}. You stay on as a founder in your own role. The search firm charged {{v2}}."
    } else {
        "{{name}} is your new CEO. You stay on as a founder in your own role. The search firm charged {{v2}}."
    };
    feed(s, "bad", head, msg(body, &v), None, None);
}

/// Your board, made of the founders if there wasn't one.
fn founded(s: &mut GameState) -> Board {
    if let Some(b) = s.board.take() {
        return b;
    }
    let founders = s.people.iter().filter(|p| is_founder(p)).take(2);
    let mut seats: Vec<_> = founders
        .map(|p| seat(p.name.clone(), "founder", None))
        .collect();
    if seats.is_empty() {
        seats.push(seat("You".into(), "founder", None));
    }
    Board {
        seats,
        conf: Num(70.0),
        since: s.day,
        ..Board::default()
    }
}
fn count(b: &Board, k: &str) -> f64 {
    b.seats.iter().filter(|x| x.k == k).count() as f64
}
/// How many sit on the board, and who for.
fn seats(b: &Board) -> [(&'static str, Value); 4] {
    [
        ("n", (b.seats.len() as f64).into()),
        ("v0", count(b, "founder").into()),
        ("v1", count(b, "investor").into()),
        ("v2", count(b, "independent").into()),
    ]
}
/// Who joins after a round that sets a price.
pub fn after_round(s: &mut GameState, k: &str, by: &str) {
    if !PRICED.contains(&k) {
        return;
    }
    let mut b = founded(s);
    let name = stranger(s);
    b.seats.push(seat(name, "investor", Some(&by.to_owned())));
    if k == "B" || k == "C" {
        b.seats.push(seat(stranger(s), "independent", None));
    }
    let body = msg(
        "Your board now has {{n}} seats: {{v0}} founder, {{v1}} investor and {{v2}} independent. It meets every quarter, sets a revenue target and votes on budgets, the CEO and any sale or IPO: Finance → Investors.",
        &seats(&b),
    );
    s.board = Some(b);
    let head = msg("{{by}} joins your board", &[("by", by.into())]);
    feed(s, "", head, body, None, None);
}
/// [#155] A listed company needs independent directors: half the board, and most of it from outside.
pub fn at_listing(s: &mut GameState) {
    let mut b = founded(s);
    let before = b.seats.len();
    let few = |b: &Board| {
        let all = b.seats.len() as f64;
        count(b, "independent") * 2.0 < all || all - count(b, "founder") <= all / 2.0
    };
    while few(&b) {
        b.seats.push(seat(stranger(s), "independent", None));
    }
    let body = msg(LISTED, &seats(&b));
    let after = b.seats.len();
    s.board = Some(b);
    if after == before {
        return;
    }
    let head = msg("Independent directors join your board", &[]);
    feed(s, "", head, body, None, None);
}
/// Whether selling a product is the board's decision: a big sale, or the last product.
pub fn decides_sale(s: &GameState, id: &str, price: f64) -> bool {
    let mut live = s
        .products
        .iter()
        .filter(|p| p.stage != "dev" && p.closing.is_none_or(|d| *d == 0.0));
    let last = live.next().is_some_and(|p| p.id == id) && live.next().is_none();
    s.board.is_some() && (price >= 0.25 * private_value(s) || last)
}
/// The board votes on something: for and against, or nothing without a board. `more` is added to how likely each
/// member is to agree, which starts at their confidence in you.
pub fn ask(s: &mut GameState, more: f64) -> Option<(f64, f64)> {
    let b = s.board.clone()?;
    Some(vote(s, &b, *b.conf / 100.0 + more))
}
