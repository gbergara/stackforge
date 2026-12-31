import { feedMsg, listMsg, renderMessage, sentencesMsg, type FeedMessage } from "../i18n/messages";
// [M103] Research: your engineers study a technology before you bet a product on it.
//  - which: any stack option from 2000 on, once it exists (historical years in data/tech.ts);
//  - cost: 20 × 1.5^era points (eras: Web 1.0, Web 2.0, Cloud, Mobile, Data, AI), as in the prototype;
//  - speed: Σ over engineers on R&D of 1.5 × (code skill ÷ 100)² × their working time — deep skill matters most
//    (the prototype's Code² rule; returns to skill in R&D are convex, Lotka 1926 / Price 1963);
//  - payoff: a researched technology ships with 15% fewer latent defects (a playbook); an unresearched one in its
//    first three years ships with 25% more (bleeding edge: Rogers 1962, innovators pay for early adoption).
import type { GameState } from "./types";
import { ask } from "./ask";
import { STACKS, type StackGroup, type StackOption } from "./data/tech";
import { CATS } from "./data/categories";

export const ERAS: [string, number][] = [
  ["Web 1.0", 1995],
  ["Web 2.0", 2004],
  ["Cloud", 2006],
  ["Mobile", 2008],
  ["Data & ML", 2009],
  ["AI", 2017],
];
const GROUP_L: Record<StackGroup, string> = { backend: "Backend", frontend: "Frontend", client: "Client", db: "Database", host: "Hosting" };
export interface Tech {
  id: string;
  g: StackGroup;
  o: StackOption;
  era: number;
  cost: number;
}
export const TECHS: Tech[] = (Object.keys(STACKS) as StackGroup[]).flatMap((g) =>
  STACKS[g]
    .filter((o) => o.v !== "none" && o.yr >= 2000)
    .map((o) => {
      const era = ERAS.reduce((a, [, y], i) => (o.yr >= y ? i : a), 0);
      return { id: `${g}:${o.v}`, g, o, era, cost: Math.round(20 * Math.pow(1.5, era)) };
    }),
);
export const groupL = (g: StackGroup) => GROUP_L[g];
const GROUP_WHAT: Record<StackGroup, string> = {
  backend: "the server code: business logic, data and APIs",
  frontend: "what users see and click in the browser",
  client: "the installed app: phone, desktop or game",
  db: "where your product keeps its data",
  host: "where your servers run: uptime, outages and the hosting bill",
};
/** What a technology is for, in plain words: its layer, what it's good and bad at, and which products need it. */
export function purposeMsg(t: Tech): FeedMessage {
  const o = t.o,
    good = [
      o.sp >= 8 && feedMsg("fast to build with"),
      o.pf >= 8 && feedMsg("high performance"),
      o.rl >= 8 && feedMsg("very reliable"),
      o.pool >= 8 && feedMsg("easy to hire for"),
      o.cost <= 1 && feedMsg("cheap to run"),
    ].filter((x) => x !== false),
    bad = [
      o.sp <= 4 && feedMsg("slow to build with"),
      o.rl <= 4 && feedMsg("fragile"),
      o.pool <= 3 && feedMsg("hard to hire for"),
      o.cost >= 5 && feedMsg("expensive to run"),
    ].filter((x) => x !== false);
  const needs = (Object.entries(CATS) as [string, (typeof CATS)[keyof typeof CATS]][])
    .filter(([, c]) => c.need?.group === t.g && c.need.any.includes(o.v))
    .map(([, c]) => feedMsg(c.l));
  return sentencesMsg(
    [
      feedMsg("{{group}}: {{description}}. {{note}}", {
        group: feedMsg(GROUP_L[t.g]),
        description: feedMsg(GROUP_WHAT[t.g]),
        note: feedMsg(o.note),
      }),
      good.length > 0 && feedMsg("Good: {{traits}}.", { traits: listMsg(good) }),
      bad.length > 0 && feedMsg("Watch out: {{traits}}.", { traits: listMsg(bad) }),
      needs.length > 0 && feedMsg("Products that need it: {{products}}.", { products: listMsg(needs) }),
    ].filter((x) => x !== false),
  );
}
export const purposeOf = (t: Tech) => renderMessage(purposeMsg(t));
export const techOf = (id: string) => TECHS.find((t) => t.id === id);
export const isDone = (s: GameState, id: string) => !!s.research?.done.includes(id);
export const research = (s: GameState) =>
  ask<{
    /** what can be studied today, the most useful first */
    ready: string[];
    /** who studies full time, and the points a day everyone's study would bring */
    who: string[];
    rate: number;
  }>(s, { q: "research" });
