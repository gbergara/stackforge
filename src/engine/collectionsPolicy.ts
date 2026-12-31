// [#278] Active collections policy: the Finance/CFO/accountants (and Legal counsel) chase overdue invoices by rules
// the player controls. Safe defaults: only polite reminders (after 7 days, minimum €100) are automatic; formal demands,
// court/agency escalation and write-off timing are opt-in. Every action records who did it and its outcome in the
// customer's timeline (#271).
import type { GameState, Person } from "./types";
import { seatHolder, seatOf } from "./exec";
import { roleOf } from "./data/people";
import type { CollectionActor } from "./collections";

export interface CollectionsPolicy {
  /** default true: automatic reminders when a finance/legal person exists; false leaves everything to the player */
  enabled?: boolean;
  /** days past due before a polite reminder; default 7 (repeats at most every 14 days) */
  remindAfter?: number;
  /** 0 = never auto-send a formal demand (burofax, €25); default 0. When on, at least 7 days */
  demandAfter?: number;
  /** 0 = never auto-escalate after a failed burofax; default 0. When on, at least 30 days */
  escalateAfter?: number;
  escalateTo?: "court" | "agency";
  /** never auto-chase invoices smaller than this; default €100 */
  minAmount?: number;
  /** write off at-risk invoices after this many days overdue; default 120 (0 = never) */
  writeOffAfter?: number;
}
export const COLLECTIONS_DEFAULTS: Required<CollectionsPolicy> = {
  enabled: true,
  remindAfter: 7,
  demandAfter: 0,
  escalateAfter: 0,
  escalateTo: "agency",
  minAmount: 100,
  writeOffAfter: 120,
};
const clampInt = (n: number, a: number, b: number) => Math.max(a, Math.min(b, Math.round(n)));
/** Current policy with defaults and safe bounds applied (old saves have no field yet). */
export function collectionsPolicy(s: GameState): Required<CollectionsPolicy> {
  const p = s.collections ?? {};
  const raw = { ...COLLECTIONS_DEFAULTS, ...p };
  return {
    enabled: raw.enabled !== false,
    remindAfter: clampInt(Number.isFinite(raw.remindAfter) ? raw.remindAfter : 7, 0, 90),
    demandAfter: raw.demandAfter > 0 ? clampInt(raw.demandAfter, 7, 180) : 0,
    escalateAfter: raw.escalateAfter > 0 ? clampInt(raw.escalateAfter, 30, 365) : 0,
    escalateTo: raw.escalateTo === "court" ? "court" : "agency",
    minAmount: Math.max(0, Math.min(1_000_000, Math.round(Number.isFinite(raw.minAmount) ? raw.minAmount : 100))),
    writeOffAfter: raw.writeOffAfter <= 0 ? 0 : clampInt(raw.writeOffAfter, 30, 730),
  };
}

export interface CollectionsActor {
  p: Person;
  /** seat/role label stored in the event (job titles stay English) */
  role: string;
  ctx: CollectionActor;
}
const working = (p: Person) => !p.notice;
const actor = (s: GameState, p: Person, fallback: string): CollectionsActor => {
  const role = seatOf(p, s) ?? roleOf(p.role).l ?? fallback;
  return {
    p,
    role,
    ctx: { by: p.id, byName: p.name, byRole: role, auto: true },
  };
};
/** Who chases invoices: the CFO/Finance seat holder, else the best finance-department person. */
export function financeCollectionsActor(s: GameState): CollectionsActor | null {
  const h = seatHolder(s, "finance");
  if (h.who && working(h.who)) return actor(s, h.who, "CFO");
  const f = s.people
    .filter((p) => roleOf(p.role).d === "finance" && !p.notice)
    .sort((a, b) => b.level - a.level || (b.lead ?? 0) - (a.lead ?? 0) || b.sk[3] - a.sk[3])[0];
  return f ? actor(s, f, "Finance team") : null;
}
/** Legal counsel handles formal demands and court/agency steps when present. */
export function legalCollectionsActor(s: GameState): CollectionsActor | null {
  const h = seatHolder(s, "legal");
  if (h.who && working(h.who)) return actor(s, h.who, "General Counsel");
  const l = s.people
    .filter((p) => roleOf(p.role).d === "legal" && !p.notice)
    .sort((a, b) => b.level - a.level || (b.lead ?? 0) - (a.lead ?? 0) || b.sk[3] - a.sk[3])[0];
  return l ? actor(s, l, "Legal counsel") : null;
}
/** Who the Finance/Legal team will say did the chase. */
export function collectionsActors(s: GameState) {
  const fin = financeCollectionsActor(s),
    leg = legalCollectionsActor(s);
  return {
    fin,
    leg,
    reminder: fin ?? leg,
    escalation: leg ?? fin,
  };
}
