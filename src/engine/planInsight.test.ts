// [#386] The reminder of the plan's steps that need you lists them; steps are messages, not texts, since they translate.
import { expect, it } from "vitest";
import { newGame } from "./index";
import { insights } from "./insights";
import { feedMsg } from "../i18n/messages";

it("names the steps of the plan that need you", () => {
  const s = newGame(3);
  const step = { key: "x:1", l: feedMsg("Hire engineers for it: {{n}}", { n: 3 }) };
  s.exec = { held: true, picked: ["g"], props: [{ id: "g", steps: [step] }] } as never;
  const plan = insights(s).find((i) => i.title === "1 step of the quarter's plan needs you");
  expect(plan?.text).toBe("Hire engineers for it: 3");
});
