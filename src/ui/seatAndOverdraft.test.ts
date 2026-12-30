// Stability run on 0.72.2: the CTO seat named the Head of Quality while a titled CTO existed; a CISO with no staff
// was "Leading security (0 people)"; the bank card showed the overdraft's rate but not its limit.
import { act } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { seatHolder } from "../engine/exec";
import { activity, activityLabel } from "../engine/activity";
import { odLimit } from "../engine/life";
import { fmt$ } from "../engine/core";
import type { Person } from "../engine/types";
import { BankProducts } from "./bankAccount";

const company = () => {
  const s = newGame(1, "mad");
  s.age0 = 30;
  act(s, { t: "register", name: "Testco", form: "sole" });
  return s;
};
const head = (s: ReturnType<typeof company>, id: string, role: string) =>
  ({ ...s.people[0], id, founder: false, role, track: "mgr", level: 7, levelSince: 0, name: `Person ${id}` }) as unknown as Person;

describe("stability run on 0.72.2", () => {
  it("the CTO seat goes to the CTO, not to the Head of Quality listed first", () => {
    const s = company();
    s.people.push(head(s, "qa1", "qa"), head(s, "cto", "backend"));
    expect(seatHolder(s, "eng").who?.id).toBe("cto");
    // with no titled CTO, the Head of Quality stands in
    s.people = s.people.filter((p) => p.id !== "cto");
    expect(seatHolder(s, "eng").who?.id).toBe("qa1");
  });
  it("a department head with nobody in the department runs it for the whole company", () => {
    const a = { target: { kind: "lead" }, share: 1, ...activity({ kind: "department", department: "security", count: 0 }) } as never;
    expect(activityLabel(a)).toBe("Running security for the whole company");
  });
  it("the bank card shows how far the overdraft goes", () => {
    const s = company();
    const html = renderToStaticMarkup(createElement(BankProducts, { s }));
    expect(html).toContain(`overdraft up to ${fmt$(odLimit(s))}`);
  });
});
