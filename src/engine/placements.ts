// [#266] Staffing agreements of an outsourcing company: the data, and the look-ups other systems need (who is away at a
// client). Types and pure look-ups only, so work.ts and contracts.ts can use them without importing the model.
import type { GameState, RoleId } from "./types";
import type { Sub } from "./acquisitions";

/** A client renting named people by the day for a term. */
export interface Agreement {
  id: string;
  client: string;
  ctype: string;
  big: boolean;
  role: RoleId;
  seats: number;
  /** skill the client expects (0–100) */
  need: number;
  /** price of one person-day */
  rate: number;
  start: number;
  end: number;
  /** months signed (and renewed) at a time */
  term: number;
  people: string[];
  /** client satisfaction 0–100 */
  sat: number;
  /** person-days worked since the last invoice */
  days: number;
  /** invoiced so far */
  billed: number;
  /** the day a seat was left empty */
  empty?: number;
  renewals?: number;
}
/** A client asking the company for people. */
export interface StaffRequest {
  id: string;
  client: string;
  ctype: string;
  big: boolean;
  role: RoleId;
  seats: number;
  need: number;
  rate: number;
  term: number;
  arr: number;
  exp: number;
}
export type Stance = "value" | "market" | "premium";

export const agreementsOf = (x: Sub) => x.deals ?? [];
/** Everyone working at a client under an agreement, by person. */
export function placedMap(s: GameState): Map<string, { sub: Sub; a: Agreement }> {
  const out = new Map<string, { sub: Sub; a: Agreement }>();
  for (const x of s.subs ?? []) for (const a of x.deals ?? []) for (const id of a.people) out.set(id, { sub: x, a });
  return out;
}
export function placementOf(s: GameState, pid: string) {
  for (const x of s.subs ?? []) for (const a of x.deals ?? []) if (a.people.includes(pid)) return { sub: x, a };
  return null;
}
