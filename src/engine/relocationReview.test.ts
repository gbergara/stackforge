// [#280] Periodic C-level relocation review: ranking, costs, consent flow, cooldowns and advisor skill.
import { FEATURES } from "./features";
import { describe, expect, it } from "vitest";
import { act, newGame, tick, type GameState, type Person, type RoleId, type Sk } from "./index";
import { registerNow } from "./incorporation";
import { makePerson } from "./hiring";
import {
  RELOC_DISMISS_DAYS,
  RELOC_REVIEW_DAYS,
  RELOC_REVIEW_SKIP_DAYS,
  relocAdvisor,
  relocationReview,
  relocReviewAction,
  relocReviewTick,
} from "./relocationReview";
import { relocate } from "./relocation";

const SK: Sk = [60, 60, 60, 60];
function setup(seed = 280) {
  const s = newGame(seed, "mad", "Testco", 2012);
  s.savings += 2000;
  registerNow(s, "Testco", "llc");
  s.cash = 2_000_000;
  act(s, { t: "bank" });
  s.offices = [
    {
      id: "of-es",
      city: "mad",
      kind: "office",
      name: "Madrid HQ",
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
      name: "Kraków office",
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
  return s;
}
function hire(s: GameState, role: RoleId, extra: Partial<Person> = {}) {
  const p = makePerson(
    s,
    {
      name: `P${s.people.length} ${role}`,
      cc: "ES",
      sk: SK,
      techs: ["PHP", "MySQL", "HTML/CSS", "JavaScript", "Linux"],
      trait: "Calm",
    },
    role,
    4000,
  );
  Object.assign(p, { hired: s.day - 200, office: "of-es", mode: "onsite", eng: "employee", ...extra });
  s.people.push(p);
  return p;
}
function cfo(s: GameState, skill: number) {
  return hire(s, "accountant", {
    track: "mgr",
    level: 5,
    lead: skill,
    sk: [40, 40, skill, skill] as Sk,
    salary: 5000,
  });
}

FEATURES.cfoRelocationAdvice = true;
FEATURES.cfoFootprintReview = true;

describe("[#280] C-level relocation review", () => {
  it("ranks high salaries in cheaper countries with real savings, costs, payback and risk", () => {
    const s = setup(280);
    const cfoP = cfo(s, 100);
    const emp = hire(s, "backend", { salary: 15_000 });
    expect(relocAdvisor(s)?.p.id).toBe(cfoP.id);
    relocReviewTick(s);
    const r = relocationReview(s)!;
    expect(r).toBeTruthy();
    expect(r.advisor.id).toBe(cfoP.id);
    expect(r.seat).toBe("CFO");
    expect(r.confidence).toBe("confident");
    expect(r.candidates.length).toBeGreaterThan(0);
    const c = r.candidates.find((x) => x.pid === emp.id)!;
    expect(c).toBeTruthy();
    expect(c.officeId).toBe("of-pl");
    expect(c.offer).toBeLessThan(c.salary);
    expect(c.savingMonth).toBe(c.salary - c.offer);
    expect(c.savingYear).toBe(c.savingMonth * 12);
    expect(c.oneTime).toBe(c.relocCost + (c.permit?.fee ?? 0));
    expect(c.paybackMonths).toBe(Math.ceil(c.oneTime / c.savingMonth));
    expect(c.paybackMonths).toBeLessThanOrEqual(36);
    expect(c.estAccept).toBeCloseTo(c.acceptP, 6); // a confident advisor reads it exactly
    expect(["low", "medium", "high"]).toContain(c.risk);
    expect(c.flags.length).toBeGreaterThan(0);
    expect(r.candidates[0].score).toBeGreaterThanOrEqual(r.candidates[1]?.score ?? -Infinity);
    expect(r.totalSavingYear).toBeGreaterThan(0);
    expect(r.totalOneTime).toBeGreaterThan(0);
    // the review mail points to Leadership and is not a decision nag
    const mail = s.feed.find((f) => /relocation review/i.test(f.title));
    expect(mail).toBeTruthy();
    expect(mail!.type).toBe("");
    expect(mail!.choices).toBeUndefined();
  });

  it("has a quarterly cadence: first review, silence until the next quarter, then one more", () => {
    const s = setup(281);
    cfo(s, 100);
    hire(s, "backend", { salary: 15_000 });
    relocReviewTick(s);
    const first = s.relocReview!.last!;
    expect(relocationReview(s)).toBeTruthy();
    const mails = () => s.feed.filter((f) => /relocation review/i.test(f.title)).length;
    const n0 = mails();
    expect(n0).toBe(1);
    s.day += RELOC_REVIEW_DAYS - 1;
    relocReviewTick(s);
    expect(s.relocReview!.last).toBe(first);
    expect(mails()).toBe(n0);
    s.day += 1;
    relocReviewTick(s);
    expect(s.relocReview!.last).toBe(first + RELOC_REVIEW_DAYS);
    expect(mails()).toBe(n0 + 1);
  });

  it("is silent without a CFO/COO/Head of People seat and works when one exists", () => {
    const s = setup(282);
    hire(s, "backend", { salary: 15_000 });
    expect(relocAdvisor(s)).toBeNull();
    relocReviewTick(s);
    expect(relocationReview(s)).toBeNull();
    // COO can advise when CFO is empty; Head of People too
    hire(s, "coo", { sk: [60, 60, 100, 100] as Sk });
    relocReviewTick(s);
    expect(relocationReview(s)?.seat).toBe("COO");
  });

  it("weak advisors are less sure and their acceptance estimate is noisy", () => {
    const weak = setup(283);
    cfo(weak, 0);
    hire(weak, "backend", { salary: 15_000 });
    relocReviewTick(weak);
    const wr = relocationReview(weak)!;
    const strong = setup(283);
    cfo(strong, 100);
    hire(strong, "backend", { salary: 15_000 });
    relocReviewTick(strong);
    const sr = relocationReview(strong)!;
    expect(wr.confidence).toBe("a hunch");
    expect(sr.confidence).toBe("confident");
    const wc = wr.candidates.find((x) => x.officeId === "of-pl")!;
    const sc = sr.candidates.find((x) => x.officeId === "of-pl")!;
    expect(sc.estAccept).toBeCloseTo(sc.acceptP, 6);
    expect(Math.abs(wc.estAccept - sc.estAccept)).toBeGreaterThan(0.005);
  });

  it("respects free desks, countries, entities, refusals, dismissals and skips", () => {
    const s = setup(284);
    cfo(s, 100);
    const e1 = hire(s, "backend", { salary: 15_000 });
    const e2 = hire(s, "backend", { salary: 14_000 });
    // destination in the same country is not a cross-border saving
    s.offices.push({
      id: "of-bcn",
      city: "bcn",
      kind: "office",
      name: "Barcelona",
      m2: 80,
      desks: 5,
      cond: 80,
      own: false,
      rent: 1200,
      value: 0,
      deposit: 0,
      since: 0,
      loan: null,
    });
    relocReviewTick(s);
    let r = relocationReview(s)!;
    expect(r.candidates.every((c) => c.destCity !== "bcn")).toBe(true);
    // only one free desk: at most one candidate in Kraków
    const pl = s.offices.find((o) => o.id === "of-pl")!;
    pl.desks = 1;
    r = relocationReview(s)!;
    expect(r.candidates.filter((c) => c.officeId === "of-pl")).toHaveLength(1);
    // full destination office: excluded
    pl.desks = 0;
    r = relocationReview(s)!;
    expect(r?.candidates.some((c) => c.officeId === "of-pl") ?? false).toBe(false);
    // no entity in the destination country for an employee: excluded
    pl.desks = 4;
    s.entities = [{ cc: "ES", kind: "hq", opened: 0, ready: 0 }];
    r = relocationReview(s)!;
    expect(r?.candidates.some((c) => c.officeId === "of-pl") ?? false).toBe(false);
    // a contractor does not need the entity
    e1.eng = "contractor";
    relocReviewTick(s);
    r = relocationReview(s)!;
    expect(r.candidates.some((c) => c.pid === e1.id)).toBe(true);
    // dismissed person+office is not suggested for a year
    expect(act(s, { t: "relocReview", op: "dismiss", id: e1.id, office: "of-pl" })).toBe("Suggestion dismissed.");
    expect(relocationReview(s)?.candidates.some((c) => c.pid === e1.id) ?? false).toBe(false);
    s.day += RELOC_DISMISS_DAYS - 1;
    expect(relocationReview(s)?.candidates.some((c) => c.pid === e1.id) ?? false).toBe(false);
    s.day += 1;
    expect(relocationReview(s)?.candidates.some((c) => c.pid === e1.id)).toBe(true);
    // a recent refusal is not re-suggested
    e1.relocNo = s.day;
    expect(relocationReview(s)?.candidates.some((c) => c.pid === e1.id) ?? false).toBe(false);
    e1.relocNo = undefined;
    // skip hides the card for six months
    expect(act(s, { t: "relocReview", op: "skip" })).toBe("Relocation reviews hidden for six months.");
    expect(relocationReview(s)).toBeNull();
    s.day += RELOC_REVIEW_SKIP_DAYS - 1;
    expect(relocationReview(s)).toBeNull();
    s.day += 1;
    relocReviewTick(s);
    expect(relocationReview(s)).toBeTruthy();
    void e2;
  });

  it("asking uses the normal relocation offer: consent, refusal keeps pay, acceptance changes it", () => {
    const s = setup(285);
    cfo(s, 100);
    const p = hire(s, "backend", { salary: 15_000 });
    relocReviewTick(s);
    const c = relocationReview(s)!.candidates.find((x) => x.pid === p.id)!;
    const oldSal = p.salary;
    const msg = relocate(s, p.id, c.officeId, c.offer);
    expect(msg).toBeTruthy();
    if (p.office === "of-pl") {
      // accepted: normal move with the offered salary
      expect(p.salary).toBe(Math.round(c.offer / 50) * 50);
      expect(p.relocNo).toBeUndefined();
    } else {
      // refused: pay unchanged, cooldown recorded
      expect(p.salary).toBe(oldSal);
      expect(p.relocNo).toBe(s.day);
    }
  });

  it("old saves without the new field keep working", () => {
    const s = setup(286);
    cfo(s, 100);
    hire(s, "backend", { salary: 15_000 });
    delete s.relocReview;
    relocReviewTick(s);
    expect((s as unknown as Record<string, unknown>).relocReview).toBeTruthy();
    expect(relocationReview(s)).toBeTruthy();
  });

  it("the daily tick creates the review once a C-level is there", () => {
    const s = setup(287);
    cfo(s, 100);
    hire(s, "backend", { salary: 15_000 });
    tick(s);
    expect(s.relocReview?.last).toBe(s.day);
    expect(relocationReview(s)).toBeTruthy();
  });

  it("relocReviewAction rejects nothing and handles missing candidates", () => {
    const s = setup(288);
    expect(relocReviewAction(s, "dismiss", "nope", "of-pl")).toBe("");
    expect(relocReviewAction(s, "skip")).toContain("hidden");
  });
});
