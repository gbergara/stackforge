// Your own day job, on Dzygar (dzygar/game/src/my_job.rs, jobhunt.rs).
import { ask } from "./ask";
import { TRACK_SKILLS, jobTitle } from "./data/people";
import type { Severance } from "./labour";
import type { GameState } from "./types";
import { year } from "./core";

/** other employers, besides the large companies */
export const MORE: [string, string][] = [
  ["consultancy", "Accenda Consulting"],
  ["software house", "Indra Soluciones"],
  ["e-commerce", "TiendaRed"],
  ["startup", "Kubo Labs"],
  ["games studio", "Pixel Norte"],
  ["media group", "Grupo Prensa Sur"],
];

export interface JobContract {
  /** where the job is, for its labour law and tax */
  cc: string;
  probMonths: number;
  onProb: boolean;
  weekHours: number;
  gross: number;
  month: { gross: number; ss: number; tax: number; net: number };
  /** what the employer pays on top, a year */
  security: number;
  holidays: { total: number; left: number };
  /** days of notice you owe today, and the pay you lose if you don't work them */
  notice: number;
  leaveCost: number;
  /** what they'd owe you if they let you go; none on probation */
  severance: Severance | null;
  /** the most employers pay for your level here */
  top: number;
  next: { to: number; need: number; have: number; top: boolean };
}
/** Your job, if you have one, and the most working days you can take off now. */
export const myJob = (s: GameState) => ask<{ daysOff: number; job: JobContract | null }>(s, { q: "myJob" });
/** The next step on the ladder, in words. */
export function nextStep(s: GameState, job: JobContract) {
  const track = s.employment?.track ?? 0;
  return { ...job.next, skill: TRACK_SKILLS[track], title: jobTitle(track, job.next.to, false, year(s)) };
}
/** Your chance at each job on the board, whether they know your work, and how well you know its tools. */
export const chances = (s: GameState) => ask<{ id: string; odds: number; known: boolean; techs: number[] }[]>(s, { q: "chances" });
