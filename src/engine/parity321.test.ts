// [#321] Sixty-day reference replay: legacy assignment schedule, share change before day 2 and a save/reload before
// day 4 must match the pre-optimisation oracle b0c54a4 byte-for-byte (gameId pinned for hashing).
import { createHash } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { act, deserialize, newGame, serialize, tick } from "./index";
import { setLang } from "../i18n/core";
import { registerNow } from "./incorporation";
import { makePerson } from "./hiring";
import { createProduct } from "./products";

afterEach(() => setLang("en"));

describe("[#321] reference replay parity", () => {
  it("keeps a 60-day legacy schedule byte-identical through a midweek share change and reload", () => {
    setLang("en");
    const s = newGame(77, "mad", "ParityCo", 2012);
    s.gameId = "parity-321";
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
    tick(s); // creates a cached weekly assignment
    // change shares before day 2; the legacy weekly cache must keep the same assignment until due
    t.alloc[0].share = 0.7;
    for (let i = 1; i < 4; i++) t.alloc[i].share = 0.1;
    tick(s);
    const reloaded = deserialize(serialize(s));
    for (let d = 0; d < 58; d++) tick(reloaded);
    const raw = serialize(reloaded);
    expect(reloaded.day).toBe(s.day + 58);
    expect(raw.length).toBe(191515);
    expect(createHash("sha256").update(raw).digest("hex")).toBe("ccdd73def3177377064c0d766f5fa5011943caefe814188cff9242f9e7bd1ff0");
  });
});
