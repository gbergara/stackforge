//! Port of `src/engine/data/skills.ts`: thirteen skills per person, kept in step with the older values.
use crate::data::{FAMILY, KEEP, ROLES, Role};
use crate::json::Num;
use crate::state::{ExitRecSnapSkills as Stored, Person};

pub type Skills = [f64; 13];

/// A role with the sums every conversion needs.
pub struct RoleInfo {
    pub role: &'static Role,
    /// Highest importance among each family's convertible skills.
    top: [f64; 4],
    /// Σ importance² / top for each family.
    norm: [f64; 4],
}

fn converts(f: usize) -> impl Iterator<Item = usize> {
    (0..13).filter(move |k| FAMILY[*k] == f && KEEP[*k].is_none())
}

pub struct Roles(Vec<(&'static str, RoleInfo)>);

impl Default for Roles {
    fn default() -> Self {
        Self(
            ROLES
                .iter()
                .map(|(id, role)| (*id, RoleInfo::new(role)))
                .collect(),
        )
    }
}

impl Roles {
    /// Where a role is in the list; unknown roles count as the first, a developer.
    pub fn index(&self, id: &str) -> usize {
        self.0.iter().position(|(r, _)| *r == id).unwrap_or(0)
    }
    pub fn len(&self) -> usize {
        self.0.len()
    }
    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }
    pub fn get(&self, i: usize) -> &RoleInfo {
        &self.0[i].1
    }
}

impl RoleInfo {
    fn new(role: &'static Role) -> Self {
        let im = &role.importance;
        let top = [0, 1, 2, 3].map(|f| converts(f).map(|k| im[k]).fold(f64::MIN, f64::max));
        let norm = [0, 1, 2, 3].map(|f| converts(f).fold(0.0, |a, k| a + (im[k] * im[k]) / top[f]));
        Self { role, top, norm }
    }

    /// A family's summary of its skills.
    fn family(&self, x: &Skills, f: usize) -> f64 {
        converts(f).fold(0.0, |a, k| a + x[k] * self.role.importance[k]) / self.norm[f]
    }

    fn older_value(&self, p: &Person, k: usize) -> f64 {
        match KEEP[k] {
            Some(old) => kept(p, old).unwrap_or(0.0),
            None => {
                let f = FAMILY[k];
                (*p.sk[f] * (self.role.importance[k] / self.top[f])).min(100.0)
            }
        }
    }

    pub fn all_older_values(&self, p: &Person) -> Skills {
        core::array::from_fn(|k| self.older_value(p, k))
    }
}

fn kept(p: &Person, old: usize) -> Option<f64> {
    match old {
        0 => p.care.map(|v| v.0),
        1 => Some(p.lead.0),
        2 => p.rel.map(|v| v.0),
        3 => p.sec.map(|v| v.0),
        _ => p.db.map(|v| v.0),
    }
}

fn set_kept(p: &mut Person, old: usize, v: f64) {
    let v = Num(v);
    match old {
        0 => p.care = Some(v),
        1 => p.lead = v,
        2 => p.rel = Some(v),
        3 => p.sec = Some(v),
        _ => p.db = Some(v),
    }
}

macro_rules! by_number {
    ($($field:ident),*) => {
        pub fn read(s: &Stored) -> [Option<Num>; 13] {
            [$(s.$field),*]
        }
        fn write(x: &Skills) -> Stored {
            let [$($field),*] = x.map(|v| Some(Num(v)));
            Stored { $($field),* }
        }
    };
}
by_number!(
    prog, test, design, ops, rel, db, sec, sales, mkt, serv, mgmt, fin, law
);

/// Bring a person's skills in step with whatever changed their older values, and return them.
pub fn sync(p: &mut Person, r: &RoleInfo) -> Skills {
    let Some(stored) = &p.skills else {
        let x = r.all_older_values(p);
        p.skills = Some(write(&x));
        return x;
    };
    let stored = read(stored);
    let mut x: Skills = core::array::from_fn(|k| match KEEP[k] {
        Some(old) => kept(p, old).or(stored[k].map(|v| v.0)).unwrap_or(0.0),
        None => stored[k].map_or_else(|| r.older_value(p, k), |v| v.0),
    });
    for f in 0..4 {
        let (want, now) = (*p.sk[f], r.family(&x, f));
        if (now - want).abs() < 1e-9 {
            continue;
        }
        if now > 0.0 {
            if converts(f).any(|k| (x[k] * want) / now > 100.0) {
                scale_family(&mut x, r, f, want);
            } else {
                for k in converts(f) {
                    x[k] = (x[k] * want) / now;
                }
            }
        } else {
            for k in converts(f) {
                x[k] = r.older_value(p, k);
            }
        }
    }
    p.skills = Some(write(&x));
    x
}

/// Scales a family's skills in proportion until its summary equals a value. What a skill at 100 can't take goes to the
/// others at once (water-filling), so doing it again changes nothing.
fn scale_family(x: &mut Skills, r: &RoleInfo, f: usize, want: f64) {
    let im = &r.role.importance;
    let mut free: Vec<usize> = converts(f).collect();
    let mut left = want * r.norm[f];
    loop {
        let sum = free.iter().fold(0.0, |a, k| a + x[*k] * im[*k]);
        if sum <= 0.0 {
            return;
        }
        let (over, fits): (Vec<usize>, Vec<usize>) =
            free.iter().partition(|k| (x[**k] * left) / sum > 100.0);
        if over.is_empty() {
            for k in fits {
                x[k] = (x[k] * left) / sum;
            }
            return;
        }
        for k in over {
            x[k] = 100.0;
            left -= 100.0 * im[k];
        }
        free = fits;
    }
}

/// Practice on named skills (Newell & Rosenbloom 1981), with transfer to the rest of the family (Thorndike &
/// Woodworth 1901). Returns how much each family moved.
pub fn train(p: &mut Person, r: &RoleInfo, w: &[(usize, f64)], rate: f64) -> [f64; 4] {
    let mut x = sync(p, r);
    let before = p.sk.map(|v| v.0);
    let mut touched = [false; 4];
    for &(k, wt) in w.iter().filter(|(_, wt)| *wt != 0.0) {
        x[k] = (x[k] + (rate * wt * (100.0 - x[k])) / 100.0).min(100.0);
        match KEEP[k] {
            Some(old) => set_kept(p, old, x[k]),
            None => touched[FAMILY[k]] = true,
        }
    }
    let im = &r.role.importance;
    for f in (0..4).filter(|f| touched[*f]) {
        let share = w
            .iter()
            .filter(|(k, _)| FAMILY[*k] == f && KEEP[*k].is_none())
            .fold(0.0, |a, (_, wt)| a + wt);
        let want = (before[f] + (rate * share * (100.0 - before[f])) / 100.0).min(100.0);
        let now = r.family(&x, f);
        let rest = || converts(f).filter(|k| !w.iter().any(|(j, wt)| j == k && *wt != 0.0));
        let sum = rest().fold(0.0, |a, k| a + im[k]);
        if want > now && sum > 0.0 {
            let d = ((want - now) * r.norm[f]) / sum;
            for k in rest() {
                x[k] = (x[k] + d).min(100.0);
            }
        }
        p.sk[f] = Num(r.family(&x, f).min(100.0));
    }
    p.skills = Some(write(&x));
    core::array::from_fn(|f| *p.sk[f] - before[f])
}
