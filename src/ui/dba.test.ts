// [#131] A database skill, DBAs and SREs, and job offers for you in reliability, security and databases.
import { tick } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { registerNow } from "../engine/incorporation";
import { makePerson, ROLE_OPTIONS } from "../engine/hiring";
import { createProduct, productDay } from "../engine/products";
import { dbStart, relStart } from "../engine/people";
import { startMigration } from "../engine/migration";
import { dbFix } from "../engine/reliability";
import { trackOdds } from "../engine/career";
import { jobTitle, rolesIn } from "../engine/data/people";
import { PersonCard } from "./person";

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
    expect(dbStart("dba", 2, 40, 70)).toBe(50);
    expect(dbStart("backend", 2, 70, 30)).toBe(25);
    expect(dbStart("marketer", 2, 70, 30)).toBe(0);
    expect(relStart("sre", 2, 60)).toBe(60);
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

  it("a DBA on call shortens a database outage; nobody makes it longer", () => {
    const { s, p, dba } = setup();
    expect(dbFix(s, p)).toBe(1);
    dba.activities = [{ target: { kind: "product", id: p.id }, task: "Run", share: 1 } as never];
    dba.db = 80;
    expect(dbFix(s, p)).toBeCloseTo(0.45 / 1.1, 3);
  });

  it("your job offers include database jobs once you know databases, and SRE jobs only from 2003", () => {
    const { s } = setup(2001);
    const me = s.people.find((x) => x.founder)!;
    me.db = 60;
    me.rel = 60;
    const o = trackOdds(s);
    expect(o.length).toBe(7);
    expect(o[6]).toBeGreaterThan(0);
    expect(o[4]).toBe(0);
    expect(o.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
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
    productDay(s, p);
    expect(p.paying).toBeLessThanOrEqual(p.users);
  });
});
