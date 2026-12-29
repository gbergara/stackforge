// [#123] Where companies come from and where they open offices: a gravity model of market pull and hierarchical entry.
//  - pull of market m seen from country c: A = GDP_m ÷ d(c, m)^θ, θ = 0.9 (gravity: Tinbergen 1962; θ is the mean
//    distance elasticity of 1,467 estimates, Disdier & Head 2008); d = great-circle distance between capitals
//    (haversine), and a country's distance to itself = 0.67·√(area ÷ π) (Head & Mayer 2002).
//  - a rival competing with you in country h comes from c with probability ∝ A(h → c): big and near markets breed most.
//  - a company from c with yearly revenue R is in market m when its expected sales there, R × A(c → m) ÷ (B · A(c → c)),
//    cover the fixed cost F of running an office there (Melitz 2003); so firms enter markets in the same order, the most
//    attractive first, and bigger firms reach further (hierarchical entry: Eaton, Kortum & Kramarz 2011).
//    F = €1M a year (1998 money, +2.5% a year); B = 10, the border effect: trade within a country is about ten times what
//    distance and size predict across a border (Anderson & van Wincoop 2003, revising McCallum 1995's 22).
//  - step by step: expansion follows last year's revenue, not today's (the Uppsala model: Johanson & Vahlne 1977).
import { GEO } from "./data/geo";
import { GNI_YEARS } from "./data/gni";

export const THETA = 0.9;
export const BORDER = 10;
const R_EARTH = 6371;
const rad = (d: number) => (d * Math.PI) / 180;
/** Great-circle distance between two countries' capitals in km (haversine); within a country, 0.67·√(area/π). */
export function distKm(a: string, b: string) {
  const A = GEO[a],
    B = GEO[b];
  if (!A || !B) return Number.POSITIVE_INFINITY;
  if (a === b) return 0.67 * Math.sqrt(A.area / Math.PI);
  const dl = rad(B.lat - A.lat),
    dn = rad(B.lon - A.lon);
  const h = Math.pow(Math.sin(dl / 2), 2) + Math.cos(rad(A.lat)) * Math.cos(rad(B.lat)) * Math.pow(Math.sin(dn / 2), 2);
  return 2 * R_EARTH * Math.asin(Math.min(1, Math.sqrt(h)));
}
/** GDP in US$ bn in a (fractional) year, interpolated. */
export function gdpBn(cc: string, y: number) {
  const g = GEO[cc]?.gdp;
  if (!g) return 0;
  if (y <= GNI_YEARS[0]) return g[0];
  for (let i = 1; i < GNI_YEARS.length; i++)
    if (y <= GNI_YEARS[i]) return g[i - 1] + ((g[i] - g[i - 1]) * (y - GNI_YEARS[i - 1])) / (GNI_YEARS[i] - GNI_YEARS[i - 1]);
  return g[g.length - 1];
}
/** Gravity pull of market m seen from c. */
export const pull = (c: string, m: string, y: number) => {
  const d = distKm(c, m);
  return Number.isFinite(d) && d > 0 ? gdpBn(m, y) / Math.pow(d, THETA) : 0;
};

/** Draw a country of origin for a company competing with you in country h (u uniform in [0, 1)). */
export function originFor(h: string, y: number, u: number): string {
  const list = Object.keys(GEO).map((c) => [c, pull(h, c, y)] as const),
    tot = list.reduce((a, x) => a + x[1], 0);
  if (!tot) return h;
  let v = u * tot;
  for (const [c, w] of list) if ((v -= w) <= 0) return c;
  return h;
}

/** The yearly fixed cost of an office abroad, in euros. */
export const entryCost = (y: number) => 1e6 * Math.pow(1.025, y - 1998);

/** Markets abroad seen from c in a year, most attractive first, each with its share of home sales (pull ÷ (B·home)). */
const ladder = new Map<string, [string, number][]>();
function ladderOf(c: string, y: number) {
  const k = `${c}|${y}`;
  let l = ladder.get(k);
  if (!l) {
    const home = pull(c, c, y);
    l = home
      ? Object.keys(GEO)
          .filter((m) => m !== c)
          .map((m) => [m, pull(c, m, y) / (BORDER * home)] as [string, number])
          .sort((a, b) => b[1] - a[1])
      : [];
    ladder.set(k, l);
  }
  return l;
}
/** Countries where a company from c with yearly revenue rev (€) has offices, home first, then by pull. */
export function officesOf(c: string, rev: number, y: number): string[] {
  if (!(rev > 0)) return [c];
  const F = entryCost(y),
    out = [c];
  for (const [m, sh] of ladderOf(c, Math.floor(y))) {
    if (rev * sh < F) break;
    out.push(m);
  }
  return out;
}
