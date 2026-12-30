import { act } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it } from "vitest";
import { newGame, serialize, deserialize } from "../engine";
import { depart } from "../engine/people";
import { gearInYear } from "../engine/data/gear";
import { ergo, fatigueMult, gearMorale, gearOutput, monMult, pcMult, pcSpeed, sickMult, usedPCs } from "../engine/gear";
import { setLang } from "../i18n/core";
import { gearStats, Upgrades } from "./screens/Company";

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

afterEach(() => setLang("en"));

it("[#284] labels equipment terms and numbers consistently with the engine formulas", () => {
  const s = setup(),
    p = s.people[0];
  const pcs = gearInYear("pc", 1998).filter((g) => g.id !== "nopc"),
    mons = gearInYear("mon", 1998),
    chairs = gearInYear("chair", 1998);
  p.gear = { pc: pcs[0].id, mon: mons[0].id, monN: 1, desk: "kitchen", chair: "kchair", per: "nokit" };
  const stats = (g: Parameters<typeof gearStats>[1], cat: Parameters<typeof gearStats>[4], lo: number, hi: number) =>
    Object.fromEntries(gearStats(s, g, [p], 1, cat, lo, hi).map((x) => [x.l, x]));

  // computer: Speed is against this year's standard; Output vs now is against the selected people's current machines
  const pc = pcs[1],
    ps = stats(pc, "pc", 1000, 3000);
  expect(ps.Speed.txt).toBe(`${Math.round(pcSpeed(s, pc.id) * 100)}%`);
  expect(ps.Speed.tip).toContain("Doherty");
  const pcD = (pcMult(s, { ...p, gear: { ...p.gear, pc: pc.id } }) - pcMult(s, p)) * 100,
    pcTxt = Math.round(pcD) === 0 ? "same as now" : `${pcD > 0 ? "+" : "−"}${Math.abs(Math.round(pcD))}%`;
  expect(ps["Output vs now"].txt).toBe(pcTxt);
  expect(ps["Output vs now"].tip).toContain("computer alone");

  // monitor: absolute Output factor and separate Output vs now
  const mon = mons[1],
    ms = stats(mon, "mon", 200, 1800),
    monFactor = monMult(s, { ...p, gear: { ...p.gear, mon: mon.id } });
  expect(ms["Output factor"].txt).toBe(`×${monFactor.toFixed(2)}`);
  expect(ms["Output factor"].tip).toContain("Czerwinski");
  const monD = (monFactor - monMult(s, p)) * 100,
    monTxt = Math.round(monD) === 0 ? "same as now" : `${monD > 0 ? "+" : "−"}${Math.abs(Math.round(monD))}%`;
  expect(ms["Output vs now"].txt).toBe(monTxt);
  expect(ms["Output factor"].tip).toContain("Not a change");

  // ergonomics: fatigue, sick-day odds and morale; none of it enters Gear effect
  const chair = chairs.find((g) => (g.ergo ?? 0) === 3)!,
    cs = stats(chair, "chair", 0, 1100),
    ep = { ...p, gear: { ...p.gear, chair: chair.id } };
  expect(cs.Ergonomics.txt).toBe("3/3");
  expect(cs["Less fatigue"].txt).toBe(`−${Math.round((1 - fatigueMult(ep)) * 100)}%`);
  expect(cs["Sick days"].txt).toBe(`−${Math.round((1 - sickMult(ep)) * 100)}%`);
  expect(cs["Ergonomics"].tip).toContain("8%");

  // the people table shows the engine's output factor, not an invented sum of desk and chair
  p.gear = { pc: pcs[1].id, mon: mons[1].id, monN: 1, desk: "galant", chair: chair.id, per: "nokit" };
  const html = renderToStaticMarkup(createElement(Upgrades, { s, part: "gear" }));
  expect(html).toContain("Gear effect is the output factor: computer × screen × heat");
  expect(html).toContain("Desk · chair · peripherals");
  expect(html).toContain("Speed is 100% for a standard new machine");
  expect(html).toContain("Output vs now");
  expect(html).toContain(`×${gearOutput(s, p).toFixed(2)}`);
  expect(html).not.toContain("adds up computer, screen, desk and chair");
  expect(ergo(p)).toBeGreaterThan(0);
  // a point of ergonomics is worth 0.5 gear morale, as the explanation says
  const noErgo = { ...p, gear: { ...p.gear, chair: "kchair" } };
  expect(gearMorale(s, p) - gearMorale(s, noErgo)).toBeCloseTo(0.5 * (chair.ergo ?? 0), 5);

  setLang("es");
  const es = renderToStaticMarkup(createElement(Upgrades, { s, part: "gear" }));
  expect(es).toContain("Rendimiento frente a ahora");
  expect(es).toContain("Mesa · silla · periféricos");
  const esChair = Object.fromEntries(gearStats(s, chair, [p], 1, "chair", 0, 1100).map((x) => [x.l, x])),
    esMon = Object.fromEntries(gearStats(s, mon, [p], 1, "mon", 200, 1800).map((x) => [x.l, x]));
  expect(esChair["Bajas"]).toBeDefined();
  expect(esChair["Ergonomía frente a ahora"]).toBeDefined();
  expect(esMon["Factor de rendimiento"]).toBeDefined();
  expect(esMon["Rendimiento frente a ahora"]).toBeDefined();
});
