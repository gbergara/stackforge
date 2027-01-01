//! Opening a job.
use serde::Deserialize;

use crate::careers::post_title;
use crate::crew::TOP_MANAGER;
use crate::desks::{self, NEARLY, Preferences};
use crate::feed::{FeedText, msg};
use crate::hiring::{blocked, market, seat_taken};
use crate::hr;
use crate::js::{euros, round};
use crate::json::Num;
use crate::money::spend;
use crate::staff::top_role;
use crate::state::{FeedMessage, GameState, JobPost, JobPostBrief, Office};
use crate::tables::tables;

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Brief {
    min_sk: f64,
    max_sal: f64,
    modes: Option<Vec<String>>,
}
/// A job as asked for. A leader or advice posting it (`auto`) finds a desk, or hires remote.
#[derive(Clone, Default, Deserialize)]
pub struct Post {
    pub count: Option<f64>,
    #[serde(default)]
    pub auto: bool,
    pub role: String,
    pub lvl: f64,
    pub sal: f64,
    pub remote: String,
    #[serde(default)]
    pub lang: String,
    pub chan: String,
    pub team: String,
    pub from: Option<String>,
    pub mgr: Option<bool>,
    pub office: Option<String>,
    pub brief: Option<Brief>,
    /// the leaver this hire stands in for
    pub replaces: Option<String>,
    pub src: Option<FeedText>,
    pub rec: Option<String>,
}

/// Desks kept for people whose permits are on their way.
fn promised(s: &GameState, o: &Office) -> f64 {
    let mut n = 0.0;
    for x in s.permits.iter().flatten() {
        if x.kind == "move" && x.office.as_ref() == Some(&o.id) {
            let who = s.people.iter().find(|p| Some(&p.id) == x.pid.as_ref());
            let mode = |p: &crate::state::Person| match p.mode.as_deref() {
                Some("remote") => 1.0,
                m => desks::need(m),
            };
            n += who.map_or(0.0, mode);
        } else if let Some(h) = x.hire.as_ref().filter(|_| x.kind == "hire")
            && h.mode != "remote"
            && h.office.as_ref().unwrap_or(&s.hq) == &o.id
        {
            n += desks::need(Some(&h.mode));
        }
    }
    n
}
/// Desks nobody has or has been promised.
pub fn room(s: &GameState, o: &Office) -> f64 {
    if o.sublet.as_ref().is_some_and(|x| x.whole == Some(true)) {
        return 0.0;
    }
    let here = |j: &&JobPost| j.remote != "remote" && j.office.as_ref().unwrap_or(&s.hq) == &o.id;
    let posts = s.jobs.iter().filter(here).fold(0.0, |a, j| {
        a + desks::need(Some(&j.remote)) * j.count.map_or(1.0, |n| n.0)
    });
    desks::room(s, o) - desks::used(s, o) - posts - promised(s, o)
}
/// Offices with a desk for someone, the emptiest first.
fn with_room<'a>(s: &'a GameState, mode: &str) -> Vec<&'a Office> {
    let all = s.offices.iter().map(|o| (o, room(s, o)));
    let mut all: Vec<_> = all
        .filter(|x| x.1 >= desks::need(Some(mode)) - NEARLY)
        .collect();
    all.sort_by(|a, b| b.1.total_cmp(&a.1));
    all.into_iter().map(|x| x.0).collect()
}

pub struct Place {
    pub remote: String,
    pub office: Option<String>,
    pub from: Option<String>,
}
/// [#298] Where an automatic post hires: a liked country's office with a desk, else remote.
pub fn place(s: &GameState, mode: &str, want: Option<&str>) -> Place {
    let prefs = Preferences::new(s);
    let liked = || {
        let known = |cc: &&String| tables().countries.get(cc).is_some();
        prefs.prefer.iter().find(known).cloned()
    };
    let far = |from| Place {
        remote: "remote".into(),
        office: None,
        from,
    };
    let at = |o: &Office| Place {
        remote: mode.into(),
        office: Some(o.id.clone()),
        from: None,
    };
    if mode == "remote" {
        return far(liked());
    }
    let open = with_room(s, mode);
    if prefs.any() {
        let allowed = |o: &&&Office| prefs.allows(tables().city_country(&o.city));
        return open
            .iter()
            .find(allowed)
            .map_or_else(|| far(liked()), |o| at(o));
    }
    let asked = match want.filter(|w| !w.is_empty()) {
        Some(w) => s.offices.iter().find(|o| o.id == w),
        None => s.headquarters().or(s.offices.first()),
    };
    if let Some(o) = asked.filter(|o| room(s, o) >= desks::need(Some(mode)) - NEARLY) {
        return at(o);
    }
    open.first().map_or_else(|| far(None), |o| at(o))
}
/// Moves an automatic post to where there is a desk.
fn move_to(s: &GameState, o: &mut Post) {
    let to = place(s, &o.remote, o.office.as_deref());
    o.office = to.office;
    o.remote = to.remote;
    if o.from.is_none() {
        o.from = to.from;
    }
}

/// Why a top seat can't be filled again.
pub fn taken(s: &GameState, o: &Post) -> Option<FeedMessage> {
    if let Some(why) = seat_taken(s, &o.role) {
        return Some(why);
    }
    let hiring = |top: String| msg("You're already hiring a {{top}}.", &[("top", top.into())]);
    let seat = top_role(&o.role);
    if seat && s.jobs.iter().any(|j| j.role == o.role) {
        return Some(hiring(o.role.to_uppercase()));
    }
    if o.mgr != Some(true) || o.lvl < TOP_MANAGER {
        return None;
    }
    // one CTO, one CFO…
    let title = |role: &str| post_title(role, TOP_MANAGER, true);
    let top = title(&o.role);
    let has = |p: &&crate::state::Person| {
        p.track == "mgr" && *p.level >= TOP_MANAGER && title(&p.role) == top
    };
    if let Some(who) = s.people.iter().find(has) {
        return Some(msg(
            "You already have a {{top}}: {{name}}.",
            &[
                ("top", top.clone().into()),
                ("name", who.name.clone().into()),
            ],
        ));
    }
    let open = |j: &JobPost| j.mgr == Some(true) && *j.lvl >= TOP_MANAGER && title(&j.role) == top;
    s.jobs.iter().any(open).then(|| hiring(top.clone()))
}

fn as_job(o: &Post) -> JobPost {
    JobPost {
        role: o.role.clone(),
        lvl: Num(o.lvl),
        sal: Num(o.sal),
        remote: o.remote.clone(),
        lang: o.lang.clone(),
        chan: o.chan.clone(),
        team: o.team.clone(),
        office: o.office.clone(),
        from: o.from.clone(),
        mgr: o.mgr,
        src: o.src.clone(),
        rec: o.rec.clone(),
        ..JobPost::default()
    }
}
fn pays(s: &GameState, o: &Post) -> f64 {
    let from = o.from.as_deref();
    market(s, &as_job(o), &o.remote, from)
}

/// A post for a C-level: they lead a department from outside the teams, so it belongs to none (`crew::is_c_level`).
pub fn c_level(role: &str, lvl: f64, mgr: Option<bool>) -> bool {
    top_role(role) || (mgr == Some(true) && lvl >= TOP_MANAGER)
}
pub fn c_level_post(j: &JobPost) -> bool {
    c_level(&j.role, *j.lvl, j.mgr)
}
/// Opens the job, or says why not.
pub fn post_job(s: &mut GameState, mut o: Post) -> Result<(), FeedMessage> {
    let no = |key: &str| Err(msg(key, &[]));
    if !o.lang.is_empty() {
        match tables().tech_years.get(&o.lang) {
            // older callers used a language code in place of a tool
            None => o.lang.clear(),
            Some(y) if *y > s.year() => return no("That tool is unavailable this year."),
            Some(_) => {}
        }
    }
    if c_level(&o.role, o.lvl, o.mgr) {
        o.team.clear();
    } else if !s.teams.iter().any(|t| t.id == o.team) {
        let Some(t) = s.teams.first() else {
            return no("You have no team to hire into.");
        };
        o.team = t.id.clone();
    }
    if o.auto {
        move_to(s, &mut o);
        let far = o.remote == "remote" || blocked(s, &o.remote).is_none();
        if !far && blocked(s, "remote").is_none() {
            o.remote = "remote".into();
            o.office = None;
        }
    }
    if let Some(why) = blocked(s, &o.remote).or_else(|| taken(s, &o)) {
        return Err(why);
    }
    let manager = o.mgr == Some(true);
    let single = (manager && o.lvl >= 3.0) || top_role(&o.role);
    let n = if single {
        1.0
    } else {
        round(o.count.unwrap_or(1.0)).clamp(1.0, 20.0)
    };
    let Some(ch) = tables().channels.get(&o.chan) else {
        return no("Pick a channel.");
    };
    let recruits = hr::capacity(s, "people").cap != 0.0;
    if o.chan == "inhouse" && !recruits {
        return no("You have no recruiter to source this. Hire one, or post on a job board.");
    }
    if o.auto {
        o.sal = pays(s, &o);
    }
    let floor = (round((pays(s, &o) * 0.4) / 50.0) * 50.0).max(50.0);
    if o.sal < floor {
        return Err(msg(
            "Set a monthly salary of at least {{v0}} (40% of the market here).",
            &[("v0", euros(floor).into())],
        ));
    }
    if o.remote == "onsite" && o.from.as_ref().is_some_and(|f| !f.is_empty()) {
        o.from = None;
    }
    desk(s, &mut o, n)?;
    if *s.cash < ch.cost {
        return no("Not enough cash to post this.");
    }
    let note = format!("Job post: {}", post_title(&o.role, o.lvl, manager));
    spend(s, "Recruiting|Job posts", ch.cost, note, false);
    if !(manager && o.lvl >= 3.0) {
        o.mgr = None;
    }
    let brief = o.brief.as_ref().filter(|_| recruits).map(|b| {
        let mut modes = vec![o.remote.clone()];
        for m in b.modes.iter().flatten() {
            if !modes.contains(m) {
                modes.push(m.clone());
            }
        }
        JobPostBrief {
            min_sk: Num(round(b.min_sk).clamp(0.0, 100.0)),
            max_sal: Num(round(b.max_sal).max(o.sal)),
            day: s.day,
            modes: Some(modes),
            ..JobPostBrief::default()
        }
    });
    let job = JobPost {
        id: s.uid("j"),
        count: (n > 1.0).then_some(Num(n)),
        brief,
        posted: s.day,
        ..as_job(&o)
    };
    s.jobs.insert(0, job);
    Ok(())
}
/// [M88, M119] Posts that aren't remote need a free desk in their office.
fn desk(s: &GameState, o: &mut Post, n: f64) -> Result<(), FeedMessage> {
    let by = |id: &str| s.offices.iter().find(|x| x.id == id);
    let want = by(o.office.as_deref().unwrap_or(&s.hq));
    if o.remote == "remote" {
        o.office = None;
        return Ok(());
    }
    let whole = |at: &Office| at.sublet.clone().filter(|x| x.whole == Some(true));
    if let Some((at, x)) = want.and_then(|at| Some((at, whole(at)?))) {
        return Err(msg(
            "{{name}} is let to {{who}}.",
            &[
                ("name", crate::offices::name(at).into()),
                ("who", x.who.into()),
            ],
        ));
    }
    if s.offices.is_empty() {
        return Ok(());
    }
    let each = if o.auto { 1.0 } else { n };
    let needs = desks::need(Some(&o.remote)) * each;
    if want.is_some_and(|w| room(s, w) >= needs - NEARLY) {
        return Ok(());
    }
    if o.auto {
        move_to(s, o);
        return Ok(());
    }
    let open: Vec<&str> = with_room(s, &o.remote)
        .iter()
        .map(|x| x.name.as_str())
        .collect();
    if open.is_empty() {
        return Err(msg(
            "No office has a free desk (counting the posts already hiring). Lease more desks, or post it remote.",
            &[],
        ));
    }
    let full = want.map_or_else(
        || msg("That office", &[]).into(),
        |w| w.name.as_str().into(),
    );
    Err(msg(
        "{{v0}} is full (counting the posts already hiring for it). Pick {{v1}}, or post it remote.",
        &[("v0", full), ("v1", open.join(" or ").into())],
    ))
}
/// [M118] Notes that someone who left, or is leaving, is being replaced.
pub fn replaced(s: &mut GameState, key: &str) {
    let is = |id: &str, d: f64| format!("{id}@{}", crate::js::text(d)) == key;
    if let Some(e) = s.exits.iter_mut().flatten().find(|e| is(&e.id, *e.d)) {
        e.replaced = Some(true);
        return;
    }
    let leaves = |p: &&mut crate::state::Person| p.notice.is_some_and(|d| is(&p.id, *d));
    if let Some(p) = s.people.iter_mut().find(leaves) {
        p.replacing = Some(true);
    }
}
