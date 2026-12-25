// [#227] Skills compared: a heatmap, ▲ on the team's best, and the team's strengths and gaps for its duties.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { registerNow } from "../engine/incorporation";
import { TeamCard } from "./screens/Team";

describe("[#227] skills compared", () => {
  it("shades each value by its level, marks the best, and names strengths and gaps among the duties' skills", () => {
    const s = newGame(1, "mad");
    s.age0 = 30;
    registerNow(s, "Testco", "llc");
    const me = s.people[0];
    const eu = { ...me, id: "e1", founder: false, name: "Eugen Popescu", level: 0, sk: [10, 5, 5, 5] };
    s.people.push(eu as never);
    const t = s.teams[0];
    t.members.push("e1");
    t.duties = ["build"];
    const html = renderToStaticMarkup(createElement(TeamCard, { s, t }));
    expect(html).toMatch(/skcell h[0-4]/);
    expect(html).toContain("▲");
    expect(html).toContain("Darker = stronger:");
    expect(html).toMatch(/Strongest:|Gaps to hire or train for:/);
    expect(html).not.toContain("Customer service ("); // not a Build duty's skill: no gap reported for it
  });
});
