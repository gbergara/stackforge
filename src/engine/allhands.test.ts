import { allHandsTick, newGame } from "../testPlay";
import type { GameState } from "./types";
import { it, expect } from "vitest";
import { deserialize, serialize } from "./state";
import * as A from "./allhands";
import { plain } from "../i18n/messages";
import * as E from "./events";
/** These tests are written for a 1998 start: their day offsets count from it. The 1996 start has its own test. */
const newGame98 = (seed?: number, city?: string, name?: string) => newGame(seed, city, name, 1998);
it("edge: no company, empty history, old save", () => {
  const s = newGame98(9);
  const q = A.quarters(s);
  expect(q.length).toBe(1);
  const page = A.allHands(s, q[0]);
  expect(page.report.rev).toBe(0);
  expect(page.prev).toBeNull();
  expect(page.stars).toEqual([]);
  expect(plain(E.events(s).kinds.party.why!)).toMatch(/company/i);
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
  expect(A.allHands(t, "1990 Q1").headlines).toEqual([]);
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
  const n = A.allHands(s, q).notes.find((x) => x.d === "finance");
  expect(n?.who).toBe("cfo1");
  expect(n!.lines.map(plain).join(" ")).toMatch(/Cut the burn/);
});
