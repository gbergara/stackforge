//! Money in and out, and what working without a company leads to.
use crate::dayjob::personal;
use crate::feed::{feed, msg};
use crate::js::{euros, pow, round};
use crate::json::{Map, Num};
use crate::living::pay_index;
use crate::state::{GameState, GameStateAsset, GameStateRepLog, Sub, SubRevLog, Tx};
use crate::tables::{Path, tables};

/// Movements kept in the ledger.
const LEDGER: usize = 500;
const REPUTATION_LOG: usize = 300;
/// Days a bought asset is written off over.
const ASSET_LIFE: f64 = 1_080.0;

/// The value for a year, or for the first or last known one.
pub fn of_year(t: &Path, y: f64) -> f64 {
    let known = |y: f64| t.iter().find(|(at, _)| *at == y).map(|(_, v)| *v);
    let (first, last) = (t[0], t[t.len() - 1]);
    known(y.clamp(first.0, last.0)).unwrap_or(last.1)
}

/// [M52] Demand for software: grows with the economy (Okun 1962) and the mood in technology.
pub fn demand(y: f64) -> f64 {
    let mood = tables().mood.iter().find(|(at, _)| *at == y);
    (0.06 * (of_year(&tables().gdp, y) - 2.5)).exp() * (1.0 + mood.map_or(0.0, |(_, v)| *v))
}

/// How much of a country's currency a euro buys, before it joins the euro.
pub fn exchange(cc: &str, y: f64) -> Option<f64> {
    let c = tables().currencies.get(cc)?;
    if c.euro.is_some_and(|from| y >= from) {
        return None;
    }
    if let Some((other, times)) = &c.peg {
        return exchange(other, y).map(|r| r * times);
    }
    let first = c.rate.first()?;
    if y < first.0 {
        return (first.0 - y <= 4.0).then_some(first.1);
    }
    let i = c.rate.iter().rposition(|(at, _)| y >= *at)?;
    let (y0, v0) = c.rate[i];
    // geometric between the known years
    Some(
        c.rate
            .get(i + 1)
            .map_or(v0, |(y1, v1)| v0 * pow(v1 / v0, (y - y0) / (y1 - y0))),
    )
}

/// What someone may earn a year on their own account before they must register.
pub fn informal_limit(y: f64, cc: &str) -> f64 {
    let spain = round(of_year(&tables().minimum, y) * 14.0);
    match cc {
        "ES" => spain,
        "PL" if y < 2018.0 => 0.0,
        "PL" => {
            let minimum = [
                (2018.0, 2_100.0),
                (2019.0, 2_250.0),
                (2020.0, 2_600.0),
                (2021.0, 2_800.0),
                (2022.0, 3_010.0),
                (2023.0, 3_545.0),
                (2024.0, 4_271.0),
                (2025.0, 4_666.0),
            ];
            let w = minimum
                .iter()
                .rev()
                .find(|(at, _)| y >= *at)
                .map_or(2_100.0, |x| x.1);
            let part = if y >= 2024.0 { 0.75 } else { 0.5 };
            round((w * part * 12.0) / exchange("PL", y).unwrap_or(4.3))
        }
        "GB" if y < 2017.0 => 0.0,
        "GB" => round(1_000.0 / exchange("GB", y).unwrap_or(0.86)),
        _ => round(spain * (pay_index(cc, y) / pay_index("ES", y))),
    }
}

/// Income without a company: near the limit you're warned, above it you should have registered.
pub fn informal_income(s: &mut GameState, client: String, amount: f64) {
    if s.company.is_some() {
        return;
    }
    let y = s.year();
    let cc = s.home_country();
    let f = &mut s.informal;
    if *f.yr != y {
        f.yr = Num(y);
        f.inc = Num(0.0);
        f.by = Map::new();
    }
    let (limit, before) = (informal_limit(y, cc), *f.inc);
    *f.inc += amount;
    **f.by.entry(client).or_default() += amount;
    let now = *f.inc;
    if now > limit {
        *f.untaxed += now - limit.max(before);
    }
    let both = [("v0", euros(now).into()), ("v1", euros(limit).into())];
    let near = limit * 0.75;
    if before <= near && now > near && now <= limit {
        feed(
            s,
            "",
            msg("Nearly a habitual freelancer", &[]),
            msg(
                "You've invoiced {{v0}} unregistered this year. Above {{v1}} (the yearly minimum wage) the law says you must register as self-employed.",
                &both,
            ),
            None,
            None,
        );
    } else if before <= limit && now > limit {
        feed(
            s,
            "bad",
            msg("You should be registered now", &[]),
            msg(
                "{{v0}} this year is over the {{v1}} limit. Every month unregistered builds up social security you owe. Register in Company. Coming forward costs a 10% surcharge; getting caught costs far more.",
                &both,
            ),
            None,
            None,
        );
    }
}

pub fn log(s: &mut GameState, cat: &str, amount: f64, note: String, kind: &str) {
    s.ledger.push(Tx {
        day: s.day,
        cat: cat.to_owned(),
        amt: Num(amount),
        note,
        kind: kind.to_owned(),
    });
    if s.ledger.len() > LEDGER {
        s.ledger.remove(0);
    }
}

/// What a client paid for work, credited to the subsidiary that did it.
pub fn earn_from(
    s: &mut GameState,
    cat: &str,
    amount: f64,
    note: &str,
    sub: Option<&str>,
    client: &str,
) {
    let day = *s.day;
    let own = |x: &&mut Sub| Some(x.id.as_str()) == sub && x.kind.as_deref() == Some("outsourcing");
    let sub = s.subs.iter_mut().flatten().find(own);
    if let Some(x) = sub.filter(|_| amount > 0.0) {
        let log = x.rev_log.get_or_insert_default();
        log.push(SubRevLog {
            d: s.day,
            amt: Num(amount),
            client: (!client.is_empty()).then(|| client.to_owned()),
        });
        if *log[0].d < day - 730.0 {
            log.retain(|e| *e.d >= day - 730.0);
        }
        let year = log.iter().filter(|e| *e.d > day - 365.0);
        x.rev = Num(year.fold(0.0, |a, e| a + *e.amt));
        x.earned_rev = Some(Num(x.earned_rev.map_or(0.0, |v| v.0) + amount));
        if let Some(a) = &mut x.acct {
            **a += amount;
        }
    }
    earn(s, cat, amount, note);
}
/// Income from products or clients.
pub fn earn(s: &mut GameState, cat: &str, amount: f64, note: &str) {
    if amount <= 0.0 {
        return;
    }
    let day = s.day;
    s.first_rev_day.get_or_insert(day);
    if s.company.is_none() {
        let from = |start: &str, who: &str| {
            let name = cat.strip_prefix(start)?.split('|').next()?;
            Some(format!("{who}:{name}"))
        };
        let client = from("Licence sales|", "online").or_else(|| from("Sponsorships|", "sponsor"));
        if let Some(client) = client {
            informal_income(s, client, amount);
        }
    }
    if s.company.is_none() && cat.starts_with("Client work") {
        // no business yet: clients pay into your own account
        let what = if note.is_empty() {
            cat.split('|').nth(1).unwrap_or_default()
        } else {
            note
        };
        personal(s, amount, what.to_owned());
        let note = format!("{note} · to your personal account");
        log(s, cat, amount, note, "fin");
        return;
    }
    *s.cash += amount;
    log(s, cat, amount, note.to_owned(), "");
    **s.books.rev.entry(cat.to_owned()).or_default() += amount;
}

/// Money that isn't income or a cost: loans, investment, dividends.
pub fn financing(s: &mut GameState, cat: &str, amount: f64, note: String) {
    *s.cash += amount;
    *s.books.fin += amount;
    log(s, cat, amount, note, "fin");
}
pub fn spend(s: &mut GameState, cat: &str, amount: f64, note: String, asset: bool) {
    if amount <= 0.0 {
        return;
    }
    *s.cash -= amount;
    log(s, cat, -amount, note, if asset { "capex" } else { "" });
    if !asset {
        **s.books.exp.entry(cat.to_owned()).or_default() += amount;
        return;
    }
    *s.books.capex += amount;
    let by = s.books.capex_by.get_or_insert_with(Map::new);
    **by.entry(cat.to_owned()).or_default() += amount;
    s.assets.push(GameStateAsset {
        cost: Num(amount),
        day: s.day,
        life: Num(ASSET_LIFE),
    });
}

/// Moves the company's reputation, between 0 and 100, and keeps why; the same reason adds up for a month.
pub fn reputation(s: &mut GameState, d: f64, why: String) {
    if d == 0.0 {
        return;
    }
    let before = *s.rep;
    s.rep = Num((before + d).clamp(0.0, 100.0));
    let real = *s.rep - before;
    let day = *s.day;
    if let Some(e) = s
        .rep_log
        .iter_mut()
        .find(|e| e.why == why && day - *e.day < 30.0)
    {
        *e.d += real;
        return;
    }
    s.rep_log.push(GameStateRepLog {
        day: s.day,
        d: Num(real),
        why,
    });
    if s.rep_log.len() > REPUTATION_LOG {
        s.rep_log.remove(0);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exchange_rates_keep_the_years_of_their_crises() {
        let known = [
            ("RO", 1997.0, 0.813), // devaluations, not a line across them
            ("RO", 1998.0, 0.995),
            ("TR", 1998.0, 0.292),
            ("RU", 1997.0, 6.56),
            ("UA", 1998.0, 2.75),
            ("ES", 1998.0, 166.386), // pesetas until 2002
            ("SN", 2010.0, 655.957),
        ];
        for (cc, y, rate) in known {
            let now = exchange(cc, y).expect(cc);
            assert!((now / rate - 1.0).abs() < 0.01, "{cc} {y}: {now}");
        }
        assert!(exchange("ES", 2002.0).is_none() && exchange("HR", 2023.0).is_none());
        let of = |cc: &str, y: f64| exchange(cc, y).expect(cc);
        assert!((of("AE", 2024.0) - 3.6725 * of("US", 2024.0)).abs() < 1e-6);
        let middle = (of("JP", 2010.0) * of("JP", 2012.0)).sqrt();
        assert!((of("JP", 2011.0) - middle).abs() < 1e-6);
    }
}
