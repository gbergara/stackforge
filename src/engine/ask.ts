// [#400] Asking the rules on Dzygar what a screen shows: odds, estimates, advice (dzygar/game/src/ask.rs). Nothing in the
// game changes. Who answers is plugged in: the game's kernel (src/ui/rules.ts), or the tests' (src/testPlay.ts).
import type { Okr } from "./exec";
import type { GameState, RoleId } from "./types";

export type Question =
  | {
      q:
        | "funding"
        | "reliability"
        | "privacy"
        | "goals"
        | "agenda"
        | "cuts"
        | "advisor"
        | "alerts"
        | "teams"
        | "seats"
        | "firstSteps"
        | "quarters"
        | "deals"
        | "money"
        | "budget"
        | "lending"
        | "league";
    }
  | { q: "forecast"; months: number }
  | { q: "loanQuote"; id: string; amount: number; months: number }
  | { q: "rankAt"; revenue: number }
  | { q: "rivalOffices"; id: string }
  | { q: "news"; days: number }
  | { q: "allHands"; quarter: string }
  | { q: "teamFor"; role: RoleId; product?: string; clients: boolean }
  // what the chiefs would say before a meeting, for the tests and the bots
  | { q: "strategy" | "everything" }
  | { q: "proposals"; focus?: string }
  | { q: "steps" | "goal"; goal: Okr }
  // about a product
  | { q: "launch" | "market" | "nextHire"; id: string };
type Answerer = (s: GameState, question: string) => unknown;

let answerer: Answerer = () => {
  throw new Error("nobody answers for the rules yet");
};
export const answerWith = (f: Answerer) => {
  answerer = f;
};
/** The answer, in the shape the question's caller names. It may be shared: don't change it. */
export const ask = <T>(s: GameState, question: Question) => answerer(s, JSON.stringify(question)) as T;
