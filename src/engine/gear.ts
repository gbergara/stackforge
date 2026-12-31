import { tr } from "../i18n/core";
// Equipment and office perks. Effects are small, compounding and cited.
import type { GameState, Person } from "./types";
import { GEAR, PERKS, gearById, gearInYear, type GearCat } from "./data/gear";
import { dateOf, year } from "./core";
import { clamp } from "./models";
import { spend } from "./ledger";

/** [M43] Single-thread performance growth by era (Hennessy & Patterson 2017, fig. 1.1):
 * 52%/yr to 2003, 23%/yr to 2011, 12%/yr to 2015, 3.5%/yr after. Returns the index for a year. */
export function computeIndex(y: number): number {
  const seg: [number, number, number][] = [
    [1998, 2003, 1.52],
    [2003, 2011, 1.23],
    [2011, 2015, 1.12],
    [2015, 2100, 1.035],
  ];
  let v = 1;
  for (const [a, b, g] of seg) {
    if (y <= a) break;
    v *= Math.pow(g, Math.min(y, b) - a);
  }
  return v;
}
export const LAYOUT_ORDER = { home: 0, cowork: 1, office: 2 } as const;
const yf = (s: GameState) => year(s) + dateOf(s).getMonth() / 12;

/** Relative speed of a machine against a typical new machine today. */
export const pcSpeed = (s: GameState, id: string) => {
  const g = gearById(id);
  return (computeIndex(g.from) * (g.cls ?? 1)) / computeIndex(yf(s));
};
/** [M44] Response time and output (Doherty & Thadani 1982): output × (1 + 0.06·log₂ speed), 0.82–1.08. */
export const pcMultSpeed = (v: number) => clamp(1 + 0.06 * Math.log2(v), 0.82, 1.08);
export const pcMult = (s: GameState, p: Person) => pcMultSpeed(pcSpeed(s, p.gear.pc));
/** Typical screen of the era, in inches. */
const eraInch = (y: number) => (y < 2003 ? 15 : y < 2006 ? 17 : y < 2009 ? 19 : y < 2013 ? 22 : y < 2018 ? 24 : 27);
/** [M45] Screen area and output (Czerwinski et al. 2003): × (1 + 0.04·log₂(area ÷ typical area)), 0.94–1.10. */
export function monMult(s: GameState, p: Person) {
  const g = gearById(p.gear.mon),
    a = g.inch! ** 2 * p.gear.monN * (g.panel === "CRT" ? 0.85 : 1),
    base = eraInch(year(s)) ** 2;
  return clamp(1 + 0.04 * Math.log2(a / base), 0.94, 1.1);
}
/** [M46] Ergonomics: chair and desk lower fatigue build-up and sick days (Amick et al. 2003; Pronk et al. 2012). */
/** Ergonomics points: chair + desk + peripherals ([M135] a split keyboard and a good mouse count too; Rempel et al. 1999). */
export const ergo = (p: Person) =>
  (gearById(p.gear.chair).ergo ?? 0) + (gearById(p.gear.desk).ergo ?? 0) + (gearById(p.gear.per).ergo ?? 0);
export const fatigueMult = (p: Person) => 1 - 0.03 * ergo(p) - (gearById(p.gear.desk).stand ? 0.03 : 0);
export const sickMult = (p: Person) => 1 - 0.08 * ergo(p);
/** [M47] Heat and performance (Seppänen et al. 2006): about −2% per °C above 25; July and August without AC ≈ −6%. */
export function heatMult(s: GameState) {
  const m = dateOf(s).getMonth();
  if (m !== 6 && m !== 7) return 1;
  if (s.layout === "cowork" || s.perks.includes("ac")) return 1;
  return 0.94;
}
export const gearOutput = (s: GameState, p: Person) => (p.gear.pc === "nopc" ? 0 : pcMult(s, p) * monMult(s, p) * heatMult(s)); // [M128] no computer, no code
export const equipmentPath = (s: GameState) => (s.company ? tr("Company → Equipment") : tr("Personal → Equipment"));
/** [M128] Nobody on the team has a computer: no client work or product until you buy one. */
export const noComputer = (s: GameState) => s.people.every((p) => p.gear.pc === "nopc");
/** [M128] Second-hand computers: older models resold, priced by declining-balance depreciation (≈38% a year,
 *  in line with laptop resale studies and the 3-year life in tax tables), at least €60. Their speed is their launch year's. */
export const USED_RATE = 0.62;
export function usedPCs(s: GameState) {
  const y = year(s);
  return GEAR.filter((g) => g.cat === "pc" && g.id !== "nopc" && g.from < y && g.from >= y - 6)
    .map((g) => ({ g, price: resalePrice(s, g), age: y - g.from }))
    .sort((a, b) => a.price - b.price);
}
// Only physical items with a catalogue price can be returned. Count screens individually.
function storeSlot(s: GameState, p: Person, cat: GearCat) {
  const g = gearById(p.gear[cat]);
  if (!g.price || g.cat !== cat) return;
  const stock = (s.spares ??= {});
  stock[g.id] = (stock[g.id] ?? 0) + (cat === "mon" ? p.gear.monN : 1);
}
export function returnGear(s: GameState, p: Person) {
  for (const cat of ["pc", "mon", "desk", "chair", "per"] as const) storeSlot(s, p, cat);
}
// Same model age and retention as the second-hand shop. Never pay more than the shop charges.
export function resalePrice(s: GameState, g: (typeof GEAR)[number]) {
  const age = Math.max(1, year(s) - g.from);
  const value = g.price * USED_RATE ** age;
  return g.cat === "pc" ? Math.min(g.price, Math.max(60, Math.round(value / 10) * 10)) : Math.max(1, Math.round(value));
}
export const spareLabels = () => [tr("Equipment sale")];
export const perkMorale = (s: GameState) => {
  const best: Record<string, number> = {};
  for (const id of s.perks) {
    const k = PERKS.find((x) => x.id === id);
    if (k) best[k.group] = Math.max(best[k.group] || 0, k.morale);
  }
  return Object.values(best).reduce((a, b) => a + b, 0);
};
/** Nice gear people notice: up to +4 morale. */
export const gearMorale = (s: GameState, p: Person) =>
  clamp(2 * (pcMult(s, p) - 1) * 25 + ergo(p) * 0.5 + (p.gear.monN > 1 ? 1 : 0), -4, 4);
export const perksMonthly = (s: GameState) => s.perks.reduce((a, id) => a + (PERKS.find((x) => x.id === id)?.monthly ?? 0), 0);
export const learnPerk = (s: GameState) => (s.perks.includes("library") ? 1.05 : 1);

export function cheapest(cat: GearCat, yr: number) {
  return gearInYear(cat, yr).sort((a, b) => a.price - b.price)[0] ?? GEAR.find((g) => g.cat === cat)!;
}
/** What a new hire gets: the company's standard kit, falling back to the cheapest available. */
export function kitFor(s: GameState) {
  const yr = year(s),
    pick = (cat: GearCat) => {
      const id = s.kit[cat];
      const g = id && GEAR.find((x) => x.id === id);
      return g && g.from <= yr && g.to >= yr
        ? g
        : cat === "desk"
          ? yr >= 2014
            ? GEAR.find((x) => x.id === "bekant")!
            : GEAR.find((x) => x.id === "galant")!
          : cat === "chair"
            ? GEAR.find((x) => x.id === "basic")!
            : cheapest(cat, yr);
    };
  return { pc: pick("pc"), mon: pick("mon"), desk: pick("desk"), chair: pick("chair"), per: pick("per") };
}
export function equipNewHire(s: GameState, p: Person) {
  const k = kitFor(s);
  p.gear = { pc: k.pc.id, mon: k.mon.id, monN: s.kit.monN ?? 1, desk: k.desk.id, chair: k.chair.id, per: k.per.id };
  const cost = k.pc.price + k.mon.price * p.gear.monN + k.desk.price + k.chair.price + k.per.price;
  if (cost) spend(s, "Office|Equipment", cost, `${k.pc.brand} ${k.pc.name} and desk setup for ${p.name}`, true);
}
