// Advice/review experiments stay behind disabled feature flags until polished: old saves and normal play are untouched.
import { describe, expect, it } from "vitest";
import { FEATURES } from "./features";
import { act, newGame, type GameState, type Sk } from "./index";
import { registerNow } from "./incorporation";
import { makePerson } from "./hiring";
import { relocReviewTick } from "./relocationReview";
import { footprintAfterAcquisition, footprintReviewTick } from "./footprintReview";

const SK: Sk = [60, 60, 60, 60];
function setup() {
  const s = newGame(290, "mad", "Testco", 2012);
  s.savings += 2000;
  registerNow(s, "Testco", "llc");
  s.cash = 2_000_000;
  act(s, { t: "bank" });
  s.offices = [
    {
      id: "of-es",
      city: "mad",
      kind: "office",
      name: "Madrid",
      m2: 100,
      desks: 10,
      cond: 80,
      own: false,
      rent: 2000,
      value: 0,
      deposit: 0,
      since: 0,
      loan: null,
    },
    {
      id: "of-pl",
      city: "krk",
      kind: "office",
      name: "Kraków",
      m2: 80,
      desks: 4,
      cond: 80,
      own: false,
      rent: 1200,
      value: 0,
      deposit: 0,
      since: 0,
      loan: null,
    },
  ];
  s.hq = "of-es";
  s.entities = [
    { cc: "ES", kind: "hq", opened: 0, ready: 0 },
    { cc: "PL", kind: "sub", opened: 0, ready: 0 },
  ];
  const p = makePerson(
    s,
    { name: "P CFO", cc: "ES", sk: SK, techs: ["PHP", "MySQL", "HTML/CSS", "JavaScript", "Linux"], trait: "Calm" },
    "accountant",
    5000,
  );
  Object.assign(p, { track: "mgr", level: 7, lead: 100, sk: [40, 40, 100, 100] as Sk, office: "of-es", mode: "onsite", eng: "employee" });
  s.people.push(p);
  const w = makePerson(
    s,
    { name: "Worker", cc: "ES", sk: SK, techs: ["PHP", "MySQL", "HTML/CSS", "JavaScript", "Linux"], trait: "Calm" },
    "backend",
    15_000,
  );
  Object.assign(w, { office: "of-es", mode: "onsite", eng: "employee" });
  s.people.push(w);
  return s as GameState;
}
describe("[flags] C-level advice experiments are off by default", () => {
  it("relocation and footprint reviews do nothing while their flags are off", () => {
    expect(FEATURES.cfoRelocationAdvice).toBe(false);
    expect(FEATURES.cfoFootprintReview).toBe(false);
    expect(FEATURES.rustWorkforce).toBe(false);
    expect(FEATURES.workforceCutover).toBe(false);
    const s = setup();
    relocReviewTick(s);
    footprintReviewTick(s);
    footprintAfterAcquisition(s, "of-es", "TargetCo");
    s.day = 200;
    relocReviewTick(s);
    footprintReviewTick(s);
    expect(s.relocReview).toBeUndefined();
    expect(s.footprintReview).toBeUndefined();
    expect(s.feed.some((f) => /relocation review|footprint review|integration review/i.test(f.title))).toBe(false);
    expect(act(s, { t: "relocReview", op: "skip" })).toBe("");
    expect(act(s, { t: "footprintReview", op: "skip" })).toBe("");
  });
});
