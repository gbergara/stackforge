// [#130] Security: a skill, security engineers and teams, a CISO, and cheaper, shorter breaches.
import { tick } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { registerNow } from "../engine/incorporation";
import { makePerson } from "../engine/hiring";
import { createProduct } from "../engine/products";
import { secStart } from "../engine/people";
import { breach, breachDays, perRecord, SEC_SAVE, secLevel } from "../engine/privacy";
import { proposals, seatHolder, seatOf } from "../engine/exec";
import { year } from "../engine/core";
import { SecurityCard } from "./privacyCard";
import { PersonCard } from "./person";

function setup() {
  const s = newGame(13, undefined, undefined, 2019);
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
  p.users = 20000;
  const sec = makePerson(s, { name: "Sam Secure", cc: "ES", sk: [60, 10, 60, 10], techs: ["Linux"], trait: "Calm" }, "security", 4000);
  const dev = makePerson(s, { name: "Dana Dev", cc: "ES", sk: [70, 20, 30, 10], techs: ["PHP"], trait: "Calm" }, "backend", 3000);
  s.people.push(sec, dev);
  return { s, p, sec, dev };
}

describe("[#130] security", () => {
  it("security engineers start with the skill; developers a little; others none", () => {
    expect(secStart("security", 2, 60, 60)).toBe(40);
    expect(secStart("backend", 2, 70, 30)).toBe(10);
    expect(secStart("marketer", 2, 70, 30)).toBe(0);
  });

  it("a Security team works on the product, learns, and makes a breach cheaper and shorter (IBM 2023)", () => {
    const { s, p, sec, dev } = setup();
    expect(breachDays(p)).toBe(277);
    const t = s.teams[0];
    t.duties = ["security"];
    t.members.push(sec.id, dev.id);
    t.alloc = [{ target: { kind: "product", id: p.id }, share: 1 } as never];
    const sec0 = dev.sec ?? 0;
    for (let i = 0; i < 60 || !dev.hours; i++) tick(s);
    expect(dev.activities.some((a) => a.detail?.kind === "sec")).toBe(true);
    expect(dev.sec ?? 0).toBeGreaterThan(sec0);
    expect(secLevel(p)).toBeGreaterThan(0);
    p.secAvg = 99;
    expect(breachDays(p)).toBe(169);
    const before = s.breaches?.length ?? 0;
    breach(s, p, 1000);
    const b = s.breaches![before];
    expect(b.cost).toBe(Math.round(1000 * perRecord(year(s), 1000) * (1 - SEC_SAVE)));
    expect(b.days).toBe(169);
    expect(renderToStaticMarkup(createElement(SecurityCard, { s, p }))).toContain("Security maturity 100%");
    expect(renderToStaticMarkup(createElement(PersonCard, { s, p: dev }))).toContain("Security");
  });

  it("a level-5 security engineer is the CISO and proposes raising security maturity", () => {
    const { s } = setup();
    const ciso = makePerson(s, { name: "Cris Iso", cc: "ES", sk: [80, 10, 80, 100], techs: [], trait: "Calm" }, "security", 6000);
    Object.assign(ciso, { track: "mgr", level: 7, lead: 100 });
    s.people.push(ciso);
    expect(seatOf(ciso)).toBe("CISO");
    expect(seatHolder(s, "security").who?.id).toBe(ciso.id);
    const o = proposals(s).find((x) => x.kind === "security");
    expect(o?.target).toBe(30);
    expect((o?.act as { role: string } | undefined)?.role).toBe("security");
  });
});
