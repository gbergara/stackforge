// [#321] Experimental Rust/WASM kernel for the columnar workforce prototype.
// One dense numeric batch: active-row payroll/count scan and grouped totals over typed arrays.
// The TypeScript Workforce stays the reference implementation; this module is optional and feature-flagged.
use std::alloc::{alloc as std_alloc, dealloc, Layout};
use std::ptr;

mod workforce_store;

const ALIGN: usize = 8;

#[no_mangle]
pub extern "C" fn alloc(len: usize) -> *mut u8 {
    let layout = Layout::from_size_align(len.max(1), ALIGN).expect("valid layout");
    unsafe { std_alloc(layout) }
}

#[no_mangle]
pub unsafe extern "C" fn free(ptr: *mut u8, len: usize) {
    if ptr.is_null() {
        return;
    }
    let layout = Layout::from_size_align(len.max(1), ALIGN).expect("valid layout");
    dealloc(ptr, layout);
}

/// Sum active salaries and count active rows. Returns the count; writes the salary sum to `out_salary`.
#[no_mangle]
pub unsafe extern "C" fn scan_salary(
    active: *const u8,
    salaries: *const f64,
    len: usize,
    out_salary: *mut f64,
) -> u32 {
    let mut count: u32 = 0;
    let mut salary: f64 = 0.0;
    let mut i = 0usize;
    while i < len {
        if *active.add(i) != 0 {
            count = count.wrapping_add(1);
            salary += *salaries.add(i);
        }
        i += 1;
    }
    *out_salary = salary;
    count
}

/// Group active rows by numeric code. Returns the active row count, or u32::MAX when a code is out of bounds.
/// `out_count` and `out_salary` must have room for `groups` entries and are zeroed before the scan.
#[no_mangle]
pub unsafe extern "C" fn scan_grouped(
    active: *const u8,
    codes: *const u32,
    salaries: *const f64,
    len: usize,
    groups: usize,
    out_count: *mut u32,
    out_salary: *mut f64,
) -> u32 {
    ptr::write_bytes(out_count, 0, groups);
    ptr::write_bytes(out_salary, 0, groups);
    let mut total: u32 = 0;
    let mut i = 0usize;
    while i < len {
        if *active.add(i) != 0 {
            let g = *codes.add(i) as usize;
            if g >= groups {
                return u32::MAX;
            }
            *out_count.add(g) = (*out_count.add(g)).wrapping_add(1);
            *out_salary.add(g) += *salaries.add(i);
            total = total.wrapping_add(1);
        }
        i += 1;
    }
    total
}
