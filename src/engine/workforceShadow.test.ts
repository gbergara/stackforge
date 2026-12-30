// [#321] Stage 3 Phase 1 shadow check: no drift between GameState people and the columnar Workforce mapping.
import { tick } from "../testPlay";
import { describe, expect, it } from "vitest";
import { fixture } from "../../scripts/perfFixture";

import { serialize, deserialize } from "./state";
import { shadowWorkforceCheck, ShadowWorkforceMonitor } from "./workforceShadow";

describe("[#321] workforce shadow parity", () => {
  it("matches every mapped field and bucket across fixture days and save reloads", () => {
    const s = fixture(120);
    for (const encoding of ["float64", "float32", "byte"] as const) {
      expect(shadowWorkforceCheck(s, encoding)).toEqual([]);
      tick(s);
      expect(shadowWorkforceCheck(s, encoding)).toEqual([]);
      const loaded = deserialize(serialize(s));
      expect(shadowWorkforceCheck(loaded, encoding)).toEqual([]);
    }
  });

  it("handles office absence, contractors, EOR, notice/leave and exact family skills", () => {
    const s = fixture(40);
    const staff = s.people.filter((p) => !p.founder);
    delete s.people[0].office;
    staff[0].notice = s.day + 3;
    staff[1].service = s.day;
    staff[2].eng = "contractor";
    staff[3].eng = "eor";
    staff[3].cc = "FR";
    staff[3].eor = "Provider";
    staff[4].sk = [12.123456789, 33.25, 55.5, 77.75];
    const monitor = new ShadowWorkforceMonitor("float64");
    expect(monitor.check(s)).toEqual([]);
    expect(monitor.checks).toBe(1);
    expect(monitor.checkedRows).toBe(s.people.length);
    expect(monitor.errorCount).toBe(0);
    expect(monitor.summary()).toContain("errors 0");
    expect(shadowWorkforceCheck(s, "byte")).toEqual([]);
    expect(shadowWorkforceCheck(s, "float32")).toEqual([]);
  });
});
