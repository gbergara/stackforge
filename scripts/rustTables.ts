// [#321] Writes dzygar/game/src/tables.json: the engine's plain lists (cities, equipment, holidays…) for the rules on
// Dzygar, so both engines read the same data. Usage: npx vite-node scripts/rustTables.ts
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { CNAME, ROLES } from "../src/engine/data/people";
import { CITIES } from "../src/engine/data/offices";
import { CATS } from "../src/engine/data/categories";
import { GEAR } from "../src/engine/data/gear";
import { CARS, HOMES, RENT_M2 } from "../src/engine/data/life";
import { PIT, type Pit } from "../src/engine/data/pit";
import { STACKS, TECH } from "../src/engine/data/tech";
import { COST } from "../src/engine/family";
import { TECHS } from "../src/engine/research";
import { PATH } from "../src/engine/wages";
import { WORLD } from "../src/engine/data/world";
import { holidayList } from "../src/engine/holidays";

/** a holiday as [code, first year, last year] */
const hol = (cc: string) => holidayList(cc).map((h) => (typeof h === "string" ? [h, 0, 9999] : [h[0], h[1], h[2] ?? 9999]));
/** The few tax rules that are functions, by name: a fixed credit, or a formula written in Rust. */
const credit = (cc: string, p: Pit): [string, number] | null => {
  if (!p.credit) return null;
  if (cc === "IT" || cc === "NL") return [cc, 0];
  if (cc === "EE") return [cc, p.br![0][1]];
  if (p.credit(0) !== p.credit(1e6)) throw new Error(`${cc}: write this tax credit in dzygar/game/src/living.rs`);
  return ["fixed", p.credit(0)];
};
// JSON has no infinity: it is written as null
const pit = (cc: string, p: Pit) => {
  if (p.formula && cc !== "DE") throw new Error(`${cc}: write this tax formula in dzygar/game/src/living.rs`);
  return {
    from: p.from,
    ss: p.ss.map((b) => [b.from, b.to, b.rate]),
    ded: p.ssDeduct,
    allow: p.allow,
    br: p.br ?? [],
    formula: !!p.formula,
    on: p.onTax ?? 0,
    credit: credit(cc, p),
    levy: p.levy ?? [],
  };
};
const codes = [...new Set([...Object.keys(CNAME), ...WORLD.map((w) => w.cc), ...CITIES.map((c) => c.cc)])];
const tables = {
  roles: ROLES.map((r) => ({ id: r.id, l: r.l })),
  countries: codes.map((cc) => ({ cc, name: CNAME[cc] ?? cc, hol: hol(cc) })),
  cities: CITIES.map((c) => ({ id: c.id, l: c.l, cc: c.cc, pay: c.pay })),
  gear: GEAR.map((g) => ({
    id: g.id,
    name: g.name,
    ergo: g.ergo ?? 0,
    stand: !!g.stand,
    from: g.from,
    cls: g.cls ?? 1,
    inch: g.inch ?? 0,
    crt: g.panel === "CRT",
  })),
  homes: HOMES.map((h) => ({ id: h.id, m2: h.m2, share: h.share ?? 1, parents: !!h.parents })),
  cars: CARS.map((c) => ({ id: c.id, price: c.price, ev: !!c.ev })),
  rent: RENT_M2,
  child: COST,
  pit: Object.entries(PIT).map(([cc, all]) => ({ cc, all: all.map((p) => pit(cc, p)) })),
  wages: Object.entries(PATH).map(([cc, path]) => ({ cc, path })),
  stacks: Object.entries(STACKS).flatMap(([g, all]) => all.map((o) => ({ g, ...o, lang: undefined }))),
  langs: Object.entries(TECH).flatMap(([id, x]) => (x.lang ? [{ id, lang: x.lang }] : [])),
  techs: TECHS.map((x) => ({ id: x.id, g: x.g, v: x.o.v, cost: x.cost })),
  cats: Object.entries(CATS).map(([id, c]) => ({ id, l: c.l, group: c.need?.group ?? "", any: c.need?.any ?? [] })),
};
writeFileSync(fileURLToPath(new URL("../dzygar/game/src/tables.json", import.meta.url)), JSON.stringify(tables));
