/**
 * [M120] Organizations: groups of teams that share one duty (Engineering builds, Support answers, Growth sells and
 * markets, Platform runs the servers, Client work delivers contracts). An organization covers everything (or the
 * products you pick) and splits that work among its teams by workload, so nobody adds products to teams by hand.
 *
 * The split is Longest Processing Time first (Graham 1969): items sorted by workload, each to the team that would be
 * least loaded relative to its capacity (people's output), within the 2-products-per-person cap. Stickiness: an item
 * stays with its current team unless moving it improves that team's load ratio by more than 20% (10% with a director),
 * so teams don't bounce between products. A team left with nothing shares the item with the most load per owner.
 * Re-balanced monthly, weekly with a director, and at once when products, contracts or teams change.
 */
import type { Duty, GameState, Person, Product, RoleId, TargetRef, Team } from "./types";
import { ticketRate } from "./products";
import { BACK_OFFICE, maxProducts, targetKey } from "./work";
import { reliability } from "./reliability";
import { TOP_MGR, roleOf } from "./data/people";
import { mgrTitle } from "./people";
import { clientPolicy } from "./contracts";

export interface Org {
  id: string;
  name: string;
  duty: Duty;
  teams: string[];
  scope: "all" | string[];
  /** keep each team's products as the player set them instead of splitting the org's work automatically (default on) */
  manualProducts?: boolean;
  director?: string;
  day?: number;
  sig?: string /** [M120] last day the director moved people */;
  moved?: number;
}
/** Duties that cover products (not client work or back-office teams). */
export const productDuty = (o: Pick<Org, "duty">) => o.duty !== "clients" && !BACK_OFFICE.includes(o.duty);
/** Whether the org leaves each team to choose its products by hand; old saves default to on. */
export const manualProducts = (o: Pick<Org, "duty" | "manualProducts">) => productDuty(o) && o.manualProducts !== false;

export const ORG_PRESETS: [Duty, string][] = [
  ["build", "Engineering"],
  ["product", "Product"],
  ["support", "Support"],
  ["growth", "Growth"],
  ["ops", "Platform"],
  ["security", "Security"],
  ["sre", "SRE"],
  ["clients", "Client work"],
  ["finance", "Finance"],
  ["people", "People Ops"],
  ["legal", "Legal"],
];
export const orgOf = (s: GameState, t: Team) => (s.orgs ?? []).find((o) => o.teams.includes(t.id));

/** Workload of one product for a duty (the same measures the teams' own time split uses). */
export function dutyLoad(s: GameState, p: Product, d: Duty): number {
  const live = p.stage !== "dev";
  if (d === "build") {
    const feat =
      (p.tasks ?? []).reduce((x, k) => x + Math.max(0, k.total - k.done), 0) +
      6 * p.features.filter((f) => f.status === "todo").length * (p.autoPick ? 1 : 0);
    const mig = (p.mig?.tasks ?? []).reduce((x, k) => x + Math.max(0, k.total - k.done), 0);
    return (
      0.2 + Math.min(4, feat / 20) + Math.min(2, mig / 20) + Math.min(1, p.bugs / 15) + (p.debt > 0.5 ? Math.min(0.6, p.debt / 40) : 0)
    );
  }
  if (d === "product") return 0.4 + Math.min(4, p.features.filter((f) => f.status === "todo" && f.origin !== "compliance").length * 0.2);
  if (d === "support") return live ? 0.1 + Math.min(3, ticketRate(p) / 22.5) : 0;
  if (d === "ops") return live ? Math.min(1.5, 0.1 + p.users / 20000) : 0;
  if (d === "growth") return p.stage === "live" ? 0.5 + Math.min(1, p.users / 10000) : 0;
  // Both maturity measures already use on-call effort as their baseline.
  if (d === "security" || d === "sre") return live ? reliability(s, p).needed : 0;
  return 0;
}

/** What an organization covers: products for its duty (frozen ones don't need builders), or contracts for client work. */
export function orgItems(s: GameState, o: Org): { target: TargetRef; load: number }[] {
  if (BACK_OFFICE.includes(o.duty)) return [];
  if (o.duty === "clients")
    return s.contracts
      .filter((c) => !c.sub)
      .map((c) => ({
        target: { kind: "contract", id: c.id } as TargetRef,
        load: 0.3 + c.tasks.reduce((x, k) => x + Math.max(0, k.total - k.done), 0) / 20,
      }));
  if (manualProducts(o)) {
    const out: { target: TargetRef; load: number }[] = [];
    for (const id of o.teams) {
      const t = s.teams.find((x) => x.id === id);
      if (!t) continue;
      for (const a of t.alloc) {
        if (a.target.kind !== "product" || a.share <= 0) continue;
        const pid = a.target.id;
        if (!pid || out.some((x) => x.target.kind === "product" && x.target.id === pid)) continue;
        const p = s.products.find((x) => x.id === pid);
        if (p) out.push({ target: { kind: "product", id: p.id } as TargetRef, load: dutyLoad(s, p, o.duty) * focusOf(p, o.duty) });
      }
    }
    return out;
  }
  return s.products
    .filter(
      (p) =>
        (o.scope === "all" || o.scope.includes(p.id)) &&
        !(o.duty === "build" && p.frozen != null) &&
        (o.duty === "build" || o.duty === "product" || p.stage !== "dev"),
    )
    .map((p) => ({ target: { kind: "product", id: p.id } as TargetRef, load: dutyLoad(s, p, o.duty) * focusOf(p, o.duty) }));
}

/** [M120] A product's priority for a duty (growth = the average of marketing and sales). */
export function focusOf(p: Product, d: Duty): number {
  const f = p.focus ?? {};
  return d === "build"
    ? (f.build ?? 1)
    : d === "support"
      ? (f.support ?? 1)
      : d === "growth"
        ? ((f.marketing ?? 1) + (f.sales ?? 1)) / 2
        : 1;
}
const members = (s: GameState, t: Team) => t.members.map((id) => s.people.find((p) => p.id === id)).filter((p): p is Person => !!p);
/** [M120] capacity in steady terms (people × morale factor), not today's output: today's rate is 0 on weekends and nights */
const capOf = (s: GameState, t: Team) =>
  Math.max(
    0.3,
    members(s, t).reduce((a, p) => a + Math.min(1.15, Math.max(0.3, p.morale / 75)), 0),
  );

/** The split: target key → team ids (one owner; a team with nothing shares the busiest item). */
export function planOrg(s: GameState, o: Org): Map<string, string[]> {
  if (manualProducts(o)) {
    const out = new Map<string, string[]>();
    for (const id of o.teams) {
      const t = s.teams.find((x) => x.id === id);
      if (!t) continue;
      for (const a of t.alloc) {
        if (a.target.kind !== "product" || a.share <= 0) continue;
        const pid = a.target.id;
        if (!pid || !s.products.some((p) => p.id === pid)) continue;
        const k = targetKey(a.target),
          owners = out.get(k) ?? [];
        if (!owners.includes(id)) owners.push(id);
        out.set(k, owners);
      }
    }
    return out;
  }
  const pol = o.duty === "clients" ? clientPolicy(s) : null;
  const all = o.teams.flatMap((id) => {
    const t = s.teams.find((x) => x.id === id);
    return t ? [t] : [];
  });
  const teams = pol?.teams.length ? all.filter((t) => pol.teams.includes(t.id)) : all;
  const items = orgItems(s, o).sort((a, b) => b.load - a.load),
    out = new Map<string, string[]>();
  if (!teams.length || !items.length) return out;
  const load = new Map(teams.map((t) => [t.id, 0])),
    n = new Map(teams.map((t) => [t.id, 0])),
    cap = new Map(teams.map((t) => [t.id, capOf(s, t)]));
  const owner = (k: string) => teams.find((t) => t.alloc.some((a) => targetKey(a.target) === k && a.share > 0));
  const tol = o.director && s.people.some((p) => p.id === o.director) ? 1.1 : 1.2;
  for (const it of items) {
    const k = targetKey(it.target);
    const ratio = (t: Team) => (load.get(t.id)! + it.load) / cap.get(t.id)!;
    const room = teams.filter((t) => n.get(t.id)! < maxProducts({ ...t, scope: "chosen" } as Team));
    const pool = room.length ? room : teams;
    const best = pool.reduce((a, t) => (ratio(t) < ratio(a) ? t : a));
    const cur = owner(k),
      pick = cur && pool.includes(cur) && ratio(cur) <= ratio(best) * tol ? cur : best;
    out.set(k, [pick.id]);
    load.set(pick.id, load.get(pick.id)! + it.load);
    n.set(pick.id, n.get(pick.id)! + 1);
  }
  // nobody idle: an empty team joins the item with the most load per owner
  for (const t of teams)
    if (!n.get(t.id)) {
      const k = [...out.entries()].sort(
        (a, b) =>
          items.find((i) => targetKey(i.target) === b[0])!.load / b[1].length -
          items.find((i) => targetKey(i.target) === a[0])!.load / a[1].length,
      )[0]?.[0];
      if (k) {
        out.get(k)!.push(t.id);
        n.set(t.id, 1);
      }
    }
  return out;
}

/** Who can direct an organization: managers at level 4+ in a matching department, or the matching C-level. */
export function directorsFor(s: GameState, o: Org): Person[] {
  const deps: Record<Duty, string[]> = {
    build: ["eng", "qa", "design"],
    product: ["product"],
    support: ["support"],
    growth: ["marketing", "sales"],
    ops: ["ops", "eng"],
    sre: ["ops", "eng"],
    security: ["security", "eng"],
    clients: ["eng", "sales"],
    finance: ["finance"],
    people: ["people"],
    legal: ["legal"],
  };
  // [M120] a hired CEO can direct any organization
  return s.people.filter(
    (p) => !p.founder && (p.role === "ceo" || (p.track === "mgr" && p.level >= 4 && deps[o.duty].includes(roleOf(p.role).d))),
  );
}

/** [M120] Which positions can direct an organization: the role to post, and the titles (Manager level 4, Executive level 7). */
export const DIRECTOR_ROLES: Record<Duty, RoleId[]> = {
  build: ["backend", "qa", "designer"],
  product: ["pm"],
  support: ["support"],
  growth: ["marketer", "sales"],
  ops: ["ops", "backend"],
  sre: ["ops", "backend"],
  security: ["security"],
  clients: ["backend", "sales"],
  finance: ["accountant"],
  people: ["recruiter"],
  legal: ["lawyer"],
};
export function directorTitles(o: Org): { role: RoleId; mgr: string; exec: string }[] {
  const seen = new Set<string>();
  return DIRECTOR_ROLES[o.duty]
    .map((r) => ({ role: r, mgr: mgrTitle(r, 4), exec: mgrTitle(r, TOP_MGR) }))
    .filter((x) => !seen.has(x.mgr) && !!seen.add(x.mgr));
}

/** [M120] Work per person for each team of an org (load ÷ capacity, 1 = the org's average) and its fair headcount. */
export function teamLoads(s: GameState, o: Org): Map<string, { load: number; cap: number; ratio: number }> {
  if (BACK_OFFICE.includes(o.duty)) return new Map();
  const teams = o.teams.map((id) => s.teams.find((t) => t.id === id)).filter((t): t is Team => !!t);
  const plan = planOrg(s, o),
    items = orgItems(s, o),
    out = new Map<string, { load: number; cap: number; ratio: number }>();
  const loadOf = (t: Team) =>
    [...plan.entries()]
      .filter(([, ts]) => ts.includes(t.id))
      .reduce((a, [k, ts]) => a + (items.find((i) => targetKey(i.target) === k)?.load ?? 0) / ts.length, 0);
  const L = teams.reduce((a, t) => a + loadOf(t), 0),
    C = teams.reduce((a, t) => a + capOf(s, t), 0),
    avg = L / Math.max(0.01, C);
  for (const t of teams) {
    const l = loadOf(t),
      c = capOf(s, t);
    out.set(t.id, { load: l, cap: c, ratio: avg > 0 ? l / c / avg : 0 });
  }
  return out;
}

/** [M120] Teams of 3+ with no lead: the director (or the CEO) suggests who should lead. The best candidate is the one
 * with the most leadership (skill breaking ties) among those who can move to management now (Senior, leadership ≥ 40);
 * if nobody can, the closest one and how far they are, and the role to hire a Team Lead for. */
export function leadSuggestions(s: GameState): { team: Team; by?: Person; pick?: Person; near?: Person; role: RoleId; need: number }[] {
  const out: { team: Team; by?: Person; pick?: Person; near?: Person; role: RoleId; need: number }[] = [];
  for (const t of s.teams) {
    const ms = members(s, t).filter((p) => !p.founder);
    if (ms.length < 3 || members(s, t).some((p) => (p.founder ? !!p.leads : p.track === "mgr" && p.level >= 3))) continue;
    const o = orgOf(s, t),
      by = s.people.find((p) => p.id === o?.director) ?? s.people.find((p) => p.role === "ceo" && !p.founder);
    const ic = ms.filter((p) => p.track !== "mgr" && p.role !== "ceo"),
      main = (p: Person) => Math.max(...p.sk);
    const ready = ic.filter((p) => p.level >= 2 && (p.lead ?? 0) >= 40).sort((a, b) => (b.lead ?? 0) - (a.lead ?? 0) || main(b) - main(a));
    const near = [...ic].sort((a, b) => (b.lead ?? 0) - (a.lead ?? 0) || main(b) - main(a))[0];
    const cnt = new Map<RoleId, number>();
    for (const p of ic) cnt.set(p.role, (cnt.get(p.role) ?? 0) + 1);
    const role = [...cnt.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "backend";
    out.push({ team: t, by, pick: ready[0], near: ready[0] ? undefined : near, role, need: 40 });
  }
  return out;
}
