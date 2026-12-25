// [#279] CFO/Finance integration and footprint review: real numbers, options, consent, cooldowns and M&A history.
import { FEATURES } from "./features";
import { describe, expect, it } from "vitest";
import { act, newGame, type GameState, type Person, type RoleId, type Sk } from "./index";
import { registerNow } from "./incorporation";
import { makePerson } from "./hiring";
import {
  FOOTPRINT_DISMISS_DAYS,
  FOOTPRINT_REVIEW_DAYS,
  FOOTPRINT_SKIP_DAYS,
  financeAdvisor,
  footprintAfterAcquisition,
  footprintOptionsByLevel,
  footprintReview,
  footprintReviewAction,
  footprintReviewTick,
} from "./footprintReview";
import { mergeSub } from "./acquisitions";

const SK: Sk = [60, 60, 60, 60];
type OfficeExtra = Partial<GameState["offices"][number]>;

function setup(seed = 279) {
  const s = newGame(seed, "mad", "Testco", 2012);
  s.savings += 2000;
  registerNow(s, "Testco", "llc");
  s.cash = 3_000_000;
  act(s, { t: "bank" });
  s.entities = [
    { cc: "ES", kind: "hq", opened: 0, ready: 0 },
    { cc: "UA", kind: "sub", opened: 0, ready: 0 },
  ];
  s.offices = [
    office("of-es", "mad", "Madrid HQ", { desks: 12, rent: 1700 }),
    office("of-kv", "iev", "Kyiv office", { desks: 20, rent: 300, own: false }),
  ];
  s.hq = "of-es";
  s.monthly = Array.from({ length: 3 }, (_, i) => ({
    label: `M${i}`,
    rev: 500_000,
    cost: 300_000,
    books: { rev: {}, exp: {}, fin: 0, capex: 0 } as never,
    heads: 5,
    cash: s.cash,
    savings: 0,
    mrr: 400_000,
    debt: 0,
    day: s.day,
  }));
  return s;
}
function office(id: string, city: string, name: string, extra: OfficeExtra = {}): GameState["offices"][number] {
  return {
    id,
    city,
    kind: "office",
    name,
    m2: 160,
    desks: 12,
    cond: 75,
    own: false,
    rent: 1200,
    value: 0,
    deposit: 0,
    since: 0,
    loan: null,
    ...extra,
  };
}
function hire(s: GameState, role: RoleId, extra: Partial<Person> = {}, name = `P${s.people.length} ${role}`) {
  const p = makePerson(
    s,
    {
      name,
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
function cfo(s: GameState, skill = 100) {
  return hire(s, "accountant", {
    track: "mgr",
    level: 5,
    lead: skill,
    sk: [40, 40, skill, skill] as Sk,
    salary: 5000,
  });
}
function lastFootprint(s: GameState) {
  return (s.maHistory ?? []).filter((e) => e.kind === "footprint").at(-1);
}

FEATURES.cfoRelocationAdvice = true;
FEATURES.cfoFootprintReview = true;

describe("[#279] CFO footprint and integration review", () => {
  it("runs an integration review immediately after a merger, with the acquired office as focus and history recorded", () => {
    const s = setup(279);
    const cfoP = cfo(s, 100);
    const worker = hire(s, "fullstack", { salary: 6000 });
    void worker;
    s.subs = [
      {
        id: "sub-bcn",
        name: "BcnTarget",
        cc: "ES",
        what: "a booking app",
        rev: 300_000,
        margin: 0.15,
        heads: 3,
        products: 1,
        since: s.day,
        paid: 120_000,
        g: 0.1,
        city: "bcn",
      },
    ];
    const merged = mergeSub(s, "sub-bcn");
    expect(merged).toBe("");
    expect(s.offices.some((o) => o.name === "BcnTarget" && o.city === "bcn")).toBe(true);
    const acquired = s.offices.find((o) => o.name === "BcnTarget")!;
    const review = footprintReview(s)!;
    expect(review).toBeTruthy();
    expect(review.advisor.id).toBe(cfoP.id);
    expect(review.seat).toBe("CFO");
    expect(review.integration).toBe(true);
    expect(review.integrationTarget).toBe("BcnTarget");
    expect(review.focusOfficeId).toBe(acquired.id);
    expect(review.options.length).toBeGreaterThan(0);
    expect(review.options[0].officeId).toBe(acquired.id);
    const first = review.options[0];
    expect(["move", "exitBlocked", "leave", "sell", "market"].includes(first.kind)).toBe(true);
    const mail = s.feed.find((f) => /integration review: bcntarget/i.test(f.title));
    expect(mail).toBeTruthy();
    const mergedEvent = s.maHistory?.find((e) => e.kind === "merged");
    expect(mergedEvent?.targetName).toBe("BcnTarget");
    expect(mergedEvent?.price).toBe(120_000);
    expect(mergedEvent?.status).toBe("merged");
  });

  it("uses real numbers for moves, exitBlocked consent, and reserves destination desks", () => {
    const s = setup(280);
    const cfoP = cfo(s, 100);
    s.offices = [
      office("of-bcn", "bcn", "Barcelona", { desks: 19, rent: 3810, leaseTo: s.day + 400 }),
      office("of-kv", "iev", "Kyiv", { desks: 1, rent: 300, own: false }),
    ];
    s.hq = "of-bcn";
    for (let i = 0; i < 3; i++) {
      hire(s, "fullstack", { office: "of-bcn", mode: "onsite", salary: 12_000 }, `Dev ${i}`);
    }
    footprintReviewTick(s);
    const r = footprintReview(s)!;
    expect(r.advisor.id).toBe(cfoP.id);
    expect(r.integration).toBe(false);
    const moves = r.options.filter((o) => o.kind === "move" && o.otherOfficeId === "of-kv");
    expect(moves).toHaveLength(1); // only one free desk in Kyiv
    const m = moves[0];
    const c = m.candidate!;
    expect(m.monthlySaving).toBe(c.savingMonth);
    expect(m.annualSaving).toBe(c.savingYear);
    expect(m.oneTimeCost).toBe(c.oneTime);
    expect(m.paybackMonths).toBe(Math.ceil(c.oneTime / c.savingMonth));
    expect(m.action?.t).toBe("relocate");
    // people would need a cross-border move, so leaving/selling Barcelona is blocked, not silently forced
    const exit = r.options.find((o) => o.officeId === "of-bcn" && o.kind === "exitBlocked");
    expect(exit).toBeTruthy();
    expect(r.options.some((o) => o.officeId === "of-bcn" && (o.kind === "leave" || o.kind === "sell"))).toBe(false);
    expect(exit?.action).toBeUndefined();
    const bcn = r.options.filter((o) => o.officeId === "of-bcn");
    expect(bcn.every((o) => o.key !== "sell:of-bcn" && o.key !== "leave:of-bcn")).toBe(true);
  });

  it("models listing, selling, coworking desks, market listings and merge with the existing office rules", () => {
    const s = setup(281);
    cfo(s, 100);
    s.offices = [
      office("of-hq", "mad", "Madrid HQ", { desks: 12, rent: 1000 }),
      office("of-empty", "mad", "Empty owned", { desks: 6, rent: 0, own: true, value: 80_000 }),
      office("of-cw", "mad", "Coworking", { kind: "cowork", desks: 3, rent: 150, maxDesks: 12 }),
      office("of-merge", "mad", "Same city old", { desks: 8, rent: 2400 }),
    ];
    s.hq = "of-hq";
    hire(s, "fullstack", { office: "of-hq", mode: "onsite", salary: 4000 });
    hire(s, "fullstack", { office: "of-merge", mode: "onsite", salary: 4000 }, "Merge dev");
    hire(s, "fullstack", { office: "of-cw", mode: "onsite", salary: 4000 }, "Cowork dev");
    footprintReviewTick(s);
    const r = footprintReview(s)!;
    // list empty office: net saving is ask - running cost; listing has the real market ask
    const list = r.options.find((o) => o.kind === "list" && o.officeId === "of-empty");
    expect(list).toBeTruthy();
    expect(list!.ask).toBeGreaterThan(0);
    expect(list!.monthlySaving).toBe((list!.ask ?? 0) - (list!.monthlyCost ?? 0));
    expect(list!.monthlySaving).toBeGreaterThan(0);
    expect(act(s, { t: "footprintReview", op: "apply", key: list!.key })).toMatch(/listed at/);
    expect(s.offices.find((o) => o.id === "of-empty")!.letting?.ask).toBe(list!.ask);
    expect(lastFootprint(s)?.status).toBe("done");
    expect(lastFootprint(s)?.optionKind).toBe("list");
    // sell empty owned office: net cash after the mortgage is in the option
    const sell = r.options.find((o) => o.kind === "sell" && o.officeId === "of-empty");
    expect(sell).toBeTruthy();
    expect(sell!.cashIn).toBe(Math.round(80_000 * 0.95));
    // coworking: 3 desks with 1 person used -> giving back 2 saves 2 * rent
    const desks = r.options.find((o) => o.kind === "desks" && o.officeId === "of-cw");
    expect(desks).toBeTruthy();
    expect(desks!.desksTo).toBe(1);
    expect(desks!.monthlySaving).toBe(2 * 150);
    expect(act(s, { t: "footprintReview", op: "apply", key: desks!.key })).toMatch(/desks at/);
    expect(s.offices.find((o) => o.id === "of-cw")!.desks).toBe(1);
    expect(lastFootprint(s)?.status).toBe("done");
    // same-city merge: cheaper to empty the more expensive office; action is moveEveryone
    const merge = r.options.find((o) => o.kind === "merge" && o.officeId === "of-merge" && o.otherOfficeId === "of-hq");
    expect(merge).toBeTruthy();
    expect(merge!.monthlySaving).toBe(2400);
    expect(merge!.action?.t).toBe("moveEveryone");
    // market listing: a cheaper office in the same city is offered (step 1 lease)
    s.officeMarket = [
      {
        id: "ol-cheap",
        city: "mad",
        kind: "office",
        name: "Cheap office",
        m2: 80,
        desks: 12,
        cond: 70,
        rent: 500,
        price: 60_000,
        expires: s.day + 30,
      },
    ];
    const r2 = footprintReview(s)!;
    const market = r2.options.find((o) => o.kind === "market" && o.listingId === "ol-cheap" && o.officeId === "of-hq");
    expect(market).toBeTruthy();
    expect(market!.monthlySaving).toBe(500);
    expect(market!.oneTimeCost).toBe(1000);
    expect(market!.action?.t).toBe("leaseOffice");
    const buy = r2.options.find((o) => o.kind === "buy" && o.listingId === "ol-cheap");
    expect(buy).toBeTruthy();
    expect(buy!.level).toBe("aggressive");
    expect(buy!.action?.t).toBe("buyOffice");
  });

  it("applies actions, records outcomes (done/declined/pending/blocked) and never executes silently", () => {
    const s = setup(282);
    cfo(s, 100);
    s.offices = [
      office("of-hq", "mad", "Madrid HQ", { desks: 12, rent: 1000 }),
      office("of-empty", "mad", "Empty office", { desks: 6, rent: 800 }),
      office("of-bcn", "bcn", "Barcelona", { desks: 8, rent: 2500 }),
      office("of-kv", "iev", "Kyiv", { desks: 5, rent: 200 }),
    ];
    s.hq = "of-hq";
    hire(s, "fullstack", { office: "of-empty", mode: "onsite", salary: 4000 }, "To move"); // makes empty not empty? no, moves out via leave?
    s.people.find((p) => p.name === "To move")!.office = "of-hq";
    // actually keep of-empty empty; add staff in Barcelona for move actions
    const movers: Person[] = [];
    for (let i = 0; i < 2; i++) movers.push(hire(s, "fullstack", { office: "of-bcn", mode: "onsite", salary: 13_000 }, `Bcn ${i}`));
    footprintReviewTick(s);
    const r = footprintReview(s)!;
    const opt = r.options.find((o) => o.kind === "move")!;
    expect(opt).toBeTruthy();
    expect(s.maHistory ?? []).toHaveLength(0);
    const msg = act(s, { t: "footprintReview", op: "apply", key: opt.key });
    expect(msg).toBeTruthy();
    const ev = lastFootprint(s)!;
    expect(ev.optionKey).toBe(opt.key);
    expect(["done", "declined", "pending", "blocked"]).toContain(ev.status);
    expect(ev.monthlySaving).toBe(opt.monthlySaving);
    // clearing an empty office via list or leave records done
    const emptyOpt = footprintReview(s)?.options.find(
      (o) => o.officeId === "of-empty" && (o.kind === "list" || o.kind === "sell" || o.kind === "leave"),
    );
    if (emptyOpt) {
      act(s, { t: "footprintReview", op: "apply", key: emptyOpt.key });
      expect(lastFootprint(s)?.status).toBe("done");
    }
    // invalid/key stale apply is harmless and not recorded
    const n = (s.maHistory ?? []).length;
    expect(act(s, { t: "footprintReview", op: "apply", key: "nope" })).toBe("");
    expect(s.maHistory?.length ?? 0).toBe(n);
    // dismiss and skip are explicit actions with cooldowns
    const cur = footprintReview(s)!.options[0];
    expect(act(s, { t: "footprintReview", op: "dismiss", key: cur.key })).toBe("Option dismissed.");
    expect(footprintReview(s)?.options.some((o) => o.key === cur.key) ?? false).toBe(false);
    s.day += FOOTPRINT_DISMISS_DAYS;
    expect(footprintReview(s)?.options.some((o) => o.key === cur.key) ?? false).toBe(true);
    expect(act(s, { t: "footprintReview", op: "skip" })).toBe("Footprint reviews hidden for six months.");
    expect(footprintReview(s)).toBeNull();
    s.day += FOOTPRINT_SKIP_DAYS;
    footprintReviewTick(s);
    expect(footprintReview(s)).toBeTruthy();
    void movers;
  });

  it("has a six-month cadence, variants, dismissibility and skill confidence; no finance person means no review", () => {
    const s = setup(283);
    hire(s, "backend", { office: "of-es", salary: 5000 });
    footprintReviewTick(s);
    expect(footprintReview(s)).toBeNull();
    expect(financeAdvisor(s)).toBeNull();
    const weak = cfo(s, 0);
    expect(financeAdvisor(s)?.p.id).toBe(weak.id);
    footprintReviewTick(s);
    let r = footprintReview(s)!;
    expect(r.confidence).toBe("a hunch");
    expect(r.day).toBe(s.day);
    expect(footprintReviewTick(s)).toBeUndefined(); // no duplicate same day
    const first = s.footprintReview!.last!;
    s.day += FOOTPRINT_REVIEW_DAYS - 1;
    footprintReviewTick(s);
    expect(s.footprintReview!.last).toBe(first);
    s.day += 1;
    footprintReviewTick(s);
    expect(s.footprintReview!.last).toBe(first + FOOTPRINT_REVIEW_DAYS);
    const strong = setup(284);
    cfo(strong, 100);
    footprintReviewTick(strong);
    r = footprintReview(strong)!;
    expect(r.confidence).toBe("confident");
    // variants are nested: cautious ⊆ balanced ⊆ aggressive
    const c = footprintOptionsByLevel(r, "conservative");
    const b = footprintOptionsByLevel(r, "balanced");
    const a = footprintOptionsByLevel(r, "aggressive");
    expect(c.length).toBeLessThanOrEqual(b.length);
    expect(b.length).toBeLessThanOrEqual(a.length);
    expect(a.length).toBe(r.options.length);
    // dismiss and skip messages come through the action layer
    expect(footprintReviewAction(strong, "dismiss", r.options[0].key)).toBe("Option dismissed.");
    expect(footprintReviewAction(strong, "skip")).toContain("six months");
  });

  it("does not offer leaving or market moves while a tenant sublet is active", () => {
    const s = setup(285);
    cfo(s, 100);
    s.offices = [
      office("of-hq", "mad", "HQ", { desks: 10, rent: 1000 }),
      office("of-let", "mad", "Sublet office", {
        desks: 8,
        rent: 900,
        sublet: { who: "Tenant", desks: 2, rent: 200, until: s.day + 500, since: s.day - 10 },
      }),
    ];
    s.hq = "of-hq";
    footprintReviewTick(s);
    const r = footprintReview(s);
    expect(r?.options.some((o) => o.officeId === "of-let" && ["list", "leave", "sell", "merge", "market"].includes(o.kind)) ?? false).toBe(
      false,
    );
  });

  it("shows the M&A footprint outcome in the permanent history events", () => {
    const s = setup(286);
    cfo(s, 100);
    const p = hire(s, "fullstack", { salary: 5000 });
    void p;
    s.offices.push(office("of-empty", "mad", "Empty", { desks: 4, rent: 700 }));
    footprintReviewTick(s);
    const r = footprintReview(s)!;
    const opt = r.options.find((o) => o.officeId === "of-empty" && o.kind === "list");
    expect(opt).toBeTruthy();
    act(s, { t: "footprintReview", op: "apply", key: opt!.key });
    const ev = s.maHistory?.find((e) => e.kind === "footprint");
    expect(ev).toBeTruthy();
    expect(ev?.status).toBe("done");
    expect(ev?.optionKind).toBe("list");
    expect(ev?.targetName).toBeTruthy();
  });

  it("acquires an integration review after the next tick when the CFO is hired later", () => {
    const s = setup(287);
    delete s.footprintReview;
    footprintAfterAcquisition(s, "of-kv", "LaterCo");
    expect((s.footprintReview as { afterAcq?: number } | undefined)?.afterAcq).toBe(s.day);
    expect(footprintReview(s)).toBeNull();
    const cfoP = cfo(s, 80);
    footprintReviewTick(s);
    const r = footprintReview(s)!;
    expect(r.advisor.id).toBe(cfoP.id);
    expect(r.integration).toBe(true);
    expect(r.integrationTarget).toBe("LaterCo");
    expect((s.footprintReview as { afterAcq?: number } | undefined)?.afterAcq).toBeUndefined();
  });
});
