// [#131] A database skill, DBAs and SREs, and job offers for you in reliability, security and databases.
import { createProduct, makePerson, newGame, productDay, registerNow, startMigration, tick } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ROLE_OPTIONS } from "../engine/hiring";
import { ask } from "../engine/ask";

import { jobTitle, rolesIn } from "../engine/data/people";
import { PersonCard } from "./person";

/** starting reliability, security and database skill of a Regular hire */
const starts = (role: string, prog: number, ops: number) =>
  ask<[rel: number, sec: number, db: number]>(newGame(1), { q: "starts", role, level: 2, sk: [prog, 0, ops, 0] });
function setup(y = 2019) {
  const s = newGame(13, undefined, undefined, y);
  s.savings += 2000;
  registerNow(s, "Testco", "llc");
  s.cash = 3_000_000;
  const p = createProduct(s, {
    name: "Ledger",
    cat: "saas",
    model: "sub",
    stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
    features: ["Invoicing"],
  });
  p.stage = "live";
  p.launchDay = s.day - 100;
  p.users = 5000;
  const dba = makePerson(
    s,
    { name: "Dee Bea", cc: "ES", sk: [40, 10, 70, 10], techs: ["MySQL", "PostgreSQL", "Linux"], trait: "Calm" },
    "dba",
    3500,
  );
  const dev = makePerson(
    s,
    { name: "Dana Dev", cc: "ES", sk: [70, 20, 30, 10], techs: ["PHP", "PostgreSQL"], trait: "Calm" },
    "backend",
    3000,
  );
  s.people.push(dba, dev);
  return { s, p, dba, dev };
}

describe("[#131] databases, DBAs and SREs", () => {
  it("DBAs and SREs start with their skill; the SRE job exists from 2003", () => {
    expect(starts("dba", 40, 70)[2]).toBe(50);
    expect(starts("backend", 70, 30)[2]).toBe(25);
    expect(starts("marketer", 70, 30)[2]).toBe(0);
    expect(starts("sre", 0, 60)[0]).toBe(60);
    expect(rolesIn(ROLE_OPTIONS, 1999).some((r) => r.id === "sre")).toBe(false);
    expect(rolesIn(ROLE_OPTIONS, 2005).some((r) => r.id === "sre")).toBe(true);
    expect(jobTitle(6, 1, false, 2018)).toBe("Database reliability engineer");
    expect(jobTitle(6, 1, false, 2005)).toBe("Database administrator");
  });

  it("a DBA moves a database far faster than a developer, and learns from it", () => {
    const { s, p, dba, dev } = setup();
    s.teams[0].members.push(dba.id, dev.id);
    s.teams[0].alloc = [{ target: { kind: "product", id: p.id }, share: 1 } as never];
    startMigration(s, p.id, "db", "postgres");
    expect(p.mig?.tasks[0].db).toBe(true);
    const db0 = dba.db ?? 0;
    const out = (x: typeof dba) => x.activities.filter((a) => a.task && a.tech === "PostgreSQL").reduce((a, b) => a + (b.output ?? 0), 0);
    const sum = { dba: 0, dev: 0 };
    for (let i = 0; i < 120 && p.mig; i++) {
      tick(s);
      sum.dba += out(dba);
      sum.dev += out(dev);
    }
    expect(p.mig).toBeFalsy();
    expect(sum.dba).toBeGreaterThan(sum.dev);
    expect(dba.db ?? 0).toBeGreaterThan(db0);
    expect(renderToStaticMarkup(createElement(PersonCard, { s, p: dba }))).toContain("Database");
  });
});

describe("[#133] paying customers", () => {
  it("a licence product never has more paying customers than users", () => {
    const s = newGame(13, undefined, undefined, 2001);
    s.savings += 2000;
    registerNow(s, "Testco", "llc");
    const p = createProduct(s, {
      name: "Boxed",
      cat: "saas",
      model: "once",
      stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
      features: ["Invoicing"],
    });
    p.stage = "live";
    p.users = 100;
    p.paying = 500;
    productDay(s);
    expect(p.paying).toBeLessThanOrEqual(p.users);
  });
});
