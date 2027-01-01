// A product as the screens show it: its rating and why, price, market, technology and what it's worth. Dzygar works it out
// (dzygar/game/src/product_page.rs, products.rs, market.rs); here, how its state and version are written.
import { tr } from "../i18n/core";
import type { FeedMessage } from "../i18n/messages";
import { ask } from "./ask";
import type { CategoryId } from "./data/categories";
import { STACKS, type StackGroup } from "./data/tech";
import type { GameState, Product } from "./types";

export type RatingPart = "features" | "quality" | "bugs" | "support" | "outages";
export interface ProductPage {
  /** what reviewers say today, and the stars each part gives or takes */
  now: number;
  parts: { k: RatingPart; stars: number }[];
  /** code quality after its debt, bugs for every 2,000 users, and how bad the wait for support is, from 0 to 1 */
  quality: number;
  density: number;
  wait: number;
  /** what its features are worth, and what the market expects by now */
  value: number;
  expected: number;
  /** support tickets a day, and the people it takes to answer them */
  tickets: number;
  agents: number;
  /** the usual price and the highest; buyers against the usual price; for ads, how much more people leave and the rate that
   * earns the most */
  price: {
    usual: number;
    most: number;
    buyers: number;
    churn: number;
    ads: number;
    /** [#412] the price for its kind, which rivals' prices are in times of, and what moves the market's from there */
    base: number;
    /** customers on an older price, what they pay, and how many would leave at today's */
    kept: [n: number, price: number, leave: number] | null;
    going: { year: number; rivals: number; rating: number };
  };
  /** seats businesses could take in its market, those your products there have, and the part left */
  seats: { size: number; sold: number; left: number };
  /** everyone in its market: how attractive they are and their part of it */
  shares: Share[];
  /** people interested in this kind of product today */
  potential: number;
  /** where consumers use software, and how many of them it reaches; null when that doesn't matter */
  devices: { desktop: number; mobile: number; phone: number; reach: number } | null;
  /** features the law asks for before it can win customers in its industry */
  missing: string[];
  /** what a buyer would pay */
  worth: number;
  /** moving a part of it to other technology: person-days, and the code quality each choice would leave */
  moves: Record<StackGroup, { main: number; qa: number; to: [v: string, quality: number][] }>;
}
export interface Share {
  id: string;
  mine: boolean;
  a: number;
  share: number;
}
/** Every product, and what a salesperson signs a year at most. */
const all = (s: GameState) => ask<{ all: Record<string, ProductPage>; quota: number }>(s, { q: "products" });
export const product = (s: GameState, p: { id: string }) => all(s).all[p.id];
export const salesQuota = (s: GameState) => all(s).quota;
/** [#412] What to charge for a product, as whoever answers for prices sees it. */
export interface PriceReview {
  id: string;
  says: "raise" | "hold" | "cut";
  to: number;
  /** change in a year, lowest and highest 8 times in 10 */
  takings: [number, number];
  buyers: [number, number];
  why: FeedMessage;
  /** chiefs who would rather charge something else */
  others: { who: string; seat: string; to: number; why: FeedMessage }[];
  /** the strategist, and whose price they back */
  side: [cso: string, backs: string] | null;
  /** the same for a raise only new customers pay */
  keep: { takings: [number, number]; buyers: [number, number] } | null;
}
/** Every product's price review, and who did it (`seat` is null when it's you). */
export const priceReview = (s: GameState) =>
  ask<{ who: string | null; seat: string | null; skill: number; all: PriceReview[]; auto: boolean }>(s, { q: "pricing" });
/** What a part of it could move to. */
export const moveOptions = (s: GameState, p: { id: string }, g: StackGroup) =>
  product(s, p).moves[g].to.map(([v, quality]) => ({ ...stackOpt(g, v)!, quality }));

/** A market open today: how big it is, whether interest grows, who competes and what a good newcomer would earn. */
export interface Opening {
  cat: CategoryId;
  size: number;
  /** interest in two years against today */
  momentum: number;
  rivals: number;
  /** the number of rivals is a guess until you're in */
  guessed: boolean;
  share: number;
  users: number;
  rev: number;
  model: import("./data/categories").Model;
}
/** Every market, the best first, and who reads it: 0 nobody, 1 a marketer, 2 a manager who advises. */
export const openings = (s: GameState) => ask<{ tier: 0 | 1 | 2; who: string | null; markets: Opening[] }>(s, { q: "openings" });
/** Your marketer's forecast of a market every half year, with the range it will likely fall in. */
export const outlook = (s: GameState, cat: CategoryId) =>
  ask<{ pts: { t: number; fc: number; lo: number; hi: number }[]; skill: number; who: string | null }>(s, { q: "outlook", cat });
/** What your engineers would pick for each part of a product, and why. */
export const stackAdvice = (s: GameState, cat: CategoryId, team?: string) =>
  ask<{ g: StackGroup; v: string; why: FeedMessage[] }[]>(s, { q: "stackFor", cat, team });

const stageName = (p: Product) => (p.stage === "dev" ? tr("In development") : p.stage === "beta" ? tr("Beta") : tr("Live"));
export const stageLabel = (p: Product) => (p.frozen != null ? tr("{{stage}} · frozen", { stage: stageName(p) }) : stageName(p));
export const verStr = (p: Product) =>
  p.stage === "dev" ? "in dev" : `${p.ver[0]}.${p.ver[1]}${p.ver[2] ? "." + p.ver[2] : ""}${p.stage === "beta" ? " beta" : ""}`;
export const stackOpt = (g: StackGroup, v: string | null) => (v ? STACKS[g].find((o) => o.v === v) : undefined);
/** How much of the feature it's on is built, in %. */
export const featurePct = (p: Product) => {
  const sum = (k: "total" | "done") => (p.tasks ?? []).reduce((a, t) => a + t[k], 0),
    total = sum("total");
  return total ? (100 * sum("done")) / total : 0;
};
export const launchEligible = (p: Product) => p.stage === "beta" && p.frozen == null && p.closing == null;
/** The wave a product built on this rides: how much faster people join, and what it adds to investors' interest. */
export const era = (s: GameState, stack: Product["stack"]) =>
  ask<{ label: string; adoption: number; platform: number }>(s, { q: "era", stack });
export function eraReadout(s: GameState, stack: Product["stack"]) {
  const { label, adoption, platform } = era(s, stack);
  return tr("{{label}} · adoption ×{{rate}} · investor interest after launch ×{{interest}}", {
    label: tr(label),
    rate: adoption.toFixed(2),
    interest: platform.toFixed(2),
  });
}
export const eraLabels = () => [tr("Industry demand"), tr("Cloud"), tr("Mobile"), tr("AI")];

export const NAME_A = [
  "Nimbus",
  "Kite",
  "Ember",
  "Lumen",
  "Atlas",
  "Pulse",
  "Orbit",
  "Forge",
  "Drift",
  "Beacon",
  "Quill",
  "Vault",
  "Harbor",
  "Sprout",
  "Tandem",
  "Relay",
];
export const NAME_B = ["", "ly", "io", "Hub", "Kit", "Flow", "Desk", "Base", "Works"];
