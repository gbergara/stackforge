// [#279/#276] Permanent M&A and footprint decision history. Purchases, mergers, sales and closures are recorded as
// structured events (no free prose), so Company → Mergers & acquisitions, the all-hands and employee cards can show
// what happened to each target's products, people, team and office. Dzygar puts them together, and works out what older
// saves don't record.
import { ask } from "./ask";
import type { GameState, Person } from "./types";

export type MaRationale = "growth" | "market" | "turnaround" | "products" | "expansion";
export interface MaEvent {
  id: string;
  day: number;
  kind: "bought" | "merged" | "sold" | "closed" | "footprint";
  /** target company / sub id / person / listing / office depending on kind */
  targetId?: string;
  targetName?: string;
  targetCc?: string;
  targetCity?: string;
  founded?: number;
  /** buyer company name at the time of the deal (the current company name is the fallback) */
  buyer?: string;
  what?: string;
  price?: number;
  rev?: number;
  heads?: number;
  products?: number;
  rationale?: MaRationale;
  subId?: string;
  /** acquisition target this footprint decision was part of (integration review) */
  acqTarget?: string;
  /** footprint option outcome */
  optionKey?: string;
  optionKind?: string;
  level?: string;
  status?: "done" | "declined" | "pending" | "blocked" | "subsidiary" | "merged" | "integrated" | "sold" | "closed";
  officeId?: string;
  otherOfficeId?: string;
  listingId?: string;
  monthlySaving?: number;
  oneTimeCost?: number;
  /** what came with a merger or was listed for a subsidiary */
  productIds?: string[];
  productNames?: string[];
  productCount?: number;
  employeeIds?: string[];
  teamId?: string;
  teamName?: string;
}
export type MaStatus = "subsidiary" | "integrated" | "sold" | "closed";
export interface MaDeal {
  key: string;
  targetName: string;
  targetCc?: string;
  targetCity?: string;
  founded?: number;
  buyer?: string;
  what?: string;
  price?: number;
  rationale?: MaRationale;
  day: number;
  status: MaStatus;
  productIds: string[];
  productNames: string[];
  productCount: number;
  teamId?: string;
  teamName?: string;
  officeId?: string;
  employeeIds: string[];
  events: MaEvent[];
}
/** One record per company you bought, merged, sold or closed, the newest first (dzygar/game/src/ma_history.rs). */
export const maDeals = (s: GameState) => ask<MaDeal[]>(s, { q: "deals" });
/** Where an acquired employee came from, and the day they joined (old saves fall back to acquired day). */
export function acquisitionSource(s: GameState, p: Person): { name?: string; day: number; dealKey?: string } | null {
  if (p.acquired == null || p.founder) return null;
  const deals = maDeals(s);
  const deal =
    deals.find((d) => d.employeeIds.includes(p.id)) ??
    deals.find((d) => p.acqDeal && d.key === p.acqDeal) ??
    deals.find((d) => d.day === p.acquired);
  return { name: p.acqFrom ?? deal?.targetName, day: p.acquired, dealKey: p.acqDeal ?? deal?.key };
}
