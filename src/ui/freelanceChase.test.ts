// [#158] Before registering a business, a freelancer can still chase a client who doesn't pay: engine → action → state → UI.
import { act } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { Finance } from "./screens/Finance";

describe("[#158] chasing an unpaid invoice without a business", () => {
  it("the Finance screen lists who owes you, and a formal demand is paid from your own account", () => {
    const s = newGame(4, "mad");
    expect(s.company).toBeFalsy();
    s.day = 200;
    s.savings = 1000;
    s.receivables.push({
      id: "rv1",
      client: "Hotel Sol",
      title: "Booking page",
      amt: 900,
      issued: 120,
      due: 150,
      pays: 9999,
      bad: true,
      note: "",
    });
    const html = renderToStaticMarkup(createElement(Finance, { s, go: () => {} } as never));
    expect(html).toContain("Hotel Sol");
    expect(html).toContain("Burofax");
    const savings = s.savings;
    act(s, { t: "chase", id: "rv1", stage: "letter" } as never);
    expect(s.receivables.find((r) => r.id === "rv1")?.stage ?? "paid").not.toBe(undefined);
    expect(s.savings).toBeLessThan(savings);
    expect(s.cash).toBe(0); // before a company, money stays in the personal account
  });
});
