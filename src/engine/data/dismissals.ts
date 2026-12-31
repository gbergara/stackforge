import type { Ymd } from "./permits";
/** [#362] Collective-dismissal rules outside the EU/EEA, UK and US, with the national statute and years. */
export interface DismissalRule {
  cc: string;
  /** first and (if any) last day the rule applies, as yyyymmdd */
  from: Ymd;
  to?: Ymd;
  /** days over which earlier cuts in the same country count too */
  window: number;
  /** trigger at n >= min, or n >= ceil(share × staff) when share is set; staff must be >= staffMin */
  min?: number;
  share?: number;
  staffMin?: number;
  /** alternative triggers: [window days, minimum redundancies] */
  tiers?: [number, number][];
  /** days before dismissals may take effect */
  days: number;
}
export const DISMISSAL_RULES: DismissalRule[] = [
  // China: Labor Law 1994 art. 27 and 1994 economic-layoff rules (from 1 Jan 1995): explain 30 days ahead, report;
  // Labor Contract Law art. 41 (from 1 Jan 2008): 20+ workers, or fewer than 20 but 10%+ of the workforce, 30 days.
  { cc: "CN", from: 19950101, to: 20080101, window: 30, min: 1, days: 30 },
  { cc: "CN", from: 20080101, window: 30, min: 20, share: 0.1, days: 30 },
  // India: Industrial Disputes Act 1947 Ch. V-B (5 Mar 1976, 300+ workers; from 21 Aug 1984, 100+ under s.25-K):
  // s.25-N three months' notice and prior permission. Industrial Relations Code 2020 (21 Nov 2025): Ch. X 300+.
  { cc: "IN", from: 19760305, to: 19840821, window: 30, staffMin: 300, min: 1, days: 90 },
  { cc: "IN", from: 19840821, to: 20251121, window: 30, staffMin: 100, min: 1, days: 90 },
  { cc: "IN", from: 20251121, window: 30, staffMin: 300, min: 1, days: 90 },
  // South Korea: Labor Standards Act art. 24 (Act No. 5510, 20 Feb 1998): notify and consult worker representatives
  // 50 days before a dismissal for managerial reasons.
  { cc: "KR", from: 19980220, window: 30, min: 1, days: 50 },
  // Russia: Labour Code art. 82 (from 1 Feb 2002) with Government Resolution No. 99 (5 Feb 1993): mass layoffs are
  // 50+ in 30 days, 200+ in 60 days or 500+ in 90 days, with three months' notice to union and employment service.
  {
    cc: "RU",
    from: 20020201,
    window: 90,
    tiers: [
      [30, 50],
      [60, 200],
      [90, 500],
    ],
    days: 90,
  },
];
