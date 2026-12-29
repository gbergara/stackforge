// [#321] Writes dzygar/game/src/tables.json: the engine's plain lists (cities, equipment, holidays…) for the rules on
// Dzygar, so both engines read the same data. Usage: npx vite-node scripts/rustTables.ts
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { CNAME, ROLES } from "../src/engine/data/people";
import { CITIES } from "../src/engine/data/offices";
import { GEAR } from "../src/engine/data/gear";
import { WORLD } from "../src/engine/data/world";
import { holidayList } from "../src/engine/holidays";

/** a holiday as [code, first year, last year] */
const hol = (cc: string) => holidayList(cc).map((h) => (typeof h === "string" ? [h, 0, 9999] : [h[0], h[1], h[2] ?? 9999]));
const codes = [...new Set([...Object.keys(CNAME), ...WORLD.map((w) => w.cc), ...CITIES.map((c) => c.cc)])];
const tables = {
  roles: ROLES.map((r) => ({ id: r.id, l: r.l })),
  countries: codes.map((cc) => ({ cc, name: CNAME[cc] ?? cc, hol: hol(cc) })),
  cities: CITIES.map((c) => ({ id: c.id, l: c.l, cc: c.cc })),
  gear: GEAR.map((g) => ({ id: g.id, name: g.name, ergo: g.ergo ?? 0, stand: !!g.stand })),
};
writeFileSync(fileURLToPath(new URL("../dzygar/game/src/tables.json", import.meta.url)), JSON.stringify(tables));
