import { act } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { feed } from "../engine/core";
import { afterChoice, linkOf } from "./links";
import { newGame, deserialize, serialize } from "../engine";
import { registerNow } from "../engine/incorporation";
import { lenderById } from "../engine/finance";
import { myBank } from "../engine/banks";
import { DecisionInbox, DecisionReview } from "./DecisionInbox";
import { Mail } from "./screens/Mail";
import { LenderCard } from "./screens/Finance";

it("[#173] waits for a request before showing decisions and retains the reply in Mail", () => {
  const s = newGame(173);
  registerNow(s, "Testco", "llc");
  const f = feed(s, "decision", "Quarterly all-hands", "What do you tell them?", [
    { label: "Hold the all-hands", action: { t: "holdEvent", k: "allhands" } },
    { label: "Not this time", action: { t: "noop" } },
  ]);
  const count = () => renderToStaticMarkup(createElement(DecisionInbox, { s }));
  expect(count()).toContain("1 to decide");
  expect(count()).not.toContain("Quarterly all-hands");
  const dialog = renderToStaticMarkup(createElement(DecisionReview, { s, id: f.id, select: () => {} }));
  expect(dialog).toContain("Later");
  expect(dialog).toContain("Confirm reply");
  expect(dialog).toContain("Not this time");
  expect(dialog).toContain("Decision");
  expect(dialog).toContain("The game keeps running while you decide.");
  expect(dialog).not.toContain("Time stays paused");
  expect(dialog).not.toContain("Paused ·");
  s.cash = 0;
  act(s, { t: "resolve", feed: f.id, choice: 0 });
  expect(f.done).toBeFalsy();
  act(s, { t: "resolve", feed: f.id, choice: 1 });
  expect(count()).toBe("");
  expect(f.answerIndex).toBe(1);
  const saved = deserialize(serialize(s));
  expect(renderToStaticMarkup(createElement(Mail, { s: saved }))).toContain("Your reply: Not this time");
});
it("[#244] forwards an accepted all-hands decision to the all-hands page", () => {
  const s = newGame(244);
  registerNow(s, "Testco", "llc");
  s.cash = 5000;
  s.people.push({ ...s.people[0], id: "emp1", founder: false, name: "Alex Test" });
  const f = feed(s, "decision", "Quarterly all-hands", "Hold one?", [
    { label: "Hold the all-hands", action: { t: "holdEvent", k: "allhands" } },
    { label: "Not now", action: { t: "noop" } },
  ]);
  const action = f.choices![0].action;
  expect(afterChoice(action)).toEqual({ go: "company", tabs: { company: "allhands" } });
  expect(afterChoice(f.choices![1].action)).toBeNull();
  expect(linkOf(s, f)).toMatchObject({ go: "company", tabs: { company: "allhands" } });
  act(s, { t: "resolve", feed: f.id, choice: 0 });
  expect(f.done).toBe(true);
  expect(s.events?.some((e) => e.k === "allhands")).toBe(true);
});

it("[#173] separates application eligibility, approval and liability", () => {
  const s = newGame(173);
  registerNow(s, "Testco", "llc");
  const card = (id: string) => renderToStaticMarkup(createElement(LenderCard, { s, L: lenderById(s, `${myBank(s).id}/${id}`)! }));
  expect(card("biz")).toContain("You personally guarantee this business loan.");
  expect(card("card")).toContain("Eligible to apply");
  expect(card("card")).toContain("You are personally liable for this debt.");
  s.creditBan = s.day + 12;
  expect(card("card")).not.toContain("Eligible to apply");
  expect(card("card")).toContain("Applications blocked");
});
