// People functions that serve the whole company: recruiters/HR, and the accountant's property desk.
import type { GameState, Office, OfficeListing, Person } from "./types";
import type { Action } from "./actions";
import { quitHazard, localMarket, perfOf, promoCase, canPromote } from "./people";
import { dateOf, feed } from "./core";
import { feedMsg } from "../i18n/messages";
import { tr } from "../i18n/core";
import { roleOf } from "./data/people";
import { clamp } from "./models";
import { isCLevel, outputBoost } from "./exec";

/** Skill index of a back-office person, 0–1: people skills (sales column) and organisation (ops column). */
export const officeSkill = (p: Person) => (0.7 * p.sk[3] + 0.3 * p.sk[2]) / 100;
const working = (s: GameState, p: Person) => !p.notice || p.notice > s.day;
/** Capacity of a department in "good full-timers": skill and morale scale each person. */
export function deptCap(s: GameState, d: "people" | "finance" | "legal") {
  let cap = 0,
    best = 0,
    who = "";
  for (const p of s.people) {
    if (roleOf(p.role).d !== d || !working(s, p)) continue;
    const q = officeSkill(p);
    cap += (0.3 + 0.7 * q) * Math.min(1.15, p.morale / 75) * outputBoost(s, p);
    if (q > best) {
      best = q;
      who = p.name.split(" ")[0];
    }
  }
  return { cap, best, who };
}

/** HR capacity not counting someone (a recruiter doesn't run their own exit interview). */
export function deptCapWithout(s: GameState, x: Person) {
  return deptCap({ ...s, people: s.people.filter((p) => p !== x) }, "people");
}
/** [M91] Recruiting coverage, 0–1: a recruiter runs about a dozen open roles at a time (SHRM/Bersin talent-acquisition benchmarks). */
export function recruitCov(s: GameState) {
  const open = s.jobs.length;
  if (!open) return 0;
  return clamp((deptCap(s, "people").cap * 12) / open, 0, 1);
}
export interface RecruitingAdvice {
  open: number;
  openings: number;
  recruiters: number;
  coverage: number;
  short: boolean;
}
/** [#301] Recruiting capacity advice: warn when 4+ positions are open and coverage is under 85% or there is at most
 * one non-executive recruiter carrying them. One recruiter runs about a dozen roles at a time (SHRM/Bersin). */
export function recruitingAdvice(s: GameState): RecruitingAdvice {
  const open = s.jobs.length,
    openings = s.jobs.reduce((a, j) => a + (j.count ?? 1), 0),
    recruiters = s.people.filter(
      (p) => roleOf(p.role).d === "people" && !p.founder && !isCLevel(p) && (!p.notice || p.notice > s.day),
    ).length,
    coverage = recruitCov(s);
  return { open, openings, recruiters, coverage, short: openings >= 4 && (coverage < 0.85 || recruiters <= 1) };
}
/** [M91] People-ops coverage, 0–1: about one HR person per 60 staff (BNA HR ratio ≈ 1.4–1.7 per 100). */
export function hrCov(s: GameState) {
  const n = s.people.filter((p) => !p.founder).length;
  if (!n) return 0;
  return clamp((deptCap(s, "people").cap * 60) / n, 0, 1);
}
/** Quit hazard multiplier from onboarding, stay interviews and fair process (Bauer 2010: structured onboarding cuts early turnover). */
export const hrRetention = (s: GameState) => 1 - 0.2 * hrCov(s);
/** Applicant-rate multiplier from sourcing (a recruiter searches instead of waiting for applications). */
export const hrSourcing = (s: GameState) => 1 + 0.8 * recruitCov(s);
/** [M91] Chance a recruiter pre-screens: of two candidates you meet the stronger one (selection utility, Brogden 1949; Schmidt & Hunter 1998). */
export const hrScreen = (s: GameState) => 0.6 * recruitCov(s);

/** [M92] Property desk: how sure your best accountant is about a price. Appraisal error ≈ ±10–15% (Crosby, Lavers & Murdoch 1998); skill narrows it. */
export const valuationSd = (best: number) => 0.04 + 0.14 * (1 - best);
/** Deterministic per-office noise so the advice doesn't flicker day to day. */
const hashN = (id: string) => {
  let h = 2166136261;
  for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return ((h >>> 0) / 4294967296) * 2 - 1;
};
/**
 * [M92] The rent your accountant suggests asking: the ask that maximises expected income per year,
 *   income(a) = a · L / (L + W(a)/52), with L ≈ 5 years of lease and W(a) the weeks to find a tenant [M90].
 * A weaker accountant misjudges it by up to ±(valuation error).
 */
export function suggestAsk(s: GameState, o: Office, mk: number, waitWeeks: (a: number) => number) {
  const { best, who, cap } = deptCap(s, "finance");
  if (!cap) return null;
  let top = mk,
    val = -1;
  for (let f = 0.8; f <= 1.35; f += 0.01) {
    const a = mk * f,
      w = waitWeeks(a),
      v = (a * 5) / (5 + w / 52);
    if (v > val) {
      val = v;
      top = a;
    }
  }
  const ask = Math.round((top * (1 + hashN(o.id) * valuationSd(best) * 0.6)) / 50) * 50;
  return { ask, who };
}

/** [M92] An off-market deal: forced and estate sales go below market (Campbell, Giglio & Pathak 2011). The accountant sees it through their own error. */
export function dealFind(
  s: GameState,
  r: {
    next: () => number;
    gauss: (m: number, sd: number) => number;
    range: (a: number, b: number) => number;
    chance: (p: number) => boolean;
  },
) {
  const { cap, best, who } = deptCap(s, "finance");
  if (!cap || !s.company || s.company.form === "sole" || !r.chance(Math.min(0.45, 0.1 * cap))) return null;
  const disc = r.range(-0.08, 0.3),
    est = disc + r.gauss(0, valuationSd(best));
  return est >= 0.08 ? { disc, est: clamp(est, 0.08, 0.45), who } : null;
}
export type Deal = NonNullable<OfficeListing["deal"]>;

/** [M120] Who runs a handed-over job: it stays with its recruiter while they work here; a new one goes to the
 * least-loaded recruiter (open briefs ÷ their capacity; join-shortest-queue, Winston 1977), skill breaking ties.
 * A recruiter runs about a dozen roles at a time. */
export function recruiterFor(s: GameState, j: { rec?: string; id?: string }): Person | null {
  const recs = s.people.filter((p) => roleOf(p.role).d === "people" && working(s, p));
  if (!recs.length) return null;
  const cur = recs.find((p) => p.id === j.rec);
  if (cur) return cur;
  const load = (p: Person) => s.jobs.filter((x) => x.brief && x.rec === p.id && x !== j).length / ((0.3 + 0.7 * officeSkill(p)) * 12);
  const pick = recs.sort((a, b) => load(a) - load(b) || officeSkill(b) - officeSkill(a))[0];
  if (j.id) j.rec = pick.id;
  return pick;
}

/** [M120] The Head of People's retention report: who may leave in the next 12 months and why, with what would help.
 * Risk = 1 − (1 − monthly quit hazard)^12; the hazard rises with low morale (exponential), pay under 90% of market,
 * a promotion waited for over 60 days, a refused promotion, and the first two years after an acquisition (see quitHazard).
 * Replacing someone costs about half a year's pay (SHRM; Boushey & Glynn 2012: ~21% of salary for most roles, more for senior). */
export interface CareItem {
  p: Person;
  risk: number;
  why: string[];
  fixes: { l: string; act?: Action; open?: boolean }[];
}
export function peopleCare(s: GameState): { by: Person | null; items: CareItem[]; leavers: number; cost: number; morale: number } {
  const staff = s.people.filter((p) => !p.founder);
  const retention = hrRetention(s),
    riskCache = new Map<string, number>(),
    riskOf = (p: Person) => {
      let r = riskCache.get(p.id);
      if (r === undefined) {
        r = 1 - Math.pow(1 - quitHazard(s, p, retention), 12);
        riskCache.set(p.id, r);
      }
      return r;
    };
  const by =
    s.people.filter((p) => roleOf(p.role).d === "people" && p.track === "mgr").sort((a, b) => b.level - a.level)[0] ??
    s.people.filter((p) => roleOf(p.role).d === "people").sort((a, b) => b.level - a.level)[0] ??
    null;
  const items: CareItem[] = [];
  for (const p of staff) {
    const risk = riskOf(p),
      overdue = p.readySince != null && s.day - p.readySince > 60;
    if (risk < 0.2 && p.morale >= 55 && !overdue) continue;
    const why: string[] = [],
      fixes: CareItem["fixes"] = [],
      pay = p.salary / localMarket(s, p);
    if (pay < 0.9) {
      const pct = Math.min(50, Math.ceil((1 / pay - 1) * 100) + 1);
      why.push(tr("paid {{v0}}% under market", { v0: Math.round((1 - pay) * 100) }));
      fixes.push({ l: tr("Raise {{v0}}% to market", { v0: pct }), act: { t: "raise", id: p.id, pct } as never });
    }
    if (p.readySince != null && s.day - p.readySince > 60) {
      why.push(tr("ready for promotion for {{v0}} days", { v0: s.day - p.readySince }));
      fixes.push({ l: "Promote", act: { t: "promote", id: p.id } as never });
    }
    if (p.refused && s.day - p.refused < 180) why.push(tr("you turned down their promotion"));
    if (p.acquired != null && s.day - p.acquired < 730) why.push(tr("joined through an acquisition (they leave twice as often at first)"));
    if (p.fatigue > 60) why.push(`exhausted (fatigue ${Math.round(p.fatigue)})`);
    if ((p.mode ?? "onsite") === "onsite" && p.morale < 60) {
      why.push(tr("works on-site every day"));
      fixes.push({ l: tr("Offer hybrid"), act: { t: "workMode", id: p.id, mode: "hybrid" } as never });
    }
    if (p.morale < 55) why.unshift(tr("low morale ({{v0}})", { v0: Math.round(p.morale) }));
    if (p.morale < 55 && fixes.length === 0) fixes.push({ l: "Perks", act: undefined, open: false, go: true } as never);
    fixes.push({ l: tr("Open their card"), open: true });
    items.push({ p, risk, why, fixes });
  }
  items.sort((a, b) => b.risk - a.risk);
  const leavers = staff.reduce((a, p) => a + riskOf(p), 0);
  const cost = items.reduce((a, x) => a + x.risk * x.p.salary * 6, 0);
  return { by, items, leavers, cost, morale: staff.reduce((a, p) => a + p.morale, 0) / Math.max(1, staff.length) };
}

/** [M120] Top performers: output percentile against peers in the same department (z-score of work done per day,
 * normal CDF; see perfOf). Listed from the 80th percentile. Flags what would lose them: pay under market (top
 * performers get the most outside offers), an overdue promotion, quit risk; with the matching one-click fix. */
export interface StarItem {
  p: Person;
  pct: number;
  peers: number;
  pay: number;
  risk: number;
  promo: boolean;
  why: string;
  flags: string[];
  fixes: { l: string; act: Action }[];
}
export function topPerformers(s: GameState, min = 0.8): StarItem[] {
  const out: StarItem[] = [],
    retention = hrRetention(s);
  for (const p of s.people) {
    if (p.founder) continue;
    const pf = perfOf(s, p);
    if (!pf || pf.pct < min) continue;
    const pay = p.salary / localMarket(s, p),
      risk = 1 - Math.pow(1 - quitHazard(s, p, retention), 12),
      promo = canPromote(s, p);
    const flags: string[] = [],
      fixes: StarItem["fixes"] = [];
    if (pay < 1) {
      flags.push(tr("paid {{v0}}% under market", { v0: Math.round((1 - pay) * 100) }));
      fixes.push({
        l: tr("Raise to market +5% ({{v0}}%)", { v0: Math.min(50, Math.ceil((1.05 / pay - 1) * 100)) }),
        act: { t: "raise", id: p.id, pct: Math.min(50, Math.ceil((1.05 / pay - 1) * 100)) } as never,
      });
    }
    if (promo) {
      flags.push(
        p.readySince != null ? tr("ready for promotion for {{v0}} days", { v0: s.day - p.readySince }) : tr("ready for promotion"),
      );
      fixes.push({ l: "Promote", act: { t: "promote", id: p.id } as never });
    }
    if (risk >= 0.2) flags.push(tr("{{v0}}% risk of leaving this year", { v0: Math.round(risk * 100) }));
    out.push({ p, pct: pf.pct, peers: pf.peers, pay, risk, promo, why: promoCase(s, p), flags, fixes });
  }
  return out.sort((a, b) => b.pct - a.pct);
}

// [#257] Monthly People Ops retention digest: on the 1st, HR (or a manager when there is no HR) mails the
// employees with elevated quit risk, why, and where to act. Uses the same quitHazard/peopleCare model as the
// retention report; once per calendar month, stored in optional peopleOpsMonth so old saves load cleanly.
type OpsItem = { p: Person; risk: number; why: string[]; fixes: string[] };
export interface PeopleOpsDigest {
  month: string;
  by: Person | null;
  items: OpsItem[];
}
const monthKey = (s: GameState) => {
  const d = dateOf(s);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};
/** Who sends the digest: HR/People Ops when there is one; otherwise the most senior manager. */
export function peopleOpsSender(s: GameState): Person | null {
  const care = peopleCare(s);
  if (care.by) return care.by;
  const mgr = s.people.filter((p) => !p.founder && p.track === "mgr").sort((a, b) => b.level - a.level || (b.lead ?? 0) - (a.lead ?? 0))[0];
  return mgr ?? s.people.find((p) => p.founder) ?? null;
}
function reasonLabel(w: string): string {
  let m: RegExpMatchArray | null;
  if ((m = w.match(/^low morale \((\d+)\)$/))) return tr("Low morale ({{v0}})", { v0: m[1] });
  if ((m = w.match(/^paid (\d+)% under market$/))) return tr("paid {{v0}}% under market", { v0: m[1] });
  if ((m = w.match(/^ready for promotion for (\d+) days$/))) return tr("ready for promotion for {{v0}} days", { v0: m[1] });
  if (/^you turned down their promotion$/.test(w)) return tr("you turned down their promotion");
  if (/joined through an acquisition/.test(w)) return tr("joined through an acquisition");
  if ((m = w.match(/^exhausted \(fatigue (\d+)\)$/))) return tr("exhausted (fatigue {{v0}})", { v0: m[1] });
  if (/^works on-site every day$/.test(w)) return tr("works on-site every day");
  return w;
}
export function peopleOpsDigest(s: GameState): PeopleOpsDigest {
  const care = peopleCare(s);
  return {
    month: monthKey(s),
    by: peopleOpsSender(s),
    items: care.items
      .filter((x) => x.risk >= 0.3)
      .slice(0, 12)
      .map((x) => ({ p: x.p, risk: x.risk, why: x.why, fixes: x.fixes.map((f) => f.l) })),
  };
}
/** First of the month: one People Ops retention mail per month, only when someone has elevated risk (>=30%/yr). */
export function peopleOpsTick(s: GameState) {
  if (!s.company || dateOf(s).getDate() !== 1) return;
  const month = monthKey(s);
  if (s.peopleOpsMonth === month) return;
  s.peopleOpsMonth = month;
  const d = peopleOpsDigest(s);
  if (!d.items.length) return;
  const by = d.by;
  const lines = d.items
    .map((x) =>
      tr("{{name}} ({{role}}): {{pct}}% risk — {{reasons}}{{fixes}}", {
        name: x.p.name,
        role: x.p.role,
        pct: Math.round(x.risk * 100),
        reasons: x.why.map(reasonLabel).join("; "),
        fixes: x.fixes.length ? tr(". Help: {{list}}", { list: x.fixes.slice(0, 2).join("; ") }) : "",
      }),
    )
    .join("\n");
  const high = d.items.some((x) => x.risk >= 0.5);
  feed(
    s,
    high ? "bad" : "",
    feedMsg("Monthly People Ops warning: {{n}} at risk of leaving", { n: d.items.length }),
    feedMsg(
      "{{lines}}\n\nOpen Team → People care to see everyone and use the retention tools: raises, promotions, hybrid work, perks and their cards.",
      { lines },
    ),
    undefined,
    by ? feedMsg("{{name}} · People Ops", { name: by.name }) : feedMsg("People Ops"),
  );
}
