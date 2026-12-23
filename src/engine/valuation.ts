// [M99] What a property is worth today: a hedonic estimate built from multiplicative factors (Rosen 1974), each shown
// to the player. Market index × local cycle × condition/wear × tenancy × its own drift.
//  - wear: residential buildings lose ≈1% of value a year before maintenance (Harding, Rosenthal & Sirmans 2007,
//    "Depreciation of housing capital"), capped at −15%;
//  - a sitting tenant: a buyer can't move in, so let homes sell ≈7% below vacant possession; a tenant in arrears ≈15%;
//  - commercial property is priced on its income: a let office is half market value, half rent ÷ yield (7%);
//  - every property drifts on its own around the index: an AR(1) in logs, ρ 0.9 a month, σ 1.2% (≈3% stationary),
//    the idiosyncratic part of repeat-sales indices (Case & Shiller 1987).
import type { GameState, Office } from "./types";
import { feed, fmt$, rng, year } from "./core";
import { deptCap } from "./hr";
import { label, propMonth } from "./property";
import { mortRate } from "./life";
import { HOME_CITY, cityById, condOf } from "./data/offices";
import { cycle, occupants, priceM2 } from "./offices";
import { priceOf } from "./life";

export interface ValPart { l: string; f: number; why: string }
export interface Val { value: number; base: number; parts: ValPart[] }
type Res = { type: string; f?: number; city?: string; since?: number; idio?: number; cyc0?: number };

const YIELD = 0.07;
/** a city's cycle against the home city's (the Spanish index already moves the base) */
const drift = (s: GameState, city?: string) => (city ? cycle(s, city) / cycle(s, HOME_CITY) : 1);
const round = (v: number) => Math.round(v / 500) * 500;

export function homeValue(s: GameState, h: Res, tenant?: { arrears: number } | null): Val {
  const base = priceOf(s, h.type) * (h.f ?? 1), parts: ValPart[] = [];
  const d = drift(s, h.city); h.cyc0 ??= d;
  if (h.city && Math.abs(d / h.cyc0 - 1) > 0.001) parts.push({ l: `${cityById(h.city).l} market`, f: d / h.cyc0, why: "the city's property cycle against Spain's since you bought" });
  const yrs = Math.max(0, (s.day - (h.since ?? s.day)) / 365);
  if (yrs >= 0.5) parts.push({ l: "Wear and age", f: Math.max(0.85, 1 - 0.01 * yrs), why: `${yrs.toFixed(1)} years: ≈1% a year (Harding, Rosenthal & Sirmans 2007)` });
  if (tenant) parts.push(tenant.arrears ? { l: "Tenant not paying", f: 0.85, why: "buyers price in a slow eviction" } : { l: "Sitting tenant", f: 0.93, why: "a buyer can't move in until the lease ends" });
  if (h.idio) parts.push({ l: "This street", f: Math.exp(h.idio), why: "its own ups and downs around the index (Case & Shiller 1987)" });
  return { base, parts, value: round(parts.reduce((a, p) => a * p.f, base)) };
}

export function officeValue(s: GameState, o: Office & { idio?: number }): Val {
  const base = o.m2 * priceM2(s, o.city), parts: ValPart[] = [];
  const c = condOf(o.cond);
  parts.push({ l: `Condition: ${c.l.toLowerCase()}`, f: c.f, why: `${Math.round(o.cond)}/100; wears ≈3 points a year, renovate to restore` });
  if (o.sublet?.whole) {
    const inv = (o.sublet.rent * 12) / YIELD, mkt = base * c.f, f = Math.max(0.8, Math.min(1.3, 0.5 + (0.5 * inv) / mkt));
    parts.push({ l: `Let to ${o.sublet.who}`, f, why: `investors pay for the income: ${Math.round(o.sublet.rent * 12 / 1000)}k a year at a ${YIELD * 100}% yield is worth ${Math.round(inv / 1000)}k` });
  }
  if (o.idio) parts.push({ l: "This building", f: Math.exp(o.idio), why: "its own ups and downs around the city index (Case & Shiller 1987)" });
  return { base, parts, value: round(parts.reduce((a, p) => a * p.f, base)) };
}

/** Monthly: each property's own drift moves (AR(1) in logs). */
export function valuationMonth(s: GameState) {
  const r = rng(s);
  const step = (x: { idio?: number }) => { x.idio = 0.9 * (x.idio ?? 0) + r.gauss(0, 0.012); };
  for (const o of s.offices) if (o.own) step(o as { idio?: number });
  for (const p of s.props ?? []) step(p);
  if (s.home.own) step(s.home);
  void year;
}

/** [M99] Monthly tips: your accountant flags an office worth much more than you paid that nobody uses (or that's
 * let), and an estate agent writes about rentals that have gained a lot or whose net yield has fallen below
 * the mortgage rate (money in the flat earns less than paying down debt would). At most once a year each. */
export function propertyTips(s: GameState) {
  const fin = deptCap(s, "finance");
  if (fin.cap && s.offices.length > 1) for (const o of s.offices as (Office & { paid?: number; tipDay?: number })[]) {
    if (!o.own || (o.tipDay != null && s.day - o.tipDay < 365)) continue;
    o.paid ??= s.propHist?.["o:" + o.id]?.ev[0]?.v ?? o.value;
    const net = Math.round(o.value * 0.95 - (o.loan?.bal ?? 0)), gain = o.value / Math.max(1, o.paid) - 1;
    const idle = occupants(s, o).length === 0, let_ = !!o.sublet?.whole;
    if (gain < 0.25 || !(idle || let_)) continue;
    o.tipDay = s.day;
    const first = fin.who.split(" ")[0];
    feed(s, "decision", `${first}: ${o.name} is worth ${Math.round(gain * 100)}% more than you paid`,
      `Estimated at ${fmt$(o.value)} against ${fmt$(o.paid)}. ${idle ? "Nobody works there." : `It's let to ${o.sublet!.who} for ${fmt$(o.sublet!.rent)} a month.`} Selling now would bring about ${fmt$(net)} after fees${o.loan ? " and the mortgage" : ""}.`,
      [{ label: `Sell for ≈ ${fmt$(net)}`, action: { t: "leaveOffice", id: o.id } }, { label: "Keep it", action: { t: "noop" } }]);
  }
  for (const p of (s.props ?? [])) {
    if (p.tipDay != null && s.day - p.tipDay < 365) continue;
    const m = propMonth(s, p), gain = p.paid ? p.value / p.paid - 1 : 0, y = p.tenant && !p.tenant.arrears ? ((m.rent - m.costs) * 12) / Math.max(1, p.value) : null, rate = mortRate(s);
    const rich = gain >= 0.3, poor = y != null && y < rate;
    if (!rich && !poor) continue;
    p.tipDay = s.day;
    const net = Math.round(p.value * 0.97 - (p.loan?.bal ?? 0));
    feed(s, "decision", `Estate agent: your ${label(p)}${rich ? ` is worth ${Math.round(gain * 100)}% more than you paid` : " earns less than a mortgage costs"}`,
      `${rich ? `Valued at ${fmt$(p.value)}; you paid ${fmt$(p.paid)}.` : `Rent after costs is ${(y! * 100).toFixed(1)}% of its value a year, below today's mortgage rate of ${(rate * 100).toFixed(1)}%: paying down debt or investing elsewhere would earn more.`} Selling would leave you about ${fmt$(net)}${p.loan ? " after the mortgage" : ""}.`,
      [{ label: `Sell for ≈ ${fmt$(net)}`, action: { t: "sellLet", id: p.id } }, { label: "Keep it", action: { t: "noop" } }]);
  }
}
