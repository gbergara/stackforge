//! The company's good news: people, products, money and medals. By mail once a month, and on the all-hands page.
use serde::Serialize;

use crate::careers::title;
use crate::crew::is_founder;
use crate::feed::{FeedText, Value, feed, join, msg};
use crate::hiring::team_name;
use crate::js::{euros, text};
use crate::json::Num;
use crate::staff::top_role;
use crate::state::{FeedMessage, GameState, Person};

const DAYS: f64 = 30.0;
const SHOWN: usize = 30;
const STAGES: [&str; 8] = [
    "Freelancer",
    "Startup",
    "Scale-up",
    "Mid-size company",
    "Corporation",
    "Multinational",
    "Megacorp",
    "World #1",
];
/// The kinds of news, the most important first.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "lowercase")]
enum Kind {
    Stage,
    Acquisition,
    Funding,
    Launch,
    Client,
    Promotion,
    Tenure,
    Medal,
    Event,
    Join,
}
impl Kind {
    fn icon(self) -> &'static str {
        match self {
            Self::Stage => "🌟",
            Self::Acquisition => "🤝",
            Self::Funding => "💰",
            Self::Launch => "🚀",
            Self::Client => "✅",
            Self::Promotion => "📈",
            Self::Tenure => "🎂",
            Self::Medal => "🏅",
            Self::Event => "🎉",
            Self::Join => "👋",
        }
    }
    /// How the summary counts it, and the end of its plural.
    fn count(self) -> (&'static str, &'static str) {
        match self {
            Self::Join => ("{{n}} joined", ""),
            Self::Promotion => ("{{n}} promoted", ""),
            Self::Launch => ("{{n}} launch{{v1}}", "es"),
            Self::Client => ("{{n}} client wins", ""),
            Self::Funding => ("{{n}} funding round{{v1}}", "s"),
            Self::Acquisition => ("{{n}} acquisition{{v1}}", "s"),
            Self::Medal => ("{{n}} medals", ""),
            Self::Tenure => ("{{n}} anniversaries", ""),
            Self::Event => ("{{n}} celebrations", ""),
            Self::Stage => ("{{n}} stage milestone{{v1}}", "s"),
        }
    }
}
/// In the order the summary names them.
const COUNTED: [Kind; 10] = [
    Kind::Join,
    Kind::Promotion,
    Kind::Launch,
    Kind::Client,
    Kind::Funding,
    Kind::Acquisition,
    Kind::Medal,
    Kind::Tenure,
    Kind::Event,
    Kind::Stage,
];
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Item {
    id: String,
    day: f64,
    kind: Kind,
    icon: &'static str,
    title: FeedMessage,
    detail: FeedText,
    /// what it is about, when a click can open it
    person_id: Option<String>,
    product_id: Option<String>,
}
struct Pulse {
    from: f64,
    to: f64,
    items: Vec<Item>,
}
impl Pulse {
    fn has(&self, day: f64) -> bool {
        day >= self.from && day <= self.to
    }
    fn when(&self, day: Option<Num>) -> Option<f64> {
        day.map(|d| d.0).filter(|d| self.has(*d))
    }
    fn add(
        &mut self,
        kind: Kind,
        day: f64,
        id: String,
        title: FeedMessage,
        detail: impl Into<FeedText>,
    ) {
        let detail = detail.into();
        self.items.push(Item {
            id,
            day,
            kind,
            icon: kind.icon(),
            title,
            detail,
            person_id: None,
            product_id: None,
        });
    }
    /// The last news is about someone.
    fn about(&mut self, person: &str) {
        if let Some(x) = self.items.last_mut() {
            x.person_id = Some(person.to_owned());
        }
    }
    fn about_product(&mut self, product: &str) {
        if let Some(x) = self.items.last_mut() {
            x.product_id = Some(product.to_owned());
        }
    }
}

/// Where someone works: their team and organization, or their seat.
fn place(s: &GameState, p: &Person) -> FeedMessage {
    let Some(t) = s.teams.iter().find(|t| t.members.contains(&p.id)) else {
        let leads = top_role(&p.role) || (p.track == "mgr" && *p.level >= 4.0);
        let at = if leads { "Leadership" } else { "No team" };
        return msg(" · {{place}}", &[("place", msg(at, &[]).into())]);
    };
    let org = s.orgs.iter().flatten().find(|o| o.teams.contains(&t.id));
    let at = match org {
        Some(o) => msg(
            "{{team}} ({{org}})",
            &[("team", team_name(t)), ("org", msg(&o.name, &[]).into())],
        )
        .into(),
        None => team_name(t),
    };
    msg(" · {{place}}", &[("place", at)])
}
/// The title someone joined with.
fn joined_as(p: &Person) -> String {
    if let Some(t) = p.joined_as.as_ref().filter(|t| !t.is_empty()) {
        return t.clone();
    }
    let log = || p.log.iter().flatten();
    let promotions = log().filter(|e| e.k == "promo").count() as f64;
    let mut then = p.clone();
    then.level = Num((*p.level - promotions).max(1.0));
    if log().any(|e| e.k == "mgr") {
        then.track = "ic".into();
    }
    title(&then)
}
fn named(key: &str, k: &str, v: impl Into<Value>) -> FeedMessage {
    msg(key, &[(k, v.into())])
}

fn people(s: &GameState, out: &mut Pulse) {
    for p in s.people.iter().filter(|p| !is_founder(p)) {
        if !out.has(*p.hired) {
            continue;
        }
        let detail = msg(
            "{{role}}{{place}} · welcome to the team",
            &[("role", joined_as(p).into()), ("place", place(s, p).into())],
        );
        let id = format!("join-{}-{}", p.id, text(*p.hired));
        let head = named("{{name}} joined", "name", p.name.clone());
        out.add(Kind::Join, *p.hired, id, head, detail);
        out.about(&p.id);
    }
    for p in &s.people {
        for e in p.log.iter().flatten() {
            if matches!(e.k.as_str(), "promo" | "mgr") && out.has(*e.d) {
                let id = format!("promo-{}-{}-{}", p.id, text(*e.d), e.k);
                let head = named("{{name}} was promoted", "name", p.name.clone());
                out.add(Kind::Promotion, *e.d, id, head, e.t.clone());
                out.about(&p.id);
            }
        }
    }
    for p in s.people.iter().filter(|p| !is_founder(p)) {
        let years = ((*s.day - *p.hired) / 365.0).floor();
        let day = *p.hired + years * 365.0;
        if years < 1.0 || !out.has(day) {
            continue;
        }
        let head = msg(
            "{{name}}: {{years}} year{{v1}} with us",
            &[
                ("name", p.name.clone().into()),
                ("years", years.into()),
                ("v1", if years == 1.0 { "" } else { "s" }.into()),
            ],
        );
        let detail = msg(
            "{{role}}{{place}} · thanks for the long run",
            &[("role", title(p).into()), ("place", place(s, p).into())],
        );
        let id = format!("tenure-{}-{}", p.id, text(years));
        out.add(Kind::Tenure, day, id, head, detail);
        out.about(&p.id);
    }
}

fn business(s: &GameState, out: &mut Pulse) {
    for p in &s.products {
        if let Some(d) = out.when(p.launch_day) {
            let id = format!("launch-{}-{}", p.id, text(d));
            let head = named("{{product}} launched 1.0", "product", p.name.clone());
            let detail = msg("The product is live and charging customers", &[]);
            out.add(Kind::Launch, d, id, head, detail);
            out.about_product(&p.id);
        }
        if let Some(d) = out.when(p.beta_day) {
            let id = format!("beta-{}-{}", p.id, text(d));
            let head = named(
                "{{product}} opened its public beta",
                "product",
                p.name.clone(),
            );
            let detail = msg("Early users are trying it for free", &[]);
            out.add(Kind::Launch, d, id, head, detail);
            out.about_product(&p.id);
        }
    }
    for r in s.rounds.iter().flatten() {
        if !out.has(*r.day) {
            continue;
        }
        let head = msg(
            "{{round}} closed: {{amount}}",
            &[
                ("round", msg(&r.l, &[]).into()),
                ("amount", euros(*r.inv).into()),
            ],
        );
        let detail = msg(
            "From {{by}} at {{pre}} pre-money",
            &[("by", r.by.clone().into()), ("pre", euros(*r.pre).into())],
        );
        let id = format!("round-{}-{}", r.l, text(*r.day));
        out.add(Kind::Funding, *r.day, id, head, detail);
    }
    for e in s.ma_history.iter().flatten() {
        if !out.has(*e.day) {
            continue;
        }
        let bought = e.kind == "bought";
        if !bought && e.kind != "merged" {
            continue;
        }
        let name = match &e.target_name {
            Some(n) => n.clone().into(),
            None => msg("a company", &[]).into(),
        };
        let or_none = |v: Option<Num>| v.map_or(0.0, |v| v.0);
        let heads = ("heads", or_none(e.heads).into());
        let (head, detail) = if bought {
            let price = euros(or_none(e.price)).into();
            (
                "Acquired {{name}}",
                msg(
                    "{{price}} · {{heads}} people joined the group",
                    &[("price", price), heads],
                ),
            )
        } else {
            (
                "{{name}} merged into the team",
                msg(
                    "{{heads}} people and {{n}} products joined",
                    &[heads, ("n", or_none(e.product_count).into())],
                ),
            )
        };
        let head = msg(head, &[("name", name)]);
        out.add(
            Kind::Acquisition,
            *e.day,
            format!("ma-{}", e.id),
            head,
            detail,
        );
    }
}

fn wins(s: &GameState, out: &mut Pulse) {
    let quarters = s.q_stars.iter().flatten();
    if let Some((q, stars)) = quarters.max_by(|a, b| a.0.cmp(b.0)) {
        for (at, x) in stars.iter().enumerate().take(6) {
            let i = stars[..at].iter().filter(|y| y.group == x.group).count();
            let icon = ["🥇", "🥈", "🥉"].get(i).unwrap_or(&"🏅");
            let medal = format!("{icon} Top {} in {}", i + 1, x.group);
            let head = msg(
                "{{name}} won {{medal}}",
                &[("name", x.name.clone().into()), ("medal", medal.into())],
            );
            let detail = msg(
                "{{q}} top performers · {{group}}",
                &[
                    ("q", q.clone().into()),
                    ("group", msg(&x.group, &[]).into()),
                ],
            );
            out.add(
                Kind::Medal,
                *s.day,
                format!("medal-{q}-{}", x.id),
                head,
                detail,
            );
            out.about(&x.id);
        }
    }
    let on_time = s.gig_hist.iter().filter(|g| out.has(*g.day) && !g.late);
    let (n, pay, last) = on_time.fold((0.0, 0.0, f64::MIN), |(n, pay, last), g| {
        (n + 1.0, pay + *g.pay, g.day.max(last))
    });
    if n > 0.0 {
        let head = msg(
            "{{n}} client job{{v1}} delivered on time",
            &[
                ("n", n.into()),
                ("v1", if n == 1.0 { "" } else { "s" }.into()),
            ],
        );
        let detail = named("{{amount}} earned for the team", "amount", euros(pay));
        let id = format!("clients-{}-{}", text(out.from), text(out.to));
        out.add(Kind::Client, last, id, head, detail);
    }
    for e in s.stage_history.iter().flatten() {
        if !out.has(*e.day) {
            continue;
        }
        let stage = |k: f64| (k >= 0.0).then(|| STAGES.get(k as usize)).flatten();
        let to = stage(*e.to).unwrap_or(&"New stage");
        let head = named("Company reached {{stage}}", "stage", msg(to, &[]));
        let detail = msg(
            "From {{from}} · {{heads}} people · {{rev}} revenue",
            &[
                ("from", msg(stage(*e.from).unwrap_or(&"start"), &[]).into()),
                ("heads", (*e.heads).into()),
                ("rev", euros(*e.rev).into()),
            ],
        );
        let id = format!("stage-{}-{}", text(*e.day), text(*e.to));
        out.add(Kind::Stage, *e.day, id, head, detail);
    }
    for e in s.events.iter().flatten() {
        if !out.has(*e.day) {
            continue;
        }
        let name = match e.k.as_str() {
            "allhands" => "Quarterly all-hands",
            "party" => "Company party",
            "lunch" => "Team lunch",
            "offsite" => "Team offsite",
            _ => "Hackathon",
        };
        let n = ("n", (*e.n).into());
        let detail = match e.team.as_ref().filter(|t| !t.is_empty()) {
            Some(id) => {
                let team = s.teams.iter().find(|t| t.id == *id);
                let team = team.map_or(String::new(), |t| t.name.clone());
                msg("{{team}} · {{n}} people", &[("team", team.into()), n])
            }
            None => msg("{{n}} people celebrated together", &[n]),
        };
        let id = format!("event-{}", e.id);
        out.add(Kind::Event, *e.day, id, msg(name, &[]), detail);
    }
}

/// The best news of the last days, the newest first, and a line that sums it up.
#[derive(Serialize)]
pub struct News {
    headline: FeedMessage,
    items: Vec<Item>,
}
pub fn news(s: &GameState, days: f64) -> News {
    let mut all = Pulse {
        from: *s.day - days,
        to: *s.day,
        items: Vec::new(),
    };
    people(s, &mut all);
    business(s, &mut all);
    wins(s, &mut all);
    let mut items = all.items;
    items.sort_by(|a, b| {
        let later = b.day.total_cmp(&a.day);
        later
            .then(a.kind.cmp(&b.kind))
            .then_with(|| a.id.cmp(&b.id))
    });
    items.truncate(SHOWN);
    let count = |k: Kind| {
        let n = items.iter().filter(|x| x.kind == k).count() as f64;
        let (key, many) = k.count();
        let end = if n == 1.0 { "" } else { many };
        let both = [("n", n.into()), ("v1", end.into())];
        let with = if many.is_empty() { &both[..1] } else { &both };
        (n > 0.0).then(|| msg(key, with))
    };
    let headline = join(
        "{{a}} · {{b}}",
        COUNTED.into_iter().filter_map(count).collect(),
    );
    News {
        headline: headline.unwrap_or_else(|| msg("A quiet spell: keep building.", &[])),
        items,
    }
}

/// On the 1st: the best of the last 30 days, by mail.
pub fn pulse(s: &mut GameState) {
    let Some((y, m, 1)) = s.date().map(|d| d.parts()) else {
        return;
    };
    let month = format!("{y}-{m:02}");
    if s.company.is_none() || s.pulse_month.as_ref() == Some(&month) {
        return;
    }
    s.pulse_month = Some(month);
    let News { headline, items } = news(s, DAYS);
    if items.is_empty() {
        return;
    }
    let n = items.len() as f64;
    let line = |x: Item| {
        msg(
            "• {{icon}} {{title}} — {{detail}}",
            &[
                ("icon", x.icon.into()),
                ("title", x.title.into()),
                ("detail", x.detail.into()),
            ],
        )
    };
    let top = join(
        "{{a}}\n{{b}}",
        items.into_iter().take(4).map(line).collect(),
    );
    let top: Value = top.map_or_else(|| "".into(), Value::from);
    let head = named("Monthly company pulse: {{headline}}", "headline", headline);
    let body = msg(
        "{{top}}\n\n{{n}} moments in the last 30 days. Open Company → All hands for the year-round celebration hub, quarterly numbers, goals and leadership notes.",
        &[("top", top), ("n", n.into())],
    );
    feed(s, "good", head, body, None, None);
}
