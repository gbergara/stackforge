//! [M16] Who does what: the assignment problem, solved exactly (`hungarian` in `src/engine/models.ts`).
use core::cmp::Ordering;

/// Costs, one row per person or slot.
pub struct Matrix {
    cells: Vec<f64>,
    width: usize,
}

impl Matrix {
    pub fn new(rows: usize, width: usize) -> Self {
        Self {
            cells: vec![0.0; rows * width],
            width,
        }
    }
    pub fn rows(&self) -> usize {
        self.cells.len().checked_div(self.width).unwrap_or(0)
    }
    pub fn set(&mut self, r: usize, c: usize, v: f64) {
        self.cells[r * self.width + c] = v;
    }
    fn row(&self, r: usize) -> &[f64] {
        &self.cells[r * self.width..(r + 1) * self.width]
    }
}

/// Hungarian algorithm (Kuhn 1955, Munkres 1957) with potentials, O(rows² · columns). The cheapest column for each
/// row; needs at least as many columns as rows.
pub fn hungarian(c: &Matrix) -> Vec<Option<usize>> {
    const FAR: f64 = 1e18;
    let (n, m) = (c.rows(), c.width);
    let (mut u, mut v) = (vec![0.0; n + 1], vec![0.0; m + 1]);
    let (mut p, mut way) = (vec![0usize; m + 1], vec![0usize; m + 1]);
    let (mut minv, mut used) = (vec![0.0f64; m + 1], vec![false; m + 1]);
    for i in 1..=n {
        p[0] = i;
        let mut j0 = 0;
        minv.fill(FAR);
        used.fill(false);
        loop {
            used[j0] = true;
            let i0 = p[j0];
            let row = c.row(i0 - 1);
            let (mut d, mut j1) = (FAR, 0);
            for j in 1..=m {
                if used[j] {
                    continue;
                }
                let cur = row[j - 1] - u[i0] - v[j];
                if cur < minv[j] {
                    minv[j] = cur;
                    way[j] = j0;
                }
                if minv[j] < d {
                    d = minv[j];
                    j1 = j;
                }
            }
            for j in 0..=m {
                if used[j] {
                    u[p[j]] += d;
                    v[j] -= d;
                } else {
                    minv[j] -= d;
                }
            }
            j0 = j1;
            if p[j0] == 0 {
                break;
            }
        }
        while j0 != 0 {
            let j1 = way[j0];
            p[j0] = p[j1];
            j0 = j1;
        }
    }
    let mut out = vec![None; n];
    for j in 1..=m {
        if p[j] != 0 {
            out[p[j] - 1] = Some(j - 1);
        }
    }
    out
}

/// The best slot for each of `n` people, given what each would add there (0: can't). Solved slot by slot, which is
/// quicker when people outnumber slots.
pub fn slots(gain: &[f64], n: usize) -> Vec<Option<usize>> {
    let mut out = vec![None; n];
    let s = gain.len().checked_div(n).unwrap_or(0);
    if s == 0 {
        return out;
    }
    let mut c = Matrix::new(s, s + n);
    for (at, g) in gain.iter().enumerate().filter(|(_, g)| **g > 0.0) {
        c.set(at % s, s + at / s, -g);
    }
    for (j, pick) in hungarian(&c).into_iter().enumerate() {
        if let Some(i) = pick.and_then(|c| c.checked_sub(s)) {
            out[i] = Some(j);
        }
    }
    out
}

/// Cheapest pairs first, for tables too large to solve exactly.
pub fn greedy(c: &Matrix) -> Vec<Option<usize>> {
    let mut pairs: Vec<(f64, usize, usize)> = (0..c.rows())
        .flat_map(|r| c.row(r).iter().enumerate().map(move |(j, v)| (*v, r, j)))
        .collect();
    pairs.sort_by(|a, b| {
        let cost = a.0.partial_cmp(&b.0).unwrap_or(Ordering::Equal);
        cost.then((a.1, a.2).cmp(&(b.1, b.2)))
    });
    let (mut out, mut used) = (vec![None; c.rows()], vec![false; c.width]);
    for (_, r, j) in pairs {
        if out[r].is_none() && !used[j] {
            out[r] = Some(j);
            used[j] = true;
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_the_cheapest_pairing() {
        let mut c = Matrix::new(3, 3);
        for (at, v) in [4.0, 1.0, 3.0, 2.0, 0.0, 5.0, 3.0, 2.0, 2.0]
            .iter()
            .enumerate()
        {
            c.set(at / 3, at % 3, *v);
        }
        assert_eq!(hungarian(&c), [Some(1), Some(0), Some(2)]);
    }

    #[test]
    fn people_without_a_slot_get_none() {
        // two slots, three people: the first two are better at them
        let gain = [5.0, 1.0, 2.0, 9.0, 0.0, 0.0];
        assert_eq!(slots(&gain, 3), [Some(0), Some(1), None]);
        assert_eq!(slots(&[], 2), [None, None]);
    }

    #[test]
    fn minus_zero_sorts_like_zero() {
        let mut c = Matrix::new(2, 2);
        c.set(1, 0, -0.0);
        assert_eq!(greedy(&c), [Some(0), Some(1)]);
    }
}
