// [#220] With fixed percentages, the share you give client work survives from one client to the next.
import { act } from "../testPlay";
import { describe, expect, it } from "vitest";
import { newGame } from "./index";
import { makeOffer } from "./contracts";
import { addProductAlloc, releaseContract } from "./work";
import type { Allocation } from "./types";

const shareOf = (t: { alloc: { target: { kind: string }; share: number }[] }, kind: string) =>
  t.alloc.filter((a) => a.target.kind === kind).reduce((x, a) => x + a.share, 0);

describe("[#220] a fixed split for client work", () => {
  it("90% on client work stays 90% for the next client, instead of 50/50", () => {
    const s = newGame(1, "mad");
    s.age0 = 30;
    act(s, { t: "register", name: "Testco", form: "sole" } as never);
    s.people[0].gear.pc = "pb486"; // a computer to work on
    const t = s.teams[0];
    act(s, { t: "teamDuties", team: t.id, duties: ["clients"] } as never);
    act(s, { t: "teamMode", team: t.id, manual: true } as never);
    const take = () => {
      const o = makeOffer(s, "gig")!;
      o.need = 0;
      s.offers.push(o);
      const r = act(s, { t: "takeOffer", id: o.id, team: t.id, share: 1 } as never);
      if (!/signed/.test(r)) throw new Error(r);
      return s.contracts.at(-1)!;
    };
    const c1 = take();
    expect(shareOf(t, "contract")).toBeCloseTo(0.5, 2); // the old default the first time: no setting yet
    // you set 90% client work, 10% new business
    act(s, {
      t: "setAlloc",
      team: t.id,
      alloc: [
        { target: { kind: "bizdev" }, share: 0.1 },
        { target: { kind: "contract", id: c1.id }, share: 0.9 },
      ],
    } as never);
    // the job ends, a new client comes in
    s.contracts = s.contracts.filter((c) => c !== c1);
    releaseContract(s, c1.id);
    take();
    expect(shareOf(t, "contract")).toBeCloseTo(0.9, 2);
    expect(shareOf(t, "bizdev")).toBeCloseTo(0.1, 2);
    // a second client while the first is running: the two share the 90%
    take();
    expect(shareOf(t, "contract")).toBeCloseTo(0.9, 2);
  });
});

describe("[#220] one share for client work as a whole", () => {
  it("the Client work slider rescales every running job together, and sets the next one's share", () => {
    const s = newGame(1, "mad");
    act(s, { t: "register", name: "Testco", form: "sole" } as never);
    const t = s.teams[0];
    act(s, { t: "teamDuties", team: t.id, duties: ["clients"] } as never);
    act(s, { t: "teamMode", team: t.id, manual: true } as never);
    act(s, { t: "teamJobShare", team: t.id, v: 0.8 } as never);
    expect(t.jobShare).toBe(0.8);
    t.alloc = [
      { target: { kind: "bizdev" }, share: 0.5 },
      { target: { kind: "contract", id: "a" }, share: 0.25 },
      { target: { kind: "contract", id: "b" }, share: 0.25 },
    ] as never;
    act(s, { t: "teamJobShare", team: t.id, v: 0.9 } as never);
    expect(shareOf(t, "contract")).toBeCloseTo(0.9, 5);
    expect(shareOf(t, "bizdev")).toBeCloseTo(0.1, 5);
    expect(t.alloc[1].share).toBeCloseTo(0.45, 5); // the two jobs keep their split between them
    // [#348] with only client jobs, there is nothing to reserve: the team's shares stay at 100%
    t.alloc = [
      { target: { kind: "contract", id: "a" }, share: 0.4 },
      { target: { kind: "contract", id: "b" }, share: 0.6 },
    ] as never;
    act(s, { t: "teamJobShare", team: t.id, v: 0.3 } as never);
    expect(shareOf(t, "contract")).toBeCloseTo(1, 5);
    expect(t.alloc[0].share).toBeCloseTo(0.4, 5);
  });
  it("[#348] adding product work to a partial or all-zero split still adds up to 100%", () => {
    const zero: { alloc: Allocation[] } = { alloc: [{ target: { kind: "bizdev" }, share: 0 }] };
    addProductAlloc(zero, { kind: "product", id: "p1" });
    expect(zero.alloc.reduce((a, x) => a + x.share, 0)).toBeCloseTo(1, 5);
    expect(zero.alloc.find((a) => a.target.kind === "product")!.share).toBeCloseTo(1, 5);
    const part: { alloc: Allocation[] } = {
      alloc: [
        { target: { kind: "bizdev" }, share: 0.34 },
        { target: { kind: "product", id: "p1" }, share: 0.66 },
      ],
    };
    addProductAlloc(part, { kind: "product", id: "p2" });
    expect(part.alloc.reduce((a, x) => a + x.share, 0)).toBeCloseTo(1, 5);
    expect(part.alloc.find((a) => a.target.kind === "bizdev")!.share).toBeCloseTo(0.34 * (2 / 3), 5);
    expect(part.alloc.find((a) => a.target.kind === "product" && a.target.id === "p2")!.share).toBeCloseTo(1 / 3, 5);
  });
});
