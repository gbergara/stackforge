// [#374] The strategic advisor is a person. `advisorReport` works out every problem the company has; this file decides how
// much of it reaches you: what anyone would notice, what your Chief Strategy Officer sees, and what the last review you
// bought found. Seeing a problem is an item of a test: the chance grows with skill and falls with how hard the problem is
// (the one-parameter logistic model, Rasch 1960). Texts and numbers are in docs.ts ("strategist").
import { feedMsg } from "../i18n/messages";
import { tr } from "../i18n/core";
import { ADVISOR_AREAS, advisorReport, type AdvisorArea, type AdvisorFinding, type AdvisorReport } from "./advisor";
import { dateOf, feed, fmt$, touchPeople } from "./core";
import { roleOf, TOP_MGR } from "./data/people";
import { ceoSkill, hashGauss, normInv, seatOf, type Okr } from "./exec";
import { execTaken } from "./hiring";
import { hqCountry, spend } from "./ledger";
import { clamp } from "./models";
import { logCareer, mgrTitle, titleOf } from "./people";
import { goalSolves, problems } from "./planning";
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
export function buyReview(s: GameState, kind: string): string {
  const k = REVIEWS.find((x) => x.id === kind);
  if (!k) return "";
  if (!s.company) return tr("Register a company first (Company screen).");
  const fee = reviewFee(s, k);
  if (s.cash < fee) return tr("You need {{v0}} for this review.", { v0: fmt$(fee) });
  spend(s, "Professional services|Consulting", fee, "Strategy review");
  const found = problems(advisorReport(s)).filter((f) => !isPlain(f.id) && spots(`review:${s.day}:${k.id}`, k.skill, f));
  s.strat = { ...s.strat, review: { day: s.day, kind: k.id, ids: found.map((f) => f.id).sort() } };
  feed(
    s,
    found.length ? "good" : "",
    feedMsg("The strategy review is ready"),
    found.length
      ? feedMsg("Problems found beyond the obvious ones: {{n}}. Read them in Company → Advisor; the report is good for three months.", {
          n: found.length,
        })
      : feedMsg("They found nothing beyond the obvious. A better consultant might see more."),
  );
  return "";
}
/** Who can be promoted to strategist: leaders, from Manager up, other than the CEO. */
export const canLeadStrategy = (p: Person) =>
  !p.founder && p.track === "mgr" && p.level >= 4 && !p.notice && !["ceo", "cso"].includes(p.role);
/** What they are paid in the new job: the market for a CSO, never less than now. */
export const csoPay = (s: GameState, p: Person) => Math.max(p.salary, marketRole(s, { cc: p.cc }, "cso", TOP_MGR, s.day, false, true));
export function appointCso(s: GameState, id: string): string {
  const p = s.people.find((x) => x.id === id);
  if (!p) return "";
  const taken = execTaken(s, "cso");
  if (taken) return taken;
  if (!canLeadStrategy(p)) return tr("Only a manager or above can become CSO.");
  const before = p.salary;
  s.strat = { ...s.strat, was: { id, role: p.role, track: p.track, level: p.level } };
  p.salary = csoPay(s, p);
  p.role = "cso";
  p.level = TOP_MGR;
  p.levelSince = s.day;
  for (const t of s.teams) t.members = t.members.filter((x) => x !== id); // a C-level joins Leadership
  for (const o of s.orgs ?? []) if (o.director === id) o.director = undefined;
  touchPeople(s);
  logCareer(s, p, "promo", "Promoted to CSO", before);
  p.morale = clamp(p.morale + APPOINT_MORALE, 0, 100);
  feed(
    s,
    "good",
    feedMsg("{{name}} is your new CSO", { name: p.name }),
    feedMsg("They know the company from day one, and earn {{v0}} a month. Their old job is empty.", { v0: fmt$(p.salary) }),
  );
  return "";
}
/** Morale from the promotion, and lost when it is undone. */
const APPOINT_MORALE = 12;
export function returnCso(s: GameState): string {
  const p = strategist(s),
    was = p && oldJob(s, p);
  if (!p || !was) return "";
  if (was.track === "mgr" && was.level >= TOP_MGR) {
    const top = mgrTitle(was.role, TOP_MGR),
      who = s.people.find((x) => x !== p && seatOf(x) === top && !x.founder);
    if (who) return tr("You already have a {{top}}: {{name}}.", { top, name: who.name });
  }
  p.role = was.role;
  p.track = was.track;
  p.level = was.level;
  p.levelSince = s.day;
  touchPeople(s);
  logCareer(s, p, "seat", `Back to ${titleOf(p)}`);
  p.morale = clamp(p.morale - APPOINT_MORALE, 0, 100);
  s.strat = { ...s.strat, was: undefined };
  return tr("{{name}} is back in their old job, on the same pay.", { name: p.name });
}
