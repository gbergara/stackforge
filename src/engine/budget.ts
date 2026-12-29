import { EASY_MONTHS, runway } from "./runway";
import { feedMsg, listMsg, renderMessage, type FeedMessage } from "../i18n/messages";
import { teamMsg } from "./teamNames";
import { kept, tr } from "../i18n/core";
import { isCLevel } from "./exec";
import { suggestedBudget } from "./payreview";
import { backOfficeLead } from "./leadership";
// [M93] Department budgets: your accountant drafts a monthly budget per line, then tracks actual spend against it
// (variance analysis, Horngren et al.); the draft starts from the current run rate (incremental budgeting, Wildavsky 1964).
import type { Books, GameState } from "./types";
import { dateOf, feed, fmt$ } from "./core";
import { employerSS, hostingNow, hqCountry, rentNow } from "./ledger";
import { roleOf } from "./data/people";
import { kitFor, pcSpeed, perksMonthly } from "./gear";
import { deptCap, valuationSd } from "./hr";
import { financeTier } from "./forecast";
import { ssRate } from "./data/countries";
import { FEATURES } from "./features";
import { columnTeamPayroll, workforceMappingFor, workforceTeamPayroll } from "./workforceCutover";
import type { WorkforceMapping } from "./workforceAdapter";

export type Budget = NonNullable<GameState["budget"]>;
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
const dotted = (all: FeedMessage[]) => all.reduce((a, b) => feedMsg("{{a}} · {{b}}", { a, b }));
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
/** Close a year: keep its budget beside what was really spent (monthly average per line). */
export function archiveBudget(s: GameState, y: number) {
  const b = s.budget;
  if (!b || b.y !== y || (s.budgetHist ?? []).some((h) => h.y === y)) return;
  const ms = s.monthly.filter((m) => m.label.endsWith(" " + y)),
    actual: Record<string, number> = {};
  for (const m of ms) for (const [k, v] of Object.entries(actualOf(s, m.books))) actual[k] = (actual[k] ?? 0) + v / Math.max(1, ms.length);
  s.budgetHist = [...(s.budgetHist ?? []), { y, lines: { ...b.lines }, actual, months: ms.length, by: b.by, method: b.method }].slice(-20);
}
export const budgetTotal = (b: { lines: Record<string, number> }) => Object.values(b.lines).reduce((a, v) => a + v, 0);
/** This year's budget, if you set one. */
export const budgetNow = (s: GameState) => (s.budget && s.budget.y === dateOf(s).getFullYear() ? s.budget : null);
/** Monthly headroom on a team's salary line: its budget minus today's payroll. Infinity when there's no budget. */
function referenceTeamPayroll(s: GameState, team: string) {
  const t = s.teams.find((x) => x.id === team);
  return s.people.filter((p) => t?.members.includes(p.id)).reduce((a, p) => a + p.salary * (p.founder ? 1 : 1 + employerSS(s, p)), 0);
}
function teamPayrollWith(s: GameState, team: string, mapping: WorkforceMapping | null) {
  return mapping ? workforceTeamPayroll(s, mapping, team) : referenceTeamPayroll(s, team);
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
/** [M120] Record a budget change (kept for the year, newest last). */
export function logBudget(s: GameState, k: string, from: number, to: number, by: string, why: string) {
  const b = s.budget;
  if (!b || Math.round(from) === Math.round(to)) return;
  b.log = [...(b.log ?? []), { day: s.day, k, from: Math.round(from), to: Math.round(to), by, why }].slice(-200);
}
export function setBudget(s: GameState, lines: Record<string, number>, by?: string, why?: string): string {
  const clean: Record<string, number> = {};
  for (const [k, v] of Object.entries(lines)) if (Number.isFinite(v) && v >= 0) clean[k] = Math.round(v);
  const y = dateOf(s).getFullYear(),
    prev = budgetNow(s),
    was = prev ? budgetTotal(prev) : 0;
  s.budget = { y, lines: clean, by, day: s.day, method: by ? budgetMethod(s).l : "set by you", log: prev?.y === y ? prev.log : [] };
  logBudget(s, "*", was, budgetTotal(s.budget), by ?? "You", why ?? (prev ? "Re-planned the whole budget" : `Adopted the ${y} budget`));
  return tr("Budget set: {{v0}} a month.", { v0: fmt$(budgetTotal(s.budget)) });
}
export function setBudgetLine(s: GameState, k: string, v: number, by = "You", why = "Edited by hand"): string {
  const b = budgetNow(s);
  if (!b || !(v >= 0)) return "";
  const from = b.lines[k] ?? 0;
  b.lines[k] = Math.round(v);
  logBudget(s, k, from, v, by, why);
  return "";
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
/** [M120] Delegated monthly re-forecast (rolling forecast: Hope & Fraser 2003, Beyond Budgeting). After each close the
 * finance lead: raises a team's salary line to payroll + its open posts (with employer social security); raises any
 * other line running more than 10% (and €300) over to last month × 1.05; releases lines that spent under 60% three
 * months running down to their highest month × 1.1. Raises only while 12 months of runway survive them (or you're
 * profitable after them). Every change is logged with the reason. */
export function reviseBudget(s: GameState) {
  const b = budgetNow(s),
    fl = financeLead(s);
  if (!s.delegate.budget || !b || !fl) return [];
  const mk = s.monthly.length;
  if (b.rev === mk) return [];
  b.rev = mk;
  const mapping = FEATURES.workforceCutover ? workforceMappingFor(s) : null,
    who = fl.name,
    f = fl.name.split(" ")[0],
    ms = s.monthly
      .filter((m) => m.label.endsWith(" " + b.y))
      .slice(-3)
      .map((m) => actualOf(s, m.books)),
    last = ms[ms.length - 1];
  const want: { k: string; to: number; why: string }[] = [];
  for (const t of s.teams) {
    const k = "team:" + t.id,
      cur = b.lines[k];
    if (cur == null) continue;
    const posts = s.jobs.filter((j) => j.team === t.id),
      postsCost = posts.reduce((a, j) => a + j.sal * (j.count ?? 1) * (1 + employerSS(s, { office: j.office, mode: j.remote })), 0);
    const payroll = teamPayrollWith(s, t.id, mapping),
      need = Math.ceil((payroll + postsCost) / 50) * 50;
    const n = posts.reduce((a, j) => a + (j.count ?? 1), 0);
    if (need > cur)
      want.push({
        k,
        to: need,
        why: `payroll ${fmt$(payroll)}${n === 1 ? " + 1 open post" : n ? ` + ${n} open posts` : ""} no longer fits`,
      });
  }
  if (last)
    for (const [k, v] of Object.entries(b.lines)) {
      if (k.startsWith("team:") || want.some((w) => w.k === k)) continue;
      const a = last[k] ?? 0;
      if (a > v * 1.1 && a - v > 300)
        want.push({
          k,
          to: Math.ceil((a * 1.05) / 50) * 50,
          why: `spent ${fmt$(a)} last month, ${Math.round((a / Math.max(1, v) - 1) * 100)}% over`,
        });
      else if (ms.length >= 3 && v > 500 && ms.every((m) => (m[k] ?? 0) < v * 0.6))
        want.push({
          k,
          to: Math.ceil((Math.max(...ms.map((m) => m[k] ?? 0)) * 1.1) / 50) * 50,
          why: kept("under 60% spent three months running: released"),
        });
    }
  const up = want.filter((w) => w.to > (b.lines[w.k] ?? 0)).reduce((a, w) => a + w.to - (b.lines[w.k] ?? 0), 0);
  const ok = runway(s, up) >= EASY_MONTHS;
  const done: FeedMessage[] = [],
    held: FeedMessage[] = [];
  for (const w of want) {
    const from = b.lines[w.k] ?? 0;
    if (w.to > from && !ok) {
      held.push(feedMsg("{{line}} (+{{v}})", { line: lineMsg(s, w.k), v: fmt$(w.to - from) }));
      continue;
    }
    setBudgetLine(s, w.k, w.to, who, w.why);
    done.push(feedMsg("{{line}} {{a}} → {{b}}", { line: lineMsg(s, w.k), a: fmt$(from), b: fmt$(w.to) }));
  }
  if (done.length)
    feed(
      s,
      "",
      feedMsg("{{f}} revised the budget", { f }),
      feedMsg("{{v0}}{{v1}}. Each change and its reason is in Finance → Budget. You delegated the budget.", {
        v0: dotted(done.slice(0, 5)),
        v1: done.length > 5 ? feedMsg(" · and {{v0}} more", { v0: done.length - 5 }) : "",
      }),
    );
  if (held.length)
    feed(
      s,
      "bad",
      feedMsg("{{f}} held back budget increases", { f }),
      feedMsg("{{v0}}: raising them would leave less than 12 months of runway. Raise them yourself in Finance → Budget if you want to.", {
        v0: listMsg(held.slice(0, 4)),
      }),
    );
  return done;
}

/** Early January the accountant drafts the year; after each month closes they flag lines more than 10% over. */
export function budgetTick(s: GameState, monthClosed: boolean) {
  const d = dateOf(s),
    y = d.getFullYear();
  if (!s.company || s.company.form === "sole") return;
  if (d.getMonth() === 0 && d.getDate() === 5 && !budgetNow(s)) {
    const p = proposeBudget(s),
      fl = s.delegate.budget ? financeLead(s) : null;
    if (p && fl) {
      setBudget(s, p.lines, p.who);
      feed(
        s,
        "",
        feedMsg("{{v0}} set the {{y}} budget", { v0: fl.name.split(" ")[0], y }),
        feedMsg("{{v0}} a month across {{length}} lines. You delegated the budget to the Finance team. Finance → Budget to change it.", {
          v0: fmt$(budgetTotal(p)),
          length: Object.keys(p.lines).length,
        }),
      );
    } else if (p)
      feed(
        s,
        "decision",
        feedMsg("{{who}} drafted the {{y}} budget", { who: p.who, y }),
        feedMsg(
          "{{v0}} a month across {{length}} lines (method: {{method}}), from today's run rate{{v3}}. Finance → Budget to adjust it.",
          {
            v0: fmt$(budgetTotal(p)),
            length: Object.keys(p.lines).length,
            method: p.method,
            v3: p.tier >= 2 ? feedMsg(" plus the hires you're recruiting") : "",
          },
        ),
        [
          { label: feedMsg("Adopt it"), action: { t: "setBudget", lines: p.lines, by: p.who } },
          { label: feedMsg("Not now"), action: { t: "noop" } },
        ],
      );
  }
  const last = s.monthly[s.monthly.length - 1];
  // December closes on 1 January: check it against last year's budget, then file that year away
  const b = last && s.budget && last.label.endsWith(" " + s.budget.y) ? s.budget : null;
  if (!monthClosed || !b || !last) return;
  if (last.label.startsWith("Dec")) archiveBudget(s, b.y);
  if (!last.label.startsWith("Dec")) reviseBudget(s); // [M120]
  const { cap, who } = deptCap(s, "finance");
  if (!cap) return;
  const act = actualOf(s, last.books),
    over: FeedMessage[] = [];
  for (const [k, v] of Object.entries(b.lines)) {
    const a = act[k] ?? 0;
    if (a > v * 1.1 && a - v > 300)
      over.push(
        v
          ? feedMsg("{{line}} {{a}} vs {{b}} (+{{n}}%)", { line: lineMsg(s, k), a: fmt$(a), b: fmt$(v), n: Math.round((a / v - 1) * 100) })
          : feedMsg("{{line}} {{a}} vs {{b}} (new)", { line: lineMsg(s, k), a: fmt$(a), b: fmt$(v) }),
      );
  }
  if (over.length)
    feed(
      s,
      "bad",
      feedMsg("{{who}}: over budget in {{label}}", { who, label: last.label }),
      over.length > 4
        ? feedMsg("{{items}} · and {{more}} more. Finance → Budget.", { items: dotted(over.slice(0, 4)), more: over.length - 4 })
        : feedMsg("{{items}}. Finance → Budget.", { items: dotted(over) }),
    );
}
