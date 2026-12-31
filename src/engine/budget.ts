import { feedMsg, renderMessage, type FeedMessage } from "../i18n/messages";
import { teamMsg } from "./teamNames";
import { tr } from "../i18n/core";
import { isCLevel } from "./exec";
import { suggestedBudget } from "./payreview";
import { backOfficeLead } from "./leadership";
// [M93] Department budgets: your accountant drafts a monthly budget per line, then tracks actual spend against it
// (variance analysis, Horngren et al.); the draft starts from the current run rate (incremental budgeting, Wildavsky 1964).
import type { Books, GameState } from "./types";
import { dateOf } from "./core";
import { employerSS, hostingNow, hqCountry, rentNow } from "./ledger";
import { roleOf } from "./data/people";
import { kitFor, pcSpeed, perksMonthly } from "./gear";
import { deptCap, valuationSd } from "./hr";
import { financeTier } from "./forecast";
import { ssRate } from "./data/countries";
import { FEATURES } from "./features";
import { columnTeamPayroll, workforceTeamPayroll } from "./workforceCutover";
import type { WorkforceMapping } from "./workforceAdapter";
const FIXED = ["Recruiting", "Office", "Equipment", "Infrastructure", "Training", "Legal & admin", "Finance", "Other"] as const;
/** Purchases (capex) that a budget covers: machines and desks, office perks, renovations. Not deposits or buying property. */
const CAPEX_LINE: Record<string, string> = {
  "Office|Equipment": "Equipment",
  "Office|Perks": "Equipment",
  "Office|Renovation": "Equipment",
};
/** Lines in display order: one per team (its salaries and employer social security), then company-wide costs. */
export function budgetLines(s: GameState): string[] {
  const out = s.teams.map((t) => "team:" + t.id);
  if (s.people.some((p) => isCLevel(p))) out.push("leadership");
  if (s.people.some((p) => !p.founder && !isCLevel(p) && !s.teams.some((t) => t.members.includes(p.id)))) out.push("unassigned");
  return [...out, ...FIXED];
}
export function lineMsg(s: GameState, k: string): FeedMessage {
  if (!k.startsWith("team:"))
    return feedMsg(k === "unassigned" ? "No team · salaries" : k === "leadership" ? "Leadership (C-levels) · salaries" : k);
  const t = s.teams.find((t) => "team:" + t.id === k);
  return feedMsg("{{v0}} · salaries", { v0: t ? teamMsg(t) : feedMsg("Old team") });
}
export const lineLabel = (s: GameState, k: string) => renderMessage(lineMsg(s, k));
/** The names of the lines, listed so the language files get them. */
export const lineLabels = () => [tr("No team · salaries"), tr("Leadership (C-levels) · salaries"), tr("Old team"), tr("{{v0}} · salaries")];
/** Which line an expense category belongs to; null for what you don't budget (taxes, your living costs). */
export function lineOfCat(s: GameState, cat: string): string | null {
  const [top, sub] = cat.split("|");
  if (top === "Taxes" || top === "Living costs") return null;
  if (top === "Salaries") {
    if (sub === "Severance") return "Other";
    if (sub === "Unassigned") return "unassigned";
    if (sub === "Leadership") return "leadership";
    const t = s.teams.find((x) => x.name === sub);
    return t ? "team:" + t.id : "Other";
  }
  if (cat === "Office|Depreciation (non-cash)") return null;
  return (FIXED as readonly string[]).includes(top) ? top : "Other";
}
/** Spend per line in a month's books; employer social security is shared over the salary lines by their size. */
export function actualOf(s: GameState, b: Books): Record<string, number> {
  const out: Record<string, number> = {};
  const ss = b.exp["Salaries|Employer social security"] ?? 0;
  for (const [cat, v] of Object.entries(b.exp)) {
    if (cat === "Salaries|Employer social security") continue;
    const k = lineOfCat(s, cat);
    if (k) out[k] = (out[k] ?? 0) + v;
  }
  // employer social security goes to the lines whose people cause it (not founders, not foreign contractors), by today's teams
  const sal = Object.entries(out).filter(([k]) => k.startsWith("team:") || k === "unassigned" || k === "leadership");
  const w: Record<string, number> = {};
  for (const p of s.people) {
    if (p.founder) continue;
    const t = s.teams.find((x) => x.members.includes(p.id)),
      k = t ? "team:" + t.id : isCLevel(p) ? "leadership" : "unassigned";
    w[k] = (w[k] ?? 0) + p.salary * employerSS(s, p);
  }
  const wt = sal.reduce((a, [k]) => a + (w[k] ?? 0), 0),
    tot = sal.reduce((a, [, v]) => a + v, 0);
  if (ss) for (const [k, v] of sal) out[k] += wt ? (ss * (w[k] ?? 0)) / wt : tot ? (ss * v) / tot : 0;
  for (const [cat, v] of Object.entries(b.capexBy ?? {})) {
    const k = CAPEX_LINE[cat];
    if (k) out[k] = (out[k] ?? 0) + v;
  }
  return out;
}
const hashN = (id: string) => {
  let h = 2166136261;
  for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return ((h >>> 0) / 4294967296) * 2 - 1;
};

/**
 * [M93] The draft: salary lines from today's payroll; rent, perks and hosting from what's running; the rest from
 * the last three months. A CFO also books the hires you're recruiting (half the year, at the posted salary).
 * The accountant's own error (±valuation error) shows in every line.
 */
/** [M93] How the accountant forecasts the lines that aren't fixed, by skill (Hyndman & Athanasopoulos, Forecasting: Principles
 * and Practice): a weak one copies last month (naïve method); a competent one averages three months; a strong one or a CFO
 * also books known commitments: kit for the hires being recruited and replacements for machines below 40% of today's speed. */
export function budgetMethod(s: GameState): { k: "naive" | "avg" | "plan"; l: string; sd: number } {
  const { best } = deptCap(s, "finance"),
    tier = financeTier(s),
    sd = valuationSd(best);
  if (tier >= 2 || best >= 0.7)
    return { k: "plan", l: "3-month average plus known commitments (hires' kit, machine replacements, raises)", sd };
  if (best >= 0.45) return { k: "avg", l: "3-month average", sd };
  return { k: "naive", l: "last month copied forward", sd };
}
/** Equipment the company will likely buy in a year: kit for the jobs being recruited, and machines due for replacement. */
export function equipmentPlan(s: GameState): { hires: number; kit: number; old: number; pc: number; total: number } {
  const k = kitFor(s),
    kit = k.pc.price + k.mon.price * (s.kit.monN ?? 1) + k.desk.price + k.chair.price;
  const old = s.people.filter((p) => pcSpeed(s, p.gear.pc) < 0.4).length,
    hires = s.jobs.length;
  return { hires, kit, old, pc: k.pc.price, total: hires * kit + old * k.pc.price };
}
export function proposeBudget(s: GameState): { lines: Record<string, number>; who: string; tier: number; method: string } | null {
  const { cap, best, who } = deptCap(s, "finance"),
    tier = financeTier(s);
  if (!cap) return null;
  const m = budgetMethod(s);
  const lines: Record<string, number> = {},
    y = dateOf(s).getFullYear();
  // [M85] the pay review on 15 January is still to come: book the merit budget it will likely spend
  const merit = s.review?.y === y && s.review.done ? 0 : (suggestedBudget(s) / 100) * 0.85;
  const recent = s.monthly.slice(m.k === "naive" ? -1 : -3),
    avg = (k: string) => (recent.length ? recent.reduce((a, m) => a + (actualOf(s, m.books)[k] ?? 0), 0) / recent.length : 0);
  for (const k of budgetLines(s)) {
    let v: number;
    if (k.startsWith("team:") || k === "unassigned" || k === "leadership") {
      const t = s.teams.find((x) => "team:" + x.id === k);
      const ms = s.people.filter(
        (p) =>
          // [#383] C-levels without a team have their own line
          (t
            ? t.members.includes(p.id)
            : !p.founder && isCLevel(p) === (k === "leadership") && !s.teams.some((x) => x.members.includes(p.id))) &&
          !(p.founder && !s.company),
      );
      v = ms.reduce((a, p) => a + p.salary * (p.founder ? 1 : (1 + employerSS(s, p)) * (1 + merit)), 0);
      if (tier >= 2 && t) v += s.jobs.filter((j) => j.team === t.id).reduce((a, j) => a + j.sal * (1 + ssRate(hqCountry(s), y)) * 0.5, 0);
    } else if (k === "Office") v = rentNow(s) + perksMonthly(s) + Math.max(0, avg("Office") - rentNow(s) - perksMonthly(s));
    else if (k === "Infrastructure") v = Math.max(hostingNow(s), avg(k));
    else if (k === "Recruiting") v = Math.max(avg(k), tier >= 2 ? s.jobs.length * 150 : 0);
    else if (k === "Equipment") v = m.k === "plan" ? Math.max(avg(k) * 0.5, equipmentPlan(s).total / 12) : avg(k);
    else v = avg(k);
    // payroll is known to the euro (rounded up); only the estimated lines carry the accountant's error
    const known = k.startsWith("team:") || k === "unassigned" || k === "leadership" || k === "Office";
    lines[k] = Math.max(0, known ? Math.ceil(v / 50) * 50 : Math.round((v * (1 + hashN(k + y) * valuationSd(best) * 0.5)) / 50) * 50);
  }
  return { lines, who, tier, method: m.l };
}
export const budgetTotal = (b: { lines: Record<string, number> }) => Object.values(b.lines).reduce((a, v) => a + v, 0);
/** This year's budget, if you set one. */
export const budgetNow = (s: GameState) => (s.budget && s.budget.y === dateOf(s).getFullYear() ? s.budget : null);
/** Monthly headroom on a team's salary line: its budget minus today's payroll. Infinity when there's no budget. */
function referenceTeamPayroll(s: GameState, team: string) {
  const t = s.teams.find((x) => x.id === team);
  return s.people.filter((p) => t?.members.includes(p.id)).reduce((a, p) => a + p.salary * (p.founder ? 1 : 1 + employerSS(s, p)), 0);
}
/** A team's monthly payroll today, with employer social security. */
export function teamPayroll(s: GameState, team: string) {
  return FEATURES.workforceCutover ? columnTeamPayroll(s, team) : referenceTeamPayroll(s, team);
}
export function teamHeadroom(s: GameState, team: string, mapping: WorkforceMapping | null = null) {
  const b = budgetNow(s),
    k = "team:" + team;
  if (!b || b.lines[k] == null) return Infinity;
  return b.lines[k] - (mapping ? workforceTeamPayroll(s, mapping, team) : teamPayroll(s, team));
}
/** [M120] Who looks after the budget: the Finance team's lead, else your most senior accountant (or finance C-level). */
export function financeLead(s: GameState) {
  return (
    backOfficeLead(s, "finance") ??
    s.people
      .filter((p) => !p.founder && roleOf(p.role).d === "finance")
      .sort((a, b) => b.level - a.level || (b.lead ?? 0) - (a.lead ?? 0))[0] ??
    null
  );
}
