import { act, tick } from "../testPlay";
import { expect, it } from "vitest";
import { deserialize, newGame, serialize } from "./index";
import { firstSteps } from "./guide";
import { usedPCs } from "./gear";
import { registerNow } from "./incorporation";

it("advances on purchase and actual learning, not on opening a screen", () => {
  const s = newGame(7);
  expect(firstSteps(s).next).toMatchObject({ id: "computer", screen: "life", tab: "gear" });
  act(s, { t: "buyUsed", id: "unavailable" });
  expect(firstSteps(s).completed).toBe(0);
  act(s, { t: "buyUsed", id: usedPCs(s)[0].g.id });
  expect(firstSteps(s).next?.id).toBe("learn");
  for (let i = 0; i < 90 && firstSteps(s).next?.id === "learn"; i++) tick(s);
  expect(firstSteps(s).next).toMatchObject({ id: "gig", screen: "work", tab: "offers" });
  s.gigsDone = 1;
  expect(firstSteps(s).next?.id).toBe("register");
  registerNow(s, "Demo", "llc");
  expect(firstSteps(s).next?.id).toBe("product");
  act(s, {
    t: "newProduct",
    name: "Ledger",
    cat: "saas",
    model: "sub",
    features: ["Invoicing"],
    team: "t0",
    stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
  });
  s.bank = false;
  expect(firstSteps(s).next).toMatchObject({ id: "hire", screen: "company", tab: "paper" });
  s.bank = true;
  expect(firstSteps(s).next).toMatchObject({ id: "hire", screen: "team", tab: "hiring" });
  s.people.push({ ...s.people[0], founder: false, id: "staff" });
  expect(firstSteps(s)).toMatchObject({ completed: 6, next: undefined });
});

it("resumes a hidden guide on an older save without counting skips as achievements", () => {
  const s = newGame(11);
  delete s.guide;
  const before = s.savings;
  act(s, { t: "guide", op: "skip", goal: "computer" });
  act(s, { t: "guide", op: "hide" });
  const loaded = deserialize(serialize(s));
  expect(firstSteps(loaded)).toMatchObject({ hidden: true, completed: 0, next: { id: "learn" } });
  act(loaded, { t: "guide", op: "resume" });
  act(loaded, { t: "guide", op: "reset" });
  expect(firstSteps(loaded)).toMatchObject({ hidden: false, completed: 0, next: { id: "computer" } });
  expect(loaded.savings).toBe(before);
});
