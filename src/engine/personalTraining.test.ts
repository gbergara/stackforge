import { act } from "../testPlay";
import { expect, it } from "vitest";
import { newGame } from "./index";
import { TRAINING } from "./people";

it("[#231] before registration a course is paid once from personal savings", () => {
  const s = newGame(186),
    me = s.people[0];
  s.savings = 50000;
  const course = { t: "train", id: me.id, kind: "course", sk: 0, tech: "Java" } as const;
  act(s, course);
  expect(me.training?.tech).toBe("Java");
  act(s, course);
  expect(s.savings).toBe(50000 - TRAINING.course.cost);
  expect(s.cash).toBe(0);
  expect(s.ptx.at(-1)?.amt).toBe(-TRAINING.course.cost);
});
