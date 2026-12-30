import { goalSolves, recommended } from "./planning";
import { severance } from "./labour";
import { canAfford, cashPace, EASY_MONTHS, runway, SAFE_MONTHS } from "./runway";
import { officeName } from "./offices";
import { type FeedMessage, type FeedText, feedMsg, listMsg, plain, say, sentencesMsg } from "../i18n/messages";
import { numLoc } from "./core";
import { tr } from "../i18n/core";
import { secLevel } from "./privacy";
import { profitStreak } from "./ledger";
import { syncSkills } from "./data/skills";
import { groupSubHeads } from "./outsourcing";
import { marketLetRent } from "./offices";
import { fundingAdvice, nextRound } from "./funding";
// [M113] Quarterly executive meetings: each C-level brings proposals with measurable key results; you (the CEO) pick
// up to five; at quarter end every key result is scored 0–1 and reviewed.
// Method: OKRs (Grove 1983, High Output Management; Doerr 2018, Measure What Matters): few objectives (3–5), each with
// a measurable target; Google's grading, 0.7 = a good stretch result (re:Work guide to OKRs).
// Morale: being heard matters a little: participative decisions raise satisfaction modestly (Wagner 1994, meta-analysis).
import type { JobPost, GameState, Person, RoleId } from "./types";
import type { Action } from "./actions";
import { dateOf, feed, fmt$, peopleRevision, teamOf } from "./core";
import { TOP_MGR, roleOf, topRole } from "./data/people";
import { CATS, type CategoryId } from "./data/categories";
import { opsCover } from "./reliability";
import { opportunities } from "./rivals";
import { jobMarket } from "./hiring";
import { mrr, payroll } from "./ledger";
import { myRevenue, operatingRevenue, stageOf, stageMetrics, STAGES, fmtRev } from "./ranking";
import { mgrTitle, logCareer, setFounderSeat, setHasCeo } from "./people";
import { clamp } from "./models";
import { refPrice, bestAdRate, adChurn, ticketRate } from "./products";
import { adbudg } from "./models";
import { buildHasRoom, dutyOfRole, newTeamNeed, pooledNeeds, supportOverstaffed, teamAsks } from "./leadership";
import { seenReport, strategist } from "./strategist";
import { advisorDone, advisorProposal, advisorReport, advisorSeat, advisorSteps } from "./advisor";
import { localMarket } from "./people";
import { officeMonthly, occupants } from "./offices";
import { officeDesks, officeShortage } from "./officeAdvice";
import { hostingOf } from "./ledger";
import { PERKS } from "./data/gear";
import { atRisk, legalCov, riskOf } from "./employment";
import { hasEntity, workCountry } from "./ledger";
import { hiringFreeze } from "./layoffs";
import { launchAdvice } from "./launchAdvice";
import { buildersMissing, CREW, freeBuilders, productDraft } from "./productDraft";
import { ratingParts } from "./products";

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

/** Runway as a goal measures it: 99 stands for "the money doesn't shrink". */
const runwayGoal = (s: GameState) => Math.min(99, runway(s));
const qOf = (s: GameState) => {
  const d = dateOf(s);
  return `${d.getFullYear()} Q${Math.floor(d.getMonth() / 3) + 1}`;
};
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
/** What the company could focus on this quarter, most urgent first, judged by the numbers alone. */
export function focusOptions(s: GameState): Strategy[] {
  return focusScores(s)
    .sort((a, b) => b[0] - a[0])
    .map(([, f]) => f());
}
/** [#352] As CEO you choose the focus, until the quarter's plan is approved. */
export function setFocus(s: GameState, focus: Strategy["focus"]): string {
  const ceo = ceoOf(s);
  if (ceo) return tr("{{name}} is the CEO and sets the focus.", { name: ceo.name });
  if (!s.exec || s.exec.held) return tr("The focus is set for this quarter. You can change it at the next meeting.");
  const st = focusOptions(s).find((x) => x.focus === focus);
  if (!st) return tr("That focus doesn't fit the company today.");
  s.exec.strategy = st;
  s.exec.props = proposals(s, st); // the chiefs bring goals for it
  return "";
}
/** Every possible focus with its urgency. */
function focusScores(s: GameState): [number, () => Strategy][] {
  const net = cashPace(s).net,
    run = runwayGoal(s),
    live = s.products.filter((p) => p.stage !== "dev");
  const m = stageMetrics(s),
    st = stageOf(s, m),
    next = STAGES[st.k + 1];
  const mine = new Set(s.products.map((p) => p.cat)),
    op = opportunities(s).find((o) => !mine.has(o.cat));
  const myRev = myRevenue(s).ttm,
    deal = (s.world?.deals ?? []).find((d) => d.price < s.cash * 0.5 && d.g > 0);
  const low = live.length ? Math.min(...live.map(opsCover)) : 1,
    buggy = live.some((p) => p.bugs > 25);
  const mk = (focus: Strategy["focus"], title: FeedText, why: FeedText, kinds: OkrKind[]): Strategy => ({
    focus,
    title,
    why,
    kinds,
    since: s.day,
  });
  // every focus gets an urgency score from the numbers; the CEO reads them with noise that shrinks with skill
  // (bounded rationality, Simon 1955; noisy choice between options, McFadden 1974): a weak CEO misreads more often
  const C: [number, () => Strategy][] = [];
  {
    const u = run < SAFE_MONTHS ? 2 * SAFE_MONTHS - run : 0; // [#352] always ahead of the rest: 6 at six months, 12 at none
    if (u > 0)
      C.push([
        u,
        () =>
          mk(
            "survive",
            feedMsg("Survive: reach break-even"),
            feedMsg("The money lasts {{v0}} months. Everything else waits: cut burn, raise prices, win client work.", {
              v0: run.toFixed(1),
            }),
            ["runway", "profit", "clientRev", "mrr"],
          ),
      ]);
  }
  {
    const u = buggy ? 6 + Math.min(3, Math.max(...live.map((p) => p.bugs)) / 20) : live.length && low < 0.4 ? 6.5 - low * 5 : 0;
    if (u > 0)
      C.push([
        u,
        () =>
          mk(
            "foundations",
            feedMsg("Fix the foundations"),
            buggy
              ? feedMsg("Bugs are piling up: users leave faster than marketing brings them. Quality first.")
              : feedMsg("Servers are barely watched: users leave faster than marketing brings them. Quality first."),
            ["bugs", "cover", "rating"],
          ),
      ]);
  }
  {
    const u =
      run >= SAFE_MONTHS && op && op.rev * 12 > Math.max(50000, myRev * 0.5) && op.momentum > 1
        ? 4.5 + Math.min(2, (op.rev * 12) / Math.max(1, myRev))
        : 0;
    if (u > 0)
      C.push([
        u,
        () =>
          mk(
            "enter",
            feedMsg("Enter {{v0}}", { v0: CATS[op!.cat].l.toLowerCase() }),
            feedMsg(
              "The best opening on the market: ≈{{v0}} a year for a good product, and growing. Build for it now, before it's crowded.",
              {
                v0: fmtRev(op!.rev * 12),
              },
            ),
            ["enter", "heads", "rev"],
          ),
      ]);
  }
  {
    const u = run >= SAFE_MONTHS && deal && st.k >= 2 ? 4.5 : 0;
    if (u > 0)
      C.push([
        u,
        () =>
          mk(
            "acquire",
            feedMsg("Buy growth"),
            feedMsg("We have the cash for {{v0}} ({{v1}} a year) and similar deals: faster than building.", {
              v0: deal!.name,
              v1: fmtRev(deal!.rev),
            }),
            ["acquire", "rev", "profit"],
          ),
      ]);
  }
  {
    const u = net < 0 && run < 12 ? 5.5 + (12 - run) / 6 : 0;
    if (u > 0)
      C.push([
        u,
        () =>
          mk(
            "profit",
            feedMsg("Grow, but profitably"),
            feedMsg("Burn is {{v0}} a month and runway {{v1}} months: growth must pay for itself.", {
              v0: fmtRev(-net),
              v1: run.toFixed(1),
            }),
            ["profit", "mrr", "runway", "rev"],
          ),
      ]);
  }
  {
    const u = live.length && st.k < 3 ? 4 : 0;
    if (u > 0)
      C.push([
        u,
        () =>
          mk(
            "grow",
            feedMsg("Grow {{v0}}", { v0: [...live].sort((a, b) => b.users - a.users)[0].name }),
            next
              ? feedMsg("Our best product is where growth is cheapest. Next stage: {{v0}}.", { v0: feedMsg(next.l) })
              : feedMsg("Our best product is where growth is cheapest."),
            ["users", "mrr", "rev", "rating"],
          ),
      ]);
  }
  {
    const u = 3;
    if (u > 0)
      C.push([
        u,
        () =>
          mk(
            "scale",
            next ? feedMsg("Scale to {{v0}}", { v0: next.l.toLowerCase() }) : feedMsg("Stay on top"),
            next ? feedMsg(next.d) : feedMsg("Keep the lead: grow faster than the giants."),
            ["heads", "rev", "mrr", "acquire", "clientRev"],
          ),
      ]);
  }
  return C;
}
/** The CEO reads the company and picks one focus for the quarter; when that's you, it's the most urgent one until you
 * choose another. */
export function strategyOf(s: GameState): Strategy {
  const C = focusScores(s),
    ceo = ceoOf(s),
    sd = ceo ? 3 * (1 - ceoSkill(ceo) / 100) : 0;
  const scored = C.map(([u, f], i) => ({ u, f, seen: u + sd * hashGauss(`${s.day}:${ceo?.id ?? ""}:${i}`) }));
  const best = [...scored].sort((a, b) => b.u - a.u)[0],
    pick = [...scored].sort((a, b) => b.seen - a.seen)[0];
  const out = pick.f();
  if (pick !== best) {
    out.misread = best.f().title;
  }
  return out;
}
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
const dom = (p: Person) => roleOf(p.role).d;

/** Companies you bought and still own; an outsourcing company you founded isn't one [#350]. */
const bought = (s: GameState) => (s.subs ?? []).filter((x) => x.kind !== "outsourcing").length;
/** What an initiative measures now. */
export function measure(s: GameState, o: Okr): number {
  const p = o.pid ? s.products.find((x) => x.id === o.pid) : undefined;
  switch (o.kind) {
    case "advisor":
      return (o.steps ?? []).filter((st) => stepDone(s, st)).length;
    case "users":
      return p?.users ?? 0;
    case "bugs":
      return p?.bugs ?? 0;
    case "rating":
      return p?.rating ?? 0;
    case "cover": {
      const live = s.products.filter((x) => x.stage !== "dev");
      return live.length ? Math.min(...live.map(opsCover)) : 1;
    }
    case "rev":
      return o.revBasis === "operating" ? operatingRevenue(s) : myRevenue(s).ttm;
    case "mrr":
      return mrr(s);
    case "runway": {
      return runwayGoal(s);
    }
    case "profit":
      return profitStreak(s);
    case "heads":
      return s.people.length + groupSubHeads(s); // the group, as the ranking counts it
    case "rpe": {
      const m = stageMetrics(s);
      return m.rev / Math.max(1, m.heads);
    }
    case "morale":
      return s.people.length ? s.people.reduce((a, x) => a + x.morale, 0) / s.people.length : 0;
    case "clientRev":
      return (
        (s.gigHist ?? []).filter((g) => g.day >= (o.start ?? s.day)).reduce((a, g) => a + g.pay, 0) +
        // [#266] and what your outsourcing companies invoiced for staff
        (s.subs ?? []).reduce((a, x) => a + (x.staffLog ?? []).filter((e) => e.d >= (o.start ?? s.day)).reduce((b, e) => b + e.amt, 0), 0)
      );
    case "gigs":
      return (s.gigHist ?? []).filter((g) => g.day >= (o.start ?? s.day)).length;
    case "enter":
      return s.products.some((x) => x.cat === o.cat) ? 1 : 0;
    case "acquire":
      return bought(s);
    case "raise":
      return (s.rounds ?? []).some((r) => r.k === o.cat) ? 1 : 0;
    case "pms":
      return productManagers(s);
    case "tested":
      return testedCount(s);
    case "security":
      return Math.round(secFloor(s) * 100);
    case "legalCov":
      return Math.round(legalCov(s) * 100);
    case "contractors":
      return atRisk(s).length;
    case "contracts":
      return outdatedContracts(s);
    case "launch": {
      const lp = p ?? s.products[0];
      return lp && lp.stage === "live" ? 1 : 0;
    }
    case "features":
      return p?.features.filter((f) => f.status === "done").length ?? 0;
    case "pay":
      return underpaidStaff(s).length;
    case "desks":
      return officeDesks(s);
  }
}
/** Product managers doing discovery: people with the PM role, not a C-level holding the CPO seat. */
export const productManagers = (s: GameState) => s.people.filter((p) => p.role === "pm" && !isCLevel(p)).length;
/** Staff paid under 92% of their local market (the same bar the morale plan raises). */
export const underpaidStaff = (s: GameState) => s.people.filter((p) => !p.founder && p.salary < localMarket(s, p) * 0.92);
/** The raise that brings someone to 95% of their local market: 5 to 30% at a time. */
const toMarket = (s: GameState, p: Person) =>
  Math.max(5, Math.min(30, Math.ceil((0.95 / Math.max(0.1, p.salary / localMarket(s, p)) - 1) * 100)));
/** Staff whose signed clauses don't match the current template yet. */
export function outdatedContracts(s: GameState): number {
  const t = s.jobClauses;
  if (!t) return 0;
  return s.people.filter((p) => {
    if (p.founder || p.notice) return false;
    const a = p.clauses ?? { nc: 0, ip: false, conf: false },
      notEmp = p.eng === "contractor" || p.eng === "freelance";
    return a.nc !== (notEmp ? 0 : t.nc) || !!a.ip !== !!t.ip || !!a.conf !== !!t.conf;
  }).length;
}
/** True when at least one non-executive PM works on that product's team. */
export function pmCovers(s: GameState, p: { id: string }): boolean {
  return s.people.some(
    (x) =>
      x.role === "pm" && !isCLevel(x) && teamOf(s, x.id)?.alloc.some((a) => a.target.kind === "product" && a.target.id === p.id) === true,
  );
}
/** Google's OKR grade: progress from where it started to the target, 0–1. */
export const scoreOf = (s: GameState, o: Okr) => {
  const v = measure(s, o),
    span = (o.target - o.base) * o.dir;
  return span <= 0 ? (v * o.dir >= o.target * o.dir ? 1 : 0) : Math.max(0, Math.min(1, ((v - o.base) * o.dir) / span));
};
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

/** [#327] The CEO's revenue goal from today's operating revenue: +15%, never less than €20k. */
function revenueGoal(s: GameState) {
  const m = stageMetrics(s),
    st = stageOf(s, m),
    next = STAGES[st.k + 1],
    base = operatingRevenue(s),
    target = Math.max(base * 1.15, base + 20000);
  return {
    base,
    target,
    revBasis: "operating" as const,
    title: feedMsg("Grow operating revenue to {{v0}} a year", { v0: fmtRev(target) }),
    why: feedMsg(
      "Starting from {{v0}} a year in operating revenue (last 12 months, excluding one-off asset sales).{{v1}} +15% in a quarter is a stretch; 0.7 is a good result.",
      { v0: fmtRev(base), v1: next ? feedMsg(" Next stage: {{l}}.", { l: feedMsg(next.l) }) : "" },
    ),
  };
}

/** Each executive's proposals, from the company's numbers now. */
export function proposals(s: GameState, focus: Strategy | undefined = s.exec?.strategy): Okr[] {
  const out: Okr[] = [],
    report = advisorReport(s),
    critical = report.findings.filter((f) => f.severity === "critical"),
    live = s.products.filter((p) => p.stage !== "dev");
  const job = (role: string, lvl = 2): Action =>
    ({
      t: "postJob",
      role,
      lvl,
      sal: jobMarket(s, { lvl, remote: "hybrid", role: role as never }),
      remote: "hybrid",
      lang: "",
      chan: "board",
      team: "auto::0",
    }) as never;
  // [M120] the seat each goal is set from: for you, the scope it belongs to (CEO goals, or your own seat's), not always "CEO"
  let n = 0,
    cur = "";
  const add = (who: Person, o: Omit<Okr, "id" | "who" | "seat">) =>
    out.push({
      ...o,
      id: `o${s.day}-${n++}`,
      who: who.id,
      seat:
        who.founder && cur && cur !== "ceo"
          ? (SEATS.find((x) => x[0] === (cur === "ops" || cur === "qa" ? "eng" : cur))?.[1] ?? "CEO")
          : (seatOf(who) ?? ""),
    });
  const me = s.people.find((p) => p.founder)!,
    ceo = ceoOf(s);
  const people = [me, ...execs(s)];
  // with a CEO, the founder speaks for their own role only; the CEO covers seats nobody holds yet
  const held = new Set<string>(execs(s).map((p) => (["ops", "qa"].includes(dom(p)) ? "eng" : dom(p))));
  const ms = mySeat(s);
  if (ms && ms !== "exec") held.add(ms);
  for (const x of people) {
    const d = x.founder ? (x.role === "founder" ? "ceo" : dom(x)) : dom(x);
    const domains =
      x.role === "ceo"
        ? ["ceo", ...["eng", "marketing", "finance", "sales", "people", "legal", "product", "security"].filter((k) => !held.has(k))]
        : x.role === "coo"
          ? ["coo"]
          : x.founder
            ? ms && ms !== "exec"
              ? ceo
                ? [ms]
                : ["ceo", ms]
              : ceo
                ? d !== "ceo" && !held.has(d)
                  ? [d]
                  : []
                : ["ceo", ...(d !== "ceo" ? [d] : [])]
            : d === "exec"
              ? []
              : [d];
    for (const k of domains) {
      cur = k;
      if (k === "ceo") {
        add(x, { kind: "rev", dir: 1, ...revenueGoal(s) });
      } else if (k === "eng" || k === "ops" || k === "qa") {
        const buggy = [...live].sort((a, b) => b.bugs - a.bugs)[0];
        if (buggy && buggy.bugs > 8)
          add(x, {
            title: feedMsg("Cut open bugs on {{name}} from {{v1}} to {{v2}}", {
              name: buggy.name,
              v1: Math.round(buggy.bugs),
              v2: Math.round(buggy.bugs * 0.4),
            }),
            why: feedMsg("Bugs pull ratings down and drive users away. Raise bug priority for the quarter."),
            kind: "bugs",
            pid: buggy.id,
            base: buggy.bugs,
            target: Math.round(buggy.bugs * 0.4),
            dir: -1,
            act: { t: "priorities", id: buggy.id, bugs: 0.6, features: 0.3, debt: 0.1 } as never,
            actL: feedMsg("Set {{v0}} to bugs first", { v0: buggy.name }),
          });
        const low = live.length ? Math.min(...live.map(opsCover)) : 1;
        if (live.length && low < 0.7)
          add(x, {
            title: feedMsg("On-call coverage of 70% on every live product"),
            why: feedMsg("The weakest product is covered {{v0}}%: outages last longer and cost users and SLA credits.", {
              v0: Math.round(low * 100),
            }),
            kind: "cover",
            base: low,
            target: 0.7,
            dir: 1,
            act: job("ops"),
            actL: feedMsg("Post a job: ops engineer"),
          });
        const top = [...live].sort((a, b) => b.users - a.users)[0];
        if (top && top.rating < 5 && (!buggy || buggy.bugs <= 8))
          add(x, {
            title: feedMsg("Lift {{name}}'s rating from {{v0}} to {{v1}}", {
              name: top.name,
              v0: top.rating.toFixed(1),
              v1: Math.min(5, top.rating + 0.2).toFixed(1),
            }),
            why: feedMsg("Ship {{name}}'s most-voted features; quality wins users.", { name: top.name }),
            kind: "rating",
            pid: top.id,
            base: top.rating,
            target: Math.min(5, top.rating + 0.2),
            dir: 1,
          });
      } else if (k === "marketing") {
        const top = [...live].sort((a, b) => b.users - a.users)[0];
        if (top)
          add(x, {
            title: feedMsg("Grow {{name}} from {{v1}} to {{v2}} users", {
              name: top.name,
              v1: Math.round(top.users).toLocaleString(numLoc()),
              v2: Math.round(Math.max(100, top.users * 1.25)).toLocaleString(numLoc()),
            }),
            why: feedMsg("+25% in a quarter: more campaigns and a marketing budget behind it."),
            kind: "users",
            pid: top.id,
            base: top.users,
            target: Math.round(Math.max(100, top.users * 1.25)),
            dir: 1,
          });
        const mine = new Set(s.products.map((p) => p.cat)),
          op = opportunities(s).find((o) => !mine.has(o.cat));
        if (op)
          add(x, {
            title: feedMsg("Enter {{v0}}", { v0: CATS[op.cat].l.toLowerCase() }),
            why: feedMsg(
              "Market research ranks it the best opening: ≈{{v0}}/month for a good product, momentum ×{{v1}}. Start building one (Products → New product).",
              { v0: fmt$(Math.round(op.rev)), v1: op.momentum.toFixed(2) },
            ),
            kind: "enter",
            cat: op.cat,
            base: 0,
            target: 1,
            dir: 1,
          });
      } else if (k === "finance") {
        const run = runwayGoal(s);
        // [M120] the next funding round: raise it when advised, or grow into it when it's within reach
        {
          const fa = fundingAdvice(s),
            r = nextRound(s);
          if (fa && r && fa.raise)
            add(x, {
              title: feedMsg("Raise the {{l}}", { l: r.l }),
              why: fa.text,
              kind: "raise",
              cat: r.k,
              base: 0,
              target: 1,
              dir: 1,
            } as never);
          else if (fa && r && r.k !== "angel") {
            const need = r.k === "B" ? 2e6 / 12 : r.k === "C" ? 1e7 / 12 : r.k === "ipo" ? 5e7 / 12 : r.k === "A" ? 50_000 : 5000;
            if (mrr(s) < need && need / Math.max(1, mrr(s)) <= 2.5)
              add(x, {
                title: feedMsg("Recurring revenue to {{v0}}/month ({{l}})", { v0: fmtRev(need), l: r.l }),
                why: feedMsg("{{text}} That's what investors ask for the {{l}}.", { text: fa.text, l: r.l }),
                kind: "mrr",
                base: mrr(s),
                target: need,
                dir: 1,
              });
          }
        }
        if (run < 12)
          add(x, {
            title: feedMsg("Runway of 12 months"),
            why: feedMsg("At today's burn the money lasts {{v0}} months. Cut costs, raise prices, or raise money.", { v0: run.toFixed(1) }),
            kind: "runway",
            base: run,
            target: 12,
            dir: 1,
          });
        add(x, {
          title: feedMsg("Three profitable months in a row"),
          why: feedMsg("Profitable quarters are what banks, investors and the stock exchange look for (the IPO needs three)."),
          kind: "profit",
          base: profitStreak(s),
          target: 3,
          dir: 1,
        });
        const deal = (s.world?.deals ?? [])
          .filter((d) => d.price < s.cash * 0.6 && (d.lo + d.hi) / 2 > 0.08 && d.g > 0)
          .sort((a, b) => b.rev / b.price - a.rev / a.price)[0];
        if (deal)
          add(x, {
            title: feedMsg("Acquire {{v0}}", { v0: deal.name }),
            why: feedMsg("{{what}}: {{v1}} a year for {{v2}}, growing {{v3}}%. We can afford it. Do the due diligence first.", {
              what: deal.what,
              v1: fmtRev(deal.rev),
              v2: fmt$(deal.price),
              v3: Math.round(deal.g * 100),
            }),
            kind: "acquire",
            base: bought(s),
            target: bought(s) + 1,
            dir: 1,
            act: { t: "dueDiligence", id: deal.id } as never,
            actL: feedMsg("Start due diligence"),
          });
        if (live.length)
          add(x, {
            title: feedMsg("Recurring revenue to {{v0}}/month", { v0: fmtRev(mrr(s) * 1.2) }),
            why: feedMsg("+20% MRR: pricing, upsell and fewer cancellations."),
            kind: "mrr",
            base: mrr(s),
            target: mrr(s) * 1.2,
            dir: 1,
          });
      } else if (k === "sales") {
        const last = (s.gigHist ?? []).filter((g) => s.day - g.day < 91).reduce((a, g) => a + g.pay, 0);
        add(x, {
          title: feedMsg("Win {{v0}} of client work this quarter", { v0: fmtRev(Math.max(15000, last * 1.3)) }),
          why: feedMsg("Last quarter: {{v0}}. Bigger clients and better-negotiated deals.", { v0: fmtRev(last) }),
          kind: "clientRev",
          base: 0,
          target: Math.max(15000, last * 1.3),
          dir: 1,
        });
      } else if (k === "people") {
        const mor = s.people.reduce((a, p) => a + p.morale, 0) / Math.max(1, s.people.length);
        if (mor < 75)
          add(x, {
            title: feedMsg("Average morale to 75 (now {{v0}})", { v0: Math.round(mor) }),
            why: feedMsg("Low morale means slower work and more people leaving: perks, fair pay, lighter load."),
            kind: "morale",
            base: mor,
            target: 75,
            dir: 1,
          });
        const m = stageMetrics(s),
          hd = headDemand(s),
          bench = rpeBench(s),
          rpe = m.rev / Math.max(1, m.heads);
        // [M120] past 50 people, headcount follows the work: what team leads ask for, plus a squad per product being built.
        // When revenue per employee is under the benchmark and nobody asks for people, the goal is productivity instead.
        if (m.heads >= 50) {
          if (hd.n > 0)
            add(x, {
              title: feedMsg("Grow the team to {{v0}} people", { v0: m.heads + hd.n }),
              why: feedMsg("{{heads}} now. The work asks for {{n}}: {{why}}. Revenue per employee {{v3}} (benchmark {{v4}}).", {
                heads: m.heads,
                n: hd.n,
                why: hd.why,
                v3: fmtRev(rpe),
                v4: fmtRev(bench),
              }),
              kind: "heads",
              base: m.heads,
              target: m.heads + hd.n,
              dir: 1,
            });
          if (rpe < bench * 0.8)
            add(x, {
              title: feedMsg("Revenue per employee to {{v0}}", { v0: fmtRev(Math.min(bench, rpe * 1.15)) }),
              why: feedMsg(
                "{{v0}} a head against a benchmark of {{v1}} for a software company now. More people won't fix that; more revenue from the people you have will: new products, prices, sales. Hire only what the work asks for.",
                { v0: fmtRev(rpe), v1: fmtRev(bench) },
              ),
              kind: "rpe",
              base: rpe,
              target: Math.min(bench, rpe * 1.15),
              dir: 1,
            });
        } else {
          // [#357] headcount follows the work here too: what leads ask for, up to 8 a quarter. Below ten, growing is the point
          const goal = m.heads < 10 ? 10 : Math.min(50, m.heads + Math.min(8, hd.n));
          if (goal > m.heads)
            add(x, {
              title: feedMsg("Grow the team to {{goal}} people", { goal }),
              why: feedMsg("{{v0}} now. {{v1}}", {
                v0: m.heads,
                v1:
                  goal === 10
                    ? feedMsg("10 people is the scale-up mark.")
                    : hd.n > 0 && goal !== 50
                      ? feedMsg("The work asks for {{n}} more: {{why}}.", { n: hd.n, why: hd.why })
                      : goal === 50
                        ? feedMsg("50 people makes you a mid-size company.")
                        : goal === 250
                          ? feedMsg("250 people makes you a corporation.")
                          : feedMsg("Growth needs hands."),
              }),
              kind: "heads",
              base: m.heads,
              target: goal,
              dir: 1,
              act: job("fullstack"),
              actL: feedMsg("Post a job: full-stack developer"),
            });
        }
        const space = officeShortage(s);
        if (space.short)
          add(x, {
            title: feedMsg("Make room for the team: {{v0}} more desks", { v0: space.needed }),
            why: feedMsg(
              "{{free}} desks free for {{people}} people{{posts}}. People and Finance recommend buying or renting about {{v0}} more desks for the team's own use (not an investment).",
              {
                free: space.free,
                people: s.people.length,
                posts: space.openPosts ? feedMsg(" ({{n}} already promised to open posts)", { n: space.openPosts.toFixed(1) }) : "",
                v0: space.needed,
              },
            ),
            kind: "desks",
            base: officeDesks(s),
            target: officeDesks(s) + space.needed,
            dir: 1,
          });
        const under = underpaidStaff(s);
        if (under.length && mor >= 75)
          add(x, {
            title: feedMsg("Pay everyone at least 92% of market (now {{v0}} under)", { v0: under.length }),
            why: feedMsg("Underpaid people are the likeliest to leave and the hardest to keep: bring them up to market."),
            kind: "pay",
            base: under.length,
            target: 0,
            dir: -1,
          });
      } else if (k === "legal") {
        const cov = Math.round(legalCov(s) * 100),
          risky = atRisk(s);
        if (cov < 60)
          add(x, {
            title: feedMsg("Legal coverage to 60% (now {{v0}}%)", { v0: cov }),
            why: feedMsg(
              "Legal coverage lowers inspection risk, fines, subsidiary set-up cost and time, and legal bills. Good counsel matters: skill and morale drive it.",
            ),
            kind: "legalCov",
            base: cov,
            target: 60,
            dir: 1,
            act: job("lawyer"),
            actL: feedMsg("Post a job: legal counsel"),
          });
        if (risky.length)
          add(x, {
            title: feedMsg("Bring every at-risk contractor onto a solid contract"),
            why: feedMsg(
              "{{length}} contractor{{v1}} could be ruled an employee in an inspection. Legal can move them to a proper contract before that happens.",
              { length: risky.length, v1: risky.length === 1 ? "" : "s" },
            ),
            kind: "contractors",
            base: risky.length,
            target: 0,
            dir: -1,
          });
        const stale = outdatedContracts(s);
        if (stale > 0)
          add(x, {
            title: feedMsg("Bring every contract up to the current template"),
            why: feedMsg("{{length}} contract{{v1}} still use old clauses: IP, confidentiality and non-compete protections don't apply.", {
              length: stale,
              v1: stale === 1 ? "" : "s",
            }),
            kind: "contracts",
            base: stale,
            target: 0,
            dir: -1,
            act: { t: "updateClauses" } as never,
            actL: feedMsg("Update all contracts"),
          });
      } else if (k === "coo") {
        const run = runwayGoal(s),
          m = stageMetrics(s),
          rpe = m.rev / Math.max(1, m.heads),
          bench = rpeBench(s),
          low = live.length ? Math.min(...live.map(opsCover)) : 1;
        if (live.length && low < 0.7)
          add(x, {
            title: feedMsg("On-call coverage of 70% on every live product"),
            why: feedMsg("Operations keeps the servers covered: the weakest product is at {{v0}}%. Outages cost users and SLA credits.", {
              v0: Math.round(low * 100),
            }),
            kind: "cover",
            base: low,
            target: 0.7,
            dir: 1,
            act: job("ops"),
            actL: feedMsg("Post a job: ops engineer"),
          });
        else if (m.heads >= 20 && rpe < bench * 0.8)
          add(x, {
            title: feedMsg("Revenue per employee to {{v0}}", { v0: fmtRev(Math.min(bench, rpe * 1.15)) }),
            why: feedMsg(
              "Operations turns the plan into output: {{v0}} a head against a benchmark of {{v1}}. Cut what doesn't pay and ship what does.",
              {
                v0: fmtRev(rpe),
                v1: fmtRev(bench),
              },
            ),
            kind: "rpe",
            base: rpe,
            target: Math.min(bench, rpe * 1.15),
            dir: 1,
          });
        else if (run < 12)
          add(x, {
            title: feedMsg("Runway of 12 months"),
            why: feedMsg("Operations watches the cost base: at today's burn the money lasts {{v0}} months.", { v0: run.toFixed(1) }),
            kind: "runway",
            base: run,
            target: 12,
            dir: 1,
          });
      } else if (k === "security") {
        // [#130] the CISO: security maturity on every live product (a breach costs less and is found sooner)
        if (live.length) {
          const now = Math.round(secFloor(s) * 100);
          if (now < 100)
            add(x, {
              title: feedMsg("Security maturity of {{v0}}% on every live product", { v0: Math.min(100, now + 30) }),
              why: feedMsg(
                "The least secure product is at {{v0}}%. Mature security makes a breach about 40% cheaper and 108 days shorter (IBM 2023).",
                {
                  v0: now,
                },
              ),
              kind: "security",
              base: now,
              target: Math.min(100, now + 30),
              dir: 1,
              act: job("security"),
              actL: feedMsg("Post a job: security engineer"),
            });
        }
      } else if (k === "product") {
        // [#35] the CPO: product managers and idea testing; with no PM on a product the CPO tests it themselves
        const pms = productManagers(s),
          cpo = seatHolder(s, "product").who,
          testers = pms + (cpo && s.products.length ? 1 : 0),
          untested = s.products.reduce(
            (a, p) =>
              a + p.features.filter((f) => f.status === "todo" && f.origin !== "compliance" && f.origin !== "mvp" && f.seen == null).length,
            0,
          );
        if (live.length && (!pms || untested > 3 * testers))
          add(x, {
            title: pms ? feedMsg("Hire another product manager") : feedMsg("Hire a product manager"),
            why: pms
              ? feedMsg(
                  "{{n}} untested backlog ideas for {{testers}} tester{{v1}} (about 3 ideas each a quarter): another PM tests more before the team builds.",
                  {
                    n: untested,
                    testers,
                    v1: testers === 1 ? "" : "s",
                  },
                )
              : feedMsg("About a third of the ideas in a backlog are never used. A PM tests them before the team builds them."),
            kind: "pms",
            base: pms,
            target: pms + 1,
            dir: 1,
            act: job("pm"),
            actL: feedMsg("Post a job: product manager"),
          });
        if (testers > 0 && s.products.length)
          add(x, {
            title: feedMsg("Test {{v0}} backlog ideas this quarter", { v0: 3 * testers }),
            why: feedMsg("{{v0}} tester{{v1}}, about three ideas each a quarter: build the hits, skip the duds.", {
              v0: testers,
              v1: testers === 1 ? "" : "s",
            }),
            kind: "tested",
            base: testedCount(s),
            target: testedCount(s) + 3 * testers,
            dir: 1,
          });
        const beta = s.products.find((p) => p.stage === "beta" && p.frozen == null && p.closing == null);
        const devp = beta ?? s.products.find((p) => p.stage === "dev" && p.frozen == null);
        if (devp)
          add(x, {
            title: feedMsg("Launch {{name}} 1.0", { name: devp.name }),
            why: feedMsg("A product in development only pays once it's live. The CPO checks the backlog, quality and launch readiness."),
            kind: "launch",
            pid: devp.id,
            base: 0,
            target: 1,
            dir: 1,
          });
        const top = [...live].sort((a, b) => b.users - a.users)[0];
        if (top?.features.some((f) => f.status === "todo" && f.origin !== "compliance"))
          add(x, {
            title: feedMsg("Ship {{v0}} more features on {{name}}", { v0: 2, name: top.name }),
            why: feedMsg("The roadmap only pays when items ship: keep the most-voted tested hits moving and skip the duds."),
            kind: "features",
            pid: top.id,
            base: top.features.filter((f) => f.status === "done").length,
            target: top.features.filter((f) => f.status === "done").length + 2,
            dir: 1,
          });
      } else if (k === "support" || k === "design") {
        const top = [...live].sort((a, b) => b.users - a.users)[0];
        if (top)
          add(x, {
            title: feedMsg("{{name}} rated {{v1}}★", { name: top.name, v1: Math.min(5, top.rating + 0.2).toFixed(1) }),
            why: feedMsg("Now {{v0}}★. Faster answers and a better experience lift reviews.", { v0: top.rating.toFixed(1) }),
            kind: "rating",
            pid: top.id,
            base: top.rating,
            target: Math.min(5, top.rating + 0.2),
            dir: 1,
          });
      }
    }
  }
  // [#35] a hired exec reads their domain only as well as their skill: each issue they should raise is missed with the
  // same chance a step of theirs fails (5% for the best, 35% for the weakest), the same draw all quarter
  const q = qOf(s);
  const seen = out.filter((o) => {
    const w = s.people.find((p) => p.id === o.who);
    if (!w || w.founder) return true;
    if (o.kind === focus?.kinds[0]) return true; // [#352] asked for the focus, its chief brings it
    if (critical.some((f) => goalSolves(o, f.id, report))) return true; // [#352] no chief overlooks what is critical
    return hashGauss(`${q}:${w.id}:${o.kind}:${o.pid ?? ""}`) <= normInv(1 - failChance(leaderSkill(w)));
  });
  const keep = seen.filter((o) => o.target !== o.base || o.kind === "enter" || o.kind === "clientRev");
  // [#352] [#374] what the strategist or the last review found and no chief brings a goal for: the CSO's goal, or the CEO's
  const adv = advisorProposal(seenReport(s, report), keep);
  if (adv) {
    const who = strategist(s) ?? ceo ?? me;
    keep.push({ ...adv, id: `o${s.day}-${n++}`, who: who.id, seat: who.founder ? "CEO" : (seatOf(who) ?? "") });
  }
  for (const o of keep) if (o.kind === "heads") o.planV = 4; // [#353] made by today's rules: fixHeadsPlans has nothing to repair
  for (const o of keep) if (o !== keep.at(-1) || !adv) o.steps = planFor(s, o); // the advisor's goal came with its steps
  return keep;
}

/** First day of each quarter (from the first exec hire): review the last plan, call the meeting. */
export function execQuarter(s: GameState) {
  if (!s.company || dateOf(s).getMonth() % 3 !== 0) return;
  const e = s.exec;
  if (e?.held && e.picked.length) {
    const okrs = e.props.filter((o) => e.picked.includes(o.id)).map((o) => ({ ...o, score: scoreOf(s, o), end: measure(s, o) }));
    const avg = okrs.reduce((a, o) => a + (o.score ?? 0), 0) / okrs.length;
    const brought = new Set(e.props.map((o) => o.who)),
      skipped = execs(s)
        .filter((p) => brought.has(p.id) && !okrs.some((o) => o.who === p.id))
        .map((p) => p.id);
    e.hist.unshift({ q: e.q, okrs, avg, skipped });
    // [#352] left out twice running: people back decisions they had a say in (Korsgaard, Schweiger & Sapienza 1995)
    const unheard = execs(s).filter((p) => skipped.includes(p.id) && e.hist[1]?.skipped?.includes(p.id));
    for (const p of unheard) p.morale = Math.max(0, p.morale - 3);
    if (unheard.length)
      feed(
        s,
        "",
        feedMsg("Goals left out again: {{v0}}", { v0: unheard.map((p) => `${p.name.split(" ")[0]} (${seatOf(p)})`).join(", ") }),
        feedMsg("They brought goals two quarters in a row and none made it into the plan. Their morale drops."),
      );
    if (e.hist.length > 16) e.hist.pop();
    for (const o of okrs) {
      const p = s.people.find((x) => x.id === o.who);
      if (p && !p.founder) p.morale = Math.max(0, Math.min(100, p.morale + ((o.score ?? 0) >= 0.7 ? 3 : -1)));
    }
    // [M120] the review teaches the owner of each goal (Kolb 1984, learning from experience): a little more from a
    // quarter that went well, something even from one that didn't. 3%·(0.5 + score) of the way to 100 in their main skill.
    for (const o of okrs) {
      const p = s.people.find((x) => x.id === o.who);
      if (!p || p.founder) continue;
      const w = p.role === "ceo" ? [0, 0.05, 0.45, 0.5] : roleOf(p.role).w,
        k = w.indexOf(Math.max(...w)),
        g = 0.03 * (0.5 + (o.score ?? 0)) * (100 - p.sk[k]);
      p.sk[k] = Math.min(100, p.sk[k] + g);
      const e = (p.gains["Quarterly reviews"] = p.gains["Quarterly reviews"] || [0, 0, 0, 0]);
      e[k] += g;
      syncSkills(p);
    }
    const results = okrs
      .map((o) =>
        feedMsg("{{goal}}: {{n}}% ({{value}})", { goal: o.title, n: Math.round((o.score ?? 0) * 100), value: okrValue(o, o.end ?? 0) }),
      )
      .reduce((a, b) => feedMsg("{{a}} · {{b}}", { a, b }));
    feed(
      s,
      avg >= 0.7 ? "good" : avg >= 0.4 ? "" : "bad",
      feedMsg("{{q}} review: {{v1}}% of the plan done", { q: e.q, v1: Math.round(avg * 100) }),
      e.strategy?.misread
        ? feedMsg('{{results}} In hindsight the focus was off: the numbers called for "{{better}}", not "{{chosen}}".', {
            results,
            better: e.strategy.misread,
            chosen: e.strategy.title,
          })
        : results,
    );
    if (e.strategy?.misread) e.hist[0].misread = feedMsg("{{a}} → should have been {{b}}", { a: e.strategy.title, b: e.strategy.misread });
  }
  if (e && !e.held && e.props.length) for (const x of execs(s)) x.morale = Math.max(0, x.morale - 2); // the meeting never happened: nobody heard them
  if (!hasExecTeam(s)) {
    s.exec = e ? { ...e, props: [], picked: [], held: false, q: qOf(s), day: s.day } : undefined;
    return;
  }
  const ceo = ceoOf(s),
    strategy = strategyOf(s),
    props = proposals(s, strategy);
  if (ceo && e?.strategy && strategy && e.strategy.focus !== strategy.focus)
    feed(s, "", feedMsg("{{v0}} (CEO): new focus, {{v1}}", { v0: ceo.name.split(" ")[0], v1: strategy.title }), strategy.why);
  s.exec = {
    q: qOf(s),
    day: s.day,
    props,
    picked: [],
    held: false,
    hist: e?.hist ?? [],
    strategy,
    delegate: e?.delegate,
  };
  const rec = recommended(s, props);
  if (ceo && s.exec.delegate) {
    ceoRuns(s, rec);
    return;
  }
  feed(
    s,
    "decision",
    feedMsg("{{v0}} executive meeting", { v0: qOf(s) }),
    feedMsg(
      '{{v0}} bring {{length}} proposals. Pick the plan for the quarter (Company → Leadership). Recommended for the focus "{{focus}}":\n\n{{v2}}',
      {
        v0: [...execs(s).map((x) => `${x.name.split(" ")[0]} (${seatOf(x)})`), ...(mySeat(s) && mySeat(s) !== "exec" ? ["you"] : [])].join(
          ", ",
        ),
        length: props.length,
        focus: strategy.title,
        v2: planText(s, rec),
      },
    ),
    [
      {
        label: feedMsg("Approve this plan: {{v0}}", {
          v0: rec.map((o) => o.title).reduce<FeedText>((a, b) => (a ? feedMsg("{{a}}; {{b}}", { a, b }) : b), ""),
        }),
        action: { t: "execPick", ids: rec.map((o) => o.id) } as never,
      },
      { label: feedMsg("I'll choose myself"), action: { t: "noop" } as never },
    ],
  );
}
export function execPick(s: GameState, ids: string[]): string {
  const e = s.exec;
  if (!e) return tr("No meeting this quarter.");
  const ok = ids.filter((id) => e.props.some((o) => o.id === id)).slice(0, EXEC_PICK_MAX);
  if (!ok.length) return tr("Pick at least one.");
  e.picked = ok;
  e.held = true;
  for (const o of e.props)
    if (ok.includes(o.id)) {
      o.start = s.day;
      if (o.kind === "rev") {
        // [#327] a late approval freezes the starting point, target and copy together from today's numbers
        const r = revenueGoal(s);
        o.revBasis = r.revBasis;
        o.base = r.base;
        o.target = r.target;
        o.title = r.title;
        o.why = r.why;
      } else o.base = o.kind === "clientRev" || o.kind === "gigs" ? 0 : measure(s, o);
    }
  // [M118] the meeting mail is answered
  for (const f of s.feed) if (f.choices && !f.done && (f.en ?? f.title) === `${e.q} executive meeting`) f.done = true;
  return "";
}
export const catLabel = (c?: string) => (c ? (CATS[c as CategoryId]?.l ?? c) : "");
/** Call a meeting now (e.g. your first C-level just joined mid-quarter): the plan runs to the quarter's end. */
export function execMeet(s: GameState): string {
  if (!hasExecTeam(s))
    return tr("You need at least one C-level: hire one, promote a manager to Executive, or take a seat yourself (CTO, CMO, CFO…).");
  if (s.exec && s.exec.q === qOf(s) && (s.exec.held || s.exec.props.length)) return tr("This quarter's meeting already happened.");
  const strategy = strategyOf(s);
  s.exec = {
    q: qOf(s),
    day: s.day,
    props: proposals(s, strategy),
    picked: [],
    held: false,
    hist: s.exec?.hist ?? [],
    strategy,
    delegate: s.exec?.delegate,
  };
  if (s.exec.delegate && ceoOf(s)) ceoRuns(s, recommended(s, s.exec.props));
  return "";
}

/** The CEO approves the plan and takes its first actions (within what the company can afford). */
export function ceoRuns(s: GameState, rec: Okr[]) {
  const ceo = ceoOf(s);
  if (!ceo || !s.exec) return;
  execPick(
    s,
    rec.map((o) => o.id),
  );
  void 0;
  const { done, failed } = ceoWork(s, rec);
  feed(
    s,
    "decision",
    feedMsg("{{q}} plan approved by {{v1}} (CEO)", { q: s.exec.q, v1: ceo.name.split(" ")[0] }),
    feedMsg("Focus: {{v0}}.\n\n{{v1}}{{v2}}{{v3}}", {
      v0: s.exec.strategy?.title ?? "growth",
      v1: planText(s, rec),
      v2: done.length ? feedMsg("\n\nDone already: {{v0}}.", { v0: listMsg(done.map((x) => x[1])) }) : "",
      v3: failed.length
        ? feedMsg("\nDidn't get done: {{v0}} (still on the plan; you can do it yourself).", { v0: listMsg(failed.map((x) => x[1])) })
        : "",
    }),
    [{ label: feedMsg("Got it"), action: { t: "noop" } as never }],
  );
}
/** [M117] The CEO works through the plan's steps it may take on its own; some fail (skill). */
/** [M118] The plan as mail text: each goal, its steps, and who does each one. */
export function planText(s: GameState, okrs: Okr[]): FeedText {
  const steps = (o: Okr) =>
    (o.steps ?? [])
      .filter((st) => !stepDone(s, st))
      .map((st) => {
        const ex = executor(s, st);
        return feedMsg("\n   – {{step}}: {{who}}", { step: st.l, who: ex ? byLine(s, ex) : feedMsg("You") });
      })
      .reduce<FeedText>((a, b) => (a ? feedMsg("{{a}}{{b}}", { a, b }) : b), "");
  const goals = okrs.map((o) => feedMsg("• {{goal}} ({{seat}}){{steps}}", { goal: o.title, seat: o.seat, steps: steps(o) }));
  return goals.length ? goals.reduce((a, b) => feedMsg("{{a}}\n{{b}}", { a, b })) : "";
}
/** [M118] Which seat owns a step: marketing steps belong to the CMO, hiring to the Head of People, and so on. */
export function stepSeat(st: Step): string {
  const [k, a] = st.key.split(":");
  if (k === "advisor") return "cso";
  if (k === "job")
    return a === "mkt" || a === "marketing"
      ? "marketing"
      : a === "sales"
        ? "sales"
        : a === "pm"
          ? "product"
          : a === "security"
            ? "security"
            : a === "lawyer"
              ? "legal"
              : a === "accountant"
                ? "finance"
                : ["qa", "ops", "design"].includes(a)
                  ? "eng"
                  : a === "support"
                    ? "support"
                    : "people";
  if (["prio", "feat", "autopick", "platform", "freeze"].includes(k)) return "eng";
  if (k === "jobs" || k === "closeposts" || k === "addperk" || st.key === "nav:closestale") return "people"; // [#357]
  if (st.key.startsWith("nav:enter") || k === "launch") return "product";
  if (st.key.startsWith("nav:focus")) return "sales";
  if (k === "contract") return "legal";
  if (k === "opsduty" || k === "debt") return "eng";
  if (k === "clauses") return "legal";
  if (k === "newteam") return "exec";
  if (k === "price") return "marketing";
  if (k === "autoclients") return "sales";
  if (k === "raise") return "people";
  if (["perk", "office", "let", "sub", "dd", "buy"].includes(k)) return "finance";
  return "you";
}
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
/** Everyone who can carry a step out on their own, in order: the seat's chief, its director, the Head of People (hiring),
 * the CMO (new markets), a CEO you delegated to, the COO. */
export function executors(s: GameState, st: Step): Person[] {
  const t = (st.act as { t: string } | undefined)?.t;
  if (!t || t === "buyCompany" || t === "buyOffice") return []; // big cheques stay yours
  const seat = st.key.startsWith("advisor:") ? advisorSeat(s, st.key.slice("advisor:".length)) : stepSeat(st),
    out: Person[] = [],
    add = (p: Person | null | undefined) => {
      if (p && !p.founder && !out.includes(p)) out.push(p);
    };
  if (seat !== "you" && seat !== "exec") {
    const seats = [seat, ...(t === "postJob" ? ["people"] : t === "newProduct" ? ["marketing"] : seat === "legal" ? ["people"] : [])];
    for (const d of seats) {
      const h = seatHolder(s, d);
      if (!h.you) add(h.who);
      add(directorOf(s, d));
    }
  }
  if (s.exec?.delegate) add(ceoOf(s));
  // [#35] a COO carries out the steps nobody else owns (Bennett & Miles 2006: the COO as the executor of the plan)
  add(s.people.find((p) => p.role === "coo"));
  return out;
}
/** Who carries out a step on their own; null when it waits for you. */
export const executor = (s: GameState, st: Step): Person | null => executors(s, st)[0] ?? null;
/** Chance a step gets done at one attempt: its owner tries, and if that fails whoever stands behind them tries too
 * (two independent units in parallel: 1 − p₁·p₂, Barlow & Proschan 1975). */
export const stepChance = (s: GameState, st: Step) =>
  1 -
  executors(s, st)
    .slice(0, 2)
    .reduce((a, p) => a * failChance(leaderSkill(p)), 1);
/** [#357] Why nobody should start a step now, or undefined when it can go ahead. */
function stepHold(s: GameState, okrs: Okr[], o: Okr, st: Step, jobs: number): FeedMessage | undefined {
  const a = st.act as { t: string; sal?: number; role?: RoleId; id?: string };
  if (a.t === "postJob") {
    if (hiringFreeze(s)) return feedMsg("no new posts within three months of job cuts");
    if (s.jobs.length >= 4 + Math.ceil(s.people.length / 15) || jobs >= 2 + Math.floor(s.people.length / 25))
      return feedMsg("enough posts are open already; this one goes out when there's room");
    if (a.role === "support" && st.key.startsWith("jobs:") && supportOverstaffed(s))
      return feedMsg("support already keeps up with every ticket");
    if (st.key.startsWith("jobs:") && dutyOfRole(a.role as RoleId) === "build" && o.kind !== "enter" && !buildHasRoom(s))
      return feedMsg("your products don't need more builders now");
    if (!canAfford(s, promised(s) + (a.sal ?? 0) * 1.3))
      return feedMsg("waiting: this salary would leave less than {{n}} months of money", { n: SAFE_MONTHS }); // [#352]
  }
  if (a.t === "dueDiligence" && s.cash < 20000) return feedMsg("not enough cash for the due diligence");
  if (a.t === "raise") {
    const p = s.people.find((x) => x.id === a.id);
    if (p && !canAfford(s, p.salary * ((a as { pct?: number }).pct ?? 10) * 0.013))
      return feedMsg("waiting: this salary would leave less than {{n}} months of money", { n: SAFE_MONTHS });
  }
  if (a.t === "newProduct") {
    if (runway(s) < SAFE_MONTHS) return feedMsg("a new product needs six months of money first");
    if (s.products.some((p) => p.stage === "dev" && p.frozen == null && p.closing == null))
      return feedMsg("one new product at a time: finish the one being built");
    if (!freeBuilders(s)) return feedMsg("another product needs three engineers of its own; hire builders first");
  }
  if (a.t === "launch") {
    const p = s.products.find((x) => x.id === a.id),
      adv = p && launchAdvice(s, p);
    if (adv && adv.next !== "launch") return feedMsg("not ready to launch yet");
  }
  // two goals asking for opposite things on the same product: bugs first while they hurt
  if (st.key.startsWith("feat:")) {
    const p = s.products.find((x) => x.id === a.id);
    if (p && p.bugs > 8 && okrs.some((x) => x !== o && x.end == null && (x.steps ?? []).some((y) => y.key.startsWith(`prio:${p.id}:`))))
      return feedMsg("another goal has {{name}} on bugs first", { name: p.name });
  }
  return undefined;
}
/** [#130] the security maturity of the least secure live product, 0–1 */
export const secFloor = (s: GameState) => {
  const live = s.products.filter((p) => p.stage !== "dev");
  return live.length ? Math.min(...live.map(secLevel)) : 1;
};
/** ideas product managers have tested so far, across products */
export const testedCount = (s: GameState) => s.products.reduce((a, p) => a + p.features.filter((f) => f.seen != null).length, 0);
/** What the COO is carrying for empty seats: plan steps waiting on their desk, done by them, and how many seats they cover. */
export function cooWork(s: GameState, q?: string): { who: Person | null; pending: number; done: number; seats: number } {
  const coo = s.people.find((p) => !p.founder && p.role === "coo");
  if (!coo) return { who: null, pending: 0, done: 0, seats: 0 };
  const e = s.exec;
  const okrs: Okr[] = q
    ? (e?.hist.find((h) => h.q === q)?.okrs ?? (e?.q === q && e?.held ? e.props.filter((o) => e.picked.includes(o.id)) : []))
    : e?.held
      ? e.props.filter((o) => e.picked.includes(o.id))
      : (e?.props ?? []);
  let pending = 0,
    done = 0;
  const seats = new Set<string>();
  for (const o of okrs)
    for (const st of o.steps ?? []) {
      if (!st.act) continue;
      if (st.done) {
        if (st.by?.includes("(COO)")) done++;
        continue;
      }
      if (executor(s, st)?.id !== coo.id) continue;
      pending++;
      const seat = stepSeat(st);
      if (seat !== "you" && seat !== "exec" && !seatHolder(s, seat).who) seats.add(seat);
    }
  return { who: coo, pending, done, seats: seats.size };
}
/** Monthly cost of the posts already open, with employer costs. */
const promised = (s: GameState) => s.jobs.reduce((a, j) => a + j.sal * (j.count ?? 1) * 1.3, 0);
/** Each leader works through the steps they own; each attempt can fail, more often for a weaker leader. */
function leadersWork(s: GameState, okrs: Okr[]): { done: Work; failed: Work } {
  const done: Work = [],
    failed: Work = [];
  let jobs = 0;
  for (const o of okrs)
    for (const st of o.steps ?? []) {
      if (!st.act || stepDone(s, st)) continue;
      const crew = executors(s, st).slice(0, 2);
      if (!crew.length || s.day < (st.next ?? 0)) continue;
      const t = (st.act as { t: string }).t;
      st.hold = stepHold(s, okrs, o, st, jobs);
      if (st.hold) continue;
      if (t === "newProduct") {
        const d = productDraft(s, (st.act as { cat: CategoryId }).cat); // today's team, name and technology
        if (!d) continue;
        st.act = { t: "newProduct", ...d } as Action;
      }
      if (st.key.startsWith("jobs:")) {
        // [M119] one post for everyone still missing (hired since the plan + already posted count)
        const [, role, wantRaw] = st.key.split(":"),
          g = jobsProgress(s, role);
        let want = +wantRaw;
        if (o.kind === "heads" && (o.base ?? 0) >= 50) want = Math.min(want, headDemand(s).roles.get(role) ?? 0);
        let need = want - g.hired - g.open;
        while (need > 1 && !canAfford(s, promised(s) + (st.act as { sal?: number }).sal! * 1.3 * need)) need--;
        if (need <= 0) {
          st.hold = feedMsg("the work doesn't ask for them any more");
          continue;
        }
        st.act = { ...(st.act as object), count: need } as unknown as Action;
      }
      // the owner tries; if it fails, whoever stands behind them does
      const ex = crew.find((p, i) => hashGauss(`${s.day}:${st.id}:x${i || ""}`) <= normInv(1 - failChance(leaderSkill(p))));
      if (!ex) {
        st.fail = FAILS[Math.abs(Math.floor(hashGauss(st.id) * 1000)) % FAILS.length](byLine(s, crew[0]));
        failed.push([byLine(s, crew[0]), st.l]);
        continue;
      }
      const posts = s.jobs.length,
        why = runStep(s, o.id, st.id);
      if (t === "postJob" && s.jobs.length > posts) jobs++;
      if (!st.done && s.jobs.length <= posts) {
        st.hold = why ? why.replace(/\.$/, "") : feedMsg("nothing to change today");
        st.next = s.day + 28;
        continue;
      }
      st.fail = undefined;
      st.by = byLine(s, ex);
      done.push([st.by, st.l]);
    }
  return { done, failed };
}
const byLine = (s: GameState, p: Person) => `${p.name.split(" ")[0]} (${seatOf(p, s) ?? mgrTitle(p.role, p.level)})`;
const ceoWork = (s: GameState, okrs: Okr[]) => leadersWork(s, okrs);
const dealStep = (key: string) => key === "nav:deals" || key.startsWith("dd:") || key.startsWith("buy:");
/** Deal targets expire every month: keep their steps on today's market instead of naming a company that is gone. */
function refreshDealSteps(o: Okr, fresh: Step[]) {
  if (!o.steps?.some((st) => !st.done && dealStep(st.key))) return;
  const byKey = new Map(fresh.map((st) => [st.key, st]));
  o.steps = o.steps.flatMap((st) => {
    if (st.done || !dealStep(st.key)) return [st];
    const now = byKey.get(st.key);
    if (!now) return [];
    st.l = now.l;
    st.why = now.why;
    if (now.go) st.go = now.go;
    else delete st.go;
    if (now.act) st.act = now.act;
    else delete st.act;
    return [st];
  });
}
/** [M117] Plans adjust as the quarter goes: new steps the numbers now call for are added (finished ones stay ticked). */
export function refreshPlans(s: GameState, loading = false) {
  const e = s.exec;
  if (!e) return;
  for (const o of e.props) {
    if (o.end != null) continue;
    const hadSteps = !!o.steps?.length;
    if (o.steps) o.steps = o.steps.filter((x) => x.done || x.key !== "enter"); // pre-M118 key without the category
    if (loading && hadSteps) continue; // [#353] loading a game changes nothing in a plan that has its steps
    const fresh = planFor(s, o);
    refreshDealSteps(o, fresh);
    const have = new Set((o.steps ?? []).map((x) => x.key));
    // [M118] a plan is fixed for its quarter: new ideas are only counted, and join it when you press Re-plan
    if (!o.steps?.length && !hadSteps) {
      o.steps = fresh;
      o.extra = 0;
    } else o.extra = fresh.filter((st) => !have.has(st.key)).length;
  }
}
/** [M117] Rebuild every open goal's steps from today's numbers; finished steps stay ticked. */
/** [M120] Re-check a picked goal against what its seat would propose today: same kind → new target and reasons;
 * a headcount goal nobody would propose any more → dropped (its job posts closed), replaced by that seat's new goal. */
/** Whether a post was opened for this goal. */
const asked = (j: JobPost, goal: FeedText) => plain(j.src).startsWith(plain(goal));
export function reconcileGoals(s: GameState): FeedMessage[] {
  const e = s.exec;
  if (!e) return [];
  const fresh = proposals(s),
    out: FeedMessage[] = [];
  for (const o of e.props.filter((x) => e.picked.includes(x.id) && x.end == null)) {
    const same = fresh.find((f) => f.kind === o.kind && (f.cat ?? "") === (o.cat ?? "") && (f.seat === o.seat || f.who === o.who));
    if (same) {
      if (o.kind === "rev") continue; // [#327] a revenue goal keeps its agreed starting point and target for the quarter
      if (plain(same.title) !== plain(o.title)) {
        for (const j of s.jobs) if (asked(j, o.title)) j.src = plain(same.title) + plain(j.src).slice(plain(o.title).length);
        out.push(feedMsg("{{a}} → {{b}}", { a: o.title, b: same.title }));
      }
      o.title = same.title;
      o.why = same.why;
      o.target = same.target;
      if (o.kind === "heads") {
        o.steps = [...(o.steps ?? []).filter((x) => x.done && !x.key.startsWith("job")), ...planFor(s, o)];
        const n = trimGoalPosts(s, o);
        if (n) out.push(feedMsg("job posts closed because the new plan doesn't need them: {{n}}", { n }));
      }
      continue;
    }
    if (o.kind !== "heads") continue;
    const closed = s.jobs.filter((j) => asked(j, o.title)).length;
    s.jobs = s.jobs.filter((j) => !asked(j, o.title));
    e.picked = e.picked.filter((id) => id !== o.id);
    e.props = e.props.filter((x) => x !== o);
    const alt = fresh.find(
      (f) => (f.seat === o.seat || f.who === o.who) && !e.props.some((x) => x.kind === f.kind && (x.cat ?? "") === (f.cat ?? "")),
    );
    if (alt) {
      alt.steps = planFor(s, alt);
      e.props.push(alt);
      e.picked.push(alt.id);
    }
    out.push(
      [
        feedMsg('Dropped "{{title}}": the work doesn\'t ask for those people', { title: o.title }),
        ...(closed ? [feedMsg("job posts closed: {{n}}", { n: closed })] : []),
        ...(alt ? [feedMsg("new goal: {{title}}", { title: alt.title })] : []),
      ].reduce((a, b) => feedMsg("{{a}}; {{b}}", { a, b })),
    );
  }
  return out;
}
function recheckNews(s: GameState, changed: FeedMessage[]) {
  const all = changed.reduce((a, b) => feedMsg("{{a}}. {{b}}", { a, b }));
  feed(s, "", feedMsg("Plan re-checked against today's numbers"), feedMsg("{{a}}.", { a: all }));
}
export function replan(s: GameState): string {
  const e = s.exec;
  if (!e?.props.length) return tr("No goals to plan yet.");
  const changed = reconcileGoals(s);
  if (changed.length) recheckNews(s, changed);
  for (const o of e.props) {
    if (o.end != null) continue;
    const old = new Map((o.steps ?? []).map((x) => [x.key, x])),
      fresh = planFor(s, o);
    const freshRoles = new Set(fresh.filter((f) => f.key.startsWith("job")).map((f) => f.key.split(":")[1]));
    const keptDone = (o.steps ?? []).filter(
      (x) =>
        x.done &&
        !fresh.some((f) => f.key === x.key) &&
        !(x.key.startsWith("job") && (o.kind === "heads" || freshRoles.has(x.key.split(":")[1]))),
    );
    o.steps = [...keptDone, ...fresh.map((f) => ({ ...f, done: old.get(f.key)?.done, fail: old.get(f.key)?.fail }))];
    o.extra = 0;
  }
  return "";
}
/** [#357] Every week your leaders work on the plan: a failed attempt costs a week, not a month. */
export function execWeek(s: GameState) {
  const e = s.exec;
  if (!e?.held || !e.picked.length || s.day === e.day || (s.day - e.day) % 7) return;
  const w = leadersWork(
    s,
    e.props.filter((o) => e.picked.includes(o.id)),
  );
  if (!w.done.length && !w.failed.length) return;
  e.work ??= { done: [], failed: [] };
  e.work.done.push(...w.done);
  e.work.failed.push(...w.failed);
}
/** [M117] Monthly: plans adjust, and you hear what your leaders got done. */
export function execMonth(s: GameState) {
  const e = s.exec;
  if (!e?.props.length) return;
  refreshPlans(s);
  if (!e.held || e.day === s.day || !e.work) return;
  const { done, failed } = e.work,
    same = (x: FeedText) => JSON.stringify(x),
    open = new Set(e.props.flatMap((o) => (o.steps ?? []).filter((st) => !stepDone(s, st)).map((st) => same(st.l)))),
    group = (l: Work) => {
      const m = new Map<string, Map<string, FeedText>>();
      for (const [who, what] of l) m.set(who, (m.get(who) ?? new Map()).set(same(what), what));
      return m.size ? sentencesMsg([...m].map(([who, x]) => feedMsg("{{who}}: {{list}}.", { who, list: listMsg([...x.values()]) }))) : "";
    },
    late = group(failed.filter(([, l]) => open.has(same(l)))); // what failed and was done a week later is no news
  e.work = undefined;
  if (!done.length && !late) return;
  feed(
    s,
    done.length ? "good" : "",
    feedMsg("The executive team worked on the plan"),
    done.length && late
      ? feedMsg("{{done}} Still not done: {{late}} They try again every week; you can do it yourself too.", { done: group(done), late })
      : done.length
        ? group(done)
        : feedMsg("Still not done: {{late}} They try again every week; you can do it yourself too.", { late }),
  );
}
const FAILS = [
  (who: string) => feedMsg("{{who}} got stuck waiting for someone to sign off", { who }),
  (who: string) => feedMsg("other problems came first for {{who}} this week", { who }),
  (who: string) => feedMsg("{{who}} started and then dropped it", { who }),
  (who: string) => feedMsg("{{who}} handed it to someone who never followed up", { who }),
];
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
/** set by actions.ts (avoids an import cycle): runs an action like the player would */
export let ceoAct: ((s: GameState, a: Action) => string) | null = null;
export const setCeoAct = (f: (s: GameState, a: Action) => string) => {
  ceoAct = f;
};
/** Hiring a CEO mid-quarter: they set a strategy at once and call a meeting. */
export function ceoArrives(s: GameState) {
  const ceo = ceoOf(s);
  if (!ceo) return;
  s.exec ??= { q: qOf(s), day: s.day, props: [], picked: [], held: false, hist: [] };
  if (!s.exec.strategy) {
    s.exec.strategy = strategyOf(s);
    feed(
      s,
      "",
      feedMsg("{{v0}} (CEO): the strategy", { v0: ceo.name.split(" ")[0] }),
      feedMsg("{{title}}. {{why}} The executive meeting is ready (Company → Leadership).", {
        title: s.exec.strategy.title,
        why: s.exec.strategy.why,
      }),
    );
  }
  if (!s.exec.held) {
    s.exec.q = qOf(s);
    s.exec.day = s.day;
    s.exec.props = proposals(s);
    s.exec.picked = [];
    if (s.exec.delegate) ceoRuns(s, recommended(s, s.exec.props));
  }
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

// ── [M117] Action plans: the concrete steps behind each goal ────────────────────────────────────────────────────
// Steps follow the levers the game models: priorities (bugs vs features), price against the reference price
// (elasticity), the ad rate's churn, hiring by need, the client autopilot and negotiation, platform/ops coverage.
const prodOf = (s: GameState, id?: string) => s.products.find((p) => p.id === id);
/** Ops duty for the team with the most ops people, when it already has a list of duties. */
function opsDutyAct(s: GameState): Action | undefined {
  const n = (ids: string[]) => ids.filter((id) => s.people.some((p) => p.id === id && roleOf(p.role).d === "ops")).length,
    t = s.teams.filter((x) => !x.sub && x.duties?.length && n(x.members)).sort((a, b) => n(b.members) - n(a.members))[0];
  return t ? ({ t: "teamDuties", team: t.id, duties: [...t.duties!, "ops"] } as Action) : undefined;
}
function draftAct(s: GameState, cat: CategoryId): Action | undefined {
  const d = CATS[cat] && productDraft(s, cat);
  return d ? ({ t: "newProduct", ...d } as Action) : undefined;
}
export function planFor(s: GameState, o: Okr): Step[] {
  const out: Step[] = [],
    live = s.products.filter((p) => p.stage !== "dev");
  const push = (st: Omit<Step, "id">) => {
    if (!out.some((x) => x.key === st.key)) out.push({ ...st, id: `${o.id}-${st.key}` });
  };
  // [#352] with less than six months of money, goals about income don't start with new salaries or new bets
  const tight = runway(s) < SAFE_MONTHS && ["rev", "mrr", "profit", "runway", "clientRev", "users"].includes(o.kind);
  // a hire that has no fitting team gets a "create the team" step first
  const add = (st: Omit<Step, "id">) => {
    const a = st.act as { t?: string; role?: RoleId; team?: string } | undefined;
    if (tight && a?.t === "postJob") return;
    if (a?.t === "postJob" && a.role && a.team?.startsWith("auto")) {
      const [, pid, cl] = a.team.split(":"),
        nt = newTeamNeed(s, a.role, pid || undefined, cl === "1");
      if (nt && !s.teams.some((t) => t.name === nt.name))
        push({
          l: feedMsg("Create a {{v0}} team", { v0: nt.name }),
          why: nt.why,
          key: `newteam:${nt.name}`,
          act: { t: "newDutyTeam", name: nt.name, duties: nt.duties, pid: nt.pid } as never,
        });
    }
    push(st);
  };
  // the team is chosen when the job is posted (duties, product, focus, what leads asked for): "auto:<product>:<client work>"
  const job = (role: string, lvl = 2, pid = o.pid): Action =>
    ({
      t: "postJob",
      role,
      lvl,
      sal: jobMarket(s, { lvl, remote: "hybrid", role: role as never }),
      remote: "hybrid",
      lang: "",
      chan: "board",
      team: `auto:${pid ?? ""}:${o.kind === "clientRev" ? 1 : 0}`,
    }) as never;
  const has = (d: string) => s.people.some((p) => roleOf(p.role).d === d);
  const p = prodOf(s, o.pid);
  const priceSteps = (only?: string) => {
    for (const x of live.filter((q) => !only || q.id === only)) {
      const ref = refPrice(x);
      if (x.model === "ads" && x.price > bestAdRate(x) * 1.1)
        add({
          l: feedMsg("Lower {{v0}}'s ad rate to €{{v1}}", { v0: x.name, v1: bestAdRate(x) }),
          why: feedMsg("Heavy ads drive users away (churn ×{{v0}}); this rate earns the most over a user's lifetime.", {
            v0: adChurn(x).toFixed(1),
          }),
          key: `price:${x.id}:${bestAdRate(x)}`,
          act: { t: "price", id: x.id, price: bestAdRate(x) } as never,
        });
      else if (x.model !== "ads" && x.price < ref * 0.75)
        add({
          l: feedMsg("Raise {{v0}}'s price to €{{v1}}", { v0: x.name, v1: Math.round(ref * 0.9) }),
          why: feedMsg("€{{price}} is well under the market's ≈€{{v1}}: you lose revenue on every customer for little extra demand.", {
            price: x.price,
            v1: Math.round(ref),
          }),
          key: `price:${x.id}:${Math.round(ref * 0.9)}`,
          act: { t: "price", id: x.id, price: Math.round(ref * 0.9) } as never,
        });
      else if (o.kind === "users" && x.model !== "ads" && x.price > ref * 1.25)
        add({
          l: feedMsg("Lower {{v0}}'s price to €{{v1}}", { v0: x.name, v1: Math.round(ref) }),
          why: feedMsg("At €{{price}} vs the market's €{{v1}}, price is what holds growth back.", { price: x.price, v1: Math.round(ref) }),
          key: `price:${x.id}:${Math.round(ref)}`,
          act: { t: "price", id: x.id, price: Math.round(ref) } as never,
        });
    }
  };
  // [M117] growth levers, from the model's own response curves: marketing reach (ADBUDG), sales conversion, and the
  // biggest cause of lost users (support waits, rating, rivals, ads), from the churn decomposition the market keeps
  const grow = (x: (typeof live)[number], mode: "users" | "rev" | "mrr") => {
    const jobFor = (role: string, lvl = 2) => job(role, lvl, x.id);
    const m = x.gtmAvg?.marketing ?? x.gtm.marketing,
      sa = x.gtmAvg?.sales ?? x.gtm.sales,
      b2b = CATS[x.cat].b2b;
    const reach = 1 + adbudg(m, 0, 4, 1.4, 0.6),
      reach2 = 1 + adbudg(m + 0.8, 0, 4, 1.4, 0.6);
    if (mode !== "mrr" && reach2 / reach > 1.08)
      add({
        l: feedMsg("Another marketer on {{v0}}", { v0: x.name }),
        why: feedMsg(
          "Marketing multiplies the people who hear of {{name}} by ×{{v1}} now; one more full-time marketer takes it to ≈×{{v2}} (diminishing returns past ≈×4).",
          { name: x.name, v1: reach.toFixed(1), v2: reach2.toFixed(1) },
        ),
        key: `job:mkt:${x.id}`,
        act: jobFor("marketer"),
      });
    const conv = 1 + adbudg(sa, 0, b2b ? 1.5 : 0.4, 1.2, 0.8),
      conv2 = 1 + adbudg(sa + 0.8, 0, b2b ? 1.5 : 0.4, 1.2, 0.8);
    if (b2b && mode !== "users" && conv2 / conv > 1.06)
      add({
        l: feedMsg("Another salesperson on {{v0}}", { v0: x.name }),
        why: feedMsg("Sales lifts paid conversion ×{{v0}} now; one more takes it to ≈×{{v1}}, and closes business deals.", {
          v0: conv.toFixed(2),
          v1: conv2.toFixed(2),
        }),
        key: `job:sales:${x.id}`,
        act: jobFor("sales"),
      });
    const why = x.fx.why,
      lam = ticketRate(x),
      W = x.fx.backlog / Math.max(0.1, lam);
    if (why) {
      const tot = Math.max(1e-9, why.base + why.support + why.ads + why.rating + why.rivals);
      const pc = (v: number) => Math.round((v / tot) * 100);
      const top = (["support", "rating", "rivals", "ads"] as const).map((k) => [k, why[k]] as const).sort((a, b) => b[1] - a[1])[0];
      if (top[1] / tot > 0.12 || W > 2) {
        if (top[0] === "support" || W > 2)
          add({
            l: feedMsg("Hire support for {{v0}}", { v0: x.name }),
            why: feedMsg(
              "{{v0}}% of the users {{name}} loses leave over unanswered tickets (≈{{v2}} days' wait). Each agent answers ≈40 a day.",
              { v0: pc(why.support), name: x.name, v2: W.toFixed(1) },
            ),
            key: `job:support:${x.id}`,
            act: jobFor("support"),
          });
        else if (top[0] === "rating")
          add({
            l: feedMsg("Bugs first on {{v0}}", { v0: x.name }),
            why: feedMsg("{{v0}}% of lost users leave over the rating ({{v1}}★): fix what annoys them before adding more.", {
              v0: pc(why.rating),
              v1: x.rating.toFixed(1),
            }),
            key: `prio:${x.id}:0.5`,
            act: { t: "priorities", id: x.id, bugs: 0.5, features: 0.4, debt: 0.1 } as never,
          });
        else if (top[0] === "rivals")
          add({
            l: feedMsg("Ship features faster on {{v0}}", { v0: x.name }),
            why: feedMsg("{{v0}}% of lost users switch to rivals: priorities 70% features, built in the order users vote for.", {
              v0: pc(why.rivals),
            }),
            key: `feat:${x.id}`,
            act: { t: "priorities", id: x.id, features: 0.7, bugs: 0.2, debt: 0.1 } as never,
          });
        else
          add({
            l: feedMsg("Lower {{v0}}'s ad rate to €{{v1}}", { v0: x.name, v1: bestAdRate(x) }),
            why: feedMsg("{{v0}}% of lost users leave over the ads.", { v0: pc(why.ads) }),
            key: `price:${x.id}:${bestAdRate(x)}`,
            act: { t: "price", id: x.id, price: bestAdRate(x) } as never,
          });
      }
    }
    if (!x.autoPick)
      add({
        l: feedMsg("Build what {{v0}}'s users vote for", { v0: x.name }),
        why: feedMsg("The most-voted features win and keep the most users."),
        key: `autopick:${x.id}`,
        act: { t: "autoPick", id: x.id, v: true } as never,
      });
  };
  const bigMoves = () => {
    const mine = new Set(s.products.map((q) => q.cat)),
      op = opportunities(s).find((q) => !mine.has(q.cat));
    if (op)
      add({
        l: feedMsg("Start a {{v0}}", { v0: CATS[op.cat].l.toLowerCase() }),
        why: feedMsg("The best open market: ≈{{v0}}/month for a good product. Takes a quarter or two to pay, so start now.", {
          v0: fmt$(Math.round(op.rev)),
        }),
        key: `nav:enter:${op.cat}`,
        go: ["products", {}],
      });
    const deal = (s.world?.deals ?? []).filter((d) => d.price < s.cash * 0.6).sort((a, b) => b.rev - a.rev)[0];
    if (deal)
      add({
        l: feedMsg("Look at buying {{v0}}", { v0: deal.name }),
        why: feedMsg("{{v0}} a year of revenue for {{v1}}: the fastest revenue there is (Ranking → Buy companies).", {
          v0: fmtRev(deal.rev),
          v1: fmt$(deal.price),
        }),
        key: `nav:deals`,
        go: ["world", { world: "buy" }],
      });
  };
  switch (o.kind) {
    case "advisor":
      for (const st of advisorSteps(
        s,
        o,
        (s.exec?.props ?? []).filter((x) => x.id !== o.id && !s.exec?.held),
      ))
        out.push({ ...st, id: `${o.id}-${st.id}` });
      break;
    case "bugs":
    case "rating":
      if (p && p.bugs > 8)
        add({
          l: feedMsg("Bugs first on {{v0}}", { v0: p.name }),
          why: feedMsg("Priorities 60% bugs, 30% features, 10% tech debt for the quarter."),
          key: `prio:${p.id}:0.6`,
          act: { t: "priorities", id: p.id, bugs: 0.6, features: 0.3, debt: 0.1 } as never,
        });
      if (!has("qa") && (p?.bugs ?? 0) > 15)
        add({
          l: feedMsg("Hire a QA engineer"),
          why: feedMsg("Testers catch bugs before users do; nobody tests now."),
          key: "job:qa",
          act: job("qa"),
        });
      if (o.kind === "rating" && p) {
        // [#357] what pulls the rating down most, from the rating formula itself
        const worst = ratingParts(s, p).parts.reduce((a, x) => (x.stars < a.stars ? x : a)),
          v1 = Math.abs(worst.stars).toFixed(1);
        if (worst.k === "quality" && worst.stars < -0.05)
          add({
            l: feedMsg("Pay down technical debt on {{v0}}", { v0: p.name }),
            why: feedMsg("Code quality takes {{v1}} stars off the rating: more than anything else.", { v1 }),
            key: `debt:${p.id}`,
            act: { t: "priorities", id: p.id, debt: 0.4, bugs: 0.3, features: 0.3 } as never,
          });
        if (worst.k === "features" && worst.stars < -0.05 && p.bugs <= 8)
          add({
            l: feedMsg("Set {{v0}} to features first", { v0: p.name }),
            why: feedMsg("Users expect more than it does: missing features take {{v1}} stars off the rating.", { v1 }),
            key: `feat:${p.id}`,
            act: { t: "priorities", id: p.id, features: 0.7, bugs: 0.2, debt: 0.1 } as never,
          });
        if (worst.k === "support" && worst.stars < -0.05)
          add({
            l: feedMsg("Hire support for {{v0}}", { v0: p.name }),
            why: feedMsg("Slow answers take {{v1}} stars off the rating.", { v1 }),
            key: `job:support:${p.id}`,
            act: job("support"),
          });
      }
      if (o.kind === "rating" && p && !p.autoPick)
        add({
          l: feedMsg("Build what users vote for on {{v0}}", { v0: p.name }),
          why: feedMsg("Let the team pick the most-voted features automatically."),
          key: `autopick:${p.id}`,
          act: { t: "autoPick", id: p.id, v: true } as never,
        });
      if (o.kind === "rating" && !has("design"))
        add({
          l: feedMsg("Hire a product designer"),
          why: feedMsg("Ratings follow how the product feels to use."),
          key: "job:design",
          act: job("designer"),
        });
      add({
        l: feedMsg("Check who works on it"),
        why: feedMsg("More engineers on the product, fewer elsewhere (Team → Teams → work split)."),
        key: "nav:team",
        go: ["team", { team: "teams" }],
      });
      break;
    case "cover": {
      const ops = s.people.filter((x) => roleOf(x.role).d === "ops").length,
        need = Math.max(1, live.length - ops);
      if (!s.teams.some((t) => t.duties?.includes("ops")))
        add({
          l: feedMsg("Make one team responsible for Ops"),
          why: feedMsg("A Platform team with the Ops duty covers every product with one on-call rota."),
          key: "platform",
          go: ["team", { team: "teams" }],
          act: opsDutyAct(s),
        });
      for (let i = 0; i < Math.min(2, need); i++)
        add({
          l: feedMsg("Hire an ops engineer{{v0}}", { v0: need > 1 ? feedMsg(" ({{v0}} of {{v1}})", { v0: i + 1, v1: need }) : "" }),
          why: feedMsg("About one ops engineer per live product; you have {{ops}} for {{length}}.", { ops, length: live.length }),
          key: `job:ops:${i}`,
          act: job("ops"),
        });
      break;
    }
    case "users":
      if (p) priceSteps(p.id);
      if (p) grow(p, "users");
      if (!has("marketing"))
        add({
          l: feedMsg("Hire a marketer"),
          why: feedMsg("Nobody markets it: users only come by word of mouth."),
          key: "job:marketing",
          act: job("marketer"),
        });
      if (p && p.bugs > 20)
        add({
          l: feedMsg("Bugs first on {{v0}}", { v0: p.name }),
          why: feedMsg("Bugs make new users leave in the first weeks."),
          key: `prio:${p.id}:0.5`,
          act: { t: "priorities", id: p.id, bugs: 0.5, features: 0.4, debt: 0.1 } as never,
        });
      add({
        l: feedMsg("Read the market advice"),
        why: feedMsg("Rivals, pricing and the marketer's outlook (Products → Market & rivals)."),
        key: "nav:market",
        go: ["products", { prodtab: "market" }],
      });
      break;
    case "rev":
    case "mrr":
    case "profit":
    case "runway":
      priceSteps();
      if (o.kind === "runway" || o.kind === "profit") {
        // [#352] short of money, the plan says the two things that matter most: stop adding cost, and how far costs are
        // from what the company can carry (the gap to twelve months of money, after the cuts listed below)
        const pace = cashPace(s),
          even = o.kind === "profit", // a profit needs the whole gap closed; runway only needs a year of money
          gap = even ? -pace.net : -pace.net - pace.cash / EASY_MONTHS,
          staff = s.people.filter((x) => !x.founder);
        if (pace.months < SAFE_MONTHS && s.jobs.length)
          add({
            l: feedMsg("Close the open posts"),
            why: feedMsg("Every new salary shortens the time the money lasts."),
            key: "closeposts",
            act: { t: "closeJobs", ids: s.jobs.map((j) => j.id) } as never,
          });
        const left =
          gap -
          costCuts(s)
            .slice(0, 4)
            .reduce((a, c) => a + (c.save ?? 0), 0);
        if ((even || pace.months < SAFE_MONTHS) && left > 0 && staff.length) {
          const each = payroll(s) / s.people.length,
            n = Math.min(staff.length, Math.ceil(left / each)),
            sev = staff.reduce((a, x) => a + severance(s, x, false).amt, 0) / staff.length;
          add({
            l: feedMsg("Find {{v0}} a month: about {{n}} salaries, or that much more income", { v0: fmt$(Math.round(left)), n }),
            why: even
              ? feedMsg("That's what the company loses in a month today, besides the cuts listed here.")
              : feedMsg(
                  "That's what separates today's costs from a year of money. Letting someone go costs about {{v0}} in severance and saves {{v1}} a month. The sooner, the fewer.",
                  { v0: fmt$(Math.round(sev)), v1: fmt$(Math.round(each)) },
                ),
            key: even ? "nav:costgap:even" : "nav:costgap",
            go: ["team", { team: "people" }],
          });
        }
      }
      if (o.kind === "rev" || o.kind === "mrr")
        for (const x of [...live]
          .filter((q) => o.kind === "rev" || q.model !== "ads")
          .sort((a, b) => b.mrr - a.mrr)
          .slice(0, 2))
          grow(x, o.kind === "rev" ? "rev" : "mrr");
      if (o.kind === "rev" && !tight) bigMoves();
      if (o.kind !== "mrr" && !s.autoClients?.on && (s.people.some((x) => x.role === "sales") || has("sales")))
        add({
          l: feedMsg("Turn on the client-work autopilot"),
          why: feedMsg("Sales takes the jobs that fit your teams, without you picking each one."),
          key: "autoclients",
          act: { t: "autoClients", v: { on: true, neg: { price: true, time: true, pay: true } } } as never,
        });
      if (o.kind !== "mrr" && !has("sales"))
        add({
          l: feedMsg("Hire a salesperson"),
          why: feedMsg("Client work and business customers need someone selling."),
          key: "job:sales",
          act: job("sales"),
        });
      if (o.kind === "mrr") {
        const worst = [...live].sort((a, b) => b.bugs - a.bugs)[0];
        if (worst && worst.bugs > 20)
          add({
            l: feedMsg("Bugs first on {{v0}}", { v0: worst.name }),
            why: feedMsg("Fewer cancellations keep recurring revenue."),
            key: `prio:${worst.id}:0.5`,
            act: { t: "priorities", id: worst.id, bugs: 0.5, features: 0.4, debt: 0.1 } as never,
          });
      }
      if (o.kind === "profit" || o.kind === "runway") for (const c of costCuts(s).slice(0, 4)) add(c);
      if (o.kind === "profit" || o.kind === "runway")
        add({
          l: feedMsg("Review the budget line by line"),
          why: feedMsg("Finance → Budget shows where the money goes; empty offices and idle teams first."),
          key: "nav:budget",
          go: ["finance", { fin: "budget" }],
        });
      if (o.kind === "runway") {
        const fa = fundingAdvice(s),
          r = nextRound(s);
        add(
          fa?.raise && r
            ? { l: feedMsg("Pitch for the {{l}}", { l: r.l }), why: fa.text, key: "nav:funding", go: ["finance", { finance: "eq" }] }
            : {
                l: feedMsg("Line up money: a loan or a funding round"),
                why: feedMsg("If cutting isn't enough, raise before you need it (Finance)."),
                key: "nav:funding",
                go: ["finance", {}],
              },
        );
      }
      break;
    case "rpe":
      add({
        l: feedMsg("Hire only what the plan asks for: close the other posts"),
        why: feedMsg("Every hire that doesn't bring work or revenue lowers revenue per employee."),
        key: "nav:closestale",
        act: { t: "closeStaleJobs" } as never,
      });
      {
        const op = opportunities(s).find((q) => !s.products.some((p) => p.cat === q.cat));
        if (op)
          add({
            l: feedMsg("Start a product in {{v0}}", { v0: CATS[op.cat].l.toLowerCase() }),
            why: feedMsg("The best opening in market research (≈{{v0}}/month for a good product). Teams with spare hands can build it.", {
              v0: fmt$(Math.round(op.rev)),
            }),
            key: `nav:enter:${op.cat}`,
            go: ["products", {}],
          });
      }
      for (const p of s.products.filter((q) => q.stage === "live" && CATS[q.cat].b2b && q.frozen == null).slice(0, 2))
        add({
          l: feedMsg("Sales priority High on {{v0}}", { v0: p.name }),
          why: feedMsg("Business customers buy through salespeople: the cheapest revenue per head."),
          key: `nav:focus:${p.id}`,
          act: { t: "prodFocus", id: p.id, duty: "sales", v: 2 } as never,
        });
      break;
    case "clientRev":
      if (!s.autoClients?.on)
        add({
          l: feedMsg("Turn on the client-work autopilot"),
          why: feedMsg("Sales takes fitting jobs automatically and negotiates price, time and pay."),
          key: "autoclients",
          act: { t: "autoClients", v: { on: true, neg: { price: true, time: true, pay: true } } } as never,
        });
      if (!has("sales"))
        add({
          l: feedMsg("Hire a salesperson"),
          why: feedMsg("Bigger clients and better deals need someone selling."),
          key: "job:sales",
          act: job("sales"),
        });
      add({
        l: feedMsg("Check the offers"),
        why: feedMsg("Client work: take the big ones your teams can deliver on time."),
        key: "nav:work",
        go: ["work", {}],
      });
      break;
    case "heads": {
      // [M120] the gap: first what team leads ask for (each need carries how many people it takes, most urgent first),
      // then the rest in the company's current mix of product roles (back-office roles only ever come from a real need)
      // [M120] openings already posted count towards the gap (no over-hiring on a re-plan)
      const openN = s.jobs.reduce((a, j) => a + (j.count ?? 1), 0);
      const gap = Math.max(1, Math.ceil(o.target - measure(s, o) - openN)),
        cnt = new Map<string, number>(),
        why = new Map<string, FeedText>();
      const needs = new Map<string, { n: number; w: number }>();
      for (const nd of teamAsks(s)) {
        const w = pooledNeeds(s).find((x) => x.team.id === nd.team.id && x.role === nd.role)?.w ?? 1;
        const x = needs.get(nd.role) ?? { n: 0, w: 0 };
        needs.set(nd.role, { n: x.n + nd.n, w: Math.max(x.w, w) });
      } // [M120] each need once, net of open posts
      // [M120] squads for products being built count as needs too
      for (const [r, n0] of headDemand(s).roles) {
        const n = Math.max(0, n0 - s.jobs.filter((j) => j.role === r).reduce((a, j) => a + (j.count ?? 1), 0));
        if (!n) continue;
        if (!needs.has(r)) needs.set(r, { n, w: 1 });
        else {
          const x = needs.get(r)!;
          if (n > x.n) needs.set(r, { n, w: x.w });
        }
      }
      let left = gap;
      for (const [r, x] of [...needs.entries()].sort((a, b) => b[1].w - a[1].w)) {
        if (left <= 0) break;
        const k = Math.min(x.n, left);
        cnt.set(r, k);
        why.set(r, feedMsg("Your team leads ask for this role."));
        left -= k;
      }
      // Past 50 people the headcount target is built from measured needs, so a stale target must not fill the gap
      // with the current mix (that is how support overstaffing used to compound). Smaller targets still grow by mix.
      if (left > 0 && (o.base ?? 0) < 50) {
        const PRODUCT = ["eng", "qa", "design", "support", "marketing", "sales", "ops"],
          overSup = supportOverstaffed(s),
          mix = new Map<string, number>();
        for (const p of s.people)
          if (!p.founder && !isCLevel(p) && PRODUCT.includes(roleOf(p.role).d)) mix.set(p.role, (mix.get(p.role) ?? 0) + 1);
        if (!mix.size) mix.set("fullstack", 1);
        const allowed = ([r]: [string, number]) => !(overSup && roleOf(r as RoleId).d === "support"),
          ent = [...mix.entries()].filter(allowed),
          tot = ent.reduce((a, [, x]) => a + x, 0),
          raw = ent.map(([, x]) => (tot > 0 ? (x / tot) * left : 0)),
          fl = raw.map(Math.floor);
        for (const i of raw
          .map((x, i) => [x - Math.floor(x), i] as const)
          .sort((a, b) => b[0] - a[0])
          .map(([, i]) => i)
          .slice(0, tot > 0 ? left - fl.reduce((a, x) => a + x, 0) : 0))
          fl[i]++;
        ent.forEach(([r], i) => {
          if (fl[i] > 0) {
            cnt.set(r, (cnt.get(r) ?? 0) + fl[i]);
            if (!why.has(r)) why.set(r, feedMsg("Keeps the company's current mix of roles."));
          }
        });
      }
      for (const [r, n] of [...cnt.entries()].sort((a, b) => b[1] - a[1]))
        add({
          l: feedMsg("Hire {{v0}} {{v1}}{{v2}}", { v0: n, v1: roleOf(r as never).l.toLowerCase(), v2: n === 1 ? "" : "s" }),
          why: feedMsg("{{v0}} {{gap}} people needed in all.", { v0: why.get(r), gap }),
          key: `jobs:${r}:${n}`,
          act: job(r),
        });
      break;
    }
    case "morale": {
      const under = s.people
        .filter((x) => !x.founder && x.salary < localMarket(s, x) * 0.92)
        .sort((a, b) => a.salary / localMarket(s, a) - b.salary / localMarket(s, b))
        .slice(0, 3);
      for (const x of under)
        add({
          l: feedMsg("Raise {{v0}} {{v1}}%", { v0: x.name.split(" ")[0], v1: toMarket(s, x) }), // [#352] what it takes, not a flat 10%
          why: feedMsg("Paid {{v0}}% under market: the likeliest to be unhappy and leave.", {
            v0: Math.round((1 - x.salary / localMarket(s, x)) * 100),
          }),
          key: `raise:${x.id}`,
          act: { t: "raise", id: x.id, pct: toMarket(s, x) } as never,
        });
      add({
        l: feedMsg("Look at perks and workload"),
        why: feedMsg("Company → Perks; Team → Schedule for overtime."),
        key: "nav:perks",
        go: ["company", { company: "perks" }],
      });
      break;
    }
    case "enter":
      add({
        l: feedMsg("Design a {{v0}}", {
          v0: CATS[o.cat as CategoryId] ? CATS[o.cat as CategoryId].l.toLowerCase() : feedMsg("new product"),
        }),
        why: feedMsg("Your CPO or CMO drafts it with a team that has room; or design it yourself in Products → New product."),
        key: `nav:enter:${o.cat}`,
        go: ["products", {}],
        act: draftAct(s, o.cat as CategoryId),
      });
      {
        // [#357] a second product needs engineers of its own: the plan hires them first
        const n = buildersMissing(s);
        if (n > 0)
          add({
            l: feedMsg("Hire engineers for it: {{n}}", { n }),
            why: feedMsg("Each product needs about {{n}} engineers of its own; with fewer, the new one starves the old one.", { n: CREW }),
            key: `jobs:fullstack:${n}`,
            act: job("fullstack", 2, s.products.find((q) => q.frozen == null && q.closing == null)?.id),
          });
      }
      if (!has("design"))
        add({
          l: feedMsg("Hire a product designer"),
          why: feedMsg("A new product needs design from day one."),
          key: "job:design",
          act: job("designer"),
        });
      break;
    case "raise": {
      // [M120] the founder pitches; the CFO/CEO prepares
      add({
        l: feedMsg("Pitch the investors (Finance → Investors)"),
        why: feedMsg("Raising money is the founders' call: you pitch, they negotiate."),
        key: `raise:${o.cat}`,
        go: ["finance", { finance: "eq" }],
      });
      break;
    }
    case "pms": {
      const main = [...s.products].sort((a, b) => (b.stage === "live" ? 1 : 0) - (a.stage === "live" ? 1 : 0) || b.users - a.users)[0];
      add({
        l: feedMsg("Hire a product manager"),
        why: main
          ? feedMsg("Put them on the team that builds {{name}}: they test its backlog.", { name: main.name })
          : feedMsg("Put them on a team building a product: they test its backlog."),
        key: "job:pm:0",
        act: job("pm"),
      });
      break;
    }
    case "security":
      add({
        l: feedMsg("Hire a security engineer"),
        why: feedMsg("They secure the products of the team they join; a team with the Security duty covers every product."),
        key: "job:security:0",
        act: job("security"),
      });
      break;
    case "tested":
      for (const x of s.products.filter((q) => !q.autoPick && q.frozen == null && q.closing == null).slice(0, 3))
        add({
          l: feedMsg("Build what {{v0}}'s users vote for", { v0: x.name }),
          why: feedMsg("Tested hits first, then the most-voted requests."),
          key: `autopick:${x.id}`,
          act: { t: "autoPick", id: x.id, v: true } as never,
        });
      add({
        l: feedMsg("Let the backlog build the tested hits"),
        why: feedMsg("Products → Backlog: keep “Build the most-wanted next” on, so hits go first and duds wait."),
        key: "nav:backlog",
        go: ["products", { prodtab: "backlog" }],
      });
      break;
    case "legalCov":
      if (legalCov(s) < 0.6) {
        add({
          l: feedMsg("Hire a lawyer"),
          why: feedMsg("About one in-house lawyer per 150 staff: coverage lowers legal risk and bills across the company."),
          key: "job:lawyer:0",
          act: job("lawyer"),
        });
        add({
          l: feedMsg("Open Company → Legal"),
          why: feedMsg("Contracts, lawsuits and the legal team's coverage."),
          key: "nav:legal",
          go: ["company", { company: "legal" }],
        });
      }
      break;
    case "contractors": {
      const risky = atRisk(s)
        .slice()
        .sort((a, b) => b.salary - a.salary)
        .slice(0, 3);
      for (const x of risky)
        add({
          l: feedMsg("Sort out {{name}}'s contract", { name: x.name.split(" ")[0] }),
          why: feedMsg("Move them onto an employee or EOR contract before an inspection does it for you."),
          key: `contract:${x.id}`,
          go: ["company", { company: "employment" }],
          act: { t: "setEng", id: x.id, eng: hasEntity(s, x.mode === "remote" ? x.cc : workCountry(s, x)) ? "employee" : "eor" } as never,
        });
      add({
        l: feedMsg("Review every contract in Company → Employment"),
        why: feedMsg("One inspection can cost back social security and fines for years."),
        key: "nav:employment",
        go: ["company", { company: "employment" }],
      });
      break;
    }
    case "contracts":
      add({
        l: feedMsg("Update all contracts to the current template"),
        why: feedMsg("New hires sign the current clauses; existing contracts need re-papering."),
        key: "clauses:all",
        act: { t: "updateClauses" } as never,
      });
      add({
        l: feedMsg("Open Company → Legal"),
        why: feedMsg("Contracts, clauses and who still needs an update."),
        key: "nav:legal",
        go: ["company", { company: "legal" }],
      });
      break;
    case "desks": {
      const sp = officeShortage(s),
        top = sp.candidates[0];
      if (top)
        add({
          l: feedMsg("Buy {{name}} for the team ({{desks}} desks)", { name: top.listing.name, desks: top.listing.desks }),
          why: feedMsg(
            "For your team's own use, not as an investment: {{desks}} desks for {{price}} ({{upfront}} upfront, {{monthly}}/month). It adds the desks this plan needs.",
            {
              desks: top.listing.desks,
              price: fmt$(top.listing.price),
              upfront: fmt$(top.upfront),
              monthly: fmt$(top.monthly),
            },
          ),
          key: `buyoffice:${top.listing.id}`,
          act: { t: "buyOffice", id: top.listing.id, down: 0.4, years: 15 } as never,
        });
      add({
        l: feedMsg("Compare office listings"),
        why: feedMsg("Company → Offices: rent desks or buy a space for your team to use."),
        key: "nav:offices",
        go: ["company", { company: "offices" }],
      });
      break;
    }
    case "pay": {
      const under = underpaidStaff(s)
        .sort((a, b) => a.salary / localMarket(s, a) - b.salary / localMarket(s, b))
        .slice(0, 4);
      for (const x of under) {
        const pct = toMarket(s, x);
        add({
          l: feedMsg("Raise {{v0}} {{v1}}%", { v0: x.name.split(" ")[0], v1: pct }),
          why: feedMsg("Paid {{v0}}% under market: the likeliest to be unhappy and leave.", {
            v0: Math.round((1 - x.salary / localMarket(s, x)) * 100),
          }),
          key: `raise:${x.id}`,
          act: { t: "raise", id: x.id, pct } as never,
        });
      }
      add({
        l: feedMsg("Review every salary in Team → People"),
        why: feedMsg("Pay everyone at least 92% of their local market to keep turnover down."),
        key: "nav:people",
        go: ["team", { team: "people" }],
      });
      break;
    }
    case "launch": {
      if (p)
        add({
          l: feedMsg("Open {{name}} and check launch readiness", { name: p.name }),
          why: feedMsg("Finish the MVP, clear missing industry rules, and launch when the expected value beats the bar."),
          key: `nav:launch:${p.id}`,
          go: ["products", {}],
        });
      if (p?.stage === "beta" && p.bugs > 8)
        add({
          l: feedMsg("Bugs first on {{v0}}", { v0: p.name }),
          why: feedMsg("Bugs hold the projected press score down before launch."),
          key: `prio:${p.id}:0.6`,
          act: { t: "priorities", id: p.id, bugs: 0.6, features: 0.3, debt: 0.1 } as never,
        });
      if (p && !p.autoPick)
        add({
          l: feedMsg("Build what {{v0}}'s users vote for", { v0: p.name }),
          why: feedMsg("The most-voted features make a stronger launch."),
          key: `autopick:${p.id}`,
          act: { t: "autoPick", id: p.id, v: true } as never,
        });
      if (p && p.stage !== "live")
        add({
          l: feedMsg("Launch {{name}} 1.0", { name: p.name }),
          why: feedMsg("Your CPO launches it once the beta is good enough. You can launch it sooner."),
          key: `launch:${p.id}`,
          act: { t: "launch", id: p.id } as never,
        });
      break;
    }
    case "features":
      if (p) {
        add({
          l: feedMsg("Set {{v0}} to features first", { v0: p.name }),
          why: feedMsg("Priorities 70% features, 20% bugs, 10% tech debt for the quarter."),
          key: `feat:${p.id}`,
          act: { t: "priorities", id: p.id, features: 0.7, bugs: 0.2, debt: 0.1 } as never,
        });
        if (!p.autoPick)
          add({
            l: feedMsg("Build what {{v0}}'s users vote for", { v0: p.name }),
            why: feedMsg("Tested hits first, then the most-voted requests."),
            key: `autopick:${p.id}`,
            act: { t: "autoPick", id: p.id, v: true } as never,
          });
        add({
          l: feedMsg("Open the backlog"),
          why: feedMsg("Products → Backlog: see what's tested and what's waiting."),
          key: "nav:backlog",
          go: ["products", { prodtab: "backlog" }],
        });
      }
      break;
    case "acquire": {
      const d = (o.act as { id?: string } | undefined)?.id,
        deal = s.world?.deals?.find((x) => x.id === d);
      if (deal) {
        add({
          l: feedMsg("Due diligence on {{v0}}", { v0: deal.name }),
          why: feedMsg("Learn the real margin before paying."),
          key: `dd:${deal.id}`,
          act: { t: "dueDiligence", id: deal.id } as never,
        });
        add({
          l: feedMsg("Buy {{v0}} for {{v1}}", { v0: deal.name, v1: fmt$(deal.price) }),
          why: feedMsg("If the margin checks out."),
          key: `buy:${deal.name}`,
          act: { t: "buyCompany", id: deal.id } as never,
        });
      }
      add({
        l: feedMsg("Compare the companies for sale"),
        why: feedMsg("Ranking → Buy companies."),
        key: "nav:deals",
        go: ["world", { world: "buy" }],
      });
      break;
    }
  }
  if (!out.length)
    add({
      l: feedMsg("Check prices, rivals and the marketer's outlook"),
      why: feedMsg("Nothing obvious to fix: look for the next lever (Products → Market & rivals)."),
      key: "nav:market",
      go: ["products", { prodtab: "market" }],
    });
  return out;
}
/** Is a step done (by you, the CEO, or because the state already says so)? */
export function stepDone(s: GameState, st: Step): boolean {
  if (st.done) return true;
  const [k, a, b] = st.key.split(":");
  const p = prodOf(s, a);
  switch (k) {
    case "feat":
      return !!p && p.priorities.features / Math.max(0.01, p.priorities.features + p.priorities.bugs + p.priorities.debt) >= 0.65;
    case "prio": {
      const want = +(b ?? 0.5);
      const tot = p ? p.priorities.features + p.priorities.bugs + p.priorities.debt : 1;
      return !!p && p.priorities.bugs / Math.max(0.01, tot) >= want - 0.02;
    }
    case "price":
      return !!p && Math.abs(p.price - +b) <= Math.max(0.01, +b * 0.02);
    case "autopick":
      return !!p?.autoPick;
    case "autoclients":
      return !!s.autoClients?.on;
    case "platform":
      return s.teams.some((t) => t.duties?.includes("ops"));
    case "dd":
      return !!s.world?.deals?.find((x) => x.id === a)?.dd; // [#352] about this company, not any you once bought
    case "buy":
      return (s.subs ?? []).some((x) => x.name === a);
    case "enter":
      return false;
    case "closeposts":
      return !s.jobs.length;
    case "nav":
      if (a === "costgap") return b === "even" ? cashPace(s).net >= 0 : runway(s) >= EASY_MONTHS;
      if (a === "closestale") return staleJobs(s).length === 0;
      if (a === "focus") {
        const p = s.products.find((q) => q.id === b);
        return !p || (p.focus?.sales ?? 1) >= 2;
      }
      if (a === "let") {
        const o = s.offices.find((x) => x.id === b);
        return !o || !!o.letting || !!o.sublet?.whole;
      }
      return a === "enter" ? s.products.some((q) => q.cat === b) : false; // you started one (in development counts)
    case "buyoffice":
      return !s.officeMarket.some((l) => l.id === a);
    case "office":
      return !s.offices.some((o) => o.id === a);
    // [M120] letting an office: listed for rent counts (tenants take weeks to come), let or gone too
    case "let": {
      const o = s.offices.find((x) => x.id === a);
      return !o || !!o.letting || !!o.sublet?.whole;
    }
    case "launch":
      return !p || p.stage === "live";
    case "debt":
      return !!p && p.priorities.debt / Math.max(0.01, p.priorities.features + p.priorities.bugs + p.priorities.debt) >= 0.35;
    case "contract": {
      const x = s.people.find((q) => q.id === a);
      return !x || riskOf(s, x) < 0.08;
    }
    case "raise":
      if (st.act) {
        // [#357] a pay rise (a funding round has no action): done however it was given
        const x = s.people.find((q) => q.id === a);
        return !x || x.salary >= localMarket(s, x) * 0.92;
      }
      return (s.rounds ?? []).some((r) => r.k === a);
    case "jobs": {
      const n = +b || 1;
      return jobsProgress(s, a).hired + jobsProgress(s, a).open >= n;
    } // hired this quarter + posts open
    case "job": {
      const role = a === "mkt" || a === "marketing" ? "marketer" : a === "design" ? "designer" : a;
      return s.jobs.some((j) => j.role === role);
    } // an open position for it: in progress
    case "newteam": {
      const name = st.key.slice("newteam:".length);
      return s.teams.some((t) => t.name === name);
    }
    case "clauses":
      return outdatedContracts(s) === 0;
    case "perk":
      return !s.perks.includes(a);
    case "sub":
      return !(s.subs ?? []).some((x) => x.id === a);
    case "freeze":
      return !!p && p.frozen != null;
    case "advisor": {
      return advisorDone(s, st.key.slice("advisor:".length));
    }
    default:
      return false;
  }
}
/** [M118] You tick (or untick) a step yourself. */
export function markStep(s: GameState, okrId: string, stepId: string, v: boolean): string {
  const st = s.exec?.props.find((x) => x.id === okrId)?.steps?.find((x) => x.id === stepId);
  if (!st) return "";
  st.done = v;
  if (v) {
    st.by = "you";
    st.fail = undefined;
  } else st.by = undefined;
  return "";
}
export function runStep(s: GameState, okrId: string, stepId: string): string {
  const o = s.exec?.props.find((x) => x.id === okrId),
    st = o?.steps?.find((x) => x.id === stepId);
  if (!o || !st) return "";
  if (!st.act || !ceoAct) {
    st.done = true;
    return "";
  }
  // done only if the action changed something (a job you can't afford, a deal that's gone… stay open)
  const snap = () => JSON.stringify({ ...s, feed: undefined, exec: undefined });
  if (st.key.startsWith("jobs:")) {
    const [, role, want] = st.key.split(":"),
      g = jobsProgress(s, role);
    st.act = { ...(st.act as object), count: Math.max(1, +want - g.hired - g.open) } as unknown as Action;
  }
  const ids = new Set(s.jobs.map((j) => j.id)),
    before = snap(),
    r = ceoAct(s, st.act);
  if (snap() === before) return r || tr("Nothing changed.");
  // a counted hiring step stays open until enough people are hired or posted for
  st.done = st.key.startsWith("jobs:") ? stepDone(s, { ...st, done: false }) : true;
  for (const j of s.jobs) if (!ids.has(j.id)) j.src = feedMsg("{{a}} → {{b}}", { a: o.title, b: st.l });
  return r;
}

/** [M117] Cost cuts, biggest monthly saving first: empty offices, perks, money-losing products and subsidiaries. */
export function costCuts(s: GameState): Omit<Step, "id">[] {
  const out: Omit<Step, "id">[] = [];
  if (s.offices.length > 1)
    for (const o of s.offices) {
      const used = occupants(s, o).length,
        cost = officeMonthly(s, o);
      if (o.id !== s.hq && !o.own && used / Math.max(1, o.desks) < 0.4 && cost > 0)
        out.push({
          l: feedMsg("Leave {{v0}}", { v0: officeName(o) }),
          why: feedMsg("{{used}} of {{desks}} desks used; {{v2}}.", {
            used,
            desks: o.desks,
            v2: used
              ? feedMsg("{{used}} {{v1}} to another office or go remote", {
                  used,
                  v1: used === 1 ? feedMsg("person moves") : feedMsg("people move"),
                })
              : feedMsg("nobody sits there"),
          }),
          key: `office:${o.id}`,
          act: { t: "leaveOffice", id: o.id } as never,
          save: Math.round(cost),
        });
      else if (o.own && used / Math.max(1, o.desks) < 0.25)
        out.push({
          l: feedMsg("List {{v0}} for rent", { v0: officeName(o) }),
          why: feedMsg(
            "{{used}} of {{desks}} desks used: a tenant pays you rent instead. Listed at the market rent; offers come over the next weeks (Company → Offices), and you accept the one you like.{{v2}}",
            {
              used,
              desks: o.desks,
              v2:
                o.sublet && !o.sublet.whole && !o.sublet.flex
                  ? feedMsg(" {{who}} rents {{desks}} desks there now: their sublet ends and the whole office is listed.", {
                      who: o.sublet.who,
                      desks: o.sublet.desks,
                    })
                  : "",
            },
          ),
          key: `let:${o.id}`,
          act: { t: "listForRent", id: o.id, ask: Math.round(marketLetRent(s, o) / 50) * 50, relist: true } as never,
          save: Math.round(o.desks * 150),
        });
    }
  for (const id of s.perks) {
    const k = PERKS.find((x) => x.id === id);
    if (k && k.monthly > 0)
      out.push({
        l: feedMsg("Drop the perk: {{v0}}", { v0: k.name }),
        why: feedMsg("Saves its monthly cost; morale dips a little."),
        key: `perk:${id}`,
        act: { t: "dropPerk", id } as never,
        save: k.monthly,
      });
  }
  for (const p of s.products)
    if (p.stage !== "dev" && p.mrr < hostingOf(p, s) * 0.8 && p.users < 2000)
      out.push({
        l: feedMsg("Shut down {{v0}}", { v0: p.name }),
        why: feedMsg("It earns {{v0}} a month and its servers cost {{v1}}.", { v0: fmt$(Math.round(p.mrr)), v1: fmt$(hostingOf(p, s)) }),
        key: `nav:shut:${p.id}`,
        go: ["products", {}],
        save: Math.round(hostingOf(p, s) - p.mrr),
      });
  for (const p of s.products)
    if (p.frozen == null && p.stage !== "dev" && p.mrr < 200 && s.products.length > 1)
      out.push({
        l: feedMsg("Freeze development on {{v0}}", { v0: p.name }),
        why: feedMsg("Its builders move to work that pays; it stays live."),
        key: `freeze:${p.id}`,
        act: { t: "freeze", id: p.id, on: true } as never,
        save: 0,
      });
  for (const x of s.subs ?? [])
    if (x.kind !== "outsourcing" && x.margin < 0)
      out.push({
        l: feedMsg("Sell {{v0}}", { v0: x.name }),
        why: feedMsg("It loses ≈{{v0}} a month.", { v0: fmt$(Math.round((-x.margin * x.rev) / 12)) }),
        key: `sub:${x.id}`,
        act: { t: "sellSub", id: x.id } as never,
        save: Math.round((-x.margin * x.rev) / 12),
      });
  return out.sort((a, b) => (b.save ?? 0) - (a.save ?? 0));
}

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

/** [M118] Daily: a step that has come true stays ticked for the quarter (a job post that gets filled closes, but
 * the hire was made; a price set stays "done" even if you change it again later). */
export function latchSteps(s: GameState) {
  for (const o of s.exec?.props ?? [])
    if (o.end == null)
      for (const st of o.steps ?? [])
        if (!st.done && stepDone(s, st)) {
          st.done = true;
        }
}

/** [M118] Open posts made before this quarter's plan that the plan no longer asks for (an earlier plan's hire,
 * or one posted by hand). Market-advice posts are left alone. */
export function staleJobs(s: GameState): JobPost[] {
  const e = s.exec;
  if (!e?.held) return [];
  return s.jobs.filter((j) => j.posted < e.day && !plain(j.src).startsWith("Market advice") && !jobGoal(s, j.role));
}
export function closeStaleJobs(s: GameState): string {
  const ids = new Set(staleJobs(s).map((j) => j.id));
  if (!ids.size) return tr("Every open post is still in the plan.");
  s.jobs = s.jobs.filter((j) => !ids.has(j.id));
  return tr("Closed {{size}} post{{v1}} this quarter's plan doesn't need.", { size: ids.size, v1: ids.size === 1 ? "" : "s" });
}

/** [M119] A counted hiring step's progress: people of that role hired since this quarter's plan, and posts open now. */
export function jobsProgress(s: GameState, role: string): { hired: number; open: number } {
  const since = s.exec?.day ?? s.day;
  return {
    hired: s.people.filter((p) => p.role === role && p.hired >= since).length,
    open: (s.jobs ?? []).filter((j) => j.role === role).reduce((q, j) => q + (j.count ?? 1), 0),
  };
}

/** [#327] Open revenue plans saved before revenue goals excluded one-off asset sales: put them on the operating
 * basis with a fresh, consistent baseline, target and explanation. Closed quarters and their scores stay as they were. */
export function fixRevenueGoals(s: GameState) {
  const e = s.exec;
  if (!e) return;
  for (const o of e.props) {
    if (o.kind !== "rev" || o.end != null || o.revBasis === "operating") continue;
    const r = revenueGoal(s);
    o.revBasis = r.revBasis;
    o.base = r.base;
    o.target = r.target;
    o.title = r.title;
    o.why = r.why;
  }
}

/** [M119] One-off: headcount goals planned before counted hiring steps get their steps rebuilt (ticked ones kept). */
export function fixHeadsPlans(s: GameState) {
  // [M120] v3: headcount goals made by the old rule (a % of headcount) past 50 people are re-checked against the work
  if (
    s.exec &&
    (s.exec.props ?? []).some((o) => o.kind === "heads" && o.end == null && o.planV !== 4 && o.base >= 50 && s.exec!.picked.includes(o.id))
  ) {
    for (const o of s.exec.props) if (o.kind === "heads") o.planV = 4;
    const ch = reconcileGoals(s);
    {
      const cur = s.exec.props.filter((o) => s.exec!.picked.includes(o.id)).map((o) => o.title),
        before = s.jobs.length;
      s.jobs = s.jobs.filter((j) => !plain(j.src).startsWith("Grow the team to") || cur.some((t) => asked(j, t)));
      if (s.jobs.length < before)
        ch.push(feedMsg("closed {{v0}} posts left over from earlier quarters' headcount goals", { v0: before - s.jobs.length }));
    }
    if (ch.length) {
      recheckNews(s, ch);
      for (const o of s.exec.props)
        if (o.end == null && (o.kind === "heads" || !(o.steps ?? []).length))
          o.steps = [...(o.steps ?? []).filter((x) => x.done && !x.key.startsWith("job")), ...planFor(s, o)];
    }
    return;
  }
  for (const o of s.exec?.props ?? []) {
    if (o.kind !== "heads" || o.end != null || o.planV === 2 || o.planV === 3 || o.planV === 4) continue;
    o.planV = 2;
    o.steps = [...(o.steps ?? []).filter((x) => x.done && !x.key.startsWith("job:") && !x.key.startsWith("jobs:")), ...planFor(s, o)];
    // posts this goal made under the old split: cut to what the new plan asks for (minus hires since), close the rest
    const want = new Map((o.steps ?? []).filter((x) => x.key.startsWith("jobs:")).map((x) => [x.key.split(":")[1], +x.key.split(":")[2]]));
    for (const j of [...s.jobs]) {
      if (!asked(j, o.title)) continue;
      const room = Math.max(0, (want.get(j.role) ?? 0) - jobsProgress(s, j.role).hired);
      if (!room) s.jobs = s.jobs.filter((x) => x !== j);
      else if ((j.count ?? 1) > room) j.count = room > 1 ? room : undefined;
      want.set(j.role, Math.max(0, (want.get(j.role) ?? 0) - Math.min(room, j.count ?? 1)));
    }
  }
}

/** [M120] Revenue per employee a software company of this era should manage: €60k in 1998 rising 2.5% a year
 * (the same yardstick subsidiaries are sized with); mature SaaS runs €150–250k (KeyBanc/Bessemer SaaS surveys). */
export const rpeBench = (s: GameState) => 60000 * Math.pow(1.025, dateOf(s).getFullYear() - 1998) * 1.5;
/** [M120] People the work asks for: team leads' needs (with counts) plus a squad of 6 for each product in development. */
export function headDemand(s: GameState): { n: number; why: FeedText; roles: Map<string, number> } {
  const roles = new Map<string, number>(),
    why: FeedMessage[] = [];
  for (const nd of pooledNeeds(s)) roles.set(nd.role, (roles.get(nd.role) ?? 0) + nd.n);
  const needN = [...roles.values()].reduce((a, x) => a + x, 0);
  if (needN) why.push(feedMsg("{{v0}} that team leads ask for", { v0: needN }));
  const building = s.products.filter((p) => p.stage === "dev" && p.frozen == null);
  for (const p of building) {
    const on = s.teams
      .filter((t) => t.alloc.some((a) => a.target.kind === "product" && a.target.id === p.id))
      .reduce((a, t) => a + t.members.length, 0);
    const k = Math.max(0, 6 - on);
    if (k) {
      roles.set("fullstack", (roles.get("fullstack") ?? 0) + Math.ceil(k * 0.7));
      roles.set("designer", (roles.get("designer") ?? 0) + k - Math.ceil(k * 0.7));
      why.push(feedMsg("{{v0}} to staff {{v1}}, being built", { v0: k, v1: p.name }));
    }
  }
  return { n: [...roles.values()].reduce((a, x) => a + x, 0), why: why.length ? listMsg(why) : "", roles };
}

/** [M120] Cut the job posts a goal made down to what its steps ask for now (minus hires since), closing the rest. */
export function trimGoalPosts(s: GameState, o: Okr): number {
  const want = new Map((o.steps ?? []).filter((x) => x.key.startsWith("jobs:")).map((x) => [x.key.split(":")[1], +x.key.split(":")[2]]));
  let n = 0;
  for (const j of [...s.jobs]) {
    if (!asked(j, o.title)) continue;
    const room = Math.max(0, (want.get(j.role) ?? 0) - jobsProgress(s, j.role).hired);
    if (!room) {
      s.jobs = s.jobs.filter((x) => x !== j);
      n++;
    } else if ((j.count ?? 1) > room) {
      j.count = room > 1 ? room : undefined;
      n++;
    }
    want.set(j.role, Math.max(0, (want.get(j.role) ?? 0) - Math.min(room, j.count ?? 1)));
  }
  return n;
}

/** [M120] Your title in your own company over time (CEO, Founder & CTO, Founder & Chair…): a new CV line and a career
 * log entry whenever it changes — picking a seat, or handing it to someone you hired. */
export function founderRoleTick(s: GameState) {
  if (!s.company) return;
  const me = s.people.find((p) => p.founder);
  if (!me) return;
  const t = seatOf(me, s) ?? "Founder",
    r = (s.myRoles ??= []);
  if (!r.length) {
    r.push({ day: s.regDay ?? s.day, title: s.day - (s.regDay ?? s.day) > 1 ? "Founder" : t });
    if (r[0].title === t) return;
  }
  if (r[r.length - 1].title === t) return;
  r.push({ day: s.day, title: t });
  logCareer(s, me, "seat", `Now ${t} of ${s.company.name}`);
}
