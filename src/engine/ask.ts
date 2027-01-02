// [#400] Asking the rules on Dzygar what a screen shows: odds, estimates, advice (dzygar/game/src/ask.rs). Nothing in the
// game changes. Who answers is plugged in: the game's kernel (src/ui/rules.ts), or the tests' (src/testPlay.ts).
import type { Okr } from "./exec";
import type { GameState, Product, RoleId, Sk } from "./types";

export type Question =
  | {
      q:
        | "funding"
        | "pricing"
        | "reliability"
        | "privacy"
        | "goals"
        | "agenda"
        | "cuts"
        | "advisor"
        | "alerts"
        | "teams"
        | "clientWork"
        | "orgs"
        | "companies"
        | "spinOuts"
        | "seats"
        | "chiefs"
        | "roleMap"
        | "rounds"
        | "firstSteps"
        | "quarters"
        | "deals"
        | "money"
        | "budget"
        | "lending"
        | "league"
        | "staff"
        | "life"
        | "legacy"
        | "banking"
        | "countries"
        | "care"
        | "stars"
        | "backOffice"
        | "paces"
        | "cutsDue"
        | "offices"
        | "cityPrices"
        | "employment"
        | "books"
        | "products"
        | "openings"
        | "research"
        | "stocks"
        | "collecting"
        | "accountants"
        | "equipment"
        | "registering"
        | "leavers"
        | "returns"
        | "pay"
        | "hiring"
        | "myJob"
        | "chances";
    }
  | { q: "person" | "asking" | "moves" | "lawsuit"; id: string }
  | { q: "jobQuote"; id: string; team: string; share: number }
  | { q: "moreTime"; id: string; days: number }
  | { q: "movers"; id: string }
  | { q: "toBuy"; down: number; years: number }
  | { q: "letWait"; id: string; ask: number }
  | { q: "homeWorth"; id?: string }
  | { q: "abroad"; cc: string }
  | { q: "outlook"; cat: string }
  | { q: "era"; stack: Product["stack"] }
  | { q: "stackFor"; cat: string; team: string | undefined }
  | { q: "hosting"; product: object; year?: number; annual?: number }
  | { q: "ways"; cc: string; mode: string; salary: number; office?: string }
  | { q: "trim"; id: string; n: number }
  | { q: "raises"; budget: number; edits: Record<string, number> }
  | { q: "raise"; id: string; pct: number }
  | { q: "markets"; role: string; level: number; from: number; shown: string[] }
  | { q: "hireCosts"; role: string; level: number }
  | { q: "terms"; role: string; lvl: number; remote: string; from?: string; office?: string; mgr?: boolean }
  | { q: "candidate"; id: string; mode: string; salary?: number }
  | { q: "rolePays"; year: number }
  | { q: "pastPay"; id: string; at: [day: number, level: number][] }
  | { q: "cityPay"; city: string }
  | { q: "payLevel"; cc: string }
  | { q: "holidayLaw"; cc: string; years: number }
  | { q: "moveOffer"; id: string; office: string; salary?: number }
  | { q: "moveAll"; from: string; to: string }
  | { q: "holidays"; cc: string; year: number }
  | { q: "due"; days: number }
  | { q: "permitRoutes"; cc: string; role: string; salary: number; dest: string; year: number }
  | { q: "offerOdds"; id: string; salary: number }
  | { q: "applicantSkills"; role: string; sk: Sk; lead: number }
  | { q: "starts"; role: string; level: number; sk: Sk }
  | { q: "cutPlan"; ids?: string[]; care: boolean }
  | { q: "severance"; cc: string; salary: number; years: number }
  | { q: "forecast"; months: number }
  | { q: "loanQuote"; id: string; amount: number; months: number }
  | { q: "rankAt"; revenue: number }
  | { q: "rivalOffices"; id: string }
  | { q: "accession" | "country" | "countryHistory"; cc: string }
  | { q: "agencies"; cc: string; city?: string }
  | { q: "homeMarket"; years: number; down: number }
  | { q: "transferCost"; from: string; to: string; amount: number }
  | { q: "taxes"; gross: number; cc?: string; year?: number }
  | { q: "events"; team?: string }
  | { q: "news"; days: number }
  | { q: "allHands"; quarter: string }
  | { q: "meeting" | "promises" }
  | { q: "teamFor"; role: RoleId; product?: string; clients: boolean }
  // what the chiefs would say before a meeting, for the tests and the bots
  | { q: "strategy" | "everything" }
  | { q: "proposals"; focus?: string }
  | { q: "steps" | "goal"; goal: Okr }
  | { q: "fits"; id: string }
  // about a product
  | { q: "launch" | "night" | "market" | "nextHire"; id: string };
type Answerer = (s: GameState, question: string) => unknown;

let answerer: Answerer = () => {
  throw new Error("nobody answers for the rules yet");
};
export const answerWith = (f: Answerer) => {
  answerer = f;
};
/** The answer, in the shape the question's caller names. It may be shared: don't change it. */
export const ask = <T>(s: GameState, question: Question) => answerer(s, JSON.stringify(question)) as T;
