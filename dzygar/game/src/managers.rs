//! Decisions the founder has delegated: promotions, resignations and probation reviews
//! (`src/engine/leadership.ts`).
use crate::careers::{
    craft, eligible, is_lead, most_senior, next_title, performance, probation_performance, promote,
    refuse_promotion, retain, title,
};
use crate::crew::{department, is_founder, lead_share};
use crate::feed::{feed, msg};
use crate::js::{euros, round, text};
use crate::json::Num;
use crate::leavers::{depart, first_word, record_review};
use crate::state::{GameState, Person, ProbationReview, Team};

fn team_of<'a>(s: &'a GameState, p: &Person) -> Option<&'a Team> {
    s.teams.iter().find(|t| t.members.contains(&p.id))
}
fn members<'a>(s: &'a GameState, t: &'a Team) -> impl Iterator<Item = &'a Person> {
    let find = |id: &String| s.people.iter().find(|p| p.id == *id);
    t.members.iter().filter_map(find)
}
/// The lead of someone's team, or a senior manager above them.
pub fn manager<'a>(s: &'a GameState, p: &Person) -> Option<&'a Person> {
    let above = |x: &&Person| *x.level > *p.level;
    let leads = team_of(s, p).into_iter().flat_map(|t| members(s, t));
    let leads = leads
        .filter(|x| x.id != p.id && is_lead(x))
        .filter(|x| lead_share(p) == 0.0 || above(x));
    let senior = s.people.iter().filter(|x| x.id != p.id && is_lead(x));
    most_senior(leads.chain(senior.filter(above).filter(|x| *x.level >= 4.0)))
}
/// Who leads a back-office duty, people or finance.
pub fn back_office_lead<'a>(s: &'a GameState, duty: &str) -> Option<&'a Person> {
    let stays = |x: &&Person| is_lead(x) && x.notice.is_none_or(|d| *d == 0.0);
    let does = |t: &&Team| t.duties.iter().flatten().any(|d| d == duty);
    let on_teams = s.teams.iter().filter(does).flat_map(|t| members(s, t));
    let heads = s
        .people
        .iter()
        .filter(|x| *x.level >= 4.0 && department(&x.role) == duty);
    most_senior(on_teams.chain(heads).filter(stays))
}
/// How far off a manager's judgement is today.
pub fn judgement(s: &mut GameState, lead: f64) -> f64 {
    s.rng().gauss(0.0, (100.0 - lead) / 250.0)
}

/// Someone's manager answers when they ask for a promotion. False when nobody is there to.
pub fn promotion(s: &mut GameState, i: usize) -> bool {
    if !s.delegate.promotions {
        return false;
    }
    let p = &s.people[i];
    let Some(m) = manager(s, p) else {
        return false;
    };
    let (f, lead) = (first_word(&m.name), *m.lead);
    let (n, to) = (first_word(&p.name), next_title(p));
    let pct = performance(s, p).map(|x| x.pct);
    if pct.unwrap_or(0.55) + judgement(s, lead) > 0.5 {
        promote(s, i);
        let output = match pct {
            Some(v) => msg(
                ", output in the top {{v0}}% of peers",
                &[("v0", round((1.0 - v) * 100.0).max(1.0).into())],
            )
            .into(),
            None => "".into(),
        };
        let head = msg("{{f}} promoted {{n}}", &[("f", f.into()), ("n", n.into())]);
        let body = msg(
            "To {{title}}{{v1}}.",
            &[("title", to.into()), ("v1", output)],
        );
        feed(s, "", head, body, None, None);
        return true;
    }
    refuse_promotion(s, i);
    let head = msg(
        "{{v0}} turned down {{v1}}'s promotion",
        &[("v0", f.into()), ("v1", n.into())],
    );
    let body = msg(
        "“Not yet: their output is below the team's.” They'll ask again in 120 days.",
        &[],
    );
    feed(s, "", head, body, None, None);
    true
}

/// [M120] Someone's manager answers their resignation: a promotion they earned, a counter-offer when keeping them is
/// worth more than a year of the raise (Boushey & Glynn 2012), or goodbye.
pub fn notice(s: &mut GameState, i: usize, stays: f64) -> bool {
    let p = &s.people[i];
    if s.delegate.retention != Some(true) || is_founder(p) {
        return false;
    }
    let decider = manager(s, p).or_else(|| back_office_lead(s, "people"));
    let Some(m) = decider.filter(|m| m.id != p.id) else {
        return false;
    };
    let (f, lead) = (first_word(&m.name), *m.lead);
    let (n, id) = (first_word(&p.name), p.id.clone());
    let names = || [("f", f.clone().into()), ("n", n.clone().into())];
    let pct = performance(s, p).map_or(0.5, |x| x.pct);
    let worth = match pct {
        v if v >= 0.8 => 2.0,
        v if v >= 0.5 => 1.2,
        v if v < 0.25 => 0.3,
        _ => 0.8,
    };
    let pay = *p.salary;
    let keep = pay * 12.0 * 0.21 * worth;
    let ready = eligible(p);
    let doubt = judgement(s, lead) * keep;
    if ready && pct + judgement(s, lead) > 0.5 {
        promote(s, i);
        let head = msg("{{f}} kept {{n}} with a promotion", &names());
        let body = msg(
            "{{n}} had handed in their notice; {{f}} promoted them to {{v2}} instead. Delegated: resignations and offers.",
            &[
                ("n", n.clone().into()),
                ("f", f.clone().into()),
                ("v2", title(&s.people[i]).into()),
            ],
        );
        feed(s, "", head, body, None, None);
        return true;
    }
    let cost = || ("v1", euros(keep).into());
    if stays * (keep - pay * 0.15 * 12.0) + doubt > 0.0 {
        let r = retain(s, i, 15.0);
        let kind = if s.people[i].notice.is_none() {
            "good"
        } else {
            "bad"
        };
        let head = msg("{{f}} made {{n}} a counter-offer", &names());
        let body = msg(
            "{{r}} Worth trying: replacing them costs about {{v1}}. Delegated: resignations and offers.",
            &[("r", r.into()), cost()],
        );
        feed(s, kind, head, body, None, None);
        return true;
    }
    let r = depart(s, &id, "resigned").unwrap_or_default();
    let head = msg("{{f}} accepted {{n}}'s resignation", &names());
    let body = msg(
        "{{r}} A counter-offer wasn't worth it: replacing them costs about {{v1}}, the raise more. Delegated: resignations and offers.",
        &[("r", r.into()), cost()],
    );
    feed(s, "", head, body, None, None);
    true
}

/// All the work on someone's record.
fn recorded(p: &Person) -> f64 {
    p.rec.values().fold(0.0, |a, v| a + v.0)
}
/// [M120] The evidence a probation review is decided on.
pub fn evidence(s: &GameState, p: &Person) -> ProbationReview {
    let same = |x: &&Person| x.id != p.id && x.role == p.role && !is_founder(x);
    let (mut n, mut sum) = (0.0, 0.0);
    for x in s.people.iter().filter(same) {
        n += 1.0;
        sum += recorded(x) / x.work_days.max(1.0);
    }
    let pf = probation_performance(s, p);
    ProbationReview {
        by: "You".into(),
        why: "your decision".into(),
        pct: pf.as_ref().map(|x| Num(x.pct)),
        peers: pf.as_ref().map(|x| Num(x.peers + 1.0)),
        days: p.work_days,
        expected: Num(round(((*s.day - *p.hired) * 5.0) / 7.0)),
        work: Num(recorded(p)),
        role_work: (n > 0.0).then(|| Num((sum / n) * p.work_days.max(1.0))),
        pay: Num(*p.salary / s.local_market(p, *p.level).max(1.0)),
        morale: Num(round(*p.morale)),
        skill: Num(round(craft(p).1)),
    }
}
/// The department's lead confirms a new hire or ends their probation with `let_go`.
pub fn probation(
    s: &mut GameState,
    i: usize,
    let_go: impl FnOnce(&mut GameState, &str) -> crate::actions::Reply,
) -> bool {
    let p = &s.people[i];
    if s.delegate.probation != Some(true) || is_founder(p) {
        return false;
    }
    let dept = department(&p.role);
    let lead = team_of(s, p)
        .and_then(|t| most_senior(members(s, t).filter(|x| is_lead(x))))
        .filter(|x| x.id != p.id);
    let head = || {
        let all = s.people.iter().filter(|x| x.id != p.id && is_lead(x));
        most_senior(all.filter(|x| *x.level >= 4.0 && department(&x.role) == dept))
    };
    let decider = lead.or_else(head).or_else(|| back_office_lead(s, "people"));
    let Some(m) = decider.filter(|m| m.id != p.id) else {
        return false;
    };
    let (by, skill) = (m.name.clone(), *m.lead);
    let (f, n, id) = (first_word(&by), first_word(&p.name), p.id.clone());
    let mut review = evidence(s, p);
    let pay = *review.pay;
    // hardly showed up, or recorded no work while colleagues in the same role did
    let others = |x: &&Person| x.id != p.id && x.role == p.role && recorded(x) > 0.0;
    let idle = *p.work_days < (0.25 * (*s.day - *p.hired) * 5.0) / 7.0
        || (recorded(p) <= 0.0 && s.people.iter().any(|x| others(&x)));
    let pf = probation_performance(s, p);
    let percent = |v: f64| text(round(v * 100.0));
    // weighed up even for someone idle: the judgement uses up a random number either way
    let low = pf
        .as_ref()
        .is_some_and(|x| x.rate < x.mean * 0.7 && x.pct + judgement(s, skill) < 0.1);
    let why = match &pf {
        _ if idle => Some("did next to no work in probation".to_owned()),
        Some(x) if low => Some(format!(
            "output at the {}th percentile of {} in their department",
            percent(x.pct),
            x.peers + 1.0
        )),
        Some(x) if pay > 1.3 && x.pct < 0.2 => Some(format!(
            "paid {}% over market with output in the bottom fifth",
            percent(pay - 1.0)
        )),
        _ => None,
    };
    let names = || [("f", f.clone().into()), ("n", n.clone().into())];
    let Some(why) = why else {
        let note = pf.map_or_else(
            || "Too new to compare with peers".to_owned(),
            |x| {
                format!(
                    "Output at the {}th percentile of {} in their department",
                    percent(x.pct),
                    x.peers + 1.0
                )
            },
        );
        let head = msg("{{f}} confirmed {{n}} after probation", &names());
        let body = msg(
            "{{note}}; paid {{v1}}% of market. Delegated: probation reviews.",
            &[("note", note.into()), ("v1", round(pay * 100.0).into())],
        );
        feed(s, "", head, body, None, None);
        return true;
    };
    let r = let_go(s, &id).unwrap_or_default();
    review.by = by;
    review.why.clone_from(&why);
    record_review(s, &id, review);
    let head = msg("{{f}} ended {{n}}'s probation", &names());
    let body = msg(
        "{{n}} {{why}}. {{r}} The evidence is in Team → Leavers. Delegated: probation reviews.",
        &[
            ("n", n.clone().into()),
            ("why", why.into()),
            ("r", r.into()),
        ],
    );
    feed(s, "", head, body, None, None);
    true
}
