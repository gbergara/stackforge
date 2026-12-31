import { tr } from "../i18n/core";
import type { JobClauses, GameState, Person } from "./types";
import { hqCountry } from "./ledger";
import { ncLaw } from "./data/clauses";
import { cityById } from "./data/offices";

export const NO_CLAUSES: JobClauses = { nc: 0, ip: false, conf: false };
export const template = (s: GameState): JobClauses => s.jobClauses ?? NO_CLAUSES;
/** Where someone works, for the law that applies to their contract. */
const lawCc = (s: GameState, p: Person) => {
  const o = s.offices.find((x) => x.id === p.office);
  return p.mode === "remote" ? p.cc : o ? cityById(o.city).cc : hqCountry(s);
};
/** Contractors and freelancers are not employees: no non-compete for them, and their code needs an IP assignment. */
const notEmployee = (p: Person) => p.eng === "contractor" || p.eng === "freelance";
export const clauseText = (c: JobClauses) =>
  [
    c.nc ? tr("{{n}}-month non-compete", { n: c.nc }) : tr("no non-compete"),
    c.ip ? tr("IP assignment") : tr("no IP assignment"),
    c.conf ? tr("confidentiality") : tr("no confidentiality"),
  ].join(", ");
/** The clauses a person signs under a template: contractors get no non-compete. */
export const clausesFor = (p: Person, t: JobClauses): JobClauses => ({ ...t, nc: notEmployee(p) ? 0 : t.nc });
/** Whether someone's existing contract has the current template. */
export function clausesMatch(p: Person, t: JobClauses) {
  const a = p.clauses ?? NO_CLAUSES,
    b = clausesFor(p, t);
  return a.nc === b.nc && !!a.ip === !!b.ip && !!a.conf === !!b.conf;
}
/** What a new hire signs. */
export function signClauses(s: GameState, p: Person) {
  const t = template(s);
  if (t.nc || t.ip || t.conf) p.clauses = clausesFor(p, t);
}

/** How much a non-compete puts candidates off, as a share of pay (unpaid ones more). */
export function ncPenalty(s: GameState, cc: string): number {
  const n = template(s).nc;
  if (!n) return 0;
  return (ncLaw(cc).pay > 0 ? 0.03 : 0.06) * (n / 12);
}
/** Poaching multiplier: an enforceable non-compete keeps rivals away. */
export function ncShield(s: GameState, p: Person): number {
  const n = p.clauses?.nc ?? 0;
  if (!n) return 1;
  return 1 - 0.6 * ncLaw(lawCc(s, p)).enforce * Math.min(1, n / 12);
}
/** Compensation owed when someone with a paid non-compete leaves. */
export function ncCost(s: GameState, p: Person): number {
  const n = p.clauses?.nc ?? 0,
    law = ncLaw(lawCc(s, p));
  return n && law.pay ? Math.round(p.salary * law.pay * Math.min(n, law.max)) : 0;
}
