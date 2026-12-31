// [#386] The reminder of the plan's steps that need you lists them; steps are messages, not texts, since they translate.
import { newGame } from "../testPlay";
import { expect, it } from "vitest";
import { insights } from "./insights";
import { feedMsg } from "../i18n/messages";

it("names the steps of the plan that need you", () => {
  const s = newGame(3);
  const step = { id: "s1", key: "x:1", why: "", l: feedMsg("Hire engineers for it: {{n}}", { n: 3 }) };
  const goal = { id: "g", who: "", seat: "", title: "", why: "", kind: "profit", base: 0, target: 1, dir: 1, steps: [step] };
  s.exec = { q: "1996 Q1", day: 0, held: true, picked: ["g"], props: [goal], hist: [] } as never;
  const plan = insights(s).find((i) => i.title === "1 step of the quarter's plan needs you");
  expect(plan?.text).toBe("Hire engineers for it: 3");
});
