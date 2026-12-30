import { feedMsg } from "../i18n/messages";
import { tr } from "../i18n/core";
// Equipment and office perks. Effects are small, compounding and cited.
import type { GameState, Person } from "./types";
import { GEAR, PERKS, gearById, gearInYear, type GearCat } from "./data/gear";
import { dateOf, feed, fmt$, year } from "./core";
import { clamp } from "./models";
import { earn, spend } from "./ledger";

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
export function manageSpare(s: GameState, id: string, who: string | null) {
  const stock = s.spares,
    g = GEAR.find((x) => x.id === id);
  if (!stock || !g?.price || !(stock[id] > 0)) return "";
  if (who === null) {
    earn(s, "Office|Equipment sale", resalePrice(s, g), [g.brand, g.name].join(" "));
  } else {
    const p = s.people.find((x) => x.id === who);
    if (!p) return "";
    if (p.gear[g.cat] === id) {
      if (g.cat !== "mon" || p.gear.monN !== 1) return tr("Already have it.");
      p.gear.monN = 2;
    } else {
      storeSlot(s, p, g.cat);
      p.gear[g.cat] = id;
      if (g.cat === "mon") p.gear.monN = 1;
    }
  }
  if (--stock[id] === 0) delete stock[id];
  return "";
}
export function buyUsed(s: GameState, who: string, id: string): string {
  const u = usedPCs(s).find((x) => x.g.id === id);
  if (!u) return tr("Nobody is selling one of those right now.");
  const p = s.people.find((x) => x.id === who) ?? s.people.find((x) => x.founder)!;
  if (p.gear.pc === id) return tr("Already have it.");
  if (s.cash < u.price) return tr("You need {{v0}}.", { v0: fmt$(u.price) });
  spend(s, "Office|Equipment", u.price, `Second-hand ${u.g.brand} ${u.g.name}`, true);
  storeSlot(s, p, "pc");
  p.gear.pc = id;
  p.morale = clamp(p.morale + 2, 1, 100);
  return tr("{{v0}} a second-hand {{brand}} {{name}} ({{age}} {{v4}} old).", {
    v0: p.founder ? tr("You get") : tr("{{person}} gets", { person: p.name.split(" ")[0] }),
    brand: u.g.brand,
    name: u.g.name,
    age: u.age,
    v4: u.age === 1 ? tr("year") : tr("years"),
  });
}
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
export function buyGear(s: GameState, who: string, id: string, n = 1): string {
  const g = GEAR.find((x) => x.id === id);
  if (!g || g.from > year(s) || g.to < year(s)) return tr("Not in the shops this year.");
  if (g.cat === "mon" && n !== 1 && n !== 2) return "";
  const ppl = who === "all" ? s.people : s.people.filter((p) => p.id === who);
  const need = ppl.filter((p) => (g.cat === "mon" ? p.gear.mon !== id || p.gear.monN !== n : (p.gear[g.cat] ?? "nokit") !== id));
  if (!need.length) return tr("Already have it.");
  const cost = g.price * (g.cat === "mon" ? n : 1) * need.length;
  if (s.cash < cost) return tr("You need {{v0}}.", { v0: fmt$(cost) });
  spend(s, "Office|Equipment", cost, `${need.length} × ${g.brand} ${g.name}${g.cat === "mon" && n > 1 ? ` (×${n})` : ""}`, true);
  for (const p of need) {
    storeSlot(s, p, g.cat);
    if (g.cat === "mon") {
      p.gear.mon = id;
      p.gear.monN = n;
    } else p.gear[g.cat] = id;
    p.morale = clamp(p.morale + 3, 1, 100);
  }
  const item = { brand: g.brand, name: g.name };
  if (need.length > 1) return tr("{{count}} people get the {{brand}} {{name}}.", { ...item, count: need.length });
  return need[0].founder
    ? tr("You get the {{brand}} {{name}}.", item)
    : tr("{{person}} gets the {{brand}} {{name}}.", { ...item, person: need[0].name.split(" ")[0] });
}
export function buyPerk(s: GameState, id: string): string {
  const k = PERKS.find((x) => x.id === id);
  if (!k || k.from > year(s)) return tr("Not available yet.");
  if (LAYOUT_ORDER[s.layout] < LAYOUT_ORDER[k.minLayout])
    return tr("Needs {{v0}}.", { v0: k.minLayout === "office" ? tr("a real office") : tr("a coworking space") });
  if (s.perks.includes(id)) return tr("You already have it.");
  if (s.cash < k.price) return tr("You need {{v0}}.", { v0: fmt$(k.price) });
  spend(s, "Office|Perks", k.price, k.name, true);
  s.perks = s.perks.filter((x) => PERKS.find((y) => y.id === x)?.group !== k.group || k.group === "plants");
  s.perks.push(id);
  feed(s, "good", feedMsg("New in the office: {{name}}", { name: k.name }), feedMsg(k.note));
  return "";
}
