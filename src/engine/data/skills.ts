// [#183] One stored skill set per person: thirteen skills rated from O*NET (CC BY 4.0).
//
// Each person keeps `skills`, thirteen values 0–100. The older values are kept as views of them, so every system that
// still reads them works unchanged:
//  - five older skills ARE five of the thirteen: care = Customer service, lead = People management, rel = Reliability,
//    sec = Security, db = Databases;
//  - the four families (sk: Code, Design, Ops, Sales) are summaries of the skills read from them ("convertible"):
//      family = Σ skill × importance ÷ Σ importance² / top          (over the family's convertible skills)
//    which gives back exactly the family value a person was converted from, so nobody changes on load.
// Conversion (an old save, a new person): a kept skill copies its older value; a convertible one is
//      skill = family value × importance(role, skill) ÷ top importance among that family's convertible skills
// Until work trains the thirteen directly (step 3), changes to the older values flow into the skills each day (sync).
// Importances: O*NET 30.2 Database (USDOL/ETA), Skills.txt and Knowledge.txt, scale IM (1–5), for the occupation each
// role maps to. Databases has no O*NET descriptor: it is the game's own skill from #131.
import type { Person } from "../types";
import { tr } from "../../i18n/core";

export const SKILL_IDS = ["prog", "test", "design", "ops", "rel", "db", "sec", "sales", "mkt", "serv", "mgmt", "fin", "law"] as const;
export type SkillId = (typeof SKILL_IDS)[number];
export type Skills = Record<SkillId, number>;

type Keep = "care" | "lead" | "rel" | "sec" | "db";
/** name, O*NET descriptor and element id, the family it belongs to (0 Code, 1 Design, 2 Ops, 3 Sales: people and
 *  business), and either the older value it keeps (keep) or that it is read from its family (convertible). */
export const SKILL_DEF: Record<SkillId, { l: string; onet: string; fam: 0 | 1 | 2 | 3; keep?: Keep }> = {
  prog: { l: "Programming", onet: "Programming (skill 2.B.3.e)", fam: 0 },
  test: { l: "Testing", onet: "Quality Control Analysis (skill 2.B.3.m)", fam: 0 },
  design: { l: "Design", onet: "Design (knowledge 2.C.3.c)", fam: 1 },
  ops: { l: "Operations", onet: "Troubleshooting (skill 2.B.3.k)", fam: 2 },
  rel: { l: "Reliability", onet: "Operations Monitoring (skill 2.B.3.g)", fam: 2, keep: "rel" },
  db: { l: "Databases", onet: "the game's own (#131)", fam: 2, keep: "db" },
  sec: { l: "Security", onet: "Public Safety and Security (knowledge 2.C.8.a)", fam: 2, keep: "sec" },
  sales: { l: "Sales", onet: "Persuasion (skill 2.B.1.c)", fam: 3 },
  mkt: { l: "Marketing", onet: "Sales and Marketing (knowledge 2.C.1.d)", fam: 3 },
  serv: { l: "Customer service", onet: "Service Orientation (skill 2.B.1.f)", fam: 3, keep: "care" },
  mgmt: { l: "People management", onet: "Management of Personnel Resources (skill 2.B.5.d)", fam: 3, keep: "lead" },
  fin: { l: "Financial management", onet: "Management of Financial Resources (skill 2.B.5.b)", fam: 3 },
  law: { l: "Legal", onet: "Law and Government (knowledge 2.C.8.b)", fam: 3 },
};
/** The skill names, for the language files (shown through tr()). */
export const skillLabels = () => [
  tr("Programming"),
  tr("Testing"),
  tr("Design"),
  tr("Operations"),
  tr("Reliability"),
  tr("Databases"),
  tr("Security"),
  tr("Sales"),
  tr("Marketing"),
  tr("Customer service"),
  tr("People management"),
  tr("Financial management"),
  tr("Legal"),
];

/** O*NET 30.2 importance (1–5) per occupation, in SKILL_IDS order (db: none, 0). */
const IM: Record<string, number[]> = {
  "15-1252.00": [4.0, 2.75, 2.7, 2.62, 2.75, 0, 2.57, 2.75, 2.19, 2.88, 2.25, 1.75, 1.74], // Software Developers
  "15-1254.00": [4.12, 2.75, 2.96, 2.12, 2.25, 0, 1.96, 2.88, 2.25, 2.88, 2.38, 1.75, 1.79], // Web Developers
  "15-1244.00": [3.62, 3.25, 2.79, 3.75, 3.38, 0, 2.48, 2.75, 1.69, 3.0, 3.0, 2.0, 2.13], // Network and Computer Systems Administrators
  "15-1253.00": [3.62, 3.38, 3.0, 2.88, 3.0, 0, 1.76, 2.5, 1.41, 2.5, 2.12, 1.5, 1.59], // Software QA Analysts and Testers
  "27-1024.00": [2.12, 1.88, 4.7, 1.0, 2.0, 0, 1.7, 3.0, 3.65, 3.0, 2.25, 1.88, 1.8], // Graphic Designers
  "41-4011.00": [2.0, 1.88, 2.16, 1.0, 1.88, 0, 1.66, 4.25, 4.31, 3.75, 2.62, 2.62, 1.93], // Sales Reps, Technical and Scientific Products
  "13-1161.00": [2.12, 1.62, 1.87, 1.0, 1.88, 0, 1.61, 3.12, 4.09, 2.88, 2.75, 1.75, 2.65], // Market Research Analysts and Marketing Specialists
  "43-4051.00": [1.5, 1.12, 1.29, 1.0, 1.75, 0, 2.82, 3.0, 3.45, 4.0, 2.38, 1.38, 1.99], // Customer Service Representatives
  "13-2011.00": [2.0, 1.88, 1.25, 1.0, 1.75, 0, 1.33, 3.0, 1.98, 3.12, 2.75, 2.25, 3.33], // Accountants and Auditors
  "13-1071.00": [1.62, 1.75, 1.22, 1.0, 1.5, 0, 2.19, 2.88, 1.62, 3.38, 2.88, 1.88, 3.3], // Human Resources Specialists
  "23-1011.00": [1.5, 1.0, 1.04, 1.0, 1.38, 0, 2.35, 4.0, 1.91, 3.12, 2.88, 2.0, 4.98], // Lawyers
  "11-1011.00": [1.75, 1.88, 1.91, 1.5, 2.0, 0, 3.88, 4.0, 3.81, 3.12, 4.25, 4.25, 3.48], // Chief Executives
  "11-3021.00": [2.75, 2.75, 2.61, 2.5, 2.88, 0, 1.94, 3.12, 1.92, 2.88, 3.62, 3.0, 2.12], // Computer and Information Systems Managers
  "11-1021.00": [1.5, 2.38, 2.32, 1.75, 2.25, 0, 2.74, 3.62, 2.99, 3.25, 3.75, 3.0, 2.56], // General and Operations Managers
  "15-1212.00": [2.62, 3.0, 2.4, 2.12, 3.0, 0, 3.27, 2.62, 1.51, 2.88, 2.88, 1.75, 2.7], // Information Security Analysts
  "15-1242.00": [3.38, 2.5, 2.8, 2.5, 2.75, 0, 2.55, 2.62, 1.71, 2.88, 2.75, 1.75, 2.44], // Database Administrators
};
/** The occupation each role is rated as (15-1255.00 Web and Digital Interface Designers and 41-3091.00 Sales
 *  Representatives of Services have no ratings in 30.2: graphic designers and technical sales stand in). */
export const ROLE_OCC: Record<string, string> = {
  backend: "15-1252.00",
  mobile: "15-1252.00",
  frontend: "15-1254.00",
  fullstack: "15-1254.00",
  founder: "11-3021.00",
  ops: "15-1244.00",
  sre: "15-1244.00",
  qa: "15-1253.00",
  designer: "27-1024.00",
  sales: "41-4011.00",
  marketer: "13-1161.00",
  support: "43-4051.00",
  accountant: "13-2011.00",
  recruiter: "13-1071.00",
  lawyer: "23-1011.00",
  ceo: "11-1011.00",
  pm: "11-3021.00",
  coo: "11-1021.00",
  cso: "11-1011.00", // O*NET lists the chief strategy officer among chief executives
  security: "15-1212.00",
  dba: "15-1242.00",
};
/** A role's importance of each skill (O*NET 30.2, 1–5). */
const IMC = new Map<string, Skills>();
export const importance = (role: string): Skills => {
  let v = IMC.get(role);
  if (!v) {
    const im = IM[ROLE_OCC[role] ?? "15-1252.00"];
    v = Object.freeze(Object.fromEntries(SKILL_IDS.map((k, i) => [k, im[i]]))) as Skills;
    IMC.set(role, v);
  }
  return v;
};
const CONV = (f: number) => SKILL_IDS.filter((k) => SKILL_DEF[k].fam === f && !SKILL_DEF[k].keep);
const topOf = (im: Skills, f: number) => Math.max(...CONV(f).map((k) => im[k]));

type Src = Pick<Person, "sk"> & Partial<Pick<Person, "role" | "care" | "lead" | "rel" | "sec" | "db" | "skills">>;
/** Thirteen skills from the older values (an old save, a new person, a snapshot of someone who left). */
export function toSkills(p: Src): Skills {
  const im = importance(p.role ?? ""),
    out = {} as Skills;
  for (const k of SKILL_IDS) {
    const d = SKILL_DEF[k];
    out[k] = d.keep ? (p[d.keep] ?? 0) : Math.min(100, (p.sk[d.fam] ?? 0) * (im[k] / topOf(im, d.fam)));
  }
  return out;
}
/** A family's summary of the skills (gives back the family value a person was converted from). */
export function familyOf(sx: Skills, role: string, f: number): number {
  const im = importance(role),
    top = topOf(im, f),
    ks = CONV(f);
  return ks.reduce((a, k) => a + sx[k] * im[k], 0) / ks.reduce((a, k) => a + (im[k] * im[k]) / top, 0);
}
/** A person's skills: the stored ones, or (before the first sync) read from the older values. */
export const skillsOf = (p: Src): Skills => (p.skills as Skills | undefined) ?? toSkills(p);

/** [#375] Scale a family's skills in proportion until its summary equals a value. What a skill at 100 can't take goes to
 *  the others at once (water-filling), so doing it again changes nothing. */
function scaleFamily(sx: Skills, role: string, f: number, want: number) {
  const im = importance(role),
    top = topOf(im, f);
  let free = CONV(f),
    left = want * free.reduce((a, k) => a + (im[k] * im[k]) / top, 0);
  for (;;) {
    const sum = free.reduce((a, k) => a + sx[k] * im[k], 0);
    if (sum <= 0) return;
    const over = free.filter((k) => (sx[k] * left) / sum > 100);
    if (!over.length) {
      for (const k of free) sx[k] = (sx[k] * left) / sum;
      return;
    }
    for (const k of over) {
      sx[k] = 100;
      left -= 100 * im[k];
    }
    free = free.filter((k) => !over.includes(k));
  }
}
/** Keep the thirteen skills and the older values in step. A new person gets their skills; afterwards whatever
 *  changed an older value (practice, training, a test) moves the skills with it: a kept value is copied, and a family's
 *  convertible skills are scaled so the family's summary equals its value again. */
export function syncSkills(p: Person) {
  if (!p.skills) {
    p.skills = toSkills(p);
    return;
  }
  const sx = p.skills as Skills;
  for (const k of SKILL_IDS) {
    const d = SKILL_DEF[k];
    if (d.keep) sx[k] = p[d.keep] ?? sx[k] ?? 0;
    else sx[k] ??= toSkills(p)[k]; // a skill added after this person's skills were stored
  }
  for (let f = 0; f < 4; f++) {
    const want = p.sk[f] ?? 0,
      now = familyOf(sx, p.role, f);
    if (Math.abs(now - want) < 1e-9) continue;
    if (now > 0) {
      if (CONV(f).some((k) => (sx[k] * want) / now > 100)) scaleFamily(sx, p.role, f, want);
      else for (const k of CONV(f)) sx[k] = (sx[k] * want) / now;
    } else {
      const base = toSkills(p);
      for (const k of CONV(f)) sx[k] = base[k];
    }
  }
}

// ── step 3: work uses and trains the named skills ──
/** [#183] Skills each kind of task uses (and trains), weights summing to 1. They keep the four-family weights the game
 *  was balanced with, exactly per family (QA: half code, half ops), pointed at the skill the work really is. */
export const TASK_SK: Record<import("../types").TaskKind, Partial<Skills>> = {
  Design: { design: 1 },
  Backend: { prog: 1 },
  Frontend: { prog: 0.6, design: 0.4 },
  Mobile: { prog: 1 },
  QA: { test: 0.5, ops: 0.5 },
  Ops: { ops: 0.8, prog: 0.2 },
  Bugfix: { prog: 0.7, test: 0.15, ops: 0.15 },
  Refactor: { prog: 1 },
  Run: { ops: 0.9, prog: 0.1 },
};
/** Skills each duty uses and trains, with the same weight per family as before #183 (balance). Strategy's business
 *  share is split as O*NET rates chief executives (people and financial management 4.25 each, persuasion 3.12). */
export const DUTY_SK: Record<string, Partial<Skills>> = {
  sales: { sales: 1 },
  prospecting: { sales: 1 },
  bizdev: { sales: 1 },
  marketing: { mkt: 0.6, design: 0.4 },
  brand: { mkt: 0.6, design: 0.4 },
  strategy: { mgmt: 0.22, fin: 0.22, sales: 0.16, ops: 0.3, design: 0.1 },
  legal: { law: 0.6, ops: 0.4 },
};
/** A weighted skill: Σ wₖ·skillₖ. */
/** A person's skills brought in step with their older values first (anything may have changed those today). */
const fresh = (p: Src): Skills => {
  if ("id" in p && p.skills) syncSkills(p as Person);
  return skillsOf(p);
};
export const skillMix = (p: Src, w: Partial<Skills>) => {
  const sx = fresh(p);
  let v = 0;
  for (const k in w) v += sx[k as SkillId] * (w[k as SkillId] ?? 0);
  return v;
};
/** One skill's value. */
export const sv = (p: Src, k: SkillId) => fresh(p)[k];
/** Practice on named skills: each grows by rate × weight × (100 − skill)/100 (the same exponential approach to mastery
 *  as before, Newell & Rosenbloom 1981). Kept skills write their older value; families become their summaries again.
 *  Returns how much each family moved (for the "where it came from" tallies). */
export function train(p: Person, w: Partial<Skills>, rate: number): [number, number, number, number] {
  syncSkills(p);
  const sx = p.skills as Skills,
    before = [0, 1, 2, 3].map((f) => p.sk[f]);
  const fams = new Set<number>();
  for (const k in w) {
    const id = k as SkillId,
      wt = w[id] ?? 0;
    if (!wt) continue;
    sx[id] = Math.min(100, sx[id] + (rate * wt * (100 - sx[id])) / 100);
    const d = SKILL_DEF[id];
    if (d.keep) (p as unknown as Record<string, number>)[d.keep] = sx[id];
    else fams.add(d.fam);
  }
  // transfer of learning (Thorndike & Woodworth 1901; Singley & Anderson 1989): practice on one skill also improves
  // its neighbours in the family, so the family grows as fast as before, rate × W_f × (100 − family)/100 with W_f
  // the work's weight in that family; the skill practised gets its full gain, the untrained siblings the rest
  const im = importance(p.role);
  for (const f of fams) {
    const W = Object.entries(w).reduce(
        (a, [k, x]) => a + (SKILL_DEF[k as SkillId].fam === f && !SKILL_DEF[k as SkillId].keep ? (x ?? 0) : 0),
        0,
      ),
      want = Math.min(100, before[f] + (rate * W * (100 - before[f])) / 100),
      now = familyOf(sx, p.role, f),
      rest = CONV(f).filter((k) => !w[k]),
      sumIm = rest.reduce((a, k) => a + im[k], 0);
    if (want > now && sumIm > 0) {
      const D = CONV(f).reduce((a, k) => a + (im[k] * im[k]) / topOf(im, f), 0),
        d = ((want - now) * D) / sumIm;
      for (const k of rest) sx[k] = Math.min(100, sx[k] + d);
    }
    p.sk[f] = Math.min(100, familyOf(sx, p.role, f));
  }
  return before.map((b, f) => p.sk[f] - b) as [number, number, number, number];
}

// ── step 4: hiring ──
/** The skill a specialist role is hired for, kept from its own track (#130, #131, support). */
const SIGNATURE: Record<string, SkillId> = { support: "serv", sre: "rel", dba: "db", security: "sec" };
/** [#183] The three skills a role's job ad asks for: its signature skill, then the skills of the families the role is
 *  judged on (role weights w), most important first by O*NET. */
export function adSkills(role: string, w: readonly number[]): SkillId[] {
  const im = importance(role),
    sig = SIGNATURE[role];
  const rest = SKILL_IDS.filter((k) => k !== sig && !SKILL_DEF[k].keep && (w[SKILL_DEF[k].fam] ?? 0) > 0).sort(
    (a, b) => im[b] * (w[SKILL_DEF[b].fam] ?? 0) - im[a] * (w[SKILL_DEF[a].fam] ?? 0) || im[b] - im[a],
  );
  return [...(sig ? [sig] : []), ...rest].slice(0, 3);
}
