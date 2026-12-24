// [#86] Builds src/engine/data/gni.ts from the World Bank's GNI per capita, Atlas method (current US$), indicator
// NY.GNP.PCAP.CD. Download it first:
//   curl -s "https://api.worldbank.org/v2/country/all/indicator/NY.GNP.PCAP.CD?date=1998:2024&format=json&per_page=20000" -o gni.json
//   npx vite-node scripts/gni.ts gni.json
// Years outside a country's series move from its nearest figure with the low-income aggregate (XM); North Korea, which
// has no figure, takes that aggregate. Other countries without a figure (Monaco, Taiwan) are left out: no floor there.
import { readFileSync, writeFileSync } from "node:fs";
import { WORLD } from "../src/engine/data/world";
import { COUNTRIES } from "../src/engine/data/countries";

const YEARS = [1998, 2001, 2004, 2007, 2010, 2013, 2016, 2019, 2022, 2024];
const rows = JSON.parse(readFileSync(process.argv[2], "utf8"))[1] as { country: { id: string }; date: string; value: number | null }[];
const by: Record<string, Record<number, number>> = {};
for (const r of rows) if (r.value != null) (by[r.country.id] ??= {})[+r.date] = r.value;
const PROXY: Record<string, string> = { KP: "XM" };
const at = (cc: string, y: number) => {
  const v = by[cc] ?? by[PROXY[cc]],
    lic = by.XM;
  const ys = Object.keys(v).map(Number);
  const near = ys.reduce((a, b) => (Math.abs(b - y) < Math.abs(a - y) ? b : a));
  return Math.round((v[near] * lic[y]) / lic[near] / 10) * 10;
};
const ALL = [...new Set([...Object.keys(COUNTRIES), ...WORLD.map((w) => w.cc)])].sort();
const missing = ALL.filter((cc) => !by[cc] && !PROXY[cc]);
const lines = ALL.filter((cc) => !missing.includes(cc)).map((cc) => `${cc}:${YEARS.map((y) => at(cc, y)).join(" ")}`);
writeFileSync(
  "src/engine/data/gni.ts",
  `// [#86] GNI per capita, Atlas method (current US$), World Bank World Development Indicators NY.GNP.PCAP.CD
// (https://data.worldbank.org/indicator/NY.GNP.PCAP.CD), rounded to $10. Built by scripts/gni.ts; do not edit by hand.
// Years outside a country's series move with the World Bank's low-income aggregate; North Korea (no figure) is that
// aggregate; not listed, so without a floor: ${missing.join(", ")}.
export const GNI_YEARS = [${YEARS.join(", ")}];
const RAW = \`
${lines.join("\n")}
\`;
export const GNI: Record<string, number[]> = Object.fromEntries(
  RAW.trim()
    .split("\\n")
    .map((l) => {
      const [cc, v] = l.split(":");
      return [cc, v.split(" ").map(Number)];
    }),
);
`,
);
console.log(lines.length, "countries; no data:", missing.join(" "));
