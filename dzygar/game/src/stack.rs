//! What a product is built on, and moving one part of it to something else (`src/engine/migration.ts`).
use crate::feed::{feed, msg};
use crate::js::round;
use crate::json::Num;
use crate::state::{GameState, ProductLegacy, ProductStack};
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
