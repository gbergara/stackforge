import { DISTRICTS, genericAreas } from "./data/districts";
import { tr } from "../i18n/core";
import type { FeedText } from "../i18n/messages";
import { ask } from "./ask";
import type { Deal } from "./life";
import { WORLD_CITIES } from "./data/world";
// [M77] The housing market: listings in named neighbourhoods of your city and of the cities where you have offices.
// A listing's price and rent are the market price per m² (INE/MITMA, Spain) × its size, × the neighbourhood (hedonic
// pricing, Rosen 1974), × its condition, × the city (relative to Barcelona, from office prices and rents).
import type { GameState } from "./types";
import { HOMES } from "./data/life";
import { HOME_CITY, cityById, condOf } from "./data/offices";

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
export const HOUSE_AREAS: Record<string, [string, number][]> = {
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
export const areasOf = (city: string, house: boolean) =>
  (house && HOUSE_AREAS[city]) ||
  AREAS[city] ||
  DISTRICTS[city] || // [#91]
  WORLD_CITIES.find((c) => c.id === city)?.areas ||
  genericAreas(cityById(city).cc);
export const homeCity = (s: GameState) => s.home.city ?? HOME_CITY;

/** What stops a buyer from abroad, and what the law adds to the price. */
export interface Foreign {
  ban: string | null;
  permit: string | null;
  /** the permit is on its way, or you hold it */
  pending: boolean;
  held: boolean;
  tax: number;
}
export interface HomeOffer {
  /** a month's rent, and what the city asks on average for a home this size: to buy, or a month's rent */
  rent: number;
  usual: number;
  /** what living there does to your morale */
  morale: number;
  /** why you can't move to that country */
  stuck: FeedText | null;
  /** money you need to move in, and why the bank won't let you keep the home you own */
  need: number;
  keep: FeedText | null;
  sale:
    | (Deal & {
        law: FeedText | null;
        foreign: Foreign;
        /** to let: the rent, its costs, and what's left before tax */
        invest: Deal & { rent: number; costs: number; gross: number; cash: number; law: FeedText | null };
      })
    | null;
}
/** Homes on the market, and how you'd pay for them with a mortgage of some years and a part down. */
export const homeMarket = (s: GameState, years: number, down: number) =>
  ask<{ cities: string[]; listings: Record<string, HomeOffer> }>(s, { q: "homeMarket", years, down });

export const listingLabel = (l: { type: string; area: string; m2?: number; rooms?: number; baths?: number }) => {
  const home = tr(HOMES.find((h) => h.id === l.type)?.l.split(",")[0] ?? "Home"),
    area = tr(l.area);
  if (!l.m2 || !l.rooms || l.type === "room") return tr("{{home}} in {{area}}", { home, area });
  return tr("{{home}} · {{rooms}} rooms · {{baths}} baths · {{m2}} m² in {{area}}", {
    home,
    rooms: l.rooms,
    baths: l.baths ?? 1,
    m2: l.m2,
    area,
  });
};
export const condLabel = (c: number) => condOf(c).l;
