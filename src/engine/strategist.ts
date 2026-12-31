import { ADVISOR_AREAS, advisorReport, type AdvisorArea, type AdvisorFinding, type AdvisorReport } from "./advisor";
import { dateOf } from "./core";
import { roleOf, TOP_MGR } from "./data/people";
import { ceoSkill, hashGauss, normInv, type Okr } from "./exec";
import { hqCountry } from "./ledger";
import { clamp } from "./models";
import { goalSolves } from "./planning";
import type { GameState, Person } from "./types";
import { marketRole } from "./wages";

/** Days a bought review stays good for. */
export const REVIEW_DAYS = 91;
/** Days someone from outside needs to know the company. */
export const LEARN_DAYS = 90;
/** Skill points: what an outsider lacks on the first day, and the lead in the area they come from. */
const OUTSIDER = 25,
  HOME_AREA = 15;
/** How steeply the chance of seeing a problem grows with skill. */
const SPREAD = 8;
/** Problems anyone would notice: they need no strategist. A final dash covers one per product. */
const PLAIN = ["runway", "no-income", "overdue-invoices", "support-short", "bugs-"];
/** How hard the rest are to see, on the scale of the skills; 50 when not listed, 10 less when critical. */
const EASY = 25,
  MEDIUM = 50,
  HARD = 75;
const EASY_ONES = ["no-marketing", "debt-", "support-overcapacity", "hiring-pipeline", "low-price-", "ad-rate-", "no-cpo"];
const HARD_ONES = [
  "one-off-cliff",
  "organic-stall",
  "portfolio-ceiling",
  "build-overcapacity",
  "cash-not-constraint",
  "client-work-return",
  "subsidiary-",
  "arm-",
];
const within = (list: string[], id: string) => list.some((k) => (k.endsWith("-") ? id.startsWith(k) : id === k));
export const isPlain = (id: string) => within(PLAIN, id);
export const hardness = (f: Pick<AdvisorFinding, "id" | "severity">) =>
  (within(HARD_ONES, f.id) ? HARD : within(EASY_ONES, f.id) ? EASY : MEDIUM) - (f.severity === "critical" ? 10 : 0);
/** Chance that someone with this skill sees a problem this hard. */
export const seeChance = (skill: number, hard: number) => 1 / (1 + Math.exp(-(skill - hard) / SPREAD));

export const strategist = (s: GameState): Person | null => s.people.find((p) => p.role === "cso" && !p.founder) ?? null;
const AREA_OF: Record<string, AdvisorArea> = {
  finance: "money",
  product: "products",
  design: "products",
  marketing: "products",
  sales: "products",
  eng: "tech",
  ops: "tech",
  qa: "tech",
  security: "tech",
  people: "people",
  support: "people",
  legal: "people",
};
/** The job someone promoted to strategist came from. */
export const oldJob = (s: GameState, p: Person) => (s.strat?.was?.id === p.id ? s.strat.was : undefined);
/** The area they know best: their old job's, or for someone hired from outside, the one of their career before. */
export function homeArea(s: GameState, p: Person): AdvisorArea {
  const was = oldJob(s, p);
  if (was) return AREA_OF[roleOf(was.role).d] ?? "services";
  return ADVISOR_AREAS[Math.floor(Math.abs(hashGauss(p.id)) * 1000) % ADVISOR_AREAS.length];
}
/** How well they know the company, 0–1. */
export const knows = (s: GameState, p: Person) => (oldJob(s, p) ? 1 : clamp((s.day - p.hired) / LEARN_DAYS, 0, 1));
/** Their judgement in an area today: business and operations skill, less while new, more where they come from. */
export const strategySkill = (s: GameState, p: Person, area: AdvisorArea) =>
  ceoSkill(p) - OUTSIDER * (1 - knows(s, p)) + (homeArea(s, p) === area ? HOME_AREA : 0);
/** Areas where they would miss most problems of ordinary difficulty. */
export const weakAreas = (s: GameState, p: Person) => ADVISOR_AREAS.filter((a) => strategySkill(s, p, a) < MEDIUM);

const spots = (key: string, skill: number, f: AdvisorFinding) => hashGauss(`${key}:${f.id}`) <= normInv(seeChance(skill, hardness(f)));

/** The last review you bought, while it is still good. */
export const review = (s: GameState) => {
  const v = s.strat?.review;
  return v && s.day - v.day < REVIEW_DAYS ? v : undefined;
};
/** The report as it reaches you. An open advisor goal keeps the problems it already works on. */
export function seenReport(s: GameState, r: AdvisorReport = advisorReport(s), own?: Okr): AdvisorReport {
  const who = strategist(s),
    d = dateOf(s),
    key = who ? `${d.getFullYear()}:${Math.floor(d.getMonth() / 3)}:${who.id}` : "",
    bought = new Set(review(s)?.ids);
  const seen = r.findings.filter(
    (f) => isPlain(f.id) || bought.has(f.id) || (who && spots(key, strategySkill(s, who, f.area), f)) || (own && goalSolves(own, f.id, r)),
  );
  const ids = new Set(seen.map((f) => f.id));
  return { ...r, findings: seen, actions: r.actions.filter((a) => ids.has(a.solves)) };
}

// ---------- three ways to get advice ----------
export interface ReviewKind {
  id: string;
  /** level their time is billed at, and their skill */
  lvl: number;
  skill: number;
}
/** Who sells a review, the cheapest first. */
export const REVIEWS: ReviewKind[] = [
  { id: "solo", lvl: 1, skill: 40 },
  { id: "firm", lvl: 3, skill: 65 },
  { id: "top", lvl: 5, skill: 85 },
];
/** Working days a review takes: more people, more to look at. */
export const reviewDays = (s: GameState) => Math.min(20, 3 + Math.floor(s.people.length / 10));
/** Three times what the consultant earns in those days: a third for pay, a third for costs, a third for profit
 * (the rule of three of professional firms, Maister 1993), over 21 working days a month. */
export const reviewFee = (s: GameState, k: ReviewKind) =>
  Math.round(((marketRole(s, { cc: s.company?.cc ?? hqCountry(s) }, "cso", k.lvl) * 3) / 21) * reviewDays(s));
/** Who can be promoted to strategist: leaders, from Manager up, other than the CEO. */
export const canLeadStrategy = (p: Person) =>
  !p.founder && p.track === "mgr" && p.level >= 4 && !p.notice && !["ceo", "cso"].includes(p.role);
/** What they are paid in the new job: the market for a CSO, never less than now. */
export const csoPay = (s: GameState, p: Person) => Math.max(p.salary, marketRole(s, { cc: p.cc }, "cso", TOP_MGR, s.day, false, true));
