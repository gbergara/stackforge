// [#266] An outsourcing company's own business: staffing agreements. Clients rent named people by the day for months; the
// company bills the days they work, keeps its own reputation and account, and is run by a managing director. The rules
// are in dzygar/game/src/staffing.rs; here are the labels of its prices.
import type { Stance } from "./placements";
import { tr } from "../i18n/core";

export const STANCES: Record<Stance, { l: string; tip: string }> = {
  value: { l: "Low price", tip: "10% under the market: about a quarter more requests, thin margins." },
  market: { l: "Market price", tip: "What staffing firms charge: cost plus their usual margin." },
  premium: { l: "Premium", tip: "15% over the market: about a quarter fewer requests, better margins." },
};
export const stanceLabels = () => [
  tr("Low price"),
  tr("Market price"),
  tr("Premium"),
  tr("10% under the market: about a quarter more requests, thin margins."),
  tr("What staffing firms charge: cost plus their usual margin."),
  tr("15% over the market: about a quarter fewer requests, better margins."),
];
