import { tr, kept } from "../i18n/core";
// [M125] Estate agents. You pick an agency (each with its own terms) and give it a brief; after a few days it
// brings a shortlist. Models:
//  · search: the agent screens `pool` candidates in the area (search theory, Stigler 1961: more search = better best offer)
//  · hard limits first (satisficing, Simon 1955), then additive multi-attribute utility (MAUT, Keeney & Raiffa 1976)
//    U = Σ wᵢ·uᵢ(x), each uᵢ min–max scaled across the candidates
//  · the agent judges with noise: Û = U + N(0, σ), σ = 0.3·(1 − skill) (Thurstone 1927, case V)
//  · negotiation: price × (1 − neg·U(0.5,1.5)); off-market stock comes in at a forced-sale discount (Campbell, Giglio & Pathak 2011)
//  · fees: European norms (flat fees and retainers move with each country's pay, see localAgency): buyer's agent 2–5% of the price, renter one month's rent; commercial tenant reps are
//    paid by the landlord, so they charge you a retainer. Exclusive agreements: if you close anything of that kind in the
//    brief's area while it runs, the fee is due anyway (that's what exclusivity means).
import type { GameState } from "./types";
import { year } from "./core";
import { cityById } from "./data/offices";
import { HOMES } from "./data/life";
import { priceOf, rentOf } from "./life";
import { homeCity, type HomeListing } from "./homes";
import { idx } from "./pit";
import { localFirms } from "./localNames";
import { firmLang } from "./data/localFirms";
import type { OfficeListing } from "./types";

export type AgKind = "home" | "office";
export interface Agency {
  id: string;
  name: string;
  tag: string;
  color: string;
  from: number;
  kinds: AgKind[];
  reach: "city" | "country" | "world";
  /** success fee: share of the price when buying; months of rent when renting */
  buyFee: number;
  rentFee: number;
  flat?: number;
  retainer: number;
  days: [number, number];
  pool: number;
  skill: number;
  neg: number;
  offMkt: number;
  excl: number;
  note: string;
}
export const AGENCIES: Agency[] = [
  {
    id: "barrio",
    name: "Barrio Fincas",
    tag: "BF",
    color: "#b7791f",
    from: 1990,
    kinds: ["home", "office"],
    reach: "city",
    buyFee: 0.03,
    rentFee: 1,
    retainer: 0,
    days: [10, 20],
    pool: 8,
    skill: 0.55,
    neg: 0.02,
    offMkt: 0.1,
    excl: 0,
    note: kept("The high-street agency round the corner. Knows the neighbourhood and the owners; slow and small, but no upfront fee."),
  },
  {
    id: "cardinal",
    name: "Cardinal Estates",
    tag: "CE",
    color: "#7c3aed",
    from: 1990,
    kinds: ["home", "office"],
    reach: "country",
    buyFee: 0.05,
    rentFee: 1.5,
    retainer: 600,
    days: [7, 14],
    pool: 20,
    skill: 0.85,
    neg: 0.05,
    offMkt: 0.35,
    excl: 60,
    note: kept("Premium buyer's agent. Off-market homes and tough negotiators. Expensive, and exclusive for 60 days."),
  },
  {
    id: "atlas",
    name: "Atlas Tenant Advisors",
    tag: "AT",
    color: "#0e7490",
    from: 1990,
    kinds: ["office"],
    reach: "world",
    buyFee: 0.02,
    rentFee: 0,
    retainer: 1500,
    days: [14, 30],
    pool: 30,
    skill: 0.9,
    neg: 0.08,
    offMkt: 0.25,
    excl: 90,
    note: kept(
      "Corporate tenant representation, any country. The landlord pays their commission; you pay a retainer. Best at lease terms.",
    ),
  },
  {
    id: "relocate",
    name: "Relocate Global",
    tag: "RG",
    color: "#2563eb",
    from: 2001,
    kinds: ["home"],
    reach: "world",
    buyFee: 0.04,
    rentFee: 1,
    retainer: 800,
    days: [10, 21],
    pool: 15,
    skill: 0.75,
    neg: 0.03,
    offMkt: 0.15,
    excl: 0,
    note: kept("Relocation specialists: a home anywhere in the world, viewings done for you. A fee up front."),
  },
  {
    id: "pisoya",
    name: "PisoYa",
    tag: "PY",
    color: "#e11d48",
    from: 2006,
    kinds: ["home", "office"],
    reach: "country",
    buyFee: 0,
    rentFee: 0,
    flat: 490,
    retainer: 0,
    days: [3, 7],
    pool: 40,
    skill: 0.35,
    neg: 0,
    offMkt: 0,
    excl: 0,
    note: kept("Online agency: a flat fee if you close, and fast. Filters by numbers, so it misjudges condition and feel. No haggling."),
  },
  {
    id: "brickdata",
    name: "BrickData",
    tag: "BD",
    color: "#059669",
    from: 2022,
    kinds: ["home", "office"],
    reach: "world",
    buyFee: 0.015,
    rentFee: 0.5,
    retainer: 0,
    days: [2, 4],
    pool: 60,
    skill: 0.8,
    neg: 0.02,
    offMkt: 0.05,
    excl: 0,
    note: kept("Data-driven search across every listing and price history. Quick, cheap and good, but little off-market stock."),
  },
];
/** [#91] online agencies by language: a made-up brand in the local words for "home" and "now" */
const ONLINE: Record<string, string> = {
  en: "MoveDirect",
  us: "HomeNow",
  es: "PisoYa",
  pt: "CasaJá",
  fr: "LogisVite",
  de: "WohnDirekt",
  it: "CasaSubito",
  nl: "HuisNu",
  pl: "DomTeraz",
  ro: "CasaAcum",
  et: "KoduKohe",
  uk: "DomZaraz",
  ru: "DomSeichas",
  sv: "BostadNu",
  cs: "BytHned",
  hu: "LakásMost",
  tr: "EvHemen",
};
const initials = (n: string) => (n.match(/\p{Lu}/gu) ?? [n[0]]).slice(0, 2).join("");
/** [#91] An agency as it is in that country: local agencies (the high-street one and the online one) take local names;
 * flat fees and retainers move with the country's pay (the pay index used for every other local amount, pit.ts idx);
 * percentage fees stay as they are. Spain keeps the originals. */
export function localAgency(ag: Agency, cc: string, y: number): Agency {
  if (cc === "ES") return ag;
  const k = idx(cc, y) / idx("ES", y),
    money = (v: number) => (v ? Math.max(50, Math.round((v * k) / 10) * 10) : 0);
  let name = ag.name;
  if (ag.id === "barrio") name = localFirms(cc).small.find(([t]) => t === "real-estate agency")?.[1] ?? name;
  else if (ag.id === "pisoya") name = ONLINE[firmLang(cc)] ?? name;
  return {
    ...ag,
    name,
    tag: name === ag.name ? ag.tag : initials(name),
    flat: ag.flat ? money(ag.flat) : ag.flat,
    retainer: money(ag.retainer),
  };
}
/** an agency; with a country, as it is there */
export const agencyById = (id?: string, cc?: string, y = 2024) => {
  const a = AGENCIES.find((x) => x.id === id);
  return a && cc ? localAgency(a, cc, y) : a;
};
export const agenciesNow = (s: GameState, kind?: AgKind, cc?: string) =>
  AGENCIES.filter((a) => a.from <= year(s) && (!kind || a.kinds.includes(kind))).map((a) => (cc ? localAgency(a, cc, year(s)) : a));

export interface BriefW {
  price: number;
  morale: number;
  cond: number;
  size: number;
}
export interface Brief {
  id: string;
  ag: string;
  kind: AgKind;
  deal: "buy" | "rent";
  cc: string;
  city?: string;
  /** most you'd pay: price to buy, monthly rent to rent */
  max?: number;
  minSize?: number;
  minCond?: number;
  w: BriefW;
  at: number;
  due: number;
  done?: boolean;
  found?: string[];
  until: number;
}

/** Can this agency search there? A city agency only in cities you know (home, offices); a country one in its country. */
export function canSearch(s: GameState, ag: Agency, cc: string, city?: string) {
  if (ag.reach === "world") return "";
  const here = cityById(homeCity(s));
  if (ag.reach === "country" && cc !== here.cc && !s.offices.some((o) => cityById(o.city).cc === cc))
    return tr("{{name}} only works in countries where you live or have an office.", { name: ag.name });
  if (ag.reach === "city" && (!city || (city !== here.id && !s.offices.some((o) => o.city === city))))
    return tr("{{name}} only works in a city where you live or have an office: pick one.", { name: ag.name });
  return "";
}

/** The things a brief scores: price (lower is better), morale, condition, size. */
export function attrs(s: GameState, l: HomeListing | OfficeListing, kind: AgKind, deal: "buy" | "rent" = "rent") {
  if (kind === "home") {
    const h = l as HomeListing,
      t = HOMES.find((x) => x.id === h.type)!;
    return {
      price: h.sale ? priceOf(s, h.type) * h.f : rentOf(s, h.type) * h.fr,
      morale: t.mor + Math.round((h.cond - 60) / 20),
      cond: h.cond,
      size: h.m2,
    };
  }
  const o = l as OfficeListing;
  return {
    price: deal === "buy" ? o.price : o.kind === "cowork" ? o.rent * o.desks : o.rent,
    morale: (o.kind === "office" ? 4 : 2) + (o.cond - 60) / 10,
    cond: o.cond,
    size: o.desks,
  };
}
/** MAUT score of each candidate, min–max scaled across the set. */
export function maut(xs: { price: number; morale: number; cond: number; size: number }[], w: BriefW) {
  const keys = ["price", "morale", "cond", "size"] as const,
    tw = keys.reduce((a, k) => a + w[k], 0) || 1;
  const lo = Object.fromEntries(keys.map((k) => [k, Math.min(...xs.map((x) => x[k]))])),
    hi = Object.fromEntries(keys.map((k) => [k, Math.max(...xs.map((x) => x[k]))]));
  return xs.map(
    (x) =>
      keys.reduce((a, k) => {
        const span = hi[k] - lo[k];
        const u = span ? (x[k] - lo[k]) / span : 0.5;
        return a + w[k] * (k === "price" ? 1 - u : u);
      }, 0) / tw,
  );
}

/** What the agency charges on a deal of this value (price or monthly rent). */
export function successFee(ag: Agency, deal: "buy" | "rent", v: number) {
  if (ag.flat) return ag.flat;
  return Math.round(deal === "buy" ? v * ag.buyFee : v * ag.rentFee);
}
