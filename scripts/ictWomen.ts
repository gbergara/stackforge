// [#126] Builds src/engine/data/ictWomen.ts: the share of women among employed ICT specialists, Eurostat
// isoc_sks_itsps (sex = F, unit = PC). Download it first:
//   curl -s "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/isoc_sks_itsps?format=JSON&lang=EN&sex=F&unit=PC" -o pc.json
//   npx vite-node scripts/ictWomen.ts pc.json
// Eurostat codes UK and EL become GB and GR. Each country keeps the years it has; the game holds the first value before
// and the last after, and countries outside the table use the EU-27 series.
import { readFileSync, writeFileSync } from "node:fs";

const d = JSON.parse(readFileSync(process.argv[2], "utf8"));
const geo: Record<string, number> = d.dimension.geo.category.index,
  time: Record<string, number> = d.dimension.time.category.index,
  nt = Object.keys(time).length,
  v: Record<string, number> = d.value;
const REN: Record<string, string> = { UK: "GB", EL: "GR", EU27_2020: "EU" };
const lines: string[] = [];
for (const [g, gi] of Object.entries(geo)) {
  const pts = Object.entries(time)
    .map(([y, ti]) => [+y, v[String(gi * nt + ti)]] as const)
    .filter(([, x]) => x != null)
    .map(([y, x]) => `${y % 100 < 10 ? "0" : ""}${y % 100}:${x}`);
  if (pts.length) lines.push(`${REN[g] ?? g}|${pts.join(" ")}`);
}
writeFileSync(
  "src/engine/data/ictWomen.ts",
  `// [#126] Women as a share (%) of employed ICT specialists, Eurostat isoc_sks_itsps
// (https://ec.europa.eu/eurostat/databrowser/view/isoc_sks_itsps/default/table). Built by scripts/ictWomen.ts; do not
// edit by hand. Years are 20YY. Series break in 2011 (ISCO-88 → ISCO-08: earlier years count a broader group).
// "EU" is the EU-27 aggregate.
const RAW = \`
${lines.join("\n")}
\`;
export const ICT_WOMEN: Record<string, [number, number][]> = {};
for (const l of RAW.trim().split("\\n")) {
  const [cc, pts] = l.split("|");
  ICT_WOMEN[cc] = pts.split(" ").map((p) => {
    const [y, x] = p.split(":");
    return [2000 + +y, +x];
  });
}
`,
);
console.log(lines.length, "countries");
