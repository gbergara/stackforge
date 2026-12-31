// [#248] The company's good news of the last days: joins, promotions, launches, funding, medals… Dzygar collects them
// (dzygar/game/src/pulse.rs) for the monthly mail and the all-hands page.
import { ask } from "./ask";
import type { FeedMessage, FeedText } from "../i18n/messages";
import type { GameState } from "./types";

export type PulseKind = "join" | "promotion" | "tenure" | "launch" | "funding" | "acquisition" | "medal" | "client" | "event" | "stage";
export interface PulseItem {
  id: string;
  day: number;
  kind: PulseKind;
  icon: string;
  title: FeedMessage;
  detail: FeedText;
  personId: string | null;
  productId: string | null;
}
export const companyPulse = (s: GameState, days: number) => ask<{ headline: FeedMessage; items: PulseItem[] }>(s, { q: "news", days });

/** The sections of the page, in order. Only those with news are shown. */
const ORDER: PulseKind[] = ["join", "tenure", "promotion", "medal", "launch", "client", "funding", "acquisition", "stage", "event"];
export const pulseSections = (items: PulseItem[]) =>
  ORDER.map((kind) => ({ kind, items: items.filter((x) => x.kind === kind) })).filter((x) => x.items.length);
