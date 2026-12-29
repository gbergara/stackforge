// [M100] Exit interviews and the retention report. Every departure is recorded: why they went (their worst morale
// factors when they left, known only if someone in HR held an exit interview), pay against their local market,
// tenure, and where they went. Turnover rate = separations in a year ÷ average headcount (the BLS JOLTS
// definition); "regretted" = they were in the top third of their department's output (perfOf).
import type { GameState, Person } from "./types";
import { feedMsg, type FeedText } from "../i18n/messages";
import { dateOf, feed } from "./core";
import { ROLES, TOP_IC, TOP_MGR, roleOf } from "./data/people";
import { craftOf, titleOf } from "./people";

/** Keep actual departures visible in both the HQ inbox and People mail. */
export function departureNews(s: GameState, p: Person, reason: FeedText, type: "" | "bad" = "bad") {
  feed(
    s,
    type,
    feedMsg("{{name}} has left", { name: p.name }),
    feedMsg("{{role}}. {{reason}}", { role: titleOf(p), reason }),
    undefined,
    feedMsg("People team"),
  );
}

export interface ExitRec {
  d: number;
  id: string;
  name: string;
  role: string;
  level: number;
  days: number;
  kind: "resigned" | "poached" | "let go" | "probation" | "contract ended" | "sold";
  to?: string;
  reasons?: { k: string; v: number }[];
  pay: number;
  morale: number;
  regret?: boolean;
  hr?: string;
  /** for finding a replacement (older records lack them): role id, track, team, work mode, office, main technology, monthly salary, whether replaced */
  rid?: string;
  track?: string;
  team?: string;
  mode?: string;
  office?: string;
  tech?: string;
  salary?: number;
  replaced?: boolean /** their skill in the role (craftOf) */;
  skill?: number;
  /** their record as it was on their last day (career log, pay, skills, technologies), for the former-employee card */
  /** the person as they left, with the name of their team */
  snap?: Person & { team?: string } /** [M107] when you last asked them back; the day they came back */;
  asked?: number;
  back?: number;
  /** [M120] a failed probation: who decided, why, and the numbers they had */ review?: ProbationReview;
}
/** [M120] The evidence behind a probation decision, kept so false positives can be spotted. */
export interface ProbationReview {
  by: string;
  why: string;
  pct?: number;
  peers?: number;
  days: number;
  expected: number;
  work: number;
  roleWork?: number;
  pay: number;
  morale: number;
  skill: number;
}

export function recordExit(
  s: GameState,
  p: Person,
  kind: ExitRec["kind"],
  o: { reasons?: { k: string; v: number }[]; hr?: string; pay: number; regret?: boolean },
) {
  const r: ExitRec = {
    d: s.day,
    id: p.id,
    name: p.name,
    role: roleOf(p.role).l,
    level: p.level,
    days: s.day - p.hired,
    kind,
    to: p.leftFor,
    reasons: o.reasons,
    pay: Math.round(o.pay * 100) / 100,
    morale: Math.round(p.morale),
    regret: o.regret,
    hr: o.hr,
    ...profileOf(s, p),
    replaced: p.replacing,
  };
  r.snap = { ...JSON.parse(JSON.stringify({ ...p, activities: [] })), team: s.teams.find((t) => t.members.includes(p.id))?.name };
  (s.exits ??= []).push(r);
  if (s.exits.length > 300) s.exits.shift();
  // keep full records for the latest 150 leavers (the save stays small)
  const withSnap = s.exits.filter((e) => e.snap);
  if (withSnap.length > 150) delete withSnap[0].snap;
}

/** Turnover per calendar year: separations ÷ average month-end headcount. */
export function turnover(s: GameState) {
  const years = new Map<number, { left: number; quit: number; heads: number[] }>();
  for (const m of s.monthly) {
    const y = +m.label.slice(-4);
    const e = years.get(y) ?? { left: 0, quit: 0, heads: [] };
    e.heads.push(m.heads ?? NaN);
    years.set(y, e);
  }
  for (const x of s.exits ?? []) {
    const y = dateOf(s, x.d).getFullYear();
    const e = years.get(y) ?? { left: 0, quit: 0, heads: [] };
    if (x.kind === "sold") continue; // [#356] went with a company you sold: not turnover
    e.left++;
    if (x.kind === "resigned" || x.kind === "poached") e.quit++;
    years.set(y, e);
  }
  const nowY = dateOf(s).getFullYear(),
    heads = s.people.filter((p) => !p.founder).length;
  return [...years.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([y, e]) => {
      const hs = e.heads.filter((h) => Number.isFinite(h)),
        avg = hs.length ? hs.reduce((a, b) => a + b, 0) / hs.length : heads;
      const share = y === nowY ? Math.max(1 / 12, (dateOf(s).getMonth() + 1) / 12) : 1; // this year so far, annualised
      return { y, left: e.left, quit: e.quit, avg, rate: avg > 0 ? e.left / avg / share : 0 };
    })
    .filter((r) => r.left || r.avg > 0);
}

/** Why people quit: each reason counted once per leaver it was among the top two for. */
export function exitReasons(s: GameState) {
  const quits = (s.exits ?? []).filter((x) => x.kind === "resigned" || x.kind === "poached");
  const told = quits.filter((x) => x.reasons?.length),
    tally = new Map<string, { n: number; v: number }>();
  for (const x of told)
    for (const r of x.reasons!) {
      const t = tally.get(r.k) ?? { n: 0, v: 0 };
      t.n++;
      t.v += r.v;
      tally.set(r.k, t);
    }
  const to = new Map<string, number>();
  for (const x of quits) if (x.to) to.set(x.to, (to.get(x.to) ?? 0) + 1);
  return {
    quits: quits.length,
    told: told.length,
    reasons: [...tally.entries()].map(([k, t]) => ({ k, n: t.n, avg: t.v / t.n })).sort((a, b) => b.n - a.n),
    to: [...to.entries()].sort((a, b) => b[1] - a[1]),
    underpaid: quits.filter((x) => x.pay < 0.9).length,
    regret: quits.filter((x) => x.regret).length,
    tenure: quits.length ? quits.reduce((a, x) => a + x.days, 0) / quits.length : 0,
  };
}

const profileOf = (s: GameState, p: Person) => ({
  rid: p.role,
  track: p.track,
  team: s.teams.find((t) => t.members.includes(p.id))?.id,
  mode: p.mode,
  office: p.office,
  tech: Object.entries(p.tp ?? {}).sort((a, b) => b[1] - a[1])[0]?.[0],
  salary: p.salary,
  skill: Math.round(craftOf(p.role, p.sk, p.care).v),
});
/** [M100] Who to replace, for the Hiring panel: people serving their notice (soonest first; `d` = their last day),
 * then leavers of the last 12 months not yet replaced (newest first; not those let go on probation). */
export function toReplace(s: GameState): (ExitRec & { soon?: boolean })[] {
  const soon = s.people
    .filter((p) => p.notice != null && p.notice >= s.day && !p.replacing && !p.founder)
    .sort((a, b) => a.notice! - b.notice!)
    .map((p) => ({
      d: p.notice!,
      id: p.id,
      name: p.name,
      role: roleOf(p.role).l,
      level: p.level,
      days: s.day - p.hired,
      kind: "resigned" as const,
      pay: 0,
      morale: Math.round(p.morale),
      ...profileOf(s, p),
      soon: true,
    }));
  return [
    ...soon,
    ...(s.exits ?? [])
      .filter((e) => !e.replaced && e.kind !== "probation" && s.day - e.d <= 365)
      .slice()
      .reverse(),
  ];
}
/** Mark a replacement as posted: a leaver's record, or someone still serving their notice. */
export function markReplaced(s: GameState, key: string) {
  const e = (s.exits ?? []).find((x) => `${x.id}@${x.d}` === key);
  if (e) {
    e.replaced = true;
    return;
  }
  const p = s.people.find((x) => `${x.id}@${x.notice}` === key);
  if (p) p.replacing = true;
}
/** The job-form profile to replace someone: same role, level, team, work mode, office and main technology. */
export function replacementOf(e: ExitRec) {
  const rid = e.rid ?? ROLES.find((r) => r.l === e.role)?.id ?? "backend",
    mgr = e.track === "mgr" && e.level >= 3;
  // skill range: about theirs (±10), so the recruiter looks for someone like them
  const sk = e.skill,
    range = sk != null ? { minSk: Math.max(0, sk - 10), maxSk: Math.min(100, sk + 10) } : {};
  return {
    ...range,
    role: rid,
    lvl: Math.max(1, Math.min(e.track === "mgr" ? TOP_MGR : TOP_IC, e.level || 1)),
    mgr,
    team: e.team,
    remote: e.mode ?? "hybrid",
    office: e.office,
    lang: e.tech,
    sal: e.salary,
    who: e.name,
    replaces: `${e.id}@${e.d}`,
  };
}
