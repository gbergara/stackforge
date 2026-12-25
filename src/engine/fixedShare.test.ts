// [#220] With fixed percentages, the share you give client work survives from one client to the next.
import { describe, expect, it } from "vitest";
import { act, newGame } from "./index";
import { makeOffer } from "./contracts";
import { releaseContract } from "./work";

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
