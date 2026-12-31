//! What someone is doing today, in words (`src/engine/activity.ts`). Labels are English; the game translates them.
use crate::feed::FeedText;
use crate::json::Num;
use crate::state::{Activity, ActivityDetail, ActivityTarget, TaskContext};

/// The start of a detail: its kind, the rest empty.
pub fn detail(kind: &str) -> ActivityDetail {
    ActivityDetail {
        kind: kind.to_owned(),
        ..Default::default()
    }
}
/// An activity with its label worked out; set the task, output and what it trains on top.
pub fn activity(target: Option<ActivityTarget>, detail: ActivityDetail, share: f64) -> Activity {
    Activity {
        label: label(&detail),
        detail: Some(detail),
        target,
        share: Num(share),
        ..Default::default()
    }
}
/// A target without a product or client: business development, leading, the day job.
pub fn general(kind: &str) -> ActivityTarget {
    ActivityTarget {
        kind: kind.to_owned(),
        id: None,
    }
}

fn work_on(c: &TaskContext) -> String {
    let product = c.product.as_deref().unwrap_or_default();
    match (&c.client, &c.migration, &c.feature) {
        (Some(client), ..) => client.clone(),
        (_, Some(to), _) => {
            let to = if to.is_empty() { "new tech" } else { to };
            format!("Moving {product} to {to}")
        }
        (.., feature) => format!("{} · {product}", feature.as_deref().unwrap_or("Feature")),
    }
}

fn label(d: &ActivityDetail) -> String {
    let or = |v: &Option<String>| v.clone().unwrap_or_default();
    let (product, client) = (or(&d.product), or(&d.client));
    let n = |v: Option<Num>| v.map_or(0.0, |v| v.0);
    let named = |v: &Option<String>, with: &str, without: &str| match v.as_deref() {
        Some(t) if !t.is_empty() => format!("{with}: {t}"),
        _ => without.to_owned(),
    };
    match d.kind.as_str() {
        "sales" => format!("Sales: {product}"),
        "marketing" => format!("Marketing: {product}"),
        "support" => format!("Support: {product}"),
        "ops" => format!("Operations: {product}"),
        "sre" => format!("Reliability engineering: {product}"),
        "sec" => format!("Security: {product}"),
        "bugs" => format!("Fixing bugs: {product}"),
        "refactor" => format!("Refactoring: {product}"),
        "account" => format!("Account management: {client}"),
        "employer" => format!("Day job: {client}"),
        "placed" => format!("At the client: {client}"),
        "paperwork" => "Paperwork: tax returns".into(),
        "finance" => "Finance: books, forecasts and collections".into(),
        "brand" => "Marketing: company brand".into(),
        "prospecting" => "Business development: looking for clients".into(),
        "bizdev" => "Business development: finding clients".into(),
        "hr" => match n(d.openings) {
            0.0 => "HR: onboarding, reviews, stay interviews".into(),
            1.0 => "Recruiting for 1 open role, and HR".into(),
            open => format!("Recruiting for {open} open roles, and HR"),
        },
        "research" => named(&d.topic, "Research", "Research: done"),
        "innovation" => named(&d.topic, "Innovation time", "Innovation time: research"),
        "strategy" => named(
            &d.title.as_ref().map(FeedText::plain),
            "Strategy",
            "Setting the company's strategy",
        ),
        "legal" => match (n(d.pending), n(d.contractors)) {
            (0.0, 0.0) => "Legal: contracts, compliance and IP".into(),
            (0.0, b2b) => format!("Legal: reviewing {b2b} contractor agreements"),
            (1.0, _) => "Legal: registering a subsidiary".into(),
            (more, _) => format!("Legal: registering {more} subsidiaries"),
        },
        "department" => {
            let department = or(&d.department);
            match n(d.count) {
                0.0 => format!("Running {department} for the whole company"),
                1.0 => format!("Leading {department} (1 person)"),
                count => format!("Leading {department} ({count} people)"),
            }
        }
        "lead" => format!("Leading {}", or(&d.team)),
        "switch" => format!("Switching between {} projects", n(d.count)),
        "waiting" => {
            let work = d.context.as_ref().map(work_on).unwrap_or_default();
            let tasks = d.tasks.as_deref().unwrap_or_default().join(", ");
            if d.busy == Some(true) {
                format!("{work} · waiting: colleagues are on the {tasks} left")
            } else {
                format!("{work} · waiting: what's left ({tasks}) isn't work their role does")
            }
        }
        "task" => {
            let work = d.context.as_ref().map(work_on).unwrap_or_default();
            let mut task = or(&d.task);
            if let Some(tech) = d.tech.iter().flatten().find(|t| !t.is_empty()) {
                task = format!("{task} ({tech})");
            }
            match d.pace {
                Some(pace) => format!("{work} · {task} · side skill, {}% pace", pace.0),
                None => format!("{work} · {task}"),
            }
        }
        _ => crate::data::TEACHING.into(),
    }
}

/// The line of someone's work record an activity counts towards.
pub fn record_line(a: &Activity) -> Option<&'static str> {
    let target = a.target.as_ref()?;
    let kind = a.detail.as_ref().map_or("", |d| d.kind.as_str());
    Some(match (target.kind.as_str(), kind) {
        ("employer", _) => return None,
        ("lead", _) => "Leading the team",
        ("contract", "account") => "Account management",
        ("contract", _) => "Client delivery",
        (_, "finance") => "Finance",
        ("bizdev", "brand") => "Brand marketing",
        ("bizdev", _) => "New business",
        (_, "sales") => "Sales",
        (_, "marketing") => "Marketing",
        (_, "support") => "Customer support",
        (_, "ops") => "Running servers",
        (_, "sre") => "Reliability engineering",
        (_, "sec") => "Security",
        (_, "refactor") => "Refactoring",
        (_, "bugs") => "Bug fixing",
        _ => match a.task.as_deref() {
            Some("QA") => "Testing",
            Some("Design") => "Design",
            _ => "Feature work",
        },
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_job_counts_by_what_was_done_on_it_and_not_by_its_name() {
        let on = |target: &str, kind: &str| {
            let text = format!(
                r#"{{"target":{{"kind":"{target}","id":"x"}},"detail":{{"kind":"{kind}"}},"label":"Sales: Demo","share":1}}"#
            );
            record_line(&serde_json::from_str(&text).unwrap()).unwrap()
        };
        assert_eq!(on("product", "support"), "Customer support");
        assert_eq!(on("contract", "account"), "Account management");
        assert_eq!(on("contract", "task"), "Client delivery");
    }
}
