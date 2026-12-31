import { tr } from "../i18n/core";
// [M99] What a property is worth today: a hedonic estimate built from multiplicative factors (Rosen 1974), each shown
// to the player. Market index × local cycle × condition/wear × tenancy × its own drift.
//  - wear: residential buildings lose ≈1% of value a year before maintenance (Harding, Rosenthal & Sirmans 2007,
//    "Depreciation of housing capital"), capped at −15%;
//  - a sitting tenant: a buyer can't move in, so let homes sell ≈7% below vacant possession; a tenant in arrears ≈15%;
//  - commercial property is priced on its income: a let office is half market value, half rent ÷ yield (7%);
//  - every property drifts on its own around the index: an AR(1) in logs, ρ 0.9 a month, σ 1.2% (≈3% stationary),
//    the idiosyncratic part of repeat-sales indices (Case & Shiller 1987).
import type { GameState, Office } from "./types";
import { HOME_CITY, cityById, condOf } from "./data/offices";
import { cycle, priceM2 } from "./offices";
import { priceOf } from "./life";

export interface ValPart {
  l: string;
  f: number;
  why: string;
}
export interface Val {
  value: number;
  base: number;
  parts: ValPart[];
}
type Res = { type: string; f?: number; city?: string; since?: number; idio?: number; cyc0?: number };

const YIELD = 0.07;
/** a city's cycle against the home city's (the Spanish index already moves the base) */
const drift = (s: GameState, city?: string) => (city ? cycle(s, city) / cycle(s, HOME_CITY) : 1);
const round = (v: number) => Math.round(v / 500) * 500;

export function homeValue(s: GameState, h: Res, tenant?: { arrears: number } | null): Val {
  const base = priceOf(s, h.type) * (h.f ?? 1),
    parts: ValPart[] = [];
  const d = drift(s, h.city);
  h.cyc0 ??= d;
  if (h.city && Math.abs(d / h.cyc0 - 1) > 0.001)
    parts.push({
      l: tr("{{city}} market", { city: tr(cityById(h.city).l) }),
      f: d / h.cyc0,
      why: tr("the city's property cycle against Spain's since you bought"),
    });
  const yrs = Math.max(0, (s.day - (h.since ?? s.day)) / 365);
  if (yrs >= 0.5)
    parts.push({
      l: tr("Wear and age"),
      f: Math.max(0.85, 1 - 0.01 * yrs),
      why: tr("{{v0}} years: ≈1% a year (Harding, Rosenthal & Sirmans 2007)", { v0: yrs.toFixed(1) }),
    });
  if (tenant)
    parts.push(
      tenant.arrears
        ? { l: tr("Tenant not paying"), f: 0.85, why: tr("buyers price in a slow eviction") }
        : { l: tr("Sitting tenant"), f: 0.93, why: tr("a buyer can't move in until the lease ends") },
    );
  if (h.idio)
    parts.push({ l: tr("This street"), f: Math.exp(h.idio), why: tr("its own ups and downs around the index (Case & Shiller 1987)") });
  return { base, parts, value: round(parts.reduce((a, p) => a * p.f, base)) };
}

export function officeValue(s: GameState, o: Office & { idio?: number }): Val {
  const base = o.m2 * priceM2(s, o.city),
    parts: ValPart[] = [];
  const c = condOf(o.cond);
  parts.push({
    l: tr("Condition: {{v}}", { v: tr(c.l).toLowerCase() }),
    f: c.f,
    why: tr("{{v0}}/100; wears ≈3 points a year, renovate to restore", { v0: Math.round(o.cond) }),
  });
  if (o.sublet?.whole) {
    const inv = (o.sublet.rent * 12) / YIELD,
      mkt = base * c.f,
      f = Math.max(0.8, Math.min(1.3, 0.5 + (0.5 * inv) / mkt));
    parts.push({
      l: tr("Let to {{v0}}", { v0: o.sublet.who }),
      f,
      why: tr("investors pay for the income: {{v0}}k a year at a {{v1}}% yield is worth {{v2}}k", {
        v0: Math.round((o.sublet.rent * 12) / 1000),
        v1: YIELD * 100,
        v2: Math.round(inv / 1000),
      }),
    });
  }
  if (o.idio)
    parts.push({
      l: tr("This building"),
      f: Math.exp(o.idio),
      why: tr("its own ups and downs around the city index (Case & Shiller 1987)"),
    });
  return { base, parts, value: round(parts.reduce((a, p) => a * p.f, base)) };
}
