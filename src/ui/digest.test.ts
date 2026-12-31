// [#31] Less noise at scale: routine news is grouped in a big company and never pushes other news out.
import { feed, newGame } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
const DIGEST_AT = 25; // people
import { feedMsg } from "../i18n/messages";
import { Inbox } from "./screens/Inbox";

const staff = (n: number) => {
  const s = newGame(3, undefined, undefined, 2005);
  for (let i = 0; i < n; i++) s.people.push({ ...s.people[0], founder: undefined, role: "backend", id: `p${i}`, name: `P ${i}` });
  return s;
};

describe("[#31] routine news at scale", () => {
  it("a small company lists routine news; a big one marks it quiet", () => {
    const small = staff(3);
    expect(feed(small, "good", feedMsg("{{name}} is in public beta", { name: "A" }), "x").quiet).toBeUndefined();
    const big = staff(DIGEST_AT);
    expect(feed(big, "good", feedMsg("{{name}} is in public beta", { name: "A" }), "x").quiet).toBe(true);
    expect(feed(big, "bad", feedMsg("Data breach at {{name}}", { name: "A" }), "x").quiet).toBeUndefined();
  });

  it("routine news doesn't push important news out, and the Inbox groups it", () => {
    const s = staff(DIGEST_AT);
    feed(s, "bad", "Important", "keep me");
    for (let i = 0; i < 200; i++) feed(s, "good", feedMsg("{{name}} wants to work with you", { name: `C${i}` }), "x");
    expect(s.feed.some((f) => f.title === "Important")).toBe(true);
    expect(s.feed.filter((f) => f.quiet).length).toBe(60);
    const html = renderToStaticMarkup(createElement(Inbox, { s, open: 0 }));
    expect(html).toContain("60 routine updates this week");
    expect(html).toContain("Important");
  });
});
