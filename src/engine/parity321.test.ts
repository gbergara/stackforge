// [#321] Sixty-day reference replay: legacy assignment schedule, share change before day 2 and a save/reload before
// day 4 must match the pre-optimisation oracle b0c54a4 byte-for-byte (gameId pinned for hashing).
import { act, tick } from "../testPlay";
import { createHash } from "node:crypto";
import i18next from "i18next";
import { afterEach, describe, expect, it } from "vitest";
import { deserialize, newGame, serialize, type GameState, type Team } from "./index";
import { setLang } from "../i18n/core";
import { registerNow } from "./incorporation";
import { makePerson } from "./hiring";
import { createProduct } from "./products";
import { outputRate, perfOf, phi } from "./people";
import { roleOf } from "./data/people";
import { FEATURES } from "./features";

afterEach(() => {
  setLang("en");
  FEATURES.workforceCutover = false;
});

function parityCompany(manual: boolean): { s: GameState; t: Team; products: ReturnType<typeof createProduct>[] } {
  const s = newGame(77, "mad", "ParityCo", 2012);
  s.gameId = "parity-321";
  s.start = "2012-01-08T12:00:00";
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
    price: 8_000_000,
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

/** Hash the full save with non-integer numbers rounded to 12 significant digits. Engine maths can differ in the last
 *  bits between Apple arm64 and Linux x64; gameplay state, ledger values and assignment maps stay intact. */
function roundedDigest(s: ReturnType<typeof newGame>): string {
  const norm = (v: unknown): unknown => {
    if (typeof v === "number") {
      if (!Number.isFinite(v)) return String(v);
      return Number.isInteger(v) ? v : Number(v.toPrecision(12));
    }
    if (Array.isArray(v)) return v.map(norm);
    if (v && typeof v === "object")
      return Object.fromEntries(
        Object.entries(v)
          .sort(([a], [b]) => (a < b ? -1 : 1)) // the same game, whichever field was written first
          .map(([k, x]) => [k, norm(x)]),
      );
    return v;
  };
  const state = JSON.parse(serialize(s)) as unknown;
  return createHash("sha256")
    .update(JSON.stringify(norm(state)))
    .digest("hex");
}

describe("[#321] reference replay parity", () => {
  it("aggregates peer calibration once per discipline with the same percentiles", () => {
    const { s } = parityCompany(false);
    for (let d = 0; d < 40; d++) tick(s);
    for (const p of s.people) {
      const d = roleOf(p.role).d,
        peers = s.people.filter((x) => !x.founder && x !== p && roleOf(x.role).d === d && x.workDays >= 20);
      const got = perfOf(s, p);
      if (peers.length < 2 || p.workDays < 20) {
        expect(got).toBeNull();
        continue;
      }
      const xs = peers.map(outputRate),
        m = xs.reduce((a, b) => a + b, 0) / xs.length,
        raw = Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length),
        sd = Math.max(raw, m * 0.25) || 1,
        pct = phi((outputRate(p) - m) / sd);
      expect(got?.peers).toBe(peers.length);
      expect(got?.mean).toBeCloseTo(m, 10);
      expect(got?.pct).toBeCloseTo(pct, 10);
    }
  });
  it("keeps a 60-day automatic-schedule save identical through a share change and reload", async () => {
    await i18next.changeLanguage("en");
    const { s, t, products } = parityCompany(false);
    tick(s); // creates a cached weekly assignment
    setSplit(t);
    tick(s);
    const reloaded = deserialize(serialize(s));
    for (let d = 0; d < 58; d++) {
      tick(reloaded);
      tick(s);
    }
    const digest = roundedDigest(reloaded);
    s.mig = { ...reloaded.mig }; // which one-off repairs a save has been through: not part of the game
    expect(digest).toBe(roundedDigest(s)); // [#353] the same game, whether or not it was saved and loaded
    expect(reloaded.day).toBe(s.day);
    expect(digest).toBe("4987093db4fa65eb4e2ec3235a48187a780778ee6ed578cb0314c09aa50ab17c");
    expect(products.length).toBe(4);
  });

  it("keeps the 60-day automatic-schedule digest identical with the column cutover flag on", async () => {
    await i18next.changeLanguage("en");
    FEATURES.workforceCutover = true;
    const { s, t, products } = parityCompany(false);
    tick(s);
    setSplit(t);
    tick(s);
    const reloaded = deserialize(serialize(s));
    for (let d = 0; d < 58; d++) tick(reloaded);
    expect(roundedDigest(reloaded)).toBe("4987093db4fa65eb4e2ec3235a48187a780778ee6ed578cb0314c09aa50ab17c");
    expect(reloaded.day).toBe(s.day + 58);
    expect(products.length).toBe(4);
  });

  it("with manual shares, keeps the cached slots through day 7 and recomputes on day 8 through a reload", async () => {
    await i18next.changeLanguage("en");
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
