// [#279/#276] Permanent M&A and footprint decision history. Acquired companies and CFO/Finance footprint decisions
// are recorded here as structured events (no free prose), so the Company M&A record (#276) can show what was decided
// and what came of it. Older saves simply have no list yet.
import type { GameState } from "./types";
import { uid } from "./core";

export interface MaEvent {
  id: string;
  day: number;
  kind: "bought" | "merged" | "footprint";
  /** target company for bought/merged; person/listing/office for a footprint move */
  targetId?: string;
  targetName?: string;
  targetCc?: string;
  targetCity?: string;
  what?: string;
  price?: number;
  rev?: number;
  heads?: number;
  products?: number;
  subId?: string;
  /** acquisition target this footprint decision was part of (integration review) */
  acqTarget?: string;
  /** footprint option outcome */
  optionKey?: string;
  optionKind?: string;
  level?: string;
  status?: "done" | "declined" | "pending" | "blocked" | "subsidiary" | "merged";
  officeId?: string;
  otherOfficeId?: string;
  listingId?: string;
  monthlySaving?: number;
  oneTimeCost?: number;
}

/** Append one event; capped so the save stays small. */
export function recordMaEvent(s: GameState, e: Omit<MaEvent, "id" | "day">): MaEvent {
  const ev: MaEvent = { ...e, id: uid(s, "ma"), day: s.day };
  const list = (s.maHistory ??= []);
  list.push(ev);
  if (list.length > 400) list.splice(0, list.length - 400);
  return ev;
}
