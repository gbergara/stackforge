//! What a product is built on, and moving one part of it to something else (`src/engine/migration.ts`).
use crate::actions::Reply;
use crate::feed::{Value, feed, msg};
use crate::js::round;
use crate::json::Num;
use crate::research::is_done;
use crate::state::{GameState, Product, ProductLegacy, ProductMig, ProductStack, Task};
use crate::tables::{StackOption, tables};

pub const GROUPS: [&str; 5] = ["backend", "frontend", "client", "db", "host"];

impl ProductStack {
    pub fn part(&self, group: &str) -> Option<&str> {
        match group {
            "backend" => &self.backend,
            "frontend" => &self.frontend,
            "client" => &self.client,
            "db" => &self.db,
            _ => &self.host,
        }
        .as_deref()
    }
    pub fn set(&mut self, group: &str, v: &str) -> Option<String> {
        let part = match group {
            "backend" => &mut self.backend,
            "frontend" => &mut self.frontend,
            "client" => &mut self.client,
            "db" => &mut self.db,
            _ => &mut self.host,
        };
        part.replace(v.to_owned())
    }
    pub fn options(&self) -> impl Iterator<Item = &'static StackOption> {
        let used = GROUPS.map(|g| tables().stack(g, self.part(g)));
        used.into_iter().flatten().filter(|o| o.v != "none")
    }
    /// Average performance and reliability of its parts, out of 100.
    pub fn quality(&self) -> f64 {
        let n = self.options().count().max(1) as f64;
        round(self.options().fold(0.0, |a, o| a + (o.pf + o.rl) * 5.0) / n)
    }
}

/// Hidden bugs a shipped feature brings when its part of the stack is rewritten.
fn regressions(group: &str) -> f64 {
    match group {
        "frontend" => 0.8,
        "db" => 0.6,
        "host" => 0.4,
        _ => 1.0,
    }
}

/// Finishes a product's move once all its tasks are done.
pub fn migration(s: &mut GameState, product: usize) {
    let day = s.day;
    let p = &mut s.products[product];
    let done = |m: &&crate::state::ProductMig| !m.tasks.iter().any(|t| *t.done < *t.total);
    let Some(m) = p.mig.as_ref().filter(done) else {
        return;
    };
    let Some(to) = tables().stack(&m.g, Some(&m.to)) else {
        return;
    };
    let tested = m.tasks.iter().find(|t| t.kind == "QA");
    let tested = tested.is_some_and(|t| *t.total >= 1.5);
    let before = p.stack_quality;
    let shipped = p.features.iter().filter(|f| f.status == "done").count() as f64;
    let from = p
        .stack
        .set(&to.g, &to.v)
        .filter(|f| !f.is_empty() && f != "none");
    let used = to.g == "client" && p.stage == "live" && *p.users > 0.0;
    if let Some(from) = from.filter(|_| used) {
        // [#125] people keep the old version for a while
        p.legacy = Some(ProductLegacy {
            from,
            start: day,
            share: Num(1.0),
            off: None,
        });
    }
    p.tech.set(&to.g, &to.skill);
    p.stack_quality = Num(p.stack.quality());
    let kept = match to.g.as_str() {
        "host" => None,
        "db" => Some(0.85),
        _ => Some(0.55),
    };
    if let Some(kept) = kept {
        p.debt = Num(round(*p.debt * kept));
    }
    *p.latent += shipped * 0.5 * regressions(&to.g) * if tested { 1.0 } else { 2.0 };
    p.mig = None;
    let (name, after) = (p.name.clone(), *p.stack_quality);
    let debt = match kept {
        Some(_) => msg(" The rewritten code shed much of the debt.", &[]).into(),
        None => "".into(),
    };
    feed(
        s,
        "good",
        msg(
            "{{name}} now runs on {{l}}",
            &[("name", name.into()), ("l", to.l.as_str().into())],
        ),
        msg(
            "Code quality {{before}} → {{stackQuality}}.{{v2}} Expect a few regressions over the next weeks.",
            &[
                ("before", before.0.into()),
                ("stackQuality", after.into()),
                ("v2", debt),
            ],
        ),
        None,
        None,
    );
}

/// Days people get to leave an old version.
const NOTICE: f64 = 90.0;

/// Person-days to move a part of the stack, and to test it.
pub fn effort(p: &Product, group: &str) -> (f64, f64) {
    let shipped = p.features.iter().filter(|f| f.status == "done").count() as f64;
    // [#102] hosting is a rehost, the cheapest migration: copy the files and the database, point the domain, test
    if group == "host" {
        let main = round((0.5 + 0.05 * shipped) * 4.0) / 4.0;
        return (main, (round(main * 0.3 * 4.0) / 4.0).max(0.25));
    }
    let weight = match group {
        "frontend" => 0.8,
        "db" => 0.6,
        _ => 1.0,
    };
    let main = round((4.0 + 1.6 * shipped) * weight * 2.0) / 2.0;
    (main, (round(main * 0.3 * 2.0) / 2.0).max(1.5))
}
/// What a part of a product could move to this year.
pub fn options<'a>(
    s: &GameState,
    p: &'a Product,
    group: &'a str,
) -> impl Iterator<Item = &'static StackOption> + 'a {
    let y = s.year();
    let now = p.stack.part(group).filter(|v| *v != "none");
    let all = tables().stacks.iter().filter(move |o| o.g == group);
    all.filter(move |o| o.yr <= y && o.v != "none" && now.is_some_and(|now| now != o.v))
}
/// The code quality a product would have with one part swapped.
pub fn quality_with(p: &Product, group: &str, to: &str) -> f64 {
    let mut stack = p.stack.clone();
    stack.set(group, to);
    stack.quality()
}
/// Starts moving a part of a product to something else.
pub fn migrate(s: &mut GameState, id: &str, group: &str, to: &str) -> Reply {
    let i = s.products.iter().position(|p| p.id == id)?;
    let p = &s.products[i];
    let name = ("name", Value::from(p.name.as_str()));
    if let Some(m) = &p.mig {
        let short = tables().stack(&m.g, Some(&m.to)).map_or("", |o| &o.short);
        return Some(msg(
            "{{name}} is already moving its {{g}} to {{short}}.",
            &[name, ("g", m.g.as_str().into()), ("short", short.into())],
        ));
    }
    let Some(o) = options(s, p, group).find(|o| o.v == to) else {
        return Some(msg("That technology isn't available.", &[]));
    };
    // [M121] a target you studied takes a quarter less
    let known = is_done(s, &format!("{group}:{to}"));
    let less = if known { 0.75 } else { 1.0 };
    let (main, qa) = effort(p, group);
    let (main, qa) = (main * less, qa * less);
    let kind = match group {
        "frontend" => "Frontend",
        "client" => "Mobile",
        "host" => "Ops",
        _ => "Backend",
    };
    let work = Task {
        id: s.uid("t"),
        kind: kind.into(),
        tech: Some(o.skill.clone()),
        total: Num(main),
        db: (group == "db").then_some(true),
        ..Task::default()
    };
    let test = Task {
        id: s.uid("t"),
        kind: "QA".into(),
        total: Num(qa),
        ..Task::default()
    };
    let start = s.day;
    s.products[i].mig = Some(ProductMig {
        g: group.into(),
        to: to.into(),
        start,
        tasks: vec![work, test],
        ..ProductMig::default()
    });
    let days = round(main + qa).max(1.0);
    let (g, l) = (("g", group.into()), ("l", o.l.as_str().into()));
    Some(if days == 1.0 {
        msg(
            "{{name}}: moving the {{g}} to {{l}}. About a person-day, alongside feature work.",
            &[name, g, l],
        )
    } else {
        msg(
            "{{name}}: moving the {{g}} to {{l}}. About {{v3}} person-days, alongside feature work.",
            &[name, g, l, ("v3", days.into())],
        )
    })
}
/// Gives a move up.
pub fn abandon(s: &mut GameState, id: &str) -> Reply {
    let p = s.products.iter_mut().find(|p| p.id == id)?;
    let m = p.mig.take()?;
    let short = tables().stack(&m.g, Some(&m.to)).map_or("", |o| &o.short);
    Some(msg(
        "Move to {{short}} abandoned. The work done is lost.",
        &[("short", short.into())],
    ))
}
/// Tells the people on a product's old version that it ends in 90 days.
pub fn end_old_version(s: &mut GameState, id: &str) -> Reply {
    let day = *s.day;
    let p = s.products.iter_mut().find(|p| p.id == id);
    let Some((p, users)) = p.and_then(|p| {
        let on = p.legacy.as_ref().map(|l| round(*p.users * *l.share))?;
        Some((p, on))
    }) else {
        return Some(msg("No old version is running.", &[]));
    };
    let name = ("name", Value::from(p.name.as_str()));
    let old = p.legacy.as_mut()?;
    if let Some(off) = old.off {
        return Some(msg(
            "Already switching off on day {{v0}}.",
            &[("v0", (*off).into())],
        ));
    }
    old.off = Some(Num(day + NOTICE));
    let head = msg(
        "{{name}}: the old version will be switched off",
        std::slice::from_ref(&name),
    );
    let body = msg(
        "Notice given: in {{v0}} days. {{v1}} users are still on it.",
        &[("v0", NOTICE.into()), ("v1", users.into())],
    );
    feed(s, "", head, body, None, None);
    Some(msg(
        "The old version of {{name}} switches off in {{v0}} days.",
        &[name, ("v0", NOTICE.into())],
    ))
}
