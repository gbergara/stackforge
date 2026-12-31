// [M111, M112] The world's software companies, your rank among them, and your company's stage. Dzygar works them out
// (dzygar/game/src/ranking.rs, world.rs, league.rs); here, the names of the stages and how figures are written.
import { ask } from "./ask";
import { kept, tr } from "../i18n/core";
import type { FeedMessage } from "../i18n/messages";
import { fmt$, fmtMoney, numLoc } from "./core";
import type { GameState } from "./types";

/** A large firm of the world, as the game keeps it. */
export interface Firm {
  id: string;
  name: string;
  cc: string;
  city: string;
  founded: number;
  rev: number;
  lk: number;
  drift: number;
  prod: number;
  rpe: number;
  gone?: number;
  fate?: string;
  hist?: number[];
  fight?: number;
}
export interface RankRow {
  id: string;
  rank: number;
  name: string;
  cc: string;
  city: string;
  founded: number;
  rev: number;
  heads: number;
  products: number;
  users: number;
  value: number;
  growth: number;
  me: boolean;
  /** the market where it competes with you */
  rival: string | null;
  giant: boolean;
  /** one of the many small firms, sized by Zipf's law instead of simulated */
  synth: boolean;
  /** [#123] countries with an office, home first */
  offices: string[];
}
/** Something a stage asks for. A rank is better the lower it is. */
export interface StageNeed {
  label: FeedMessage;
  now: number;
  target: number;
  kind: "count" | "money" | "part" | "rank" | "yes";
  strict: boolean;
  met: boolean;
}
export interface League {
  /** everyone simulated, by revenue */
  rows: RankRow[];
  /** the small firms around your place */
  around: RankRow[];
  /** above you, or right below when you are first; months to pass them, null when you don't gain on them */
  chase: { next: RankRow | null; gap: number; months: number | null } | null;
  /** yearly sales of the industry, and what its firms are worth against theirs */
  world: number;
  multiple: number;
  stage: number;
  /** what the next stage asks for */
  needs: StageNeed[];
  /** growth a year over three years */
  growth: { jobs: number | null; sales: number | null };
  value: number;
  public: boolean;
}
export const league = (s: GameState) => ask<League>(s, { q: "league" });
export const ranking = (s: GameState) => league(s).rows;
/** The place in the world of a yearly revenue. */
export const rankAtRev = (s: GameState, revenue: number) => ask<number>(s, { q: "rankAt", revenue });

const lerp = (t: [number, number][], y: number) => {
  if (y <= t[0][0]) return t[0][1];
  for (let i = 1; i < t.length; i++)
    if (y < t[i][0]) {
      const [a, va] = t[i - 1],
        [b, vb] = t[i];
      return va + (vb - va) * ((y - a) / (b - a));
    }
  return t[t.length - 1][1];
};
/** Software EV/Sales by era (Damodaran): the dot-com bubble, its crash, 2008, the cheap-money peak of 2021. */
export const SECTOR_MULT: [number, number][] = [
  [1998, 6],
  [1999, 11],
  [2000, 14],
  [2001, 5],
  [2002, 3],
  [2003, 3.5],
  [2005, 4.5],
  [2007, 5],
  [2008, 2.8],
  [2009, 3.2],
  [2013, 4.5],
  [2017, 6],
  [2020, 9],
  [2021, 12],
  [2022, 6],
  [2024, 7],
];
export const psMultiple = (yf: number) => lerp(SECTOR_MULT, yf);
export const fmtRev = (v: number) =>
  v >= 1e9 ? fmtMoney(v / 1e9, v >= 1e11 ? 0 : 1, "B") : v >= 1e6 ? fmtMoney(v / 1e6, 1, "M") : fmt$(Math.round(v));
export const fmtRank = (k: number) => `#${Math.round(k).toLocaleString(numLoc())}`;

/** Milestones: [key in world.seen, label]. Ranks are positive, years held at #1 negative. */
export const MILESTONES: [number, string][] = [
  [10000, "Top 10,000"],
  [1000, "Top 1,000"],
  [100, "Top 100"],
  [10, "Top 10"],
  [3, "Podium"],
  [1, "World #1"],
  [-1, "#1 for a year"],
  [-5, "#1 for 5 years"],
  [-10, "#1 for 10 years"],
];

export interface Stage {
  k: number;
  id: string;
  l: string;
  d: string;
  /** the staff limit, or both money limits */
  staffOrBoth?: boolean;
}
export const STAGES: Stage[] = [
  { k: 0, id: "freelancer", l: "Freelancer", d: "Working for clients on your own name." },
  { k: 1, id: "startup", l: "Startup", d: kept("A registered company finding its market.") },
  {
    k: 2,
    id: "scaleup",
    l: "Scale-up",
    d: kept("Revenue or employment grew more than 20% a year over three years, starting with at least 10 employees."),
  },
  {
    k: 3,
    id: "sme",
    l: "Mid-size company",
    d: kept("At least 50 staff or both financial limits for small companies exceeded."),
    staffOrBoth: true,
  },
  {
    k: 4,
    id: "corp",
    l: "Corporation",
    d: kept("At least 250 staff or both financial limits for medium-sized companies exceeded."),
    staffOrBoth: true,
  },
  {
    k: 5,
    id: "multi",
    l: "Multinational",
    d: kept("A corporation working across borders: 1,000+ staff or €500M revenue, in 3+ countries."),
  },
  { k: 6, id: "mega", l: "Megacorp", d: kept("One of the giants: €10B+ revenue or 10,000+ staff, in the world's top 25.") },
  { k: 7, id: "number1", l: "World #1", d: "The biggest software company in the world. Then: stay there." },
];
export const stageOf = (s: GameState): Stage => STAGES[league(s).stage];
export const badges = (x: League): [string, boolean, string][] => [
  [tr("Unicorn"), x.value >= 1e9, tr("Valued at €1B or more")],
  [tr("Public company"), x.public, tr("Listed on a stock exchange")],
  [tr("Decacorn"), x.value >= 1e10, tr("Valued at €10B or more")],
];
