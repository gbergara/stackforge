//! Every company you bought, merged with, sold or closed, one record for each. What older saves don't keep is worked
//! out from the subsidiaries, products and people that came with them.
use serde::Serialize;

use crate::companies::reason;
use crate::crew::is_founder;
use crate::js::text;
use crate::json::Num;
use crate::outsourcing::is_outsourcing;
use crate::state::{GameState, MaEvent, Sub};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Deal {
    pub key: String,
    /// the company's name, or what it did; can be empty
    pub target_name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub target_cc: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub target_city: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub founded: Option<Num>,
    #[serde(skip_serializing_if = "Option::is_none")]
    buyer: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub what: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub price: Option<Num>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rationale: Option<String>,
    pub day: Num,
    status: &'static str,
    pub product_ids: Vec<String>,
    pub product_names: Vec<String>,
    product_count: Num,
    #[serde(skip_serializing_if = "Option::is_none")]
    team_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub team_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    office_id: Option<String>,
    employee_ids: Vec<String>,
    /// the oldest first
    pub events: Vec<MaEvent>,
}

fn known(x: Option<&String>) -> Option<&String> {
    x.filter(|x| !x.is_empty())
}
fn add_to(list: &mut Option<Vec<String>>, x: &str) {
    let all = list.get_or_insert_default();
    if !all.iter().any(|y| y == x) {
        all.push(x.to_owned());
    }
}
fn size(list: &Option<Vec<String>>) -> f64 {
    list.as_ref().map_or(0.0, |x| x.len() as f64)
}
/// Everything that happened with each company, by its key.
struct Records(Vec<(String, Vec<MaEvent>)>);
impl Records {
    fn add(&mut self, key: String, e: MaEvent) {
        match self.0.iter_mut().find(|d| d.0 == key) {
            Some(d) => d.1.push(e),
            None => self.0.push((key, vec![e])),
        }
    }
    fn events(&self) -> impl Iterator<Item = &MaEvent> {
        self.0.iter().flat_map(|d| &d.1)
    }
    fn first(&mut self, key: &str) -> Option<&mut MaEvent> {
        self.0.iter_mut().find(|d| d.0 == key)?.1.first_mut()
    }
}

fn subsidiary(s: &GameState, x: &Sub) -> MaEvent {
    let items = x.items.as_deref();
    let names = items.unwrap_or_default().iter().map(|t| t.name.clone());
    MaEvent {
        id: format!("ma-derived-{}", x.id),
        day: x.since,
        kind: "bought".into(),
        target_id: Some(x.id.clone()),
        target_name: Some(x.name.clone()),
        target_cc: x.cc.clone(),
        target_city: x.city.clone(),
        founded: Some(x.founded.unwrap_or(Num((*x.since - 365.0 * 4.0).max(0.0)))),
        what: x.what.clone(),
        price: Some(x.paid),
        rev: Some(x.rev),
        heads: Some(x.heads),
        products: Some(x.products),
        product_names: Some(names.collect()),
        product_count: Some(x.products),
        rationale: Some(reason(s, *x.margin, *x.g, *x.products, items)),
        sub_id: Some(x.id.clone()),
        status: Some("subsidiary".into()),
        ..MaEvent::default()
    }
}
/// A merger nobody wrote down: a product or a person that came with a company.
fn merger(s: &GameState, key: &str, day: Num, from: &Option<String>) -> MaEvent {
    let mut all = s.offices.iter();
    let office = all.find(|o| o.lease_to.is_some() && o.since == day);
    MaEvent {
        id: format!("ma-derived-{key}"),
        day,
        kind: "merged".into(),
        target_id: Some(key.to_owned()),
        target_name: from.clone().or_else(|| office.map(|o| o.name.clone())),
        target_city: office.map(|o| o.city.clone()),
        what: match known(from.as_ref()) {
            Some(_) => None,
            None => office.map(|o| o.name.clone()),
        },
        office_id: office.map(|o| o.id.clone()),
        status: Some("merged".into()),
        ..MaEvent::default()
    }
}
fn records(s: &GameState) -> Records {
    let mut all = Records(Vec::new());
    let past = || s.ma_history.iter().flatten();
    for e in past().filter(|e| e.kind != "footprint") {
        let ids = [&e.sub_id, &e.target_id, &e.target_name];
        let key = ids.into_iter().flatten().next().unwrap_or(&e.id);
        all.add(key.clone(), e.clone());
    }
    // an outsourcing company is founded, not bought
    for x in s.subs.iter().flatten().filter(|x| !is_outsourcing(x)) {
        let same = |id: &Option<String>| id.as_ref() == Some(&x.id);
        if !all.events().any(|e| same(&e.sub_id) || same(&e.target_id)) {
            all.add(x.id.clone(), subsidiary(s, x));
        }
    }
    let key_of = |deal: &Option<String>, from: &Option<String>, day: Num| {
        let named = deal.as_ref().or(from.as_ref()).cloned();
        named.unwrap_or_else(|| format!("acq:{}", text(*day)))
    };
    let mut covered: Vec<&String> = past()
        .flat_map(|e| e.product_ids.iter().flatten())
        .collect();
    for p in &s.products {
        let Some(day) = p.acquired.filter(|_| !covered.contains(&&p.id)) else {
            continue;
        };
        covered.push(&p.id);
        let key = key_of(&p.acq_deal, &p.acq_from, day);
        if let Some(e) = all.first(&key) {
            add_to(&mut e.product_ids, &p.id);
            add_to(&mut e.product_names, &p.name);
            let n = e.product_count.map_or(0.0, |n| n.0);
            e.product_count = Some(Num(n.max(size(&e.product_ids))));
            continue;
        }
        let with = s.people.iter().filter(|x| {
            let from = known(x.acq_from.as_ref());
            let other = known(x.acq_deal.as_ref());
            x.acquired == Some(day)
                && (x.acq_deal.as_ref() == Some(&key)
                    || (other.is_none() && (from.is_none() || x.acq_from == p.acq_from)))
        });
        let e = MaEvent {
            product_ids: Some(vec![p.id.clone()]),
            product_names: Some(vec![p.name.clone()]),
            product_count: Some(Num(1.0)),
            employee_ids: Some(with.map(|x| x.id.clone()).collect()),
            ..merger(s, &key, day, &p.acq_from)
        };
        all.add(key, e);
    }
    for p in s.people.iter().filter(|p| !is_founder(p)) {
        let Some(day) = p.acquired else { continue };
        let has = |e: &MaEvent| e.employee_ids.iter().flatten().any(|id| *id == p.id);
        if all.events().any(has) {
            continue;
        }
        let key = key_of(&p.acq_deal, &p.acq_from, day);
        if let Some(e) = all.first(&key) {
            add_to(&mut e.employee_ids, &p.id);
            continue;
        }
        let team = s.teams.iter().find(|t| t.members.contains(&p.id));
        let e = MaEvent {
            employee_ids: Some(vec![p.id.clone()]),
            team_name: team.map(|t| t.name.clone()),
            ..merger(s, &key, day, &p.acq_from)
        };
        all.add(key, e);
    }
    all
}
fn deal(s: &GameState, key: String, mut events: Vec<MaEvent>) -> Deal {
    events.sort_by(|a, b| a.day.total_cmp(&b.day));
    let all = &events;
    let first = |f: fn(&MaEvent) -> &Option<String>| -> Option<String> {
        all.iter().find_map(|e| known(f(e).as_ref())).cloned()
    };
    let each = |f: fn(&MaEvent) -> &Option<Vec<String>>| {
        let mut out = None;
        for x in all.iter().flat_map(|e| f(e).iter().flatten()) {
            add_to(&mut out, x);
        }
        out.unwrap_or_default()
    };
    let had = |k: &str| all.iter().any(|e| e.kind == k);
    let price = || {
        let deals = all.iter().rev();
        let mut deals = deals.filter(|e| matches!(e.kind.as_str(), "bought" | "merged"));
        deals.find_map(|e| e.price)
    };
    let count = |e: &MaEvent| {
        let listed = size(&e.product_ids).max(size(&e.product_names));
        let most = listed.max(e.products.map_or(0.0, |n| n.0));
        e.product_count.map_or(most, |n| n.0)
    };
    let product_ids = each(|e| &e.product_ids);
    let ours = product_ids
        .iter()
        .any(|id| s.products.iter().any(|p| p.id == *id));
    let owned = |id: &String| s.subs.iter().flatten().any(|x| x.id == *id);
    let what = first(|e| &e.what);
    Deal {
        key,
        target_name: first(|e| &e.target_name)
            .or_else(|| what.clone())
            .unwrap_or_default(),
        target_cc: first(|e| &e.target_cc),
        target_city: first(|e| &e.target_city),
        founded: all.iter().find_map(|e| e.founded),
        buyer: first(|e| &e.buyer),
        what,
        price: price().or_else(|| all.iter().find_map(|e| e.price)),
        rationale: first(|e| &e.rationale),
        day: all.first().map_or(Num(0.0), |e| e.day),
        status: if had("sold") {
            "sold"
        } else if had("closed") {
            "closed"
        } else if had("merged") || ours {
            "integrated"
        } else if all.iter().filter_map(|e| e.sub_id.as_ref()).any(owned) {
            "subsidiary"
        } else {
            "closed"
        },
        product_names: each(|e| &e.product_names),
        product_count: Num(all.iter().map(count).fold(0.0, f64::max)),
        product_ids,
        team_id: first(|e| &e.team_id),
        team_name: first(|e| &e.team_name),
        office_id: first(|e| &e.office_id),
        employee_ids: each(|e| &e.employee_ids),
        events,
    }
}
/// The newest first.
pub fn deals(s: &GameState) -> Vec<Deal> {
    let all = records(s).0.into_iter();
    let mut all: Vec<Deal> = all.map(|(key, events)| deal(s, key, events)).collect();
    all.sort_by(|a, b| {
        let later = b.day.total_cmp(&a.day);
        later.then_with(|| a.target_name.cmp(&b.target_name))
    });
    all
}
