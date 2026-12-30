import { keepCountries } from "../../i18n/core";
import { MORE_NAMES } from "./names";
import { WORLD } from "./world";
import type { RoleId, TaskKind } from "../types";

export type Discipline =
  | "eng"
  | "design"
  | "product"
  | "security"
  | "qa"
  | "ops"
  | "sales"
  | "marketing"
  | "support"
  | "finance"
  | "people"
  | "legal"
  | "exec"
  | "founder";
export const GTM: Discipline[] = ["sales", "marketing", "support"];

export interface Role {
  id: RoleId;
  l: string;
  d: Discipline;
  w: [number, number, number, number];
  tasks: TaskKind[];
  verb: string;
  /** [#131] first year the job exists (default: always) */
  from?: number;
}
// w: which skills [code, design, ops, sales] this role is hired for. tasks: delivery tasks this role can take.
export const ROLES: Role[] = [
  { id: "backend", l: "Backend dev", d: "eng", w: [1, 0, 0, 0], tasks: ["Backend", "Bugfix", "Refactor"], verb: "Coding" },
  { id: "frontend", l: "Frontend dev", d: "eng", w: [0.7, 0.3, 0, 0], tasks: ["Frontend", "Bugfix", "Refactor"], verb: "Coding" },
  {
    id: "fullstack",
    l: "Full-stack dev",
    d: "eng",
    w: [0.8, 0.2, 0, 0],
    tasks: ["Bugfix"],
    verb: "Coding",
  },
  { id: "mobile", l: "Mobile dev", d: "eng", w: [1, 0, 0, 0], tasks: ["Mobile"], verb: "Coding" },
  { id: "ops", l: "Ops engineer", d: "ops", w: [0.2, 0, 0.8, 0], tasks: ["Ops", "Run"], verb: "Running servers" },
  { id: "qa", l: "QA engineer", d: "qa", w: [0.5, 0, 0.5, 0], tasks: ["QA"], verb: "Testing" },
  { id: "designer", l: "UX/UI designer", d: "design", w: [0, 1, 0, 0], tasks: ["Design"], verb: "Designing" },
  { id: "sales", l: "Salesperson", d: "sales", w: [0, 0, 0, 1], tasks: [], verb: "Selling" },
  { id: "marketer", l: "Marketer", d: "marketing", w: [0, 0.4, 0, 0.6], tasks: [], verb: "Marketing" },
  { id: "support", l: "Support specialist", d: "support", w: [0.2, 0, 0.2, 0.6], tasks: [], verb: "Helping customers" },
  { id: "accountant", l: "Accountant", d: "finance", w: [0, 0, 0.3, 0.7], tasks: [], verb: "Keeping the books" },
  { id: "recruiter", l: "Recruiter", d: "people", w: [0, 0, 0.3, 0.7], tasks: [], verb: "Hiring and looking after people" },
  { id: "lawyer", l: "Legal counsel", d: "legal", w: [0, 0, 0.4, 0.6], tasks: [], verb: "Contracts, compliance and legal risk" },
  { id: "ceo", l: "Chief executive (CEO)", d: "exec", w: [0, 0.1, 0.3, 0.6], tasks: [], verb: "Running the company" },
  {
    id: "founder",
    l: "Founder",
    d: "founder",
    w: [0.5, 0.2, 0.1, 0.2],
    tasks: ["Backend", "Frontend", "Mobile", "Design", "QA", "Ops", "Bugfix", "Refactor", "Run"],
    verb: "Doing everything",
  },
  { id: "pm", l: "Product manager", d: "product", w: [0, 0.4, 0, 0.6], tasks: [], verb: "Testing what users want" },
  { id: "coo", l: "Chief operating officer (COO)", d: "exec", w: [0, 0, 0.6, 0.4], tasks: [], verb: "Running operations" },
  // [#374] the strategic advisor: a chief of their own, who sees what holds the company back (strategist.ts)
  { id: "cso", l: "Chief strategy officer (CSO)", d: "exec", w: [0, 0, 0.4, 0.6], tasks: [], verb: "Working out what comes next" },
  { id: "security", l: "Security engineer", d: "security", w: [0.5, 0, 0.5, 0], tasks: [], verb: "Securing the products" },
  // [#131] SRE: the job Google named in 2003 (Treynor; Beyer et al. 2016). DBA: database administrator, renamed database
  // reliability engineer in the 2010s (Campbell & Majors 2017).
  {
    id: "sre",
    l: "Site reliability engineer",
    d: "ops",
    w: [0.4, 0, 0.6, 0],
    tasks: ["Ops", "Run"],
    verb: "Keeping products up",
    from: 2003,
  },
  { id: "dba", l: "Database administrator (DBA)", d: "ops", w: [0.3, 0, 0.7, 0], tasks: ["Run"], verb: "Running the databases" },
];
/** Roles that are a C-level seat by themselves, whatever the ladder: CEO, COO and CSO. A company has one of each. */
export const topRole = (role: string) => ["ceo", "coo", "cso"].includes(role);
/** [#131] the jobs that exist in a year */
export const rolesIn = <T extends { from?: number }>(rs: T[], y: number) => rs.filter((r) => !r.from || y >= r.from);
export const roleOf = (
  (m: Map<RoleId, Role>) => (id: RoleId) =>
    m.get(id)!
)(new Map(ROLES.map((r) => [r.id, r])));

/** Skill weights of each task kind over [code, design, ops, sales]. */
export const TASK_W: Record<TaskKind, [number, number, number, number]> = {
  Design: [0, 1, 0, 0],
  Backend: [1, 0, 0, 0],
  Frontend: [0.6, 0.4, 0, 0],
  Mobile: [1, 0, 0, 0],
  QA: [0.5, 0, 0.5, 0],
  Ops: [0.2, 0, 0.8, 0],
  Bugfix: [0.85, 0, 0.15, 0],
  Refactor: [1, 0, 0, 0],
  Run: [0.1, 0, 0.9, 0],
};
export const SKILLS = ["Programming", "Design", "Operations", "Sales"] as const;

export const LV = ["Junior", "Regular", "Senior", "Staff", "Senior Staff", "Principal", "Senior Principal", "Distinguished", "Fellow"];
export const MG = ["", "", "", "Team Lead", "Manager", "Senior Manager", "Director", "Executive"];
/** Top steps of the individual-contributor and management ladders. */
export const TOP_IC = LV.length - 1;
export const TOP_MGR = MG.length - 1;
export const LV_MIN = [1, 40, 60, 80, 85, 90, 94, 97, 99];
/** Typical pay by level relative to Junior, Spain 1998: Junior €950, Regular €1,350, Senior €2,500, Staff €4,500, Senior Staff €5,450, Principal €6,500, Senior Principal €7,650, Distinguished €9,000, Fellow €11,250 a month. */
export const BAND = [1, 1.42, 2.63, 4.74, 5.75, 6.84, 8.05, 9.47, 11.84];
/** Spread of asks around the typical pay (log-sd): narrow for juniors, wide for seniors. */
export const PAY_SD = [0.04, 0.08, 0.2, 0.15, 0.16, 0.18, 0.19, 0.2, 0.22];
/** Management pay: Team Lead €4,500, Manager €6,500, Senior Manager €7,650, Director €9,000, Executive €11,250 a month (1998 Spain).
 *  Kept separate from the IC bands so adding IC steps never changes management pay. */
export const M_BAND = [1, 1.42, 2.63, 4.74, 6.84, 8.05, 9.47, 11.84];
export const M_PAY_SD = [0.04, 0.08, 0.2, 0.15, 0.18, 0.19, 0.2, 0.22];
/** Management skill bars (craft skill for a management post; leadership for promotion uses LEAD_MIN). */
export const M_MIN = [1, 40, 60, 80, 90, 92, 94, 97];
export const isManagement = (track: string | undefined, level: number) => track === "mgr" && level >= 3;
const at = (a: number[], i: number, max: number) => a[Math.max(0, Math.min(max, i))] ?? 0;
export const bandFor = (lvl: number, mgr = false) => (mgr ? at(M_BAND, lvl, TOP_MGR) : at(BAND, lvl, TOP_IC));
export const paySdFor = (lvl: number, mgr = false) => (mgr ? at(M_PAY_SD, lvl, TOP_MGR) : at(PAY_SD, lvl, TOP_IC));
export const minFor = (lvl: number, mgr = false) => (mgr ? at(M_MIN, lvl, TOP_MGR) : at(LV_MIN, lvl, TOP_IC));
/** One person's pay draw: log-normal around the level's pay, plus the odd surprise (5% stars asking +25–50%, 5% bargains at 70–85%). */
export function payDraw(
  r: { gauss: (m: number, s: number) => number; chance: (p: number) => boolean; range: (a: number, b: number) => number },
  lvl: number,
  mgr = false,
) {
  const base = Math.exp(r.gauss(0, paySdFor(lvl, mgr)));
  return base * (r.chance(0.05) ? r.range(1.25, 1.5) : r.chance(0.05) ? r.range(0.7, 0.85) : 1);
}
/** Typical days at a level before the next step (the old Principal cadence stays at its migrated level). */
export const TENURE = [180, 365, 540, 730, 1095, 1095, 1460, 1825];
/** Typical monthly salary for a level: €950 for a Junior in 1998, rising ≈1.8% a year (INE Encuesta de Estructura Salarial trend). */
/** Skill bar to be hired at each level (index −1 = intern: no bar). */
export const JOB_NEED = [15, 40, 60, 80, 85, 90, 94, 97, 99];
/** Job families by your strongest skills: Code, Design, Ops, Sales. Titles by level, with names of the time. */
export function jobTitle(track: number, lvl: number, intern: boolean, yr: number): string {
  if (intern)
    return [
      "Intern developer",
      "Design intern",
      "IT support intern",
      "Sales intern",
      "IT support intern",
      "Security intern",
      "Database intern",
    ][track];
  const T = [
    [
      "Junior web developer",
      "Software engineer",
      "Senior software engineer",
      "Staff engineer",
      "Senior Staff engineer",
      "Principal engineer",
      "Senior Principal engineer",
      "Distinguished engineer",
      "Engineering Fellow",
    ],
    [
      "Junior web designer",
      yr >= 2008 ? "UX/UI designer" : "Web designer",
      "Senior designer",
      "Lead designer",
      "Senior Staff designer",
      "Design director",
      "Principal designer",
      "Head of design",
      "Design Fellow",
    ],
    [
      "IT technician",
      yr >= 2012 ? "DevOps engineer" : "Systems administrator",
      yr >= 2012 ? "Senior DevOps engineer" : "Senior sysadmin",
      "Infrastructure lead",
      "Senior Staff infrastructure engineer",
      "Head of IT",
      "Principal infrastructure engineer",
      "CTO",
      "Infrastructure Fellow",
    ],
    [
      "Sales assistant",
      "Account executive",
      "Senior account manager",
      "Sales lead",
      "Senior Staff account manager",
      "Sales director",
      "Principal account manager",
      "VP of sales",
      "Sales Fellow",
    ],
    // [#131] jobs by the three specialist skills: reliability, security, databases
    [
      "Operations engineer",
      "Site reliability engineer",
      "Senior SRE",
      "Staff SRE",
      "Senior Staff SRE",
      "SRE manager",
      "Principal SRE",
      "Head of reliability",
      "Reliability Fellow",
    ],
    [
      "Security analyst",
      "Security engineer",
      "Senior security engineer",
      "Security architect",
      "Senior Staff security engineer",
      "Security manager",
      "Principal security engineer",
      "CISO",
      "Security Fellow",
    ],
    [
      "Junior DBA",
      yr >= 2016 ? "Database reliability engineer" : "Database administrator",
      yr >= 2016 ? "Senior database reliability engineer" : "Senior DBA",
      "Lead DBA",
      "Senior Staff database engineer",
      "Head of data platform",
      "Principal database engineer",
      "Director of data infrastructure",
      "Database Fellow",
    ],
  ];
  return T[track][Math.min(TOP_IC, lvl)];
}
/** Technologies a job of this family asks for, by era: [main options, extras]. */
export function jobStack(track: number, yr: number): [string[], string[]] {
  if (track === 0)
    return yr < 2004
      ? [
          ["PHP", "Java", "Perl", "VBScript", "C++"],
          ["SQL", "JavaScript", "HTML/CSS", "Linux"],
        ]
      : yr < 2012
        ? [
            ["Java", "PHP", "C#", "Python", "Ruby"],
            ["SQL", "JavaScript", "HTML/CSS", "Linux"],
          ]
        : [
            ["JavaScript", "Python", "Java", "Go", "C#"],
            ["SQL", "HTML/CSS", "Linux", "Cloud VMs"],
          ];
  if (track === 1) return [["HTML/CSS"], yr < 2010 ? ["ActionScript", "JavaScript"] : ["JavaScript"]];
  if (track === 2 || track === 4) return [["Linux"], yr >= 2008 ? ["SQL", "Cloud VMs"] : ["SQL", "Perl"]];
  if (track === 5) return [["Linux"], ["SQL"]];
  if (track === 6) return [yr >= 2012 ? ["PostgreSQL", "MySQL", "Oracle", "MongoDB"] : ["Oracle", "MySQL", "PostgreSQL"], ["SQL", "Linux"]];
  return [[], []];
}
/** What a day job trains, by family (Code, Design, Ops, Sales). */
/** What you practise at a day job: languages and tools by family and era (each company uses one of them). */
export function jobTech(track: number, yr: number, company: string): string | null {
  let h = 0;
  for (const ch of company) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const opts = [
    yr < 2004
      ? ["PHP", "Java", "Visual Basic", "Perl"]
      : yr < 2012
        ? ["Java", "PHP", "C#", "JavaScript"]
        : ["JavaScript", "Java", "Python", "C#"],
    ["HTML/CSS"],
    ["Linux"],
    [],
    ["Linux"],
    ["Linux"],
    yr < 2012 ? ["Oracle", "MySQL"] : ["PostgreSQL", "MySQL", "Oracle"],
  ][track];
  return opts.length ? opts[h % opts.length] : null;
}
export const JOB_W: [number, number, number, number][] = [
  [0.8, 0, 0.1, 0.15],
  [0.1, 0.85, 0, 0.1],
  [0.15, 0, 0.85, 0.05],
  [0, 0.1, 0, 0.9],
  [0.3, 0, 0.7, 0],
  [0.5, 0, 0.5, 0],
  [0.3, 0, 0.7, 0],
];
/** [#131] the skill each job family is judged on: the four core skills, then reliability, security, database */
export const TRACK_SKILLS = [...SKILLS, "Reliability", "Security", "Databases"] as const;
/** [#131] a person's level in a family's skill */
export const trackSkill = (p: { sk: number[]; rel?: number; sec?: number; db?: number }, track: number) =>
  track < 4 ? p.sk[track] : [p.rel ?? 0, p.sec ?? 0, p.db ?? 0][track - 4];
export const marketPay = (lvl: number, yr: number, mgr = false) =>
  Math.round((950 * bandFor(lvl, mgr) * Math.pow(1.018, yr - 1998)) / 50) * 50;
/** What the company pays on top of gross salaries: Spanish employer social security, ≈30% (contingencias comunes 23.6%, desempleo 5.5%, FOGASA, formación). */
export const EMPLOYER_SS = 0.3;

export const TRAITS = [
  "Fast learner",
  "Night owl",
  "Pragmatic",
  "Perfectionist",
  "Mentor",
  "Eager",
  "Calm",
  "Ambitious",
  "Detail-oriented",
  "Charismatic",
];
export const NAMES: Record<string, [string[], string[]]> = {
  ES: [
    ["Lucía", "Pablo", "Marta", "Diego", "Laura", "Javier"],
    ["García", "Navarro", "Ortega", "Molina", "Romero", "Gil"],
  ],
  DE: [
    ["Lena", "Felix", "Paul", "Mia"],
    ["Schmidt", "Wagner", "Becker", "Hoffmann"],
  ],
  FR: [
    ["Camille", "Hugo", "Léa", "Louis"],
    ["Martin", "Bernard", "Dubois", "Moreau"],
  ],
  PL: [
    ["Zofia", "Jakub", "Kasia", "Piotr"],
    ["Nowak", "Wiśniewski", "Zieliński", "Kamiński"],
  ],
  EE: [
    ["Kadri", "Markus", "Liis", "Rasmus"],
    ["Tamm", "Saar", "Sepp", "Mägi"],
  ],
  UA: [
    ["Olena", "Taras", "Iryna", "Andriy"],
    ["Shevchenko", "Bondarenko", "Kovalenko", "Melnyk"],
  ],
  BR: [
    ["Beatriz", "Thiago", "Larissa", "Gabriel"],
    ["Silva", "Souza", "Oliveira", "Pereira"],
  ],
  IN: [
    ["Ananya", "Rohan", "Isha", "Arjun"],
    ["Sharma", "Iyer", "Reddy", "Mehta"],
  ],
  NG: [
    ["Chioma", "Tunde", "Ngozi", "Emeka"],
    ["Adeyemi", "Okonkwo", "Balogun", "Eze"],
  ],
  GB: [
    ["Olivia", "Harry", "Amelia", "George"],
    ["Taylor", "Evans", "Hughes", "Wright"],
  ],
  PT: [
    ["Inês", "Tiago", "Rita", "João"],
    ["Ferreira", "Santos", "Costa", "Almeida"],
  ],
  IT: [
    ["Giulia", "Marco", "Chiara", "Luca"],
    ["Rossi", "Bianchi", "Romano", "Greco"],
  ],
  AR: [
    ["Valentina", "Mateo", "Sofía", "Tomás"],
    ["González", "Fernández", "López", "Díaz"],
  ],
  RO: [
    ["Ioana", "Andrei", "Elena", "Mihai"],
    ["Popescu", "Ionescu", "Stan", "Dumitru"],
  ],
  MX: [
    ["Ximena", "Santiago", "Fernanda", "Emiliano"],
    ["Hernández", "Martínez", "Ramírez", "Flores"],
  ],
};
/** First names in NAMES that are women's names (for faces: no beards, no bald heads). */
export const FEMALE = new Set([
  "Lucía",
  "Marta",
  "Laura",
  "Lena",
  "Mia",
  "Camille",
  "Léa",
  "Zofia",
  "Kasia",
  "Kadri",
  "Liis",
  "Olena",
  "Iryna",
  "Beatriz",
  "Larissa",
  "Ananya",
  "Isha",
  "Chioma",
  "Ngozi",
  "Olivia",
  "Amelia",
  "Inês",
  "Rita",
  "Giulia",
  "Chiara",
  "Valentina",
  "Sofía",
  "Ioana",
  "Elena",
  "Ximena",
  "Fernanda",
]);
export const CNAME: Record<string, string> = {
  EE: "Estonia",
  ES: "Spain",
  DE: "Germany",
  FR: "France",
  PL: "Poland",
  UA: "Ukraine",
  BR: "Brazil",
  IN: "India",
  NG: "Nigeria",
  GB: "United Kingdom",
  PT: "Portugal",
  IT: "Italy",
  AR: "Argentina",
  RO: "Romania",
  MX: "Mexico",
};
keepCountries(CNAME); // [#365] translated wherever a text names a country
export const HQ = "ES";
export const flag = (cc: string) => String.fromCodePoint(...[...cc].map((c) => 0x1f1a5 + c.charCodeAt(0)));

/** [id, label, posting cost, applicant rate per day, skill bonus] */
export const CHANNELS: [string, string, number, number, number][] = [
  ["board", "Job board", 500, 0.3, 0],
  ["community", "Developer community", 1500, 0.5, 4],
  ["recruiter", "Recruitment agency (15% of yearly salary on hire)", 0, 0.75, 8],
  // your own recruiters source directly (LinkedIn-style outreach, referrals): no fee, their salary already pays for it
  ["inhouse", "Our recruiters (direct sourcing, no fee)", 0, 0.45, 4],
];

for (const w of WORLD) {
  NAMES[w.cc] ??= [[...w.names[0], ...w.names[1]], w.names[2]];
  for (const f of w.names[0]) FEMALE.add(f);
  CNAME[w.cc] ??= w.l;
}
// [M117] many more names per country (data/names.ts): merged in, women's names added to FEMALE
for (const [cc, [w, m, sur]] of Object.entries(MORE_NAMES)) {
  const W = w.split(","),
    Mn = m.split(","),
    S = sur.split(",");
  for (const f of W) FEMALE.add(f);
  const cur = NAMES[cc] ?? [[], []];
  NAMES[cc] = [[...new Set([...cur[0], ...W, ...Mn])], [...new Set([...cur[1], ...S])]];
}
/** Relative size of each country's developer talent pool: weights where remote applicants come from. */
export const POOL: Record<string, number> = {
  ES: 2,
  PT: 0.6,
  FR: 2,
  DE: 2.5,
  GB: 2.5,
  IT: 1.2,
  PL: 2,
  EE: 0.3,
  RO: 1,
  UA: 2,
  IN: 10,
  MX: 1.5,
  AR: 1,
  BR: 3,
  NG: 1,
  ...Object.fromEntries(WORLD.map((w) => [w.cc, w.pool])),
};

/** Women's surnames in languages that inflect them: Kamiński → Kamińska, Novák → Nováková, Ivanov → Ivanova, Kazlauskas → Kazlauskienė. */
export function femaleSurname(cc: string, x: string): string {
  switch (cc) {
    case "PL":
      return x.replace(/(sk|ck|dzk)i$/, "$1a");
    case "CZ":
    case "SK":
      return /ý$/.test(x) ? x.replace(/ý$/, "á") : /ová$|á$/.test(x) ? x : /a$/.test(x) ? x.replace(/a$/, "ová") : x + "ová";
    case "LT":
      return x.replace(/(ius|as|is|us)$/, "ienė");
    case "LV":
      return x.replace(/š$/, "a").replace(/ons$/, "one").replace(/s$/, "a");
    case "MK":
      return x.replace(/ski$/, "ska");
    case "IS":
      return x.replace(/sson$/, "sdóttir");
    case "TM":
      return x.replace(/(ýew|ow|ew)$/, "$1a");
    case "BG":
    case "RU":
    case "KZ":
    case "UZ":
    case "KG":
    case "BY":
    case "AZ":
    case "TJ":
      return /(ov|ev|in)$/.test(x) ? x + "a" : x;
    case "UA":
      return x.replace(/skyi$/, "ska").replace(/(ov|ev|in)$/, "$1a");
    case "GR":
      return x.replace(/os$/, "ou").replace(/is$/, "i").replace(/as$/, "a");
    default:
      return x;
  }
}
/** A full name with the surname agreeing with the first name. */
export const fullName = (cc: string, first: string, last: string) => `${first} ${FEMALE.has(first) ? femaleSurname(cc, last) : last}`;

/** [M120] Side skills: work outside a developer's own role, at a slower pace (a share of their normal output on it).
 * Transfer of learning (Thorndike & Woodworth 1901): the closer the work, the more of the skill carries over. Mobile
 * is close to front-end; QA and ops share the code but need other habits. Specialists still win the tasks they're
 * hired for (the assignment picks the best fit); side skills fill gaps and let small teams cover everything. */
export const SIDE: Partial<Record<string, Partial<Record<TaskKind, number>>>> = {
  // [#132] the role map's pace table: a specialist is fastest at their own work (1); generalists are good at a lot
  // (a full-stack developer 85% at backend and frontend), and most engineers can do most engineering work at 30–70%
  backend: { Frontend: 0.5, Mobile: 0.5, QA: 0.6, Ops: 0.7 },
  frontend: { Backend: 0.5, Mobile: 0.7, Design: 0.6, QA: 0.6, Ops: 0.3 },
  fullstack: { Backend: 0.85, Frontend: 0.85, Mobile: 0.6, Design: 0.4, QA: 0.6, Refactor: 0.9, Ops: 0.6 },
  ops: { Backend: 0.5, QA: 0.5, Bugfix: 0.6, Refactor: 0.8 },
  sre: { Backend: 0.6, Bugfix: 0.7, QA: 0.6, Refactor: 0.9 },
  dba: { Backend: 0.5, Bugfix: 0.6, Ops: 0.6 },
  qa: { Backend: 0.4, Frontend: 0.4, Mobile: 0.4, Ops: 0.5, Bugfix: 0.6 },
  designer: { Frontend: 0.5, QA: 0.4 },
  security: { Backend: 0.5, Bugfix: 0.6, Refactor: 0.5, Ops: 0.6 },
  pm: { Design: 0.3, QA: 0.4 },
  support: { QA: 0.4 },
};
