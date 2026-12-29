//! Seeded randomness (`src/engine/rng.ts`): the 128-bit state is part of the save.
use core::f64::consts::PI;

use crate::js::{exp, ln, round};
use crate::json::Num;
use crate::state::GameState;

fn word(v: Num) -> u32 {
    v.0 as i64 as u32
}

/// [M1] xoshiro128** (Blackman & Vigna 2021). Reads and writes the stream inside the state.
pub struct Rng<'a> {
    s: &'a mut [Num; 4],
    draws: &'a mut Num,
}

impl<'a> Rng<'a> {
    /// For rules that change other fields between draws, pass the two fields themselves.
    pub fn of(s: &'a mut [Num; 4], draws: &'a mut Num) -> Self {
        Self { s, draws }
    }
    /// [M1] SplitMix32 (Steele, Lea & Flood 2014): the state a seed starts from.
    pub fn seeded(seed: u32) -> [Num; 4] {
        let mut a = seed;
        [(); 4].map(|()| {
            a = a.wrapping_add(0x9e37_79b9);
            let mut t = a ^ (a >> 16);
            t = t.wrapping_mul(0x21f0_aaad);
            t ^= t >> 15;
            t = t.wrapping_mul(0x735a_2d97);
            Num(f64::from(t ^ (t >> 15)))
        })
    }
    /// Uniform in [0, 1).
    #[allow(clippy::should_implement_trait)]
    pub fn next(&mut self) -> f64 {
        let mut s = self.s.map(word);
        let t = s[1] << 9;
        let r = s[1].wrapping_mul(5).rotate_left(7).wrapping_mul(9);
        s[2] ^= s[0];
        s[3] ^= s[1];
        s[1] ^= s[2];
        s[0] ^= s[3];
        s[2] ^= t;
        s[3] = s[3].rotate_left(11);
        *self.s = s.map(|v| Num(f64::from(v as i32)));
        *self.draws = Num(**self.draws + 1.0);
        f64::from(r) / 4_294_967_296.0
    }
    pub fn range(&mut self, a: f64, b: f64) -> f64 {
        a + self.next() * (b - a)
    }
    pub fn int(&mut self, a: f64, b: f64) -> f64 {
        a + (self.next() * (b - a + 1.0)).floor()
    }
    pub fn chance(&mut self, p: f64) -> bool {
        self.next() < p
    }
    /// Position of a random item in a list of `n`.
    pub fn index(&mut self, n: usize) -> usize {
        (self.next() * n as f64).floor() as usize
    }
    pub fn pick<'b, T>(&mut self, a: &'b [T]) -> Option<&'b T> {
        a.get(self.index(a.len()))
    }
    /// [M2] Normal deviate, Box–Muller transform (1958).
    pub fn gauss(&mut self, mu: f64, sd: f64) -> f64 {
        let mut u = 0.0;
        while u == 0.0 {
            u = self.next();
        }
        let v = self.next();
        mu + sd * (-2.0 * u.ln()).sqrt() * (2.0 * PI * v).cos()
    }
    /// Lognormal deviate: e^N(ln median, sigma).
    pub fn lognormal(&mut self, median: f64, sigma: f64) -> f64 {
        exp(self.gauss(ln(median), sigma))
    }
    /// [M3] Poisson count, Knuth's multiplication method; normal approximation above λ = 30.
    pub fn poisson(&mut self, lambda: f64) -> f64 {
        if lambda <= 0.0 {
            return 0.0;
        }
        if lambda > 30.0 {
            return round(self.gauss(lambda, lambda.sqrt())).max(0.0);
        }
        let limit = (-lambda).exp();
        let (mut k, mut p) = (0.0, 1.0);
        loop {
            k += 1.0;
            p *= self.next();
            if p <= limit {
                return k - 1.0;
            }
        }
    }
    /// [M18] Exponential waiting time with the given mean (inverse-transform sampling).
    pub fn exponential(&mut self, mean: f64) -> f64 {
        -(1.0 - self.next()).ln() * mean
    }
    /// [M4] Roulette-wheel selection: a position in the list of weights.
    pub fn weighted(&mut self, weights: &[f64]) -> usize {
        let total = weights.iter().fold(0.0, |a, w| a + w);
        let mut r = self.next() * total;
        for (i, w) in weights.iter().enumerate() {
            r -= w;
            if r <= 0.0 {
                return i;
            }
        }
        weights.len().saturating_sub(1)
    }
}

impl GameState {
    pub fn rng(&mut self) -> Rng<'_> {
        Rng::of(&mut self.rng, &mut self.draws)
    }
    /// A new id: the prefix and the next number in base 36.
    pub fn uid(&mut self, prefix: &str) -> String {
        let n = *self.next_id;
        *self.next_id = n + 1.0;
        format!("{prefix}{}", base36(n as u64))
    }
}

fn base36(mut n: u64) -> String {
    let mut out = Vec::new();
    loop {
        out.push(b"0123456789abcdefghijklmnopqrstuvwxyz"[(n % 36) as usize]);
        n /= 36;
        if n == 0 {
            break;
        }
    }
    out.reverse();
    String::from_utf8(out).unwrap_or_default()
}

/// A normal draw that is always the same for a text: how someone misjudges the same thing on the same day.
pub fn hash_gauss(key: &str) -> f64 {
    let part = |h: u32| (f64::from(h % 1_000_000) + 0.5) / 1e6;
    let mut h = fnv(key);
    let u1 = part(h);
    h = (h ^ (h >> 13)).wrapping_mul(0x5bd1_e995);
    (-2.0 * ln(u1)).sqrt() * (2.0 * PI * part(h)).cos()
}

/// FNV-1a 32-bit hash over UTF-16 units, for traits derived from names.
pub fn fnv(text: &str) -> u32 {
    text.encode_utf16().fold(2_166_136_261, |h, c| {
        (h ^ u32::from(c)).wrapping_mul(16_777_619)
    })
}
