import { ask } from "./ask";
import { type FeedText, feedMsg, say } from "../i18n/messages";
import { numLoc } from "./core";
import { tr } from "../i18n/core";
// [M113] Quarterly executive meetings: each C-level brings proposals with measurable key results; you (the CEO) pick
// up to five; at quarter end every key result is scored 0–1 and reviewed.
// Method: OKRs (Grove 1983, High Output Management; Doerr 2018, Measure What Matters): few objectives (3–5), each with
// a measurable target; Google's grading, 0.7 = a good stretch result (re:Work guide to OKRs).
// Morale: being heard matters a little: participative decisions raise satisfaction modestly (Wagner 1994, meta-analysis).
import type { JobPost, GameState, Person } from "./types";
import type { Action } from "./actions";
import { peopleRevision, person, teamOf } from "./core";
import { TOP_MGR, roleOf, topRole } from "./data/people";
import { lowest } from "./reliability";
import { fmtRev } from "./ranking";
import { mgrTitle, setFounderSeat, setHasCeo } from "./people";
import { clamp } from "./models";

export type OkrKind =
  | "advisor"
  | "users"
  | "bugs"
  | "cover"
  | "rev"
  | "mrr"
  | "runway"
  | "profit"
  | "heads"
  | "morale"
  | "clientRev"
  | "gigs"
  | "enter"
  | "rating"
  | "acquire"
  | "raise"
  | "rpe"
  | "pms"
  | "tested"
  | "security"
  | "legalCov"
  | "contractors"
  | "contracts"
  | "launch"
  | "features"
  | "pay"
  | "desks";
export interface Okr {
  /** [M120] plan version (2: headcount split by real needs) */ planV?: number /** [M118] steps a fresh plan would add (shown, not added: plans are fixed for the quarter) */;
  extra?: number;
  id: string;
  who: string;
  seat: string;
  title: FeedText;
  why: FeedText;
  kind: OkrKind;
  pid?: string;
  cat?: string;
  base: number;
  target: number;
  dir: 1 | -1;
  act?: Action;
  actL?: FeedText;
  start?: number;
  score?: number;
  end?: number /** [M117] how we get there */;
  /** [#327] revenue goals: "operating" excludes one-off asset sales; older plans had no basis (all revenue) */
  revBasis?: "operating";
  steps?: Step[];
}
/** One step of a goal's action plan: an action the game can take (act), or a place where you decide (go). */
export interface Step {
  id: string;
  l: FeedText;
  why: FeedText;
  key: string;
  act?: Action;
  go?: [string, Record<string, string>?];
  done?: boolean /** € a month it saves (cost cuts) */;
  save?: number /** why the last attempt failed, and by whom */;
  fail?: FeedText /** who did it */;
  by?: string;
  /** [#352] why its owner is waiting (a hire the money doesn't allow yet) */
  hold?: FeedText;
  /** [#357] trying again before this day is pointless: the last attempt changed nothing */
  next?: number;
}
export interface Strategy {
  focus: "survive" | "foundations" | "enter" | "grow" | "acquire" | "scale" | "profit";
  title: FeedText;
  why: FeedText;
  since: number;
  kinds: OkrKind[] /** [M117] the focus the numbers really called for, when the CEO misread them (revealed at the review) */;
  misread?: FeedText;
}
/** Who, and what they did. */
type Work = [string, FeedText][];
export interface ExecState {
  q: string;
  day: number;
  props: Okr[];
  picked: string[];
  held: boolean;
  /** skipped: chiefs who brought goals and got none of them into the plan [#352] */
  hist: { q: string; okrs: Okr[]; avg: number; misread?: FeedText; skipped?: string[] }[];
  /** [M115] the CEO's strategy, and whether the CEO approves and runs each quarter's plan */ strategy?: Strategy;
  delegate?: boolean;
  /** [#357] what your leaders did and failed to do since the last monthly note */
  work?: { done: Work; failed: Work };
}

/** Maximum goals a quarter plan can pick: up to five, never forced. */
export const EXEC_PICK_MAX = 5;
/** C-level seat of a person: Executive-level managers (7: CTO, CMO, CFO, VP Sales…), and you as CEO plus the seat of your own role. */
export function seatOf(p: Person, s?: GameState): string | null {
  if (topRole(p.role)) return p.role.toUpperCase();
  if (p.founder) {
    if (!s) return "CEO";
    const m = mySeat(s);
    return m === "exec" ? "CEO" : m ? "Founder & " + (SEATS.find((x) => x[0] === m)?.[1] ?? "Chair") : "Founder & Chair";
  }
  if (p.track === "mgr" && p.level >= TOP_MGR) return mgrTitle(p.role, p.level);
  return null;
}
export const execs = (s: GameState) => s.people.filter((p) => !p.founder && seatOf(p));
/** [M115] A hired CEO (the founder then chairs the board and keeps their own role). */
const ceoCache = new WeakMap<GameState, { arr: Person[]; len: number; first?: Person; last?: Person; rev: number; ceo?: Person }>();
export const ceoOf = (s: GameState): Person | undefined => {
  const arr = s.people,
    rev = peopleRevision(s);
  let c = ceoCache.get(s);
  if (!c || c.arr !== arr || c.len !== arr.length || c.first !== arr[0] || c.last !== arr[arr.length - 1] || c.rev !== rev) {
    c = { arr, len: arr.length, first: arr[0], last: arr[arr.length - 1], rev, ceo: arr.find((p) => p.role === "ceo" && !p.founder) };
    ceoCache.set(s, c);
  }
  return c.ceo;
};
/** A CEO's management skill: business (sales) and operations skill (0–100). */
export const ceoSkill = (p: Person) => 0.6 * p.sk[3] + 0.4 * p.sk[2];
/** What a leader's judgement is worth, in a word (shown with tr). */
export const judgement = (skill: number) => (skill >= 80 ? "sharp" : skill >= 60 ? "solid" : skill >= 40 ? "patchy" : "shaky");
export const judgementLabels = () => [tr("sharp"), tr("solid"), tr("patchy"), tr("shaky")];
/** Seats a company of this size should have: [domain, seat, from staff, why]. */
export const SEATS: [string, string, number, string][] = [
  ["exec", "CEO", 15, "runs strategy and the executive team so you don't have to"],
  ["eng", "CTO", 8, "engineering quality, bugs, reliability"],
  ["marketing", "CMO", 12, "growth: users, campaigns, new markets"],
  ["sales", "VP of Sales", 12, "client work and business customers"],
  ["finance", "CFO", 20, "runway, profitability, fundraising, acquisitions"],
  ["people", "Head of People", 30, "hiring and keeping people"],
  ["legal", "General Counsel", 60, "contracts, compliance, subsidiaries and disputes"],
  ["product", "Chief Product Officer", 25, "what to build: product managers and testing ideas"],
  ["coo", "COO", 40, "runs operations: carries out the plan steps of seats nobody holds"],
  ["security", "CISO", 50, "security of the products and their data: cheaper, shorter breaches"],
  ["cso", "CSO", 40, "strategic advice: sees what holds the company back and brings the plan to fix it"],
];
/** [M117] The seat you hold yourself. Default: CEO until you hire one; with a hired CEO you can't also be CEO. */
export function mySeat(s: GameState): string | null {
  const m = s.meSeat === undefined ? "exec" : s.meSeat;
  if (m === "exec" && ceoOf(s)) return null;
  if (m && m !== "exec" && hiredIn(s, m)) return null; // someone hired holds it now
  return m;
}
const inSeat = (p: Person, d: string) =>
  d === "coo" || d === "cso"
    ? p.role === d
    : !topRole(p.role) && (roleOf(p.role).d === d || (d === "eng" && ["ops", "qa"].includes(roleOf(p.role).d)));
const hiredIn = (s: GameState, d: string) => execs(s).some((p) => inSeat(p, d));
/** Your title as founder when it isn't plain "Founder" (for titleOf in people.ts). */
export const founderTitle = (s: GameState): string | null => {
  const m = s.company ? mySeat(s) : null;
  return m && m !== "exec" ? "Founder & " + (SEATS.find((x) => x[0] === m)?.[1] ?? "Chair") : null;
};
/** Your title depends on the seat you hold and on whether there is a CEO: after anything that may change them. */
export function syncTitles(s: GameState) {
  setHasCeo(s.people.some((p) => p.role === "ceo"));
  setFounderSeat(founderTitle(s));
}
/** An executive team exists: a hired C-level, or you holding a seat other than CEO. */
export const hasExecTeam = (s: GameState) =>
  execs(s).length > 0 ||
  (() => {
    const m = mySeat(s);
    return !!m && m !== "exec";
  })();
/** Who holds each seat: a hire, you, or nobody. */
export function seatHolder(s: GameState, d: string): { who: Person | null; you: boolean } {
  if (d === "exec") {
    const c = ceoOf(s);
    return c ? { who: c, you: false } : { who: s.people.find((p) => p.founder) ?? null, you: true };
  } // no CEO hired: you are (acting) CEO
  // [Run 0.72.2] the person titled for the seat holds it (the CTO, not the Head of Quality, when both exist);
  // a related head stands in only when nobody has the title
  const seat = SEATS.find((x) => x[0] === d)?.[1],
    hs = execs(s).filter((p) => inSeat(p, d)),
    h = hs.find((p) => seatOf(p) === seat) ?? hs[0];
  if (h) return { who: h, you: false };
  return mySeat(s) === d ? { who: s.people.find((p) => p.founder) ?? null, you: true } : { who: null, you: false };
}
/** Seats you lack for your size (seats you hold yourself are filled; the CEO seat stays listed so you can hand it over). */
export function gaps(s: GameState) {
  const n = s.people.length,
    has = (d: string) => (d === "exec" ? !!ceoOf(s) : !!seatHolder(s, d).who);
  return SEATS.filter(([d, , from]) => n >= from && !has(d)).map(([d, seat, from, why]) => ({
    d,
    seat,
    from,
    why,
    you: d === "exec" && mySeat(s) === "exec",
  }));
}
/** [M117] What each seat is, what it does in this game, and what you miss without it. */
export const SEAT_INFO: Record<string, { name: string; is: string; does: string; lack: string }> = {
  exec: {
    name: "Chief Executive Officer",
    is: "Runs the company day to day: sets the direction, chairs the executive team, answers to the board and owners.",
    does: "Picks a strategy each quarter, chairs the meeting, covers goals for seats nobody holds, can run the quarterly plan for you. A hired CEO lifts everyone's output by up to 6% (skill-based): delivery, marketing and sales effort, and back-office capacity. A weak one misreads the numbers and drops planned steps more often.",
    lack: "You do all of it yourself: you pick the goals, nobody covers empty seats, no management boost.",
  },
  eng: {
    name: "Chief Technology Officer",
    is: "Owns technology: engineering, infrastructure and quality.",
    does: "Proposes bug, uptime and rating goals (a rating goal whenever bugs are under control); lifts engineering, ops and QA output by up to 4% (leadership skill). With no engineers yet, writes no code: the goals and the hiring plan come first.",
    lack: "Quality goals only come from a hired CEO; no boost for engineering. Bugs and outages tend to be noticed late.",
  },
  marketing: {
    name: "Chief Marketing Officer",
    is: "Owns growth: brand, campaigns, pricing research and new markets.",
    does: "Proposes user-growth and new-market goals; lifts marketers' output by up to 4%, and reads the market (advice quality follows their skill). With no marketers yet, the market reading and the goals still work.",
    lack: "Nobody reads the market, pushes growth or spots new markets unless a hired CEO covers the goals.",
  },
  sales: {
    name: "VP of Sales",
    is: "Owns revenue from customers: client work, business deals, the sales team.",
    does: "Proposes client-revenue goals; lifts salespeople's output by up to 4% in sales and account work. Also the lead salesperson for client offers: negotiates with their sales skill even with no sales staff yet.",
    lack: "Client work grows only as fast as you pick it yourself, and nobody negotiates offers on skill.",
  },
  finance: {
    name: "Chief Financial Officer",
    is: "Owns money: cash, budget, fundraising, acquisitions.",
    does: "Proposes runway, profit and recurring-revenue goals, and the companies worth buying; counts as finance capacity, runs the CFO tools (unit economics advice, budget commitments, funding recommendation), and lifts finance output by up to 4%. With no accountants yet, the CFO tools and goals still work.",
    lack: "No one watches runway or brings you acquisition targets, unit economics or a funding recommendation unless a hired CEO covers the goals.",
  },
  legal: {
    name: "General Counsel",
    is: "Owns legal risk: contracts, subsidiaries abroad, compliance and disputes.",
    does: "Counts as in-house counsel and leads the Legal team: coverage halves contractor inspection risk and fines, opens subsidiaries faster and cheaper, improves court odds; with employment delegated, opens one where EOR fees outweigh it. Proposes legal-coverage, at-risk-contractor and contract-template goals; lifts other lawyers' output by up to 4%.",
    lack: "No legal goals; contracts are whatever you signed; subsidiaries take the full time and fee; inspections hit with full fines.",
  },
  product: {
    name: "Chief Product Officer",
    is: "Owns what gets built: the product managers, the roadmap and which ideas are worth building.",
    does: "Proposes hiring product managers, testing backlog ideas, launching products and shipping features; lifts PMs' output by up to 4% (faster tests). Tests the backlog of products no PM covers, even with no PMs yet.",
    lack: "Ideas are built untested: about a third of them nobody uses, and no one checks launch readiness or the roadmap.",
  },
  security: {
    name: "Chief Information Security Officer",
    is: "Owns security: the security engineers, how products protect their data, and how fast a breach is contained.",
    does: "Proposes raising the security maturity of every live product and hiring security engineers for it; lifts security engineers' output by up to 4%. With no security engineers yet, proposes the hire but no security work happens until one joins.",
    lack: "Security is whatever the teams find time for: breaches cost the average and take months to find.",
  },
  cso: {
    name: "Chief Strategy Officer",
    is: "The strategic advisor: looks at the whole company, says what holds it back and in which order to fix it.",
    does: "Fills Company → Advisor and brings one plan to the quarterly meeting. Skill decides how much they see: a weak one misses most of the hard problems. Sharper in the area they come from; someone hired from outside needs three months to know the company.",
    lack: "The advisor only warns about what anyone would notice, unless you buy a review from a consultant.",
  },
  coo: {
    name: "Chief Operating Officer",
    is: "Runs the company day to day so the CEO can work on strategy (Bennett & Miles 2006: most often the executor of the plan).",
    does: "Carries out the plan steps of seats nobody holds, which would otherwise wait for you; skill (business and operations) sets how many fail. Proposes operations goals when on-call coverage, revenue per employee or runway needs attention.",
    lack: "Steps of empty seats wait for you and no one brings operations goals, unless you let a hired CEO run the plan.",
  },
  people: {
    name: "Head of People (CHRO)",
    is: "Owns hiring and keeping people: recruiting, pay, morale.",
    does: "Counts as HR and recruiting capacity (coverage lowers quits, sourcing finds more candidates and screening picks the better one), and lifts recruiters' output by up to 4%. Proposes hiring, morale and market-pay goals; leads retention reports.",
    lack: "Recruiting and HR coverage stay thin, and turnover and pay gaps go unnoticed until people quit.",
  },
};
/** The seat texts above, listed so the language files get them (shown with tr()). */
export const seatInfoLabels = () => [
  tr("Chief Executive Officer"),
  tr("Runs the company day to day: sets the direction, chairs the executive team, answers to the board and owners."),
  tr(
    "Picks a strategy each quarter, chairs the meeting, covers goals for seats nobody holds, can run the quarterly plan for you. A hired CEO lifts everyone's output by up to 6% (skill-based): delivery, marketing and sales effort, and back-office capacity. A weak one misreads the numbers and drops planned steps more often.",
  ),
  tr("You do all of it yourself: you pick the goals, nobody covers empty seats, no management boost."),
  tr("Chief Technology Officer"),
  tr("Owns technology: engineering, infrastructure and quality."),
  tr(
    "Proposes bug, uptime and rating goals (a rating goal whenever bugs are under control); lifts engineering, ops and QA output by up to 4% (leadership skill). With no engineers yet, writes no code: the goals and the hiring plan come first.",
  ),
  tr("Quality goals only come from a hired CEO; no boost for engineering. Bugs and outages tend to be noticed late."),
  tr("Chief Marketing Officer"),
  tr("Owns growth: brand, campaigns, pricing research and new markets."),
  tr(
    "Proposes user-growth and new-market goals; lifts marketers' output by up to 4%, and reads the market (advice quality follows their skill). With no marketers yet, the market reading and the goals still work.",
  ),
  tr("Nobody reads the market, pushes growth or spots new markets unless a hired CEO covers the goals."),
  tr("VP of Sales"),
  tr("Owns revenue from customers: client work, business deals, the sales team."),
  tr(
    "Proposes client-revenue goals; lifts salespeople's output by up to 4% in sales and account work. Also the lead salesperson for client offers: negotiates with their sales skill even with no sales staff yet.",
  ),
  tr("Client work grows only as fast as you pick it yourself, and nobody negotiates offers on skill."),
  tr("Chief Financial Officer"),
  tr("Owns money: cash, budget, fundraising, acquisitions."),
  tr(
    "Proposes runway, profit and recurring-revenue goals, and the companies worth buying; counts as finance capacity, runs the CFO tools (unit economics advice, budget commitments, funding recommendation), and lifts finance output by up to 4%. With no accountants yet, the CFO tools and goals still work.",
  ),
  tr(
    "No one watches runway or brings you acquisition targets, unit economics or a funding recommendation unless a hired CEO covers the goals.",
  ),
  tr("General Counsel"),
  tr("Owns legal risk: contracts, subsidiaries abroad, compliance and disputes."),
  tr(
    "Counts as in-house counsel and leads the Legal team: coverage halves contractor inspection risk and fines, opens subsidiaries faster and cheaper, improves court odds; with employment delegated, opens one where EOR fees outweigh it. Proposes legal-coverage, at-risk-contractor and contract-template goals; lifts other lawyers' output by up to 4%.",
  ),
  tr("No legal goals; contracts are whatever you signed; subsidiaries take the full time and fee; inspections hit with full fines."),
  tr("Chief Product Officer"),
  tr("Owns what gets built: the product managers, the roadmap and which ideas are worth building."),
  tr(
    "Proposes hiring product managers, testing backlog ideas, launching products and shipping features; lifts PMs' output by up to 4% (faster tests). Tests the backlog of products no PM covers, even with no PMs yet.",
  ),
  tr("Ideas are built untested: about a third of them nobody uses, and no one checks launch readiness or the roadmap."),
  tr("Chief Information Security Officer"),
  tr("Owns security: the security engineers, how products protect their data, and how fast a breach is contained."),
  tr(
    "Proposes raising the security maturity of every live product and hiring security engineers for it; lifts security engineers' output by up to 4%. With no security engineers yet, proposes the hire but no security work happens until one joins.",
  ),
  tr("Security is whatever the teams find time for: breaches cost the average and take months to find."),
  tr("Chief Operating Officer"),
  tr("Runs the company day to day so the CEO can work on strategy (Bennett & Miles 2006: most often the executor of the plan)."),
  tr(
    "Carries out the plan steps of seats nobody holds, which would otherwise wait for you; skill (business and operations) sets how many fail. Proposes operations goals when on-call coverage, revenue per employee or runway needs attention.",
  ),
  tr("Steps of empty seats wait for you and no one brings operations goals, unless you let a hired CEO run the plan."),
  tr("Head of People (CHRO)"),
  tr("Owns hiring and keeping people: recruiting, pay, morale."),
  tr(
    "Counts as HR and recruiting capacity (coverage lowers quits, sourcing finds more candidates and screening picks the better one), and lifts recruiters' output by up to 4%. Proposes hiring, morale and market-pay goals; leads retention reports.",
  ),
  tr("Recruiting and HR coverage stay thin, and turnover and pay gaps go unnoticed until people quit."),
];
/** A deterministic standard-normal draw from a key (Box–Muller on a 32-bit hash): no game RNG consumed. */
export function hashGauss(key: string) {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  const u1 = (((h >>> 0) % 1e6) + 0.5) / 1e6;
  h = Math.imul(h ^ (h >>> 13), 0x5bd1e995);
  const u2 = (((h >>> 0) % 1e6) + 0.5) / 1e6;
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}
/** What the quarterly meeting starts from: the focuses that fit the company, most urgent first, and the plan to propose. */
export const agenda = (s: GameState) => ask<{ focus: Strategy[]; recommended: string[] }>(s, { q: "agenda" });

/** [M115] Management practices raise productivity (Bloom & Van Reenen 2007, QJE: better-managed firms are markedly more
 * productive; Bandiera, Hansen, Prat & Sadun 2020, JPE: "leader" CEOs raise firm productivity). Here: a hired CEO with a
 * strategy lifts everyone's output by up to +6% (skill 100), half that without an approved plan this quarter. */
const boostCache = new WeakMap<GameState, { skill: number; key: number; v: number }>();
export function mgmtBoost(s: GameState): number {
  const ceo = ceoOf(s),
    e = s.exec,
    skill = ceo?.sk ? ceoSkill(ceo) : -1, // exactly: a rounded one kept the morning's value for the day, until a reload
    key = (e?.held ? 1 : 0) + (e?.strategy ? 2 : 0);
  const c = boostCache.get(s);
  if (c && c.skill === skill && c.key === key) return c.v;
  const v = ceo && e?.strategy ? 1 + 0.06 * (ceoSkill(ceo) / 100) * (e.held ? 1 : 0.5) : 1;
  boostCache.set(s, { skill, key, v });
  return v;
}

/** A step of a goal now: whether it's done, who can carry it out (in order; nobody when it waits for you) and how likely
 * one try gets it done. */
export interface StepNow {
  done: boolean;
  who: string[];
  chance: number;
}
export interface GoalNow {
  id: string;
  /** what the goal measures now, and its grade from 0 to 1 */
  now: number;
  score: number;
  steps: StepNow[];
}
interface Progress {
  goals: GoalNow[];
  stale: string[];
  coo: Record<string, { pending: number; done: number; seats: number }>;
}
/** How the quarter's goals are going, by the rules that run them (dzygar/game/src/exec.rs). */
const progress = (s: GameState) => ask<Progress>(s, { q: "goals" });
/** One of this quarter's goals now. */
export const goalNow = (s: GameState, o: Okr): GoalNow => progress(s).goals.find((g) => g.id === o.id)!;
/** Its steps, each with how it stands. */
export const stepsNow = (s: GameState, o: Okr) => {
  const now = o.steps?.length ? goalNow(s, o).steps : [];
  return (o.steps ?? []).map((st, i) => ({
    st,
    done: now[i].done,
    chance: now[i].chance,
    who: now[i].who.map((id) => person(s, id)!),
  }));
};
/** Product managers doing discovery: people with the PM role, not a C-level holding the CPO seat. */
export const productManagers = (s: GameState) => s.people.filter((p) => p.role === "pm" && !isCLevel(p)).length;
/** True when at least one non-executive PM works on that product's team. */
export function pmCovers(s: GameState, p: { id: string }): boolean {
  return s.people.some(
    (x) =>
      x.role === "pm" && !isCLevel(x) && teamOf(s, x.id)?.alloc.some((a) => a.target.kind === "product" && a.target.id === p.id) === true,
  );
}
/** How a goal's number is shown, as a message. */
export const okrValue = (o: Okr, v: number): FeedText =>
  o.kind === "advisor"
    ? String(Math.round(v))
    : o.kind === "raise"
      ? v >= 1
        ? feedMsg("raised")
        : feedMsg("not yet")
      : ["rev", "mrr", "clientRev", "rpe"].includes(o.kind)
        ? fmtRev(v)
        : o.kind === "cover" || o.kind === "legalCov" || o.kind === "security"
          ? `${Math.round(o.kind === "cover" ? v * 100 : v)}%` // [#352] legal and security are measured from 0 to 100 already
          : o.kind === "runway"
            ? v >= 99
              ? "∞"
              : feedMsg("{{n}} mo", { n: v.toFixed(1) })
            : o.kind === "rating"
              ? v.toFixed(1)
              : o.kind === "enter" || o.kind === "launch"
                ? v
                  ? feedMsg("yes")
                  : feedMsg("no")
                : Math.round(v).toLocaleString(numLoc());
export const fmtOkr = (o: Okr, v: number) => say(okrValue(o, v));

/** [M117] The CEO works through the plan's steps it may take on its own; some fail (skill). */
/** A leader's skill at getting things done in their seat (0–100): leadership and the craft of the seat. */
export const leaderSkill = (p: Person) =>
  topRole(p.role)
    ? ceoSkill(p)
    : 0.5 * (p.lead ?? 0) +
      0.5 * Math.max(p.sk[3], roleOf(p.role).d === "eng" || roleOf(p.role).d === "ops" || roleOf(p.role).d === "qa" ? p.sk[0] : p.sk[3]);
/** Chance a leader's attempt at a step fails: 5% for the best, 35% for the weakest. */
export const failChance = (skill: number) => 0.05 + 0.3 * (1 - clamp(skill, 0, 100) / 100);
/** [#357] The seats each kind of organization works for: its director stands in for that chief, or backs them up. */
export const ORG_SEATS: Record<string, string[]> = {
  build: ["eng"],
  ops: ["eng"],
  sre: ["eng"],
  security: ["security"],
  product: ["product"],
  growth: ["marketing", "sales"],
  support: ["support"],
  clients: ["sales"],
  finance: ["finance"],
  people: ["people"],
  legal: ["legal"],
};
/** The hired director of an organization that works for a seat. A chief who also directs one doesn't count twice. */
export function directorOf(s: GameState, seat: string): Person | null {
  for (const o of s.orgs ?? []) {
    if (!o.director || !ORG_SEATS[o.duty]?.includes(seat)) continue;
    const p = s.people.find((x) => x.id === o.director);
    if (p && !p.founder && !isCLevel(p)) return p;
  }
  return null;
}
/** [#130] the security maturity of the least secure live product, 0–1 */
export const secFloor = (s: GameState) => lowest(s, "security");
/** ideas product managers have tested so far, across products */
export const testedCount = (s: GameState) => s.products.reduce((a, p) => a + p.features.filter((f) => f.seen != null).length, 0);
/** What the COO carries for the others in a quarter's plan: steps waiting on their desk, and done by them. */
export const cooWork = (s: GameState, q = s.exec?.q ?? "") => progress(s).coo[q] ?? { pending: 0, done: 0, seats: 0 };
/** Inverse of the standard normal CDF (Acklam's rational approximation). */
export function normInv(p: number): number {
  const a = [-39.6968302866538, 220.946098424521, -275.928510446969, 138.357751867269, -30.6647980661472, 2.50662827745924],
    b = [-54.4760987982241, 161.585836858041, -155.698979859887, 66.8013118877197, -13.2806815528857],
    c = [-0.00778489400243029, -0.322396458041136, -2.40075827716184, -2.54973253934373, 4.37466414146497, 2.93816398269878],
    d = [0.00778469570904146, 0.32246712907004, 2.445134137143, 3.75440866190742];
  const q = Math.min(Math.max(p, 1e-9), 1 - 1e-9);
  if (q < 0.02425) {
    const r = Math.sqrt(-2 * Math.log(q));
    return (((((c[0] * r + c[1]) * r + c[2]) * r + c[3]) * r + c[4]) * r + c[5]) / ((((d[0] * r + d[1]) * r + d[2]) * r + d[3]) * r + 1);
  }
  if (q > 1 - 0.02425) return -normInv(1 - q);
  const r = q - 0.5,
    t = r * r;
  return (
    ((((((a[0] * t + a[1]) * t + a[2]) * t + a[3]) * t + a[4]) * t + a[5]) * r) /
    (((((b[0] * t + b[1]) * t + b[2]) * t + b[3]) * t + b[4]) * t + 1)
  );
}

/** [M116] C-levels sit in Leadership, not in a delivery team: the CEO, and Executive-level managers (7: CTO, CMO, CFO, VP of Sales…). */
export const isCLevel = (p: Person) => !p.founder && (topRole(p.role) || (p.track === "mgr" && p.level >= TOP_MGR));
/** Take C-levels out of every team (they lead departments, not squads). Returns how many moved. */
export function clevelsOutOfTeams(s: GameState): number {
  let n = 0;
  for (const t of s.teams) {
    const keep = t.members.filter((id) => {
      const p = s.people.find((x) => x.id === id);
      const out = !!p && isCLevel(p);
      if (out) n++;
      return !out;
    });
    t.members = keep;
  }
  return n;
}
const fam = (d: string) => (["eng", "ops", "qa"].includes(d) ? "eng" : d);
/** [M116] Functional leadership: a C-level over a discipline lifts its people's output by up to +4% (their leadership
 * skill), the same management-practices evidence as the CEO's (Bloom & Van Reenen 2007). */
type DeptLead = { p: Person; lead: number; role: Person["role"]; track: Person["track"]; level: number };
type DeptCache = {
  arr: Person[];
  len: number;
  first?: Person;
  last?: Person;
  rev: number;
  meSeat: string | null;
  founder?: Person;
  founderLead: number;
  leaders: DeptLead[];
  map: Record<string, number>;
  /** departments nobody heads: the COO's lift, or 1 */
  rest: number;
};
const fnCache = new WeakMap<GameState, DeptCache>();
/** [#321] Stable-phase cache: build the department bonus table once from a roster scan, then validate only the
 * founder and C-levels on later calls. Same-day promotions, seat changes, lead changes, departures, hires and save
 * reloads all invalidate it; ordinary employees never trigger a rebuild. */
export function deptBoost(s: GameState, p: Person): number {
  if (isCLevel(p)) return 1;
  const arr = s.people,
    meSeat: string | null = s.meSeat === undefined ? "exec" : s.meSeat,
    rev = peopleRevision(s);
  let c = fnCache.get(s),
    valid =
      !!c &&
      c.arr === arr &&
      c.len === arr.length &&
      c.first === arr[0] &&
      c.last === arr[arr.length - 1] &&
      c.rev === rev &&
      c.meSeat === meSeat;
  if (valid && c) {
    if (c.founder && (!c.founder.founder || c.founder.lead !== c.founderLead)) valid = false;
    if (valid)
      for (const x of c.leaders) {
        const q = x.p;
        if (q.founder || q.lead !== x.lead || q.role !== x.role || q.track !== x.track || q.level !== x.level) {
          valid = false;
          break;
        }
      }
  }
  if (!valid || !c) {
    const ms = mySeat(s),
      me = arr.find((x) => x.founder),
      m: Record<string, number> = {},
      leaders: DeptLead[] = [];
    for (const x of arr)
      if (isCLevel(x)) {
        leaders.push({ p: x, lead: x.lead ?? 0, role: x.role, track: x.track, level: x.level });
        if (!topRole(x.role)) {
          const k = fam(roleOf(x.role).d);
          m[k] = Math.max(m[k] ?? 1, 1 + (0.04 * (x.lead ?? 0)) / 100);
        }
      }
    if (ms && ms !== "exec" && me) {
      const k = fam(ms);
      m[k] = Math.max(m[k] ?? 1, 1 + (0.04 * (me.lead ?? 0)) / 100);
    }
    // [#357] a COO runs the departments nobody heads, at half a chief's effect
    const coo = leaders.find((x) => x.role === "coo");
    c = {
      arr,
      len: arr.length,
      first: arr[0],
      last: arr[arr.length - 1],
      rev,
      meSeat,
      founder: me,
      founderLead: me?.lead ?? 0,
      leaders,
      map: m,
      rest: coo ? 1 + (0.02 * coo.lead) / 100 : 1,
    };
    fnCache.set(s, c);
  }
  return c.map[fam(roleOf(p.role).d)] ?? c.rest;
}
/** [M116] What a person's output is multiplied by: the hired CEO's management boost and their department head's boost. */
export const outputBoost = (s: GameState, p: Person) => mgmtBoost(s) * deptBoost(s, p);

/** Savings that cost nobody their job, the biggest first. */
export const costCuts = (s: GameState) => ask<Omit<Step, "id">[]>(s, { q: "cuts" });

/** [M118] Which goal of the quarter's plan an open job serves (a hiring step for that role), if any. */
export function jobGoal(s: GameState, role: string): Okr | null {
  const e = s.exec;
  if (!e?.held) return null;
  const roleOfKey = (k: string) => {
    const a = k.split(":")[1];
    if (k.startsWith("jobs:")) return a;
    return a === "mkt" || a === "marketing" ? "marketer" : a === "design" ? "designer" : a;
  };
  return (
    e.props.find(
      (o) =>
        e.picked.includes(o.id) &&
        (o.steps ?? []).some((st) => (st.key.startsWith("job:") || st.key.startsWith("jobs:")) && roleOfKey(st.key) === role),
    ) ?? null
  );
}

/** [M118] Where a goal's number is shown, so the card can link to it: [screen, deep tabs, product id]. */
export function okrWhere(o: Okr): { go: string; tabs: Record<string, string>; prod?: string; l: string } {
  switch (o.kind) {
    case "advisor":
      return { go: "company", tabs: { company: "advisor" }, l: tr("Company · Advisor") };
    case "users":
    case "bugs":
    case "rating":
      return {
        go: "products",
        tabs: { prodtab: o.kind === "rating" ? "rating" : "now" },
        prod: o.pid,
        l:
          o.kind === "users"
            ? tr("Products · users")
            : o.kind === "rating"
              ? tr("Products · rating")
              : tr("Products · bugs and priorities"),
      };
    case "cover":
      return { go: "products", tabs: { prodtab: "reliability" }, prod: o.pid, l: tr("Products · reliability") };
    case "mrr":
    case "rev":
    case "profit":
    case "runway":
      return { go: "finance", tabs: { finance: "bal" }, l: tr("Finance · Balance & history (goal numbers)") };
    case "clientRev":
    case "gigs":
      return { go: "work", tabs: {}, l: tr("Client work") };
    case "rpe":
      return { go: "ranking", tabs: {}, l: tr("Ranking (revenue ÷ employees)") };
    case "desks":
      return { go: "company", tabs: { company: "offices" }, l: tr("Company · Offices") };
    case "heads":
    case "morale":
    case "pay":
      return {
        go: "team",
        tabs: { team: "people" },
        l:
          o.kind === "heads"
            ? tr("Team · people")
            : o.kind === "pay"
              ? tr("Team · people (salary vs market)")
              : tr("Team · people (morale column)"),
      };
    case "enter":
      return { go: "products", tabs: {}, l: tr("Products") };
    case "launch":
    case "features":
      return { go: "products", tabs: {}, prod: o.pid, l: o.kind === "features" ? tr("Products · backlog") : tr("Products") };
    case "raise":
      return { go: "finance", tabs: { finance: "eq" }, l: tr("Finance · Investors") };
    case "acquire":
      return { go: "company", tabs: { company: "subs" }, l: tr("Company · subsidiaries") };
    case "pms":
      return { go: "team", tabs: { team: "people" }, l: tr("Team · people") };
    case "tested":
      return { go: "products", tabs: { prodtab: "backlog" }, l: tr("Products · backlog") };
    case "security":
      return { go: "products", tabs: { prodtab: "security" }, l: tr("Products · security") };
    case "legalCov":
    case "contractors":
    case "contracts":
      return {
        go: "company",
        tabs: { company: "legal" },
        l:
          o.kind === "legalCov"
            ? tr("Company · Legal (coverage)")
            : o.kind === "contractors"
              ? tr("Company · Legal (contractors at risk)")
              : tr("Company · Legal (contracts)"),
      };
  }
}

/** [M118] Open posts made before this quarter's plan that the plan no longer asks for (an earlier plan's hire,
 * or one posted by hand). Market-advice posts are left alone. */
export const staleJobs = (s: GameState): JobPost[] => {
  const ids = s.exec?.held ? progress(s).stale : [];
  return s.jobs.filter((j) => ids.includes(j.id));
};

/** [M119] A counted hiring step's progress: people of that role hired since this quarter's plan, and posts open now. */
export function jobsProgress(s: GameState, role: string): { hired: number; open: number } {
  const since = s.exec?.day ?? s.day;
  return {
    hired: s.people.filter((p) => p.role === role && p.hired >= since).length,
    open: (s.jobs ?? []).filter((j) => j.role === role).reduce((q, j) => q + (j.count ?? 1), 0),
  };
}
