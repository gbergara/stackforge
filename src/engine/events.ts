// [M120] Company events and the quarterly all-hands.
// Morale effect: team-building and social events have a moderate, positive effect on how people feel about their team
// (Klein, DiazGranados, Salas et al. 2009, meta-analysis of team building, Small Group Research 40(2)). The lift fades
// (hedonic adaptation: Frederick & Loewenstein 1999), and the same treat again soon after lifts half as much.
// All-hands: open-book communication of results raises trust and engagement (Men 2014, transparent internal
// communication, Management Communication Quarterly 28(2)); once a quarter. The rules: dzygar/game/src/events.rs.
import { kept } from "../i18n/core";
import type { FeedMessage } from "../i18n/messages";
import { ask } from "./ask";
import type { GameState } from "./types";

export type EventKind = "lunch" | "offsite" | "party" | "hackathon" | "allhands";
export interface EventDef {
  k: EventKind;
  l: string;
  team: boolean;
  perHead: number;
  lift: number;
  days: number;
  what: string;
}
export const EVENTS: EventDef[] = [
  {
    k: "lunch",
    l: "Team lunch",
    team: true,
    perHead: 30,
    lift: 3,
    days: 30,
    what: kept("One team, an afternoon out. Cheap, and it shows."),
  },
  {
    k: "offsite",
    l: "Team offsite",
    team: true,
    perHead: 300,
    lift: 7,
    days: 60,
    what: kept("Two days away for one team: planning by day, dinner by night."),
  },
  {
    k: "party",
    l: "Company party",
    team: false,
    perHead: 90,
    lift: 4,
    days: 45,
    what: kept("Everyone, drinks and food. Best after a good quarter."),
  },
  {
    k: "hackathon",
    l: "Hackathon",
    team: false,
    perHead: 60,
    lift: 3,
    days: 45,
    what: kept("Two days to build anything. People like making things they chose."),
  },
  {
    k: "allhands",
    l: "Quarterly all-hands",
    team: false,
    perHead: 10,
    lift: 2,
    days: 90,
    what: kept("The quarter's numbers, products and people, shared with everyone."),
  },
];
export interface CoEvent {
  id: string;
  day: number;
  k: EventKind;
  team?: string;
  n: number;
  cost: number;
  q?: string /** who was there */;
  who?: string[] /** [#415] what it does to morale, when it isn't the usual */;
  lift?: number;
}

export interface EventsPage {
  /** the quarter an all-hands now would be about */
  quarter: string;
  /** what past events still add to the average person's morale */
  glow: number;
  /** each event: how many would come, what it costs, and why it can't be held now */
  kinds: Record<EventKind, { n: number; cost: number; why: FeedMessage | null }>;
}
export const events = (s: GameState, team?: string) => ask<EventsPage>(s, { q: "events", team });
