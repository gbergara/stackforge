//! Stock markets, and the company's own shares once it's listed (`marketDay` in `src/engine/market.ts`).
use core::f64::consts::PI;

use crate::closing::{before_tax, recurring};
use crate::dayjob::personal;
use crate::feed::{feed, msg};
use crate::js::{Date, euros, exp, ln, pow, round, text, to_places};
use crate::json::Num;
use crate::money::log;
use crate::state::{GameState, MarketState, MarketStateHist, MarketStateLvl, StockStateLastQ};
use crate::sunset::multiple;
use crate::tables::{Exchange, tables};

/// Weeks kept in the charts.
const KEPT: usize = 1_600;
/// Growth a year after the last known close.
const LONG_RUN: f64 = 0.07;
/// Trading days a year.
const TRADING: f64 = 252.0;
const LOSS_YEARS: i32 = 5;
const LOSS_RATE: f64 = 0.1;
/// How the shares follow the market, the company's worth, and their own luck.
const BETA: f64 = 1.3;
const KAPPA: f64 = 2.0;
const IDIO: f64 = 0.35;
/// How much of a surprise in the results goes into the price (Collins & Kothari 1989).
const ERC: f64 = 1.5;
const DIVIDEND_TAX: f64 = 0.21;

fn close_at(e: &Exchange, y: f64) -> f64 {
    let (first, last) = (e.close[0], e.close[e.close.len() - 1]);
    match e.close.iter().find(|(at, _)| *at == y) {
        Some((_, v)) => *v,
        None if y < 1_995.0 => first.1,
        None => last.1 * exp(LONG_RUN * (y - last.0)),
    }
}
fn volatility(y: f64, id: &str) -> f64 {
    let year = match y as i64 {
        1998 => 0.25,
        1999 | 2022 => 0.3,
        2000 | 2008 => 0.45,
        2001 | 2002 => 0.4,
        2009 | 2020 => 0.35,
        2011 => 0.28,
        _ => 0.18,
    };
    year * if id == "nasdaq" { 1.25 } else { 1.0 }
}
/// A normal draw that is always the same for a game, a name and a day (Box & Muller 1958).
fn draw(seed: f64, key: &str, day: f64) -> f64 {
    let part = |h: u32| (f64::from(h % 1_000_000) + 0.5) / 1e6;
    let all = format!("{key}:{}", text(day));
    let start = 2_166_136_261 ^ (seed as i64 as u32);
    let mut h = all
        .encode_utf16()
        .fold(start, |h, c| (h ^ u32::from(c)).wrapping_mul(16_777_619));
    let u1 = part(h);
    h = (h ^ (h >> 15)).wrapping_mul(2_246_822_519);
    (-2.0 * ln(u1)).sqrt() * (2.0 * PI * part(h)).cos()
}

type Line<'a> = (&'a mut Num, &'a mut Vec<[Num; 2]>);
fn line<'a>(l: &'a mut MarketStateLvl, h: &'a mut MarketStateHist, id: &str) -> Line<'a> {
    match id {
        "ibex" => (&mut l.ibex, &mut h.ibex),
        "dax" => (&mut l.dax, &mut h.dax),
        "ftse" => (&mut l.ftse, &mut h.ftse),
        "cac" => (&mut l.cac, &mut h.cac),
        _ => (&mut l.nasdaq, &mut h.nasdaq),
    }
}
/// The markets as they stand the first time anybody looks.
fn open(s: &GameState, date: Date) -> MarketState {
    let (y, month, d) = date.parts();
    let t = ((month - 1) as f64 * 30.4 + d as f64) / 365.0;
    let mut m = MarketState {
        day: s.day,
        ..Default::default()
    };
    for e in &tables().exchanges {
        let (a, b) = (close_at(e, y as f64 - 1.0), close_at(e, y as f64));
        let (level, hist) = line(&mut m.lvl, &mut m.hist, &e.id);
        *level = Num(exp(ln(a) + t * (ln(b) - ln(a))));
        hist.push([s.day, Num(round(**level))]);
    }
    m
}
/// An index's level today, opening the markets if nobody has looked yet.
pub fn ensure(s: &mut GameState, id: &str) -> f64 {
    if s.mkt.is_none()
        && let Some(date) = s.date()
    {
        s.mkt = Some(open(s, date));
    }
    let m = s.mkt.get_or_insert_default();
    **line(&mut m.lvl, &mut m.hist, id).0
}
fn keep(hist: &mut Vec<[Num; 2]>, day: Num, v: f64) {
    hist.push([day, Num(v)]);
    if hist.len() > KEPT {
        hist.remove(0);
    }
}

/// A trading day: a Brownian bridge to the index's real close at the end of the year.
pub fn markets(s: &mut GameState) {
    let Some(date) = s.date() else {
        return;
    };
    let mut m = s.mkt.take().unwrap_or_else(|| open(s, date));
    if *m.day >= *s.day {
        s.mkt = Some(m);
        return;
    }
    m.day = s.day;
    let week = date.weekday();
    if week == 0 || week == 6 {
        s.mkt = Some(m);
        return;
    }
    let y = s.year();
    let left = Date::civil(date.year(), 12, 31).days_since(date).max(1.0);
    let n = (left * (TRADING / 365.0)).max(1.0);
    let own = s.stock.as_ref().map(|k| k.ex.clone());
    let own = own.unwrap_or_else(|| "nasdaq".into());
    let mut moved = 0.0;
    for e in &tables().exchanges {
        let (level, hist) = line(&mut m.lvl, &mut m.hist, &e.id);
        let (x, target) = (ln(**level), ln(close_at(e, y)));
        let next = if n <= 1.0 {
            target
        } else {
            let step = ((1.0 / TRADING * (n - 1.0)) / n).sqrt();
            x + (target - x) / n + volatility(y, &e.id) * step * draw(*s.seed, &e.id, *s.day)
        };
        if e.id == own {
            moved = next - x;
        }
        *level = Num(exp(next));
        if week == 5 {
            keep(hist, s.day, round(**level));
        }
    }
    s.mkt = Some(m);
    shares(s, moved, week == 5);
}

fn last_quarter(s: &GameState) -> &[crate::state::MonthClose] {
    &s.monthly[s.monthly.len().saturating_sub(3)..]
}
/// What the shares are worth: what a buyer would pay for the products, less losses and debts, plus the cash.
fn fundamental(s: &GameState, shares: f64) -> f64 {
    let last = &s.monthly[s.monthly.len().saturating_sub(12)..];
    let year = last.iter().fold(0.0, |a, m| a + before_tax(m));
    // years of losses at today's rate, as an annuity
    let losses = if year < 0.0 {
        (-year * (1.0 - pow(1.0 + LOSS_RATE, f64::from(-LOSS_YEARS)))) / LOSS_RATE
    } else {
        0.0
    };
    let debts = s.loans.iter().fold(0.0, |a, l| a + *l.bal);
    let worth = recurring(s) * 12.0 * multiple(s.year()) - losses + *s.cash - debts;
    (worth / shares).max(0.01)
}
fn shares(s: &mut GameState, market: f64, friday: bool) {
    let Some(k) = &s.stock else {
        return;
    };
    let dt = 1.0 / TRADING;
    let (x, due) = (ln(*k.price), *s.day >= *k.next_earn);
    let f = ln(fundamental(s, *k.shares));
    let luck = IDIO * dt.sqrt() * draw(*s.seed, "own", *s.day);
    let mut next = x + KAPPA * (f - x) * dt + BETA * market + luck;
    if due {
        next += results(s);
    }
    let day = s.day;
    if let Some(k) = &mut s.stock {
        k.price = Num(exp(next).max(0.01));
        if friday {
            keep(&mut k.hist, day, to_places(*k.price, 2));
        }
    }
}

/// The next day results come out: the 25th of the month after a quarter ends.
pub fn next_results(s: &GameState, from: f64) -> f64 {
    let (Some(start), Some(d)) = (Date::new(&s.start, 0.0), Date::new(&s.start, from)) else {
        return from + 91.0;
    };
    let (y, month, _) = d.parts();
    let days = (0..6).map(|i| Date::civil(y, month + i, 25));
    let quarter = days.filter(|q| (q.parts().1 - 1) % 3 == 0);
    let mut after = quarter.map(|q| q.days_since(start)).filter(|d| *d > from);
    after.next().unwrap_or(from + 91.0)
}
/// A quarter's results: how far the price jumps, and the dividend.
fn results(s: &mut GameState) -> f64 {
    let day = s.day;
    let next = next_results(s, *day + 30.0);
    let quarter = last_quarter(s);
    let rev = quarter.iter().fold(0.0, |a, m| a + *m.rev);
    let profit = quarter.iter().fold(0.0, |a, m| a + before_tax(m));
    let Some(k) = &mut s.stock else {
        return 0.0;
    };
    k.next_earn = Num(next);
    let prev = k.prev_qrev.map_or(rev, |v| v.0);
    let before = k.last_q.as_ref().map_or(prev, |q| *q.rev);
    let g = if before > 0.0 {
        (prev / before - 1.0).clamp(-0.3, 0.5)
    } else {
        0.0
    };
    let expected = (prev * (1.0 + g)).max(1.0);
    // under €1k a quarter nobody is surprised
    let surprise = (rev - expected) / expected.max(1_000.0);
    let jump = (ERC * surprise).clamp(-0.29, 0.22);
    k.last_q = Some(StockStateLastQ {
        day,
        rev: Num(rev),
        cons: Num(expected),
        move_: Num(exp(jump) - 1.0),
        profit: Num(profit),
    });
    k.prev_qrev = Some(Num(rev));
    let share = *k.div;
    let up = jump >= 0.0;
    let beat = if surprise >= 0.0 { "beat" } else { "missed" };
    let head = msg(
        "Results: revenue {{v0}} expectations",
        &[("v0", beat.into())],
    );
    let body = msg(
        "{{v0}} for the quarter against {{v1}} expected ({{v2}}{{v3}}%). The shares {{v4}} {{v5}}% on the day.",
        &[
            ("v0", euros(rev).into()),
            ("v1", euros(round(expected)).into()),
            ("v2", if surprise >= 0.0 { "+" } else { "" }.into()),
            ("v3", round(surprise * 100.0).into()),
            ("v4", if up { "rose" } else { "fell" }.into()),
            ("v5", round((exp(jump) - 1.0) * 100.0).abs().into()),
        ],
    );
    feed(s, if up { "good" } else { "bad" }, head, body, None, None);
    let pay = round(profit * share);
    if share > 0.0 && profit > 0.0 && pay > 0.0 && *s.cash > pay {
        *s.cash -= pay;
        *s.books.fin -= pay;
        let note = format!(
            "Dividend: {}% of the quarter's profit",
            text(round(share * 100.0))
        );
        log(s, "Financing|Dividends", -pay, note, "fin");
        let part = s.cap.iter().flatten().next().map_or(0.0, |c| *c.pct);
        let net = round((pay * part) / 100.0 * (1.0 - DIVIDEND_TAX));
        if net > 0.0 {
            let name = s.company.as_ref().map_or("your company", |c| &c.name);
            let tax = text(round(DIVIDEND_TAX * 100.0));
            personal(s, net, format!("Dividend from {name} (after {tax}% tax)"));
        }
    }
    jump
}
