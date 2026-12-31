// [#126] Each person's sex: recorded so laws that depend on it (Ukraine's exit ban and mobilisation, #80) apply to the
// right people. Candidates come at the real share of women among a country's ICT specialists: Eurostat
// isoc_sks_itsps from 2011 (the ISCO-08 series; earlier years hold the 2011 figure, because the ISCO-88 years count a
// broader group of jobs), Ukraine from DOU's December 2023 salary survey (24%), elsewhere the EU-27 series.
// It shows on the employee card (where a rule may depend on it) and never filters hiring.
import type { Person } from "./types";
import { ICT_WOMEN } from "./data/ictWomen";
import { FEMALE } from "./data/people";

export type Sex = "f" | "m";
const EXTRA: Record<string, [number, number][]> = { UA: [[2023, 24]] };
/** Women as a share of ICT specialists in a country and year (0–1). */
export const womenPoints = (cc: string) => (EXTRA[cc] ?? ICT_WOMEN[cc] ?? ICT_WOMEN.EU).filter(([yy]) => yy >= 2011 || EXTRA[cc]);
/** The sex a first name belongs to in the game's name lists. */
export const sexOfName = (name: string): Sex => (FEMALE.has(name.split(" ")[0]) ? "f" : "m");
export const sexOf = (p: Pick<Person, "name" | "sex">): Sex => p.sex ?? sexOfName(p.name);
