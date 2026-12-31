import { ask } from "./ask";
import type { Severance } from "./labour";
import type { Skills } from "./data/skills";
import { officeName } from "./offices";
import { say, type FeedMessage } from "../i18n/messages";
import { activityLabel } from "./activity";
import { tr } from "../i18n/core";
import { homeCc } from "./data/offices";
import { holidayLabel, holidayRule } from "./holidays";
// People: schedule and fatigue, learning by doing, morale and the career ladder.
import type { GameState, Person, Sk } from "./types";
import { dateOf, dow, firstName } from "./core";
import { CNAME, LV, MG, ROLES, TOP_IC, TOP_MGR, roleOf, topRole } from "./data/people";
import { income, outgoings } from "./life";
import { capacityAll } from "./offices";
import { cityById } from "./data/offices";
import { homeCity } from "./homes";

export const SCHED_DAYS = {
  wk: { l: "Monday–Friday", d: [1, 2, 3, 4, 5] },
  six: { l: "Monday–Saturday", d: [1, 2, 3, 4, 5, 6] },
  all: { l: "Every day", d: [0, 1, 2, 3, 4, 5, 6] },
} as const;
/** [M74] Mentoring (Allen et al. 2004 meta-analysis; Kram 1985): the mentee learns ×1.6, the mentor gives 10% of their time per mentee, at most 2. */
export const MENTOR_TIME = 0.1,
  MAX_MENTEES = 2;
/** [M74] Formal training (Arthur et al. 2003, meta-analysis d ≈ 0.6; Ericsson et al. 1993, deliberate practice).
 * x = learning pace on the trained skill while away; books speed up all learning ×1.25 for 30 days without time off. */
export const TRAINING = {
  books: { l: "Books and tutorials", days: 30, cost: 150, x: 0, away: 0 },
  course: { l: "A training course", days: 5, cost: 1200, x: 4, away: 5 },
  conf: { l: "A conference", days: 3, cost: 1500, x: 2.5, away: 3 },
} as const;
export const SUSTAIN = 45;
export const workday = (s: GameState) => (SCHED_DAYS[s.sched.days].d as readonly number[]).includes(dow(s));
export const core = (p: { sk: Sk }) => Math.max(...p.sk);
/** Management titles: Team Lead (3), Manager (4), Senior Manager (5), Director (6), Executive (7) by department. */
/** set each day by work.ts: a hired CEO exists (the founder then chairs) */
export let hasCeo = false;
export const setHasCeo = (v: boolean) => {
  hasCeo = v;
};
/** [M117] the founder's C-level title ("Founder & CTO"…), set daily from s.meSeat (avoids an import cycle with exec.ts) */
export let founderSeat: string | null = null;
export const setFounderSeat = (v: string | null) => {
  founderSeat = v;
};
export function mgrTitle(role: string, level: number): string {
  if (topRole(role)) return role.toUpperCase();
  const d = roleOf(role as never).d;
  if (level < 4) return tr("Team Lead · {{l}}", { l: roleOf(role as never).l });
  const T: Record<string, [string, string, string, string]> = {
    eng: ["Engineering Manager", "Senior Engineering Manager", "Engineering Director", "CTO"],
    ops: ["Infrastructure Manager", "Senior Infrastructure Manager", "Head of Infrastructure", "CTO"],
    qa: ["QA Manager", "Senior QA Manager", "QA Director", "Head of Quality"],
    design: ["Design Manager", "Senior Design Manager", "Design Director", "Head of Design"],
    product: ["Product Manager", "Senior Product Manager", "Head of Product", "Chief Product Officer"],
    security: ["Security Manager", "Senior Security Manager", "Security Director", "CISO"],
    sales: ["Sales Manager", "Senior Sales Manager", "Sales Director", "VP of Sales"],
    marketing: ["Marketing Manager", "Senior Marketing Manager", "Marketing Director", "CMO"],
    support: ["Support Manager", "Senior Support Manager", "Support Director", "Head of Customer Success"],
    finance: ["Finance Manager", "Senior Finance Manager", "Finance Director", "CFO"],
    people: ["People Manager", "Senior People Manager", "People Director", "Head of People"],
    legal: ["Legal Manager", "Senior Legal Manager", "Head of Legal", "General Counsel"],
  };
  const t = T[d] ?? ["Manager", "Senior Manager", "Director", "Executive"];
  return t[Math.max(0, Math.min(3, level - 4))];
}
/** [#146] Job titles and role names stay in English (the maintainer's choice): the Spanish sweep skips them. */
export const jobTitles = () => [
  ...ROLES.map((r) => r.l),
  ...LV,
  ...MG.filter(Boolean),
  ...[
    "Junior web developer",
    "Software engineer",
    "Senior software engineer",
    "Staff engineer",
    "Senior Staff engineer",
    "Principal engineer",
    "Senior Principal engineer",
    "Distinguished engineer",
    "Engineering Fellow",
    "Junior web designer",
    "Web designer",
    "UX/UI designer",
    "Senior designer",
    "Lead designer",
    "Senior Staff designer",
    "Design director",
    "Principal designer",
    "Head of design",
    "Design Fellow",
    "IT technician",
    "Systems administrator",
    "DevOps engineer",
    "Senior sysadmin",
    "Senior DevOps engineer",
    "Infrastructure lead",
    "Senior Staff infrastructure engineer",
    "Head of IT",
    "Principal infrastructure engineer",
    "CTO",
    "Infrastructure Fellow",
    "Sales assistant",
    "Account executive",
    "Senior account manager",
    "Sales lead",
    "Senior Staff account manager",
    "Sales director",
    "Principal account manager",
    "VP of sales",
    "Sales Fellow",
    "Operations engineer",
    "Site reliability engineer",
    "Senior SRE",
    "Staff SRE",
    "Senior Staff SRE",
    "SRE manager",
    "Principal SRE",
    "Head of reliability",
    "Reliability Fellow",
    "Security analyst",
    "Security engineer",
    "Senior security engineer",
    "Security architect",
    "Senior Staff security engineer",
    "Security manager",
    "Principal security engineer",
    "CISO",
    "Security Fellow",
    "Junior DBA",
    "Database administrator",
    "Database reliability engineer",
    "Senior DBA",
    "Senior database reliability engineer",
    "Lead DBA",
    "Senior Staff database engineer",
    "Head of data platform",
    "Principal database engineer",
    "Director of data infrastructure",
    "Database Fellow",
    "Senior Engineering Manager",
    "Engineering Director",
    "Infrastructure Manager",
    "Senior Infrastructure Manager",
    "Senior QA Manager",
    "QA Director",
    "Senior Design Manager",
    "Design Director",
    "Product Manager",
    "Senior Product Manager",
    "Senior Security Manager",
    "Security Director",
    "Senior Sales Manager",
    "Sales Director",
    "Senior Marketing Manager",
    "Marketing Director",
    "Senior Support Manager",
    "Support Director",
    "Senior Finance Manager",
    "Finance Director",
    "Senior People Manager",
    "People Director",
    "Legal Manager",
    "Senior Legal Manager",
  ],
  ...["Engineering Manager", "CTO", "Head of Infrastructure", "QA Manager", "Head of Quality", "Design Manager", "Head of Design"],
  ...["Head of Product", "Chief Product Officer", "Security Manager", "CISO", "Sales Manager", "VP of Sales", "Marketing Manager"],
  ...["CMO", "Support Manager", "Head of Customer Success", "Finance Manager", "CFO", "People Manager", "Head of People"],
  ...[
    "Head of Legal",
    "General Counsel",
    "Manager",
    "Director",
    "Founder",
    "Founder & Chair",
    "CEO",
    "COO",
    "CSO",
    "Chief Executive Officer",
  ],
];
/** The title a job post advertises. */
export const postTitle = (role: string, lvl: number, mgr?: boolean) =>
  mgr && lvl >= 3 ? mgrTitle(role, lvl) : `${LV[Math.min(TOP_IC, Math.max(0, lvl))]} ${roleOf(role as never).l}`;
export const titleOf = (p: Person) =>
  topRole(p.role)
    ? p.role.toUpperCase()
    : p.founder && founderSeat
      ? founderSeat
      : p.founder && hasCeo
        ? `Founder & Chair${p.role !== "founder" ? ` · ${roleOf(p.role).l}` : ""}`
        : p.track === "mgr" && p.level >= 4 && !p.founder
          ? mgrTitle(p.role, p.level)
          : p.founder
            ? p.role === "founder"
              ? "Founder"
              : roleOf(p.role).l
            : p.internUntil != null
              ? `Intern · ${roleOf(p.role).l}`
              : p.track === "mgr" && p.level >= 3
                ? `${MG[Math.min(TOP_MGR, p.level)]} · ${roleOf(p.role).l}`
                : `${LV[Math.min(TOP_IC, Math.max(0, p.level))]} ${roleOf(p.role).l}`;
/** [M120] The title someone joined with: stored at hire; for people hired before that, worked back from the
 * promotions in their log (one level each; a move to management came later, so they joined as an individual contributor). */
export const joinedTitle = (p: Person): string => {
  if (p.joinedAs) return p.joinedAs;
  const promos = (p.log ?? []).filter((e) => e.k === "promo").length,
    mgr = (p.log ?? []).some((e) => e.k === "mgr");
  return titleOf({ ...p, level: Math.max(1, p.level - promos), track: mgr ? "ic" : p.track });
};
/** Cost of living for one person in Spain, rising with inflation (~2.5%/yr, INE CPI average). */
export const livingCost = (s: GameState) => outgoings(s);
/** [M48] Scarcity and cognition (Mani, Mullainathan, Shafir & Zhao 2013): money worries tax attention.
 * Paying yourself under living costs with no savings to cover it: output and learning × 0.9; morale −8. */
export const moneyStress = (s: GameState) => {
  const f = s.people.find((x) => x.founder);
  return !!f && income(s) < livingCost(s) && s.savings <= 0;
};
export const stressMult = (s: GameState, p: Person) => (p.founder && moneyStress(s) ? 0.9 : 1);

export function employerHours(s: GameState): number {
  return [1, 2, 3, 4, 5].includes(dow(s)) && !holidayRule(s, homeCc(s)) ? 8 : 0;
}

/** Effective person-days of work today: hours/8 × fatigue efficiency. */
export const labor = (p: Person) => (p.hours / 8) * rested(p.fatigue);

/** Skill weights an activity trains. */
export const maxLevel = (p: Pick<Person, "track">) => (p.track === "mgr" ? TOP_MGR : TOP_IC);
export const hasNextLevel = (p: Pick<Person, "track" | "level">) => p.level < maxLevel(p);
/** Management levels (Team Lead 3, Manager 4, Senior Manager 5, Director 6, Executive 7) need leadership instead of craft skill. */
export const LEAD_MIN = [0, 0, 0, 40, 60, 70, 80, 90];
export const nextTitle = (p: Person, track = p.track) =>
  track === "mgr" && p.level + 1 >= 3
    ? mgrTitle(p.role, Math.min(TOP_MGR, p.level + 1))
    : (LV[Math.min(TOP_IC, p.level + 1)] ?? LV[TOP_IC]);

/** Share of a lead's day spent leading: Team Lead 30% (still 70% hands-on), Manager 70%, Senior Manager 80%, Director 90%, Executive 95%. */
// the founder can lead their own team too (Team Lead time), but never decides "for you" (see leadership.ts)
export const leadShare = (p: Person) =>
  p.founder ? (p.leads ? 0.3 : 0) : p.track === "mgr" && p.level >= 3 ? ([0, 0, 0, 0.3, 0.7, 0.8, 0.9, 0.95][p.level] ?? 0) : 0;
/** Morale relaxes toward its target ([M9] EWMA); promotion readiness raises a decision. */
/** [M95] Promotion rounds (calibration cycles, as most firms run them once or twice a year): people ask only in the round's
 * month, once per round; between rounds nobody asks and waiting doesn't hurt. [] = any time (asks the day they're ready). */
export const promoRounds = (s: GameState) => s.promoRounds ?? [2, 8];
/** The next month promotions open, as a label ("now", "Sep 2002"…). */
export function nextRound(s: GameState): string {
  const r = promoRounds(s),
    d = dateOf(s);
  if (!r.length || r.includes(d.getMonth())) return "now";
  for (let k = 1; k <= 12; k++) {
    const m = (d.getMonth() + k) % 12;
    if (r.includes(m))
      return `${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m]} ${d.getFullYear() + (d.getMonth() + k >= 12 ? 1 : 0)}`;
  }
  return "now";
}

export const capacity = (s: GameState) => capacityAll(s);
export { firstName };

/** On holiday today. */
export const onVacation = (s: GameState, p: Person) => !!p.vac && s.day >= p.vac.from && s.day <= p.vac.to;
/** The morale factors' names (kept English in the state; shown with tr(k)), listed so the language files get them. */
export const moraleLabels = () => [
  tr("Base"),
  tr("Your income and life"),
  tr("A day job on the side"),
  tr("A good lead"),
  tr("Equipment"),
  tr("Fatigue"),
  tr("Holidays"),
  tr("Nothing to do"),
  tr("Perks"),
  tr("Waiting for a promotion"),
  tr("Pay vs market"),
  tr("No raise in a while"),
  tr("Office"),
  tr("Office (remote: none)"),
  tr("Wages paid late"),
  tr("Recognition"),
  tr("Events"),
  tr("Job cuts"),
];
/** Where someone works from: their office's city, or home (their country, or your home city for you) when remote. */
export function workPlace(s: GameState, p: Person): { cc: string; l: string; mode: "onsite" | "hybrid" | "remote" } {
  const mode = p.mode ?? "onsite";
  if (mode === "remote" || !s.offices.length) {
    if (p.founder) {
      const c = cityById(homeCity(s));
      return { cc: c.cc, l: tr("Home · {{v0}}", { v0: c.l }), mode };
    }
    return { cc: p.cc, l: tr("Remote · {{v0}}", { v0: CNAME[p.cc] ?? p.cc }), mode };
  }
  const o = s.offices.find((x) => x.id === p.office) ?? s.offices.find((x) => x.id === s.hq)!;
  const c = cityById(o.city);
  return { cc: c.cc, l: `${mode === "hybrid" ? "Hybrid · " : ""}${officeName(o)}, ${c.l}`, mode };
}

/** Someone in a list of the staff, as Dzygar sees them (dzygar/game/src/people_page.rs). */
export interface StaffRow {
  id: string;
  /** null: the work they have in hand (their activities) */
  status: FeedMessage | null;
  /** the public holiday they are off for today, by its rule */
  holiday: string | null;
  /** chance of leaving within a year */
  risk: number;
  /** what the market pays for their level where they work */
  market: number;
  /** share of the market they earn more than, from 0 to 1 */
  pos: number;
  /** paid holidays a year and still left, in working days, and the last day of those they ask for */
  vacAllow: number;
  vacLeft: number;
  reqTo: number | null;
  /** good enough for the next level */
  eligible: boolean;
  probation: boolean;
  /** the skill their job is judged on, with its blend when the role mixes skills */
  craft: { k: FeedMessage; v: number; mix: FeedMessage | null };
  /** share of their department they do better than, from 0 to 1 */
  pct: number | null;
}
export interface PersonCard extends StaffRow {
  perf: { pct: number; peers: number } | null;
  /** how fast they learn, 1 being usual */
  learns: number;
  /** what the next level asks for; none at the top, for interns and for you */
  next: { k: FeedMessage; v: number; need: number; mix: FeedMessage | null } | null;
  /** what they expect for it, and what the market pays there */
  want: number;
  nextMarket: number;
  /** their own case for it, once they are good enough */
  case: FeedMessage | null;
  /** someone else already has the top job it leads to */
  taken: FeedMessage | null;
  canLead: boolean;
  severance: Severance;
  /** what morale is heading toward, and why */
  morale: { target: number; parts: { k: string; v: number; tip: FeedMessage | null }[] };
}
export const staff = (s: GameState) => ask<StaffRow[]>(s, { q: "staff" });
const places = new WeakMap<StaffRow[], Map<string, StaffRow>>();
/** Someone's row in the staff list. */
export function staffRow(s: GameState, id: string): StaffRow {
  const all = staff(s);
  let at = places.get(all);
  if (!at) {
    at = new Map(all.map((x) => [x.id, x]));
    places.set(all, at);
  }
  return at.get(id)!;
}
export const personCard = (s: GameState, id: string) => ask<PersonCard>(s, { q: "person", id });
/** The chance they take a promotion at a salary. */
export const offerOdds = (s: GameState, id: string, salary: number) => ask<number>(s, { q: "offerOdds", id, salary });
/** What someone is doing today. */
export function statusText(s: GameState, p: Person, row: StaffRow): string {
  if (row.holiday) return tr("Public holiday: {{h}}", { h: holidayLabel(workPlace(s, p).cc, row.holiday) });
  if (row.status) return say(row.status);
  const main = p.activities.reduce((a, x) => (x.share > a.share ? x : a));
  return activityLabel(main) || tr("Idle");
}
/** [M17] What tiredness leaves of a day's work, as in `rested` (dzygar/game/src/crew.rs). */
export const rested = (fatigue: number) => (fatigue <= SUSTAIN ? 1 : Math.max(0.55, 1 - (fatigue - SUSTAIN) / 100));
/** What each way of working does to people once they are used to it: tiredness, output rested = 1, and a week's work
 * against 40 good hours. */
export const paces = (s: GameState) =>
  ask<{ days: keyof typeof SCHED_DAYS; hours: number; fatigue: number; output: number; week: number }[]>(s, { q: "paces" });
/** [#183] The thirteen skills an applicant would bring on their first day. */
export const applicantSkills = (s: GameState, role: string, sk: Sk, lead = 10) => ask<Skills>(s, { q: "applicantSkills", role, sk, lead });
