//! Your homes, your car, and moving abroad.
use serde::{Deserialize, Serialize};

use crate::actions::Reply;
use crate::banks::{lender_country, new_lender};
use crate::dayjob::personal;
use crate::desks;
use crate::feed::{Value, feed, msg};
use crate::hiring::covers;
use crate::homes;
use crate::js::{Date, euros, fixed, pow, round};
use crate::json::Num;
use crate::leases::free;
use crate::living::pay_index;
use crate::office_advice::annuity;
use crate::permits::{free_to_settle, in_eea, today};
use crate::personal::net_sale;
use crate::premises::{Owed, agent_fee, also, early, prepay};
use crate::property::{early_rate, home_kind, label, mortgage_rate, rooms_of};
use crate::settings::office_name;
use crate::state::{
    FeedMessage, GameState, GameStateCar, GameStateHome, GameStateHomeLoan, HomeListing, Permit,
    Property, PropertyLoan,
};
use crate::tables::{BuyRule, HOME_CITY, Stay, tables};

/// What a bank lends on your home and on one you let, taxes when buying, and the most a payment can take of your income.
const LENDS: f64 = 0.8;
const LENDS_LET: f64 = 0.7;
const BUYING: f64 = 0.1;
const EFFORT: f64 = 0.35;

fn say(key: &str) -> Reply {
    Some(msg(key, &[]))
}
fn or_empty(m: Option<FeedMessage>) -> Value {
    m.map_or_else(|| "".into(), Value::from)
}
fn city_name(id: &str) -> &'static str {
    &crate::offices::city(id).l
}
fn country(id: &str) -> &'static str {
    tables().city_country(id)
}
/// "Mar 2004"
fn month_of(s: &GameState, day: f64) -> String {
    let names = [
        "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sept", "Oct", "Nov", "Dec",
    ];
    Date::new(&s.start, day).map_or_else(String::new, |d| {
        let (y, m, _) = d.parts();
        format!("{} {y}", names[(m as usize).clamp(1, 12) - 1])
    })
}

/// What someone under 18 can't do yet.
pub fn too_young(s: &GameState, what: &str, cc: &str) -> Reply {
    let need = if what == "director" && cc == "GB" {
        16.0
    } else {
        18.0
    };
    if s.age0.map_or(17.0, |a| a.0) + *s.day / 365.25 >= need {
        return None;
    }
    say(match what {
        "lease" => "You're under 18: you can't sign a lease or buy a home on your own yet.",
        "car" => "You're under 18: you can't get a driving licence yet.",
        "loan" => "You're under 18: banks don't lend to minors.",
        _ => {
            "You're under 18: you can't be a company's director yet. You can register as a sole trader with your parents' consent."
        }
    })
}
pub fn no_credit(s: &GameState) -> Reply {
    let d = s.pdebt.as_ref().filter(|d| *d.step >= 1.0)?;
    say(if d.plan.is_some() {
        "You're in a personal insolvency plan: no bank will lend to you until it's finished."
    } else {
        "You're on the debtors' list: no bank will lend to you until your overdraft is paid."
    })
}

/// A mortgage for a home, and why the bank says no.
#[derive(Serialize)]
pub struct Mortgage {
    pub price: f64,
    pub loan: f64,
    pub rate: f64,
    pub pay: f64,
    pub upfront: f64,
    down: f64,
}
impl Mortgage {
    pub fn new(s: &GameState, kind: &str, years: f64, down: f64, f: f64, let_out: bool) -> Self {
        let lends = if let_out { LENDS_LET } else { LENDS };
        let down = down.min(1.0).max(1.0 - lends);
        let price = round((homes::price(s, kind) * f) / 500.0) * 500.0;
        let loan = round(price * (1.0 - down));
        let rate = mortgage_rate(s) + if let_out { 0.003 } else { 0.0 };
        let pay = if loan > 0.0 {
            round(annuity(loan, rate, years * 12.0))
        } else {
            0.0
        };
        Self {
            price,
            loan,
            rate,
            pay,
            upfront: round(price * down + price * BUYING),
            down,
        }
    }
}
fn mortgages(s: &GameState) -> f64 {
    let lets = s.props.iter().flatten().filter_map(|p| p.loan.as_ref());
    lets.fold(0.0, |a, l| a + *l.pay)
}
fn rents(s: &GameState) -> f64 {
    let all = s.props.iter().flatten().filter_map(|p| p.tenant.as_ref());
    all.fold(0.0, |a, t| a + *t.rent)
}
/// Why the bank won't lend for a home to live in, with these payments.
fn too_much(s: &GameState, pay: f64) -> Reply {
    let most = s.income() * EFFORT;
    (pay > most).then(|| {
        msg(
            "The bank wants the payment under 35% of your income: {{v0}} vs {{v1}}.",
            &[("v0", euros(pay).into()), ("v1", euros(round(most)).into())],
        )
    })
}
/// Why it won't let you keep the home you own when you move, with these new payments.
pub fn cant_keep(s: &GameState, pay: f64) -> Reply {
    let own = s.home.loan.as_ref().map_or(0.0, |l| *l.pay);
    let paying = pay + own + mortgages(s);
    let cap = (s.income() + 0.7 * (s.home_rent() + rents(s))) * EFFORT;
    (paying > cap).then(|| {
        msg(
            "Keeping it, the bank counts both mortgages: {{v0}} a month vs {{v1}} allowed (35% of income plus 70% of rents).",
            &[
                ("v0", euros(paying).into()),
                ("v1", euros(round(cap)).into()),
            ],
        )
    })
}
/// Why it won't lend for a home to let, at a rent.
fn too_much_let(s: &GameState, m: &Mortgage, rent: f64) -> Reply {
    let own = s.home.loan.as_ref().map_or(0.0, |l| *l.pay);
    let paying = own + mortgages(s) + m.pay;
    let cap = (s.income() + 0.7 * (rents(s) + rent)) * EFFORT;
    (m.loan != 0.0 && paying > cap).then(|| {
        msg(
            "The bank wants all your mortgages under 35% of income plus 70% of rents: {{v0}} vs {{v1}} a month.",
            &[
                ("v0", euros(paying).into()),
                ("v1", euros(round(cap)).into()),
            ],
        )
    })
}
/// Buying a home: its mortgage, all the money you need on the day, and why the bank says no.
#[derive(Serialize)]
pub struct Deal {
    #[serde(flatten)]
    pub m: Mortgage,
    pub need: f64,
    why: Option<FeedMessage>,
}
/// How it's paid: years of mortgage, the part you put down, and the home's price against the usual.
pub type Paid = (f64, f64, f64);
/// To live in; staying where you rent needs no movers.
pub fn deal(s: &GameState, kind: &str, at: &str, (years, down, f): Paid, stay: bool) -> Deal {
    let m = Mortgage::new(s, kind, years, down, f, false);
    let tax = round(m.price * rules(s, at, kind, true).tax);
    Deal {
        need: m.upfront + tax + if stay { 0.0 } else { movers(s) },
        why: too_much(s, m.pay),
        m,
    }
}
/// To let, at a rent.
pub fn deal_to_let(s: &GameState, kind: &str, at: &str, (years, down, f): Paid, rent: f64) -> Deal {
    let m = Mortgage::new(s, kind, years, down, f, true);
    let tax = round(m.price * rules(s, at, kind, false).tax);
    Deal {
        need: m.upfront + tax,
        why: too_much_let(s, &m, rent),
        m,
    }
}
/// The rules for a buyer from abroad.
pub struct Rules {
    pub ban: Option<&'static str>,
    pub permit: Option<&'static BuyRule>,
    /// you hold the permit it asks for, or wait for it
    pub held: bool,
    pub pending: bool,
    pub tax: f64,
}
/// The rules in force in a city today.
pub fn rules_now(s: &GameState, at: &str) -> Vec<&'static BuyRule> {
    let d = today(s);
    let all = tables().buy_rules.get(country(at));
    let all = all.map_or(&[][..], Vec::as_slice).iter();
    let now = |r: &&BuyRule| {
        r.from.is_none_or(|f| d >= f)
            && r.to.is_none_or(|t| d < t)
            && r.city.as_ref().is_none_or(|c| c == at)
    };
    all.filter(now).collect()
}
pub fn citizenship(s: &GameState) -> &str {
    s.founder().map_or("ES", |i| &s.people[i].cc)
}
pub fn rules(s: &GameState, at: &str, kind: &str, live: bool) -> Rules {
    let (cc, d, me) = (country(at), today(s), citizenship(s));
    let resident = s.home_country() == cc || (live && may_live(s, cc));
    let mine = |r: &&'static BuyRule| {
        me != cc
            && !r.exempt.iter().any(|c| c == me)
            && (r.what != "house" || kind == "house")
            && match r.who.as_str() {
                "nonres" => !resident,
                "nonEea" => !(in_eea(s, me, d) && in_eea(s, cc, d)),
                _ => true,
            }
    };
    let all: Vec<&'static BuyRule> = rules_now(s, at).into_iter().filter(mine).collect();
    let first = |effect: &str| all.iter().copied().find(|r| r.effect == effect);
    let held = s.buy_permits.as_ref().and_then(|p| p.get(cc));
    let held = held.map_or(-1.0, |d| d.0) >= *s.day;
    let waits = |p: &Permit| p.kind == "prop" && p.dest == cc;
    let taxes = all.iter().filter(|r| r.effect == "tax");
    Rules {
        ban: first("ban").map(|r| r.name.as_str()),
        permit: first("permit").filter(|_| !held),
        held: held && first("permit").is_some(),
        pending: s.permits.iter().flatten().any(waits),
        tax: taxes.fold(0.0, |a, r| a + r.rate),
    }
}
impl Rules {
    pub fn blocked(&self, at: &str) -> Reply {
        let place = ("country", tables().country_name(country(at)).into());
        if let Some(why) = self.ban {
            return Some(msg(
                "Foreigners can't buy this in {{country}}: {{why}}.",
                &[place, ("why", why.into())],
            ));
        }
        let permit = self.permit?.permit.as_ref()?;
        Some(if self.pending {
            msg(
                "Your permit to buy in {{country}} hasn't come through yet.",
                &[place],
            )
        } else {
            msg(
                "You need a permit to buy in {{country}} ({{permit}}): apply in Countries → {{country}} → Buying property.",
                &[place, ("permit", permit.name.as_str().into())],
            )
        })
    }
}

pub fn may_live(s: &GameState, cc: &str) -> bool {
    let held = s.residence.as_ref().is_some_and(|r| r.contains_key(cc));
    held || free_to_settle(s, citizenship(s), cc)
}
/// Why you can't move to a country.
pub fn move_blocked(s: &GameState, to: &str) -> Reply {
    if to == s.home_country() {
        return None;
    }
    let place = || ("country", Value::from(tables().country_name(to)));
    if let Some(e) = &s.employment {
        let there = country(e.city.as_deref().unwrap_or_else(|| s.home_city())) == to;
        let company = ("company", e.client.as_str().into());
        // an office job doesn't cross borders
        if e.remote != Some(true) && !there {
            return Some(msg(
                "You work on site at {{company}}: quit the job first (Work → Quit the job), or find a remote one, before moving to {{country}}.",
                &[company, place()],
            ));
        }
        let y = s.year();
        let some = || tables().providers.iter().any(|p| covers(p, to, y));
        if e.remote == Some(true) && !there && !some() {
            return Some(msg(
                "{{company}} can't employ you in {{country}}: no employer-of-record service covers it yet. Quit the job first (Work → Quit the job).",
                &[company, place()],
            ));
        }
    }
    if may_live(s, to) {
        return None;
    }
    let waits = |p: &Permit| p.kind == "stay" && p.dest == to;
    Some(if s.permits.iter().flatten().any(waits) {
        msg(
            "Your residence permit for {{country}} hasn't come through yet.",
            &[place()],
        )
    } else {
        msg(
            "You need a residence permit to live in {{country}}: apply in Countries → {{country}} → Moving there.",
            &[place()],
        )
    })
}
/// The office you go to after a move, or home if there's none near.
pub fn after_move(s: &mut GameState) -> Reply {
    let me = s.founder()?;
    if s.offices.is_empty() {
        return None;
    }
    let near = s.offices.iter().find(|o| o.city == s.home_city());
    let remote = s.people[me].mode.as_deref() == Some("remote");
    let away = |s: &mut GameState, body: FeedMessage| {
        s.people[me].mode = Some("remote".into());
        s.me_auto_remote = Some(true);
        let head = msg("You work remotely now", &[]);
        feed(s, "", head, body, None, None);
        None
    };
    let Some(o) = near else {
        if remote {
            return None;
        }
        let l = ("l", city_name(s.home_city()).into());
        let body = "There's no office of yours in {{l}}, so you work from home.";
        return away(s, msg(body, &[l]));
    };
    let name = ("name", Value::from(office_name(o)));
    let id = o.id.clone();
    let p = &s.people[me];
    let need = desks::need(p.mode.as_deref());
    // [#211] it may be full: then you work from home until a desk is free
    if p.office.as_ref() != Some(&id) && !remote && free(s, o) < need {
        s.people[me].office = Some(id);
        let body = "{{name}} has no free desk, so you work from home until one frees up.";
        return away(s, msg(body, &[name]));
    }
    s.people[me].office = Some(id.clone());
    let o = s.offices.iter().find(|o| o.id == id)?;
    if remote && s.me_auto_remote == Some(true) && free(s, o) >= 1.0 {
        s.people[me].mode = Some("onsite".into());
        s.me_auto_remote = Some(false);
        return Some(msg(" You work at {{name}} again.", &[name]));
    }
    remote.then(|| {
        msg(
            " {{name}} is close: you can work there again (your card → Manage → On-site).",
            &[name],
        )
    })
}
pub fn movers(s: &GameState) -> f64 {
    round(400.0 * pow(1.025, s.year_part() - 1998.0))
}
/// Your home joins the ones you let.
fn keep_as_let(s: &mut GameState, empty: bool) {
    let (id, day, h) = (s.uid("pr"), s.day, s.home.clone());
    let new = Property {
        id,
        osm_id: h.osm_id,
        rooms: h.rooms,
        baths: h.baths,
        type_: h.id,
        area: h.area.unwrap_or_else(|| "your old street".into()),
        f: h.f,
        fr: h.fr,
        city: h.city,
        m2: h.m2,
        value: h.value,
        paid: h.value,
        since: h.since,
        loan: h.loan.map(|l| PropertyLoan {
            bal: l.bal,
            rate: l.rate,
            pay: l.pay,
            left: l.left,
            months: l.months,
            bank: l.bank,
        }),
        vacant_since: day,
        use_: empty.then(|| "empty".into()),
        ..Property::default()
    };
    s.props.get_or_insert_default().push(new);
}
/// What selling your home leaves, after the agency, the notary and the mortgage.
pub fn home_sale(s: &GameState) -> f64 {
    if !s.home.own {
        return 0.0;
    }
    let owed = s.home.loan.as_ref().map_or(0.0, |l| *l.bal);
    round(*s.home.value * 0.97 - owed)
}
fn listed(s: &GameState, id: Option<&str>) -> Option<HomeListing> {
    let id = id.filter(|x| !x.is_empty())?;
    s.home_market.iter().flatten().find(|l| l.id == id).cloned()
}
fn off_market(s: &mut GameState, l: Option<&HomeListing>) {
    if let Some(l) = l {
        s.home_market
            .get_or_insert_default()
            .retain(|x| x.id != l.id);
    }
}

#[derive(Clone, Deserialize)]
pub struct Move {
    id: String,
    buy: bool,
    years: Option<f64>,
    down: Option<f64>,
    keep: Option<bool>,
    lid: Option<String>,
    empty: Option<bool>,
}
/// The agency's fee for a listing you just took.
fn with_agent(s: &mut GameState, l: Option<HomeListing>, done: Reply) -> Reply {
    let gone = |l: &HomeListing| !s.home_market.iter().flatten().any(|x| x.id == l.id);
    let Some(l) = l.filter(gone) else {
        return done;
    };
    let value = if l.sale {
        homes::price(s, &l.type_) * *l.f
    } else {
        s.rent_of(&l.type_) * *l.fr
    };
    let fee = agent_fee(s, "home", &l.city, l.via.as_deref(), l.sale, value);
    also(done, fee)
}
pub fn move_home(s: &mut GameState, m: Move) -> Reply {
    if m.id != "parents"
        && let Some(why) = too_young(s, "lease", "")
    {
        return Some(why);
    }
    let l = listed(s, m.lid.as_deref());
    let done = moving(s, m, l.as_ref());
    with_agent(s, l, done)
}
/// Where the new home is.
fn place(s: &GameState, id: &str, parents: bool, l: Option<&HomeListing>) -> GameStateHome {
    let town = s.hometown.as_deref().unwrap_or(HOME_CITY);
    let h = &s.home;
    match l {
        Some(l) => GameStateHome {
            city: Some(l.city.clone()),
            area: Some(l.area.clone()),
            m2: Some(l.m2),
            rooms: l.rooms,
            baths: l.baths,
            cond: Some(l.cond),
            f: Some(l.f),
            fr: Some(l.fr),
            ..GameStateHome::default()
        },
        None if parents => GameStateHome {
            city: (town != HOME_CITY).then(|| town.into()),
            ..GameStateHome::default()
        },
        None if id == h.id => GameStateHome {
            city: h.city.clone(),
            area: h.area.clone(),
            m2: h.m2,
            rooms: h.rooms,
            baths: h.baths,
            cond: h.cond,
            f: h.f,
            fr: h.fr,
            ..GameStateHome::default()
        },
        // [#211] a home found without a listing is in the city you live in
        None => GameStateHome {
            city: h.city.clone(),
            ..GameStateHome::default()
        },
    }
}
fn moving(s: &mut GameState, m: Move, l: Option<&HomeListing>) -> Reply {
    if l.is_none() && m.lid.as_ref().is_some_and(|x| !x.is_empty()) {
        return say("That listing is gone.");
    }
    if let Some(l) = l.filter(|l| l.sale != m.buy) {
        return say(if l.sale {
            "That one is for sale, not to rent."
        } else {
            "That one is to rent, not for sale."
        });
    }
    let id = l.map_or(&m.id, |l| &l.type_).clone();
    let home = tables().homes.get(&id)?;
    if l.is_none() && id == s.home.id && m.buy == s.home.own {
        return say("You already live there.");
    }
    if let Some(why) = l.and_then(|l| move_blocked(s, country(&l.city))) {
        return Some(why);
    }
    // [#159] an on-site job means the office every day
    let job = s.employment.as_ref().filter(|e| e.remote != Some(true));
    let at_work = job.map(|e| e.city.as_deref().unwrap_or_else(|| s.home_city()));
    if let (Some(l), Some(e), Some(at)) = (l, job, at_work)
        && l.city != at
    {
        return Some(msg(
            "Your job at {{client}} is on site in {{city}}: you'd have to get there from {{to}} every day. Leave the job first (Career → Jobs for you), or take a remote one, then move.",
            &[
                ("client", e.client.as_str().into()),
                ("city", city_name(at).into()),
                ("to", city_name(&l.city).into()),
            ],
        ));
    }
    let town = s.hometown.as_deref().unwrap_or(HOME_CITY);
    if let (true, Some(e), Some(at)) = (home.parents, job, at_work)
        && at != town
    {
        return Some(msg(
            "Your parents live in {{town}}, and your job at {{client}} is on site in {{city}}. Leave the job first, or take a remote one, then move back.",
            &[
                ("town", city_name(town).into()),
                ("client", e.client.as_str().into()),
                ("city", city_name(at).into()),
            ],
        ));
    }
    let new = GameStateHome {
        id,
        since: s.day,
        ..place(s, &home.id, home.parents, l)
    };
    // the place you live in: no move, no movers
    let stay = l.is_none() && new.id == s.home.id;
    if m.buy {
        return buy_home(s, &m, l, new, stay);
    }
    let mv = if home.parents || stay { 0.0 } else { movers(s) };
    let fr = new.fr.map_or(1.0, |f| f.0);
    let rent = round((s.rent_of(&new.id) * fr) / 5.0) * 5.0;
    let cost = rent + mv;
    let empty = m.empty == Some(true);
    let keep = m.keep == Some(true) && s.home.own;
    let sale = if keep { 0.0 } else { home_sale(s) };
    // a free move (back to your parents) needs no money
    if cost > 0.0 && *s.savings + sale < cost {
        return Some(msg(
            "Moving costs {{v0}} (agency fee and movers). Your account has {{v1}}.",
            &[("v0", euros(cost).into()), ("v1", euros(*s.savings).into())],
        ));
    }
    let into = |key: &str, last: Option<Value>| {
        let area = l.map(|l| msg(" in {{area}}", &[("area", l.area.as_str().into())]));
        let mut v = vec![
            ("v0", home.l.to_lowercase().into()),
            ("v1", or_empty(area)),
            ("v2", euros(rent).into()),
        ];
        v.extend(last.map(|x| ("v3", x)));
        msg(key, &v)
    };
    let done = if keep {
        keep_as_let(s, empty);
        *s.savings -= cost;
        s.home = new;
        match (home.parents, empty) {
            (true, true) => msg(
                "Back to your old room. Your home stays empty on Properties: you keep paying its mortgage and costs.",
                &[],
            ),
            (true, false) => msg(
                "Back to your old room. Your home is now on Properties, looking for a tenant.",
                &[],
            ),
            _ => into(
                "You moved into a {{v0}}{{v1}}. Rent {{v2}}/month. Your old home is now on Properties, looking for a tenant.",
                None,
            ),
        }
    } else {
        *s.savings += sale;
        *s.savings -= cost;
        s.home = new;
        let sold = |key: &str| (sale != 0.0).then(|| msg(key, &[("v0", euros(sale).into())]));
        if home.parents {
            sold("Back to your old room. Your home sold for {{v0}} after the mortgage.")
                .unwrap_or_else(|| {
                    msg(
                        "Back to your old room. Your parents are delighted. Mostly.",
                        &[],
                    )
                })
        } else {
            let more = sold(" Your old home sold for {{v0}} after the mortgage.");
            into(
                "You moved into a {{v0}}{{v1}}. Rent {{v2}}/month.{{v3}}",
                Some(or_empty(more)),
            )
        }
    };
    off_market(s, l);
    let work = after_move(s);
    also(Some(done), work)
}
fn buy_home(
    s: &mut GameState,
    m: &Move,
    l: Option<&HomeListing>,
    mut new: GameStateHome,
    stay: bool,
) -> Reply {
    let home = tables().homes.get(&new.id)?;
    if !home.buy {
        return say("You can't buy a room.");
    }
    let mv = if stay { 0.0 } else { movers(s) };
    let years = m.years.unwrap_or(30.0);
    let down = m.down.unwrap_or(1.0 - LENDS);
    let f = new.f.map_or(1.0, |f| f.0);
    let deal = Mortgage::new(s, &new.id, years, down, f, false);
    let at = l.map_or_else(|| s.home_city(), |l| l.city.as_str());
    let law = rules(s, at, &new.id, true);
    if let Some(why) = law.blocked(at) {
        return Some(why);
    }
    let tax = round(deal.price * law.tax);
    if deal.loan > 0.0
        && let Some(why) = no_credit(s)
    {
        return Some(why);
    }
    let keep = m.keep == Some(true) && s.home.own && !stay;
    let sale = if keep { 0.0 } else { home_sale(s) };
    let refused = too_much(s, deal.pay);
    let refused = refused.or_else(|| cant_keep(s, deal.pay).filter(|_| keep));
    if refused.is_some() {
        return refused;
    }
    let part = || ("v1", Value::from(round(deal.down * 100.0)));
    let need = deal.upfront + mv + tax;
    if *s.savings + sale < need {
        let more = (sale != 0.0).then(|| {
            let v = [("v0", euros(sale).into())];
            msg(" plus {{v0}} from selling your home", &v)
        });
        return Some(msg(
            "You need {{v0}}: {{v1}}% down plus ≈10% taxes and notary, and the move. You have {{v2}}{{v3}}.",
            &[
                ("v0", euros(need).into()),
                part(),
                ("v2", euros(*s.savings).into()),
                ("v3", or_empty(more)),
            ],
        ));
    }
    if keep {
        keep_as_let(s, false);
    } else {
        *s.savings += sale;
    }
    *s.savings -= deal.upfront + mv;
    if tax != 0.0 {
        personal(s, -tax, "Foreign buyer tax".into());
    }
    let months = Num(years * 12.0);
    let cc = country(new.city.as_deref().unwrap_or(HOME_CITY));
    new.own = true;
    new.value = Num(deal.price);
    new.loan = (deal.loan > 0.0).then(|| GameStateHomeLoan {
        bal: Num(deal.loan),
        rate: Num(deal.rate),
        pay: Num(deal.pay),
        left: months,
        months,
        bank: Some(new_lender(s, cc)),
    });
    s.home = new;
    let head = msg(
        "You bought a {{v0}}",
        &[("v0", home.l.to_lowercase().into())],
    );
    let price = ("v0", euros(deal.price).into());
    let body = if deal.loan == 0.0 {
        msg("{{v0}}, paid in cash. No mortgage.", &[price])
    } else {
        msg(
            "{{v0}}: {{v1}}% down, and a {{v2}} mortgage at {{v3}}% over {{years}} years: {{v5}} a month.",
            &[
                price,
                part(),
                ("v2", euros(deal.loan).into()),
                ("v3", fixed(deal.rate * 100.0, 1).into()),
                ("years", years.into()),
                ("v5", euros(deal.pay).into()),
            ],
        )
    };
    feed(s, "good", head, body, None, None);
    let pay = ("v0", Value::from(euros(deal.pay)));
    let loan = deal.loan != 0.0;
    if stay {
        let how = if loan {
            msg(" Mortgage {{v0}}/month.", &[pay])
        } else {
            msg(" Paid in full.", &[])
        };
        return Some(msg(
            "You bought the place you were renting.{{v0}}",
            &[("v0", how.into())],
        ));
    }
    let done = if loan {
        msg("Welcome home. Mortgage {{v0}}/month.", &[pay])
    } else {
        msg("Welcome home. Paid in full.", &[])
    };
    off_market(s, l);
    let work = after_move(s);
    also(Some(done), work)
}

#[derive(Clone, Deserialize)]
pub struct BuyToLet {
    #[serde(rename = "type")]
    kind: String,
    years: Option<f64>,
    down: Option<f64>,
    lid: Option<String>,
    #[serde(rename = "use")]
    how: Option<String>,
}
pub fn buy_to_let(s: &mut GameState, b: BuyToLet) -> Reply {
    if let Some(why) = too_young(s, "lease", "") {
        return Some(why);
    }
    let l = listed(s, b.lid.as_deref());
    let done = buy_let(s, b, l.as_ref());
    with_agent(s, l, done)
}
fn buy_let(s: &mut GameState, b: BuyToLet, l: Option<&HomeListing>) -> Reply {
    if l.is_none() && b.lid.as_ref().is_some_and(|x| !x.is_empty()) {
        return say("That listing is gone.");
    }
    if l.is_some_and(|l| !l.sale) {
        return say("That one is to rent, not for sale.");
    }
    let kind = l.map_or(b.kind, |l| l.type_.clone());
    let Some(home) = tables().homes.get(&kind).filter(|h| h.buy) else {
        return say("You can't buy that.");
    };
    let years = b.years.unwrap_or(25.0);
    let down = b.down.unwrap_or(1.0 - LENDS_LET);
    let (f, fr) = l.map_or((1.0, 1.0), |l| (*l.f, *l.fr));
    let m = Mortgage::new(s, &kind, years, down, f, true);
    let at = l.map_or_else(|| s.home_city(), |l| l.city.as_str());
    let law = rules(s, at, &kind, false);
    if let Some(why) = law.blocked(at) {
        return Some(why);
    }
    let tax = round(m.price * law.tax);
    if m.loan > 0.0
        && let Some(why) = no_credit(s)
    {
        return Some(why);
    }
    let refused = too_much_let(s, &m, s.rent_of(&kind) * fr);
    if refused.is_some() {
        return refused;
    }
    if *s.savings < m.upfront + tax {
        return Some(msg(
            "You need {{v0}}: {{v1}}% down plus ≈10% taxes and notary. You have {{v2}}.",
            &[
                ("v0", euros(m.upfront + tax).into()),
                ("v1", round(m.down * 100.0).into()),
                ("v2", euros(*s.savings).into()),
            ],
        ));
    }
    if tax != 0.0 {
        personal(s, -tax, "Foreign buyer tax".into());
    }
    let (rooms, baths) = rooms_of(&kind, l.map_or(home.m2, |l| *l.m2));
    let how = b.how.unwrap_or_else(|| "let".into());
    let to_let = how == "let";
    let months = Num(years * 12.0);
    let id = s.uid("pr");
    let cc = country(l.map_or(HOME_CITY, |l| &l.city));
    let p = Property {
        id,
        osm_id: l.and_then(|l| l.osm_id.clone()),
        rooms: Some(Num(rooms)),
        baths: Some(Num(baths)),
        type_: kind,
        area: l.map_or_else(|| "the city".into(), |l| l.area.clone()),
        city: l.map(|l| l.city.clone()),
        m2: l.map(|l| l.m2),
        f: l.map(|l| l.f),
        fr: l.map(|l| l.fr),
        cond: l.map(|l| l.cond),
        use_: Some(how),
        value: Num(m.price),
        paid: Num(m.price),
        since: s.day,
        loan: (m.loan != 0.0).then(|| PropertyLoan {
            bal: Num(m.loan),
            rate: Num(m.rate),
            pay: Num(m.pay),
            left: months,
            months,
            bank: Some(new_lender(s, cc)),
        }),
        vacant_since: s.day,
        ..Property::default()
    };
    let more = if m.loan == 0.0 {
        String::new()
    } else {
        format!(" ({} mortgage)", euros(m.loan))
    };
    let note = format!("Bought {}{more}", label(&p));
    s.props.get_or_insert_default().push(p);
    off_market(s, l);
    personal(s, -m.upfront, note);
    say(if to_let {
        "It's yours. Finding a tenant usually takes a few weeks."
    } else {
        "It's yours. Let it, move in, or keep it empty: Personal → Homes."
    })
}

fn let_home(s: &GameState, id: &str) -> Option<usize> {
    s.props.as_ref()?.iter().position(|p| p.id == id)
}
fn home_at(s: &mut GameState, i: usize) -> &mut Property {
    &mut s.props.get_or_insert_default()[i]
}
pub fn move_into(s: &mut GameState, id: &str) -> Reply {
    let at = let_home(s, id)?;
    let p = home_at(s, at).clone();
    if let Some(t) = &p.tenant {
        let until = month_of(s, *t.out.unwrap_or(t.until));
        return Some(msg(
            "There's a tenant until {{v0}}. Stop letting it and move in once they've left.",
            &[("v0", until.into())],
        ));
    }
    let abroad = p.city.as_deref().filter(|c| !c.is_empty());
    if let Some(why) = abroad.and_then(|c| move_blocked(s, country(c))) {
        return Some(why);
    }
    // [#120] one move a day
    if s.moved_day == Some(s.day) {
        return say("You moved today. Give it a day before moving again.");
    }
    let cost = movers(s);
    if *s.savings < cost {
        return Some(msg(
            "The move costs {{v0}}. Your account has {{v1}}.",
            &[("v0", euros(cost).into()), ("v1", euros(*s.savings).into())],
        ));
    }
    if s.home.own {
        keep_as_let(s, true);
    }
    s.props.get_or_insert_default().retain(|x| x.id != p.id);
    *s.savings -= cost;
    s.moved_day = Some(s.day);
    let kind = home_kind(&p.type_).map_or_else(|| "home".into(), str::to_lowercase);
    let area = p.area.clone();
    s.home = GameStateHome {
        id: p.type_,
        osm_id: p.osm_id,
        rooms: p.rooms,
        baths: p.baths,
        own: true,
        value: p.value,
        since: s.day,
        loan: p.loan.map(|l| GameStateHomeLoan {
            bal: l.bal,
            rate: l.rate,
            pay: l.pay,
            left: l.left,
            months: l.months,
            bank: l.bank,
        }),
        city: p.city,
        area: Some(p.area),
        m2: p.m2,
        cond: p.cond,
        f: p.f,
        fr: p.fr,
        idio: p.idio,
        cyc0: p.cyc0,
    };
    let work = after_move(s);
    Some(msg(
        "You moved into your {{home}} in {{area}}.{{notice}}",
        &[
            ("home", kind.into()),
            ("area", area.into()),
            ("notice", or_empty(work)),
        ],
    ))
}
pub fn sell_let(s: &mut GameState, id: &str) -> Reply {
    let at = let_home(s, id)?;
    let p = s.props.as_mut()?.remove(at);
    let (tax, net) = net_sale(&p);
    let gross = round(*p.value * 0.97);
    let tax = (tax != 0.0).then(|| euros(tax));
    let more = tax.as_ref().map(|t| format!(" ({t} capital gains tax)"));
    let note = format!("Sold {}{}", label(&p), more.unwrap_or_default());
    personal(s, net, note);
    let repaid = p.loan.is_some().then(|| msg(", mortgage repaid", &[]));
    let gain = tax.map(|t| msg(", {{v0}} tax on the gain", &[("v0", t.into())]));
    Some(msg(
        "Sold for {{v0}} after fees{{v1}}{{v2}}: {{v3}} to you.",
        &[
            ("v0", euros(gross).into()),
            ("v1", or_empty(repaid)),
            ("v2", or_empty(gain)),
            ("v3", euros(net).into()),
        ],
    ))
}
pub fn let_out(s: &mut GameState, id: &str) -> Reply {
    let (at, day) = (let_home(s, id)?, s.day);
    let p = home_at(s, at);
    let on = p.use_.as_deref().is_none_or(|u| u == "let");
    if on && p.no_renew != Some(true) {
        return say("It's already let.");
    }
    p.use_ = Some("let".into());
    p.no_renew = Some(false);
    if p.tenant.is_some() {
        return say("The lease will be renewed.");
    }
    p.vacant_since = day;
    Some(msg(
        "Your {{v0}} is on the rental market. A tenant usually comes within a few weeks.",
        &[("v0", label(p).into())],
    ))
}
pub fn stop_letting(s: &mut GameState, id: &str) -> Reply {
    let at = let_home(s, id)?;
    let p = home_at(s, at);
    let Some(until) = p.tenant.as_ref().map(|t| *t.until) else {
        p.use_ = Some("empty".into());
        return say("Off the rental market. It stays empty: you still pay its costs.");
    };
    p.no_renew = Some(true);
    Some(msg(
        "The tenant can stay until their lease ends ({{v0}}): Spanish law doesn't let you end it early. It won't be renewed.",
        &[("v0", month_of(s, until).into())],
    ))
}
/// What a tenant takes to leave early: a month's rent for each year left, at least two.
pub fn buyout(s: &GameState, p: &Property) -> f64 {
    p.tenant.as_ref().map_or(0.0, |t| {
        *t.rent * ((*t.until - *s.day) / 365.0).ceil().max(2.0)
    })
}
pub fn end_lease(s: &mut GameState, id: &str) -> Reply {
    let (at, day) = (let_home(s, id)?, *s.day);
    let p = home_at(s, at).clone();
    if p.tenant.as_ref()?.out.is_some() {
        return say("They're already moving out.");
    }
    let cost = buyout(s, &p);
    if *s.savings < cost {
        return Some(msg(
            "The tenant wants {{v0}} to leave early; your account has {{v1}}.",
            &[("v0", euros(cost).into()), ("v1", euros(*s.savings).into())],
        ));
    }
    let p = home_at(s, at);
    p.no_renew = Some(true);
    if let Some(t) = &mut p.tenant {
        t.out = Some(Num(day + 30.0));
    }
    let note = format!("Paid the tenant to leave the {}", label(p));
    personal(s, -cost, note);
    Some(msg(
        "Agreed: you paid {{v0}} and they move out in 30 days. Then you can move in.",
        &[("v0", euros(cost).into())],
    ))
}

/// The part of an early repayment that goes in fees, under the law of the lender's country (#115).
pub fn early_fee(s: &GameState, l: &GameStateHomeLoan, home: Option<&str>) -> f64 {
    let cc = country(home.unwrap_or(HOME_CITY));
    let law = lender_country(s, l.bank.as_deref(), cc);
    let paid = *l.months - *l.left;
    early_rate(&law, s.year_part(), paid, *l.rate)
}
fn too_little(s: &GameState, part: f64, fee: f64) -> Reply {
    (*s.savings < part + fee).then(|| {
        msg(
            "You need {{v0}} in your account (including a {{v1}} fee).",
            &[("v0", euros(part + fee).into()), ("v1", euros(fee).into())],
        )
    })
}
pub fn pay_mortgage(s: &mut GameState, amount: Option<f64>, mode: Option<&str>) -> Reply {
    let Some(l) = s.home.loan.clone() else {
        return say("No mortgage.");
    };
    let part = early(l.bal, amount);
    let fee = round(part * early_fee(s, &l, s.home.city.as_deref()));
    if part <= 0.0 {
        return None;
    }
    if let Some(why) = too_little(s, part, fee) {
        return Some(why);
    }
    *s.savings -= part + fee;
    let l = s.home.loan.as_mut()?;
    let owed = Owed {
        bal: &mut l.bal,
        rate: *l.rate,
        pay: &mut l.pay,
        left: &mut l.left,
    };
    let done = prepay(owed, part, fee, mode == Some("term"));
    if *l.bal <= 1.0 {
        s.home.loan = None;
    }
    Some(done)
}
pub fn pay_let_loan(s: &mut GameState, id: &str, amount: Option<f64>, mode: Option<&str>) -> Reply {
    let at = let_home(s, id)?;
    let p = home_at(s, at).clone();
    let l = p.loan.as_ref()?;
    let part = early(l.bal, amount);
    let same = GameStateHomeLoan {
        bal: l.bal,
        rate: l.rate,
        pay: l.pay,
        left: l.left,
        months: l.months,
        bank: l.bank.clone(),
    };
    let fee = round(part * early_fee(s, &same, p.city.as_deref()));
    if part <= 0.0 {
        return None;
    }
    if let Some(why) = too_little(s, part, fee) {
        return Some(why);
    }
    let note = format!("Early repayment on the mortgage on your {}", label(&p));
    personal(s, -(part + fee), note);
    let p = home_at(s, at);
    let l = p.loan.as_mut()?;
    let owed = Owed {
        bal: &mut l.bal,
        rate: *l.rate,
        pay: &mut l.pay,
        left: &mut l.left,
    };
    let done = prepay(owed, part, fee, mode != Some("pay"));
    if *l.bal <= 1.0 {
        p.loan = None;
    }
    Some(done)
}

pub fn car_worth(s: &GameState) -> f64 {
    s.car.as_ref().map_or(0.0, |c| {
        round(*c.price * pow(0.85, (*s.day - *c.day) / 365.0))
    })
}
pub fn buy_car(s: &mut GameState, id: &str) -> Reply {
    if let Some(why) = too_young(s, "car", "") {
        return Some(why);
    }
    let y = s.year();
    let c = tables()
        .cars
        .get(id)
        .filter(|c| (c.from..=c.to).contains(&y));
    let Some(c) = c else {
        return say("Not on sale this year.");
    };
    let trade = car_worth(s);
    let old = |key: &str| {
        let m = (trade != 0.0).then(|| msg(key, &[("v0", euros(trade).into())]));
        or_empty(m)
    };
    let brand = ("brand", Value::from(c.brand.as_str()));
    let name = ("name", Value::from(c.name.as_str()));
    if *s.savings + trade < c.price {
        return Some(msg(
            "{{brand}} {{name}} costs {{v2}}. You have {{v3}}{{v4}}.",
            &[
                brand,
                name,
                ("v2", euros(c.price).into()),
                ("v3", euros(*s.savings).into()),
                ("v4", old(" plus {{v0}} for your car")),
            ],
        ));
    }
    *s.savings += trade - c.price;
    s.car = Some(GameStateCar {
        id: id.into(),
        price: Num(c.price),
        day: s.day,
    });
    Some(msg(
        "You drive a {{brand}} {{name}} now.{{v2}}",
        &[brand, name, ("v2", old(" Your old car went for {{v0}}."))],
    ))
}
pub fn sell_car(s: &mut GameState) -> Reply {
    let worth = car_worth(s);
    s.car.take()?;
    *s.savings += worth;
    Some(msg(
        "Sold for {{v0}}. Back to the metro.",
        &[("v0", euros(worth).into())],
    ))
}

/// Your application is in the office's hands.
fn apply(s: &mut GameState, p: Permit) -> Reply {
    let office = if p.kind == "stay" {
        "Immigration office"
    } else {
        "Government office"
    };
    let route = ("route", Value::from(msg(&p.route_name, &[])));
    let head = msg("We've received your application: {{route}}", &[route]);
    let body = msg(
        "Your application for {{country}} is being processed. Expect a decision around {{date}}.",
        &[
            ("country", tables().country_name(&p.dest).into()),
            ("date", s.short_date(*p.ready).into()),
        ],
    );
    let done = msg(
        "Applied for the {{route}}: a decision in about {{d}} days.",
        &[
            ("route", p.route_name.as_str().into()),
            ("d", (*p.ready - *p.start).into()),
        ],
    );
    s.permits.get_or_insert_default().push(p);
    feed(s, "", head, body, None, Some(msg(office, &[])));
    Some(done)
}
fn cant_pay(s: &GameState, fee: f64) -> Reply {
    (*s.savings < fee).then(|| {
        msg(
            "The fees are {{v}}; your account has {{h}}.",
            &[("v", euros(fee).into()), ("h", euros(*s.savings).into())],
        )
    })
}
fn applicant(s: &GameState) -> Permit {
    let me = s.founder().map(|i| s.people[i].name.clone());
    Permit {
        name: me.unwrap_or_else(|| "You".into()),
        pid: Some("me".into()),
        cc: citizenship(s).into(),
        start: s.day,
        ..Permit::default()
    }
}
/// The permits to live in a country open to you today.
pub fn stays(s: &GameState, to: &str) -> Vec<Stay> {
    let (d, me) = (today(s), citizenship(s));
    let open = |r: &&Stay| {
        r.from.is_none_or(|f| d >= f)
            && r.to.is_none_or(|t| d < t)
            && r.only
                .as_ref()
                .is_none_or(|all| all.iter().any(|c| c == me))
    };
    let all = tables().residence.get(to).map_or(&[][..], Vec::as_slice);
    let mut list: Vec<Stay> = all.iter().filter(open).cloned().collect();
    if !list.iter().any(|r| r.kind != "nomad") {
        // a country without its own route: a year of a developer's pay as means
        let means = round((pay_index(to, s.year()) * 12.0) / 100.0) * 100.0;
        let mut own = tables().own_residence.clone();
        own.funds = means.max(3_000.0);
        list.insert(0, own);
    }
    list
}
/// What you can show as means: your savings, and the company's money too unless you'd work remotely.
pub fn means(s: &GameState, kind: &str) -> f64 {
    let company = if kind != "nomad" && s.company.is_some() {
        s.cash.max(0.0)
    } else {
        0.0
    };
    s.savings.max(0.0) + company
}
/// Why you can't ask for a permit to live somewhere now.
pub fn cant_apply(s: &GameState, to: &str, r: &Stay) -> Reply {
    if s.residence.as_ref().is_some_and(|x| x.contains_key(to)) {
        return say("You already hold a permit there.");
    }
    if s.permits.iter().flatten().any(|p| p.kind == "stay") {
        return say("You have an application waiting.");
    }
    if means(s, &r.kind) < r.funds {
        return Some(msg(
            "You need {{v}} to show as means.",
            &[("v", euros(r.funds).into())],
        ));
    }
    cant_pay(s, r.fee)
}
pub fn apply_residence(s: &mut GameState, to: &str, id: &str) -> Reply {
    if free_to_settle(s, citizenship(s), to) {
        return say("You don't need a permit to live there.");
    }
    let Some(r) = stays(s, to).into_iter().find(|r| r.id == id) else {
        return say("That permit isn't available.");
    };
    let why = cant_apply(s, to, &r);
    if why.is_some() {
        return why;
    }
    let days = round(s.rng().range(r.days.0, r.days.1));
    if r.fee != 0.0 {
        let note = format!("{} ({})", r.name, tables().country_name(to));
        personal(s, -r.fee, note);
    }
    let p = Permit {
        id: s.uid("rp"),
        kind: "stay".into(),
        dest: to.into(),
        route: r.id,
        route_name: r.name,
        stay: Some(r.kind),
        ready: Num(*s.day + days),
        refuse: Num(r.refuse),
        fee: Num(r.fee),
        ..applicant(s)
    };
    apply(s, p)
}
pub fn apply_to_buy(s: &mut GameState, cc: &str) -> Reply {
    let at = tables().cities.rows.iter().find(|c| c.cc == cc);
    let law = at.map(|c| rules(s, &c.id, "house", false));
    let permit = law.as_ref().and_then(|l| l.permit?.permit.as_ref());
    let Some(x) = permit else {
        return say("You don't need a permit to buy there.");
    };
    if law.is_some_and(|l| l.pending) {
        return say("You have an application waiting.");
    }
    if let Some(why) = cant_pay(s, x.fee) {
        return Some(why);
    }
    let days = round(s.rng().range(x.days.0, x.days.1));
    if x.fee != 0.0 {
        let note = format!("{} ({})", x.name, tables().country_name(cc));
        personal(s, -x.fee, note);
    }
    let p = Permit {
        id: s.uid("bp"),
        kind: "prop".into(),
        dest: cc.into(),
        route: "buy".into(),
        route_name: x.name.clone(),
        ready: Num(*s.day + days),
        refuse: Num(x.refuse),
        fee: Num(x.fee),
        ..applicant(s)
    };
    apply(s, p)
}
