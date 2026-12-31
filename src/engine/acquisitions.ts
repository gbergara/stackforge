// [M114] Buying companies. A rolling market of companies for sale near your size (and, once you're big, ranked firms
// open to offers). Price = revenue × the era's software EV/Sales × a growth factor × a control premium of ≈30%
// (Mergerstat / Damodaran: median control premiums 25–35%). The seller knows the margin, you see a range until you pay
// for due diligence (≈1% of the price, at least €5k): asymmetric information, Akerlof (1970), "The market for lemons".
// After the deal: revenue and costs are yours every month; the first year carries integration costs (−6 points of margin)
// and a slight revenue drag, because most acquisitions underdeliver (Christensen et al. 2011, HBR "The New M&A Playbook":
// 70–90% fail to meet expectations). Growth then follows Gibrat (proportionate random growth with momentum).
// Goodwill is amortised over 10 years (Spain's PGC since 2016).
import type { Agreement, StaffRequest, Stance } from "./placements";
import type { TargetProduct } from "./dealProducts";

export interface Deal {
  id: string;
  name: string;
  cc: string;
  city: string;
  what: string;
  rev: number;
  margin: number;
  lo: number;
  hi: number;
  g: number;
  heads: number;
  products: number;
  price: number;
  expires: number;
  dd?: boolean;
  firm?: string;
  /** [#277] explicit target products with seller-claimed and verified figures */
  items?: TargetProduct[];
  /** [#276] approximate founding day of the target company */
  founded?: number;
}
export interface Sub {
  id: string;
  name: string;
  cc?: string;
  what?: string;
  rev: number;
  margin: number;
  heads: number;
  products: number;
  since: number;
  paid: number;
  g: number;
  earned?: number;
  /** [#81] where it is based; staff kept as a share of what its revenue would carry (cuts lower it) */
  city?: string;
  lean?: number;
  /** [#277] product records carried from the deal, preserved on merge */
  items?: TargetProduct[];
  founded?: number;
  /** [#266] an outsourcing arm staffed by real teams in s.teams */
  kind?: "outsourcing";
  /** [#266] dated client receipts for the standalone P&L and trailing growth; client is set from new receipts */
  revLog?: { d: number; amt: number; client?: string }[];
  /** [#266] cumulative client receipts */
  earnedRev?: number;
  /** [#266] monthly cost snapshots for growth charts: day, monthly payroll + office share, heads */
  costLog?: { d: number; amt: number; heads: number }[];
  /** [#266] outsourcing arm finds and takes fitting client work on its own */
  auto?: boolean;
  /** [#266] the outsourcing company's own business: brand colour, managing director, pricing, reputation (0–100) */
  color?: string;
  md?: string;
  stance?: Stance;
  rep?: number;
  /** [#266] staffing agreements running, and clients asking for people */
  deals?: Agreement[];
  requests?: StaffRequest[];
  /** [#266] billable and available person-days this month, and by closed month */
  util?: { b: number; c: number; log: { d: number; b: number; c: number }[] };
  /** [#266] staffing invoices sent, last two years */
  staffLog?: { d: number; amt: number }[];
  /** [#266] smoothed sales effort */
  sales?: number;
  /** [#266] its account in the group's cash pool: receipts minus its costs since it was founded */
  acct?: number;
  /** [#266] the day its registration in a new country is complete */
  ready?: number;
}
