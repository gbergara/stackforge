// [#278] Active collections policy: the Finance/CFO/accountants (and Legal counsel) chase overdue invoices by rules
// the player controls. Safe defaults: only polite reminders (after 7 days, minimum €100) are automatic; formal demands,
// court/agency escalation and write-off timing are opt-in. Every action records who did it and its outcome in the
// customer's timeline (#271).
import type { GameState, Person, Receivable } from "./types";
import { feedMsg, listMsg, type FeedMessage } from "../i18n/messages";
import { year } from "./core";
import { feed } from "./core";
import { seatHolder, seatOf } from "./exec";
import { roleOf } from "./data/people";
import { legalCov } from "./employment";
import { canChase, chase, courtCost, remindInvoice, type CollectionActor } from "./collections";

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
/** Change the policy from Finance/Invoices; bounds keep silly values safe. */
export function setCollectionsPolicy(s: GameState, patch: Partial<CollectionsPolicy>): string {
  const cur = collectionsPolicy(s),
    next: Required<CollectionsPolicy> = { ...cur };
  if (typeof patch.enabled === "boolean") next.enabled = patch.enabled;
  if (patch.remindAfter != null && Number.isFinite(patch.remindAfter)) next.remindAfter = clampInt(patch.remindAfter, 0, 90);
  if (patch.demandAfter != null && Number.isFinite(patch.demandAfter))
    next.demandAfter = patch.demandAfter <= 0 ? 0 : clampInt(patch.demandAfter, 7, 180);
  if (patch.escalateAfter != null && Number.isFinite(patch.escalateAfter))
    next.escalateAfter = patch.escalateAfter <= 0 ? 0 : clampInt(patch.escalateAfter, 30, 365);
  if (patch.escalateTo === "court" || patch.escalateTo === "agency") next.escalateTo = patch.escalateTo;
  if (patch.minAmount != null && Number.isFinite(patch.minAmount))
    next.minAmount = Math.max(0, Math.min(1_000_000, Math.round(patch.minAmount)));
  if (patch.writeOffAfter != null && Number.isFinite(patch.writeOffAfter))
    next.writeOffAfter = patch.writeOffAfter <= 0 ? 0 : clampInt(patch.writeOffAfter, 30, 730);
  s.collections = next;
  return "";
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

/** Probability used by the existing collections model for a step, for the expected-value gate. */
export function expectedCollectionProb(s: GameState, inv: Receivable, st: "letter" | "court" | "agency"): number {
  const c = s.clients[inv.client],
    cl = inv.cl ?? {},
    legal = legalCov(s);
  if (st === "letter") return Math.min(0.95, (inv.bad ? 0.3 : 0.75) + (cl.late ? 0.1 : 0) + (cl.keep ? 0.1 : 0) + 0.15 * legal);
  if (st === "agency") return Math.min(1, (inv.bad ? 0.4 : 0.65) + (cl.keep ? 0.1 : 0));
  if (year(s) < 2001) return Math.min(0.95, 0.7 + (cl.late ? 0.05 : 0) + 0.15 * legal);
  // proceso monitorio: 45% pays, 35% enforcement, 20% trial (same draws as collections.ts)
  const enforce = Math.min(0.95, 0.65 + 0.1 * legal),
    trial = Math.min(0.95, 0.75 + (cl.late ? 0.05 : 0) + 0.15 * legal);
  void c;
  return 0.45 + 0.35 * enforce + 0.2 * trial;
}
/** Don't spend good money after bad: only auto-step when expected recovery beats the cash cost. */
export function worthAutoCollection(s: GameState, inv: Receivable, st: "letter" | "court" | "agency"): boolean {
  if (st === "letter") return expectedCollectionProb(s, inv, st) * inv.amt > 25;
  if (st === "court") return expectedCollectionProb(s, inv, st) * inv.amt > Math.max(25, courtCost(s, inv));
  return expectedCollectionProb(s, inv, "agency") * inv.amt * 0.8 > 25;
}
/** Keep high-satisfaction clients out of automatic court/agency (manual buttons still work). */
function relationshipOk(s: GameState, inv: Receivable): boolean {
  const c = s.clients[inv.client];
  if (!c || inv.bad) return true;
  return c.sat < 65;
}

export interface AutoCollectionResult {
  invId: string;
  client: string;
  kind: "remind" | "letter" | "court" | "agency";
  actor: string;
  msg: string;
}
/** Daily: Finance/Legal work overdue invoices by the policy. Returns what was done (for tests/summary). */
export function collectionsAutoTick(s: GameState): AutoCollectionResult[] {
  if (!s.company) return [];
  const pol = collectionsPolicy(s);
  if (!pol.enabled) return [];
  const who = collectionsActors(s);
  if (!who.fin && !who.leg) return [];
  const out: AutoCollectionResult[] = [];
  for (const inv of [...s.receivables]) {
    const over = s.day - inv.due;
    if (over <= 0) continue;
    if (pol.minAmount > 0 && inv.amt < pol.minAmount) continue;
    if (inv.bad && pol.writeOffAfter > 0 && over >= pol.writeOffAfter) continue;
    if (inv.stage === "court" || inv.stage === "agency") continue;
    const c = s.clients[inv.client];
    if (inv.stage === "letter") {
      // wait for the burofax reply window; then optionally escalate if the policy says so
      if (inv.resolve != null) continue;
      if (pol.escalateAfter <= 0 || over < pol.escalateAfter) continue;
      if (!relationshipOk(s, inv)) continue;
      if (!worthAutoCollection(s, inv, pol.escalateTo)) continue;
      const a = who.escalation;
      if (!a || canChase(s, inv, pol.escalateTo) !== "") continue;
      const msg = chase(s, inv.id, pol.escalateTo, a.ctx);
      out.push({ invId: inv.id, client: inv.client, kind: pol.escalateTo, actor: a.p.name, msg });
      continue;
    }
    // no stage yet: formal demand first if policy asks and it is worth it
    if (pol.demandAfter > 0 && over >= pol.demandAfter) {
      const a = who.escalation;
      if (a && canChase(s, inv, "letter") === "" && worthAutoCollection(s, inv, "letter")) {
        const msg = chase(s, inv.id, "letter", a.ctx);
        out.push({ invId: inv.id, client: inv.client, kind: "letter", actor: a.p.name, msg });
        continue;
      }
    }
    // polite reminder (at most every 14 days; skip clients already at zero satisfaction unless at risk)
    if (
      pol.remindAfter >= 0 &&
      over >= pol.remindAfter &&
      (inv.reminded == null || s.day - inv.reminded >= 14) &&
      (inv.bad || !c || c.sat > 5)
    ) {
      const a = who.reminder;
      if (!a) continue;
      const msg = remindInvoice(s, inv.id, a.ctx);
      out.push({ invId: inv.id, client: inv.client, kind: "remind", actor: a.p.name, msg });
    }
  }
  if (out.length) {
    const names = [...new Set(out.map((x) => x.actor))].map((n) => n.split(" ")[0]);
    const counts = (k: AutoCollectionResult["kind"]) => out.filter((x) => x.kind === k).length;
    const bits: FeedMessage[] = [];
    if (counts("remind")) bits.push(feedMsg("{{n}} reminder{{v1}}", { n: counts("remind"), v1: counts("remind") === 1 ? "" : "s" }));
    if (counts("letter")) bits.push(feedMsg("{{n}} formal demand{{v1}}", { n: counts("letter"), v1: counts("letter") === 1 ? "" : "s" }));
    if (counts("court")) bits.push(feedMsg("{{n}} court claim{{v1}}", { n: counts("court"), v1: counts("court") === 1 ? "" : "s" }));
    if (counts("agency")) bits.push(feedMsg("{{n}} agency handoff{{v1}}", { n: counts("agency"), v1: counts("agency") === 1 ? "" : "s" }));
    feed(
      s,
      "",
      feedMsg("Collections policy: {{list}}", { list: listMsg(bits) }),
      feedMsg("{{who}} worked {{n}} overdue invoice{{v1}} automatically. See Finance → Invoices for the timeline and policy.", {
        who: names.join(" & "),
        n: out.length,
        v1: out.length === 1 ? "" : "s",
      }),
    );
  }
  return out;
}
