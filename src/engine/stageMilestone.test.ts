// [#264] Persisted company stage transitions and all-hands celebration data.
import { act } from "../testPlay";
import { describe, expect, it } from "vitest";
import { newGame, type GameState, type Person, type Sk } from "./index";
import { registerNow } from "./incorporation";
import { makePerson } from "./hiring";
import { seedWorld, worldMonth, STAGES } from "./ranking";
import { quarterReport, quarters } from "./allhands";
import { companyPulse } from "./pulse";

const SK: Sk = [60, 60, 60, 60];
function setup(seed = 264) {
  const s = newGame(seed, "mad", "StagesCo", 2012);
  s.savings += 2000;
  registerNow(s, "StagesCo", "llc");
  s.cash = 500_000;
  act(s, { t: "bank" });
  seedWorld(s);
  s.world!.deals = [];
  // force previous stage so a jump is detectable
  s.world!.stage = 1;
  s.day = 400;
  return s;
}
function addStaff(s: GameState, n: number) {
  for (let i = 0; i < n; i++) {
    const p = makePerson(s, { name: `Stage ${i}`, cc: "ES", sk: SK, techs: ["PHP"], trait: "Calm" }, "backend", 3000);
    s.people.push(p as Person);
  }
}
describe("[#264] size-stage transitions", () => {
  it("persists from/to stage and milestone metrics when the company crosses a stage", () => {
    const s = setup();
    addStaff(s, 50);
    worldMonth(s);
    expect(s.world!.stage).toBeGreaterThanOrEqual(3);
    const h = s.stageHistory ?? [];
    expect(h.length).toBeGreaterThanOrEqual(1);
    const t = h[h.length - 1];
    expect(t.from).toBe(1);
    expect(t.to).toBeGreaterThanOrEqual(3);
    expect(t.day).toBe(s.day);
    expect(t.heads).toBeGreaterThanOrEqual(50);
    expect(STAGES[t.to].k).toBe(t.to);
  });
  it("includes the transition in the quarter report and pulse hub, with old-save fallback", () => {
    const s = setup(265);
    addStaff(s, 50);
    worldMonth(s);
    const q = quarters(s)[0];
    const r = quarterReport(s, q)!;
    expect(r.stageTransitions?.length).toBeGreaterThanOrEqual(1);
    expect(r.stageTransitions![0].to).toBe(s.world!.stage);
    const pulse = companyPulse(s, 45);
    expect(pulse.some((x) => x.kind === "stage")).toBe(true);
    // old save without history still loads and is a quiet quarter
    const old = JSON.parse(JSON.stringify(s));
    delete old.stageHistory;
    const r2 = quarterReport(old, q)!;
    expect(Array.isArray(r2.stageTransitions)).toBe(true);
    expect(r2.stageTransitions).toHaveLength(0);
  });
});
