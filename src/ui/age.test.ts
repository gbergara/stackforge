// [#30] You start at 17: until 18 leases, cars, loans and a limited company wait; a sole trader is allowed.
import { describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { act } from "../engine/actions";
import { ageOf, isMinor } from "../engine/age";
import { firstSteps } from "../engine/guide";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Life } from "./screens/Life";

describe("[#30] coming of age", () => {
  it("a new game starts at 17 with the adult-only steps closed, and they open at 18", () => {
    const s = newGame(12, "mad", undefined, 1998);
    expect(Math.floor(ageOf(s))).toBe(17);
    expect(isMinor(s)).toBe(true);
    s.guide = { ...(s.guide ?? {}), skipped: ["computer", "learn", "gig"] } as never;
    expect(firstSteps(s).next?.id).toBe("register");
    expect(firstSteps(s).next?.detail).toContain("sole trader");
    expect(act(s, { t: "buyCar", id: "x" } as never)).toContain("under 18");
    expect(act(s, { t: "register", name: "Teenco", form: "llc" } as never)).toContain("under 18");
    expect(act(s, { t: "register", name: "Teenco", form: "sole" } as never)).not.toContain("under 18");
    expect(renderToStaticMarkup(createElement(Life, { s } as never))).toContain("Age 17");
    s.day += 366;
    expect(isMinor(s)).toBe(false);
    expect(act(s, { t: "buyCar", id: "x" } as never)).not.toContain("under 18");
  });
});
