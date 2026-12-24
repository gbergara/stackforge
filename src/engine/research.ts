import { feedMsg } from "../i18n/messages";
import { tr } from "../i18n/core";
// [M103] Research: your engineers study a technology before you bet a product on it.
//  - which: any stack option from 2000 on, once it exists (historical years in data/tech.ts);
//  - cost: 20 × 1.5^era points (eras: Web 1.0, Web 2.0, Cloud, Mobile, Data, AI), as in the prototype;
//  - speed: Σ over engineers on R&D of 1.5 × (code skill ÷ 100)² × their working time — deep skill matters most
//    (the prototype's Code² rule; returns to skill in R&D are convex, Lotka 1926 / Price 1963);
//  - payoff: a researched technology ships with 15% fewer latent defects (a playbook); an unresearched one in its
//    first three years ships with 25% more (bleeding edge: Rogers 1962, innovators pay for early adoption).
import type { GameState, Person, Product } from "./types";
import { feed, yearFrac } from "./core";
import { STACKS, type StackGroup, type StackOption } from "./data/tech";
import { roleOf } from "./data/people";
import { CATS } from "./data/categories";
import { labor } from "./people";

export const ERAS: [string, number][] = [
  ["Web 1.0", 1995],
  ["Web 2.0", 2004],
  ["Cloud", 2006],
  ["Mobile", 2008],
  ["Data & ML", 2009],
  ["AI", 2017],
];
const GROUP_L: Record<StackGroup, string> = { backend: "Backend", frontend: "Frontend", client: "Client", db: "Database", host: "Hosting" };
export interface Tech {
  id: string;
  g: StackGroup;
  o: StackOption;
  era: number;
  cost: number;
}
export const TECHS: Tech[] = (Object.keys(STACKS) as StackGroup[]).flatMap((g) =>
  STACKS[g]
    .filter((o) => o.v !== "none" && o.yr >= 2000)
    .map((o) => {
      const era = ERAS.reduce((a, [, y], i) => (o.yr >= y ? i : a), 0);
      return { id: `${g}:${o.v}`, g, o, era, cost: Math.round(20 * Math.pow(1.5, era)) };
    }),
);
export const groupL = (g: StackGroup) => GROUP_L[g];
const GROUP_WHAT: Record<StackGroup, string> = {
  backend: "the server code: business logic, data and APIs",
  frontend: "what users see and click in the browser",
  client: "the installed app: phone, desktop or game",
  db: "where your product keeps its data",
  host: "where your servers run: uptime, outages and the hosting bill",
};
/** What a technology is for, in plain words: its layer, what it's good and bad at, and which products need it. */
export function purposeOf(t: Tech): string {
  const o = t.o,
    good = [
      o.sp >= 8 && tr("fast to build with"),
      o.pf >= 8 && tr("high performance"),
      o.rl >= 8 && tr("very reliable"),
      o.pool >= 8 && tr("easy to hire for"),
      o.cost <= 1 && tr("cheap to run"),
    ].filter(Boolean),
    bad = [
      o.sp <= 4 && tr("slow to build with"),
      o.rl <= 4 && tr("fragile"),
      o.pool <= 3 && tr("hard to hire for"),
      o.cost >= 5 && tr("expensive to run"),
    ].filter(Boolean);
  const needs = (Object.entries(CATS) as [string, (typeof CATS)[keyof typeof CATS]][])
    .filter(([, c]) => c.need?.group === t.g && c.need.any.includes(o.v))
    .map(([, c]) => tr(c.l).toLowerCase());
  return [
    tr("{{group}}: {{description}}. {{note}}", { group: tr(GROUP_L[t.g]), description: tr(GROUP_WHAT[t.g]), note: tr(o.note) }),
    good.length && tr("Good: {{traits}}.", { traits: good.join(", ") }),
    bad.length && tr("Watch out: {{traits}}.", { traits: bad.join(", ") }),
    needs.length && tr("Lets you build {{products}}.", { products: needs.join(", ") }),
  ]
    .filter(Boolean)
    .join(" ");
}
export const techOf = (id: string) => TECHS.find((t) => t.id === id);
export const isDone = (s: GameState, id: string) => !!s.research?.done.includes(id);
export const canResearch = (s: GameState, t: Tech) => t.o.yr <= Math.floor(yearFrac(s)) && !isDone(s, t.id);
export const researchers = (s: GameState) => s.people.filter((p) => (p.rd && roleOf(p.role).d === "eng") || (p.rd && p.founder));
/** points a day from one researcher */
export const rdPoints = (p: Person) => 1.5 * Math.pow(p.sk[0] / 100, 2) * labor(p);
export const rdRate = (s: GameState) => researchers(s).reduce((a, p) => a + 1.5 * Math.pow(p.sk[0] / 100, 2) * (p.hours > 0 ? 1 : 0.85), 0);

/** Latent-defect multiplier for new code on a product, from its stack. */
export function bugMul(s: GameState, p: Product) {
  let m = 1;
  for (const g of Object.keys(p.stack) as StackGroup[]) {
    const v = p.stack[g];
    if (!v || v === "none") continue;
    const id = `${g}:${v}`,
      o = STACKS[g].find((x) => x.v === v);
    if (isDone(s, id)) m *= 0.85;
    else if (o && yearFrac(s) - o.yr < 3) m *= 1.25;
  }
  return m;
}

/** [M121] Learning curve (Wright 1936; Argote & Epple 1990): a team that has studied a stack builds on it faster.
 *  +4% speed per researched technology in a product's stack (five layers: up to +20%). */
export function rdSpeed(s: GameState, p: Product) {
  let n = 0;
  for (const g of Object.keys(p.stack) as StackGroup[]) {
    const v = p.stack[g];
    if (v && v !== "none" && isDone(s, `${g}:${v}`)) n++;
  }
  return 1 + 0.04 * n;
}
/** [M121] Moving a product to a researched technology is a quarter less work (you know the target already). */
export const migrationF = (s: GameState, g: StackGroup, v: string) => (isDone(s, `${g}:${v}`) ? 0.75 : 1);

/** [M121] How much a technology matters to you now: products use it (most), it's bleeding edge under them, a product
 *  type needs it, work already started; cheaper and newer first among the rest. Higher = sooner. */
export function rdScore(s: GameState, t: Tech): number {
  const inUse = s.products.filter((p) => p.stack[t.g] === t.o.v).length;
  const fresh = yearFrac(s) - t.o.yr < 3;
  const needed = (Object.values(CATS) as (typeof CATS)[keyof typeof CATS][]).some(
    (c) => c.need?.group === t.g && c.need.any.includes(t.o.v),
  );
  return (
    inUse * 100 + (inUse && fresh ? 50 : 0) + (needed ? 20 : 0) + ((s.research?.prog[t.id] ?? 0) > 0 ? 30 : 0) + t.o.yr / 100 - t.cost / 10
  );
}
/** Technologies you can research now, best first. */
export const rdCandidates = (s: GameState) => TECHS.filter((t) => canResearch(s, t)).sort((a, b) => rdScore(s, b) - rdScore(s, a));
/** [M121] Make sure something is being researched: the queue first, then (auto, the default) the best candidate. */
export function rdNext(s: GameState): Tech | undefined {
  const R = (s.research ??= { prog: {}, done: [] });
  if (R.cur && techOf(R.cur) && !isDone(s, R.cur)) return techOf(R.cur);
  R.cur = undefined;
  R.queue = (R.queue ?? []).filter((id) => techOf(id) && !isDone(s, id));
  const q = R.queue.find((id) => canResearch(s, techOf(id)!));
  if (q) {
    R.cur = q;
    R.queue = R.queue.filter((x) => x !== q);
    return techOf(q);
  }
  if (R.auto === false) return undefined;
  const t = rdCandidates(s)[0];
  if (t) R.cur = t.id;
  return t;
}
/** [M121] Innovation time (3M's 15% rule, 1948; Google's 20% time): a share of each engineer's week goes to research.
 *  Only while there's something to research. */
export const innovTime = (s: GameState, p: Person) =>
  !p.rd && (p.founder || roleOf(p.role).d === "eng") && s.research?.cur ? (s.research.time ?? 0) : 0;
/** Points a day the whole company puts into research (full-time researchers plus innovation time). */
export const rdRateAll = (s: GameState) =>
  rdRate(s) +
  (s.research?.time
    ? s.people
        .filter((p) => !p.rd && (p.founder || roleOf(p.role).d === "eng"))
        .reduce((a, p) => a + 1.5 * Math.pow(p.sk[0] / 100, 2) * (s.research!.time ?? 0) * (p.hours > 0 ? 1 : 0.85), 0)
    : 0);

/** Daily: researchers add points to the current technology. Returns the points (for their activity line). */
export function researchDay(s: GameState, p: Person, frac = 1): number {
  const R = s.research;
  const t = R?.cur ? techOf(R.cur) : undefined;
  if (!R || !t) return 0;
  const pts = rdPoints(p) * frac;
  R.prog[t.id] = (R.prog[t.id] ?? 0) + pts;
  if (R.prog[t.id] >= t.cost) {
    R.done.push(t.id);
    delete R.prog[t.id];
    R.cur = undefined;
    const nx = rdNext(s);
    const fresh = yearFrac(s) - t.o.yr < 3;
    const users = s.products.filter((p) => p.stack[t.g] === t.o.v).map((p) => p.name);
    const benefit = tr(
      "What you get: every feature built on {{tech}} now ships with 15% fewer hidden bugs, because your engineers have a playbook for it.",
      { tech: t.o.l },
    );
    const impact = users.length
      ? tr("It helps {{products}} right away.", { products: users.join(", ") })
      : tr("None of your products use it yet: pick it in the tech stack of your next product (or move an existing one to it).");
    const queue = nx
      ? tr("Next up: {{tech}}.", { tech: nx.o.l })
      : R.auto === false
        ? tr("Nothing queued: pick the next one on the Research screen, or turn on automatic picks.")
        : tr("Nothing left to research for now.");
    const details = [
      benefit,
      fresh && tr("You're ahead of most companies: it's barely out."),
      impact,
      tr("Pick the next technology on the Research screen."),
    ]
      .filter(Boolean)
      .join(" ");
    feed(s, "good", feedMsg("Research complete: {{l}}", { l: t.o.l }), [purposeOf(t), details, queue].join("\n\n"));
  }
  return pts;
}

export function setResearch(s: GameState, id?: string): string {
  s.research ??= { prog: {}, done: [] };
  if (!id) {
    s.research.cur = undefined;
    return tr("Research paused. Progress is kept.");
  }
  const t = techOf(id);
  if (!t) return "";
  if (isDone(s, id)) return tr("{{l}} is already researched.", { l: t.o.l });
  if (!canResearch(s, t)) return tr("{{l}} doesn't exist until {{yr}}.", { l: t.o.l, yr: t.o.yr });
  if (s.research.cur && s.research.cur !== id && !isDone(s, s.research.cur))
    s.research.queue = [s.research.cur, ...(s.research.queue ?? []).filter((x) => x !== s.research!.cur)];
  s.research.cur = id;
  s.research.queue = (s.research.queue ?? []).filter((x) => x !== id);
  return researchers(s).length || s.research.time
    ? tr("Researching {{l}}.", { l: t.o.l })
    : tr("Researching {{l}}. Put an engineer on R&D to make progress.", { l: t.o.l });
}
/** [M121] The queue: add to the end, move to the front, or take out. */
export function rdQueue(s: GameState, id: string, op: "add" | "top" | "remove"): string {
  const R = (s.research ??= { prog: {}, done: [] }),
    t = techOf(id);
  if (!t) return "";
  let q = (R.queue ?? []).filter((x) => x !== id);
  if (op === "remove") {
    R.queue = q;
    return tr("{{l}} taken off the queue.", { l: t.o.l });
  }
  if (isDone(s, id)) return tr("{{l}} is already researched.", { l: t.o.l });
  q = op === "top" ? [id, ...q] : [...q, id];
  R.queue = q;
  if (!R.cur) rdNext(s);
  return op === "top" ? tr("{{l}} is next.", { l: t.o.l }) : tr("{{l}} queued ({{length}} waiting).", { l: t.o.l, length: q.length });
}
export function rdSettings(s: GameState, auto?: boolean, time?: number): string {
  const R = (s.research ??= { prog: {}, done: [] });
  if (auto !== undefined) R.auto = auto;
  if (time !== undefined) R.time = Math.max(0, Math.min(0.2, time));
  rdNext(s);
  return time !== undefined
    ? time
      ? tr("Engineers now spend {{v0}}% of their time on research.", { v0: Math.round(time * 100) })
      : tr("Innovation time off: engineers work on products full-time.")
    : auto
      ? tr("Research picks the next technology by itself.")
      : tr("Research waits for you to pick.");
}
export function setRd(s: GameState, pid: string, on: boolean): string {
  const p = s.people.find((x) => x.id === pid);
  if (!p) return "";
  if (on && !p.founder && roleOf(p.role).d !== "eng") return tr("Only engineers can do research.");
  p.rd = on || undefined;
  return on
    ? tr("{{v0}} now works on R&D full-time.", { v0: p.name.split(" ")[0] })
    : p.founder
      ? tr("You're back on regular work.")
      : tr("{{v0}} is back on regular work.", { v0: p.name.split(" ")[0] });
}
