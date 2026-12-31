// Leads, managers and directors run part of the company for you. Every month each lead looks at
// what their team works on and asks for the people it lacks, with a reason; directors propose
// new teams when a team gets too big to manage or mixes unrelated jobs.
import type { GameState, Person, Product } from "./types";
import { TICKETS_PER_DAY } from "./work";
import { person } from "./core";
import { roleOf } from "./data/people";
import { ticketRate } from "./products";
import { leadShare, perfOf } from "./people";

/** [M34] Graicunas (1933): relationships a manager handles with n direct reports. */
export const graicunas = (n: number) => n * (Math.pow(2, n - 1) + n - 1);
/** [M35] square-root staffing (Halfin & Whitt 1981): agents = R + β√R, R = λ/μ offered load. */
export const sqrtStaffing = (lambda: number, mu: number, beta = 0.5) => {
  const R = lambda / mu;
  return R + beta * Math.sqrt(R);
};
/** [M35] Effective support agents a product needs on a working day: square-root staffing with μ = 40 tickets per
 * effective agent-day ([M67]; each support person counts by supportQ × their share of time on the product). */
export const supportNeed = (p: Product) => sqrtStaffing((ticketRate(p) * 7) / 5, TICKETS_PER_DAY);

/** What a team is missing, judged from the products and contracts it works on. */
/** The lead of Finance or People: the senior lead in a dedicated team, else the department head even when teamless
 * (C-levels sit in Leadership, not in teams). */
export function backOfficeLead(s: GameState, duty: "finance" | "people"): Person | null {
  const inTeams = s.teams
    .filter((t) => t.duties?.includes(duty))
    .flatMap((t) => t.members.map((id) => person(s, id)))
    .filter((p): p is Person => !!p && !p.founder && leadShare(p) > 0 && !p.notice);
  const deptHeads = s.people.filter((p) => !p.founder && !p.notice && leadShare(p) > 0 && p.level >= 4 && roleOf(p.role).d === duty);
  return [...new Set([...inTeams, ...deptHeads])].sort((a, b) => b.level - a.level || b.lead - a.lead)[0] ?? null;
}

/** Who decides for this person: the best lead on their team, or for a lead, a more senior manager. */
export function managerOf(s: GameState, p: Person): Person | null {
  const t = s.teams.find((x) => x.members.includes(p.id));
  const leads = (t ? t.members.map((id) => person(s, id)) : []).filter(
    (x): x is Person => !!x && x !== p && !x.founder && leadShare(x) > 0 && (leadShare(p) === 0 || x.level > p.level),
  );
  const senior = s.people.filter((x) => x !== p && !x.founder && leadShare(x) > 0 && x.level > p.level && x.level >= 4);
  return [...leads, ...senior].sort((a, b) => b.level - a.level || b.lead - a.lead)[0] ?? null;
}
/** [M120] What keeping someone is worth: the cost of replacing them, about 21% of a year's pay (Boushey & Glynn 2012),
 * ×2 for the top 20% (their output is hard to replace), ×0.3 for the bottom quarter. */
export function keepValue(s: GameState, p: Person): number {
  const pct = perfOf(s, p)?.pct ?? 0.5;
  return p.salary * 12 * 0.21 * (pct >= 0.8 ? 2 : pct >= 0.5 ? 1.2 : pct < 0.25 ? 0.3 : 0.8);
}
