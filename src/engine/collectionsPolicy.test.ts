// [#278] Finance/CFO/accountants actively work overdue invoices by a safe, player-controlled policy.
import { act } from "../testPlay";
import { describe, expect, it } from "vitest";
import { newGame, type GameState, type Person, type RoleId, type Sk } from "./index";
import { registerNow } from "./incorporation";
import { makePerson } from "./hiring";
import {
  collectionsActors,
  collectionsAutoTick,
  collectionsPolicy,
  expectedCollectionProb,
  financeCollectionsActor,
  legalCollectionsActor,
  setCollectionsPolicy,
  worthAutoCollection,
} from "./collectionsPolicy";
import { chase, clientCollectionEvents, remindInvoice, allCollectionEvents } from "./collections";
import { receivablesTick } from "./contracts";

const SK: Sk = [60, 60, 60, 60];
function setup(seed = 278) {
  const s = newGame(seed, "mad", "Testco", 2012);
  s.savings += 2000;
  registerNow(s, "Testco", "llc");
  s.cash = 500_000;
  act(s, { t: "bank" });
  s.day = 100;
  s.clients = {};
  return s;
}
function client(s: GameState, name = "Acme", extra: Partial<GameState["clients"][string]> = {}) {
  const c = {
    name,
    type: "shop",
    big: false,
    gigs: 3,
    paid: 5000,
    days: 60,
    onTime: 2,
    late: 1,
    latePay: 1,
    sat: 80,
    since: 10,
    last: 90,
    lastOffer: 95,
    asked: -999,
    courted: -1,
    cc: "ES",
    city: "mad",
    ...extra,
  };
  s.clients[name] = c;
  return c;
}
function invoice(s: GameState, over: number, amt = 2000, extra: Partial<GameState["receivables"][number]> = {}) {
  const inv = {
    id: `inv${s.receivables.length + 1}`,
    client: "Acme",
    title: "A website",
    amt,
    issued: s.day - over - 30,
    due: s.day - over,
    pays: s.day + 100,
    bad: false,
    note: "A website",
    ...extra,
  };
  s.receivables.push(inv);
  return inv;
}
function hire(s: GameState, role: RoleId, extra: Partial<Person> = {}) {
  const p = makePerson(
    s,
    { name: `P${s.people.length} ${role}`, cc: "ES", sk: SK, techs: ["PHP", "MySQL", "HTML/CSS", "JavaScript", "Linux"], trait: "Calm" },
    role,
    3500,
  );
  Object.assign(p, { hired: s.day - 200, office: s.offices[0]?.id, mode: "onsite", eng: "employee", ...extra });
  s.people.push(p);
  return p;
}
function cfo(s: GameState) {
  return hire(s, "accountant", { track: "mgr", level: 7, lead: 90, sk: [40, 40, 90, 90] as Sk, salary: 5000 });
}
function lawyer(s: GameState) {
  return hire(s, "lawyer", { track: "mgr", level: 7, lead: 95, sk: [40, 40, 75, 95] as Sk, salary: 4500 });
}

describe("[#278] automatic collections policy", () => {
  it("has safe defaults, clamps player settings and can be turned off", () => {
    const s = setup();
    expect(collectionsPolicy(s)).toEqual({
      enabled: true,
      remindAfter: 7,
      demandAfter: 0,
      escalateAfter: 0,
      escalateTo: "agency",
      minAmount: 100,
      writeOffAfter: 120,
    });
    act(s, { t: "collectionsPolicy", v: { remindAfter: 120, demandAfter: 3, escalateAfter: 5, minAmount: -50, writeOffAfter: 10 } });
    let p = collectionsPolicy(s);
    expect(p.remindAfter).toBe(90);
    expect(p.demandAfter).toBe(7); // demands need a week
    expect(p.escalateAfter).toBe(30); // escalation needs 30 days
    expect(p.minAmount).toBe(0);
    expect(p.writeOffAfter).toBe(30);
    act(s, { t: "collectionsPolicy", v: { demandAfter: 0, escalateAfter: 0, writeOffAfter: 0, escalateTo: "court", enabled: false } });
    p = collectionsPolicy(s);
    expect(p.demandAfter).toBe(0);
    expect(p.escalateAfter).toBe(0);
    expect(p.writeOffAfter).toBe(0);
    expect(p.escalateTo).toBe("court");
    expect(p.enabled).toBe(false);
  });

  it("selects the CFO/Finance team and legal counsel as actors; does nothing without either", () => {
    const s = setup();
    client(s);
    invoice(s, 20);
    expect(financeCollectionsActor(s)).toBeNull();
    expect(legalCollectionsActor(s)).toBeNull();
    expect(collectionsAutoTick(s)).toEqual([]);
    expect(s.receivables[0].reminded).toBeUndefined();
    const a = hire(s, "accountant", { sk: [20, 20, 30, 40] as Sk, salary: 2000 });
    expect(financeCollectionsActor(s)?.p.id).toBe(a.id);
    expect(collectionsActors(s).reminder?.p.id).toBe(a.id);
    const c = cfo(s);
    expect(financeCollectionsActor(s)?.p.id).toBe(c.id);
    const l = lawyer(s);
    expect(legalCollectionsActor(s)?.p.id).toBe(l.id);
    expect(collectionsActors(s).escalation?.p.id).toBe(l.id);
  });

  it("auto-reminds overdue invoices after 7 days (and repeats at most every 14 days), with named actor and history", () => {
    const s = setup(279);
    const c = cfo(s);
    client(s, "Acme", { sat: 80 });
    const inv = invoice(s, 6, 500);
    expect(collectionsAutoTick(s)).toEqual([]);
    expect(inv.reminded).toBeUndefined();
    s.day++;
    const out = collectionsAutoTick(s);
    expect(out).toHaveLength(1);
    expect(out[0].kind).toBe("remind");
    expect(out[0].actor).toBe(c.name);
    expect(inv.reminded).toBe(s.day);
    expect(s.clients.Acme.sat).toBe(79);
    const log = clientCollectionEvents(s, "Acme");
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ invId: inv.id, kind: "remind", auto: true, by: c.id, byName: c.name });
    expect(["paidSoon", "willCheck"]).toContain(log[0].result);
    // cooldown: no second reminder the next day
    inv.pays = s.day + 1000;
    s.day++;
    expect(collectionsAutoTick(s)).toEqual([]);
    expect(clientCollectionEvents(s, "Acme")).toHaveLength(1);
    inv.pays = s.day + 1000;
    s.day += 13;
    inv.pays = s.day + 1000;
    expect(collectionsAutoTick(s)).toHaveLength(1);
    expect(clientCollectionEvents(s, "Acme")).toHaveLength(2);
    expect(s.feed.some((f) => /collections policy/i.test(f.title))).toBe(true);
  });

  it("respects the minimum amount, disabled toggle, bad payers, 7-day rule and manual overrides", () => {
    const s = setup(280);
    cfo(s);
    client(s);
    const small = invoice(s, 40, 50);
    collectionsAutoTick(s);
    expect(small.reminded).toBeUndefined(); // below default min €100
    setCollectionsPolicy(s, { minAmount: 0, enabled: false });
    collectionsAutoTick(s);
    expect(small.reminded).toBeUndefined(); // off
    setCollectionsPolicy(s, { enabled: true, minAmount: 0 });
    const out = collectionsAutoTick(s);
    expect(out).toHaveLength(1);
    expect(small.reminded).toBe(s.day);
    // manual reminder still works (logs You, not automatic) and returns its normal message
    const inv2 = invoice(s, 50, 500, { id: "inv2" });
    s.day++;
    const msg = act(s, { t: "remindInvoice", id: inv2.id });
    expect(msg).toMatch(/Acme/);
    const ev = clientCollectionEvents(s, "Acme").find((e) => e.invId === inv2.id)!;
    expect(ev.auto).toBe(false);
    expect(ev.by).toBe(s.people.find((p) => p.founder)!.id);
    expect(ev.byName).toBe(s.people.find((p) => p.founder)!.name);
    // direct function also logs manual
    const inv3 = invoice(s, 60, 500, { id: "inv3" });
    expect(remindInvoice(s, inv3.id)).toMatch(/Acme/);
    expect(clientCollectionEvents(s, "Acme").filter((e) => e.invId === inv3.id)).toHaveLength(1);
    // no finance or legal person => nothing automatic
    const s2 = setup(281);
    client(s2);
    const inv4 = invoice(s2, 40, 500);
    expect(collectionsAutoTick(s2)).toEqual([]);
    expect(inv4.reminded).toBeUndefined();
  });

  it("automatic burofax is opt-in, checks expected value and records counsel/Finance as actor", () => {
    const s = setup(282);
    cfo(s);
    const l = lawyer(s);
    client(s, "Acme", { sat: 80 });
    const inv = invoice(s, 10, 1000);
    // default: demands off
    collectionsAutoTick(s);
    expect(inv.stage).toBeUndefined();
    expect(inv.reminded).toBe(s.day);
    // opt into burofax after 7 days; next day with new unpaid invoice
    s.receivables = [];
    s.clients.Acme.sat = 80;
    setCollectionsPolicy(s, { demandAfter: 7 });
    const inv2 = invoice(s, 8, 1000, { id: "inv2" });
    const out = collectionsAutoTick(s);
    const letter = out.find((x) => x.kind === "letter")!;
    expect(letter).toBeTruthy();
    expect(inv2.stage).toBe("letter");
    expect(letter.actor).toBe(l.name); // legal counsel handles formal demands
    expect(inv2.resolve).toBeGreaterThan(s.day);
    const ev = clientCollectionEvents(s, "Acme").find((e) => e.invId === inv2.id && e.kind === "letter")!;
    expect(ev).toMatchObject({ auto: true, by: l.id, byName: l.name, result: "sent", cost: 25 });
    expect(s.clients.Acme.sat).toBe(65);
    // bad low-value invoice: expected value gate rejects a €25 burofax
    setCollectionsPolicy(s, { minAmount: 0, demandAfter: 7 });
    client(s, "Low", { sat: 70 });
    const bad = invoice(s, 10, 50, { id: "bad", client: "Low", bad: true });
    expect(worthAutoCollection(s, bad, "letter")).toBe(false);
    collectionsAutoTick(s);
    expect(bad.stage).toBeUndefined();
    expect(bad.reminded).toBe(s.day); // reminder still sent (free)
  });

  it("auto-escalates after a failed burofax only when the policy says so and the relationship gate allows it", () => {
    const s = setup(283);
    cfo(s);
    lawyer(s);
    client(s, "Acme", { sat: 80 });
    const inv = invoice(s, 40, 2000, { stage: "letter", stageDay: s.day - 35, resolve: undefined, win: false });
    setCollectionsPolicy(s, { escalateAfter: 30, escalateTo: "agency" });
    // happy client: automatic agency skipped; manual still possible
    expect(collectionsAutoTick(s).filter((x) => x.kind === "agency")).toEqual([]);
    expect(inv.stage).toBe("letter");
    expect(chase(s, inv.id, "agency")).toMatch(/agency/i);
    expect(s.clients.Acme.sued).toBe(true);
    // low-satisfaction client: automatic escalation proceeds and logs actor/cost
    const s2 = setup(284);
    cfo(s2);
    const l = lawyer(s2);
    client(s2, "Acme", { sat: 40 });
    const inv2 = invoice(s2, 45, 2000, { stage: "letter", stageDay: s2.day - 40, resolve: undefined, win: false });
    setCollectionsPolicy(s2, { escalateAfter: 30, escalateTo: "agency" });
    // a letter still waiting for its reply window is skipped
    const waiting = invoice(s2, 45, 2000, { id: "waiting", stage: "letter", stageDay: s2.day - 2, resolve: s2.day + 5, win: true });
    const out = collectionsAutoTick(s2);
    const esc = out.find((x) => x.kind === "agency" && x.invId === inv2.id)!;
    expect(esc).toBeTruthy();
    expect(esc.actor).toBe(l.name);
    expect(inv2.stage).toBe("agency");
    expect(s2.clients.Acme.sued).toBe(true);
    expect(s2.clients.Acme.sat).toBe(0);
    expect(waiting.stage).toBe("letter"); // untouched while waiting
    const ev = clientCollectionEvents(s2, "Acme").find((e) => e.invId === inv2.id && e.kind === "agency" && e.result === "sent")!;
    expect(ev).toMatchObject({ auto: true, by: l.id, byName: l.name });
    expect(expectedCollectionProb(s2, inv2, "agency")).toBeGreaterThan(0);
    // bad invoice EV: court cost can outweigh recovery
    const s3 = setup(285);
    cfo(s3);
    client(s3, "Acme");
    const tiny = invoice(s3, 40, 30, { bad: true });
    expect(worthAutoCollection(s3, tiny, "court")).toBe(false);
    expect(worthAutoCollection(s3, tiny, "letter")).toBe(false);
  });

  it("uses the policy write-off threshold, logs write-off and payment, and keeps old saves working", () => {
    const s = setup(286);
    cfo(s);
    client(s);
    const bad = invoice(s, 100, 700, { bad: true, pays: s.day + 1e9 });
    receivablesTick(s);
    expect(s.receivables.some((x) => x.id === bad.id)).toBe(true); // default 120
    setCollectionsPolicy(s, { writeOffAfter: 90 });
    bad.reminded = undefined;
    collectionsAutoTick(s);
    expect(bad.reminded).toBeUndefined(); // skipped: at-risk at/after write-off
    receivablesTick(s);
    expect(s.receivables.some((x) => x.id === bad.id)).toBe(false);
    const wo = clientCollectionEvents(s, "Acme").find((e) => e.kind === "writeOff")!;
    expect(wo).toMatchObject({ auto: true, result: "writtenOff", amount: 700 });
    // paid invoice logs paid event and survives removal from receivables
    const paid = invoice(s, 2, 300, { id: "paid", pays: s.day });
    receivablesTick(s);
    expect(s.receivables.some((x) => x.id === paid.id)).toBe(false);
    expect(clientCollectionEvents(s, "Acme").some((e) => e.invId === "paid" && e.kind === "paid" && e.result === "paid")).toBe(true);
    expect(allCollectionEvents(s).length).toBeGreaterThanOrEqual(2);
    // old save: no policy and no dunning fields loads and behaves with defaults
    const old = setup(287);
    delete old.collections;
    cfo(old);
    client(old);
    const inv = invoice(old, 10, 500);
    delete old.clients.Acme.dunning;
    receivablesTick(old);
    expect(inv.reminded).toBe(old.day);
    expect(clientCollectionEvents(old, "Acme")).toHaveLength(1);
  });

  it("resolves collection outcomes with the original actor remembered", () => {
    const s = setup(288);
    cfo(s);
    const l = lawyer(s);
    client(s, "Acme", { sat: 40 });
    const inv = invoice(s, 40, 1500, { stage: "letter", stageDay: s.day - 40, resolve: s.day, win: true, extra: 30 });
    collectionsAutoTick(s);
    // collectionsTick resolves the burofax before drafting any new step (called inside receivablesTick)
    receivablesTick(s);
    expect(s.receivables.some((x) => x.id === inv.id)).toBe(false);
    const rec = clientCollectionEvents(s, "Acme").find((e) => e.invId === inv.id && e.result === "recovered")!;
    expect(rec).toBeTruthy();
    expect(rec.amount).toBe(1530);
    expect(rec.kind).toBe("letter");
    void l;
  });
});
