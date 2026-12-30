// [#391] A product without a server can keep its data in local files instead of a database.
import { act, tick } from "../testPlay";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine";
import { STACKS, TECH, withDb } from "../engine/data/tech";
import { GEAR } from "../engine/data/gear";
import { DB_TECHS } from "../engine/people";
import { stackAdvice } from "../engine/rivals";

describe("[#391] products without a database", () => {
  it("is offered last, so new products start with a database", () => {
    expect(STACKS.db.at(-1)!.v).toBe("none");
    expect(STACKS.db[0].v).toBe("mysql");
    expect(TECH[""]).toBeUndefined();
    expect(DB_TECHS.has("")).toBe(false);
  });
  it("choosing a backend brings a database back", () => {
    expect(withDb({ backend: "none", db: "none" }).db).toBe("none");
    expect(withDb({ backend: "php", db: "none" }).db).toBe("mysql");
    expect(withDb({ backend: "php", db: "oracle" }).db).toBe("oracle");
  });
  it("the adviser never leaves a server without a database, or a local program with one", () => {
    const s = newGame(3);
    for (const cat of ["desktop", "saas", "game"] as const) {
      const v = (g: string) => stackAdvice(s, cat).find((x) => x.g === g)!.v;
      expect(v("db") === "none").toBe(v("backend") === "none");
    }
    expect(stackAdvice(s, "desktop").find((x) => x.g === "backend")!.v).toBe("none");
  });
  it("a desktop program on local files is built without database skills", () => {
    const s = newGame(3);
    s.people[0].gear.pc = GEAR.find((g) => g.cat === "pc" && g.id !== "nopc")!.id;
    const stack = { backend: "none", frontend: "none", client: "win32", db: "none", host: "closet" };
    act(s, { t: "newProduct", name: "Meterbook", cat: "desktop", model: "sub", stack, features: ["Printing"], team: "" } as never);
    const p = s.products[0];
    expect(p.stack.db).toBe("none");
    expect(p.tech.db ?? null).toBeNull();
    expect(p.stackQuality).toBeGreaterThan(0);
    for (let i = 0; i < 30; i++) tick(s);
    expect(Number.isFinite(s.products[0].stackQuality)).toBe(true);
  });
});
