import { kept } from "../i18n/core";
import { officeName } from "./offices";
import { homeCc } from "./data/offices";
import { WORLD } from "./data/world";
import { GNI, GNI_YEARS } from "./data/gni";
import { CURRENCIES } from "./data/currency";
// [M79] The job market for software people, by country. Two parts:
//  1. A slow structural path: each country's developer pay relative to Spain, in euros, since 1998. It follows real
//     convergence (Poland, Estonia, Romania after EU entry) and currency shocks (Argentina 2002, the pound 2008 and 2016,
//     the zloty 2009, the hryvnia 2014–15, the real 2015). Anchors approximate Eurostat/OECD average earnings in the ICT
//     sector converted at ECB/central-bank exchange rates; years in between are interpolated.
//  2. A fast cyclical part: an Ornstein–Uhlenbeck process (Uhlenbeck & Ornstein 1930; Vasicek 1977), mean-reverting
//     toward a target set by the tech cycle ("wage curve": pay rises when labour is tight, Blanchflower & Oswald 1994),
//     with a random shock. So market pay also falls: dot-com bust, 2009, 2023 tech layoffs.
import type { GameState, Person } from "./types";
import { citiesIn, cityById } from "./data/offices";
import { isManagement, paySdFor, marketPay } from "./data/people";
import { dateOf, rng, year } from "./core";
import { demand } from "./macro";

/** Developer pay relative to Spain (= 1), anchors by year. The last anchor matches today's city factors. */
export const PATH: Record<string, [number, number][]> = {
  ES: [
    [1998, 1],
    [2030, 1],
  ],
  PT: [
    [1998, 0.75],
    [2008, 0.76],
    [2013, 0.66],
    [2024, 0.8],
  ],
  FR: [
    [1998, 1.4],
    [2008, 1.38],
    [2013, 1.5],
    [2024, 1.45],
  ],
  DE: [
    [1998, 1.6],
    [2008, 1.45],
    [2013, 1.62],
    [2024, 1.55],
  ],
  GB: [
    [1998, 1.95],
    [2007, 2.05],
    [2009, 1.6],
    [2015, 2.0],
    [2017, 1.7],
    [2024, 1.8],
  ],
  IT: [
    [1998, 1.0],
    [2008, 0.98],
    [2013, 1.0],
    [2024, 0.95],
  ],
  PL: [
    [1998, 0.34],
    [2001, 0.4],
    [2004, 0.37],
    [2008, 0.53],
    [2009, 0.43],
    [2014, 0.48],
    [2024, 0.65],
  ],
  EE: [
    [1998, 0.26],
    [2004, 0.32],
    [2008, 0.46],
    [2010, 0.4],
    [2017, 0.52],
    [2024, 0.6],
  ],
  RO: [
    [1998, 0.2],
    [2007, 0.32],
    [2009, 0.28],
    [2017, 0.42],
    [2024, 0.55],
  ],
  UA: [
    [1998, 0.2],
    [2008, 0.32],
    [2009, 0.27],
    [2013, 0.38],
    [2015, 0.26],
    [2021, 0.42],
    [2022, 0.34],
    [2024, 0.35],
  ],
  IN: [
    [1998, 0.16],
    [2008, 0.24],
    [2013, 0.21],
    [2024, 0.3],
  ],
  MX: [
    [1998, 0.32],
    [2008, 0.42],
    [2009, 0.34],
    [2017, 0.33],
    [2024, 0.45],
  ],
  AR: [
    [1998, 0.55],
    [2001, 0.55],
    [2002, 0.2],
    [2011, 0.42],
    [2014, 0.32],
    [2018, 0.3],
    [2019, 0.24],
    [2024, 0.4],
  ],
  BR: [
    [1998, 0.42],
    [1999, 0.28],
    [2011, 0.55],
    [2015, 0.35],
    [2020, 0.3],
    [2024, 0.4],
  ],
  NG: [
    [1998, 0.12],
    [2014, 0.25],
    [2016, 0.17],
    [2023, 0.14],
    [2024, 0.25],
  ],
};
/** Countries whose path comes from pay surveys (above); the rest come from the atlas. */
export const SURVEYED = Object.keys(PATH);
for (const w of WORLD) PATH[w.cc] ??= w.path;
/** The paths before the floor below: cities' pay indexes are relative to these. */
export const BASE: Record<string, [number, number][]> = { ...PATH };
export const WAGE_COUNTRIES = Object.keys(PATH);
const interp = (pts: [number, number][], y: number) => {
  if (y <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++)
    if (y <= pts[i][0]) {
      const [y0, v0] = pts[i - 1],
        [y1, v1] = pts[i];
      return v0 + ((v1 - v0) * (y - y0)) / (y1 - y0);
    }
  return pts[pts.length - 1][1];
};

// [#86] A floor for the atlas countries from national income. Occupational pay across countries rises with income per
// head with an elasticity below one, so skilled jobs earn a larger multiple of the average in poor countries (Freeman &
// Oostendorp 2000, Occupational Wages around the World). We fit ln(a regular developer's yearly pay, €) =
// α + β·ln(GNI per capita, €) by least squares on the surveyed countries (β ≈ 0.58, R² ≈ 0.86), and an atlas country's
// path may not fall below its fitted pay, exp(α + β·ln GNI): the hand-estimated atlas paths were mostly below it.
/** GNI per capita in euros (World Bank, Atlas method, US$ at the year's dollar rate), or null without data. */
export function gniEur(cc: string, y: number) {
  const g = GNI[cc];
  if (!g) return null;
  return (
    interp(
      GNI_YEARS.map((yy, i) => [yy, g[i]] as [number, number]),
      y,
    ) / interp(CURRENCIES.US.rate!, y)
  );
}
const devYear = (cc: string, y: number) => marketPay(1, y) * 12 * interp(BASE[cc], y);
/** The least-squares fit of ln(developer pay) on ln(GNI per capita) over the surveyed countries. */
export const PAY_FIT = (() => {
  const pts: [number, number][] = [];
  for (const cc of SURVEYED)
    for (const y of GNI_YEARS) {
      const g = gniEur(cc, y);
      if (g) pts.push([Math.log(g), Math.log(devYear(cc, y))]);
    }
  const n = pts.length,
    mx = pts.reduce((a, p) => a + p[0], 0) / n,
    my = pts.reduce((a, p) => a + p[1], 0) / n;
  const b = pts.reduce((a, p) => a + (p[0] - mx) * (p[1] - my), 0) / pts.reduce((a, p) => a + (p[0] - mx) ** 2, 0),
    a = my - b * mx;
  const sse = pts.reduce((t, p) => t + (p[1] - a - b * p[0]) ** 2, 0),
    r2 = 1 - sse / pts.reduce((t, p) => t + (p[1] - my) ** 2, 0);
  return { a, b, sd: Math.sqrt(sse / (n - 2)), r2, n };
})();
/** The floor on a country's path relative to Spain in a year, or 0 without data. */
export function payFloor(cc: string, y: number) {
  const g = gniEur(cc, y);
  if (!g) return 0;
  const { a, b } = PAY_FIT;
  return Math.exp(a + b * Math.log(g)) / (marketPay(1, y) * 12);
}
for (const w of WORLD) {
  if (SURVEYED.includes(w.cc) || !GNI[w.cc]) continue;
  const ys = [...new Set([...w.path.map((p) => p[0]), ...GNI_YEARS])].sort((x, y) => x - y);
  PATH[w.cc] = ys.map((y) => [y, Math.max(interp(w.path, y), payFloor(w.cc, y))]);
}
/** Structural pay level of a country relative to Spain, at a (fractional) year. */
export const countryPath = (cc: string, y: number) => interp(PATH[cc] ?? [[1998, 0.7]], y);
/** Today's level of a city inside its country (Madrid pays a bit more than Valencia). */
const CITY_REL = new Map<string, number>();
const cityRel = (cityId: string) => {
  const hit = CITY_REL.get(cityId);
  if (hit != null) return hit;
  const c = cityById(cityId),
    first = citiesIn(c.cc)[0];
  const anchor = BASE[c.cc];
  const rel = anchor ? c.pay / interp(anchor, 2024) : first ? c.pay / first.pay : 1;
  CITY_REL.set(cityId, rel);
  return rel;
};

/** The cyclical multiplier for a country (OU state, log). */
export const wageCycle = (s: GameState, cc: string) => Math.exp(s.wages?.x[cc] ?? 0);
/** Pay level relative to Barcelona today, for a country or a city (structural × cyclical). */
export function payLevel(s: GameState, where: { cc?: string; city?: string }, day = s.day) {
  const cc = where.city ? cityById(where.city).cc : (where.cc ?? "ES");
  const dt = dateOf(s, day),
    yr = Math.min(2030, dt.getFullYear() + dt.getMonth() / 12 + dt.getDate() / 365);
  const cyc = day === s.day ? wageCycle(s, cc) : Math.exp(histAt(s, day)?.[cc] ?? 0);
  return countryPath(cc, yr) * (where.city ? cityRel(where.city) : 1) * cyc;
}
function histAt(s: GameState, day: number) {
  const h = s.wages?.h ?? [];
  let best: Record<string, number> | undefined;
  for (const e of h) if (e.d <= day) best = e.x;
  return best;
}
/** Market monthly pay for a level, in a country or city, on a day. */
export const marketAt = (s: GameState, where: { cc?: string; city?: string }, lvl: number, day = s.day, exact = false, mgr = false) => {
  const v = marketPay(lvl, year(s, day), mgr) * payLevel(s, where, day);
  return exact ? v : Math.round(v / 50) * 50;
};

/** Where someone's pay is set: their office's city, or their own country if they work remotely. */
export function payWhere(s: GameState, p: Person): { cc?: string; city?: string } {
  if (p.mode === "remote" && !p.founder) return { cc: p.cc };
  const o = s.offices.find((x) => x.id === p.office) ?? s.offices.find((x) => x.id === s.hq);
  return o ? { city: o.city } : { cc: homeCc(s) };
}

/** OU parameters: reversion speed θ (per year), volatility σ (per √year), tech-cycle loading κ. */
export const WAGE_OU = { theta: 1.2, sigma: 0.05, kappa: 0.18 };
/** Weekly: move every country's cycle; monthly: record it (and your pay vs market) for the charts. */
export function wageTick(s: GameState) {
  if (s.day % 7 !== 0) return;
  const w = (s.wages ??= { x: {}, h: [] }),
    r = rng(s),
    dt = 7 / 365,
    d = Math.log(Math.max(0.3, demand(s)));
  for (const cc of WAGE_COUNTRIES) {
    // [#91] every country loads on the same global tech cycle (no Spain-only weight)
    const target = WAGE_OU.kappa * d,
      x = w.x[cc] ?? target;
    w.x[cc] = x + WAGE_OU.theta * (target - x) * dt + WAGE_OU.sigma * Math.sqrt(dt) * r.gauss();
  }
  if (s.day % 28 === 0) {
    const ppl = s.people.filter((p) => !p.founder);
    const compa = ppl.length
      ? ppl.reduce(
          (a, p) =>
            a + p.salary / Math.max(1, marketRole(s, payWhere(s, p), p.role, p.level, s.day, false, isManagement(p.track, p.level))),
          0,
        ) / ppl.length
      : null;
    // 4 decimals of log-level (0.01% of pay) is plenty for the charts and keeps saves small with 48 countries
    w.h.push({
      d: s.day,
      x: Object.fromEntries(Object.entries(w.x).map(([k, v]) => [k, Math.round(v * 1e4) / 1e4])),
      compa: compa == null ? undefined : Math.round(compa * 1e4) / 1e4,
    });
    if (w.h.length > 420) w.h.shift();
  }
}

// ---------- [M82] Role pay, ranges, forecast, heat, merit planning, cost to hire ----------
/** Pay of a role relative to a backend developer at the same level, by era. Spanish and European salary guides
 * (Hays, Michael Page, Robert Walters, 1999–2024) and the Stack Overflow Developer Survey (2015–2024) for the premiums:
 * mobile during the app boom, DevOps/SRE from ~2014, UX design from ~2012. */
export function rolePay(role: string, y: number): number {
  const base: Record<string, number> = {
    backend: 1,
    frontend: 0.95,
    fullstack: 1,
    mobile: 1,
    ops: 1.02,
    qa: 0.85,
    designer: 0.9,
    sales: 0.88,
    marketer: 0.85,
    support: 0.72,
    accountant: 0.9,
    recruiter: 0.8,
    lawyer: 1.05,
    pm: 1,
    coo: 1.35,
    cso: 1.25,
    security: 1.1,
    sre: 1.1,
    dba: 1,
    ceo: 1.5,
    founder: 1,
  };
  let f = base[role] ?? 1;
  if (role === "mobile" && y >= 2009) f *= y < 2017 ? 1.12 : 1.05;
  if (role === "ops" && y >= 2014) f *= 1.08;
  if (role === "designer" && y >= 2012) f *= 1.06;
  return f;
}
/** Market median for a role and level where they work. */
export const marketRole = (
  s: GameState,
  where: { cc?: string; city?: string },
  role: string,
  lvl: number,
  day = s.day,
  exact = false,
  mgr = false,
) => {
  const v = marketAt(s, where, lvl, day, true, mgr) * rolePay(role, year(s, day));
  return exact ? v : Math.round(v / 50) * 50;
};
/** Pay range around the median: lognormal, spread by level (asks we see in hiring + firm-to-firm differences). */
export const bandSd = (lvl: number, mgr = false) => Math.sqrt(paySdFor(lvl, mgr) ** 2 + 0.08 ** 2);
const Z = { p10: -1.2816, p25: -0.6745, p50: 0, p75: 0.6745, p90: 1.2816 };
export function bandOf(median: number, lvl: number, mgr = false) {
  const sd = bandSd(lvl, mgr);
  return Object.fromEntries(Object.entries(Z).map(([k, z]) => [k, median * Math.exp(sd * z)])) as Record<keyof typeof Z, number>;
}
/** Percentile of a salary in the band (0–1), from the lognormal CDF. */
export function percentileIn(sal: number, median: number, lvl: number, mgr = false) {
  const z = Math.log(Math.max(1, sal) / Math.max(1, median)) / bandSd(lvl, mgr);
  return 0.5 * (1 + erf(z / Math.SQRT2));
}
function erf(x: number) {
  // Abramowitz & Stegun 7.1.26
  const t = 1 / (1 + 0.3275911 * Math.abs(x)),
    y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return x >= 0 ? y : -y;
}
/** Expected market multiplier in `months` and its 80% interval: the structural path's slope, Spanish pay growth, and the
 * OU cycle's conditional mean and variance: E = target + (x − target)e^(−θt), Var = σ²(1 − e^(−2θt))/(2θ). */
export function forecast(s: GameState, cc: string, months: number) {
  const t = months / 12,
    w = s.wages?.x[cc] ?? 0,
    tg = WAGE_OU.kappa * Math.log(Math.max(0.3, demand(s)));
  const m = tg + (w - tg) * Math.exp(-WAGE_OU.theta * t),
    v = (WAGE_OU.sigma ** 2 * (1 - Math.exp(-2 * WAGE_OU.theta * t))) / (2 * WAGE_OU.theta);
  const dt = dateOf(s),
    y = dt.getFullYear() + dt.getMonth() / 12;
  const trend = (countryPath(cc, y + t) / countryPath(cc, y)) * Math.pow(1.018, t);
  const mid = trend * Math.exp(m - w),
    sd = Math.sqrt(v);
  return { mid, lo: mid * Math.exp(-1.2816 * sd), hi: mid * Math.exp(1.2816 * sd) };
}
/** How tight the market is now: the cycle above (hot) or below (cool) its normal level. */
export function heat(s: GameState, cc: string): { v: number; l: string; k: "bad" | "warn" | "good" | "" } {
  const tg = WAGE_OU.kappa * Math.log(Math.max(0.3, demand(s))),
    x = s.wages?.x[cc] ?? tg,
    v = x; // log level vs normal (0)
  return v > 0.05
    ? { v, l: kept("Hot"), k: "bad" }
    : v > 0.015
      ? { v, l: kept("Warm"), k: "warn" }
      : v < -0.05
        ? { v, l: kept("Cold"), k: "good" }
        : v < -0.015
          ? { v, l: kept("Cool"), k: "good" }
          : { v, l: kept("Balanced"), k: "" };
}
/** Applicants per post scale down in hot markets and up in cold ones. */
export const heatApplicants = (s: GameState, cc: string) => Math.exp(-4 * heat(s, cc).v);

/** Merit matrix (WorldatWork practice): raise % by performance and position in range, scaled to fit a budget. */
export const MERIT = {
  perf: ["Low", "Solid", "Strong", "Top"],
  comp: ["Under P25", "P25–P50", "P50–P75", "Over P75"],
  grid: [
    [1, 0, 0, 0],
    [5, 3, 2, 0],
    [8, 5, 3, 1],
    [12, 8, 5, 2],
  ] as number[][],
};
/** Top of a pay range as a multiple of its midpoint (the market median): ranges spread ≈40% (WorldatWork). */
export const RANGE_MAX = 1.2;
export function meritPlan(s: GameState, budgetPct: number) {
  const ppl = s.people.filter((p) => !p.founder && !p.notice && p.internUntil == null);
  const rows = ppl.map((p) => {
    const where = payWhere(s, p),
      mgr = isManagement(p.track, p.level),
      med = marketRole(s, where, p.role, p.level, s.day, false, mgr),
      pc = percentileIn(p.salary, med, p.level, mgr);
    const perf = perfQ(s, p),
      comp = pc < 0.25 ? 0 : pc < 0.5 ? 1 : pc < 0.75 ? 2 : 3,
      // [#216] above the top of the range (median + 20%): "red-circled", no base raise until the market catches up
      red = p.salary > med * RANGE_MAX;
    return { p, med, pc, perf, comp, red, base: red ? 0 : MERIT.grid[perf][comp] };
  });
  const payroll = ppl.reduce((a, p) => a + p.salary, 0),
    want = rows.reduce((a, r) => a + (r.p.salary * r.base) / 100, 0);
  const k = want > 0 ? Math.min(3, (payroll * budgetPct) / 100 / want) : 0;
  // what the matrix can't use (a team already high in its ranges) is spread evenly over everyone but low performers:
  // a general (cost-of-living) increase on top of merit, as WorldatWork surveys report most firms do
  const left = (payroll * budgetPct) / 100 - want * k,
    el = rows.filter((r) => r.perf > 0 && !r.red),
    elPay = el.reduce((a, r) => a + r.p.salary, 0);
  const across = left > 1 && elPay ? (left / elPay) * 100 : 0;
  return {
    payroll,
    rows: rows.map((r) => ({ ...r, pct: Math.round((r.base * k + (r.perf > 0 && !r.red ? across : 0)) * 2) / 2 })),
    scale: k,
    across,
  };
}
function perfQ(s: GameState, p: Person) {
  const pf = perfOfLazy(s, p);
  if (!pf) return 1;
  return pf.pct >= 0.85 ? 3 : pf.pct >= 0.55 ? 2 : pf.pct >= 0.2 ? 1 : 0;
}
type PerfFn = (s: GameState, p: Person) => { pct: number } | null;
/** people.ts hands its perfOf over here (they import each other). A hoisted function keeps the hand-off safe whichever module loads first. */
export function setPerf(f: PerfFn) {
  (setPerf as unknown as { f?: PerfFn }).f = f;
}
const perfOfLazy: PerfFn = (s, p) => (setPerf as unknown as { f?: PerfFn }).f?.(s, p) ?? null;

/** Monthly cost of a hire in each country: median pay for the role + employer social security; abroad as a remote
 * contractor (no social security) if you have no office there. */
export function hireCost(s: GameState, role: string, lvl: number, ssOf: (cc: string, onsite: boolean) => number) {
  const home = homeCc(s); // [#63] your own country, wherever you start (every start city's country has a wage path)
  return WAGE_COUNTRIES.map((cc) => {
    const office = s.offices.find((o) => cityById(o.city).cc === cc),
      where = office ? { city: office.city } : { cc };
    const pay = marketRole(s, where, role, lvl),
      ss = ssOf(cc, !!office || cc === home);
    return {
      cc,
      pay,
      ss,
      total: Math.round(pay * (1 + ss)),
      how: office ? `employee at ${officeName(office)}` : cc === home && !s.offices.length ? "employee" : "remote contractor",
      heat: heat(s, cc),
    };
  }).sort((a, b) => a.total - b.total);
}
