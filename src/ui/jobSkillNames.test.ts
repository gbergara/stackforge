// The job card said "Junior web developer needs Code 15": skills have had their current names since #183
// (Programming, Operations, Databases…), and the line was glued from English pieces.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { TRACK_SKILLS } from "../engine/data/people";
import { Work } from "./screens/Work";

const mem = new Map<string, string>();
globalThis.localStorage ??= {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
  key: (i: number) => [...mem.keys()][i] ?? null,
  get length() {
    return mem.size;
  },
} as Storage;

describe("job card skill names", () => {
  it("names the skill the way the CV does, in whole sentences", () => {
    const s = newGame(1, "mad");
    s.age0 = 20;
    s.day = 30;
    s.employment = { client: "Acme", salary: 450, since: 0, sideShare: 0, raiseAt: 195, intern: true, track: 0 } as never;
    const html = renderToStaticMarkup(createElement(Work, { s } as never));
    expect(html).toContain("1 month in. Internship review in 165 days:");
    expect(html).toMatch(/needs Programming 15 \(you: \d+\)/);
    expect(html).not.toMatch(/\bCode \d/);
  });
  it("uses no old family names", () => {
    expect([...TRACK_SKILLS]).toEqual(["Programming", "Design", "Operations", "Sales", "Reliability", "Security", "Databases"]);
  });
});
