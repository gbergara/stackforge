import type { GameState, Person, Team } from "../../engine";
import type { Org } from "../../engine/orgs";
import { seatOf } from "../../engine/exec";
import { titleOf } from "../../engine/people";
import { tr } from "../../i18n";

export interface OrgExec {
  p: Person;
  title: string;
}

export interface OrgChartGroups {
  orgs: Org[];
  me?: Person;
  hiredCeo?: Person;
  free: Team[];
  execs: OrgExec[];
  byExec: Map<string, Org[]>;
  ceoOrgs: Org[];
  withOrgs: OrgExec[];
  emptyExecs: OrgExec[];
  founderSeat: string;
  founderLabel: string;
  orgExecId: Map<string, string>;
}

/** Shared organization hierarchy used by the list tree and the zoomable map. */
export function orgChartGroups(s: GameState): OrgChartGroups {
  const orgs = s.orgs ?? [],
    me = s.people.find((p) => p.founder),
    hiredCeo = s.people.find((p) => p.role === "ceo" && !p.founder),
    free = s.teams.filter((t) => t.members.length && !orgs.some((o) => o.teams.includes(t.id)));
  const founderSeat = me ? (seatOf(me, s) ?? titleOf(me) ?? tr("Founder")) : tr("Founder"),
    founderLabel = founderSeat === "CEO" ? tr("CEO & Founder") : tr(founderSeat);
  // [#310] C-levels under the CEO, excluding the founder and the hired CEO shown at the apex.
  const execs = s.people
    .filter((p) => !p.founder && p !== hiredCeo && !!seatOf(p, s))
    .map((p) => ({ p, title: (seatOf(p, s) ?? "").replace(/^Founder & /, "") }));
  const findExec = (re: RegExp) => execs.find((x) => re.test(x.title))?.p;
  // Each organization reports to the executive whose area it is. Support falls back to the CTO, then the CEO.
  const orgExec = (o: Org) => {
    switch (o.duty) {
      case "build":
      case "ops":
      case "sre":
        return findExec(/CTO|Head of Infrastructure/);
      case "security":
        return findExec(/CISO|Chief Information Security Officer/) ?? findExec(/CTO|Head of Infrastructure/);
      case "legal":
        return findExec(/General Counsel|Head of Legal/);
      case "growth":
        return findExec(/CMO/) ?? findExec(/VP of Sales/) ?? findExec(/COO/);
      case "clients":
        return findExec(/VP of Sales/) ?? findExec(/CMO/) ?? findExec(/COO/);
      case "finance":
        return findExec(/CFO/);
      case "people":
        return findExec(/Head of People/);
      case "product":
        return findExec(/CPO|Chief Product Officer|Head of Product/);
      case "support":
        return findExec(/^COO\b/) ?? findExec(/CTO|Head of Infrastructure/);
      default:
        return undefined;
    }
  };
  const byExec = new Map<string, Org[]>(),
    ceoOrgs: Org[] = [],
    orgExecId = new Map<string, string>();
  for (const o of orgs) {
    const e = orgExec(o);
    if (e) {
      byExec.set(e.id, [...(byExec.get(e.id) ?? []), o]);
      orgExecId.set(o.id, e.id);
    } else ceoOrgs.push(o);
  }
  return {
    orgs,
    me,
    hiredCeo,
    free,
    execs,
    byExec,
    ceoOrgs,
    withOrgs: execs.filter((x) => (byExec.get(x.p.id) ?? []).length),
    emptyExecs: execs.filter((x) => !(byExec.get(x.p.id) ?? []).length),
    founderSeat,
    founderLabel,
    orgExecId,
  };
}
