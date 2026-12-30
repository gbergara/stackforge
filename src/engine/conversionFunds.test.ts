import { act } from "../testPlay";
import { expect, it } from "vitest";
import { newGame } from "./index";
import { incSteps, incTotal, registrationFunds } from "./incorporation";

it("requires company funds for the full conversion fee before starting paperwork", () => {
  const s = newGame(7, "bcn");
  s.age0 = 30; // an adult founder (#30)
  expect(registrationFunds(s)).toBe(s.savings);
  act(s, { t: "register", name: "Testco", form: "sole" });
  expect(s.company?.form).toBe("sole");
  const steps = incSteps(s, "llc"),
    { fee } = incTotal(steps);
  const convert = () => act(s, { t: "register", name: "Testco", form: "llc" });
  expect(s.savings).toBeGreaterThan(fee);
  for (const cash of [0, fee - 1]) {
    if (cash) act(s, { t: "invest", amt: cash });
    const before = structuredClone(s);
    expect(registrationFunds(s)).toBe(cash);
    expect(convert()).toContain("You need");
    expect(s).toEqual(before);
    expect(s.incorp).toBeFalsy();
  }
  act(s, { t: "invest", amt: 1 });
  const savings = s.savings;
  expect(registrationFunds(s)).toBe(fee);
  convert();
  expect(s.incorp?.conv).toBe(true);
  expect(s.cash).toBe(fee - steps[0].fee);
  expect(s.savings).toBe(savings);
});
