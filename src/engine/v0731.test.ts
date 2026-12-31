// Findings from the v0.73.1 stability run: a full office after a move (#211) and people leaving without cleanup (#212).
import { act } from "../testPlay";
import { describe, expect, it } from "vitest";
import { newGame } from "./index";
import { afterMove } from "./homes";
import { replaceCeo } from "./board";
import { desksUsed, officeCap } from "./offices";

const office = (id: string, city: string, desks: number) =>
  ({ id, city, kind: "cowork", name: id, m2: desks * 10, desks, cond: 70, own: false, rent: 100, value: 0, deposit: 0, since: 0 }) as never;

describe("#211 moving home next to a full office", () => {
  it("you work from home instead of taking a desk nobody has", () => {
    const s = newGame(5, "mad");
    act(s, { t: "register", name: "Testco", form: "sole" } as never);
    s.offices = [office("big", "mad", 10), office("tiny", "bcn", 1)];
    const me = s.people.find((p) => p.founder)!;
    me.office = "big";
    me.mode = undefined;
    const other = { ...me, id: "other", founder: false, office: "tiny", mode: undefined, mentor: undefined };
    s.people.push(other as never);
    s.home = { ...s.home, city: "bcn" };
    afterMove(s);
    const tiny = s.offices.find((o) => o.id === "tiny")!;
    expect(me.mode).toBe("remote");
    expect(desksUsed(s, tiny)).toBeLessThanOrEqual(officeCap(s, tiny));
  });
  it("a home found without a listing is in the city you live in, not the game's default", () => {
    const s = newGame(5, "mad");
    s.age0 = 30;
    s.savings = 50000;
    s.home = { id: "flat", own: false, value: 0, since: 0, loan: null, city: "mad" } as never;
    act(s, { t: "moveHome", id: "studio", buy: false } as never);
    expect(s.home.id).toBe("studio");
    expect(s.home.city).toBe("mad");
  });
});

describe("#212 whoever leaves takes no references with them", () => {
  it("a CEO the board replaces leaves no mentee pointing at them and no team holding them", () => {
    const s = newGame(5, "mad");
    act(s, { t: "register", name: "Testco", form: "llc" } as never);
    const me = s.people.find((p) => p.founder)!;
    const ceo = { ...me, id: "oldceo", founder: false, role: "ceo", mentor: undefined };
    const mentee = { ...me, id: "mentee", founder: false, role: "backend", mentor: "oldceo" };
    s.people.push(ceo as never, mentee as never);
    s.teams[0].members.push("oldceo", "mentee");
    s.board = { conf: 20, seats: [], hist: [], since: 0 } as never;
    replaceCeo(s, { yes: 1, no: 3 });
    expect(s.people.some((p) => p.id === "oldceo")).toBe(false);
    expect(s.people.find((p) => p.id === "mentee")!.mentor).toBeUndefined();
    expect(s.teams.some((t) => t.members.includes("oldceo"))).toBe(false);
  });
});
