// [#357] A chief's first draft of a new product: what a CPO (or CMO) puts together when the plan says "enter this market".
// Every choice is one you could make in the designer: the model market research rates best, the first three features of
// the category, and the technology your team already knows.
import type { GameState, Product, Team } from "./types";
import { CATS, type CategoryId } from "./data/categories";
import { roleOf } from "./data/people";
import { STACKS, type StackGroup } from "./data/tech";
import { year } from "./core";
import { NAME_A, NAME_B } from "./products";
import { opportunities } from "./rivals";
import { covers, maxProducts } from "./work";

const onProducts = (t: Team) => t.alloc.filter((a) => a.target.kind === "product").length;
const builders = (s: GameState, t: Team) =>
  t.members.filter((id) => s.people.some((p) => p.id === id && !p.founder && roleOf(p.role).d === "eng")).length;
/** Engineers a product needs of its own: fewer, and a second product starves the first. */
export const CREW = 3;
/** The team with the most engineers per product, when one more product still leaves CREW engineers on each. */
export function freeBuilders(s: GameState): Team | null {
  return (
    s.teams
      .filter(
        (t) =>
          !t.sub &&
          t.focus !== "clients" &&
          covers(t, "build") &&
          builders(s, t) / (1 + onProducts(t)) >= CREW &&
          onProducts(t) < maxProducts(t),
      )
      .sort((a, b) => builders(s, b) / (1 + onProducts(b)) - builders(s, a) / (1 + onProducts(a)))[0] ?? null
  );
}
/** Engineers the best-placed team lacks before it can take one more product; 0 when one is ready. */
export function buildersMissing(s: GameState): number {
  if (freeBuilders(s)) return 0;
  const gaps = s.teams
    .filter((t) => !t.sub && t.focus !== "clients" && covers(t, "build") && onProducts(t) < maxProducts(t))
    .map((t) => CREW * (1 + onProducts(t)) - builders(s, t));
  return gaps.length ? Math.max(1, Math.min(...gaps)) : CREW;
}
export function productDraft(s: GameState, cat: CategoryId) {
  const y = year(s),
    C = CATS[cat],
    last = s.products.at(-1)?.stack as Record<StackGroup, string> | undefined,
    plain = ["php", "ssr", "none", "mysql", "shared"],
    web = !["desktop", "mobile", "game"].includes(cat),
    stack = {} as Record<StackGroup, string>;
  for (const g of Object.keys(STACKS) as StackGroup[]) {
    const now = STACKS[g].filter((o) => o.yr <= y),
      // [#391] a web product needs a server and a database, even after one that ran without them
      known = now.find((o) => o.v === last?.[g] && !(web && o.v === "none" && (g === "backend" || g === "db"))),
      must = C.need?.group === g ? now.find((o) => C.need!.any.includes(o.v)) : undefined;
    stack[g] = (must && !(known && C.need!.any.includes(known.v)) ? must : (known ?? now.find((o) => plain.includes(o.v)) ?? now[0])).v;
  }
  if (C.need && !C.need.any.includes(stack[C.need.group])) return null; // the technology it needs doesn't exist yet
  const used = new Set(s.products.map((p) => p.name.toLowerCase()));
  let name = "";
  for (let i = 0; i < NAME_A.length * NAME_B.length; i++) {
    const k = s.day + i * 7;
    name = NAME_A[k % NAME_A.length] + NAME_B[Math.floor(k / NAME_A.length) % NAME_B.length];
    if (!used.has(name.toLowerCase())) break;
  }
  return {
    name,
    cat,
    model: opportunities(s).find((o) => o.cat === cat)?.model ?? (C.b2b ? "sub" : "freemium"),
    stack: stack as Product["stack"],
    features: C.features.slice(0, 3),
    team: freeBuilders(s)?.id ?? "",
  } as const;
}
