import { tr } from "../../i18n/core";
import { WORLD_CITIES } from "./world";
import { CITY_COORDS } from "./cityCoords";
import { deriveExpandedCities } from "./expandedCities";
// Office markets. Figures are typical B-grade office space around 2019 (agency market reports:
// CBRE, JLL, Cushman & Wakefield), scaled through the years by the local cycle.
export interface City {
  id: string;
  l: string;
  cc: string;
  rent: number;
  price: number;
  desk: number;
  pay: number;
  cycle: [number, number][];
  /** [#287] GeoNames region name, population and business language for expanded cities */
  region?: string;
  pop?: number;
  lang?: string;
  /** [#287] true for the GeoNames expanded dataset (derived market data, not curated anchor) */
  expanded?: boolean;
}
/** rent €/m²/month, price €/m², coworking desk €/month (2019); pay = local salaries vs Spain */
const SPAIN: [number, number][] = [
  [1998, 0.6],
  [2007, 1.15],
  [2013, 0.7],
  [2019, 1],
  [2025, 1.15],
];
const STEADY: [number, number][] = [
  [1998, 0.65],
  [2008, 0.85],
  [2013, 0.85],
  [2019, 1],
  [2025, 1.15],
];
const BOOM: [number, number][] = [
  [1998, 0.55],
  [2008, 0.75],
  [2014, 0.8],
  [2019, 1],
  [2025, 1.3],
];
// Ukraine: the 2008–09 crash and hryvnia devaluation, the 2014–15 devaluation and war in the east, then the 2022 invasion
// (Colliers and CBRE Ukraine office market reports); Kharkiv, 30 km from the border, fell furthest, Lviv took in relocated firms.
const UA: [number, number][] = [
  [1998, 0.45],
  [2008, 1.25],
  [2010, 0.7],
  [2013, 0.85],
  [2015, 0.55],
  [2019, 1],
  [2021, 1.1],
  [2022.1, 1.1],
  [2022.5, 0.6],
  [2025, 0.75],
];
const UA_WEST: [number, number][] = [
  [1998, 0.45],
  [2008, 1.15],
  [2010, 0.7],
  [2013, 0.85],
  [2015, 0.6],
  [2019, 1],
  [2021, 1.1],
  [2022.1, 1.1],
  [2022.5, 1.15],
  [2025, 1.1],
];
const UA_EAST: [number, number][] = [
  [1998, 0.45],
  [2008, 1.2],
  [2010, 0.7],
  [2013, 0.85],
  [2015, 0.5],
  [2019, 1],
  [2021, 1.05],
  [2022.1, 1.05],
  [2022.4, 0.35],
  [2025, 0.45],
];
export const CITIES: City[] = [
  { id: "bcn", l: "Barcelona", cc: "ES", rent: 18, price: 3500, desk: 250, pay: 1, cycle: SPAIN },
  { id: "mad", l: "Madrid", cc: "ES", rent: 20, price: 3800, desk: 260, pay: 1.05, cycle: SPAIN },
  { id: "vlc", l: "Valencia", cc: "ES", rent: 11, price: 1800, desk: 170, pay: 0.9, cycle: SPAIN },
  { id: "lis", l: "Lisbon", cc: "PT", rent: 18, price: 3500, desk: 220, pay: 0.8, cycle: BOOM },
  { id: "ber", l: "Berlin", cc: "DE", rent: 28, price: 5000, desk: 300, pay: 1.55, cycle: BOOM },
  { id: "lon", l: "London", cc: "GB", rent: 60, price: 12000, desk: 550, pay: 1.8, cycle: STEADY },
  { id: "par", l: "Paris", cc: "FR", rent: 40, price: 8000, desk: 420, pay: 1.45, cycle: STEADY },
  { id: "krk", l: "Kraków", cc: "PL", rent: 15, price: 2200, desk: 160, pay: 0.65, cycle: BOOM },
  { id: "tll", l: "Tallinn", cc: "EE", rent: 13, price: 2200, desk: 170, pay: 0.6, cycle: BOOM },
  { id: "iev", l: "Kyiv", cc: "UA", rent: 12, price: 1500, desk: 120, pay: 0.35, cycle: UA },
  { id: "lwo", l: "Lviv", cc: "UA", rent: 8, price: 1000, desk: 90, pay: 0.3, cycle: UA_WEST },
  { id: "hrk", l: "Kharkiv", cc: "UA", rent: 7, price: 750, desk: 70, pay: 0.31, cycle: UA_EAST },
  { id: "blr", l: "Bangalore", cc: "IN", rent: 6, price: 900, desk: 90, pay: 0.3, cycle: BOOM },
  { id: "mex", l: "Mexico City", cc: "MX", rent: 18, price: 1800, desk: 200, pay: 0.45, cycle: STEADY },
  { id: "bue", l: "Buenos Aires", cc: "AR", rent: 15, price: 2000, desk: 160, pay: 0.4, cycle: STEADY },
];
CITIES.push(
  ...WORLD_CITIES.map((c) => ({
    id: c.id,
    l: c.l,
    cc: c.cc,
    rent: c.rent,
    price: c.price,
    desk: c.desk,
    pay: c.pay,
    cycle: { SPAIN, STEADY, BOOM, UA, UA_WEST, UA_EAST }[c.cycle],
  })),
);
// [#287] Wider town dataset: derive market fields from the 321 curated anchors with inverse-distance weighting.
{
  const anchors = CITIES.map((c) => {
    const [lat, lon] = CITY_COORDS[c.id] ?? [0, 0];
    return { id: c.id, cc: c.cc, lat, lon, rent: c.rent, price: c.price, desk: c.desk, pay: c.pay, cycle: c.cycle };
  });
  CITIES.push(...deriveExpandedCities(anchors));
}
const CITY_BY_ID = new Map(CITIES.map((c) => [c.id, c] as const)),
  CITY_BY_CC = new Map<string, City[]>();
for (const c of CITIES) {
  const list = CITY_BY_CC.get(c.cc);
  if (list) list.push(c);
  else CITY_BY_CC.set(c.cc, [c]);
}
export const cityById = (id: string): City => CITY_BY_ID.get(id)!;
/** [#287] Cached cities of a country (never refilter the full expanded list in hot loops). */
export const citiesIn = (cc: string): City[] => CITY_BY_CC.get(cc) ?? [];
/** [M120] Cities sorted by country, then name (for pickers). */
export const citiesByCountry = (cname: (cc: string) => string = (c) => c) =>
  [...CITIES].sort((a, b) => cname(a.cc).localeCompare(cname(b.cc)) || a.l.localeCompare(b.l));
export const HOME_CITY = "bcn";
/** [M101] where you live (your home town at the start): its city and country, and its price level against Barcelona's
 * (the city pay index doubles as a price-level index, as Eurostat's comparative price levels track wages closely). */
export const homeCityOf = (s: { home?: { city?: string } }) => s.home?.city ?? HOME_CITY;
export const homeCc = (s: { home?: { city?: string } }) => cityById(homeCityOf(s)).cc;
export const priceLevel = (s: { home?: { city?: string } }) => cityById(homeCityOf(s)).pay;
/** m² per desk, including meeting rooms and kitchen (typical planning ratio 8–12). */
export const M2_PER_DESK = 10;
export const CONDITION = [
  { min: 0, l: "Needs work", f: 0.75 },
  { min: 55, l: "Ready to use", f: 1 },
  { min: 80, l: "Renovated", f: 1.15 },
  { min: 92, l: "Prime", f: 1.35 },
];
/** The condition names, listed so the language files get them (shown with tr(l)). */
export const conditionLabels = () => [tr("Needs work"), tr("Ready to use"), tr("Renovated"), tr("Prime")];
export const condOf = (c: number) => [...CONDITION].reverse().find((x) => c >= x.min)!;

/** [#76] Real coworking spaces: they turn up in their city's office market from the year they opened, under their own
 * name, priced by the city's desk rate (Noia's is set from O Coworking's own: Resident €181.50/month with VAT = €150 in
 * 2025, https://ocoworking.gal). Opening year: the site calls it new, © 2026; we assume 2025. Desks: 6 (from the space itself; the site does not list them). */
export interface RealSpace {
  city: string;
  name: string;
  from: number;
  desks: number;
  cond: number;
  url: string;
}
export const REAL_SPACES: RealSpace[] = [
  { city: "noi", name: "O Coworking", from: 2025, desks: 6, cond: 90, url: "https://ocoworking.gal" },
];
