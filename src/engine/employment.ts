import { feedMsg, renderMessage, type FeedMessage } from "../i18n/messages";
import { tr, kept } from "../i18n/core";
// [M123] Employing people legally, country by country.
//  - You can employ people yourself only where you have a legal entity: your company's own country (the headquarters)
//    and countries where you register a subsidiary (set-up days from World Bank Doing Business plus payroll and tax
//    registration; fees and monthly upkeep scaled to the country's price level).
//  - Elsewhere you have three ways: a contractor (B2B: they invoice you), a freelancer (a fixed-term contract), or an
//    Employer of Record (EOR): a provider employs them for you under local law, for a monthly fee per person.
//  - Contractors who are really employees (full time, long tenure, managing people, working in your office) risk a
//    labour inspection: back social security (up to four years) and a fine, then a proper contract. How strict each
//    country is follows its law and enforcement (ILO Recommendation 198 (2006) on the employment relationship; Spain's
//    "falsos autónomos" and the Ley Rider 2021; UK IR35 (2000, private sector 2021); California AB5 (2019, the ABC test);
//    Germany's Scheinselbstständigkeit, §7 SGB IV; Brazil's "pejotização"; the EU Platform Work Directive 2024).
//  - EOR providers are invented, modelled on how the industry grew: payroll-partner networks in the 1990s and 2000s,
//    global platforms from the 2010s, and a 2019–2021 boom with cheaper entrants (Staffing Industry Analysts EOR reports).
import type { GameState, Person } from "./types";
import { dateStr, feed, fmt$, firstName, rng, year } from "./core";
import { at, countryOf, ssRate } from "./data/countries";
import { CNAME, POOL } from "./data/people";
import { CITIES, citiesIn, cityById } from "./data/offices";
import { baseEntities, engOf, hasEntity, hqCountry, spend, workCountry } from "./ledger";
import { managerOf } from "./leadership";
import { deptCap } from "./hr";
import { leadShare } from "./people";
import { clamp } from "./models";

export type Eng = "employee" | "contractor" | "freelance" | "eor";
export const ENG_L: Record<Eng, string> = {
  employee: "Employee",
  contractor: "Contractor",
  freelance: "Freelancer",
  eor: "Through an EOR",
};
/** in the middle of a sentence: "through an EOR" */
const engLower = (e: Eng) => ENG_L[e][0].toLowerCase() + ENG_L[e].slice(1);
/** [#146] The labels above, for the language files (shown through tx()). */
export const engLabels = () => [tr("Employee"), tr("Contractor"), tr("Freelancer"), tr("Through an EOR"), tr("EOR")];

// ---------- countries ----------
/** How hard a country comes down on disguised employment (0 lenient … 1 strict), by year. */
export const STRICT: Record<string, [number, number][]> = {
  ES: [
    [1998, 0.6],
    [2018, 0.75],
    [2021, 0.9],
  ],
  FR: [[1998, 0.85]],
  DE: [[1998, 0.8]],
  IT: [[1998, 0.7]],
  PT: [
    [1998, 0.6],
    [2023, 0.8],
  ],
  NL: [
    [1998, 0.5],
    [2016, 0.6],
    [2025, 0.8],
  ],
  BE: [[1998, 0.6]],
  AT: [[1998, 0.7]],
  CH: [[1998, 0.6]],
  SE: [[1998, 0.5]],
  DK: [[1998, 0.45]],
  NO: [[1998, 0.55]],
  FI: [[1998, 0.5]],
  IE: [[1998, 0.5]],
  GB: [
    [1998, 0.25],
    [2000, 0.35],
    [2017, 0.45],
    [2021, 0.65],
  ],
  US: [
    [1998, 0.3],
    [2019, 0.55],
  ],
  CA: [[1998, 0.4]],
  AU: [[1998, 0.45]],
  NZ: [[1998, 0.4]],
  PL: [[1998, 0.2]],
  UA: [[1998, 0.1]],
  RO: [[1998, 0.3]],
  BG: [[1998, 0.3]],
  EE: [[1998, 0.3]],
  LV: [[1998, 0.3]],
  LT: [[1998, 0.35]],
  CZ: [[1998, 0.35]],
  SK: [[1998, 0.35]],
  HU: [[1998, 0.35]],
  RS: [
    [1998, 0.2],
    [2020, 0.4],
  ],
  HR: [[1998, 0.4]],
  GR: [[1998, 0.5]],
  TR: [[1998, 0.4]],
  IL: [[1998, 0.5]],
  BR: [[1998, 0.75]],
  AR: [[1998, 0.75]],
  MX: [
    [1998, 0.5],
    [2021, 0.7],
  ],
  CO: [[1998, 0.55]],
  CL: [[1998, 0.55]],
  IN: [[1998, 0.25]],
  PH: [[1998, 0.25]],
  VN: [[1998, 0.3]],
  CN: [[1998, 0.5]],
  JP: [[1998, 0.45]],
  KR: [[1998, 0.5]],
  SG: [[1998, 0.3]],
  AE: [[1998, 0.3]],
  ZA: [[1998, 0.5]],
  RU: [[1998, 0.35]],
  BY: [[1998, 0.2]],
  GE: [[1998, 0.15]],
  AM: [[1998, 0.15]],
};
export const strictness = (cc: string, y: number) => (STRICT[cc] ? at(STRICT[cc], y) : 0.35);
import { probation } from "./data/probation";
export { probation };
const payIndex = (cc: string) => {
  const cs = citiesIn(cc);
  return cs.length ? Math.max(...cs.map((c) => c.pay)) : 0.5;
};
/** Registering a subsidiary: lawyers, notary, translations, payroll and tax registration (scaled to local prices). */
/** [#79] An e-resident opens an Estonian OÜ online: the €265 state fee and a year of legal address, about 11 days with bank and tax. */
const eresEE = (cc: string, s?: GameState) => cc === "EE" && !!s?.eres && s.day >= s.eres.ready && s.company?.cc !== "EE";
export const ERES_SUB = { fee: 265 + 200, days: 11 };
export const entitySetupCost = (cc: string, s?: GameState) =>
  eresEE(cc, s)
    ? ERES_SUB.fee
    : Math.round(((2500 + 4000 * Math.min(3, Math.max(0.25, payIndex(cc)))) * (s ? 1 - 0.4 * legalCov(s) : 1)) / 100) * 100;
/** Days until you can run payroll there: company registration (Doing Business) + bank, tax and social-security numbers. */
export const entitySetupDays = (s: GameState, cc: string) =>
  eresEE(cc, s) ? ERES_SUB.days : Math.round((at(countryOf(cc).setup, year(s)) + 35) * (1 - 0.3 * legalCov(s))); // [M124] in-house counsel: faster
/** Upkeep of a subsidiary a month: local accountant, registered office, filings, payroll provider. */
export const entityMonthly = (cc: string) => Math.round((250 + 450 * Math.min(3, Math.max(0.2, payIndex(cc)))) / 10) * 10;
export const entitiesMonthly = (s: GameState) =>
  (s.entities ?? []).filter((e) => e.kind === "sub").reduce((a, e) => a + entityMonthly(e.cc), 0) +
  // [#350] an outsourcing company is a legal entity like any other: its own accounts, filings and registered office
  (s.subs ?? []).reduce((a, x) => a + (x.kind === "outsourcing" && x.cc ? entityMonthly(x.cc) : 0), 0);

// ---------- EOR providers (invented) ----------
export interface Provider {
  id: string;
  name: string;
  from: number;
  tag: string;
  color: string;
  /** monthly fee per employed person, € (in the year it starts; falls ~2%/year as the market matures) */ fee: number;
  /** countries covered: the n biggest talent pools */ n: number;
  /** payroll quality: chance a month goes smoothly */ q: number;
  /** contractor management, € per contractor a month (0 = not offered) */ cm: number;
  /** owns its entities (not a partner network): it takes on the legal risk */ own: boolean;
  note: string;
}
export const PROVIDERS: Provider[] = [
  {
    id: "meridian",
    name: "Meridian Payroll Partners",
    from: 1998,
    tag: "MP",
    color: "#7c8db5",
    fee: 950,
    n: 25,
    q: 0.93,
    cm: 0,
    own: false,
    note: kept("The old way: a network of local payroll firms. Expensive and slow to answer, but it covers the main markets."),
  },
  {
    id: "globehire",
    name: "Globehire",
    from: 2012,
    tag: "GH",
    color: "#3aa6a0",
    fee: 650,
    n: 110,
    q: 0.97,
    cm: 0,
    own: true,
    note: kept("The first global platform with its own entities. Reliable; enterprise prices."),
  },
  {
    id: "borderless",
    name: "Borderless HQ",
    from: 2019,
    tag: "BH",
    color: "#6c5ce7",
    fee: 549,
    n: 150,
    q: 0.95,
    cm: 39,
    own: false,
    note: kept("Huge coverage and a slick app; contractor management too. Some countries through partners."),
  },
  {
    id: "anywhere",
    name: "Anywhere Employ",
    from: 2019,
    tag: "AE",
    color: "#00b894",
    fee: 599,
    n: 85,
    q: 0.985,
    cm: 29,
    own: true,
    note: kept("Owns every entity it uses: the safest choice, with fewer countries."),
  },
  {
    id: "lowfee",
    name: "LowFee EOR",
    from: 2021,
    tag: "LF",
    color: "#e17055",
    fee: 349,
    n: 45,
    q: 0.88,
    cm: 0,
    own: false,
    note: kept("Cheapest per head. Payroll mistakes are more common."),
  },
];
const SANCTIONED = (cc: string, y: number) =>
  ["KP", "IR", "SY", "CU"].includes(cc) || (y >= 2022 && ["RU", "BY"].includes(cc)) || (y >= 2021 && cc === "AF");
const RANKED = () => Object.keys(POOL).sort((a, b) => (POOL[b] ?? 0) - (POOL[a] ?? 0));
export const providerById = (id?: string) => PROVIDERS.find((p) => p.id === id);
export const providersNow = (s: GameState) => PROVIDERS.filter((p) => p.from <= year(s));
export function covers(s: GameState, pv: Provider, cc: string) {
  const y = year(s);
  if (SANCTIONED(cc, y) || pv.from > y) return false;
  const n = Math.round(pv.n * (pv.from < 2012 ? Math.min(1.6, 1 + (y - pv.from) / 25) : 1)); // older networks grow slowly
  return RANKED().slice(0, n).includes(cc);
}
/** People employed through a provider (and contractors it manages). */
export const eorHeads = (s: GameState, id: string) => s.people.filter((p) => p.eor === id && engOf(s, p) === "eor").length;
/** Fee a head a month: the list price, falling with time; volume discounts (10+: −10%, 50+: −20%); annual plan −15%. */
export function feeOf(s: GameState, pv: Provider, heads = eorHeads(s, pv.id)) {
  const acc = s.eorAcc?.[pv.id];
  const t = Math.pow(0.98, Math.max(0, year(s) - pv.from)),
    vol = heads >= 50 ? 0.8 : heads >= 10 ? 0.9 : 1,
    plan = acc?.plan === "annual" ? 0.85 : 1;
  return Math.round(pv.fee * t * vol * plan);
}
/** All provider fees this month: EOR heads (an annual plan bills its prepaid seats) and managed contractors. */
export function eorMonthly(s: GameState) {
  const employed: Record<string, number> = {},
    managed: Record<string, number> = {};
  for (const p of s.people) {
    if (p.eor && engOf(s, p) === "eor") employed[p.eor] = (employed[p.eor] ?? 0) + 1;
    if (p.cman && isB2B(s, p)) managed[p.cman] = (managed[p.cman] ?? 0) + 1;
  }
  let v = 0;
  for (const pv of PROVIDERS) {
    const heads = employed[pv.id] ?? 0,
      acc = s.eorAcc?.[pv.id];
    if (acc?.plan === "annual") v += feeOf(s, pv, heads) * Math.max(heads, acc.seats ?? 0);
    else v += feeOf(s, pv, heads) * heads;
    v += (managed[pv.id] ?? 0) * pv.cm;
  }
  return v;
}
const isB2B = (s: GameState, p: Person) => ["contractor", "freelance"].includes(engOf(s, p));

// ---------- options for one hire ----------
export interface EngOption {
  eng: Eng;
  ok: boolean;
  why: string;
  cost: number;
  provider?: string;
  note: string;
}
/** Contractors and freelancers pay their own social security and holidays, so they ask more: half the local employer
 *  rate on top (freelancers +15% more for the short term). */
export const b2bPremium = (cc: string, y: number, eng: Eng) =>
  eng === "contractor" ? 1 + 0.5 * ssRate(cc, y) : eng === "freelance" ? (1 + 0.5 * ssRate(cc, y)) * 1.15 : 1;
/** Every legal way to take on someone living in `cc` who'll work `mode`, with the monthly cost of a salary of `sal`. */
export function engOptions(s: GameState, cc: string, mode: "onsite" | "hybrid" | "remote", sal: number, officeCc?: string): EngOption[] {
  const y = year(s),
    wcc = mode === "remote" ? cc : (officeCc ?? hqCountry(s)),
    out: EngOption[] = [];
  const ent = hasEntity(s, wcc),
    pending = !ent && hasEntity(s, wcc, false);
  out.push({
    eng: "employee",
    ok: ent,
    cost: Math.round(sal * (1 + ssRate(wcc, y))),
    why: ent
      ? ""
      : pending
        ? tr("Your {{v0}} entity isn't ready yet", { v0: CNAME[wcc] ?? wcc })
        : tr("No entity in {{v0}}: register one (Company → Employment), or use an EOR", { v0: CNAME[wcc] ?? wcc }),
    note: tr("Employed by your {{v0}} company: {{v1}}% employer social security, {{v2}}-month probation, local notice and severance.", {
      v0: CNAME[wcc] ?? wcc,
      v1: Math.round(ssRate(wcc, y) * 100),
      v2: probation(wcc),
    }),
  });
  const best = providersNow(s)
    .filter((p) => covers(s, p, wcc))
    .sort((a, b) => feeOf(s, a) - feeOf(s, b))[0];
  out.push({
    eng: "eor",
    ok: !!best && !ent,
    provider: best?.id,
    cost: best ? Math.round(sal * (1 + ssRate(wcc, y)) + feeOf(s, best)) : 0,
    why: ent
      ? tr("You have your own entity there: employ them directly")
      : best
        ? ""
        : y < 1998
          ? ""
          : tr("No provider covers {{v0}} {{v1}}", { v0: CNAME[wcc] ?? wcc, v1: PROVIDERS.some((p) => p.from <= y) ? "yet" : "" }),
    note: best
      ? tr("{{name}} employs them under {{v1}} law for {{v2}}/month on top of pay and social security. No legal risk for you.", {
          name: best.name,
          v1: CNAME[wcc] ?? wcc,
          v2: fmt$(feeOf(s, best)),
        })
      : "",
  });
  const sx = strictness(wcc, y);
  out.push({
    eng: "contractor",
    ok: true,
    cost: Math.round(sal * b2bPremium(wcc, y, "contractor")),
    why: "",
    note: tr("They invoice you; no social security, a month's notice, no severance. {{v0}}{{v1}} is {{v2}} about disguised employment.", {
      v0: mode !== "remote" ? tr("Working in your office like staff: high risk of being ruled a disguised employee. ") : "",
      v1: CNAME[wcc] ?? wcc,
      v2: sx >= 0.7 ? "strict" : sx >= 0.45 ? tr("fairly strict") : "relaxed",
    }),
  });
  out.push({
    eng: "freelance",
    ok: true,
    cost: Math.round(sal * b2bPremium(wcc, y, "freelance")),
    why: "",
    note: tr("A fixed six-month contract (renewable): low legal risk while it stays short, but they leave when it ends unless you renew."),
  });
  return out;
}

// ---------- risk ----------
/** on the managers' ladder, or someone's manager: only a lead can be, so nobody else is looked up */
const runsPeople = (s: GameState, p: Person) =>
  p.track === "mgr" || (!p.founder && leadShare(p) > 0 && s.people.some((x) => x !== p && managerOf(s, x) === p));
/** Yearly chance a contractor is ruled a disguised employee. */
export function riskOf(s: GameState, p: Person) {
  if (!isB2B(s, p)) return 0;
  const cc = workCountry(s, p),
    y = year(s),
    tenure = (s.day - p.hired) / 365;
  const manages = runsPeople(s, p);
  let r = 0.1 * strictness(cc, y) * (tenure > 1 ? 1.5 : 1) * (tenure > 3 ? 1.4 : 1) * (manages ? 2 : 1) * (p.mode !== "remote" ? 2.2 : 1);
  if (engOf(s, p) === "freelance" && tenure < 1) r *= 0.2;
  if (p.cman) r *= 0.6;
  r *= 1 - 0.5 * legalCov(s); // [M124] counsel keeps contracts and practice clean
  return Math.min(0.6, r);
}
/** [#221] Why an inspector might call this person an employee: the parts of riskOf that apply, in words. */
export function riskWhy(s: GameState, p: Person): string[] {
  if (!isB2B(s, p)) return [];
  const cc = workCountry(s, p),
    tenure = (s.day - p.hired) / 365,
    out: string[] = [];
  const manages = runsPeople(s, p);
  if (engOf(s, p) === "freelance")
    out.push(
      tenure < 1
        ? tr("a short freelance contract (under a year) looks like real freelancing")
        : tr("freelancing only for you for over a year, renewed again and again: that looks like a job"),
    );
  else out.push(tr("a contractor working only for you"));
  if (tenure > 3) out.push(tr("with you for over three years"));
  else if (tenure > 1) out.push(tr("with you for over a year"));
  if (manages) out.push(tr("manages people, like an employee would"));
  if (p.mode !== "remote") out.push(tr("works at your office, on your hours"));
  if (strictness(cc, year(s)) >= 0.7) out.push(tr("{{country}} inspects disguised employment strictly", { country: tr(CNAME[cc] ?? cc) }));
  if (p.cman) out.push(tr("contractor-management platform: lower risk"));
  if (legalCov(s) > 0) out.push(tr("your legal counsel keeps the paperwork clean: lower risk"));
  return out;
}
/** What a finding would cost: back social security (up to four years) plus a 30% fine. */
export function exposureOf(s: GameState, p: Person) {
  const cc = workCountry(s, p),
    months = Math.min(48, Math.max(1, (s.day - p.hired) / 30.4));
  return Math.round(p.salary * ssRate(cc, year(s)) * months * (1.3 - 0.25 * legalCov(s))); // counsel negotiates the fine down
}

// ---------- actions ----------
export function openEntity(s: GameState, cc: string): string {
  if (!s.company) return tr("Register your company first.");
  if (!hasCities(cc)) return "";
  s.entities ??= baseEntities(s).map((e) => ({ ...e }));
  if (s.entities.some((e) => e.cc === cc)) return tr("You already have an entity in {{v0}}.", { v0: CNAME[cc] ?? cc });
  const cost = entitySetupCost(cc, s);
  if (s.cash < cost) return tr("Setting up in {{v0}} costs {{v1}}.", { v0: CNAME[cc] ?? cc, v1: fmt$(cost) });
  if (SANCTIONED(cc, year(s))) return tr("Sanctions: you can't set up a company in {{v0}}.", { v0: CNAME[cc] ?? cc });
  return renderMessage(registerEntity(s, cc, cost));
}
const hasCities = (cc: string) => CITIES.some((c) => c.cc === cc);
const canOpen = (s: GameState, cc: string) => hasCities(cc) && !SANCTIONED(cc, year(s));
/** pays for the paperwork and starts it */
function registerEntity(s: GameState, cc: string, cost: number): FeedMessage {
  spend(s, "Admin|Entity set-up", cost, `Registering a subsidiary in ${CNAME[cc] ?? cc}`);
  const days = entitySetupDays(s, cc);
  s.entities!.push({ cc, kind: "sub", opened: s.day, ready: s.day + days });
  return feedMsg("Registering your {{v0}} subsidiary: about {{days}} days, then {{v2}} a month to keep it.", {
    v0: CNAME[cc] ?? cc,
    days,
    v2: fmt$(entityMonthly(cc)),
  });
}
export function closeEntity(s: GameState, cc: string): string {
  s.entities ??= baseEntities(s).map((e) => ({ ...e }));
  const e = s.entities.find((x) => x.cc === cc);
  if (!e || e.kind === "hq") return "";
  const staff = s.people.filter((p) => !p.founder && engOf(s, p) === "employee" && workCountry(s, p) === cc).length;
  if (staff)
    return tr("{{staff}} {{v1}} employed there: move them first.", { staff, v1: staff === 1 ? tr("person is") : tr("people are") });
  if (s.offices.some((o) => cityById(o.city)?.cc === cc)) return tr("You still have an office there.");
  const cost = Math.round(entitySetupCost(cc, s) * 0.6);
  spend(s, "Admin|Entity set-up", cost, `Winding up the ${CNAME[cc] ?? cc} subsidiary`);
  s.entities = s.entities.filter((x) => x !== e);
  return tr("{{v0}} subsidiary wound up ({{v1}}).", { v0: CNAME[cc] ?? cc, v1: fmt$(cost) });
}
/** Make sure there's an entity in a country you're opening an office in (registered on the spot, if you can afford it). */
export function ensureEntity(s: GameState, cc: string): FeedMessage | null {
  if (!s.company || hasEntity(s, cc, false)) return null;
  if (!s.entities) s.entities = baseEntities(s).map((e) => ({ ...e }));
  if (hasEntity(s, cc, false)) return null;
  // [#380] nothing can be registered under sanctions, or where the game has no city
  if (!canOpen(s, cc)) return null;
  const cost = entitySetupCost(cc, s);
  return s.cash < cost ? null : registerEntity(s, cc, cost);
}
export function eorPlan(s: GameState, id: string, plan: "monthly" | "annual" | "close"): string {
  const pv = providerById(id);
  if (!pv || pv.from > year(s)) return "";
  s.eorAcc ??= {};
  if (plan === "close") {
    if (eorHeads(s, id))
      return eorHeads(s, id) === 1
        ? tr("One person is employed through {{name}}.", { name: pv.name })
        : tr("{{v0}} people are employed through {{name}}.", { v0: eorHeads(s, id), name: pv.name });
    delete s.eorAcc[id];
    return tr("{{name}} account closed.", { name: pv.name });
  }
  const seats = Math.max(3, eorHeads(s, id));
  s.eorAcc[id] = {
    since: s.eorAcc[id]?.since ?? s.day,
    plan,
    seats: plan === "annual" ? seats : undefined,
    until: plan === "annual" ? s.day + 365 : undefined,
  };
  return plan === "annual"
    ? tr("{{name}}: annual plan for {{seats}} seats at {{v2}} each a month (−15%), for a year.", {
        name: pv.name,
        seats,
        v2: fmt$(feeOf(s, pv, seats)),
      })
    : tr("{{name}}: pay as you go, {{v1}} a person a month.", { name: pv.name, v1: fmt$(feeOf(s, pv)) });
}
/** Change how someone is engaged (a new contract). */
export function setEng(s: GameState, pid: string, eng: Eng, provider?: string): string {
  const p = s.people.find((x) => x.id === pid);
  if (!p || p.founder) return "";
  const cc = p.mode === "remote" ? p.cc : workCountry(s, { office: p.office });
  const was = engOf(s, p);
  if (eng === "employee" && !hasEntity(s, cc))
    return tr("You need an entity in {{v0}} to employ {{v1}} directly.", { v0: CNAME[cc] ?? cc, v1: firstName(p) });
  if (eng === "eor") {
    const pv =
      providerById(provider) ??
      providersNow(s)
        .filter((x) => covers(s, x, cc))
        .sort((a, b) => feeOf(s, a) - feeOf(s, b))[0];
    if (!pv || !covers(s, pv, cc)) return tr("No provider covers {{v0}}.", { v0: CNAME[cc] ?? cc });
    s.eorAcc ??= {};
    s.eorAcc[pv.id] ??= { since: s.day, plan: "monthly" };
    p.eor = pv.id;
  } else p.eor = undefined;
  // B2B rates include their own social security: moving to a payroll contract converts it back (and the reverse)
  const y = year(s);
  if (["contractor", "freelance"].includes(was) && (eng === "employee" || eng === "eor"))
    p.salary = Math.round(p.salary / b2bPremium(cc, y, was as Eng) / 50) * 50;
  if ((was === "employee" || was === "eor") && (eng === "contractor" || eng === "freelance"))
    p.salary = Math.round((p.salary * b2bPremium(cc, y, eng)) / 50) * 50;
  p.eng = eng;
  p.until = eng === "freelance" ? s.day + 182 : undefined;
  if (eng !== "contractor" && eng !== "freelance") p.cman = undefined;
  return tr("{{v0}}: now {{v1}}{{v2}}, {{v3}} a month.", {
    v0: firstName(p),
    v1: engLower(eng),
    v2: eng === "eor" ? ` (${providerById(p.eor)!.name})` : "",
    v3: fmt$(p.salary),
  });
}
export function setCman(s: GameState, pid: string, provider?: string): string {
  const p = s.people.find((x) => x.id === pid),
    pv = providerById(provider);
  if (!p) return "";
  if (provider && (!pv?.cm || pv.from > year(s))) return "";
  p.cman = pv?.id;
  return pv
    ? tr("{{v0}}'s contract now runs through {{name}} ({{v2}}/month): compliant paperwork, lower risk.", {
        v0: firstName(p),
        name: pv.name,
        v2: fmt$(pv.cm),
      })
    : tr("{{v0}}: back to your own contract.", { v0: firstName(p) });
}
export function renewFreelance(s: GameState, pid: string): string {
  const p = s.people.find((x) => x.id === pid);
  if (!p || engOf(s, p) !== "freelance") return "";
  p.until = Math.max(p.until ?? s.day, s.day) + 182;
  return tr("{{v0}}'s contract renewed for six months.", { v0: firstName(p) });
}

/** [#221] Daily: a freelance contract that ends in a month, and again in a week, asks you in the mail: renew or let it end. */
export function freelanceNotices(s: GameState) {
  for (const p of s.people) {
    if (p.founder || p.until == null || engOf(s, p) !== "freelance") continue;
    if (s.delegate.employment && hrCan(s)) continue; // HR renews them
    if (p.until - s.day !== 30 && p.until - s.day !== 7) continue;
    feed(
      s,
      "decision",
      feedMsg("{{v0}}'s contract ends in {{v1}} days", { v0: firstName(p), v1: p.until - s.day }),
      feedMsg("{{name}}'s freelance contract ends on {{date}}. Renew it for six months, or let it end and they leave.", {
        name: p.name,
        date: dateStr(s, p.until),
      }),
      [
        { label: feedMsg("Renew for six months"), action: { t: "renewFreelance", id: p.id } },
        { label: feedMsg("Let it end"), action: { t: "noop" } },
      ],
    );
  }
}

/** [M124] Legal coverage, 0–1: about one in-house lawyer per 150 staff (ACC benchmarks: ≈0.5–1 per 100 at tech firms).
 *  Good counsel matters: the best lawyer's skill scales the team's effective coverage. */
export function legalCov(s: GameState) {
  const n = s.people.filter((p) => !p.founder).length,
    d = deptCap(s, "legal");
  if (!n || !d.cap) return 0;
  const coverage = clamp((d.cap * 150) / Math.max(10, n), 0, 1),
    quality = 0.5 + 0.5 * d.best;
  return coverage * quality;
}
/** Who can handle employment paperwork: HR (a recruiter) or Legal. */
export const hrCan = (s: GameState) => s.people.some((p) => p.role === "recruiter" || p.role === "lawyer");
/** What the legal team is doing today (their activity line). */
export function legalActivity(s: GameState) {
  const b2b = s.people.filter((p) => isB2B(s, p)).length,
    pend = (s.entities ?? []).filter((e) => e.ready > s.day).length;
  return { kind: "legal", pending: pend, contractors: b2b } as const;
}

// ---------- monthly ----------
/** On the 1st: annual plans renew, inspections, payroll hiccups at weaker providers, freelance contracts ending, and HR's own fixes. */
export function employmentMonth(s: GameState, leave: (p: Person, why: string) => void) {
  const r = rng(s),
    y = year(s);
  for (const [id, acc] of Object.entries(s.eorAcc ?? {}))
    if (acc.plan === "annual" && acc.until != null && s.day >= acc.until) {
      acc.until = s.day + 365;
      acc.seats = Math.max(3, eorHeads(s, id));
    }
  // a move (office closed, relocation, merger) can leave an employee working where you have no entity: put it right
  if (s.entities)
    for (const p of s.people) {
      if (p.founder || engOf(s, p) !== "employee") continue;
      const cc = workCountry(s, p);
      if (hasEntity(s, cc, false)) continue;
      const reg = ensureEntity(s, cc);
      if (reg) {
        feed(
          s,
          "",
          feedMsg("Registered a {{v0}} subsidiary", { v0: CNAME[cc] ?? cc }),
          feedMsg("{{name}} works there now and needs a local employer. {{reg}}", { name: p.name, reg }),
        );
        continue;
      }
      const pv = providersNow(s)
        .filter((x) => covers(s, x, cc))
        .sort((a, b) => feeOf(s, a) - feeOf(s, b))[0];
      if (pv) {
        p.eng = "eor";
        p.eor = pv.id;
        s.eorAcc ??= {};
        s.eorAcc[pv.id] ??= { since: s.day, plan: "monthly" };
      } else p.eng = "contractor";
      feed(
        s,
        "bad",
        feedMsg("{{name}} now works in {{v1}}, where you have no entity", { name: p.name, v1: CNAME[cc] ?? cc }),
        pv
          ? feedMsg("Employed through {{name}} from now on ({{v1}} a month). Register a subsidiary there to employ them directly.", {
              name: pv.name,
              v1: fmt$(feeOf(s, pv)),
            })
          : feedMsg("Moved to a contractor agreement: no EOR provider covers that country yet."),
      );
    }
  for (const p of [...s.people]) {
    if (p.founder) continue;
    const e = engOf(s, p);
    if (e === "eor") {
      const pv = providerById(p.eor);
      if (pv && !r.chance(Math.pow(pv.q, 1 / 3))) {
        p.morale = Math.max(1, p.morale - 6);
        feed(
          s,
          "bad",
          feedMsg("{{name}} got {{v1}}'s pay wrong", { name: pv.name, v1: firstName(p) }),
          feedMsg("A payroll mistake: {{v0}} was paid late or short this month. {{name}} is fixing it, but it hurt (morale −6).", {
            v0: firstName(p),
            name: pv.name,
          }),
        );
      }
    }
    if (e === "contractor" || e === "freelance") {
      if (r.chance(riskOf(s, p) / 12)) {
        const cost = exposureOf(s, p),
          cc = workCountry(s, p);
        spend(s, "Taxes|Labour inspection", cost, `Disguised employment: ${p.name}`);
        const to: Eng | null = hasEntity(s, cc) ? "employee" : providersNow(s).some((x) => covers(s, x, cc)) ? "eor" : null;
        if (to) setEng(s, p.id, to);
        feed(
          s,
          "bad",
          feedMsg("Labour inspection: {{v0}} was a disguised employee", { v0: firstName(p) }),
          feedMsg(
            "{{v0}}'s inspectors ruled that {{name}} works for you like an employee. You pay {{v2}}: back social security and a fine. {{v3}}",
            {
              v0: CNAME[cc] ?? cc,
              name: p.name,
              v2: fmt$(cost),
              v3: to
                ? feedMsg("They're now {{v0}}.", { v0: engLower(to) })
                : feedMsg("With no way to employ them there, the contract ends."),
            },
          ),
        );
        if (!to) leave(p, "contract ended");
        continue;
      }
    }
    if (e === "freelance" && p.until != null) {
      if (s.delegate.employment && hrCan(s) && p.until - s.day < 31) {
        p.until += 182;
        continue;
      }
      if (s.day >= p.until) {
        feed(
          s,
          "",
          feedMsg("{{v0}}'s freelance contract ended", { v0: firstName(p) }),
          feedMsg("{{name}} has moved on. Renew contracts before they end (Company → Employment).", { name: p.name }),
        );
        leave(p, "contract ended");
      }
    }
  }
  // HR runs it: risky contractors get a proper contract; EOR staff move to your own entity once you have one
  if (s.delegate.employment && hrCan(s)) {
    const fixed: FeedMessage[] = [];
    for (const p of s.people) {
      if (p.founder) continue;
      const e = engOf(s, p),
        cc = p.mode === "remote" ? p.cc : workCountry(s, { office: p.office });
      if (e === "contractor" && riskOf(s, p) >= 0.08) {
        const to: Eng | null = hasEntity(s, cc) ? "employee" : providersNow(s).some((x) => covers(s, x, cc)) ? "eor" : null;
        if (to) {
          setEng(s, p.id, to);
          fixed.push(feedMsg("{{name}} → {{to}}", { name: firstName(p), to: engLower(to) }));
        }
      } else if (e === "eor" && hasEntity(s, cc)) {
        setEng(s, p.id, "employee");
        fixed.push(feedMsg("{{name}} → your {{cc}} entity", { name: firstName(p), cc: CNAME[cc] ?? cc }));
      }
    }
    // an annual plan pays off from 3 heads at one provider
    for (const pv of PROVIDERS) {
      const n = eorHeads(s, pv.id);
      if (n >= 3 && s.eorAcc?.[pv.id]?.plan === "monthly") {
        eorPlan(s, pv.id, "annual");
        fixed.push(feedMsg("{{name}}: annual plan", { name: pv.name }));
      }
    }
    // [M124] Legal registers a subsidiary where EOR fees clearly outweigh running your own company
    if (legalCov(s) > 0)
      for (const cc of [...new Set(s.people.filter((p) => engOf(s, p) === "eor").map((p) => p.cc))]) {
        const ppl = s.people.filter((p) => engOf(s, p) === "eor" && p.cc === cc),
          fees = ppl.reduce((a, p) => a + feeOf(s, providerById(p.eor)!), 0);
        if (
          canOpen(s, cc) &&
          ppl.length >= 4 &&
          fees > 1.5 * entityMonthly(cc) &&
          s.cash > 3 * entitySetupCost(cc, s) &&
          !hasEntity(s, cc, false)
        ) {
          openEntity(s, cc);
          fixed.push(feedMsg("a {{cc}} subsidiary for {{n}} people", { cc: CNAME[cc] ?? cc, n: ppl.length }));
        }
      }
    if (fixed.length)
      feed(
        s,
        "",
        feedMsg("{{v0}} sorted out employment contracts", { v0: legalCov(s) > 0 ? feedMsg("Legal") : feedMsg("HR") }),
        feedMsg("{{list}}.", { list: fixed.reduce((a, b) => feedMsg("{{a}}; {{b}}", { a, b })) }),
      );
  }
  void y;
}

/** Contractors at real risk, for alerts. */
export const atRisk = (s: GameState) => s.people.filter((p) => !p.founder && riskOf(s, p) >= 0.08);
