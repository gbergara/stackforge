// [#321] Full Rust/WASM challenger for the isolated columnar Workforce prototype.
// Mirrors src/engine/workforce.ts: chunked typed columns, stable IDs, incremental role/team/office buckets,
// lazy row reads, scans and reconciliation. The TypeScript class remains the reference oracle and normal play
// never loads this module.
use std::collections::hash_map::Entry;
use std::collections::HashMap;
use std::hash::{BuildHasherDefault, Hasher};
use std::ptr;

pub const SKILLS: usize = 13;
const MAX_SAFE: f64 = 9007199254740991.0;
const CHUNK_BYTES_PER_ROW: usize = 35; // 8 salary + 3×4 codes + 1 status + 1 active + 13 skills

struct FnvHasher(u64);
impl Default for FnvHasher {
    fn default() -> Self {
        Self(14695981039346656037)
    }
}
impl Hasher for FnvHasher {
    fn finish(&self) -> u64 {
        self.0
    }
    fn write(&mut self, bytes: &[u8]) {
        for &b in bytes {
            self.0 ^= b as u64;
            self.0 = self.0.wrapping_mul(1099511628211);
        }
    }
    fn write_u32(&mut self, i: u32) {
        self.0 ^= i as u64;
        self.0 = self.0.wrapping_mul(1099511628211);
    }
    fn write_usize(&mut self, i: usize) {
        self.write_u32(i as u32);
    }
}
type Map = HashMap<u32, Bucket, BuildHasherDefault<FnvHasher>>;

#[derive(Clone, Copy, Default)]
struct Bucket {
    count: u32,
    salary: f64,
}

struct Chunk {
    salary: Vec<f64>,
    role: Vec<u32>,
    team: Vec<u32>,
    office: Vec<u32>,
    status: Vec<u8>,
    active: Vec<u8>,
    skills: Vec<u8>,
}
impl Chunk {
    fn new(size: usize) -> Self {
        Self {
            salary: vec![0.0; size],
            role: vec![0; size],
            team: vec![0; size],
            office: vec![0; size],
            status: vec![0; size],
            active: vec![0; size],
            skills: vec![0; size * SKILLS],
        }
    }
}

pub struct Store {
    chunk_size: usize,
    chunks: Vec<Chunk>,
    rows: usize,
    active_count: usize,
    payroll: f64,
    role_b: Map,
    team_b: Map,
    office_b: Map,
    out_codes: Vec<u32>,
    out_counts: Vec<u32>,
    out_salaries: Vec<f64>,
    row_buf: [u8; 40],
}

fn bump(map: &mut Map, code: u32, d_count: i64, d_salary: f64) {
    if d_count == 0 && d_salary == 0.0 {
        return;
    }
    match map.entry(code) {
        Entry::Occupied(mut e) => {
            let b = e.get_mut();
            let count = b.count as i64 + d_count;
            let salary = b.salary + d_salary;
            if count <= 0 {
                e.remove();
            } else {
                b.count = count as u32;
                b.salary = salary;
            }
        }
        Entry::Vacant(e) => {
            if d_count > 0 {
                e.insert(Bucket {
                    count: d_count as u32,
                    salary: d_salary,
                });
            }
        }
    }
}

fn write_skills(dst: &mut [u8], values: *const f64) {
    for k in 0..SKILLS {
        let mut v = if values.is_null() {
            0.0
        } else {
            unsafe { *values.add(k) }
        };
        if !v.is_finite() {
            v = 0.0;
        }
        v = v.clamp(0.0, 100.0).round_half_up();
        dst[k] = v as u8;
    }
}

trait RoundHalfUp {
    fn round_half_up(self) -> f64;
}
impl RoundHalfUp for f64 {
    fn round_half_up(self) -> f64 {
        // JS Math.round for non-negative values; values are clamped to 0..100 first.
        (self + 0.5).floor()
    }
}

fn scan_salary_raw(s: &Store) -> (u32, f64) {
    let mut count = 0u32;
    let mut salary = 0.0f64;
    for c in &s.chunks {
        for i in 0..s.chunk_size {
            if c.active[i] != 0 {
                count = count.wrapping_add(1);
                salary += c.salary[i];
            }
        }
    }
    (count, salary)
}

fn scan_map(s: &Store, dim: u32) -> Map {
    let mut out = Map::default();
    for c in &s.chunks {
        let col = match dim {
            0 => &c.role,
            1 => &c.team,
            _ => &c.office,
        };
        for i in 0..s.chunk_size {
            if c.active[i] != 0 {
                bump(&mut out, col[i], 1, c.salary[i]);
            }
        }
    }
    out
}

#[no_mangle]
pub extern "C" fn store_new(chunk_size: u32) -> *mut Store {
    let size = if chunk_size == 0 { 1 } else { chunk_size as usize };
    Box::into_raw(Box::new(Store {
        chunk_size: size,
        chunks: Vec::new(),
        rows: 0,
        active_count: 0,
        payroll: 0.0,
        role_b: Map::default(),
        team_b: Map::default(),
        office_b: Map::default(),
        out_codes: Vec::new(),
        out_counts: Vec::new(),
        out_salaries: Vec::new(),
        row_buf: [0; 40],
    }))
}

#[no_mangle]
pub unsafe extern "C" fn store_free(store: *mut Store) {
    if !store.is_null() {
        drop(Box::from_raw(store));
    }
}

#[no_mangle]
pub unsafe extern "C" fn store_add(
    store: *mut Store,
    role: u32,
    team: u32,
    office: u32,
    salary: f64,
    status: i32,
    skills: *const f64,
) -> i32 {
    if store.is_null() {
        return -100;
    }
    let s = &mut *store;
    if !salary.is_finite() || salary < 0.0 || salary.fract() != 0.0 || salary > MAX_SAFE {
        return -1;
    }
    let payroll = s.payroll + salary;
    if !payroll.is_finite() || payroll > MAX_SAFE {
        return -2;
    }
    if !(0..=255).contains(&status) {
        return -3;
    }
    if s.rows >= i32::MAX as usize {
        return -4;
    }
    let id = s.rows;
    let ci = id / s.chunk_size;
    let off = id % s.chunk_size;
    if ci == s.chunks.len() {
        s.chunks.push(Chunk::new(s.chunk_size));
    }
    {
        let c = &mut s.chunks[ci];
        c.salary[off] = salary;
        c.role[off] = role;
        c.team[off] = team;
        c.office[off] = office;
        c.status[off] = status as u8;
        c.active[off] = 1;
        write_skills(&mut c.skills[off * SKILLS..(off + 1) * SKILLS], skills);
    }
    s.rows += 1;
    s.active_count += 1;
    s.payroll = payroll;
    bump(&mut s.role_b, role, 1, salary);
    bump(&mut s.team_b, team, 1, salary);
    bump(&mut s.office_b, office, 1, salary);
    id as i32
}

#[no_mangle]
pub unsafe extern "C" fn store_remove(store: *mut Store, id: u32) -> u32 {
    if store.is_null() {
        return 0;
    }
    let s = &mut *store;
    let id = id as usize;
    if id >= s.rows {
        return 0;
    }
    let ci = id / s.chunk_size;
    let off = id % s.chunk_size;
    let (old, role, team, office) = {
        let c = &mut s.chunks[ci];
        if c.active[off] == 0 {
            return 0;
        }
        c.active[off] = 0;
        (c.salary[off], c.role[off], c.team[off], c.office[off])
    };
    s.active_count -= 1;
    s.payroll -= old;
    bump(&mut s.role_b, role, -1, -old);
    bump(&mut s.team_b, team, -1, -old);
    bump(&mut s.office_b, office, -1, -old);
    1
}

#[no_mangle]
pub unsafe extern "C" fn store_set_salary(store: *mut Store, id: u32, salary: f64) -> f64 {
    if store.is_null() {
        return f64::NAN;
    }
    if !salary.is_finite() || salary < 0.0 || salary.fract() != 0.0 || salary > MAX_SAFE {
        return f64::NAN;
    }
    let s = &mut *store;
    let idx = id as usize;
    if idx >= s.rows {
        return 0.0;
    }
    let ci = idx / s.chunk_size;
    let off = idx % s.chunk_size;
    let (old, role, team, office) = {
        let c = &s.chunks[ci];
        if c.active[off] == 0 {
            return 0.0;
        }
        (c.salary[off], c.role[off], c.team[off], c.office[off])
    };
    let delta = salary - old;
    let payroll = s.payroll + delta;
    if !payroll.is_finite() || payroll > MAX_SAFE {
        return f64::NAN;
    }
    s.chunks[ci].salary[off] = salary;
    s.payroll = payroll;
    bump(&mut s.role_b, role, 0, delta);
    bump(&mut s.team_b, team, 0, delta);
    bump(&mut s.office_b, office, 0, delta);
    delta
}

#[no_mangle]
pub unsafe extern "C" fn store_set_team(store: *mut Store, id: u32, team: u32) -> u32 {
    if store.is_null() {
        return 0;
    }
    let s = &mut *store;
    let idx = id as usize;
    if idx >= s.rows {
        return 0;
    }
    let ci = idx / s.chunk_size;
    let off = idx % s.chunk_size;
    let (old, salary) = {
        let c = &s.chunks[ci];
        if c.active[off] == 0 || c.team[off] == team {
            return 0;
        }
        (c.team[off], c.salary[off])
    };
    s.chunks[ci].team[off] = team;
    bump(&mut s.team_b, old, -1, -salary);
    bump(&mut s.team_b, team, 1, salary);
    1
}

#[no_mangle]
pub unsafe extern "C" fn store_set_role(store: *mut Store, id: u32, role: u32) -> u32 {
    if store.is_null() {
        return 0;
    }
    let s = &mut *store;
    let idx = id as usize;
    if idx >= s.rows {
        return 0;
    }
    let ci = idx / s.chunk_size;
    let off = idx % s.chunk_size;
    let (old, salary) = {
        let c = &s.chunks[ci];
        if c.active[off] == 0 || c.role[off] == role {
            return 0;
        }
        (c.role[off], c.salary[off])
    };
    s.chunks[ci].role[off] = role;
    bump(&mut s.role_b, old, -1, -salary);
    bump(&mut s.role_b, role, 1, salary);
    1
}

#[no_mangle]
pub unsafe extern "C" fn store_set_status(store: *mut Store, id: u32, status: i32) -> u32 {
    if store.is_null() || !(0..=255).contains(&status) {
        return 0;
    }
    let s = &mut *store;
    let idx = id as usize;
    if idx >= s.rows {
        return 0;
    }
    let ci = idx / s.chunk_size;
    let off = idx % s.chunk_size;
    let c = &mut s.chunks[ci];
    if c.active[off] == 0 {
        return 0;
    }
    c.status[off] = status as u8;
    1
}

#[no_mangle]
pub unsafe extern "C" fn store_set_skills(store: *mut Store, id: u32, skills: *const f64) -> u32 {
    if store.is_null() || skills.is_null() {
        return 0;
    }
    let s = &mut *store;
    let idx = id as usize;
    if idx >= s.rows {
        return 0;
    }
    let ci = idx / s.chunk_size;
    let off = idx % s.chunk_size;
    let c = &mut s.chunks[ci];
    if c.active[off] == 0 {
        return 0;
    }
    write_skills(&mut c.skills[off * SKILLS..(off + 1) * SKILLS], skills);
    1
}

/// Materialise one active row into the store's 40-byte scratch buffer (layout: f64 salary, u32 role/team/office,
/// u8 status, 13 skill bytes) and return 1; return 0 when absent/inactive.
#[no_mangle]
pub unsafe extern "C" fn store_get(store: *mut Store, id: u32) -> u32 {
    if store.is_null() {
        return 0;
    }
    let s = &mut *store;
    let idx = id as usize;
    if idx >= s.rows {
        return 0;
    }
    let ci = idx / s.chunk_size;
    let off = idx % s.chunk_size;
    let c = &s.chunks[ci];
    if c.active[off] == 0 {
        return 0;
    }
    let mut buf = [0u8; 40];
    ptr::write_unaligned(buf.as_mut_ptr() as *mut f64, c.salary[off]);
    ptr::write_unaligned(buf.as_mut_ptr().add(8) as *mut u32, c.role[off]);
    ptr::write_unaligned(buf.as_mut_ptr().add(12) as *mut u32, c.team[off]);
    ptr::write_unaligned(buf.as_mut_ptr().add(16) as *mut u32, c.office[off]);
    buf[20] = c.status[off];
    buf[21..34].copy_from_slice(&c.skills[off * SKILLS..(off + 1) * SKILLS]);
    s.row_buf = buf;
    1
}

#[no_mangle]
pub unsafe extern "C" fn store_row_ptr(store: *const Store) -> *const u8 {
    if store.is_null() {
        return ptr::null();
    }
    (*store).row_buf.as_ptr()
}

#[no_mangle]
pub unsafe extern "C" fn store_count(store: *const Store) -> u32 {
    if store.is_null() { 0 } else { (*store).active_count as u32 }
}

#[no_mangle]
pub unsafe extern "C" fn store_capacity_used(store: *const Store) -> u32 {
    if store.is_null() { 0 } else { (*store).rows as u32 }
}

#[no_mangle]
pub unsafe extern "C" fn store_total_salary(store: *const Store) -> f64 {
    if store.is_null() { 0.0 } else { (*store).payroll }
}

#[no_mangle]
pub unsafe extern "C" fn store_chunk_count(store: *const Store) -> u32 {
    if store.is_null() { 0 } else { (*store).chunks.len() as u32 }
}

#[no_mangle]
pub unsafe extern "C" fn store_approx_bytes(store: *const Store) -> f64 {
    if store.is_null() {
        return 0.0;
    }
    let s = &*store;
    let chunks = if s.rows == 0 { 0 } else { (s.rows + s.chunk_size - 1) / s.chunk_size };
    (chunks * s.chunk_size * CHUNK_BYTES_PER_ROW) as f64
}

fn fill_out_from_map(s: &mut Store, map: &Map) -> u32 {
    s.out_codes.clear();
    s.out_counts.clear();
    s.out_salaries.clear();
    s.out_codes.reserve(map.len());
    s.out_counts.reserve(map.len());
    s.out_salaries.reserve(map.len());
    for (&code, b) in map {
        s.out_codes.push(code);
        s.out_counts.push(b.count);
        s.out_salaries.push(b.salary);
    }
    s.out_codes.len() as u32
}

/// Fill the export scratch buffers with copies of the incremental buckets for dim (0 role, 1 team, 2 office).
#[no_mangle]
pub unsafe extern "C" fn store_export_buckets(store: *mut Store, dim: u32) -> u32 {
    if store.is_null() {
        return 0;
    }
    let s = &mut *store;
    let entries: Vec<(u32, u32, f64)> = match dim {
        0 => s.role_b.iter().map(|(&k, b)| (k, b.count, b.salary)).collect(),
        1 => s.team_b.iter().map(|(&k, b)| (k, b.count, b.salary)).collect(),
        _ => s.office_b.iter().map(|(&k, b)| (k, b.count, b.salary)).collect(),
    };
    s.out_codes.clear();
    s.out_counts.clear();
    s.out_salaries.clear();
    s.out_codes.reserve(entries.len());
    s.out_counts.reserve(entries.len());
    s.out_salaries.reserve(entries.len());
    for (code, count, salary) in entries {
        s.out_codes.push(code);
        s.out_counts.push(count);
        s.out_salaries.push(salary);
    }
    s.out_codes.len() as u32
}

/// Compute the exact scan for dim, put entries in the export scratch buffers and return their count.
#[no_mangle]
pub unsafe extern "C" fn store_export_scan(store: *mut Store, dim: u32) -> u32 {
    if store.is_null() {
        return 0;
    }
    let s = &mut *store;
    let scan = scan_map(s, dim);
    fill_out_from_map(s, &scan)
}

#[no_mangle]
pub unsafe extern "C" fn store_out_codes_ptr(store: *const Store) -> *const u32 {
    if store.is_null() { ptr::null() } else { (*store).out_codes.as_ptr() }
}
#[no_mangle]
pub unsafe extern "C" fn store_out_counts_ptr(store: *const Store) -> *const u32 {
    if store.is_null() { ptr::null() } else { (*store).out_counts.as_ptr() }
}
#[no_mangle]
pub unsafe extern "C" fn store_out_salaries_ptr(store: *const Store) -> *const f64 {
    if store.is_null() { ptr::null() } else { (*store).out_salaries.as_ptr() }
}

/// Scan active salary/count; writes salary to the row scratch buffer's first f64 and returns headcount.
#[no_mangle]
pub unsafe extern "C" fn store_scan_salary(store: *mut Store) -> u32 {
    if store.is_null() {
        return 0;
    }
    let s = &mut *store;
    let (count, salary) = scan_salary_raw(s);
    let bytes = salary.to_le_bytes();
    s.row_buf[..8].copy_from_slice(&bytes);
    count
}

/// Compare incremental totals with exact scans and return the number of mismatches (0 = reconciled).
#[no_mangle]
pub unsafe extern "C" fn store_reconcile(store: *mut Store) -> u32 {
    if store.is_null() {
        return 1;
    }
    let s = &mut *store;
    let mut errors = 0u32;
    let (count, salary) = scan_salary_raw(s);
    if count != s.active_count as u32 {
        errors += 1;
    }
    if salary != s.payroll {
        errors += 1;
    }
    for dim in 0..3u32 {
        let expected = scan_map(s, dim);
        let actual = match dim {
            0 => &s.role_b,
            1 => &s.team_b,
            _ => &s.office_b,
        };
        if expected.len() != actual.len() {
            errors += 1;
        }
        for (code, want) in &expected {
            match actual.get(code) {
                Some(got) if got.count == want.count && got.salary == want.salary => {}
                _ => errors += 1,
            }
        }
        for code in actual.keys() {
            if !expected.contains_key(code) {
                errors += 1;
            }
        }
    }
    errors
}
