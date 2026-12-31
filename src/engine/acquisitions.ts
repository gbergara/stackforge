import { kept } from "../i18n/core";
// [M114] Buying companies. A rolling market of companies for sale near your size (and, once you're big, ranked firms
// open to offers). Price = revenue × the era's software EV/Sales × a growth factor × a control premium of ≈30%
// (Mergerstat / Damodaran: median control premiums 25–35%). The seller knows the margin, you see a range until you pay
// for due diligence (≈1% of the price, at least €5k): asymmetric information, Akerlof (1970), "The market for lemons".
// After the deal: revenue and costs are yours every month; the first year carries integration costs (−6 points of margin)
// and a slight revenue drag, because most acquisitions underdeliver (Christensen et al. 2011, HBR "The New M&A Playbook":
// 70–90% fail to meet expectations). Growth then follows Gibrat (proportionate random growth with momentum).
// Goodwill is amortised over 10 years (Spain's PGC since 2016).
import type { Agreement, StaffRequest, Stance } from "./placements";
import type { GameState, Person } from "./types";
import { severance } from "./labour";
import { fnv } from "./rng";
import { dateOf, year } from "./core";
import { Rng } from "./rng";
import { citiesIn } from "./data/offices";
import { psMultiple, myRevenue } from "./ranking";
import { clamp } from "./models";
import { makeTargetProducts, type TargetProduct } from "./dealProducts";
import { isOutsourcingSub, outsourcingStats } from "./outsourcing";

export interface Deal {
  id: string;
  name: string;
  cc: string;
  city: string;
  what: string;
  rev: number;
  margin: number;
  lo: number;
  hi: number;
  g: number;
  heads: number;
  products: number;
  price: number;
  expires: number;
  dd?: boolean;
  firm?: string;
  /** [#277] explicit target products with seller-claimed and verified figures */
  items?: TargetProduct[];
  /** [#276] approximate founding day of the target company */
  founded?: number;
}
export interface Sub {
  id: string;
  name: string;
  cc?: string;
  what?: string;
  rev: number;
  margin: number;
  heads: number;
  products: number;
  since: number;
  paid: number;
  g: number;
  earned?: number;
  /** [#81] where it is based; staff kept as a share of what its revenue would carry (cuts lower it) */
  city?: string;
  lean?: number;
  /** [#277] product records carried from the deal, preserved on merge */
  items?: TargetProduct[];
  founded?: number;
  /** [#266] an outsourcing arm staffed by real teams in s.teams */
  kind?: "outsourcing";
  /** [#266] dated client receipts for the standalone P&L and trailing growth; client is set from new receipts */
  revLog?: { d: number; amt: number; client?: string }[];
  /** [#266] cumulative client receipts */
  earnedRev?: number;
  /** [#266] monthly cost snapshots for growth charts: day, monthly payroll + office share, heads */
  costLog?: { d: number; amt: number; heads: number }[];
  /** [#266] outsourcing arm finds and takes fitting client work on its own */
  auto?: boolean;
  /** [#266] the outsourcing company's own business: brand colour, managing director, pricing, reputation (0–100) */
  color?: string;
  md?: string;
  stance?: Stance;
  rep?: number;
  /** [#266] staffing agreements running, and clients asking for people */
  deals?: Agreement[];
  requests?: StaffRequest[];
  /** [#266] billable and available person-days this month, and by closed month */
  util?: { b: number; c: number; log: { d: number; b: number; c: number }[] };
  /** [#266] staffing invoices sent, last two years */
  staffLog?: { d: number; amt: number }[];
  /** [#266] smoothed sales effort */
  sales?: number;
  /** [#266] its account in the group's cash pool: receipts minus its costs since it was founded */
  acct?: number;
  /** [#266] the day its registration in a new country is complete */
  ready?: number;
}

const NICHE = [
  "booking software for clinics",
  "accounting for small shops",
  "a school management system",
  "logistics tracking",
  "a hotel channel manager",
  "online forms and surveys",
  "payroll for small firms",
  "a property-listing site",
  "event ticketing",
  "a photo-sharing app",
  "a recipe site with a big audience",
  "a translation agency platform",
  "fleet management",
  "e-learning courses",
  "a CRM for estate agents",
  "point-of-sale software",
  "IT consulting for banks",
  "web agency work for retailers",
  "a job board",
  "a casual games studio",
  "warehouse software",
  "a legal-documents service",
  "a dating app",
  "a fitness tracking app",
  "a newsletter platform",
  "security audits",
  "a parking app",
  "a farm-management tool",
];
const A = [
  "Bri",
  "Cal",
  "Dun",
  "Ela",
  "Fro",
  "Gri",
  "Hol",
  "Ith",
  "Jas",
  "Kel",
  "Lor",
  "Mon",
  "Nim",
  "Oak",
  "Pim",
  "Quo",
  "Ros",
  "Sta",
  "Tur",
  "Uni",
  "Vol",
  "Wyn",
  "Yar",
  "Zan",
];
const B = ["ware", "tek", "ly", "io", "byte", "soft", "stack", "loop", "dock", "grid", "path", "base"];
const CC = ["ES", "ES", "ES", "PT", "FR", "DE", "IT", "GB", "NL", "PL", "SE", "IE", "US", "US", "EE", "CZ", "RO", "AR", "MX", "BR"];
const drng = (s: GameState) => {
  const w = s.world!;
  w.drng ??= new Rng(((s.rng?.[1] ?? 7) ^ 0x51ed27) >>> 0).s as [number, number, number, number];
  return new Rng(w.drng);
};

/** Enterprise value: revenue × EV/Sales of the era × growth factor; profitable firms are worth more. */
export function worth(s: GameState, rev: number, g: number, margin: number) {
  const d = dateOf(s),
    m = psMultiple(d.getFullYear() + d.getMonth() / 12);
  return rev * m * clamp(1 + 2.5 * g, 0.5, 3) * clamp(0.6 + 2 * margin, 0.3, 1.4);
}
/** [#350] A services firm sells people's time, so it is worth far less than a software firm of the same size: EV/Sales
 * 1.48 for computer services (Damodaran, January 2026), never above the era's software multiple. */
export const SERVICES_EV_SALES = 1.48;
export function servicesWorth(s: GameState, rev: number, g: number, margin: number) {
  const d = dateOf(s);
  // growth moves the price of a services firm less: it has to hire for every euro it adds
  return (
    worth(s, rev, clamp(g, -0.2, 0.2), margin) *
    Math.min(1, SERVICES_EV_SALES / Math.max(0.01, psMultiple(d.getFullYear() + d.getMonth() / 12)))
  );
}
export const PREMIUM = 0.3;
export const ddCost = (d: Deal) => Math.max(5000, Math.round((d.price * 0.01) / 100) * 100);

/** Monthly: deals expire, new ones arrive (3–6 open), scaled to your size; big ranked firms once you're large. */
export function dealsMonth(s: GameState) {
  if (!s.company || !s.world) return;
  const w = s.world,
    r = drng(s);
  w.deals = (w.deals ?? []).filter((d) => d.expires > s.day);
  const me = Math.max(80_000, myRevenue(s).ttm);
  while (w.deals.length < 4 + (r.chance(0.5) ? 1 : 0)) {
    const rev = Math.round((me * Math.exp(r.gauss(Math.log(0.4), 0.9))) / 1000) * 1000,
      cc = r.pick(CC),
      cs = citiesIn(cc);
    const margin = clamp(r.gauss(0.08, 0.14), -0.35, 0.4),
      g = clamp(r.gauss(0.1, 0.18), -0.3, 0.8),
      spread = 0.08 + r.next() * 0.1;
    const lo = margin - spread * (0.3 + r.next()),
      hi = margin + spread * (0.3 + r.next()); // the true margin is somewhere in the range, not always the middle
    const shown = (lo + hi) / 2; // sellers price on what they show
    const deal: Deal = {
      id: `d${s.day}-${w.deals.length}-${Math.floor(r.next() * 1e6)}`,
      name: `${r.pick(A)}${r.pick(B)}`,
      cc,
      city: cs.length ? r.pick(cs).l : "",
      what: r.pick(NICHE),
      rev,
      margin,
      lo,
      hi,
      g,
      heads: Math.max(2, Math.round(rev / (60000 * Math.pow(1.025, year(s) - 1998)))),
      products: 1 + Math.floor(r.next() * 3),
      price: Math.round((worth(s, rev, g, shown) * (1 + PREMIUM)) / 1000) * 1000,
      expires: s.day + 45 + Math.floor(r.next() * 60),
    };
    deal.items = makeTargetProducts(s, deal);
    deal.founded = s.day - 365 * (2 + (fnv(deal.id) % 12));
    w.deals.push(deal);
  }
  // a large ranked firm open to offers, when you could almost afford one
  const firms = w.firms.filter((f) => f.gone == null).sort((a, b) => a.rev - b.rev);
  const small = firms[0];
  if (small && s.cash > worth(s, small.rev, 0.1, 0.1) * 0.5 && !w.deals.some((d) => d.firm) && r.chance(0.3)) {
    const g = 0.1,
      margin = clamp(r.gauss(0.12, 0.08), -0.1, 0.3);
    const deal: Deal = {
      id: `d${s.day}-f${small.id}`,
      name: small.name,
      cc: small.cc,
      city: small.city,
      what: kept("a large software firm (ranked)"),
      rev: small.rev,
      margin,
      lo: margin - 0.05,
      hi: margin + 0.05,
      g,
      heads: Math.round(small.rev / 150000),
      products: 4 + Math.floor(r.next() * 6),
      price: Math.round((worth(s, small.rev, g, margin) * (1 + PREMIUM)) / 1e5) * 1e5,
      expires: s.day + 60,
      firm: small.id,
    };
    deal.items = makeTargetProducts(s, deal);
    deal.founded = s.day - 365 * (14 + (fnv(deal.id) % 24));
    w.deals.push(deal);
  }
}
export const subValue = (s: GameState, x: Sub) => {
  if (isOutsourcingSub(x)) {
    const st = outsourcingStats(s, x);
    return servicesWorth(s, st.revenue, st.growth, st.margin);
  }
  return worth(s, x.rev, x.g, x.margin);
};
/** What a buyer pays you today: its worth less a tenth, no control premium for you. */
export const salePrice = (s: GameState, x: Sub) => Math.max(0, Math.round((subValue(s, x) * 0.9) / 1000) * 1000);

// ── [#81] Cutting a subsidiary's staff ────────────────────────────────────────────────────────────────────────────
// Staff are about 70% of a software firm's costs (personnel share of opex in SaaS benchmarks, e.g. KeyBanc Capital
// Markets SaaS Survey). Output follows a Cobb-Douglas production function with a labour elasticity of 0.75 (Cobb &
// Douglas 1928, "A Theory of Production"): revenue × (kept share)^0.75. Costs: the staff part falls with the people,
// the rest with revenue. Severance is the law where they work, for someone at the firm's average pay with its average
// tenure (taken as 3 years); a transfer of undertaking keeps their tenure (EU Directive 2001/23/EC; Spain ET art. 44).
export const STAFF_SHARE = 0.7;
export const LABOUR_ELASTICITY = 0.75;
const avgPay = (x: Sub) => (x.rev * (1 - x.margin) * STAFF_SHARE) / Math.max(1, x.heads) / 12;
/** what letting n of a subsidiary's people go costs and does */
export function trimPlan(s: GameState, x: Sub, n: number) {
  n = Math.max(0, Math.min(x.heads - 1, Math.round(n)));
  const k = (x.heads - n) / x.heads,
    one = severance(
      s,
      { salary: avgPay(x), hired: s.day - 3 * 365, cc: x.cc ?? "ES", eng: "eor", founder: false, mode: "remote" } as unknown as Person,
      false,
    ).amt,
    rev = x.rev * Math.pow(k, LABOUR_ELASTICITY),
    cost = x.rev * (1 - x.margin) * (STAFF_SHARE * k + (1 - STAFF_SHARE) * (rev / Math.max(1, x.rev)));
  return { n, cost: Math.round(one * n), rev, margin: clamp(1 - cost / Math.max(1, rev), -0.5, 0.6), k };
}

// ── [M118] Merging an acquired company in: its products become yours, its people join you ─────────────────────────
// Post-acquisition reality: acquired staff leave at roughly twice the normal rate in the first years (Ranft & Lord 2000;
// Kapoor & Lim 2007, AMJ: acquired inventors' turnover and productivity) and the first months are rough (uncertainty,
// new processes), so merged people start at lower morale. Large firms are run as subsidiaries: merging hundreds of
// people at once is beyond a small company.
export const MERGE_MAX = 60;
