import { tr } from "../i18n/core";
// [#18] Work permits on Dzygar (dzygar/game/src/permits.rs): who may work where without one, and the best route when one
// is needed.
import { ask } from "./ask";
import type { GameState } from "./types";

/** A way to a work permit in a country: how long, how likely a refusal, and the fee. */
export interface PermitRoute {
  name: string;
  days: number;
  refuse: number;
  fee: number;
}
/** Every route open in the middle of a year to someone from another country. */
export const permitRoutes = (s: GameState, who: { cc: string; role: string; salary: number }, dest: string, year: number) =>
  ask<PermitRoute[]>(s, { q: "permitRoutes", ...who, dest, year });
/** A pending permit for this person (a move), if any. */
export const permitFor = (s: GameState, pid: string) => (s.permits ?? []).find((x) => x.pid === pid);

/** names of every route and need, for the language files */
export const permitLabels = () => [
  tr("EU Blue Card"),
  tr("EU intra-corporate transfer permit"),
  tr("National work permit"),
  tr("Work permit"),
  tr("Intra-company transfer"),
  tr("Residence and work authorisation (LO 4/2000)"),
  tr("Highly qualified professional (Ley 14/2013)"),
  tr("Intra-company transfer (Ley 14/2013)"),
  tr("Work permit (Arbeitserlaubnis)"),
  tr("IT Green Card (IT-ArGV)"),
  tr("Residence permit for work (AufenthG)"),
  tr("Skilled-worker fast track (§81a AufenthG)"),
  tr("UK work permit"),
  tr("Tier 2 (General) visa"),
  tr("Skilled Worker visa"),
  tr("Intra-company transfer visa"),
  tr("H-1B visa (cap lottery)"),
  tr("L-1 intracompany transferee visa"),
  tr("Work permit (Wav)"),
  tr("Highly skilled migrant (kennismigrant)"),
  tr("Green Card employment permit"),
  tr("Critical Skills Employment Permit"),
  tr("General Employment Permit"),
  tr("Work authorisation (autorisation de travail)"),
  tr("Talent passport (passeport talent)"),
  tr("Work visa"),
  tr("Tech Visa"),
  tr("Work permit with a labour market impact assessment"),
  tr("Global Talent Stream"),
  tr("Intra-company transferee permit"),
];
