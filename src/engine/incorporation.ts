// [M145] Registering a company, on Dzygar (dzygar/game/src/registration.rs, registration_page.rs): the real steps of the
// country you register in, one after the other, each with its fee and its wait. Sources in docs.ts ("incorp").
import { tr } from "../i18n/core";
import { ask } from "./ask";
import { year } from "./core";
import { FORMS } from "./data/finance";
import { homeCityOf } from "./data/offices";
import { hqCountry } from "./ledger";
import { regInfo, type Form } from "./registry";
import type { GameState } from "./types";

export interface IncStep {
  id: string;
  l: string;
  days: number;
  fee: number;
  start?: number;
  done?: number;
}
export interface Incorp {
  name: string;
  form: Form;
  cc: string;
  city: string;
  start: number;
  steps: IncStep[];
  conv?: boolean;
}

export interface RegisteringPage {
  /** where a company can be registered (Estonia too, once you're an e-resident), and the paperwork by legal form */
  places: string[];
  paths: Record<string, Record<Form, { days: number; fee: number; steps: IncStep[] }>>;
  /** money that can pay for it: before a company, yours too */
  funds: number;
  /** freelancing without a company */
  informal: {
    /** what you may earn a year */
    limit: number;
    /** what registering now would cost for the time before */
    owed: number;
    /** clients who report what they paid you, and the yearly sum above which they do */
    told: number;
    from: number;
    /** chance of an inspection in a year */
    risk: number;
    /** what the self-employed pay a month; and a cheaper start, with its months */
    scheme: string;
    fee: number;
    start: [number, number] | null;
  };
  /** months left of the cheaper start, once registered */
  flat: number | null;
  /** Estonia's e-Residency: whether you have it, and what the card costs once it exists */
  card: boolean;
  cardFee: number | null;
  /** a company there with it: its cost and days */
  online: [number, number];
}
export const registering = (s: GameState) => ask<RegisteringPage>(s, { q: "registering" });
/** the names of the self-employed schemes that aren't a country's own word */
export const schemeLabels = () => [tr("self-employed contributions")];

/** [#23] "Limited company (GmbH)": the kind of company, and its local name where you register. */
export const formLabel = (s: GameState, form: Form, cc = s.company?.cc ?? hqCountry(s)) =>
  form === "sole"
    ? tr(FORMS[0].l)
    : tr("{{kind}} ({{local}})", {
        kind: tr(FORMS[form === "llc" ? 1 : 2].l),
        local: shortForm(regInfo(cc, form, year(s), homeCityOf(s)).formName),
      });
/** "Gesellschaft mit beschränkter Haftung (GmbH)" → "GmbH" */
const shortForm = (n: string) => n.match(/\(([^()]+)\)$/)?.[1] ?? n;
