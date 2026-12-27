import { teamMsg } from "./teamNames";
import { feedMsg } from "../i18n/messages";
import { tr } from "../i18n/core";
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
import type { Duty, GameState, Person, Product, RoleId, TargetRef, TaskKind, Team } from "./types";
import { COLORS, ticketRate } from "./products";
import { BACK_OFFICE, maxProducts, paceOn, targetKey } from "./work";
import { opsNeedEffort } from "./reliability";
import { uid, feed } from "./core";
import { TOP_MGR, roleOf } from "./data/people";
import { logCareer, mgrTitle } from "./people";
import { clientPolicy } from "./contracts";
import { FEATURES } from "./features";
import { columnTeamCapacity, workforceMappingFor, workforceTeamCapacity } from "./workforceCutover";
import type { WorkforceMapping } from "./workforceAdapter";

export interface Org {
  id: string;
  name: string;
  duty: Duty;
  teams: string[];
  scope: "all" | string[];
  director?: string;
  day?: number;
  sig?: string /** [M120] last day the director moved people */;
  moved?: number;
}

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
export function dutyLoad(p: Product, d: Duty): number {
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
  if (d === "security" || d === "sre") return live ? opsNeedEffort(p) : 0;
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
  return s.products
    .filter(
      (p) =>
        (o.scope === "all" || o.scope.includes(p.id)) &&
        !(o.duty === "build" && p.frozen != null) &&
        (o.duty === "build" || o.duty === "product" || p.stage !== "dev"),
    )
    .map((p) => ({ target: { kind: "product", id: p.id } as TargetRef, load: dutyLoad(p, o.duty) * focusOf(p, o.duty) }));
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
const referenceCapacity = (s: GameState, t: Team) =>
  Math.max(
    0.3,
    members(s, t).reduce((a, p) => a + Math.min(1.15, Math.max(0.3, p.morale / 75)), 0),
  );
const capOf = (s: GameState, t: Team, mapping: WorkforceMapping | null = null) =>
  mapping ? workforceTeamCapacity(mapping, t) : FEATURES.workforceCutover ? columnTeamCapacity(s, t) : referenceCapacity(s, t);

/** The split: target key → team ids (one owner; a team with nothing shares the busiest item). */
export function planOrg(s: GameState, o: Org, mapping: WorkforceMapping | null = null): Map<string, string[]> {
  const map = mapping ?? (FEATURES.workforceCutover ? workforceMappingFor(s) : null);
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
    cap = new Map(teams.map((t) => [t.id, capOf(s, t, map)]));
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

/** Write the split into the teams' work lists (their other work, like finding clients, stays). */
export function applyOrg(s: GameState, o: Org): number {
  const plan = planOrg(s, o),
    items = orgItems(s, o);
  let moved = 0;
  for (const id of o.teams) {
    const t = s.teams.find((x) => x.id === id);
    if (!t) continue;
    const mine = [...plan.entries()].filter(([, ts]) => ts.includes(id)).map(([k]) => k);
    const had = t.alloc.filter((a) => a.target.kind === "product" || a.target.kind === "contract");
    const keep = t.alloc.filter((a) => !(a.target.kind === "product" || a.target.kind === "contract"));
    const tot = mine.reduce((a, k) => a + (items.find((i) => targetKey(i.target) === k)?.load ?? 0.1), 0) || 1;
    const next = mine.map((k) => {
      const it = items.find((i) => targetKey(i.target) === k)!,
        old = had.find((a) => targetKey(a.target) === k);
      return { ...(old ?? {}), target: it.target, share: Math.max(0.05, it.load / tot), why: old?.why ?? `from ${o.name}` };
    });
    moved += next.filter((a) => !had.some((h) => targetKey(h.target) === targetKey(a.target))).length;
    // [#348] keep finding-clients or other work without pushing the team's shares above 100%
    const merged = [...next, ...keep],
      total = merged.reduce((a, x) => a + x.share, 0);
    t.alloc = total > 0 && Math.abs(total - 1) > 1e-9 ? merged.map((x) => ({ ...x, share: x.share / total })) : merged;
    t.duties = [o.duty];
    if (o.duty === "clients") t.focus = "clients";
    else {
      t.focus = undefined;
      t.scope = "chosen";
    }
    t.assign = undefined;
  }
  o.day = s.day;
  o.sig = sigOf(s, o);
  if (o.director) nameTeams(s, o);
  return moved;
}
const sigOf = (s: GameState, o: Org) =>
  `${o.teams.join(",")}|${orgItems(s, o)
    .map((i) => targetKey(i.target))
    .join(",")}|${o.teams.map((id) => s.teams.find((t) => t.id === id)?.members.length ?? 0).join(",")}`;

/** Daily: re-balance when what's covered changes, else every month (every week with a director). */
export function orgsTick(s: GameState) {
  // [M120] weekly: a director adopts teams left outside any organization (new teams, splits, acquisitions)
  if (s.day % 7 === 0)
    for (const t of s.teams) {
      if (t.sub || t.noOrg || !t.members.length || (s.orgs ?? []).some((o) => o.teams.includes(t.id))) continue;
      const o = (s.orgs ?? []).find((x) => x.director && orgFits(x, t));
      if (!o) continue;
      o.teams.push(t.id);
      applyOrg(s, o);
      const d = s.people.find((p) => p.id === o.director);
      feed(
        s,
        "",
        feedMsg("{{v0}} brought {{name}} into {{v2}}", {
          v0: d?.name.split(" ")[0] ?? feedMsg("The director"),
          name: teamMsg(t),
          v2: o.name,
        }),
        feedMsg(
          "It was outside any organization. {{name}} now shares its work with the other teams. To keep a team out, remove it from the organization in Team → Organization.",
          { name: o.name },
        ),
      );
    }
  for (const o of s.orgs ?? []) {
    o.teams = o.teams.filter((id) => {
      const t = s.teams.find((x) => x.id === id);
      return !!t && !t.sub;
    });
    if (o.director && !s.people.some((p) => p.id === o.director)) o.director = undefined;
    // [M120] no director: the best free candidate takes it (a specialist manager before the CEO)
    if (!o.director && o.teams.length >= 2 && s.day % 7 === 0) {
      const busy = new Set((s.orgs ?? []).map((x) => x.director).filter(Boolean));
      const d = directorsFor(s, o)
        .filter((p) => !busy.has(p.id))
        .sort((a, b) => (a.role === "ceo" ? 1 : 0) - (b.role === "ceo" ? 1 : 0) || (b.lead ?? 0) - (a.lead ?? 0))[0];
      if (d) {
        o.director = d.id;
        feed(
          s,
          "good",
          feedMsg("{{name}} now directs {{v1}}", { name: d.name, v1: o.name }),
          feedMsg(
            "They share out the work weekly, move people where it's needed monthly and name the teams. Change it in Team → Organization.",
          ),
        );
      }
    }
    const every = o.director ? 7 : 30;
    if (o.sig !== sigOf(s, o) || s.day - (o.day ?? -999) >= every) applyOrg(s, o);
    if (o.director && s.day - (o.moved ?? -999) >= 30) {
      o.moved = s.day;
      staffOrg(s, o);
    }
  }
}

/** [M120] A director re-staffs the org's teams once a month. Each team's fair headcount is its share of the org's
 * workload, apportioned by Hamilton's largest-remainder method (at least 2 each); then people move from the most
 * over-staffed team to the most under-staffed one, picking whoever's skills fit the receiving team's work best.
 * Moves per month: 1, +1 at leadership ≥ 50, +1 at ≥ 80 (Hersey-Blanchard: skilled leaders change more at once).
 * Managers, founders and anyone moved in the last 60 days stay (Tuckman: a team needs time to form). */
export function staffOrg(s: GameState, o: Org): string[] {
  const teams = o.teams.map((id) => s.teams.find((t) => t.id === id)).filter((t): t is Team => !!t && t.members.length > 0);
  if (teams.length < 2) return [];
  const plan = planOrg(s, o),
    items = orgItems(s, o),
    dir = s.people.find((p) => p.id === o.director);
  const loadOf = (t: Team) =>
    [...plan.entries()]
      .filter(([, ts]) => ts.includes(t.id))
      .reduce((a, [k, ts]) => a + (items.find((i) => targetKey(i.target) === k)?.load ?? 0) / ts.length, 0);
  const total = teams.reduce((a, t) => a + t.members.length, 0),
    loads = BACK_OFFICE.includes(o.duty) ? teams.map(() => 1) : teams.map(loadOf),
    L = loads.reduce((a, x) => a + x, 0);
  if (L <= 0) return [];
  const free = total - 2 * teams.length;
  if (free <= 0) return [];
  const raw = loads.map((l) => (l / L) * free),
    fair = raw.map((x) => 2 + Math.floor(x));
  raw
    .map((x, i) => [x - Math.floor(x), i] as const)
    .sort((a, b) => b[0] - a[0])
    .slice(0, total - fair.reduce((a, x) => a + x, 0))
    .forEach(([, i]) => fair[i]++);
  const lead = dir?.lead ?? (dir?.role === "ceo" ? dir.sk[3] : 0),
    budget = 1 + (lead >= 50 ? 1 : 0) + (lead >= 80 ? 1 : 0);
  const out: string[] = [];
  for (let k = 0; k < budget; k++) {
    const gap = teams.map((t, i) => t.members.length - fair[i]);
    const from = gap.indexOf(Math.max(...gap)),
      to = gap.indexOf(Math.min(...gap));
    if (gap[from] <= 0 || gap[to] >= 0) break;
    const hi = teams[to],
      lo = teams[from];
    const kinds = new Map<TaskKind, number>();
    for (const a of hi.alloc)
      if (a.target.kind === "product") {
        const p = s.products.find((x) => x.id === (a.target as { id: string }).id);
        for (const x of p?.tasks ?? []) if (x.done < x.total) kinds.set(x.kind, (kinds.get(x.kind) ?? 0) + (x.total - x.done));
      }
    const fit = (q: Person) => [...kinds.entries()].reduce((a, [kd, n]) => a + n * paceOn(q, kd), 0);
    const p = members(s, lo)
      .filter((q) => !q.founder && q.track !== "mgr" && s.day - (q.teamDay ?? -999) >= 60)
      .sort((a, b) => fit(b) - fit(a) || b.morale - a.morale)[0];
    if (!p) break;
    lo.members = lo.members.filter((id) => id !== p.id);
    hi.members.push(p.id);
    p.teamDay = s.day;
    logCareer(s, p, "team", `Moved to ${hi.name} from ${lo.name} by ${dir?.name ?? "the director"}`);
    out.push(`${p.name} → ${hi.name}`);
    hi.assign = undefined;
    lo.assign = undefined;
  }
  if (out.length) {
    applyOrg(s, o);
    feed(
      s,
      "",
      feedMsg("{{name}}: {{v1}} moved people where the work is", { name: o.name, v1: dir?.name.split(" ")[0] ?? feedMsg("the director") }),
      feedMsg("{{v0}}. Each team's headcount follows its share of the work.", { v0: out.join(", ") }),
    );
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

export function newOrg(s: GameState, duty: Duty, name?: string): string {
  if ((s.orgs ?? []).some((o) => o.duty === duty)) return tr("There's already an organization for that.");
  const o: Org = {
    id: uid(s, "org"),
    name: name ?? ORG_PRESETS.find((x) => x[0] === duty)?.[1] ?? "Organization",
    duty,
    teams: [],
    scope: "all",
  };
  (s.orgs ??= []).push(o);
  return "";
}
export function orgTeam(s: GameState, orgId: string, teamId: string, on: boolean): string {
  const o = (s.orgs ?? []).find((x) => x.id === orgId),
    t = s.teams.find((x) => x.id === teamId);
  if (!o || !t) return "";
  for (const x of s.orgs ?? []) x.teams = x.teams.filter((id) => id !== teamId);
  t.noOrg = on ? undefined : true; // [M120] taken out by hand: directors leave it alone
  if (on) {
    o.teams.push(teamId);
    applyOrg(s, o);
  }
  return "";
}
/** [M120] Does a team belong in this organization? Client teams in client work; others by their first duty (no duty = building). */
export const orgFits = (o: Org, t: Team) =>
  !t.sub &&
  (o.duty === "clients"
    ? t.focus === "clients"
    : t.focus !== "clients" && (t.duties?.length ? t.duties[0] === o.duty : o.duty === "build"));
/** [M120] A new team joins an organization: the one its source team is in when it does the same work (a split),
 * else the organization for its duty. The director then shares out the work and names it. */
export function placeTeam(s: GameState, t: Team, src?: Team): Org | undefined {
  if ((s.orgs ?? []).some((o) => o.teams.includes(t.id))) return undefined;
  const so = src ? orgOf(s, src) : undefined;
  const o = so && orgFits(so, t) ? so : (s.orgs ?? []).find((x) => orgFits(x, t));
  if (!o) return undefined;
  o.teams.push(t.id);
  applyOrg(s, o);
  return o;
}
/** [#302] Old saves: give a CPO / product managers their Product organization and Product discovery team. C-levels
 * stay out of teams; only non-C-level PMs move in. */
export function ensureProductOrg(s: GameState): boolean {
  const cpo =
      s.people.find((p) => !p.founder && p.role === "pm" && p.track === "mgr" && p.level >= TOP_MGR && (!p.notice || p.notice > s.day)) ??
      null,
    pms = s.people.filter(
      (p) => !p.founder && p.role === "pm" && !(p.track === "mgr" && p.level >= TOP_MGR) && (!p.notice || p.notice > s.day),
    );
  if (!cpo && !pms.length) return false;
  let changed = false;
  let org = (s.orgs ??= []).find((o) => o.duty === "product");
  if (!org) {
    org = { id: uid(s, "org"), name: "Product", duty: "product", teams: [], scope: "all" };
    s.orgs.push(org);
    changed = true;
  }
  const head =
    cpo ??
    pms.filter((p) => p.track === "mgr" && p.level >= 4).sort((a, b) => b.level - a.level || (b.lead ?? 0) - (a.lead ?? 0))[0] ??
    null;
  if (!org.director && head) {
    org.director = head.id;
    changed = true;
  }
  let team = s.teams.find((t) => t.duties?.includes("product"));
  if (!team && pms.length) {
    const ids = pms.map((p) => p.id);
    for (const t of s.teams) {
      const n = t.members.length;
      t.members = t.members.filter((id) => !ids.includes(id));
      if (t.members.length !== n) changed = true;
    }
    for (const p of pms) p.teamDay = s.day;
    team = {
      id: uid(s, "tm"),
      name: "Product discovery",
      color: COLORS[s.teams.length % COLORS.length],
      members: ids,
      alloc: [],
      duties: ["product"],
      scope: "chosen",
      userNamed: true,
    };
    s.teams.push(team);
    changed = true;
  }
  if (team && !org.teams.includes(team.id) && orgFits(org, team)) {
    org.teams.push(team.id);
    changed = true;
  }
  if (changed) {
    applyOrg(s, org);
    for (const j of s.jobs ?? []) if (j.role === "pm" && team && j.team !== team.id) j.team = team.id;
  }
  return changed;
}

/** One click: an organization per duty, with the teams that do it (a general team building products joins Engineering). */
export function autoOrgs(s: GameState): string {
  const made: string[] = [];
  for (const [duty, name] of ORG_PRESETS) {
    const ts = s.teams.filter(
      (t) => !(s.orgs ?? []).some((o) => o.teams.includes(t.id)) && t.members.length > 0 && orgFits({ duty } as Org, t),
    );
    if (!ts.length) continue;
    let o = (s.orgs ?? []).find((x) => x.duty === duty);
    if (!o) {
      newOrg(s, duty, name);
      o = s.orgs!.find((x) => x.duty === duty)!;
    }
    o.teams.push(...ts.map((t) => t.id));
    if (!o.director) {
      const busy = new Set((s.orgs ?? []).map((x) => x.director).filter(Boolean));
      const d = directorsFor(s, o)
        .filter((p) => !busy.has(p.id))
        .sort((a, b) => (a.role === "ceo" ? 1 : 0) - (b.role === "ceo" ? 1 : 0) || (b.lead ?? 0) - (a.lead ?? 0))[0];
      if (d) o.director = d.id;
    }
    applyOrg(s, o);
    made.push(
      `${o.name}: ${ts.map((t) => t.name).join(", ")}${o.director ? ` (director ${s.people.find((p) => p.id === o.director)?.name})` : ""}`,
    );
  }
  if (made.length)
    feed(
      s,
      "good",
      feedMsg("Organizations set up"),
      feedMsg("{{v0}}. Each splits its work among its teams by workload; you no longer add products to these teams by hand.", {
        v0: made.join(". "),
      }),
    );
  return made.length ? "" : tr("No teams left to group.");
}

/** [M120] A director names the teams after what they do ("AtlasBase squad", "Sproutly & Harbor support").
 * Teams you renamed yourself keep their name. */
export function nameTeams(s: GameState, o: Org): string[] {
  const SUF: Record<Duty, string> = {
    build: "squad",
    product: "product",
    support: "support",
    growth: "growth",
    ops: "platform",
    sre: "SRE",
    security: "security",
    clients: "client delivery",
    finance: "finance",
    people: "people",
    legal: "legal",
  };
  const done: string[] = [],
    used = new Set(s.teams.filter((t) => !o.teams.includes(t.id)).map((t) => t.name));
  for (const id of o.teams) {
    const t = s.teams.find((x) => x.id === id);
    if (!t || t.userNamed) continue;
    const names = t.alloc
      .filter((a) => a.target.kind === "product")
      .map((a) => s.products.find((p) => p.id === (a.target as { id: string }).id)?.name)
      .filter((x): x is string => !!x);
    let base = BACK_OFFICE.includes(o.duty)
      ? t.name.match(/^(Team|New team|Squad)\b/i)
        ? `${o.name} ${o.teams.indexOf(id) + 1}`
        : t.name
      : o.duty === "clients"
        ? "Client delivery"
        : !names.length
          ? `${o.name} reserve`
          : `${names.length === 1 ? names[0] : names.length === 2 ? `${names[0]} & ${names[1]}` : `${names[0]} +${names.length - 1}`} ${SUF[o.duty]}`;
    base = base.slice(0, 30);
    let n = base,
      i = 2;
    while (used.has(n)) n = `${base.slice(0, 27)} ${i++}`;
    used.add(n);
    if (t.name !== n) {
      done.push(`${t.name} → ${n}`);
      t.name = n;
    }
  }
  if (done.length)
    feed(
      s,
      "",
      feedMsg("{{name}}: teams renamed after their work", { name: o.name }),
      feedMsg("{{v0}}. Rename one yourself and it keeps your name.", { v0: done.join(", ") }),
    );
  return done;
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
  const mapping = FEATURES.workforceCutover ? workforceMappingFor(s) : null;
  const teams = o.teams.map((id) => s.teams.find((t) => t.id === id)).filter((t): t is Team => !!t);
  const plan = planOrg(s, o, mapping),
    items = orgItems(s, o),
    out = new Map<string, { load: number; cap: number; ratio: number }>();
  const loadOf = (t: Team) =>
    [...plan.entries()]
      .filter(([, ts]) => ts.includes(t.id))
      .reduce((a, [k, ts]) => a + (items.find((i) => targetKey(i.target) === k)?.load ?? 0) / ts.length, 0);
  const L = teams.reduce((a, t) => a + loadOf(t), 0),
    C = teams.reduce((a, t) => a + capOf(s, t, mapping), 0),
    avg = L / Math.max(0.01, C);
  for (const t of teams) {
    const l = loadOf(t),
      c = capOf(s, t, mapping);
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
