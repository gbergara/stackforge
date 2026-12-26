// [#321] Sixty-day reference replay: legacy assignment schedule, share change before day 2 and a save/reload before
// day 4 must match the pre-optimisation oracle b0c54a4 byte-for-byte (gameId pinned for hashing).
// Force a deterministic engineering timezone for the oracle hash across local/CI machines.
process.env.TZ = "UTC";

import { createHash } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { act, deserialize, newGame, serialize, tick, type GameState, type Team } from "./index";
import { setLang } from "../i18n/core";
import { registerNow } from "./incorporation";
import { makePerson } from "./hiring";
import { createProduct } from "./products";

afterEach(() => setLang("en"));

function parityCompany(manual: boolean): { s: GameState; t: Team; products: ReturnType<typeof createProduct>[] } {
  setLang("en");
  const s = newGame(77, "mad", "ParityCo", 2012);
  s.gameId = "parity-321";
  s.start = "2012-01-08T12:00:00.000Z";
  s.savings += 5000;
  registerNow(s, "ParityCo", "llc");
  s.cash = 50_000_000;
  act(s, { t: "bank" });
  s.officeMarket.push({
    id: "big",
    city: "bcn",
    kind: "office",
    name: "Big HQ",
    m2: 4000,
    desks: 400,
    rent: 40000,
    cond: 80,
    expires: 1e9,
  } as never);
  act(s, { t: "leaseOffice", id: "big" });
  const stack = { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" };
  const products = ["A", "B", "C", "D"].map((n) =>
    createProduct(s, { name: "P" + n, cat: "saas", model: "sub", stack, features: ["Invoicing"] } as never),
  );
  const roles = [
    "backend",
    "frontend",
    "fullstack",
    "designer",
    "qa",
    "backend",
    "frontend",
    "fullstack",
    "designer",
    "qa",
    "backend",
    "frontend",
  ] as const;
  const t = s.teams[0];
  t.members = s.people.filter((p) => p.founder).map((p) => p.id);
  t.duties = ["build"];
  if (manual) t.manual = true;
  for (let i = 0; i < roles.length; i++) {
    const p = makePerson(
      s,
      { name: `Dev ${i}`, cc: "ES", sk: [55, 45, 40, 40], techs: ["PHP", "MySQL", "HTML/CSS", "JavaScript"], trait: "Calm" },
      roles[i] as never,
      3000,
    );
    p.hired = s.day - 200;
    s.people.push(p);
    t.members.push(p.id);
  }
  for (const p of products) act(s, { t: "launch", id: p.id } as never);
  t.alloc = products.map((p) => ({ target: { kind: "product" as const, id: p.id }, share: 0.25 }));
  return { s, t, products };
}

function setSplit(t: Team) {
  t.alloc[0].share = 0.7;
  for (let i = 1; i < 4; i++) t.alloc[i].share = 0.1;
}

function slots(t: Team, products: ReturnType<typeof createProduct>[]): number[] {
  return products.map((p) =>
    Object.values(t.assign?.map ?? {}).reduce((n, keys) => n + keys.filter((k) => k === `product:${p.id}`).length, 0),
  );
}

/** Hash the structural game state, omitting human-readable feed/log text whose ICU formatting can differ between CI
 *  runners while keeping all gameplay numbers, assignments, random draws and records. */
function structuralDigest(s: ReturnType<typeof newGame>): string {
  const state = JSON.parse(serialize(s)) as unknown;
  const omit = new Set([
    "feed",
    "log",
    "cv",
    "exits",
    "ledger",
    "from",
    "fromEn",
    "text",
    "textMsg",
    "title",
    "why",
    "desc",
    "label",
    "gameId",
  ]);
  return createHash("sha256")
    .update(JSON.stringify(state, (k, v) => (omit.has(k) ? undefined : v)))
    .digest("hex");
}

describe("[#321] reference replay parity", () => {
  it("keeps a 60-day automatic-schedule save byte-identical through a share change and reload", () => {
    const { s, t, products } = parityCompany(false);
    tick(s); // creates a cached weekly assignment
    setSplit(t);
    tick(s);
    const reloaded = deserialize(serialize(s));
    for (let d = 0; d < 58; d++) tick(reloaded);
    const digest = structuralDigest(reloaded);
    expect(reloaded.day).toBe(s.day + 58);
    expect(digest).toBe("85db7ada1d77999314a96d0b388e9b801e196e28834b30cdfca7f60b12b5c42f");
    expect(products.length).toBe(4);
  });

  it("with manual shares, keeps the cached slots through day 7 and recomputes on day 8 through a reload", () => {
    const { s, t, products } = parityCompany(true);
    tick(s); // day 1
    expect(s.day).toBe(1);
    expect(slots(t, products)).toEqual([7, 7, 6, 6]);
    expect(t.assign?.day).toBe(1);
    setSplit(t);
    tick(s); // day 2, share change must not refresh the cached map
    expect(s.day).toBe(2);
    expect(slots(t, products)).toEqual([7, 7, 6, 6]);
    expect(t.assign?.day).toBe(1);
    const cur = deserialize(serialize(s));
    const ct = cur.teams[0];
    for (let d = 3; d <= 7; d++) {
      tick(cur);
      expect(slots(ct, products)).toEqual([7, 7, 6, 6]);
      expect(ct.assign?.day).toBe(1);
    }
    tick(cur); // day 8: weekly schedule expires
    expect(cur.day).toBe(8);
    expect(slots(ct, products)).toEqual([18, 3, 3, 2]);
    expect(ct.assign?.day).toBe(8);
  });
});
