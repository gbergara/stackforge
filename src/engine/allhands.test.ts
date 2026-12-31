import { allHandsTick } from "../testPlay";
import type { GameState } from "./types";
import { it, expect } from "vitest";
import { newGame } from "./state";
import { deserialize, serialize } from "./state";
import * as A from "./allhands";
import * as E from "./events";
/** These tests are written for a 1998 start: their day offsets count from it. The 1996 start has its own test. */
const newGame98 = (seed?: number, city?: string, name?: string) => newGame(seed, city, name, 1998);
it("edge: no company, empty history, old save", () => {
  const s = newGame98(9);
  const q = A.quarters(s);
  expect(q.length).toBe(1);
  const r = A.quarterReport(s, q[0]);
  expect(r.rev).toBe(0);
  A.highlights(s, r);
  A.execNotes(s, r);
  A.quarterGoals(s, q[0]);
  A.starsByGroup(s);
  expect(E.eventBlock(s, "party")).toMatch(/company/i);
  const old = JSON.parse(serialize(s));
  delete old.events;
  delete old.qStars;
  if (old.mig) delete old.mig.morale1;
  const t = deserialize(JSON.stringify(old));
  expect(t.day).toBe(s.day);
  for (let d = 0; d < 400; d++) {
    t.day++;
    allHandsTick(t);
  }
  // a quarter label far in the past (before the game) must not crash
  A.quarterReport(t, "1990 Q1");
});

it("each C-level's note lists their own goals (matched by owner, not title)", async () => {
  const { company } = {
    company: (s: GameState) => {
      s.company = { name: "X", form: "llc", founded: 1998 } as never;
      s.bank = true;
    },
  };
  const s = newGame98(11);
  company(s);
  s.day = 40;
  const base = s.people[0];
  const cfo = {
    ...JSON.parse(JSON.stringify(base)),
    id: "cfo1",
    founder: false,
    name: "Ana Pérez",
    role: "accountant",
    track: "mgr",
    level: 7,
    lead: 70,
  };
  s.people.push(cfo);
  const q = A.quarters(s)[0];
  s.exec = {
    q,
    day: 1,
    props: [{ id: "g1", who: "cfo1", seat: "something else", title: "Cut the burn", kind: "profit", base: 0, target: 1, dir: 1, why: "" }],
    picked: ["g1"],
    held: true,
    hist: [],
  };
  const r = A.quarterReport(s, q);
  const n = A.execNotes(s, r).find((x) => x.d === "finance");
  expect(n?.who?.id).toBe("cfo1");
  expect(n!.lines.join(" ")).toMatch(/Cut the burn/);
});
