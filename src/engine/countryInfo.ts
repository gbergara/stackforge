// [#78] The Countries page: everything the game knows about a country this year, on Dzygar
// (dzygar/game/src/country_page.rs), with its notes, its legal forms and the local currency for display. Euros first.
import type { FeedMessage } from "../i18n/messages";
import { ask } from "./ask";
import { fmt$, year } from "./core";
import { CONTINENT_OF, type Continent } from "./data/atlas/parse";
import { countryOf } from "./data/countries";
import { CURRENCIES } from "./data/currency";
import { citiesIn } from "./data/offices";
import type { BuyRule } from "./data/propertyRules";
import type { ResRoute } from "./data/residence";
import type { Foreign } from "./homes";
import type { PermitRoute } from "./permits";
import { regInfo, type Form } from "./registry";
import type { GameState } from "./types";

/** "120.000 zł" or "₹2,40,000": a euro amount in the local currency at its rate, or null */
export function localStr(cc: string, fx: number | null, eur: number): string | null {
  const cur = CURRENCIES[cc];
  if (!fx || !cur) return null;
  const n = fmt$(eur * fx)
    .replace(/[^\d.,\s\u00a0\u202f−-]/g, "")
    .trim();
  return cur.after ? `${n}\u00a0${cur.sym}` : /[A-Za-z]$/.test(cur.sym) ? `${cur.sym}\u00a0${n}` : `${cur.sym}${n}`;
}
/** "€27,900 (120,000 zł)": euros first, the local amount only in brackets */
export const money = (cc: string, fx: number | null, eur: number) => {
  const l = localStr(cc, fx, eur);
  return l ? `${fmt$(eur)} (${l})` : fmt$(eur);
};

export interface CountryRow {
  cc: string;
  l: string;
  cont: Continent;
  /** tax on profits, in percent, and whether what's kept in the company pays nothing */
  cit: number;
  kept: boolean;
  ss: number;
  dev: number;
  cost: number;
  net: number;
  setup: number;
  rent: number;
  vac: number;
  eu: boolean;
  /** its currency for a euro */
  fx: number | null;
}
const continent = (cc: string): Continent => CONTINENT_OF[cc] ?? "Europe";
/** one line per country for the overview and comparisons */
export const countryRows = (s: GameState): CountryRow[] =>
  ask<Omit<CountryRow, "cont">[]>(s, { q: "countries" }).map((r) => ({ ...r, cont: continent(r.cc) }));

export interface CountryFacts {
  cit: number;
  kept: boolean;
  ss: number;
  /** gross to net at half, once and twice a regular developer's pay */
  pay: { gross: number; net: number; ss: number; tax: number; rate: number; own: boolean }[];
  /** what the self-employed pay a month, and the scheme */
  own: [number, string] | null;
  /** registering a sole trader, a limited company and a corporation; days; and a subsidiary's running costs */
  forms: [number, number, number];
  setup: number;
  entity: number;
  probation: number;
  vac: number;
  /** letting a regular developer go after some years */
  sev: { yrs: number; amt: number; months: number }[];
  /** the longest non-compete in months, and the part of pay it costs */
  nc: [number, number];
  eu: boolean;
  /** work permits for a senior developer from outside the EU (India) */
  permits: PermitRoute[];
  prices: { id: string; l: string; rent: number; price: number; desk: number; pay: number }[];
  dev: number;
  fx: number | null;
  /** what you need to go and live there */
  moving: {
    citizen: string;
    here: boolean;
    free: boolean;
    eea: boolean;
    routes: (ResRoute & { means: number; why: FeedMessage | null })[];
  };
  /** the rules for foreign buyers today, and what they mean for you: living in it, or not */
  buying: { rules: BuyRule[]; flat: [Foreign, Foreign]; house: [Foreign, Foreign]; need: BuyRule["permit"] | null } | null;
  /** the law on homes there */
  owning: { tax: FeedMessage; rent: FeedMessage; lease: FeedMessage; prepay: FeedMessage; own: boolean };
}
export const countryFacts = (s: GameState, cc: string) => ask<CountryFacts>(s, { q: "country", cc });
/** what isn't a rule: where it is, what's worth knowing, and what companies are called there */
export function countryText(s: GameState, cc: string) {
  const c = countryOf(cc),
    y = year(s);
  const form = (f: Form) => regInfo(cc, f, y, citiesIn(cc)[0]?.id ?? "");
  return {
    l: c.l,
    cont: continent(cc),
    notes: c.notes(y).filter(Boolean),
    cur: CURRENCIES[cc]?.code,
    forms: (["sole", "llc", "corp"] as const).map((f) => ({ form: f, ...form(f) })),
  };
}

/** history for the charts: one point per year from 1996 */
export const countrySeries = (s: GameState, cc: string) =>
  ask<{ y: number; cit: number; ss: number; dev: number; net: number }[]>(s, { q: "countryHistory", cc });
