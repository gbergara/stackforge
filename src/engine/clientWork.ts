// Client work on Dzygar (dzygar/game/src/client_page.rs, clients.rs, contracts.rs, offers.rs): what each team can take,
// how the jobs go, the rules for new ones and what the sales autopilot would do.
import { ask } from "./ask";
import type { FeedMessage } from "../i18n/messages";
import type { ClientPolicy, GameState, TaskKind } from "./types";

/** the most a late job can cost, as a part of its pay */
export const PEN_CAP = 0.25;
/** How readily a client moves a deadline, from 0 to 1; known once you've worked with them, usual for their kind before. */
export interface Bend {
  v: number;
  known: boolean;
}
export const bendLabel = (v: number) =>
  v >= 0.65 ? "Very flexible" : v >= 0.45 ? "Fairly flexible" : v >= 0.28 ? "Strict" : "Very strict";

interface TeamWork {
  id: string;
  /** the teams new client work goes to, and whether the rules allow them */
  client: boolean;
  allowed: boolean;
  jobs: number;
  limit: number;
  /** the part of its time on client jobs, and the days until it is done with them */
  committed: number;
  free: number;
  /** the part the next job gets, on a team with its own percentages */
  next: number | null;
}
interface Job {
  id: string;
  team: string | null;
  share: number;
  /** days to finish, once there is enough progress to tell */
  eta: number | null;
  pct: number;
  bend: Bend;
}
export interface OfferView {
  id: string;
  pay: number;
  /** what each day late takes off, as a part of the pay */
  penalty: number;
  parts: { kind: TaskKind; share: number; tech: string | null; level: number | null; gain: number }[];
  /** how good the best of each team is at the main part */
  fits: { team: string; ok: boolean; best: number }[];
  bend: Bend;
  traits: { l: FeedMessage; good: boolean }[] | null;
  /** why no client team may take it by the rules */
  blocked: FeedMessage[] | null;
}
type Rules = Required<Omit<ClientPolicy, "setBy" | "setByName" | "setByRole" | "setDay">>;
export interface ClientWork {
  /** offers on a weekday, and what finding clients multiplies the small ones by */
  arrivals: { gigs: number; projects: number; effort: number };
  /** how much work there is in this year's economy: 1 is normal */
  demand: number;
  seller: { id: string; name: string; skill: number } | null;
  policy: Rules;
  /** who decides about client work */
  decides: { name: string; role: FeedMessage; skill: number } | null;
  /** the offer the autopilot would take next, or why none */
  pick: string | null;
  why: FeedMessage | null;
  teams: TeamWork[];
  jobs: Job[];
  offers: OfferView[];
}
export const clientWork = (s: GameState) => ask<ClientWork>(s, { q: "clientWork" });
export const offerView = (s: GameState, id: string) => clientWork(s).offers.find((o) => o.id === id)!;
export const jobView = (s: GameState, id: string) => clientWork(s).jobs.find((c) => c.id === id)!;
export const teamWork = (s: GameState, id: string) => clientWork(s).teams.find((t) => t.id === id);
export const fitOf = (s: GameState, offer: string, team: string) =>
  offerView(s, offer).fits.find((f) => f.team === team) ?? { team, ok: false, best: 0 };

export interface JobQuote {
  /** working days; null when nobody there can do it */
  days: number | null;
  against: FeedMessage[];
  /** the team's other jobs: days left, and to finish them now and with this one */
  others: { id: string; left: number; now: number | null; after: number | null }[];
}
/** A job for a team, with a part of its time. */
export const jobQuote = (s: GameState, id: string, team: string, share: number) =>
  ask<JobQuote | null>(s, { q: "jobQuote", id, team, share });
/** The chance that a client gives you some more days. */
export const moreTime = (s: GameState, id: string, days: number) => ask<number>(s, { q: "moreTime", id, days });
export const owedTotal = (s: GameState) => s.receivables.reduce((a, i) => a + i.amt, 0);
