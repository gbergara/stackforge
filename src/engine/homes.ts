import { officeName } from "./offices";
import { DISTRICTS, genericAreas } from "./data/districts";
import { pickOsmBuilding } from "./data/osm";
import { feedMsg } from "../i18n/messages";
import { tr } from "../i18n/core";
import { WORLD_CITIES } from "./data/world";
// [M77] The housing market: listings in named neighbourhoods of your city and of the cities where you have offices.
// A listing's price and rent are the market price per m² (INE/MITMA, Spain) × its size, × the neighbourhood (hedonic
// pricing, Rosen 1974), × its condition, × the city (relative to Barcelona, from office prices and rents).
import type { GameState } from "./types";
import { feed, rng, uid } from "./core";
import { officeCap, desksUsed, deskNeed } from "./offices";
import { HOMES } from "./data/life";
import { CITIES, HOME_CITY, cityById, condOf } from "./data/offices";

export interface HomeListing {
  id: string;
  /** [#270] precomputed OpenStreetMap building id */
  osmId?: string;
  /** [#270] rooms and bathrooms derived from type + m² */
  rooms?: number;
  baths?: number;
  type: string;
  city: string;
  area: string;
  m2: number;
  cond: number;
  f: number;
  fr: number;
  sale: boolean;
  expires: number /** [M122] a motivated seller: this share under market */;
  hot?: number /** [M122] day listed */;
  since?: number /** [M125] found by this agency, for this brief */;
  via?: string;
  brief?: string;
}
/** Neighbourhoods and their price factor. Houses sit in the leafy suburbs. */
const AREAS: Record<string, [string, number][]> = {
  bcn: [
    ["Sarrià", 1.4],
    ["Eixample", 1.25],
    ["Les Corts", 1.2],
    ["El Born", 1.2],
    ["Gràcia", 1.15],
    ["Poblenou", 1.1],
    ["Sant Martí", 1],
    ["Sants", 0.95],
    ["El Clot", 0.95],
    ["Sant Andreu", 0.9],
    ["Horta", 0.85],
    ["Nou Barris", 0.75],
    ["L'Hospitalet", 0.75],
    ["Badalona", 0.75],
  ],
  mad: [
    ["Salamanca", 1.4],
    ["Chamberí", 1.25],
    ["Malasaña", 1.15],
    ["Lavapiés", 1],
    ["Arganzuela", 1],
    ["Carabanchel", 0.75],
    ["Vallecas", 0.7],
  ],
  krk: [
    ["Stare Miasto", 1.3],
    ["Kazimierz", 1.2],
    ["Zabłocie", 1.05],
    ["Podgórze", 1],
    ["Krowodrza", 0.95],
    ["Nowa Huta", 0.7],
  ],
  tll: [
    ["Kadriorg", 1.35],
    ["Kesklinn", 1.25],
    ["Kalamaja", 1.2],
    ["Kristiine", 0.95],
    ["Mustamäe", 0.8],
    ["Lasnamäe", 0.7],
  ],
  iev: [
    ["Pechersk", 1.4],
    ["Podil", 1.2],
    ["Shevchenkivskyi", 1.15],
    ["Obolon", 0.9],
    ["Troieshchyna", 0.7],
  ],
  lwo: [
    ["Old Town", 1.3],
    ["Franko", 1.1],
    ["Lychakiv", 1],
    ["Sykhiv", 0.75],
  ],
  hrk: [
    ["Centre", 1.3],
    ["Nauky Avenue", 1.15],
    ["Kholodna Hora", 0.95],
    ["Oleksiivka", 0.9],
    ["Saltivka", 0.7],
  ],
};
const HOUSE_AREAS: Record<string, [string, number][]> = {
  bcn: [
    ["Sant Cugat", 1.15],
    ["Castelldefels", 1.0],
    ["Sabadell", 0.7],
  ],
  mad: [
    ["Pozuelo", 1.3],
    ["Las Rozas", 1.1],
    ["Getafe", 0.75],
  ],
};
const areasOf = (city: string, house: boolean) =>
  (house && HOUSE_AREAS[city]) ||
  AREAS[city] ||
  DISTRICTS[city] || // [#91]
  WORLD_CITIES.find((c) => c.id === city)?.areas ||
  genericAreas(cityById(city).cc);
/** Price and rent of a city relative to Barcelona. */
export const cityPriceF = (city: string) => cityById(city).price / cityById(HOME_CITY).price;
export const cityRentF = (city: string) => cityById(city).rent / cityById(HOME_CITY).rent;
export const homeCity = (s: GameState) => s.home.city ?? HOME_CITY;
/** Cities with a housing market for you: where you live, and where you have offices. */
export const homeCities = (s: GameState) =>
  [...new Set([homeCity(s), ...s.offices.map((o) => o.city), ...(s.homeLook ?? [])])].filter((c) => CITIES.some((x) => x.id === c));
/** [M120] Look at homes in any city (like offices): it joins your markets (up to 6 extra cities) with fresh listings. */
export function lookHomes(s: GameState, city: string): string {
  if (!CITIES.some((c) => c.id === city)) return "";
  const had = homeCities(s).includes(city);
  s.homeLook = [...(s.homeLook ?? []).filter((c) => c !== city), city].slice(-6);
  if (!had || !(s.homeMarket ?? []).some((l) => l.city === city)) {
    s.homeMarket ??= [];
    for (let i = 0; i < 6; i++) s.homeMarket.push(makeHomeListing(s, city));
  }
  return "";
}

/** [#270] Rooms/bathrooms from type and m² (realistic Spanish dwelling layout): studio 1; flat/attic
 * clamp(round((m2 - 20) / 28), 1, 6); house clamp(round((m2 - 25) / 27), 3, 7); baths 1–3 by size. */
export function roomsOf(type: string, m2: number) {
  const size = Math.max(0, m2);
  let rooms: number, baths: number;
  if (type === "room" || type === "studio") {
    rooms = 1;
    baths = 1;
  } else if (type === "house") {
    rooms = Math.max(3, Math.min(7, Math.round((size - 25) / 27)));
    baths = size >= 180 ? 3 : 2;
  } else {
    rooms = Math.max(1, Math.min(6, Math.round((size - 20) / 28)));
    baths = size >= 140 ? 2 : 1;
  }
  return { rooms, baths };
}
export function makeHomeListing(s: GameState, city?: string): HomeListing {
  const r = rng(s),
    cities = homeCities(s);
  const c = city ?? (r.chance(0.6) ? homeCity(s) : r.pick(cities));
  const types = HOMES.filter((h) => !h.parents),
    h = r.pick(types);
  const [area, af] = r.pick(areasOf(c, h.id === "house"));
  const m2 = h.id === "room" ? h.m2 : Math.round(h.m2 * r.range(0.85, 1.2));
  const cond = Math.round(r.range(30, 95)),
    cf = 0.8 + (0.4 * cond) / 100;
  const sale = h.buy && (h.id === "house" ? r.chance(0.7) : r.chance(0.5));
  // [M122] hot deals: about 1 listing in 12 is a motivated seller (estate, divorce, relocation), 8–25% under market,
  // and goes fast (forced-sale discounts: Campbell, Giglio & Pathak 2011)
  const hot = r.chance(0.08) ? Math.round(r.range(0.08, 0.25) * 100) / 100 : undefined;
  const f = (m2 / (h.m2 || 1)) * af * cf * cityPriceF(c),
    fr = (m2 / (h.m2 || 1)) * (0.6 + 0.4 * af) * cf * cityRentF(c);
  const rb = roomsOf(h.id, m2);
  return {
    id: uid(s, "hl"),
    osmId: pickOsmBuilding(c, `${h.id}:${area}:${m2}:${cond}`, "home")?.id,
    rooms: rb.rooms,
    baths: rb.baths,
    type: h.id,
    city: c,
    area,
    m2,
    cond,
    f: hot && sale ? f * (1 - hot) : f,
    fr: hot && !sale ? fr * (1 - hot * 0.6) : fr,
    sale,
    expires: s.day + (hot ? r.int(7, 18) : r.int(21, 42)),
    hot,
    since: s.day,
  };
}
/** Weekly: new listings arrive (Poisson ≈ 3/week), old ones go. Keeps at least a few on the market. */
export function homeMarketTick(s: GameState) {
  s.homeMarket = (s.homeMarket ?? []).filter((l) => l.expires > s.day && (homeCities(s).includes(l.city) || !!l.via));
  if (s.day % 7 !== 0 && s.homeMarket.length >= 4) return;
  const r = rng(s),
    n = Math.max(4 - s.homeMarket.length, s.day % 7 === 0 ? r.poisson(3) : 0);
  for (let i = 0; i < n && s.homeMarket.length < 12; i++) s.homeMarket.push(makeHomeListing(s));
  // at least one listing in each office city
  for (const c of homeCities(s))
    if (!s.homeMarket.some((l) => l.city === c) && s.homeMarket.length < 14) s.homeMarket.push(makeHomeListing(s, c));
}
export const listingLabel = (l: { type: string; area: string; m2?: number; rooms?: number; baths?: number }) => {
  const base = HOMES.find((h) => h.id === l.type)?.l.split(",")[0] ?? "Home";
  if (!l.m2 || l.type === "room") return tr("{{home}} in {{area}}", { home: base, area: l.area });
  const rb = roomsOf(l.type, l.m2),
    rooms = l.rooms ?? rb.rooms,
    baths = l.baths ?? rb.baths;
  return tr("{{home}} · {{rooms}} rooms · {{baths}} baths · {{m2}} m² in {{area}}", {
    home: base,
    rooms,
    baths,
    m2: l.m2,
    area: l.area,
  });
};
export const condLabel = (c: number) => condOf(c).l;
/** Your home city has an office of yours: you can work there on-site or hybrid. */
export const officeNearHome = (s: GameState) => s.offices.find((o) => o.city === homeCity(s));
export function afterMove(s: GameState) {
  const me = s.people.find((p) => p.founder);
  if (!me || !s.offices.length) return "";
  const o = officeNearHome(s);
  if (!o) {
    if (me.mode !== "remote") {
      me.mode = "remote";
      s.meAutoRemote = true;
      feed(
        s,
        "",
        feedMsg("You work remotely now"),
        feedMsg("There's no office of yours in {{l}}, so you work from home.", { l: cityById(homeCity(s)).l }),
      );
    }
    return "";
  }
  // [#211] the office near your new home may be full: then you work from home until a desk is free
  if (me.office !== o.id && me.mode !== "remote" && officeCap(s, o) - desksUsed(s, o) < deskNeed(me.mode)) {
    me.office = o.id;
    me.mode = "remote";
    s.meAutoRemote = true;
    feed(
      s,
      "",
      feedMsg("You work remotely now"),
      feedMsg("{{name}} has no free desk, so you work from home until one frees up.", { name: officeName(o) }),
    );
    return "";
  }
  me.office = o.id;
  if (me.mode === "remote" && s.meAutoRemote && officeCap(s, o) - desksUsed(s, o) >= deskNeed("onsite")) {
    me.mode = "onsite";
    s.meAutoRemote = false;
    return tr(" You work at {{name}} again.", { name: officeName(o) });
  }
  return me.mode === "remote"
    ? tr(" {{name}} is close: you can work there again (your card → Manage → On-site).", { name: officeName(o) })
    : "";
}
