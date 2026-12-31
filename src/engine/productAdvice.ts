// What your people say about one product: whether to launch it ([#246], [#265]), why users come and go ([M118]) and who
// to hire next for it ([#226]). Dzygar works it out (dzygar/game/src/product_advice.rs); here is what the screens get.
import type { Action } from "./actions";
import { ask } from "./ask";
import { tr } from "../i18n/core";
import type { FeedMessage, FeedText } from "../i18n/messages";
import type { GameState, Product, RoleId } from "./types";

export const confidence = (k: number) => (k >= 75 ? "confident" : k >= 50 ? "fairly sure" : "a hunch");
/** [#226] the confidence words, for the language files (shown with tr(confidence(k))) */
export const confidenceLabels = () => [tr("confident"), tr("fairly sure"), tr("a hunch")];

/** a button: do it, or open a tab of the product */
export interface Move {
  l: FeedMessage;
  act?: Action;
  tab?: "backlog" | "rating" | "quality" | "reliability" | "sales";
}
export type LaunchPath = "polish" | "launch" | "develop" | "quality" | "gtm";
const PATHS: Record<LaunchPath, () => string> = {
  polish: () => tr("Polish first"),
  launch: () => tr("Launch now"),
  develop: () => tr("Keep developing features"),
  quality: () => tr("Fix quality and reliability"),
  gtm: () => tr("Prepare go-to-market"),
};
export const launchPathLabel = (p: LaunchPath) => PATHS[p]();
export interface Readiness {
  next: "launch" | "develop" | "features" | "quality";
  why: FeedMessage;
  play: Move;
  /** who says so (a person's id), and how well they read it */
  by: string | null;
  skill: number | null;
}
export interface Council {
  path: LaunchPath;
  agree: number;
  total: number;
  conflict: boolean;
  voices: { domain: string; seat: string; who: string; you: boolean; skill: number; path: LaunchPath; why: FeedMessage }[];
  missing: string[];
  choices: { path: LaunchPath; tradeoff: FeedMessage; play: Move }[];
  ceoNote: FeedMessage;
}
export const launchAdvice = (s: GameState, p: Product) =>
  ask<{ ready: Readiness | null; council: Council | null }>(s, { q: "launch", id: p.id });

type Go = [string, Record<string, string>];
export interface Play {
  l: FeedMessage;
  act?: Action;
  go?: Go;
  key: string;
  /** the day you did it, and when it's looked at again */
  done: number | null;
  again: number | null;
  /** already true in the game, whoever did it */
  covered: { text: FeedMessage; go: Go | null } | null;
}
export interface MarketReading {
  who: string;
  skill: number;
  items: { text: FeedMessage; plays: Play[] }[];
}
export const marketReading = (s: GameState, p: Product) => ask<MarketReading | null>(s, { q: "market", id: p.id });

export interface NextHire {
  by: string | null;
  you: boolean;
  skill: number;
  months: number;
  opts: { role: RoleId & ("marketer" | "sales" | "support"); gain: number; cost: number }[];
  pick: "marketer" | "sales" | "support" | null;
  why: FeedText;
  act: Action | null;
}
export const nextHire = (s: GameState, p: Product) => ask<NextHire | null>(s, { q: "nextHire", id: p.id });
