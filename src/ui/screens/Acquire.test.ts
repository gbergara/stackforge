import { act } from "../../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { newGame } from "../../engine";
import { dealsMonth } from "../../engine/acquisitions";
import { seedWorld } from "../../engine/ranking";
import { Acquire } from "./Acquire";

it("rounds growth and margins before choosing a sign, including after due diligence", () => {
  const s = newGame(2);
  act(s, { t: "register", name: "Testco", form: "sole" });
  s.cash = 3_000_000;
  seedWorld(s);
  dealsMonth(s);
  const deal = s.world!.deals![0];
  Object.assign(deal, { g: -0.003, lo: -0.34, hi: -0.001, margin: -0.002 });
  s.world!.deals = [deal];
  const render = () => renderToStaticMarkup(createElement(Acquire, { s }));
  const before = render();
  expect(before).toContain("−34% to 0%");
  expect(before).not.toContain("−0%");
  act(s, { t: "dueDiligence", id: deal.id });
  expect(deal.dd).toBe(true);
  expect(render()).not.toContain("−0%");
  expect(deal.margin).toBe(-0.002);
});
