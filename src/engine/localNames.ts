// [#89] Local clients and employers: names in the language of the country you live and work in, built from the kits in
// data/localFirms.ts and the country's own names and places. Lists are seeded by the country code, so they're stable
// between sessions; Spain keeps its original lists.
import { CITIES } from "./data/offices";
import { WORLD_CITIES, worldOf } from "./data/world";
import { NAMES } from "./data/people";
import { MORE_NAMES } from "./data/names";
import { kitOf, firmLang, type Pattern } from "./data/localFirms";
import { regInfo } from "./registry";
import { Rng, fnv } from "./rng";

const split = (x?: string) =>
  x
    ? x
        .split(",")
        .map((v) => v.trim())
        .filter(Boolean)
    : [];
function namesOf(cc: string) {
  const m = MORE_NAMES[cc],
    w = worldOf(cc)?.names;
  const sur = [...new Set([...(NAMES[cc]?.[1] ?? []), ...split(m?.[2]), ...(w?.[2] ?? [])])];
  const first = [...new Set([...(NAMES[cc]?.[0] ?? []), ...split(m?.[0]), ...split(m?.[1]), ...(w?.[0] ?? []), ...(w?.[1] ?? [])])];
  return { sur: sur.length ? sur : ["Smith", "Novak", "Silva"], first: first.length ? first : ["Anna", "David", "Maria"] };
}
/** cities as their own people write them (the game lists them by their English names) */
const LOCAL_CITY: Record<string, string> = {
  Warsaw: "Warszawa",
  Krakow: "Kraków",
  Gothenburg: "Göteborg",
  "Mexico City": "Ciudad de México",
  Munich: "München",
  Cologne: "Köln",
  Nuremberg: "Nürnberg",
  Hanover: "Hannover",
  Lisbon: "Lisboa",
  Rome: "Roma",
  Milan: "Milano",
  Florence: "Firenze",
  Naples: "Napoli",
  Turin: "Torino",
  Venice: "Venezia",
  Prague: "Praha",
  Bucharest: "București",
  Vienna: "Wien",
  Copenhagen: "København",
  Brussels: "Bruxelles",
  "The Hague": "Den Haag",
  Seville: "Sevilla",
  Athens: "Athína",
  Zurich: "Zürich",
  Geneva: "Genève",
  Moscow: "Moskva",
  "Saint Petersburg": "Sankt-Peterburg",
  Belgrade: "Beograd",
  Antwerp: "Antwerpen",
  Ghent: "Gent",
  Bruges: "Brugge",
  Kyiv: "Kyiv",
  Chisinau: "Chișinău",
  Basel: "Basel",
  Bern: "Bern",
};
const local = (l: string) => LOCAL_CITY[l] ?? l;
function placesOf(cc: string) {
  const cities = CITIES.filter((c) => c.cc === cc).map((c) => local(c.l));
  const areas = WORLD_CITIES.filter((c) => c.cc === cc).flatMap((c) => (c.areas ?? []).map(([a]) => a));
  return { cities: cities.length ? cities : [worldOf(cc)?.l ?? cc], places: [...new Set([...areas, ...cities])] };
}
/** "GmbH", "SRL", "Ltd": the short local name of a limited company, if the registry is modelled */
function suffix(cc: string) {
  const r = regInfo(cc, "llc", 2024, "");
  return r.known ? (r.formName.match(/\(([^()]+)\)$/)?.[1] ?? "") : "";
}
function fill(r: Rng, pat: string, n: ReturnType<typeof namesOf>, p: ReturnType<typeof placesOf>) {
  const S = r.pick(n.sur);
  let T = r.pick(n.sur);
  for (let i = 0; i < 4 && T === S; i++) T = r.pick(n.sur);
  // English possessive: "Davies'", not "Davies's"
  const p0 = pat.replace("{S}'s", /s$/.test(S) ? S + "'" : S + "'s");
  return p0
    .replace("{S}", S)
    .replace("{T}", T)
    .replace("{F}", r.pick(n.first))
    .replace("{C}", r.pick(p.cities))
    .replace("{P}", local(r.pick(p.places)));
}
const cache = new Map<string, { small: [string, string][]; big: [string, string][]; emp: [string, string][] }>();
/** clients (small and big) and employers for a country: [type, name] like the Spanish lists in data/gigs.ts */
export function localFirms(cc: string) {
  const hit = cache.get(cc);
  if (hit) return hit;
  const r = new Rng(fnv("firms:" + cc)),
    n = namesOf(cc),
    p = placesOf(cc),
    k = kitOf(cc),
    suf = suffix(cc);
  const make = (list: Pattern[], times: number, legal = false) => {
    const out: [string, string][] = [],
      seen = new Set<string>();
    for (const [t, pat] of list)
      for (let i = 0; i < times * 3 && out.filter((x) => x[0] === t).length < times; i++) {
        const nm = fill(r, pat, n, p) + (legal && suf ? " " + suf : "");
        if (!seen.has(nm)) {
          seen.add(nm);
          out.push([t, nm]);
        }
      }
    return out;
  };
  const v = { small: make(k.small, 2), big: make(k.big, 1), emp: make(k.emp, 1, true) };
  cache.set(cc, v);
  return v;
}
export { firmLang };
