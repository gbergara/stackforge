// [#279/#276] Permanent M&A and footprint decision history. Purchases, mergers, sales and closures are recorded as
// structured events (no free prose), so Company → Mergers & acquisitions, the all-hands and employee cards can show
// what happened to each target's products, people, team and office. Older saves have no list yet: maDeals() derives a
// minimal record from current subsidiaries, acquired products and acquired people.
import type { GameState, Person } from "./types";
import { uid } from "./core";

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
/** Append one event; capped so the save stays small. */
export function recordMaEvent(s: GameState, e: Omit<MaEvent, "id" | "day">): MaEvent {
  const ev: MaEvent = { ...e, id: uid(s, "ma"), day: s.day, buyer: e.buyer ?? s.company?.name };
  const list = (s.maHistory ??= []);
  list.push(ev);
  if (list.length > 400) list.splice(0, list.length - 400);
  return ev;
}
export function acquisitionRationale(
  s: GameState,
  d: { what?: string; g?: number; margin?: number; heads?: number; products?: number; items?: { cat?: string }[] },
): MaRationale {
  if ((d.margin ?? 0) < 0.02) return "turnaround";
  if ((d.g ?? 0) >= 0.18) return "growth";
  const cats = new Set((d.items ?? []).map((x) => x.cat).filter(Boolean) as string[]);
  if (cats.size && ![...cats].some((c) => s.products.some((p) => p.cat === c))) return "market";
  if ((d.items?.length ?? 0) + (d.products ?? 0) > 2) return "products";
  return "expansion";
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
const uniq = <T>(a: T[]) => [...new Set(a)];
function targetProps(events: MaEvent[]) {
  const pick = <K extends keyof MaEvent>(k: K): MaEvent[K] | undefined => {
    for (const e of events) if (e[k] != null && e[k] !== "") return e[k];
    return undefined;
  };
  return {
    targetName: pick("targetName"),
    targetCc: pick("targetCc"),
    targetCity: pick("targetCity"),
    founded: pick("founded"),
    buyer: pick("buyer"),
    what: pick("what"),
    rationale: pick("rationale"),
    price:
      [...events].reverse().find((e) => (e.kind === "bought" || e.kind === "merged") && e.price != null)?.price ??
      events.find((e) => e.price != null)?.price,
    day: Math.min(...events.map((e) => e.day)),
    productIds: uniq(events.flatMap((e) => e.productIds ?? [])),
    productNames: uniq(events.flatMap((e) => e.productNames ?? [])),
    productCount: Math.max(
      0,
      ...events.map((e) => e.productCount ?? Math.max(e.productIds?.length ?? 0, e.productNames?.length ?? 0, e.products ?? 0)),
    ),
    teamId: pick("teamId"),
    teamName: pick("teamName"),
    officeId: pick("officeId"),
    employeeIds: uniq(events.flatMap((e) => e.employeeIds ?? [])),
  };
}
/** All acquisitions/mergers/sales, one record per target (newest first), with old-save derivation. */
export function maDeals(s: GameState): MaDeal[] {
  const groups = new Map<string, MaEvent[]>();
  const add = (key: string, e: MaEvent) => {
    const g = groups.get(key);
    if (g) g.push(e);
    else groups.set(key, [e]);
  };
  for (const e of s.maHistory ?? []) {
    if (e.kind === "footprint") continue;
    add(e.subId ?? e.targetId ?? e.targetName ?? e.id, { ...e }); // a copy: what is worked out below stays out of the record
  }
  // Old saves: current subsidiaries without a recorded purchase event.
  for (const sub of s.subs ?? []) {
    if (sub.kind === "outsourcing") continue; // [#350] you founded it, you didn't buy it
    const has = [...groups.values()].some((g) => g.some((e) => e.subId === sub.id || e.targetId === sub.id));
    if (has) continue;
    const items = sub.items ?? [];
    add(sub.id, {
      id: `ma-derived-${sub.id}`,
      day: sub.since,
      kind: "bought",
      targetId: sub.id,
      targetName: sub.name,
      targetCc: sub.cc,
      targetCity: sub.city,
      founded: sub.founded ?? Math.max(0, sub.since - 365 * 4),
      what: sub.what,
      price: sub.paid,
      rev: sub.rev,
      heads: sub.heads,
      products: sub.products,
      productNames: items.map((t) => t.name),
      productCount: sub.products,
      rationale: acquisitionRationale(s, { what: sub.what, g: sub.g, margin: sub.margin, products: sub.products, items }),
      subId: sub.id,
      status: "subsidiary",
    });
  }
  // Old saves: acquired products not covered by an event (grouped by deal or day/source).
  const covered = new Set<string>();
  for (const e of s.maHistory ?? []) for (const id of e.productIds ?? []) covered.add(id);
  for (const p of s.products) {
    if (p.acquired == null || covered.has(p.id)) continue;
    covered.add(p.id);
    const day = p.acquired,
      key = p.acqDeal ?? p.acqFrom ?? `acq:${day}`,
      existing = groups.get(key)?.[0];
    if (existing) {
      existing.productIds = uniq([...(existing.productIds ?? []), p.id]);
      existing.productNames = uniq([...(existing.productNames ?? []), p.name]);
      existing.productCount = Math.max(existing.productCount ?? 0, existing.productIds.length);
      continue;
    }
    const office = s.offices.find((o) => o.leaseTo != null && o.since === day);
    const dayPeople = s.people.filter(
      (x) => x.acquired === day && (x.acqDeal === key || (!x.acqDeal && (!x.acqFrom || x.acqFrom === p.acqFrom))),
    );
    add(key, {
      id: `ma-derived-${key}`,
      day,
      kind: "merged",
      targetId: key,
      targetName: p.acqFrom ?? office?.name,
      targetCc: office ? (office.city ? undefined : undefined) : undefined,
      targetCity: office?.city,
      what: p.acqFrom ? undefined : office?.name,
      productIds: [p.id],
      productNames: [p.name],
      productCount: 1,
      employeeIds: dayPeople.map((x) => x.id),
      officeId: office?.id,
      status: "merged",
    });
  }
  // Other acquired people from old saves (no event, no product found). Very old saves only have p.acquired:
  // group those by day, so the M&A record still shows the team that joined.
  for (const p of s.people) {
    if (p.acquired == null || p.founder) continue;
    const any = [...groups.values()].some((g) => g.some((e) => e.employeeIds?.includes(p.id)));
    if (any) continue;
    const key = p.acqDeal ?? p.acqFrom ?? `acq:${p.acquired}`;
    const existing = groups.get(key)?.[0];
    if (existing) {
      existing.employeeIds = uniq([...(existing.employeeIds ?? []), p.id]);
      continue;
    }
    const office = s.offices.find((o) => o.leaseTo != null && o.since === p.acquired);
    add(key, {
      id: `ma-derived-${key}`,
      day: p.acquired,
      kind: "merged",
      targetId: key,
      targetName: p.acqFrom ?? office?.name,
      targetCity: office?.city,
      what: p.acqFrom ? undefined : office?.name,
      teamName: s.teams.find((t) => t.members.includes(p.id))?.name,
      officeId: office?.id,
      employeeIds: [p.id],
      status: "merged",
    });
  }
  const out: MaDeal[] = [];
  for (const [key, evs] of groups) {
    const events = evs.slice().sort((a, b) => a.day - b.day);
    const tp = targetProps(events);
    const sold = events.some((e) => e.kind === "sold");
    const closed = events.some((e) => e.kind === "closed");
    const merged = events.some((e) => e.kind === "merged");
    const aliveSub = events.some((e) => e.subId && (s.subs ?? []).some((x) => x.id === e.subId));
    const productsLive = tp.productIds.some((id) => s.products.some((p) => p.id === id));
    const status: MaStatus = sold ? "sold" : closed ? "closed" : merged || productsLive ? "integrated" : aliveSub ? "subsidiary" : "closed";
    const name = tp.targetName ?? tp.what ?? "";
    if (!name && !events.some((e) => e.kind !== "footprint")) continue;
    out.push({
      key,
      targetName: name,
      targetCc: tp.targetCc,
      targetCity: tp.targetCity,
      founded: tp.founded,
      buyer: tp.buyer,
      what: tp.what,
      price: tp.price,
      rationale: tp.rationale,
      day: tp.day,
      status,
      productIds: tp.productIds,
      productNames: tp.productNames,
      productCount: tp.productCount,
      teamId: tp.teamId,
      teamName: tp.teamName,
      officeId: tp.officeId,
      employeeIds: tp.employeeIds,
      events,
    });
  }
  return out.sort((a, b) => b.day - a.day || (a.targetName < b.targetName ? -1 : a.targetName > b.targetName ? 1 : 0));
}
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
