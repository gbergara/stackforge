// [M79] Developer pay by country relative to Spain, in euros, since 1998: the table behind the job market, which the rules
// read (scripts/rustTables.ts). It follows real convergence (Poland, Estonia, Romania after EU entry) and currency shocks
// (Argentina 2002, the pound 2008 and 2016, the zloty 2009, the hryvnia 2014–15, the real 2015). Anchors approximate
// Eurostat/OECD average earnings in the ICT sector converted at ECB/central-bank exchange rates; years in between are
// interpolated. The market moves around it on Dzygar (dzygar/game/src/wages.rs).
import { WORLD } from "./world";
import { GNI, GNI_YEARS } from "./gni";
import { CURRENCIES } from "./currency";
import { marketPay } from "./people";

/** Developer pay relative to Spain (= 1), anchors by year. The last anchor matches today's city factors. */
export const PATH: Record<string, [number, number][]> = {
  ES: [
    [1998, 1],
    [2030, 1],
  ],
  PT: [
    [1998, 0.75],
    [2008, 0.76],
    [2013, 0.66],
    [2024, 0.8],
  ],
  FR: [
    [1998, 1.4],
    [2008, 1.38],
    [2013, 1.5],
    [2024, 1.45],
  ],
  DE: [
    [1998, 1.6],
    [2008, 1.45],
    [2013, 1.62],
    [2024, 1.55],
  ],
  GB: [
    [1998, 1.95],
    [2007, 2.05],
    [2009, 1.6],
    [2015, 2.0],
    [2017, 1.7],
    [2024, 1.8],
  ],
  IT: [
    [1998, 1.0],
    [2008, 0.98],
    [2013, 1.0],
    [2024, 0.95],
  ],
  PL: [
    [1998, 0.34],
    [2001, 0.4],
    [2004, 0.37],
    [2008, 0.53],
    [2009, 0.43],
    [2014, 0.48],
    [2024, 0.65],
  ],
  EE: [
    [1998, 0.26],
    [2004, 0.32],
    [2008, 0.46],
    [2010, 0.4],
    [2017, 0.52],
    [2024, 0.6],
  ],
  RO: [
    [1998, 0.2],
    [2007, 0.32],
    [2009, 0.28],
    [2017, 0.42],
    [2024, 0.55],
  ],
  UA: [
    [1998, 0.2],
    [2008, 0.32],
    [2009, 0.27],
    [2013, 0.38],
    [2015, 0.26],
    [2021, 0.42],
    [2022, 0.34],
    [2024, 0.35],
  ],
  IN: [
    [1998, 0.16],
    [2008, 0.24],
    [2013, 0.21],
    [2024, 0.3],
  ],
  MX: [
    [1998, 0.32],
    [2008, 0.42],
    [2009, 0.34],
    [2017, 0.33],
    [2024, 0.45],
  ],
  AR: [
    [1998, 0.55],
    [2001, 0.55],
    [2002, 0.2],
    [2011, 0.42],
    [2014, 0.32],
    [2018, 0.3],
    [2019, 0.24],
    [2024, 0.4],
  ],
  BR: [
    [1998, 0.42],
    [1999, 0.28],
    [2011, 0.55],
    [2015, 0.35],
    [2020, 0.3],
    [2024, 0.4],
  ],
  NG: [
    [1998, 0.12],
    [2014, 0.25],
    [2016, 0.17],
    [2023, 0.14],
    [2024, 0.25],
  ],
};
/** Countries whose path comes from pay surveys (above); the rest come from the atlas. */
export const SURVEYED = Object.keys(PATH);
for (const w of WORLD) PATH[w.cc] ??= w.path;
/** The paths before the floor below: cities' pay indexes are relative to these. */
export const BASE: Record<string, [number, number][]> = { ...PATH };
const interp = (pts: [number, number][], y: number) => {
  if (y <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++)
    if (y <= pts[i][0]) {
      const [y0, v0] = pts[i - 1],
        [y1, v1] = pts[i];
      return v0 + ((v1 - v0) * (y - y0)) / (y1 - y0);
    }
  return pts[pts.length - 1][1];
};

// [#86] A floor for the atlas countries from national income. Occupational pay across countries rises with income per
// head with an elasticity below one, so skilled jobs earn a larger multiple of the average in poor countries (Freeman &
// Oostendorp 2000, Occupational Wages around the World). We fit ln(a regular developer's yearly pay, €) =
// α + β·ln(GNI per capita, €) by least squares on the surveyed countries (β ≈ 0.58, R² ≈ 0.86), and an atlas country's
// path may not fall below its fitted pay, exp(α + β·ln GNI): the hand-estimated atlas paths were mostly below it.
/** GNI per capita in euros (World Bank, Atlas method, US$ at the year's dollar rate), or null without data. */
export function gniEur(cc: string, y: number) {
  const g = GNI[cc];
  if (!g) return null;
  return (
    interp(
      GNI_YEARS.map((yy, i) => [yy, g[i]] as [number, number]),
      y,
    ) / interp(CURRENCIES.US.rate!, y)
  );
}
const devYear = (cc: string, y: number) => marketPay(1, y) * 12 * interp(BASE[cc], y);
/** The least-squares fit of ln(developer pay) on ln(GNI per capita) over the surveyed countries. */
export const PAY_FIT = (() => {
  const pts: [number, number][] = [];
  for (const cc of SURVEYED)
    for (const y of GNI_YEARS) {
      const g = gniEur(cc, y);
      if (g) pts.push([Math.log(g), Math.log(devYear(cc, y))]);
    }
  const n = pts.length,
    mx = pts.reduce((a, p) => a + p[0], 0) / n,
    my = pts.reduce((a, p) => a + p[1], 0) / n;
  const b = pts.reduce((a, p) => a + (p[0] - mx) * (p[1] - my), 0) / pts.reduce((a, p) => a + (p[0] - mx) ** 2, 0),
    a = my - b * mx;
  const sse = pts.reduce((t, p) => t + (p[1] - a - b * p[0]) ** 2, 0),
    r2 = 1 - sse / pts.reduce((t, p) => t + (p[1] - my) ** 2, 0);
  return { a, b, sd: Math.sqrt(sse / (n - 2)), r2, n };
})();
/** The floor on a country's path relative to Spain in a year, or 0 without data. */
export function payFloor(cc: string, y: number) {
  const g = gniEur(cc, y);
  if (!g) return 0;
  const { a, b } = PAY_FIT;
  return Math.exp(a + b * Math.log(g)) / (marketPay(1, y) * 12);
}
for (const w of WORLD) {
  if (SURVEYED.includes(w.cc) || !GNI[w.cc]) continue;
  const ys = [...new Set([...w.path.map((p) => p[0]), ...GNI_YEARS])].sort((x, y) => x - y);
  PATH[w.cc] = ys.map((y) => [y, Math.max(interp(w.path, y), payFloor(w.cc, y))]);
}
/** Structural pay level of a country relative to Spain, at a (fractional) year. */
export const countryPath = (cc: string, y: number) => interp(PATH[cc] ?? [[1998, 0.7]], y);
