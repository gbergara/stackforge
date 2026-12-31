//! Stock markets, and the company's own shares once it's listed (`marketDay` in `src/engine/market.ts`).
use core::f64::consts::PI;

use serde::Serialize;

use crate::actions::Reply;
use crate::board::at_listing;
use crate::closing::{before_tax, recurring};
use crate::dayjob::personal;
use crate::feed::{feed, msg};
use crate::funding::PUBLIC;
use crate::js::{Date, euros, exp, fixed, grouped, ln, pow, round, text, to_places};
use crate::json::Num;
use crate::money::{financing, log};
use crate::state::{
    GameState, GameStateCap, MarketState, MarketStateHist, MarketStateLvl, StockState,
    StockStateLastQ,
};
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
/// Spanish tax on what you gain when you sell.
const GAIN_TAX: f64 = 0.21;
/// How far new shares push the price down (Asquith & Mullins 1986).
const ISSUE_DROP: f64 = 0.3;
/// Days you can't sell your shares after listing.
const LOCKUP: f64 = 180.0;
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
    let worth = recurring(s) * 12.0 * multiple(s.year()) - losses + s.funds() - debts;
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

fn say(key: &str) -> Reply {
    Some(msg(key, &[]))
}
/// A part of the company as text: more decimals for the small ones.
pub fn own_part(x: f64) -> String {
    if x > 0.0 && x < 0.01 {
        "<0.01".into()
    } else {
        fixed(x, if x < 10.0 { 2 } else { 1 })
    }
}
/// Where a company lists by default: its home market (Euronext for its members, from the year they joined), or NASDAQ.
fn home_exchange(cc: &str, y: f64) -> &'static str {
    let joined = match cc {
        "ES" => return "ibex",
        "DE" => return "dax",
        "GB" => return "ftse",
        "FR" => 0.0,
        "NL" | "BE" => 2000.0,
        "PT" => 2002.0,
        "IE" => 2018.0,
        "NO" => 2019.0,
        "IT" => 2021.0,
        _ => f64::INFINITY,
    };
    if joined <= y { "cac" } else { "nasdaq" }
}
fn exchange(id: &str) -> &'static Exchange {
    let all = &tables().exchanges;
    all.iter().find(|e| e.id == id).unwrap_or(&all[0])
}
/// The IPO: shares start at the round's post-money value over 100M shares.
pub fn list_company(s: &mut GameState, post: f64) {
    ensure(s, "nasdaq");
    let home = home_exchange(s.head_country(), s.year());
    let ex = s.ipo_ex.clone().unwrap_or_else(|| home.into());
    let shares = 100_000_000.0;
    let price = Num(to_places(post / shares, 2));
    let name = s.company.as_ref().map_or("SFG", |c| &c.name);
    let letters = name.chars().filter(char::is_ascii_alphabetic).take(4);
    let mut ticker = letters.collect::<String>().to_ascii_uppercase();
    while ticker.len() < 3 {
        ticker.push('X');
    }
    let quarter = last_quarter(s).iter().fold(0.0, |a, m| a + *m.rev);
    let day = *s.day;
    s.stock = Some(StockState {
        ex: ex.clone(),
        ticker: ticker.clone(),
        shares: Num(shares),
        price,
        ipo_day: Num(day),
        ipo_price: price,
        lock_until: Num(day + LOCKUP),
        hist: vec![[Num(day), price]],
        div: Num(0.0),
        next_earn: Num(next_results(s, day + 30.0)),
        prev_qrev: Some(Num(quarter)),
        ..StockState::default()
    });
    at_listing(s);
    let head = msg(
        "{{ticker}} starts trading on the {{name}}",
        &[
            ("ticker", ticker.into()),
            ("name", exchange(&ex).name.as_str().into()),
        ],
    );
    let body = msg(
        "{{v0}} a share, a market value of {{v1}}. You can't sell your own shares for {{LOCKUP}} days (the lock-up). Finance → Markets.",
        &[
            ("v0", euros(*price).into()),
            ("v1", euros(post).into()),
            ("LOCKUP", LOCKUP.into()),
        ],
    );
    feed(s, "good", head, body, None, None);
}
fn mine(s: &GameState) -> f64 {
    let first = s.cap.as_ref().and_then(|c| c.first());
    first.map_or(0.0, |x| *x.pct)
}
/// Sells part of your own shares.
pub fn sell_mine(s: &mut GameState, part: f64) -> Reply {
    let Some(k) = &mut s.stock else {
        return say("Your company isn't listed.");
    };
    if s.day < k.lock_until {
        return Some(msg(
            "Your shares are locked up until day {{lockUntil}} ({{v1}} days).",
            &[
                ("lockUntil", (*k.lock_until).into()),
                ("v1", (*k.lock_until - *s.day).into()),
            ],
        ));
    }
    let cap = s.cap.get_or_insert_default();
    let held = (cap.first().map_or(0.0, |x| *x.pct) / 100.0) * *k.shares;
    let n = (held * part.clamp(0.0, 1.0)).floor();
    if n < 1.0 {
        return say("Nothing to sell.");
    }
    let gross = n * *k.price * 0.97;
    let net = round(gross - gross * GAIN_TAX);
    let public = cap.iter().position(|x| x.n == PUBLIC);
    let public = public.unwrap_or_else(|| {
        cap.push(GameStateCap {
            n: PUBLIC.into(),
            pct: Num(0.0),
            color: "#5ad49a".into(),
        });
        cap.len() - 1
    });
    cap[0].pct = Num(to_places((100.0 * (held - n)) / *k.shares, 3));
    cap[public].pct = Num(to_places(*cap[public].pct + (100.0 * n) / *k.shares, 3));
    // a big sale weighs on the price
    *k.price *= 1.0 - 0.02 * ((n / *k.shares) * 20.0).clamp(0.0, 1.0);
    let left = own_part(*cap[0].pct);
    let note = format!(
        "Sold {} {} shares (after {}% tax)",
        grouped(n),
        k.ticker,
        text(round(GAIN_TAX * 100.0))
    );
    personal(s, net, note);
    let v0 = || ("v0", euros(net).into());
    let head = msg(
        "You sold {{v0}} of your shares",
        &[("v0", grouped(n).into())],
    );
    let body = msg(
        "{{v0}} after tax into your personal account. You now own {{v1}}%.",
        &[v0(), ("v1", left.into())],
    );
    feed(s, "good", head, body, None, None);
    Some(msg("Sold for {{v0}} after tax.", &[v0()]))
}
/// The public holds more or fewer shares; everybody's part changes with them.
fn reshare(s: &mut GameState, shares: f64) {
    let (Some(k), Some(cap)) = (&mut s.stock, &mut s.cap) else {
        return;
    };
    let old = std::mem::replace(&mut *k.shares, shares);
    let public = cap.iter().position(|x| x.n == PUBLIC).unwrap_or(0).max(1);
    for (i, x) in cap.iter_mut().enumerate() {
        let mut held = (*x.pct / 100.0) * old;
        if i == public {
            held += shares - old;
        }
        x.pct = Num(to_places((100.0 * held.max(0.0)) / shares, 3));
    }
}
/// The company buys its own shares.
pub fn buy_back(s: &mut GameState, amount: f64) -> Reply {
    let Some(k) = &s.stock else {
        return say("Your company isn't listed.");
    };
    if amount <= 0.0 || amount > *s.cash {
        return Some(msg(
            "The company has {{v0}}.",
            &[("v0", euros(*s.cash).into())],
        ));
    }
    let n = (amount / (*k.price * 1.01)).floor();
    if n < 1.0 {
        return say("Too little to buy a share.");
    }
    let (cost, left) = (-n * *k.price * 1.01, *k.shares - n);
    let note = format!("Bought back {} shares", grouped(n));
    financing(s, "Financing|Buyback", cost, note);
    reshare(s, left);
    if let Some(k) = &mut s.stock {
        *k.price *= 1.01;
    }
    Some(msg(
        "Bought back {{v0}} shares. You now own {{v1}}%.",
        &[("v0", grouped(n).into()), ("v1", own_part(mine(s)).into())],
    ))
}
/// New shares you can still sell this year without a full prospectus, under 20% of those listed (Regulation (EU)
/// 2017/1129), and the most they'd raise.
fn room(k: &StockState, day: f64) -> f64 {
    let recent = k.issued.iter().flatten().filter(|x| *x[0] > day - 365.0);
    let used = recent.fold(0.0, |a, x| a + *x[1]);
    let shares = (0.2 * (*k.shares - used) - used).floor().max(0.0);
    round((shares * *k.price * 0.95).min(*k.price * *k.shares * 0.25))
}
/// What the Markets screen shows.
#[derive(Serialize)]
pub struct Page {
    /// the indices, as they stand even if nobody has looked before
    markets: MarketState,
    /// where the company lists if you don't choose
    home: &'static str,
    /// your own index funds
    funds: f64,
    lockup: f64,
    listed: Option<Listed>,
}
#[derive(Serialize)]
struct Listed {
    /// everything the shares are worth, your part, what one should be worth, and what new ones could raise
    cap: f64,
    mine: f64,
    fair: f64,
    room: f64,
}
pub fn page(s: &GameState) -> Page {
    let mut markets = match (&s.mkt, s.date()) {
        (Some(m), _) => m.clone(),
        (None, Some(date)) => open(s, date),
        _ => MarketState::default(),
    };
    let held = s.port.iter().flatten();
    let funds = held.fold(0.0, |a, (id, x)| {
        a + *x.units * **line(&mut markets.lvl, &mut markets.hist, id).0
    });
    let listed = s.stock.as_ref().map(|k| {
        let cap = *k.price * *k.shares;
        Listed {
            cap,
            mine: cap * mine(s) / 100.0,
            fair: fundamental(s, *k.shares),
            room: room(k, *s.day),
        }
    });
    Page {
        home: home_exchange(s.head_country(), s.year()),
        funds,
        lockup: LOCKUP,
        listed,
        markets,
    }
}
/// Sells new shares, up to 20% more a year.
pub fn offering(s: &mut GameState, amount: f64) -> Reply {
    let day = *s.day;
    let Some(k) = &mut s.stock else {
        return say("Your company isn't listed.");
    };
    let recent = |x: &[Num; 2]| *x[0] > day - 365.0;
    let most = room(k, day);
    if most < 1.0 {
        return say(
            "You've issued 20% more shares in the last 12 months: more would need a full prospectus. Wait a while.",
        );
    }
    if amount <= 0.0 || amount > most {
        return Some(msg(
            "You can raise up to {{v0}} now.",
            &[("v0", euros(most).into())],
        ));
    }
    let price = *k.price * 0.95;
    let n = (amount / price).floor();
    let issued = k.issued.get_or_insert_default();
    issued.retain(recent);
    issued.push([Num(day), Num(n)]);
    let old = *k.shares;
    let note = format!("Sold {} new shares at {}", grouped(n), euros(price));
    financing(s, "Financing|Share offering", n * price, note);
    reshare(s, old + n);
    if let Some(k) = &mut s.stock {
        k.price = Num((price * (1.0 - ISSUE_DROP * (n / old))).max(0.01));
    }
    Some(msg(
        "Raised {{v0}}. You now own {{v1}}%.",
        &[
            ("v0", euros(round(n * price)).into()),
            ("v1", own_part(mine(s)).into()),
        ],
    ))
}
/// The part of each profitable quarter that goes to the owners.
pub fn dividend(s: &mut GameState, part: f64) -> Reply {
    let Some(k) = &mut s.stock else {
        return say("Your company isn't listed.");
    };
    k.div = Num(part.clamp(0.0, 0.8));
    if *k.div == 0.0 {
        return say("No more dividends.");
    }
    Some(msg(
        "From the next results, {{v0}}% of each profitable quarter goes to shareholders.",
        &[("v0", round(*k.div * 100.0).into())],
    ))
}
/// Buys an index fund with your own money, or sells it for a negative amount.
pub fn invest_index(s: &mut GameState, id: &str, amount: f64) -> Reply {
    let e = exchange(id);
    let level = ensure(s, id);
    let index = || ("index", e.index.as_str().into());
    if s.year() < e.from {
        return Some(msg("{{index}} doesn't exist yet.", &[index()]));
    }
    if amount.abs() < 1.0 {
        return say("Enter an amount.");
    }
    let port = s.port.get_or_insert_default();
    let p = port.entry(id.to_owned()).or_default();
    if amount > 0.0 {
        if amount > *s.savings {
            return Some(msg(
                "Your account has {{v0}}.",
                &[("v0", euros(*s.savings).into())],
            ));
        }
        *p.units += (amount * 0.995) / level;
        *p.cost += amount;
        personal(s, -amount, format!("Bought an {} index fund", e.index));
        return Some(msg(
            "Invested {{v0}} in the {{index}}.",
            &[("v0", euros(amount).into()), index()],
        ));
    }
    let value = *p.units * level;
    if value <= 0.0 {
        return say("You have nothing in that fund.");
    }
    let sold = (-amount).min(value);
    let part = sold / value;
    let cost = *p.cost * part;
    let gain = (sold - cost).max(0.0);
    let net = round(sold * 0.995 - gain * GAIN_TAX);
    *p.units -= *p.units * part;
    *p.cost -= cost;
    if *p.units < 1e-9 {
        port.shift_remove(id);
    }
    let tax = if gain > 0.0 {
        format!(" (after tax on {} gain)", euros(round(gain)))
    } else {
        String::new()
    };
    personal(s, net, format!("Sold {} fund units{tax}", e.index));
    Some(msg(
        "Sold {{v0}} of the {{index}} fund: {{v2}} after fees and tax.",
        &[
            ("v0", euros(round(sold)).into()),
            index(),
            ("v2", euros(net).into()),
        ],
    ))
}
