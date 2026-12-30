// [#222] The all-hands report says when we took or gave up an office and registered a subsidiary.
import { act } from "../testPlay";
import { describe, expect, it } from "vitest";
import { newGame } from "./index";
import { propHistTick } from "./prophist";
import { registerNow } from "./incorporation";
import { highlights, quarterReport, quarters } from "./allhands";

describe("[#222] offices and subsidiaries in the all-hands", () => {
  it("a coworking space taken and a subsidiary registered this quarter are in its report and headlines", () => {
    const s = newGame(3, "mad");
    s.age0 = 30;
    s.savings += 5000;
    registerNow(s, "Testco", "llc");
    s.cash = 500000;
    act(s, { t: "bank" } as never);
    s.day += 40;
    act(s, { t: "cowork" } as never);
    propHistTick(s);
    s.entities = [...(s.entities ?? []), { cc: "PT", kind: "sub", opened: s.day - 20, ready: s.day }];
    const r = quarterReport(s, quarters(s)[0]);
    expect(r.places?.map((p) => p.what)).toEqual(expect.arrayContaining(["cowork", "entity"]));
    const h = highlights(s, r).join(" ");
    expect(h).toContain("We took coworking desks at");
    expect(h).toContain("We registered a subsidiary in Portugal");
    // and giving it up shows too
    s.offices = [];
    s.day += 1;
    propHistTick(s);
    const r2 = quarterReport(s, quarters(s)[0]);
    expect(r2.places?.some((p) => p.what === "closed")).toBe(true);
  });
});
