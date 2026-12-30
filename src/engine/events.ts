import { feedMsg } from "../i18n/messages";
import { tr, kept } from "../i18n/core";
// [M120] Company events and the quarterly all-hands.
// Morale effect: team-building and social events have a moderate, positive effect on how people feel about their team
// (Klein, DiazGranados, Salas et al. 2009, meta-analysis of team building, Small Group Research 40(2)). The lift fades
// (hedonic adaptation: Frederick & Loewenstein 1999), and the same treat again soon after lifts half as much.
// All-hands: open-book communication of results raises trust and engagement (Men 2014, transparent internal
// communication, Management Communication Quarterly 28(2)); once a quarter.
import type { GameState, Person } from "./types";
import { feed, fmt$, uid, dateOf, daysBetween } from "./core";
import { spend } from "./ledger";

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
    lift: 3,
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
  who?: string[];
}

/** prices follow 2.5% a year from 1998, as elsewhere */
const cpi = (s: GameState) => Math.pow(1.025, dateOf(s).getFullYear() - 1998);
const qOf = (s: GameState, day = s.day) => {
  const d = dateOf(s, day);
  return `${d.getFullYear()} Q${Math.floor(d.getMonth() / 3) + 1}`;
};
export const quarterLabel = qOf;
/** [M120] The quarter an all-hands is about: the one that just closed (the first 45 days of a quarter), else the current one. */
export function allHandsQ(s: GameState): string {
  const d = dateOf(s),
    q0 = new Date(d.getFullYear(), Math.floor(d.getMonth() / 3) * 3, 1);
  const into = daysBetween(q0, d);
  return into < 45 && s.day > into ? qOf(s, s.day - into - 1) : qOf(s);
}
const audience = (s: GameState, e: { team?: string }) =>
  e.team ? (s.teams.find((t) => t.id === e.team)?.members ?? []) : s.people.filter((p) => !p.founder).map((p) => p.id);
const defOf = (k: EventKind) => EVENTS.find((x) => x.k === k)!;

/** Cost today: per head × CPI (prices follow inflation). */
export function eventCost(s: GameState, k: EventKind, team?: string) {
  const n = audience(s, { team }).length;
  return { n, cost: Math.round((defOf(k).perHead * cpi(s) * n) / 10) * 10 };
}
/** Morale from recent events for one person: lift × (1 − age/days), halved when the same kind reached them in the
 * 90 days before it (habituation); at most +10 in all. */
export function eventGlow(s: GameState, p: Person): number {
  let v = 0;
  const events = s.events ?? [];
  // [#321] Bound history before checking attendance. An event can affect morale for at most its own duration
  // (max 90 days) or count as habituation for a newer active event within 90 days before it.
  const maxAge = Math.max(90, ...EVENTS.map((d) => d.days)) + 90;
  // Only attended events can affect this person; expired ones inside the bound still count for habituation below.
  const mine: CoEvent[] = [];
  for (const e of events) {
    const age = s.day - e.day;
    if (age < 0 || age >= maxAge) continue;
    if (e.who ? e.who.includes(p.id) : !e.team || (s.teams.find((t) => t.id === e.team)?.members.includes(p.id) ?? false)) mine.push(e);
  }
  for (const e of mine) {
    const d = defOf(e.k),
      age = s.day - e.day;
    if (age < 0 || age >= d.days) continue;
    if (p.hired > e.day) continue;
    const again = mine.some((x) => x !== e && x.k === e.k && x.day < e.day && e.day - x.day < 90);
    v += d.lift * (1 - age / d.days) * (again ? 0.5 : 1);
  }
  return Math.min(10, v);
}
/** Why an event can't be held right now, or "". */
export function eventBlock(s: GameState, k: EventKind, team?: string): string {
  if (!s.company) return tr("Register a company first.");
  const d = defOf(k);
  if (d.team && !team) return tr("Pick a team.");
  const { n, cost } = eventCost(s, k, team);
  if (!n) return tr("Nobody to invite yet.");
  if (k === "allhands" && (s.events ?? []).some((e) => e.k === "allhands" && e.q === allHandsQ(s)))
    return tr("You already held the {{v0}} all-hands.", { v0: allHandsQ(s) });
  if (s.cash < cost) return tr("Needs {{v0}}.", { v0: fmt$(cost) });
  return "";
}
export function holdEvent(s: GameState, k: EventKind, team?: string): string {
  const why = eventBlock(s, k, team);
  if (why) return why;
  const d = defOf(k),
    { n, cost } = eventCost(s, k, team);
  spend(s, "Office|Perks", cost, `${d.l}${team ? `: ${s.teams.find((t) => t.id === team)?.name}` : ""} (${n} people)`, true);
  s.events = [
    ...(s.events ?? []),
    { id: uid(s, "ev"), day: s.day, k, team, n, cost, q: k === "allhands" ? allHandsQ(s) : qOf(s), who: audience(s, { team }).slice() },
  ].slice(-60);
  feed(
    s,
    "good",
    team ? feedMsg("{{event}} for {{team}}", { event: feedMsg(d.l), team: s.teams.find((t) => t.id === team)?.name ?? "" }) : feedMsg(d.l),
    feedMsg("{{n}} people, {{v1}}. Morale up to +{{lift}}, fading over {{days}} days.", { n, v1: fmt$(cost), lift: d.lift, days: d.days }),
  );
  return "";
}
