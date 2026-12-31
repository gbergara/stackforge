// [#265] Cross-functional launch council: voices from real numbers, confidence, missing seats and CEO tie-break.
import { act, createProduct, makePerson, newGame, registerNow } from "../testPlay";
import { describe, expect, it } from "vitest";
import type { GameState, Person, RoleId, Sk } from "./index";
import { confidence, launchAdvice } from "./productAdvice";
import { say } from "../i18n/messages";

const launchCouncil = (s: GameState, p: GameState["products"][number]) => launchAdvice(s, p).council;

const SK: Sk = [60, 60, 60, 60];
function setup(seed = 265) {
  const s = newGame(seed, "mad", "Council", 2012);
  s.savings += 2000;
  registerNow(s, "Council", "llc");
  s.cash = 500_000;
  act(s, { t: "bank" });
  s.day = 300;
  return s;
}
function hire(s: GameState, role: RoleId, extra: Partial<Person> = {}) {
  const p = makePerson(
    s,
    { name: `P ${s.people.length} ${role}`, cc: "ES", sk: SK, techs: ["PHP", "MySQL", "HTML/CSS", "JavaScript", "Linux"], trait: "Calm" },
    role,
    3000,
  );
  Object.assign(p, { hired: s.day - 200, hours: 8, office: s.hq, mode: "onsite", ...extra });
  s.people.push(p);
  return p;
}
function beta(s: GameState) {
  const p = createProduct(s, {
    name: "Launchy",
    cat: "saas",
    model: "sub",
    stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
    features: ["Invoicing"],
  });
  p.stage = "beta";
  p.betaDay = s.day - 20;
  p.users = 400;
  p.rating = 4;
  p.ratingNow = 4;
  p.features = p.features.map((f) => ({ ...f, status: "done" as const }));
  p.tasks = null;
  return p;
}

describe("[#265] launch council", () => {
  it("gives each available seat a recommendation with confidence and numbers, then CEO decides", () => {
    const s = setup();
    hire(s, "pm", { track: "mgr", level: 7, lead: 95 });
    hire(s, "marketer", { track: "mgr", level: 7, lead: 85 });
    hire(s, "sales", { track: "mgr", level: 7, lead: 70 });
    hire(s, "backend", { track: "mgr", level: 7, lead: 90 });
    hire(s, "accountant", { track: "mgr", level: 7, lead: 80 });
    hire(s, "support", { lead: 60 });
    const p = beta(s);
    const c = launchCouncil(s, p)!;
    expect(c).toBeTruthy();
    expect(c.voices.length).toBeGreaterThanOrEqual(6);
    expect(c.voices.some((v) => v.seat === "CPO")).toBe(true);
    expect(c.voices.some((v) => v.seat === "CMO")).toBe(true);
    expect(c.voices.some((v) => v.seat === "CTO")).toBe(true);
    expect(c.voices.some((v) => v.seat === "VP of Sales")).toBe(true);
    expect(c.voices.some((v) => v.seat === "Support")).toBe(true);
    expect(c.voices.some((v) => v.seat === "CEO" && v.path === c.path)).toBe(true);
    for (const v of c.voices) {
      expect(["confident", "fairly sure", "a hunch"]).toContain(confidence(v.skill));
      expect(say(v.why).length).toBeGreaterThan(5);
    }
    expect(c.choices.map((x) => x.path)).toEqual(["polish", "launch", "develop", "quality", "gtm"]);
    expect(c.choices.find((x) => x.path === "launch")?.play).toHaveProperty("act");
    expect(say(c.ceoNote).length).toBeGreaterThan(10);
  });

  it("flags conflicts when bugs or debt make the CTO recommend quality, and records missing seats gracefully", () => {
    const s = setup(266);
    hire(s, "pm", { track: "mgr", level: 7, lead: 90 });
    hire(s, "backend", { track: "mgr", level: 7, lead: 90 });
    const p = beta(s);
    p.bugs = 30;
    p.debt = 60;
    const c = launchCouncil(s, p)!;
    expect(c.voices.find((v) => v.seat === "CTO")?.path).toBe("quality");
    expect(c.voices.find((v) => v.seat === "CPO")?.path).toBeTruthy();
    expect(c.missing.length).toBeGreaterThan(0);
    expect(["quality", "launch", "develop", "polish", "gtm"]).toContain(c.path);
  });

  it("returns null for live or frozen products and works on old saves with no council state", () => {
    const s = setup(267);
    const p = beta(s);
    p.stage = "live";
    expect(launchCouncil(s, p)).toBeNull();
    p.stage = "beta";
    p.frozen = s.day;
    expect(launchCouncil(s, p)).toBeNull();
    p.frozen = undefined;
    expect(launchCouncil(s, p)).toBeTruthy();
    expect(Object.keys(s).includes("launchCouncil")).toBe(false);
  });
});
