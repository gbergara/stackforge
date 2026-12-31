import { STACKS } from "./data/tech";
import { toSkills } from "./data/skills";
import { probation } from "./data/probation";
import { onLeave } from "./family";
import { officeName } from "./offices";
import { clausesOnExit } from "./clauses";
import { feedMsg, listMsg, renderMessage, sentencesMsg, type FeedMessage } from "../i18n/messages";
import { activityLabel } from "./activity";
import { tr } from "../i18n/core";
import { recognitionMorale } from "./allhands";
import { lateWagesMorale } from "./insolvency";
import { eventGlow } from "./events";
import { homeCc } from "./data/offices";
import { departureNews, recordExit } from "./exits";
import { expireDecisions } from "./core";
import { deptCapWithout } from "./hr";
import { hrRetention } from "./hr";
import { isHoliday, onHoliday, holidayName } from "./holidays";
// People: schedule and fatigue, learning by doing, morale and the career ladder.
import type { Activity, CareerEv, GameState, Person, Sk } from "./types";
import { dateOf, dateStr, dow, feed, firstName, fmt$, peopleById, peopleRevision, teamOf, touchPeople } from "./core";
import { clamp } from "./models";
import { CNAME, LV, LV_MIN, MG, ROLES, TASK_W, TENURE, TOP_IC, TOP_MGR, isManagement, roleOf, topRole } from "./data/people";
import { returnGear, gearMorale, perkMorale, learnPerk } from "./gear";
import { income, lifeMorale, outgoings } from "./life";
import { capacityAll, officeMorale } from "./offices";
import { cityById } from "./data/offices";
import { homeCity } from "./homes";
import { marketRole, payWhere, setPerf } from "./wages";
import { severance } from "./labour";
import { layoffMorale, layoffQuitAnnual, layoffQuitRisk } from "./layoffs";
import { holidayGlow } from "./vacation";
import { noticeImpact, noticeImpactMsg, noticeExtraChoices } from "./noticeReview";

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
export const TAU_F = 7,
  SUSTAIN = 45,
  LEARN_R = 0.12;
/** [#23] Probation where they work: the country's usual maximum (employment.ts, labour codes / ILO EPLex), in days. */
export const probationDays = (s: GameState, p: Person) => Math.round(probation(workPlace(s, p).cc) * 30.4);
export const workday = (s: GameState) => (SCHED_DAYS[s.sched.days].d as readonly number[]).includes(dow(s));
export const core = (p: { sk: Sk }) => Math.max(...p.sk);
/** The skill a person's job is judged on: their role's skill mix (a full-stack dev is 80% Code, 20% Design);
 * support staff are judged on Support. Promotions, starting level and mentoring use it, not their best hobby. */
/** The skill a role is judged on. Roles that mix skills (e.g. full-stack: 80% code + 20% design) get a blended score,
 * named after the role, with `mix` spelling out the blend. */
export function craftOf(role: string, sk: Sk, care = 0): { k: string; v: number; mix?: string } {
  const r = roleOf(role as never);
  if (r.d === "support") return { k: "Support", v: care };
  if (r.d === "founder") return { k: ["Programming", "Design", "Operations", "Sales"][sk.indexOf(Math.max(...sk))], v: Math.max(...sk) };
  const w = r.w,
    tot = w.reduce((a, x) => a + x, 0) || 1,
    v = sk.reduce((a, x, i) => a + x * w[i], 0) / tot;
  const parts = w.map((x, i) => [x / tot, i] as const).filter(([x]) => x > 0.001);
  if (parts.length === 1) return { k: ["Programming", "Design", "Operations", "Sales"][parts[0][1]], v };
  const mix = parts
    .sort((a, b) => b[0] - a[0])
    .map(([x, i]) => `${Math.round(x * 100)}% ${["Programming", "Design", "Operations", "Sales"][i]} ${Math.round(sk[i])}`)
    .join(" + ");
  return { k: `${r.l.replace(/ (dev|engineer|specialist)$/i, "")} skill`, v, mix };
}
export const craft = (p: { role: string; sk: Sk; care?: number }) => craftOf(p.role, p.sk, p.care ?? 0);
export const levelFor = (x: number) => LV_MIN.reduce((a, m, i) => (x >= m ? i : a), 0);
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
/** [M17] efficiency falls past a sustainable load (Pencavel 2014) */
export const effOf = (F: number) => (F <= SUSTAIN ? 1 : Math.max(0.55, 1 - (F - SUSTAIN) / 100));
export const steadyF = (hpd: number, daysPerWeek: number) => (hpd * daysPerWeek) / 7 / (1 - Math.exp(-1 / TAU_F));

/** Cost of living for one person in Spain, rising with inflation (~2.5%/yr, INE CPI average). */
export const livingCost = (s: GameState) => outgoings(s);
/** [M48] Scarcity and cognition (Mani, Mullainathan, Shafir & Zhao 2013): money worries tax attention.
 * Paying yourself under living costs with no savings to cover it: output and learning × 0.9; morale −8. */
export const moneyStress = (s: GameState) => {
  const f = s.people.find((x) => x.founder);
  return !!f && income(s) < livingCost(s) && s.savings <= 0;
};
export const stressMult = (s: GameState, p: Person) => (p.founder && moneyStress(s) ? 0.9 : 1);
export function founderPayMorale(s: GameState) {
  const L = livingCost(s);
  if (moneyStress(s)) return -8;
  return clamp(4 * Math.log2(Math.max(0.25, Math.max(1, income(s)) / L)), -6, 5) + lifeMorale(s);
}

export function employerHours(s: GameState): number {
  return [1, 2, 3, 4, 5].includes(dow(s)) && !isHoliday(homeCc(s), dateOf(s)) ? 8 : 0;
}

/** Working hours today, including evenings on your own projects while employed. */
export function hoursToday(s: GameState, p: Person): number {
  if (p.sick > 0 || p.service != null) return 0;
  if (p.founder && onLeave(s)) return 0; // [#30] parental leave
  if (p.vac && s.day >= p.vac.from && s.day <= p.vac.to) return 0;
  if (p.training && p.training.kind !== "books" && s.day >= p.training.from && s.day <= p.training.until) return 0; // away on a course
  if (!p.founder && workday(s) && onHoliday(s, p)) return 0; // [M89] public holiday where they work
  const mentees = p.founder && s.employment ? 0 : (menteeCounts(s).get(p.id) ?? 0);
  if (mentees && workday(s)) return s.sched.hours * (1 - MENTOR_TIME * mentees); // [M74] time spent mentoring
  if (p.founder && s.employment) {
    const job = employerHours(s);
    return job + 10 * s.employment.sideShare * (job ? 1 : 0.8);
  }
  return workday(s) ? s.sched.hours : 0;
}
/** [#321] Mentee counts are read for every person in fatigue, learning and the UI. Cache them per people revision. */
const menteeCache = new WeakMap<
  GameState,
  { arr: Person[]; len: number; first?: Person; last?: Person; rev: number; map: Map<string, number> }
>();
export function menteeCounts(s: GameState): Map<string, number> {
  const arr = s.people,
    rev = peopleRevision(s);
  let c = menteeCache.get(s);
  if (!c || c.arr !== arr || c.len !== arr.length || c.first !== arr[0] || c.last !== arr[arr.length - 1] || c.rev !== rev) {
    const map = new Map<string, number>();
    for (const x of arr) if (x.mentor) map.set(x.mentor, (map.get(x.mentor) ?? 0) + 1);
    c = { arr, len: arr.length, first: arr[0], last: arr[arr.length - 1], rev, map };
    menteeCache.set(s, c);
  }
  return c.map;
}

/** Effective person-days of work today: hours/8 × fatigue efficiency. */
export const labor = (p: Person) => (p.hours / 8) * effOf(p.fatigue);

/** Skill weights an activity trains. */
/** Starting support skill: support staff come with it (more with seniority); others pick some up from sales work. */
export function careStart(role: string, level: number, sales: number) {
  return Math.round(role === "support" ? 25 + level * 12 : 4 + sales * 0.25);
}
/** [#129] Starting reliability skill: ops engineers come with it (more with seniority); developers have a little from
 *  their ops skill; others none. Learned on the job like support skill (exponential learning curve, [M25]). */
/** [#131] technologies of database work: the database products and SQL */
export const DB_TECHS = new Set([...STACKS.db.filter((o) => o.v !== "none").map((o) => o.skill), "SQL"]);
export function relStart(role: string, level: number, ops: number) {
  const d = roleOf(role as never)?.d;
  if (role === "sre") return 40 + level * 10;
  return Math.round(d === "ops" ? 20 + level * 10 : d === "eng" || d === "qa" || d === "founder" ? 0.2 * ops : 0);
}
/** [#131] Starting database skill: DBAs come with it (more with seniority); engineers and ops know some SQL. */
export function dbStart(role: string, level: number, code: number, ops: number) {
  const d = roleOf(role as never)?.d;
  return Math.round(role === "dba" ? 30 + level * 10 : ["eng", "ops", "qa", "founder"].includes(d ?? "") ? 0.25 * (code + ops) : 0);
}
/** [#130] Starting security skill: security engineers come with it (more with seniority); engineers and ops have a little. */
export function secStart(role: string, level: number, code: number, ops: number) {
  const d = roleOf(role as never)?.d;
  return Math.round(d === "security" ? 20 + level * 10 : ["eng", "ops", "qa", "founder"].includes(d ?? "") ? 0.1 * (code + ops) : 0);
}
/** [#183] An applicant's thirteen skills (what they'd bring on their first day). */
export function applicantSkills(role: string, sk: Sk, lead = 10) {
  const lv = levelFor(Math.max(...sk));
  return toSkills({
    role: role as never,
    sk,
    lead,
    care: careStart(role, lv, sk[3]),
    rel: relStart(role, lv, sk[2]),
    sec: secStart(role, lv, sk[0], sk[2]),
    db: dbStart(role, lv, sk[0], sk[2]),
  });
}
export function activityW(a: Activity): Sk {
  if (a.w) return a.w;
  if (a.task) return TASK_W[a.task];
  switch (a.detail?.kind) {
    case "sales":
    case "prospecting":
    case "bizdev":
      return [0, 0, 0, 1];
    case "marketing":
    case "brand":
      return [0, 0.4, 0, 0.6];
    case "support":
      return [0.15, 0, 0.15, 0.25];
    case "employer":
      return [0.8, 0, 0.1, 0.15];
    default:
      return [0, 0, 0, 0];
  }
}

export function learnFactors(s: GameState, p: Person): [string, number][] {
  const t = teamOf(s, p.id),
    byId = peopleById(s);
  const mentor =
    !!t &&
    t.members.some((id) => {
      const m = byId.get(id);
      return m && m !== p && craft(m).v > craft(p).v + 15;
    });
  return (
    [
      ["Fast learner", /Fast learner|Eager/.test(p.trait) ? 1.4 : 1],
      ...((): [string, number][] => {
        // [M73] proximity (Emanuel, Harrington & Pallais 2023): sitting together means more feedback; remote people get half the mentoring benefit, hybrid three quarters
        const prox = p.mode === "remote" ? 0.5 : p.mode === "hybrid" ? 0.75 : 1,
          adj = (m: number) => 1 + (m - 1) * prox;
        const m = p.mentor ? byId.get(p.mentor) : undefined;
        const mode = (p.mode === "remote" ? tr("Remote") : tr("Hybrid")).toLowerCase();
        if (m)
          return [
            [
              prox < 1
                ? tr("Mentored by {{name}} ({{mode}})", { name: firstName(m), mode })
                : tr("Mentored by {{name}}", { name: firstName(m) }),
              adj(1.6),
            ],
          ];
        return [[prox < 1 && mentor ? tr("Mentor on the team ({{mode}})", { mode }) : tr("Mentor on the team"), mentor ? adj(1.3) : 1]];
      })(),
      ["Self-study", p.training?.kind === "books" && s.day <= p.training.until ? 1.25 : 1],
      ["Morale", p.morale / 80],
      ["Manager (less hands-on)", p.track === "mgr" && !p.founder ? 0.5 : 1],
      ["Potential", p.potential ?? 1],
      ["Doing everything yourself", p.founder && s.people.length <= 2 ? 1.5 : 1],
      ["Tech library", learnPerk(s)],
      ["Money worries", stressMult(s, p)],
      // [M49] human capital investment (Becker 1964): a salary well above living costs buys books, courses and conferences
      ["Books and courses you can afford", p.founder && p.salary >= 1.5 * livingCost(s) ? 1.1 : 1],
    ] as [string, number][]
  ).filter((f) => Math.abs(f[1] - 1) > 0.005);
}
export const learnSpeed = (s: GameState, p: Person) => learnFactors(s, p).reduce((a, f) => a * f[1], 1);

/** [M9] What morale is heading toward, as named parts (they add up, then clamp to 5–95). */
export function moraleParts(s: GameState, p: Person, tips = true): { k: string; v: number; tip: string }[] {
  const out: { k: string; v: number; tip: string }[] = [];
  // tips are only built for the UI: the daily tick asks for the sum alone (300 people × every day adds up)
  const add = (k: string, v: number, tip: string | (() => string)) => {
    if (Math.abs(v) >= 0.05) out.push({ k, v, tip: !tips ? "" : typeof tip === "function" ? tip() : tr(tip) });
  };
  const lay = officeMorale(s, p.id),
    tired = 0.6 * Math.max(0, p.fatigue - 50),
    hol = holidayGlow(s, p);
  if (p.founder) {
    add("Base", 75, "Your own company: you start motivated");
    add("Your income and life", founderPayMorale(s), "What you take home against living costs, your home and your car");
    if (s.employment) add("A day job on the side", -6, "Working for someone else as well");
  } else {
    add("Base", 70, "Anyone at a decent job");
    const mk = localMarket(s, p),
      gap = p.salary / Math.max(1, mk) - 1;
    add("Pay vs market", 40 * gap, () =>
      tr("{{v0}} vs {{v1}} for their level where they work: each 10% over or under moves morale by 4", {
        v0: fmt$(p.salary),
        v1: fmt$(mk),
      }),
    );
    // [M85] pay expectations: after 18 months without a raise or promotion, each further 6 months costs 2 (max −8);
    // less if they're already paid above the market (Adams 1963, equity theory)
    const lastPay = Math.max(
      p.hired,
      p.log?.length ? -1e9 : s.day - 365 /* saves from before the career log */,
      ...(p.log ?? []).filter((e) => (e.k === "pay" && e.sal > (e.was ?? 0)) || e.k === "promo").map((e) => e.d),
    );
    const stale = (s.day - lastPay) / 30.4;
    if (stale > 18)
      add("No raise in a while", -Math.min(8, 2 * Math.ceil((stale - 18) / 6)) * (gap > 0.1 ? 0.5 : 1), () =>
        tr("Last raise or promotion {{v0}} months ago. A yearly review keeps this away.", { v0: Math.round(stale) }),
      );
    const t = teamOf(s, p.id);
    let best = 0;
    if (t) {
      const byId = peopleById(s);
      for (const id of t.members) {
        const x = byId.get(id);
        if (x && x !== p && x.lead > best && leadShare(x) > 0) best = x.lead;
      }
    }
    add("A good lead", best ? 2 + 6 * (best / 100) : 0, "Someone on their team leads it; better leadership, more");
    const wait = p.readySince != null ? s.day - p.readySince : 0;
    if (wait > 30) add("Waiting for a promotion", -20, () => tr("Ready for {{v0}} for {{v1}} days", { v0: nextTitle(p), v1: wait }));
    const idle = p.activities.every((a) => !a.target || a.target.kind === "lead") && p.hours > 0 && leadShare(p) < 0.9;
    if (idle) add("Nothing to do", -12, "Their team isn't pointed at any work they can do");
  }
  add(
    p.mode === "remote" ? "Office (remote: none)" : "Office",
    lay,
    "Coworking +2, own office +4, ±1 per 10 points of condition, −3 during renovation; half for hybrid",
  );
  add("Equipment", gearMorale(s, p), "A fast computer, good chair and desk, a second screen");
  add("Perks", perkMorale(s), "Company perks: best one of each kind");
  add("Fatigue", -tired, () => tr("Fatigue {{v0}}: every point over 50 costs 0.6", { v0: Math.round(p.fatigue) }));
  add("Holidays", hol, "On holiday, or recently back");
  if (!p.founder)
    add("Wages paid late", lateWagesMorale(s), () =>
      tr("The company closed {{count}} months in a row below zero: salaries went out late and in part", {
        count: s.insolv?.late ?? 0,
      }),
    );
  if (!p.founder && (s.layoffs?.length || s.layoffNotice))
    add("Job cuts", layoffMorale(s), "People were let go, or will be soon. The memory fades over a year; a second round adds to it");
  if (!p.founder)
    add(
      "Recognition",
      recognitionMorale(s, p),
      "A top-performer medal at the all-hands: gold +6, silver +5, bronze +4, fading over the quarter",
    );
  if (!p.founder)
    add(
      "Events",
      eventGlow(s, p),
      "Team lunches, offsites, parties, hackathons and the all-hands: fading over weeks, half as much when repeated soon (max +10)",
    );
  return out;
}
export function moraleTarget(s: GameState, p: Person): number {
  return clamp(
    moraleParts(s, p, false).reduce((a, x) => a + x.v, 0),
    5,
    95,
  );
}

export const maxLevel = (p: Pick<Person, "track">) => (p.track === "mgr" ? TOP_MGR : TOP_IC);
export const hasNextLevel = (p: Pick<Person, "track" | "level">) => p.level < maxLevel(p);
const tenureLeft = (s: GameState, p: Person) => {
  if (!hasNextLevel(p)) return Infinity;
  return Math.max(0, (TENURE[Math.min(TENURE.length - 1, p.level)] ?? 1095) - (s.day - p.levelSince));
};
/** Management levels (Team Lead 3, Manager 4, Senior Manager 5, Director 6, Executive 7) need leadership instead of craft skill. */
export const LEAD_MIN = [0, 0, 0, 40, 60, 70, 80, 90];
export const barFor = (p: Person, lvl: number): { k: string; v: number; need: number; mix?: string } =>
  p.track === "mgr" && lvl >= 3
    ? { k: "Leadership", v: p.lead, need: LEAD_MIN[Math.min(TOP_MGR, lvl)] }
    : { ...craft(p), need: LV_MIN[Math.min(TOP_IC, lvl)] };
/** Meets the skill (or leadership) bar for the next level: you may promote them now. */
export const eligible = (p: Person) =>
  !p.founder && p.internUntil == null && hasNextLevel(p) && barFor(p, p.level + 1).v >= barFor(p, p.level + 1).need;
/** Eligible and has served the usual time at this level: they will ask. */
export const canPromote = (s: GameState, p: Person) => eligible(p) && tenureLeft(s, p) === 0 && !seatTaken(s, p);
/** A company has one CTO, one CFO, one Head of People…: the top seat of a department can't be doubled. */
export function seatTaken(s: GameState, p: Person): string {
  if (p.track !== "mgr" || p.level + 1 < TOP_MGR) return "";
  const t = mgrTitle(p.role, TOP_MGR),
    who = s.people.find((x) => x !== p && x.track === "mgr" && x.level >= TOP_MGR && mgrTitle(x.role, TOP_MGR) === t);
  return who ? tr("{{name}} is already {{t}}.", { name: who.name, t }) : "";
}
/** [Run 0.72.1] One holder per top title, whatever made the second one (a move to management at Executive level, an
 *  acquisition or a subsidiary merging in): the one longest in the post keeps it, the other steps down to Director
 *  (level 6) of the same department on the same pay. Runs on load and daily. */
export function oneTopSeat(s: GameState) {
  const by = new Map<string, Person[]>();
  for (const p of s.people)
    if (!p.founder && p.track === "mgr" && p.level >= TOP_MGR) {
      const t = mgrTitle(p.role, TOP_MGR);
      by.set(t, [...(by.get(t) ?? []), p]);
    }
  for (const [t, ps] of by) {
    if (ps.length < 2) continue;
    const [keep, ...rest] = [...ps].sort((a, b) => (a.levelSince ?? 0) - (b.levelSince ?? 0));
    for (const p of rest) {
      p.level = TOP_MGR - 1;
      p.levelSince = s.day;
      touchPeople(s);
      logCareer(s, p, "seat", `Became ${mgrTitle(p.role, TOP_MGR - 1)}: ${keep.name} is ${t}`);
      feed(
        s,
        "",
        feedMsg("One {{t}}: {{name}}", { t, name: keep.name }),
        feedMsg("{{other}} becomes {{title}} under {{name}}, on the same pay. A department has one head.", {
          other: p.name,
          title: mgrTitle(p.role, TOP_MGR - 1),
          name: firstName(keep),
        }),
      );
    }
  }
}
export const nextTitle = (p: Person, track = p.track) =>
  track === "mgr" && p.level + 1 >= 3
    ? mgrTitle(p.role, Math.min(TOP_MGR, p.level + 1))
    : (LV[Math.min(TOP_IC, p.level + 1)] ?? LV[TOP_IC]);

const COUNTERS = new Set(["Bugs fixed", "Features shipped", "Contracts delivered"]);
/** Output per working day since the last promotion. */
export const outputRate = (p: Person) =>
  Object.entries(p.rec)
    .filter(([k]) => !COUNTERS.has(k))
    .reduce((a, [, v]) => a + v, 0) / Math.max(20, p.workDays);
export const phi = (z: number) => 1 / (1 + Math.exp(-1.702 * z)); // logistic approximation of the normal CDF (Bowling et al. 2009)
/** [M37] Calibration: z-score of output per day against peers in the same discipline. The peer spread is
 * regularised to at least 25% of their mean so tiny or near-identical peer groups don't turn ordinary differences
 * into 0th/100th percentiles. */
export interface PerfEntry {
  pct: number;
  peers: number;
  mean: number;
  rate: number;
}
type PerfGroup = { rates: Map<Person, number>; sum: number; sumSq: number };
type PerfCache = {
  day: number;
  rev: number;
  arr: Person[];
  len: number;
  first?: Person;
  last?: Person;
  groups: Map<string, Map<string, PerfGroup>>;
};
// [#321] Peer calibration is read for every person during reviews and poaching. The peers of one discipline share
// the same mean and spread: aggregate each discipline once per day/roster revision instead of scanning the roster
// again for every person (startup poach day was O(n²)). The arithmetic matches the direct per-person formula.
const perfCache = new WeakMap<GameState, PerfCache>();
function perfGroups(s: GameState, variant: string, valueOf: (p: Person) => number): Map<string, PerfGroup> {
  const arr = s.people,
    rev = peopleRevision(s);
  let c = perfCache.get(s);
  if (
    !c ||
    c.day !== s.day ||
    c.rev !== rev ||
    c.arr !== arr ||
    c.len !== arr.length ||
    c.first !== arr[0] ||
    c.last !== arr[arr.length - 1]
  ) {
    c = { day: s.day, rev, arr, len: arr.length, first: arr[0], last: arr[arr.length - 1], groups: new Map() };
    perfCache.set(s, c);
  }
  let groups = c.groups.get(variant);
  if (!groups) {
    groups = new Map();
    c.groups.set(variant, groups);
  }
  if (!groups.size) {
    for (const x of arr)
      if (!x.founder && x.workDays >= 20) {
        const d = roleOf(x.role).d,
          g = groups.get(d) ?? { rates: new Map(), sum: 0, sumSq: 0 },
          v = valueOf(x);
        g.rates.set(x, v);
        g.sum += v;
        g.sumSq += v * v;
        groups.set(d, g);
      }
  }
  return groups;
}
function perfEntry(s: GameState, p: Person, variant: string, valueOf: (p: Person) => number): PerfEntry | null {
  if (p.workDays < 20) return null;
  const groups = perfGroups(s, variant, valueOf),
    g = groups.get(roleOf(p.role).d);
  if (!g) return null;
  const own = g.rates.get(p),
    inGroup = own !== undefined,
    peers = g.rates.size - (inGroup ? 1 : 0);
  if (peers < 2) return null;
  const rate = inGroup ? own! : valueOf(p),
    sum = g.sum - (inGroup ? rate : 0),
    sumSq = g.sumSq - (inGroup ? rate * rate : 0),
    m = sum / peers,
    raw = Math.sqrt(Math.max(0, sumSq / peers - m * m)),
    sd = Math.max(raw, m * 0.25) || 1;
  return { pct: phi((rate - m) / sd), peers, mean: m, rate };
}
export function perfOf(s: GameState, p: Person): PerfEntry | null {
  return perfEntry(s, p, "work", outputRate);
}
/** Expected output factor from a person's craft skill in the same form as the work model (0.3 + skill ÷ 100), so
 * probation can compare a junior with senior peers on their own scale. */
export const productivityScale = (p: Person) => 0.3 + craft(p).v / 100;
/** [M120] Probation calibration: output per day against peers in the same discipline, divided by each person's
 * expected skill factor (a junior is not failed for producing less than a senior). Peer spread is regularised to at
 * least 25% of the mean so tiny or near-identical peer groups never yield 0th/100th percentiles. */
export function probationPerf(s: GameState, p: Person): PerfEntry | null {
  return perfEntry(s, p, "probation", (x) => outputRate(x) / productivityScale(x));
}
/** The case a person makes for their promotion, from their actual work. */
export const promoCase = (s: GameState, p: Person) => renderMessage(promoCaseMsg(s, p));
export function promoCaseMsg(s: GameState, p: Person): FeedMessage {
  const top = Object.entries(p.rec)
    .filter(([k]) => !COUNTERS.has(k))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([k, v]) => feedMsg("{{days}} days of {{work}}", { days: Math.round(v), work: k.toLowerCase() }));
  const work = top.length ? listMsg(top) : feedMsg("little measurable work");
  const counted = [...COUNTERS]
    .filter((k) => p.rec[k] >= 1)
    .map((k) => feedMsg("{{n}} {{things}}", { n: Math.round(p.rec[k]), things: k.toLowerCase() }));
  const b = barFor(p, p.level + 1),
    pf = perfOf(s, p);
  const lines = [
    feedMsg("In {{months}} months as {{title}}: {{record}}. {{skill}} {{score}} meets the {{next}} bar ({{need}}).", {
      months: Math.round((s.day - p.recSince) / 30),
      title: titleOf(p),
      record: counted.length ? feedMsg("{{a}}; {{b}}", { a: work, b: listMsg(counted) }) : work,
      skill: b.k,
      score: Math.floor(b.v),
      next: nextTitle(p),
      need: b.need,
    }),
  ];
  if (pf) {
    const stats = { percent: Math.max(1, Math.round((1 - pf.pct) * 100)), count: pf.peers + 1 };
    lines.push(
      roleOf(p.role).d === "eng"
        ? feedMsg("Output per day is in the top {{percent}}% of {{count}} engineers.", stats)
        : feedMsg("Output per day is in the top {{percent}}% of {{count}} peers.", stats),
    );
  }
  if (p.refused) lines.push(feedMsg("You said no {{n}} days ago.", { n: s.day - p.refused }));
  return sentencesMsg(lines);
}
/** [M38] Voluntary turnover as a discrete-time hazard (Allison 1982) driven by morale, pay and refused promotions. */
export function quitHazard(s: GameState, p: Person, retention = hrRetention(s), extra?: { share: number; care?: boolean }): number {
  if (p.founder || p.internUntil != null || p.notice || p.poach) return 0;
  const pay = p.salary / localMarket(s, p);
  // [M73] hybrid work cut quits by a third (Bloom, Han & Liang 2024); fully remote as well (Bloom et al. 2015)
  const wfh = p.mode === "hybrid" || p.mode === "remote" ? 0.67 : 1;
  // [M118] acquired staff leave about twice as often in their first two years (Ranft & Lord 2000; Kapoor & Lim 2007)
  const acq = p.acquired != null && s.day - p.acquired < 730 ? 2 : 1;
  // [#361] layoffs raise quitting through the published downsizing rates, not twice through the morale hit too
  const morale = clamp(p.morale - (p.cut ?? layoffMorale(s)), 1, 100);
  const base =
    acq *
    retention *
    wfh *
    Math.min(
      0.35,
      0.004 * Math.exp((60 - morale) / 9) +
        (p.refused && s.day - p.refused < 180 ? 0.03 : 0) +
        (pay < 0.9 ? 0.02 : 0) +
        (p.readySince != null && s.day - p.readySince > 60 ? 0.02 : 0),
    );
  return layoffQuitRisk(base, layoffQuitAnnual(s, extra));
}
export function depart(s: GameState, id: string, why: string): string {
  const p = s.people.find((x) => x.id === id);
  if (!p || p.founder) return "";
  // [M91] exit interview: with HR you learn what really drove them out (Lee & Mitchell 1994: most quits follow a "shock" or a slow build-up)
  const hr = why === "resigned" ? deptCapWithout(s, p) : null;
  const reasons = hr?.cap
    ? moraleParts(s, p, false)
        .filter((x) => x.v < 0 && x.k !== "Base")
        .sort((a, b) => a.v - b.v)
        .slice(0, 2)
        .map((x) => ({ k: x.k, v: Math.round(x.v) }))
    : [];
  const pay = p.salary / Math.max(1, localMarket(s, p)),
    pf = perfOf(s, p);
  const kind: "contract ended" | "poached" | "resigned" = why === "contract ended" ? "contract ended" : p.leftFor ? "poached" : "resigned";
  recordExit(s, p, kind, {
    reasons: hr?.cap ? reasons : undefined,
    hr: hr?.cap ? hr.who : undefined,
    pay,
    regret: !!pf && pf.pct >= 0.67,
  });
  const [first, second] = reasons.map(({ k, v }) => feedMsg("{{factor}} ({{impact}})", { factor: feedMsg(k), impact: v }));
  const exit = first
    ? feedMsg(" Exit interview with {{interviewer}}: {{factors}}{{pay}}.", {
        interviewer: hr?.who,
        factors: second ? feedMsg("{{first}} and {{second}}", { first, second }) : first,
        pay: pay < 0.9 ? feedMsg("; pay was {{pct}}% below market", { pct: Math.round((1 - pay) * 100) }) : "",
      })
    : "";
  const reason =
    why === "contract ended"
      ? feedMsg("Their contract ended.")
      : p.leftFor
        ? feedMsg("They took a job with {{company}}.", { company: p.leftFor })
        : feedMsg("They resigned.");
  clausesOnExit(s, p, p.leftFor); // [#19]
  s.people = s.people.filter((x) => x !== p);
  expireDecisions(s); // their open questions close at once
  const mates = s.teams.find((t) => t.members.includes(p.id))?.members.slice() ?? []; // before they leave the team
  dropRefs(s, p); // mentees lose their mentor; the teams drop them
  leaverShock(s, p, 3, mates);
  departureNews(s, p, feedMsg("{{reason}} Their work is now on the rest of the team.{{exit}}", { reason, exit }));
  return tr("{{v0}} has left.", { v0: firstName(p) });
}
/** [#181] The notice decision: why they are leaving, what depends on them, and one-click cover options. */
export function noticeDecision(s: GameState, p: Person) {
  const why =
    p.refused && s.day - p.refused < 180
      ? feedMsg("You turned down their promotion.")
      : p.salary < 0.9 * localMarket(s, p)
        ? feedMsg("They're paid below market ({{v0}}).", { v0: fmt$(localMarket(s, p)) })
        : p.fatigue > 60
          ? feedMsg("They're burned out.")
          : feedMsg("Morale has been low.");
  const impact = noticeImpact(s, p);
  return feed(
    s,
    "decision",
    feedMsg("{{name}} hands in their notice", { name: p.name }),
    feedMsg("{{v0}} has another offer and leaves in 14 days. {{why}}{{impact}}", {
      v0: titleOf(p),
      why,
      impact: noticeImpactMsg(impact),
    }),
    [
      { label: feedMsg("Counter-offer +15%"), action: { t: "retain", id: p.id, pct: 15 } },
      ...(eligible(p) ? [{ label: feedMsg("Promote to {{v0}}", { v0: nextTitle(p) }), action: { t: "promote", id: p.id } } as const] : []),
      ...noticeExtraChoices(p, impact),
      { label: feedMsg("Let them go"), action: { t: "acceptResignation", id: p.id } },
    ],
  );
}
/** [M120] A colleague leaving hurts the people who worked with them (turnover contagion: Felps et al. 2009, AMJ 52(3)):
 * their own team takes the full hit; everyone else a share that shrinks with company size (5 / headcount). */
export function leaverShock(s: GameState, leaver: { id: string }, hit: number, teamIds?: string[]) {
  const mates = new Set(teamIds ?? s.teams.find((t) => t.members.includes(leaver.id))?.members ?? []);
  const n = Math.max(5, s.people.filter((x) => !x.founder).length),
    far = (hit * 5) / n;
  for (const x of s.people) if (!x.founder && x.id !== leaver.id) x.morale = Math.max(1, x.morale - (mates.has(x.id) ? hit : far));
}
/** Share of a lead's day spent leading: Team Lead 30% (still 70% hands-on), Manager 70%, Senior Manager 80%, Director 90%, Executive 95%. */
// the founder can lead their own team too (Team Lead time), but never decides "for you" (see leadership.ts)
export const leadShare = (p: Person) =>
  p.founder ? (p.leads ? 0.3 : 0) : p.track === "mgr" && p.level >= 3 ? ([0, 0, 0, 0.3, 0.7, 0.8, 0.9, 0.95][p.level] ?? 0) : 0;
export const canLeadTrack = (p: Person) => !p.founder && p.track === "ic" && p.level >= 2 && p.lead >= LEAD_MIN[3];

/** [M68] What they expect with the new title: a usual promotion raise (≈10%), or half the way to the market rate
 * for the new level, whichever is more (pay then catches up over later raises); ambitious people ask a bit more. Promotion raises in
 * practice run 5–15%, larger when pay lags the market (Gibbs & Hendricks 2004; WorldatWork salary budget surveys). */
export function promoWant(s: GameState, p: Person) {
  const mkt = localMarket(s, p, Math.min(maxLevel(p), p.level + 1));
  const want = Math.max(p.salary * 1.1, p.salary + 0.5 * (0.9 * mkt - p.salary)) * (p.trait === "Ambitious" ? 1.05 : 1);
  return Math.round(Math.min(want, p.salary * 1.4) / 50) * 50;
}
/** Binary logit on the offer vs. what they expect ([M36] form): ≈88% at their number, ≈60% at 10% under. */
export const promoAcceptP = (s: GameState, p: Person, sal: number) =>
  sal < p.salary
    ? 0
    : sal >= Math.round(promoWant(s, p) / 50) * 50 || (p.counter != null && sal >= p.counter)
      ? 1
      : 1 / (1 + Math.exp(-(14 * Math.log(sal / Math.max(1, promoWant(s, p))) + 2)));

/** Morale relaxes toward its target ([M9] EWMA); promotion readiness raises a decision. */
/** [M95] Promotion rounds (calibration cycles, as most firms run them once or twice a year): people ask only in the round's
 * month, once per round; between rounds nobody asks and waiting doesn't hurt. [] = any time (asks the day they're ready). */
export const promoRounds = (s: GameState) => s.promoRounds ?? [2, 8];
export function roundNow(s: GameState): number | null {
  const r = promoRounds(s),
    d = dateOf(s);
  return !r.length ? null : r.includes(d.getMonth()) ? d.getFullYear() * 12 + d.getMonth() : -1;
}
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
export const onProbation = (s: GameState, p: Person) => !p.founder && (p.internUntil != null || s.day - p.hired < probationDays(s, p));
/** [M81] Cost of letting them go today, by the labour law where they work. */
export const severanceOf = (s: GameState, p: Person) => severance(s, p, onProbation(s, p)).amt;
export const severanceInfo = (s: GameState, p: Person) => severance(s, p, onProbation(s, p));

/** Human-readable status for the team table. */
export function statusOf(s: GameState, p: Person): string {
  if (p.poach) return tr("Weighing an offer from {{by}}", { by: p.poach.by });
  if (p.sick) return tr("Sick");
  if (p.service != null) return tr("Serving in the armed forces");
  if (p.vac && s.day >= p.vac.from && s.day <= p.vac.to) return tr("On holiday until {{v0}}", { v0: dateStr(s, p.vac.to) });
  // today's hours, worked out now: a stored value lags for someone hired today (it fills in at the next day's start)
  if (hoursToday(s, p) === 0) {
    if (!workday(s)) return tr("Weekend");
    if (p.training && p.training.kind !== "books" && s.day >= p.training.from) return tr("On a course");
    const h = !p.founder && onHoliday(s, p) ? holidayName(s, p) : "";
    return h ? tr("Public holiday: {{h}}", { h }) : tr("Day off");
  }
  if (s.day - p.hired < 15 && !p.founder) return tr("Onboarding");
  const main = p.activities.slice().sort((a, b) => b.share - a.share)[0];
  if (!main?.target) return p.activities.length ? (main && activityLabel(main)) || tr("Idle") : tr("Idle · no assignment");
  return activityLabel(main);
}
export { firstName };

/** Add a line to someone's career history (and note the salary, so later pay changes are picked up). */
export function logCareer(s: GameState, p: Person, k: CareerEv["k"], t: string, was?: number) {
  (p.log ??= []).push({ d: s.day, k, t, sal: p.salary, ...(was != null && was !== p.salary ? { was } : {}) });
  if (p.log.length > 200) p.log.splice(0, p.log.length - 200);
  p.logSal = p.salary;
}

/** Market pay for this person's level (or another), where they work, on a day ([M79] job market). */
export const localMarket = (s: GameState, p: Person, lvl = p.level, day = s.day) =>
  marketRole(s, payWhere(s, p), p.role, lvl, day, false, isManagement(p.track, lvl));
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
  tr("People were let go, or will be soon. The memory fades over a year; a second round adds to it"),
  // the tips
  tr("Your own company: you start motivated"),
  tr("What you take home against living costs, your home and your car"),
  tr("Working for someone else as well"),
  tr("Anyone at a decent job"),
  tr("Someone on their team leads it; better leadership, more"),
  tr("Their team isn't pointed at any work they can do"),
  tr("Coworking +2, own office +4, ±1 per 10 points of condition, −3 during renovation; half for hybrid"),
  tr("A fast computer, good chair and desk, a second screen"),
  tr("Company perks: best one of each kind"),
  tr("On holiday, or recently back"),
  tr("A top-performer medal at the all-hands: gold +6, silver +5, bronze +4, fading over the quarter"),
  tr("Team lunches, offsites, parties, hackathons and the all-hands: fading over weeks, half as much when repeated soon (max +10)"),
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

setPerf(perfOf);

/** [#212] Whoever leaves, by any road: their mentees lose their mentor and the teams drop them. */
export function dropRefs(s: GameState, leaver: Person) {
  returnGear(s, leaver);
  const id = leaver.id;
  let changed = false;
  for (const x of s.people)
    if (x.mentor === id) {
      x.mentor = undefined;
      changed = true;
    }
  if (changed) touchPeople(s);
  for (const t of s.teams) t.members = t.members.filter((m) => m !== id);
  for (const o of s.orgs ?? []) if (o.director === id) o.director = undefined; // [#348] no stale director reference
}
