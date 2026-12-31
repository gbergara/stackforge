// [M123] How people are employed, on Dzygar (dzygar/game/src/employment_page.rs, employment.rs, hiring.rs): your companies
// abroad, everyone's contract and its risks, and the companies that employ people for you. The countries' rules and the
// providers are data that feeds its tables.
import { tr, kept } from "../i18n/core";
import type { FeedMessage } from "../i18n/messages";
import { ask } from "./ask";
import type { GameState, Person } from "./types";

export type Eng = "employee" | "contractor" | "freelance" | "eor";
export const ENG_L: Record<Eng, string> = {
  employee: "Employee",
  contractor: "Contractor",
  freelance: "Freelancer",
  eor: "Through an EOR",
};
/** [#146] The labels above, for the language files (shown through tx()). */
export const engLabels = () => [tr("Employee"), tr("Contractor"), tr("Freelancer"), tr("Through an EOR"), tr("EOR")];

// ---------- countries ----------
/** How hard a country comes down on disguised employment (0 lenient … 1 strict), by year. */
export const STRICT: Record<string, [number, number][]> = {
  ES: [
    [1998, 0.6],
    [2018, 0.75],
    [2021, 0.9],
  ],
  FR: [[1998, 0.85]],
  DE: [[1998, 0.8]],
  IT: [[1998, 0.7]],
  PT: [
    [1998, 0.6],
    [2023, 0.8],
  ],
  NL: [
    [1998, 0.5],
    [2016, 0.6],
    [2025, 0.8],
  ],
  BE: [[1998, 0.6]],
  AT: [[1998, 0.7]],
  CH: [[1998, 0.6]],
  SE: [[1998, 0.5]],
  DK: [[1998, 0.45]],
  NO: [[1998, 0.55]],
  FI: [[1998, 0.5]],
  IE: [[1998, 0.5]],
  GB: [
    [1998, 0.25],
    [2000, 0.35],
    [2017, 0.45],
    [2021, 0.65],
  ],
  US: [
    [1998, 0.3],
    [2019, 0.55],
  ],
  CA: [[1998, 0.4]],
  AU: [[1998, 0.45]],
  NZ: [[1998, 0.4]],
  PL: [[1998, 0.2]],
  UA: [[1998, 0.1]],
  RO: [[1998, 0.3]],
  BG: [[1998, 0.3]],
  EE: [[1998, 0.3]],
  LV: [[1998, 0.3]],
  LT: [[1998, 0.35]],
  CZ: [[1998, 0.35]],
  SK: [[1998, 0.35]],
  HU: [[1998, 0.35]],
  RS: [
    [1998, 0.2],
    [2020, 0.4],
  ],
  HR: [[1998, 0.4]],
  GR: [[1998, 0.5]],
  TR: [[1998, 0.4]],
  IL: [[1998, 0.5]],
  BR: [[1998, 0.75]],
  AR: [[1998, 0.75]],
  MX: [
    [1998, 0.5],
    [2021, 0.7],
  ],
  CO: [[1998, 0.55]],
  CL: [[1998, 0.55]],
  IN: [[1998, 0.25]],
  PH: [[1998, 0.25]],
  VN: [[1998, 0.3]],
  CN: [[1998, 0.5]],
  JP: [[1998, 0.45]],
  KR: [[1998, 0.5]],
  SG: [[1998, 0.3]],
  AE: [[1998, 0.3]],
  ZA: [[1998, 0.5]],
  RU: [[1998, 0.35]],
  BY: [[1998, 0.2]],
  GE: [[1998, 0.15]],
  AM: [[1998, 0.15]],
};
export interface Provider {
  id: string;
  name: string;
  from: number;
  tag: string;
  color: string;
  /** monthly fee per employed person, € (in the year it starts; falls ~2%/year as the market matures) */ fee: number;
  /** countries covered: the n biggest talent pools */ n: number;
  /** payroll quality: chance a month goes smoothly */ q: number;
  /** contractor management, € per contractor a month (0 = not offered) */ cm: number;
  /** owns its entities (not a partner network): it takes on the legal risk */ own: boolean;
  note: string;
}
export const PROVIDERS: Provider[] = [
  {
    id: "meridian",
    name: "Meridian Payroll Partners",
    from: 1998,
    tag: "MP",
    color: "#7c8db5",
    fee: 950,
    n: 25,
    q: 0.93,
    cm: 0,
    own: false,
    note: kept("The old way: a network of local payroll firms. Expensive and slow to answer, but it covers the main markets."),
  },
  {
    id: "globehire",
    name: "Globehire",
    from: 2012,
    tag: "GH",
    color: "#3aa6a0",
    fee: 650,
    n: 110,
    q: 0.97,
    cm: 0,
    own: true,
    note: kept("The first global platform with its own entities. Reliable; enterprise prices."),
  },
  {
    id: "borderless",
    name: "Borderless HQ",
    from: 2019,
    tag: "BH",
    color: "#6c5ce7",
    fee: 549,
    n: 150,
    q: 0.95,
    cm: 39,
    own: false,
    note: kept("Huge coverage and a slick app; contractor management too. Some countries through partners."),
  },
  {
    id: "anywhere",
    name: "Anywhere Employ",
    from: 2019,
    tag: "AE",
    color: "#00b894",
    fee: 599,
    n: 85,
    q: 0.985,
    cm: 29,
    own: true,
    note: kept("Owns every entity it uses: the safest choice, with fewer countries."),
  },
  {
    id: "lowfee",
    name: "LowFee EOR",
    from: 2021,
    tag: "LF",
    color: "#e17055",
    fee: 349,
    n: 45,
    q: 0.88,
    cm: 0,
    own: false,
    note: kept("Cheapest per head. Payroll mistakes are more common."),
  },
];
export const providerById = (id?: string) => PROVIDERS.find((p) => p.id === id);

/** A company of yours in a country, its own or one you bought. */
export interface Entity {
  cc: string;
  kind: "hq" | "sub";
  ready: number;
  /** the company you bought it with */
  acq: string | null;
  /** your employees there, and what it costs to keep */
  staff: number;
  upkeep: number | null;
}
/** Someone's contract. */
export interface Contract {
  eng: Eng;
  /** the country whose labour law applies, and where a new contract would be */
  cc: string;
  at: string;
  /** what you pay in social security, as a part of their pay, and what they cost a month */
  rate: number;
  cost: number;
  /** chance a year of being taken for an employee, whether that is a lot, why, and what it would cost */
  risk: number;
  risky: boolean;
  why: FeedMessage[];
  exposure: number;
}
export interface EmploymentPage {
  entities: Entity[];
  /** by person */
  staff: Record<string, Contract>;
  /** the companies that employ people for you: how many, for how much a head, and in how many countries */
  services: { id: string; on: boolean; heads: number; fee: number; countries: number }[];
  /** by country: whether you can employ people yourself, who else can, and what a contractor asks for the same pay */
  offered: Record<string, { own: boolean; by: string[]; contractor: number }>;
  /** someone in Legal or People can handle contracts, and how much of the legal work is covered (0 to 1) */
  handled: boolean;
  legal: number;
  /** Ukraine's minimum wage a month, in euros: what Diia City's contribution goes by */
  minimumUA: number;
}
export const employment = (s: GameState) => ask<EmploymentPage>(s, { q: "employment" });
/** How someone who works for you is employed. */
export const contractOf = (s: GameState, p: { id: string }) => employment(s).staff[p.id];
export const legalCov = (s: GameState) => employment(s).legal;
/** Contractors at real risk. */
export const atRisk = (s: GameState): Person[] => s.people.filter((p) => contractOf(s, p).risky);
export const hasEntity = (s: GameState, cc: string, ready = true) =>
  employment(s).entities.some((e) => e.cc === cc && (!ready || e.ready <= s.day));

/** Employing people in a country: through a company of your own, or someone else's. */
export interface Abroad {
  /** you have a company there, or one on its way; or could register one */
  have: boolean;
  open: boolean;
  cost: number;
  days: number;
  upkeep: number;
  /** employers' social security, as a part of pay; and months of probation */
  security: number;
  probation: number;
  /** how closely contractors are inspected, from 0 to 1, and in a word */
  strict: number;
  called: FeedMessage;
  /** the companies that can employ people there for you */
  by: string[];
  /** what registering each legal form costs: a sole trader, a limited company, a corporation */
  forms: [number, number, number];
}
export const abroad = (s: GameState, cc: string) => ask<Abroad>(s, { q: "abroad", cc });

/** A legal way to take someone on, with its monthly cost. */
export interface EngOption {
  eng: Eng;
  ok: boolean;
  why: FeedMessage | null;
  cost: number;
  provider: string | null;
  note: FeedMessage;
}
/** Every one of them for someone living in `cc` who'll work `mode`, for a salary of `salary`. */
export const engOptions = (s: GameState, cc: string, mode: "onsite" | "hybrid" | "remote", salary: number, office?: string) =>
  ask<EngOption[]>(s, { q: "ways", cc, mode, salary, office });
