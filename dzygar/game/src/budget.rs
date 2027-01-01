//! The yearly budget: proposing it, revising it each month and warning when a line runs over.
use serde::Serialize;
use serde_json::json;

use crate::accounts::{hosting_now, month_year, perks_monthly, rent};
use crate::actions::Reply;
use crate::careers::role_label;
use crate::crew::{compute_index, department, is_c_level, is_founder};
use crate::feed::{Value, feed, join, msg};
use crate::hiring::team_name;
use crate::hr::capacity;
use crate::js::{euros, round, text};
use crate::json::{Map, Num};
use crate::leavers::first_word;
use crate::living::Place;
use crate::managers::back_office_lead;
use crate::outsourcing::{employer_security, security_for, security_rate};
use crate::payreview::suggested_budget;
use crate::posting::c_level_post;
use crate::rng::fnv;
use crate::runway::{EASY_MONTHS, pace};
use crate::state::{
    Books, FeedMessage, GameState, GameStateBudget, GameStateBudgetHist, GameStateBudgetLog, Person,
};
use crate::tables::{Gear, tables};

const FIXED: [&str; 8] = [
    "Recruiting",
    "Office",
    "Equipment",
    "Infrastructure",
    "Training",
    "Legal & admin",
    "Finance",
    "Other",
];
const SECURITY: &str = "Salaries|Employer social security";

/// The line someone's pay goes to.
fn line_of(s: &GameState, p: &Person) -> String {
    match s.teams.iter().find(|t| t.members.contains(&p.id)) {
        Some(t) => format!("team:{}", t.id),
        None if is_c_level(p) => "leadership".into(),
        None => "unassigned".into(),
    }
}
fn lines(s: &GameState) -> Vec<String> {
    let mut out: Vec<String> = s.teams.iter().map(|t| format!("team:{}", t.id)).collect();
    if s.people.iter().any(is_c_level) {
        out.push("leadership".into());
    }
    let alone = |p: &Person| {
        !is_founder(p) && !is_c_level(p) && !s.teams.iter().any(|t| t.members.contains(&p.id))
    };
    if s.people.iter().any(alone) {
        out.push("unassigned".into());
    }
    out.extend(FIXED.map(String::from));
    out
}
fn is_pay(k: &str) -> bool {
    k.starts_with("team:") || k == "unassigned" || k == "leadership"
}
fn label(s: &GameState, k: &str) -> FeedMessage {
    let Some(id) = k.strip_prefix("team:") else {
        let name = match k {
            "unassigned" => "No team · salaries",
            "leadership" => "Leadership (C-levels) · salaries",
            _ => k,
        };
        return msg(name, &[]);
    };
    let team = s.teams.iter().find(|t| t.id == id);
    let name = team.map_or_else(|| msg("Old team", &[]).into(), team_name);
    msg("{{v0}} · salaries", &[("v0", name)])
}
/// The line a cost in the books belongs to.
fn line_of_cost(s: &GameState, cat: &str) -> Option<String> {
    let mut parts = cat.split('|');
    let (top, sub) = (parts.next().unwrap_or_default(), parts.next());
    if matches!(top, "Taxes" | "Living costs") || cat == "Office|Depreciation (non-cash)" {
        return None;
    }
    if top != "Salaries" {
        let known = FIXED.contains(&top);
        return Some(if known { top } else { "Other" }.into());
    }
    Some(match sub {
        Some("Severance") => "Other".into(),
        Some("Unassigned") => "unassigned".into(),
        Some("Leadership") => "leadership".into(),
        _ => match s.teams.iter().find(|t| Some(t.name.as_str()) == sub) {
            Some(t) => format!("team:{}", t.id),
            None => "Other".into(),
        },
    })
}

/// What a month's books spent on each line. The employer's social security goes to the lines whose people cause
/// it, by today's teams.
struct Actual {
    weights: Map<Num>,
}
impl Actual {
    fn new(s: &GameState) -> Self {
        let mut weights = Map::new();
        for p in s.people.iter().filter(|p| !is_founder(p)) {
            let w: &mut Num = weights.entry(line_of(s, p)).or_default();
            **w += *p.salary * employer_security(s, p);
        }
        Self { weights }
    }
    fn of(&self, s: &GameState, b: &Books) -> Map<Num> {
        let mut out: Map<Num> = Map::new();
        for (cat, v) in b.exp.iter().filter(|(k, _)| *k != SECURITY) {
            if let Some(k) = line_of_cost(s, cat) {
                **out.entry(k).or_default() += **v;
            }
        }
        let weight = |k: &str| self.weights.get(k).map_or(0.0, |w| w.0);
        let pay = || out.iter().filter(|(k, _)| is_pay(k));
        let all = pay().fold(0.0, |a, (k, _)| a + weight(k));
        let total = pay().fold(0.0, |a, (_, v)| a + **v);
        let security = b.exp.get(SECURITY).map_or(0.0, |v| v.0);
        if security != 0.0 {
            for (k, v) in out.iter_mut().filter(|(k, _)| is_pay(k)) {
                **v += if all != 0.0 {
                    (security * weight(k)) / all
                } else if total != 0.0 {
                    (security * **v) / total
                } else {
                    0.0
                };
            }
        }
        for (cat, v) in b.capex_by.iter().flatten() {
            if matches!(
                cat.as_str(),
                "Office|Equipment" | "Office|Perks" | "Office|Renovation"
            ) {
                **out.entry("Equipment".into()).or_default() += **v;
            }
        }
        out
    }
}

/// How far the best accountant's estimates are off.
pub fn estimate_error(best: f64) -> f64 {
    0.04 + 0.14 * (1.0 - best)
}
/// The same guess for the same text, from -1 to 1.
pub fn hash_part(key: &str) -> f64 {
    (f64::from(fnv(key)) / 4_294_967_296.0) * 2.0 - 1.0
}
/// 0 without finance staff, 2 with a finance manager.
pub fn tier(s: &GameState) -> usize {
    let mut all = s
        .people
        .iter()
        .filter(|p| department(&p.role) == "finance")
        .peekable();
    if all.peek().is_none() {
        return 0;
    }
    if all.any(|p| p.track == "mgr" && *p.level >= 4.0) {
        2
    } else {
        1
    }
}
#[derive(PartialEq, Clone, Copy, Serialize)]
#[serde(rename_all = "lowercase")]
enum Method {
    Copied,
    Average,
    Plan,
}
impl Method {
    fn of(s: &GameState, best: f64) -> Self {
        match best {
            _ if tier(s) >= 2 || best >= 0.7 => Self::Plan,
            _ if best >= 0.45 => Self::Average,
            _ => Self::Copied,
        }
    }
    fn label(self) -> &'static str {
        match self {
            Self::Plan => {
                "3-month average plus known commitments (hires' kit, machine replacements, raises)"
            }
            Self::Average => "3-month average",
            Self::Copied => "last month copied forward",
        }
    }
}

/// The equipment new people get: what you chose, or the cheapest on sale.
pub fn kit(s: &GameState, cat: &str) -> &'static Gear {
    let y = s.year();
    let k = &s.kit;
    let chosen = match cat {
        "pc" => &k.pc,
        "mon" => &k.mon,
        "desk" => &k.desk,
        "per" => &k.per,
        _ => &k.chair,
    };
    let gear = &tables().gear;
    let on_sale = |g: &&Gear| g.from <= y && g.to >= y;
    if let Some(g) = chosen.as_ref().and_then(|id| gear.get(id)).filter(on_sale) {
        return g;
    }
    let usual = match cat {
        "desk" if y >= 2_014.0 => Some("bekant"),
        "desk" => Some("galant"),
        "chair" => Some("basic"),
        _ => None,
    };
    if let Some(g) = usual.and_then(|id| gear.get(id)) {
        return g;
    }
    let ours = || gear.rows.iter().filter(|g| g.cat == cat);
    let cheapest = ours()
        .filter(on_sale)
        .reduce(|a, b| if b.price < a.price { b } else { a });
    cheapest.or_else(|| ours().next()).unwrap_or(&gear.rows[0])
}
/// What the open posts' equipment and the oldest machines will cost.
#[derive(Serialize)]
struct Kits {
    /// open posts, and what each new hire's equipment costs
    hires: f64,
    kit: f64,
    /// machines due for replacement, and the price of a new one
    old: f64,
    pc: f64,
    total: f64,
}
fn equipment(s: &GameState) -> Kits {
    let pc = kit(s, "pc").price;
    let screens = s.kit.mon_n.map_or(1.0, |n| n.0);
    let set = pc + kit(s, "mon").price * screens + kit(s, "desk").price + kit(s, "chair").price;
    let now = compute_index(month_year(s));
    let slow = |p: &&Person| {
        let g = tables().gear(&p.gear.pc);
        (compute_index(g.from) * g.cls) / now < 0.4
    };
    let old = s.people.iter().filter(slow).count() as f64;
    let hires = s.jobs.len() as f64;
    Kits {
        hires,
        kit: set,
        old,
        pc,
        total: hires * set + old * pc,
    }
}

struct Proposal {
    lines: Map<Num>,
    who: String,
    tier: usize,
    method: Method,
}
fn up_to_50(v: f64) -> f64 {
    (v / 50.0).ceil() * 50.0
}
fn propose(s: &GameState) -> Option<Proposal> {
    let d = capacity(s, "finance");
    if d.cap == 0.0 {
        return None;
    }
    let (tier, method, y) = (tier(s), Method::of(s, d.best), s.year());
    // [M85] the pay review on 15 January is still to come: book the merit budget it will likely spend
    let reviewed = s.review.as_ref();
    let reviewed = reviewed.is_some_and(|r| *r.y == y && r.done == Some(true));
    let merit = if reviewed {
        0.0
    } else {
        (suggested_budget(s) / 100.0) * 0.85
    };
    let months = if method == Method::Copied { 1 } else { 3 };
    let recent = &s.monthly[s.monthly.len().saturating_sub(months)..];
    let actual = Actual::new(s);
    let recent: Vec<Map<Num>> = recent.iter().map(|m| actual.of(s, &m.books)).collect();
    let mean = |k: &str| {
        let sum = |a, m: &Map<Num>| a + m.get(k).map_or(0.0, |v| v.0);
        match recent.len() {
            0 => 0.0,
            n => recent.iter().fold(0.0, sum) / n as f64,
        }
    };
    let mut all = Map::new();
    for k in lines(s) {
        let avg = mean(&k);
        let v = match k.as_str() {
            _ if is_pay(&k) => pay_line(s, &k, merit, tier),
            "Office" => {
                let (rent, perks) = (rent(s), perks_monthly(s));
                rent + perks + (avg - rent - perks).max(0.0)
            }
            "Infrastructure" => hosting_now(s).max(avg),
            "Recruiting" if tier >= 2 => avg.max(s.jobs.len() as f64 * 150.0),
            "Recruiting" => avg.max(0.0),
            "Equipment" if method == Method::Plan => (avg * 0.5).max(equipment(s).total / 12.0),
            _ => avg,
        };
        // payroll is known to the euro (rounded up); only the estimated lines carry the accountant's error
        let v = if is_pay(&k) || k == "Office" {
            up_to_50(v)
        } else {
            let off = hash_part(&format!("{k}{}", text(y))) * estimate_error(d.best) * 0.5;
            round((v * (1.0 + off)) / 50.0) * 50.0
        };
        all.insert(k, Num(v.max(0.0)));
    }
    Some(Proposal {
        lines: all,
        who: d.who,
        tier,
        method,
    })
}
fn pay_line(s: &GameState, k: &str, merit: f64, tier: usize) -> f64 {
    let team = s
        .teams
        .iter()
        .find(|t| k.strip_prefix("team:") == Some(&t.id));
    let ours = |p: &&Person| match team {
        Some(t) => t.members.contains(&p.id),
        // [#383] C-levels without a team have their own line
        None => !is_founder(p) && line_of(s, p) == k,
    };
    let v = s.people.iter().filter(ours).fold(0.0, |a, p| {
        let part = if is_founder(p) {
            1.0
        } else {
            (1.0 + employer_security(s, p)) * (1.0 + merit)
        };
        a + *p.salary * part
    });
    if tier < 2 {
        return v;
    }
    let rate = security_rate(s.head_country(), s.year());
    let posts = s.jobs.iter().filter(|j| match team {
        Some(t) => j.team == t.id,
        None => k == "leadership" && c_level_post(j),
    });
    v + posts.fold(0.0, |a, j| a + *j.sal * (1.0 + rate) * 0.5)
}

fn total(lines: &Map<Num>) -> f64 {
    lines.values().fold(0.0, |a, v| a + **v)
}
fn log(s: &mut GameState, k: &str, from: f64, to: f64, by: &str, why: String) {
    let day = s.day;
    let Some(b) = &mut s.budget else {
        return;
    };
    if round(from) == round(to) {
        return;
    }
    let all = b.log.get_or_insert_default();
    all.push(GameStateBudgetLog {
        day,
        k: k.into(),
        from: Num(round(from)),
        to: Num(round(to)),
        by: by.into(),
        why,
    });
    let extra = all.len().saturating_sub(200);
    all.drain(..extra);
}
/// Files a finished year with what it really cost.
fn archive(s: &mut GameState) {
    let Some(b) = &s.budget else {
        return;
    };
    let y = *b.y;
    if s.budget_hist.iter().flatten().any(|h| *h.y == y) {
        return;
    }
    let year = format!(" {}", text(y));
    let books = Actual::new(s);
    let months = s.monthly.iter().filter(|m| m.label.ends_with(&year));
    let months: Vec<Map<Num>> = months.map(|m| books.of(s, &m.books)).collect();
    let n = months.len() as f64;
    let mut actual: Map<Num> = Map::new();
    for (k, v) in months.into_iter().flatten() {
        **actual.entry(k).or_default() += *v / n.max(1.0);
    }
    let done = GameStateBudgetHist {
        y: b.y,
        lines: b.lines.clone(),
        actual,
        months: Num(n),
        by: b.by.clone(),
        method: b.method.clone(),
    };
    let all = s.budget_hist.get_or_insert_default();
    all.push(done);
    let extra = all.len().saturating_sub(20);
    all.drain(..extra);
}
pub fn finance_lead(s: &GameState) -> Option<&Person> {
    back_office_lead(s, "finance").or_else(|| {
        let all = s.people.iter();
        let all = all.filter(|p| !is_founder(p) && department(&p.role) == "finance");
        all.reduce(|a, b| {
            let better = *b.level > *a.level || (*b.level == *a.level && *b.lead > *a.lead);
            if better { b } else { a }
        })
    })
}

struct Change {
    k: String,
    from: f64,
    to: f64,
    why: String,
}
/// What the head of finance would change after a month closes.
fn changes(s: &GameState, b: &GameStateBudget) -> Vec<Change> {
    let year = format!(" {}", text(*b.y));
    let books = Actual::new(s);
    let months: Vec<_> = s
        .monthly
        .iter()
        .filter(|m| m.label.ends_with(&year))
        .collect();
    let months = &months[months.len().saturating_sub(3)..];
    let months: Vec<Map<Num>> = months.iter().map(|m| books.of(s, &m.books)).collect();
    let spent = |m: &Map<Num>, k: &str| m.get(k).map_or(0.0, |v| v.0);
    let mut want: Vec<Change> = Vec::new();
    for t in &s.teams {
        let k = format!("team:{}", t.id);
        let Some(cur) = b.lines.get(&k).map(|v| v.0) else {
            continue;
        };
        let posts = || s.jobs.iter().filter(|j| j.team == t.id);
        let count = |j: &crate::state::JobPost| j.count.map_or(1.0, |c| c.0);
        let open = posts().fold(0.0, |a, j| {
            let at = j.office.as_ref().filter(|id| !id.is_empty());
            let at = at.and_then(|id| s.offices.iter().find(|o| o.id == *id));
            let cc = at.map_or_else(|| s.head_country(), |o| tables().city_country(&o.city));
            a + *j.sal * count(j) * (1.0 + security_for(s, cc, 0.0))
        });
        let ours = s.people.iter().filter(|p| t.members.contains(&p.id));
        let payroll = ours.fold(0.0, |a, p| {
            let own = is_founder(p);
            a + *p.salary
                * if own {
                    1.0
                } else {
                    1.0 + employer_security(s, p)
                }
        });
        let need = up_to_50(payroll + open);
        if need > cur {
            let posts = match posts().fold(0.0, |a, j| a + count(j)) {
                0.0 => String::new(),
                1.0 => " + 1 open post".into(),
                n => format!(" + {} open posts", text(n)),
            };
            let why = format!("payroll {}{posts} no longer fits", euros(payroll));
            want.push(Change {
                k,
                from: cur,
                to: need,
                why,
            });
        }
    }
    let Some(last) = months.last() else {
        return want;
    };
    for (k, v) in &b.lines {
        let v = v.0;
        if k.starts_with("team:") {
            continue;
        }
        let a = spent(last, k);
        let (to, why) = if a > v * 1.1 && a - v > 300.0 {
            let over = text(round((a / v.max(1.0) - 1.0) * 100.0));
            let why = format!("spent {} last month, {over}% over", euros(a));
            (up_to_50(a * 1.05), why)
        } else if months.len() >= 3 && v > 500.0 && months.iter().all(|m| spent(m, k) < v * 0.6) {
            let most = months.iter().fold(f64::MIN, |a, m| a.max(spent(m, k)));
            let why = "under 60% spent three months running: released";
            (up_to_50(most * 1.1), why.into())
        } else {
            continue;
        };
        want.push(Change {
            k: k.clone(),
            from: v,
            to,
            why,
        });
    }
    want
}
fn dotted(all: Vec<FeedMessage>) -> Value {
    join("{{a}} · {{b}}", all).map_or_else(|| "".into(), Value::from)
}
fn revise(s: &mut GameState) {
    let y = s.year();
    let closed = s.monthly.len() as f64;
    let Some(who) = finance_lead(s).map(|p| p.name.clone()) else {
        return;
    };
    let current = s.budget.as_mut().filter(|b| *b.y == y);
    let Some(b) = current.filter(|b| b.rev.is_none_or(|r| *r != closed)) else {
        return;
    };
    b.rev = Some(Num(closed));
    let b = b.clone();
    let want = changes(s, &b);
    let up = want.iter().filter(|w| w.to > w.from);
    let up = up.fold(0.0, |a, w| a + w.to - w.from);
    let ok = pace(s, up).months >= EASY_MONTHS;
    let (mut done, mut held) = (Vec::new(), Vec::new());
    for w in want {
        let line = label(s, &w.k).into();
        if w.to > w.from && !ok {
            let more = euros(w.to - w.from).into();
            held.push(msg("{{line}} (+{{v}})", &[("line", line), ("v", more)]));
            continue;
        }
        if let Some(b) = &mut s.budget {
            b.lines.insert(w.k.clone(), Num(round(w.to)));
        }
        log(s, &w.k, w.from, w.to, &who, w.why);
        done.push(msg(
            "{{line}} {{a}} → {{b}}",
            &[
                ("line", line),
                ("a", euros(w.from).into()),
                ("b", euros(w.to).into()),
            ],
        ));
    }
    let first = first_word(&who);
    if !done.is_empty() {
        let more = done.len().saturating_sub(5);
        done.truncate(5);
        let more = if more > 0 {
            msg(" · and {{v0}} more", &[("v0", (more as f64).into())]).into()
        } else {
            "".into()
        };
        let head = msg("{{f}} revised the budget", &[("f", first.as_str().into())]);
        let body = msg(
            "{{v0}}{{v1}}. Each change and its reason is in Finance → Budget. You delegated the budget.",
            &[("v0", dotted(done)), ("v1", more)],
        );
        feed(s, "", head, body, None, None);
    }
    held.truncate(4);
    if let Some(all) = join("{{a}}, {{b}}", held) {
        let head = msg("{{f}} held back budget increases", &[("f", first.into())]);
        let body = msg(
            "{{v0}}: raising them would leave less than 12 months of runway. Raise them yourself in Finance → Budget if you want to.",
            &[("v0", all.into())],
        );
        feed(s, "bad", head, body, None, None);
    }
}

fn this_year(s: &mut GameState) {
    let y = s.year();
    let Some(p) = propose(s) else {
        return;
    };
    let lead = if s.delegate.budget == Some(true) {
        finance_lead(s).map(|p| first_word(&p.name))
    } else {
        None
    };
    let sum = euros(total(&p.lines));
    let n = p.lines.len() as f64;
    let Some(lead) = lead else {
        let more = if p.tier >= 2 {
            msg(" plus the hires you're recruiting", &[]).into()
        } else {
            "".into()
        };
        let head = msg(
            "{{who}} drafted the {{y}} budget",
            &[("who", p.who.as_str().into()), ("y", y.into())],
        );
        let body = msg(
            "{{v0}} a month across {{length}} lines (method: {{method}}), from today's run rate{{v3}}. Finance → Budget to adjust it.",
            &[
                ("v0", sum.into()),
                ("length", n.into()),
                ("method", p.method.label().into()),
                ("v3", more),
            ],
        );
        let choices = vec![
            (
                msg("Adopt it", &[]),
                json!({ "t": "setBudget", "lines": p.lines, "by": p.who }),
            ),
            (msg("Not now", &[]), json!({ "t": "noop" })),
        ];
        feed(s, "decision", head, body, Some(choices), None);
        return;
    };
    let sum_all = total(&p.lines);
    s.budget = Some(GameStateBudget {
        y: Num(y),
        lines: p.lines,
        by: Some(p.who.clone()),
        day: s.day,
        method: Some(p.method.label().into()),
        log: Some(Vec::new()),
        rev: None,
    });
    let why = format!("Adopted the {} budget", text(y));
    log(s, "*", 0.0, sum_all, &p.who, why);
    let head = msg(
        "{{v0}} set the {{y}} budget",
        &[("v0", lead.into()), ("y", y.into())],
    );
    let body = msg(
        "{{v0}} a month across {{length}} lines. You delegated the budget to the Finance team. Finance → Budget to change it.",
        &[("v0", sum.into()), ("length", n.into())],
    );
    feed(s, "", head, body, None, None);
}

pub fn budget(s: &mut GameState, month_closed: bool) {
    let y = s.year();
    if s.company.as_ref().is_none_or(|c| c.form == "sole") {
        return;
    }
    let date = s.date().map(|d| d.parts());
    let first = date.is_some_and(|(_, m, d)| (m, d) == (1, 5));
    if first && s.budget.as_ref().is_none_or(|b| *b.y != y) {
        this_year(s);
    }
    let Some(last) = s.monthly.last().filter(|_| month_closed) else {
        return;
    };
    // December closes on 1 January: check it against last year's budget, then file that year away
    let of = |b: &&GameStateBudget| last.label.ends_with(&format!(" {}", text(*b.y)));
    if s.budget.as_ref().filter(of).is_none() {
        return;
    }
    let (month, books) = (last.label.clone(), last.books.clone());
    if month.starts_with("Dec") {
        archive(s);
    } else if s.delegate.budget == Some(true) {
        // [M120]
        revise(s);
    }
    let d = capacity(s, "finance");
    let Some(b) = s.budget.as_ref().filter(|_| d.cap != 0.0) else {
        return;
    };
    let actual = Actual::new(s).of(s, &books);
    let mut over = Vec::new();
    for (k, v) in &b.lines {
        let (a, v) = (actual.get(k).map_or(0.0, |v| v.0), v.0);
        if !(a > v * 1.1 && a - v > 300.0) {
            continue;
        }
        let mut values = vec![
            ("line", label(s, k).into()),
            ("a", euros(a).into()),
            ("b", euros(v).into()),
        ];
        let key = if v == 0.0 {
            "{{line}} {{a}} vs {{b}} (new)"
        } else {
            values.push(("n", round((a / v - 1.0) * 100.0).into()));
            "{{line}} {{a}} vs {{b}} (+{{n}}%)"
        };
        over.push(msg(key, &values));
    }
    if over.is_empty() {
        return;
    }
    let more = over.len().saturating_sub(4);
    over.truncate(4);
    let body = if more > 0 {
        msg(
            "{{items}} · and {{more}} more. Finance → Budget.",
            &[("items", dotted(over)), ("more", (more as f64).into())],
        )
    } else {
        msg("{{items}}. Finance → Budget.", &[("items", dotted(over))])
    };
    let head = msg(
        "{{who}}: over budget in {{label}}",
        &[("who", d.who.into()), ("label", month.into())],
    );
    feed(s, "bad", head, body, None, None);
}

/// Sets this year's whole budget.
pub fn set(s: &mut GameState, lines: Map<Num>, by: Option<String>) -> Reply {
    let mut lines = lines;
    lines.retain(|_, v| v.is_finite() && **v >= 0.0);
    for v in lines.values_mut() {
        **v = round(**v);
    }
    let y = s.year();
    let prev = s.budget.take().filter(|b| *b.y == y);
    let method = match &by {
        Some(_) => Method::of(s, capacity(s, "finance").best).label(),
        None => "set by you",
    };
    let (was, now) = (
        prev.as_ref().map_or(0.0, |b| total(&b.lines)),
        total(&lines),
    );
    let why = match &prev {
        Some(_) => "Re-planned the whole budget".to_owned(),
        None => format!("Adopted the {} budget", text(y)),
    };
    s.budget = Some(GameStateBudget {
        y: Num(y),
        lines,
        by: by.clone(),
        day: s.day,
        method: Some(method.into()),
        log: prev.map_or_else(|| Some(Vec::new()), |b| b.log),
        rev: None,
    });
    log(s, "*", was, now, by.as_deref().unwrap_or("You"), why);
    Some(msg(
        "Budget set: {{v0}} a month.",
        &[("v0", euros(now).into())],
    ))
}
/// Changes one line of this year's budget.
pub fn set_line(s: &mut GameState, k: &str, v: f64) -> Reply {
    let y = s.year();
    let b = s.budget.as_mut().filter(|b| *b.y == y && v >= 0.0)?;
    let from = b.lines.insert(k.to_owned(), Num(round(v)));
    let from = from.map_or(0.0, |v| *v);
    log(s, k, from, v, "You", "Edited by hand".into());
    None
}

/// A line of the budget page, in euros a month.
#[derive(Serialize)]
struct Line {
    k: String,
    budget: f64,
    /// spent in the last closed month, so far this month, and in this year's closed months
    last: f64,
    now: f64,
    year: f64,
    /// room for new pay in a team, or what is left of the month
    left: f64,
    note: FeedMessage,
}
#[derive(Serialize)]
struct Draft {
    lines: Map<Num>,
    who: String,
}
#[derive(Serialize)]
pub struct Page {
    /// the best accountant, and their skill from 0 to 1
    who: String,
    skill: f64,
    /// how they work it out, and how far off they usually are
    method: Method,
    how: FeedMessage,
    error: f64,
    /// what they would budget now
    draft: Option<Draft>,
    lines: Vec<Line>,
    /// each closed month of the year, all lines together
    months: Vec<f64>,
    kits: Kits,
    /// who could run it for you
    lead: Option<String>,
}
/// What a team's line leaves for new people.
fn room(s: &GameState, team: &str, free: f64) -> FeedMessage {
    let team = s.teams.iter().find(|t| t.id == team);
    let inside = |p: &&Person| !is_founder(p) && team.is_some_and(|t| t.members.contains(&p.id));
    let staff: Vec<&Person> = s.people.iter().filter(inside).collect();
    let count = |role: &str| staff.iter().filter(|p| p.role == role).count();
    let usual = staff.iter().map(|p| p.role.as_str());
    let usual = usual.reduce(|a, b| if count(b) > count(a) { b } else { a });
    let role = usual.unwrap_or("fullstack");
    // someone with some experience where this team works, with that country's social security
    let first = staff.first().copied();
    let like = first.or_else(|| s.people.iter().find(|p| is_founder(p)));
    let place = like.map_or(Place::Country("ES"), |p| s.pay_place(p));
    let extra = first.map_or(0.3, |p| employer_security(s, p));
    let hire = s.market_role(place, role, 1.0, false) * (1.0 + extra);
    let n = (free / hire).floor();
    if n >= 1.0 {
        return msg(
            "room for ~{{v0}} Regular {{v1}}{{v2}} (~{{v3}}/mo each)",
            &[
                ("v0", n.into()),
                ("v1", role_label(role).to_lowercase().into()),
                ("v2", if n > 1.0 { "s" } else { "" }.into()),
                ("v3", euros(hire).into()),
            ],
        );
    }
    let key = if free >= 0.0 {
        "full: no room for a hire"
    } else {
        "over: payroll above budget"
    };
    msg(key, &[])
}
/// The budget page, or nothing without anyone in finance.
pub fn page(s: &GameState) -> Option<Page> {
    let best = capacity(s, "finance");
    if best.cap == 0.0 {
        return None;
    }
    let y = s.year();
    let ours = s.budget.as_ref().filter(|b| *b.y == y);
    let draft = propose(s);
    let none = Map::new();
    let set = ours.map(|b| &b.lines);
    let set = set.or(draft.as_ref().map(|d| &d.lines)).unwrap_or(&none);
    let books = Actual::new(s);
    let label = format!(" {}", text(y));
    let closed = s.monthly.iter().filter(|m| m.label.ends_with(&label));
    let closed: Vec<Map<Num>> = closed.map(|m| books.of(s, &m.books)).collect();
    let last = s.monthly.last().map(|m| books.of(s, &m.books));
    let now = books.of(s, &s.books);
    let at = |all: &Map<Num>, k: &str| all.get(k).map_or(0.0, |v| v.0);
    let mut keys = lines(s);
    for k in ours.iter().flat_map(|b| b.lines.keys()) {
        if !keys.contains(k) {
            keys.push(k.clone());
        }
    }
    let line = |k: String| {
        let (budget, now) = (at(set, &k), at(&now, &k));
        let year = closed.iter().fold(0.0, |a, m| a + at(m, &k));
        let (left, note) = match k.strip_prefix("team:") {
            Some(team) => {
                let free = budget - team_pay(s, team);
                (free, room(s, team, free))
            }
            None => {
                let rest = budget * 12.0 - year - now;
                let params = [("v0", euros(rest).into()), ("y", y.into())];
                (budget - now, msg("{{v0}} left for {{y}}", &params))
            }
        };
        Line {
            budget,
            last: last.as_ref().map_or(0.0, |m| at(m, &k)),
            now,
            year,
            left,
            note,
            k,
        }
    };
    let method = Method::of(s, best.best);
    Some(Page {
        lines: keys.into_iter().map(line).collect(),
        months: closed.iter().map(total).collect(),
        kits: equipment(s),
        lead: finance_lead(s).map(|p| p.id.clone()),
        who: best.who,
        skill: best.best,
        method,
        how: msg(method.label(), &[]),
        error: estimate_error(best.best),
        draft: draft.map(|d| Draft {
            lines: d.lines,
            who: d.who,
        }),
    })
}
/// A team's pay a month today, with the employer's social security.
fn team_pay(s: &GameState, team: &str) -> f64 {
    let Some(t) = s.teams.iter().find(|t| t.id == team) else {
        return 0.0;
    };
    let inside = s.people.iter().filter(|p| t.members.contains(&p.id));
    inside.fold(0.0, |a, p| {
        let security = if is_founder(p) {
            0.0
        } else {
            employer_security(s, p)
        };
        a + *p.salary * (1.0 + security)
    })
}
