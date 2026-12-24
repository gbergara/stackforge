// [#123] Builds src/engine/data/geo.ts: each country's capital (latitude, longitude), land area and GDP, from the World
// Bank. Download first (into an empty folder):
//   curl -s "https://api.worldbank.org/v2/country?format=json&per_page=400" -o meta.json
//   curl -s "https://api.worldbank.org/v2/country/all/indicator/NY.GDP.MKTP.CD?date=1998:2024&format=json&per_page=20000" -o gdp.json
//   curl -s "https://api.worldbank.org/v2/country/all/indicator/AG.LND.TOTL.K2?date=2015:2022&format=json&per_page=20000" -o area.json
//   npx vite-node scripts/geo.ts <that folder>
// GDP years without a figure move from the nearest figure with world GDP (1W). Countries the World Bank doesn't list
// are left out (no gravity pull).
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { WORLD } from "../src/engine/data/world";
import { COUNTRIES } from "../src/engine/data/countries";
import { GNI_YEARS } from "../src/engine/data/gni";

const dir = process.argv[2];
const read = (f: string) => JSON.parse(readFileSync(join(dir, f), "utf8"))[1];
const meta = read("meta.json") as { iso2Code: string; latitude: string; longitude: string }[];
const series = (f: string) => {
  const by: Record<string, Record<number, number>> = {};
  for (const r of read(f) as { country: { id: string }; date: string; value: number | null }[])
    if (r.value != null) (by[r.country.id] ??= {})[+r.date] = r.value;
  return by;
};
const gdp = series("gdp.json"),
  area = series("area.json");
const near = (v: Record<number, number>, y: number) =>
  Object.keys(v)
    .map(Number)
    .reduce((a, b) => (Math.abs(b - y) < Math.abs(a - y) ? b : a));
const gdpAt = (cc: string, y: number) => {
  const v = gdp[cc],
    w = gdp["1W"],
    n = near(v, y);
  return (v[n] * w[y]) / w[n] / 1e9;
};
const ALL = [...new Set([...Object.keys(COUNTRIES), ...WORLD.map((w) => w.cc)])].sort();
const lines: string[] = [],
  missing: string[] = [];
for (const cc of ALL) {
  const m = meta.find((x) => x.iso2Code === cc);
  if (!m?.latitude || !gdp[cc] || !area[cc]) {
    missing.push(cc);
    continue;
  }
  const a = area[cc][near(area[cc], 2020)];
  lines.push(
    `${cc}:${(+m.latitude).toFixed(2)} ${(+m.longitude).toFixed(2)} ${Math.round(a)} ${GNI_YEARS.map((y) => +gdpAt(cc, y).toPrecision(3)).join(" ")}`,
  );
}
writeFileSync(
  "src/engine/data/geo.ts",
  `// [#123] Capitals (latitude, longitude), land area (km², AG.LND.TOTL.K2) and GDP (current US$ bn, NY.GDP.MKTP.CD, at the
// years of GNI_YEARS) from the World Bank (https://api.worldbank.org/v2/country). Built by scripts/geo.ts; do not edit
// by hand. GDP years without a figure move with world GDP. Not listed (no World Bank data): ${missing.join(", ")}.
export interface Geo {
  lat: number;
  lon: number;
  area: number;
  gdp: number[];
}
const RAW = \`
${lines.join("\n")}
\`;
export const GEO: Record<string, Geo> = Object.fromEntries(
  RAW.trim()
    .split("\\n")
    .map((l) => {
      const [cc, v] = l.split(":");
      const [lat, lon, area, ...gdp] = v.split(" ").map(Number);
      return [cc, { lat, lon, area, gdp }];
    }),
);
`,
);
console.log(lines.length, "countries; missing:", missing.join(" "));
