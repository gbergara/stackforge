// [#183] Ten skills instead of four, rated from O*NET (CC BY 4.0).
// The game's four skill families (Code, Design, Ops, Sales) stay the engine's working values for now; each person's
// ten skills are read from them by the importance O*NET gives each skill in the matching occupation:
//   skill = family value × importance(role, skill) ÷ the highest importance among that family's skills for the role
// so a role's most important skill in a family equals the family value, and the others follow O*NET's proportions.
// Source: O*NET 30.2 Database (U.S. Department of Labor, Employment and Training Administration), Skills.txt and
// Knowledge.txt, scale IM (importance, 1–5). Licensed under CC BY 4.0. Pulled for the occupations below.
import type { Person } from "../types";
import { tr } from "../../i18n/core";

export const SKILL_IDS = ["prog", "test", "design", "ops", "sec", "sales", "mkt", "serv", "mgmt", "fin"] as const;
export type SkillId = (typeof SKILL_IDS)[number];

/** Each skill: its name, the O*NET descriptor it is rated by, and the game's skill family it is read from
 *  (0 Code, 1 Design, 2 Ops, 3 Sales: people and business skills). */
export const SKILL_DEF: Record<SkillId, { l: string; onet: string; fam: 0 | 1 | 2 | 3 }> = {
  prog: { l: "Programming", onet: "Programming (skill 2.B.3.e)", fam: 0 },
  test: { l: "Testing", onet: "Quality Control Analysis (skill 2.B.3.d)", fam: 0 },
  design: { l: "Design", onet: "Design (knowledge 2.C.3.c)", fam: 1 },
  ops: { l: "Operations", onet: "Troubleshooting (skill 2.B.3.j)", fam: 2 },
  sec: { l: "Security", onet: "Public Safety and Security (knowledge 2.C.8.a)", fam: 2 },
  sales: { l: "Sales", onet: "Persuasion (skill 2.B.1.c)", fam: 3 },
  mkt: { l: "Marketing", onet: "Sales and Marketing (knowledge 2.C.1.d)", fam: 3 },
  serv: { l: "Customer service", onet: "Service Orientation (skill 2.B.1.f)", fam: 3 },
  mgmt: { l: "People management", onet: "Management of Personnel Resources (skill 2.B.5.d)", fam: 3 },
  fin: { l: "Financial management", onet: "Management of Financial Resources (skill 2.B.5.b)", fam: 3 },
};
/** The skill names, for the language files (shown through tr()). */
export const skillLabels = () => [
  tr("Programming"),
  tr("Testing"),
  tr("Design"),
  tr("Operations"),
  tr("Security"),
  tr("Sales"),
  tr("Marketing"),
  tr("Customer service"),
  tr("People management"),
  tr("Financial management"),
];

/** O*NET 30.2 importance (1–5), in SKILL_IDS order, for each occupation the game's roles map to. */
const IM: Record<string, number[]> = {
  "15-1252.00": [4.0, 2.75, 2.62, 2.75, 2.88, 2.7, 2.57, 2.19, 2.25, 1.75], // Software Developers
  "15-1254.00": [4.12, 2.75, 2.12, 2.88, 2.88, 2.96, 1.96, 2.25, 2.38, 1.75], // Web Developers
  "15-1244.00": [3.62, 3.25, 3.75, 2.75, 3.0, 2.79, 2.48, 1.69, 3.0, 2.0], // Network and Computer Systems Administrators
  "15-1253.00": [3.62, 3.38, 2.88, 2.5, 2.5, 3.0, 1.76, 1.41, 2.12, 1.5], // Software Quality Assurance Analysts and Testers
  "27-1024.00": [2.12, 1.88, 1.0, 3.0, 3.0, 4.7, 1.7, 3.65, 2.25, 1.88], // Graphic Designers
  "41-4011.00": [2.0, 1.88, 1.0, 4.25, 3.75, 2.16, 1.66, 4.31, 2.62, 2.62], // Sales Reps, Technical and Scientific Products
  "13-1161.00": [2.12, 1.62, 1.0, 3.12, 2.88, 1.87, 1.61, 4.09, 2.75, 1.75], // Market Research Analysts and Marketing Specialists
  "43-4051.00": [1.5, 1.12, 1.0, 3.0, 4.0, 1.29, 2.82, 3.45, 2.38, 1.38], // Customer Service Representatives
  "13-2011.00": [2.0, 1.88, 1.0, 3.0, 3.12, 1.25, 1.33, 1.98, 2.75, 2.25], // Accountants and Auditors
  "13-1071.00": [1.62, 1.75, 1.0, 2.88, 3.38, 1.22, 2.19, 1.62, 2.88, 1.88], // Human Resources Specialists
  "23-1011.00": [1.5, 1.0, 1.0, 4.0, 3.12, 1.04, 2.35, 1.91, 2.88, 2.0], // Lawyers
  "11-1011.00": [1.75, 1.88, 1.5, 4.0, 3.12, 1.91, 3.88, 3.81, 4.25, 4.25], // Chief Executives
  "11-3021.00": [2.75, 2.75, 2.5, 3.12, 2.88, 2.61, 1.94, 1.92, 3.62, 3.0], // Computer and Information Systems Managers
  "11-1021.00": [1.5, 2.38, 1.75, 3.62, 3.25, 2.32, 2.74, 2.99, 3.75, 3.0], // General and Operations Managers
  "15-1212.00": [2.62, 3.0, 2.12, 2.62, 2.88, 2.4, 3.27, 1.51, 2.88, 1.75], // Information Security Analysts
  "15-1242.00": [3.38, 2.5, 2.5, 2.62, 2.88, 2.8, 2.55, 1.71, 2.75, 1.75], // Database Administrators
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
  security: "15-1212.00",
  dba: "15-1242.00",
};

/** A person's ten skills (0–100), read from their four skill families by their role's O*NET importances. */
export function skillsOf(p: Pick<Person, "sk" | "role">): Record<SkillId, number> {
  const im = IM[ROLE_OCC[p.role] ?? "15-1252.00"],
    out = {} as Record<SkillId, number>;
  for (const [i, k] of SKILL_IDS.entries()) {
    const f = SKILL_DEF[k].fam,
      top = Math.max(...SKILL_IDS.filter((x) => SKILL_DEF[x].fam === f).map((x) => im[SKILL_IDS.indexOf(x)]));
    out[k] = Math.min(100, (p.sk[f] ?? 0) * (im[i] / top));
  }
  return out;
}
