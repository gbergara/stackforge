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
export function womenShare(cc: string, y: number): number {
  const pts = womenPoints(cc);
  if (!pts.length) return 0.19;
  if (y <= pts[0][0]) return pts[0][1] / 100;
  for (let i = 1; i < pts.length; i++)
    if (y <= pts[i][0]) {
      const [y0, v0] = pts[i - 1],
        [y1, v1] = pts[i];
      return (v0 + ((v1 - v0) * (y - y0)) / (y1 - y0)) / 100;
    }
  return pts[pts.length - 1][1] / 100;
}
/** The sex a first name belongs to in the game's name lists. */
export const sexOfName = (name: string): Sex => (FEMALE.has(name.split(" ")[0]) ? "f" : "m");
/** A first name of the wanted sex from a country's list (any name if the list has none of that sex). */
export function firstNameFor(list: string[], sex: Sex, pick: (xs: string[]) => string): string {
  const xs = list.filter((n) => FEMALE.has(n) === (sex === "f"));
  return pick(xs.length ? xs : list);
}
export const sexOf = (p: Pick<Person, "name" | "sex">): Sex => p.sex ?? sexOfName(p.name);
