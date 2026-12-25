import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { act, newGame, serialize, deserialize } from "../engine";
import { depart } from "../engine/people";
import { usedPCs } from "../engine/gear";
import { Upgrades } from "./screens/Company";

globalThis.location ??= { hash: "" } as Location;
function setup() {
  const s = newGame(225, "mad", undefined, 1998);
  act(s, { t: "register", name: "Testco", form: "sole" });
  s.cash = 50000;
  return s;
}
it("upgrades one row, stores both screens, reassigns one and sells the other once", () => {
  const s = setup();
  const me = s.people[0];
  const other = { ...structuredClone(me), id: "staff", founder: false, name: "Staff" };
  s.people.push(other);
  const render = () => renderToStaticMarkup(createElement(Upgrades, { s, part: "gear" }));
  expect(render()).toContain("Storeroom (0)");
  expect(render()).toContain("Upgrade equipment for Staff");
  me.gear.monN = 2;
  act(s, { t: "buyGear", who: me.id, id: "trini17" });
  expect(other.gear.mon).toBe("crt15");
  expect(s.spares).toEqual({ crt15: 2 });
  expect(render()).toContain("Storeroom (2)");
  act(s, { t: "assignSpare", who: other.id, id: "crt15" });
  expect(other.gear.monN).toBe(2);
  expect(deserialize(serialize(s)).spares).toEqual({ crt15: 1 });
  const cash = s.cash;
  act(s, { t: "sellSpare", id: "crt15" });
  act(s, { t: "sellSpare", id: "crt15" });
  expect(s.cash - cash).toBe(48);
  expect(s.books.rev["Office|Equipment sale"]).toBe(48);
  expect(render()).toContain("Storeroom (0)");
  depart(s, other.id, "resigned");
  expect(s.spares).toEqual({ crt15: 2 });
});
it("stores replaced used computers, skips placeholders and swaps the existing PC back into stock", () => {
  const s = setup(),
    who = s.people[0].id;
  const [first, second] = usedPCs(s);
  act(s, { t: "buyUsed", who, id: first.g.id });
  expect(s.spares ?? {}).toEqual({});
  act(s, { t: "buyUsed", who, id: second.g.id });
  expect(s.spares).toEqual({ [first.g.id]: 1 });
  act(s, { t: "assignSpare", who, id: first.g.id });
  expect(s.people[0].gear.pc).toBe(first.g.id);
  expect(s.spares).toEqual({ [second.g.id]: 1 });
});
