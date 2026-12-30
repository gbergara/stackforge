import { act } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { newGame } from "../engine";
import { accrueDay } from "../engine/ledger";
import { Career } from "./person";

it("shows pay amounts without a percentage from zero, then shows later raises", () => {
  const s = newGame(2);
  act(s, { t: "register", name: "Testco", form: "sole" });
  const p = s.people.find((person) => person.founder)!;
  const pay = (v: number) => {
    act(s, { t: "mySalary", v });
    accrueDay(s);
    s.day++;
    return renderToStaticMarkup(createElement(Career, { s, p })).replace(/<[^>]+>/g, "");
  };
  expect(pay(0)).not.toContain("%");
  const first = pay(100);
  expect(first).toContain("€0 → €100");
  expect(first).not.toMatch(/Infinity|NaN|%/);
  expect(pay(150)).toContain("€100 → €150 +50%");
  expect(pay(0)).toContain("€150 → €0 −100%");
});
