// [#315] Office shortage advice: People + CFO flag full offices, recommend buying for the team, and feed the quarter plan.
import { officeAdviceTick, execPick } from "../testPlay";
import { plain } from "../i18n/messages";
import { describe, expect, it } from "vitest";
import { newGame, type GameState, type Person, type RoleId, type Sk } from "./index";
import { registerNow } from "./incorporation";
import { makePerson } from "./hiring";
import { officeShortage } from "./officeAdvice";
import { recommended } from "./planning";
import { proposals, EXEC_PICK_MAX, type Okr } from "./exec";

const SK: Sk = [60, 60, 60, 60];
function setup(seed = 315): GameState {
  const s = newGame(seed, "mad", "DeskCo", 2012);
  s.savings += 2000;
  registerNow(s, "DeskCo", "llc");
  s.cash = 2_000_000;
  s.monthly = Array.from({ length: 3 }, (_, i) => ({
    label: `M${i}`,
    rev: 500_000,
    cost: 300_000,
    books: { rev: {}, exp: {}, fin: 0, capex: 0, days: 30 } as never,
    heads: 5,
    cash: s.cash,
    savings: 0,
    mrr: 400_000,
    debt: 0,
    day: s.day,
  }));
  s.offices = [
    {
      id: "tiny",
      city: "mad",
      kind: "office",
      name: "Tiny office",
      m2: 20,
      desks: 1,
      cond: 70,
      own: false,
      rent: 500,
      value: 0,
      deposit: 0,
      since: 0,
      loan: null,
    },
  ];
  s.hq = "tiny";
  const p = makePerson(s, { name: "Ana Employee", cc: "ES", sk: SK, techs: ["PHP"], trait: "Calm" }, "backend", 3000);
  Object.assign(p, { mode: "onsite", office: "tiny" });
  s.people.push(p);
  s.people.find((x) => x.founder)!.office = "tiny";
  s.officeMarket = [
    {
      id: "buy-1",
      city: "mad",
      kind: "office",
      area: "Chamberí",
      name: "80 m² office, Chamberí",
      m2: 80,
      desks: 8,
      cond: 80,
      rent: 1600,
      price: 180_000,
      expires: s.day + 30,
    },
  ];
  return s;
}
function hire(s: GameState, role: RoleId, extra: Partial<Person> = {}, name = `P${s.people.length}`) {
  const p = makePerson(s, { name, cc: "ES", sk: SK, techs: ["PHP"], trait: "Calm" }, role, 4000);
  Object.assign(p, { hired: s.day - 100, ...extra });
  s.people.push(p);
  return p;
}

describe("[#315] office shortage advice", () => {
  it("flags a full office, names People and Finance, and recommends a real office to buy for the team", () => {
    const s = setup();
    const peopleLead = hire(s, "recruiter", { track: "mgr", level: 7, lead: 90 }, "People Lead");
    const cfo = hire(s, "accountant", { track: "mgr", level: 7, lead: 90 }, "Cfo Lead");
    const a = officeShortage(s);
    expect(a.short).toBe(true);
    expect(a.free).toBe(0);
    expect(a.peopleLead?.id).toBe(peopleLead.id);
    expect(a.cfo?.id).toBe(cfo.id);
    expect(a.candidates[0]?.listing.id).toBe("buy-1");
    expect(a.candidates[0]?.upfront).toBeGreaterThan(0);
  });

  it("sends an office-space mail with a 90-day cooldown and resets when the shortage clears", () => {
    const s = setup(316);
    hire(s, "recruiter", { track: "mgr", level: 7, lead: 90 }, "People Lead");
    hire(s, "accountant", { track: "mgr", level: 7, lead: 90 }, "Finance Lead");
    officeAdviceTick(s);
    const mail = s.feed.find((f) => f.title === "Office space is running short")!;
    expect(mail).toBeTruthy();
    expect(mail.mail).toBe(true);
    expect(mail.from).toContain("People (Head of People)");
    expect(mail.from).toContain("Finance (CFO)");
    expect(mail.from).toContain("CFO");
    expect(mail.text).toContain("not as an investment");
    expect(mail.text).toContain("80 m² office");
    officeAdviceTick(s);
    expect(s.feed.filter((f) => f.title === "Office space is running short")).toHaveLength(1);
    s.day += 91;
    officeAdviceTick(s);
    expect(s.feed.filter((f) => f.title === "Office space is running short")).toHaveLength(2);
    s.offices[0].desks = 20;
    officeAdviceTick(s);
    expect(s.officeAdviceAt).toBeUndefined();
  });

  it("adds a Head of People quarter-plan proposal to make room for the team", () => {
    const s = setup(317);
    hire(s, "recruiter", { track: "mgr", level: 7, lead: 90 }, "People Lead");
    const props = proposals(s);
    const o = props.find((x) => x.kind === "desks" && x.seat === "Head of People");
    expect(o).toBeTruthy();
    expect(plain(o!.title)).toContain("more desks");
    expect(o!.steps?.some((st) => st.key === "buyoffice:buy-1")).toBe(true);
  });

  it("allows up to five quarter-plan goals, without forcing five", () => {
    expect(EXEC_PICK_MAX).toBe(5);
    const s = setup(318);
    s.exec = {
      q: "2012 Q1",
      day: s.day,
      props: Array.from({ length: 6 }, (_, i) => ({
        id: `x${i}`,
        who: "p",
        seat: i === 0 ? "CEO" : "CFO",
        title: `Goal ${i}`,
        why: "",
        kind: "rev",
        base: 0,
        target: i + 1,
        dir: 1,
      })) as Okr[],
      picked: [],
      held: false,
      hist: [],
    };
    expect(recommended(s, s.exec.props)).toHaveLength(1); // [#352] six copies of one goal are worth one place
    expect(
      execPick(
        s,
        s.exec.props.map((o) => o.id),
      ),
    ).toBe("");
    expect(s.exec.picked).toHaveLength(5);
  });
});
