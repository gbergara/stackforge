import { kept, tx } from "../i18n/core";
import { fmt$ } from "./core";
import { worldOf } from "./data/world";
// [M81] Letting someone go without cause, by the labour law of the country where they work, as it stood in that year.
// Total = notice paid in lieu (you let them go today) + statutory severance. Simplified from each country's code; sources
// per country in docs (Engine → Severance). Remote contractors abroad get their contract's notice: one month's fee.
import type { GameState, Person } from "./types";
import { year } from "./core";
import { isContractor, workCountry } from "./ledger";

export interface Severance {
  amt: number;
  law: string;
  parts: string[];
}
const M = (n: number) => n; // months of pay
/** `economic`: a dismissal because the company loses money, which Spanish law prices lower. */
export function severance(s: GameState, p: Person, probation: boolean, economic = false): Severance {
  const m = p.salary,
    d = (m * 12) / 365,
    yrs = Math.max(0, (s.day - p.hired) / 365),
    y = year(s),
    cc = workCountry(s, p),
    big = s.people.length;
  if (probation) return { amt: 0, law: "probation", parts: [tx(kept("On probation: no notice, no severance"))] };
  if (isContractor(s, p))
    return { amt: m, law: kept("their contractor agreement"), parts: [tx(kept("One month's notice under the contract"))] };
  const out: [string, number][] = [];
  const add = (l: string, v: number) => {
    if (v > 0.5) out.push([l, v]);
  };
  let law = "";
  switch (cc) {
    case "ES": {
      law = "Spanish law (Estatuto de los Trabajadores)";
      if (economic) {
        // art. 53.1: objective dismissal for economic reasons. Notice was 30 days until Law 35/2010
        add("20 days' pay per year worked (dismissal for economic reasons), up to 12 months", Math.min(12 * m, 20 * d * yrs));
        add("Notice paid in lieu", (y < 2011 ? 30 : 15) * d);
        break;
      }
      const pre = y < 2012,
        days = pre ? 45 : 33,
        cap = pre ? 42 : 24;
      add(
        `${days} days' pay per year worked (unfair dismissal${pre ? "" : ", since the 2012 reform"}), up to ${cap} months`,
        Math.min(cap * m, days * d * yrs),
      );
      break;
    }
    case "PT": {
      law = "Portuguese Labour Code";
      const days = y < 2012 ? 30 : y < 2013 ? 20 : 12;
      add(
        `${days} days' pay per year worked${y < 2012 ? " (at least 3 months)" : ""}`,
        y < 2012 ? Math.max(3 * m, days * d * yrs) : days * d * yrs,
      );
      add("Notice paid in lieu", (yrs < 1 ? 15 : yrs < 5 ? 30 : yrs < 10 ? 60 : 75) * d);
      break;
    }
    case "PL": {
      law = "Polish Labour Code";
      add("Notice paid in lieu", M(yrs < 0.5 ? 0.5 : yrs < 3 ? 1 : 3) * m);
      if (big >= 20) add("Severance for employer reasons (firms of 20+)", M(yrs < 2 ? 1 : yrs < 8 ? 2 : 3) * m);
      break;
    }
    case "EE": {
      law = "Estonian Employment Contracts Act";
      if (y >= 2009) {
        add("Redundancy compensation", m);
        add("Notice paid in lieu", (yrs < 1 ? 15 : yrs < 5 ? 30 : yrs < 10 ? 60 : 90) * d);
      } else {
        add("Severance (pre-2009 act)", M(yrs < 5 ? 2 : yrs < 10 ? 3 : 4) * m);
        add("Notice paid in lieu", 2 * m);
      }
      break;
    }
    case "UA":
      law = "Ukrainian Labour Code";
      add("Notice paid in lieu (2 months)", 2 * m);
      add("Severance (at least one month's pay)", m);
      break;
    case "DE": {
      law = "German law (BGB §622, KSchG)";
      const n = yrs < 2 ? 0.93 : yrs < 5 ? 1 : yrs < 8 ? 2 : yrs < 10 ? 3 : yrs < 12 ? 4 : 5;
      add("Notice paid in lieu", n * m);
      if (big >= 10 && yrs >= 0.5) add("Customary settlement: half a month per year (KSchG §1a)", 0.5 * m * Math.max(1, Math.round(yrs)));
      break;
    }
    case "FR": {
      law = "French Labour Code";
      add("Notice paid in lieu", (yrs < 0.5 ? 0 : yrs < 2 ? 1 : 2) * m);
      const need = y >= 2017 ? 8 / 12 : 1;
      if (yrs >= need) {
        const a =
          y >= 2017
            ? 0.25 * Math.min(10, yrs) + (1 / 3) * Math.max(0, yrs - 10)
            : y >= 2008
              ? 0.2 * yrs + (2 / 15) * Math.max(0, yrs - 10)
              : 0.1 * yrs;
        add("Legal dismissal indemnity", a * m);
      }
      break;
    }
    case "GB": {
      law = "UK Employment Rights Act";
      const cap = (350 + (y - 1998) * 17) * 1.15;
      add("Notice: a week per year worked", (Math.max(1, Math.min(12, Math.floor(yrs))) * m * 12) / 52);
      if (yrs >= 2) add("Statutory redundancy pay (capped weekly pay)", Math.min(20, Math.floor(yrs)) * Math.min((m * 12) / 52, cap));
      break;
    }
    case "IT": {
      law = "Italian law (Jobs Act from 2015)";
      add("Notice paid in lieu", m);
      add("TFR (deferred pay owed on any exit)", 0.0691 * 12 * m * yrs);
      const [k, lo, hi] = y < 2015 ? [2.5, 5, 14] : y < 2018 ? [2, 4, 24] : [2, 6, 36];
      add("Indemnity for unjustified dismissal", Math.min(hi, Math.max(lo, k * yrs)) * m);
      break;
    }
    case "RO":
      law = "Romanian Labour Code";
      add("Notice paid in lieu (20 working days)", m);
      break;
    case "IN":
      law = "Indian Industrial Disputes Act";
      add("Notice paid in lieu", m);
      add("Retrenchment compensation: 15 days per year", 15 * d * yrs);
      if (yrs >= 5) add("Gratuity: 15 days per year (after 5 years)", 15 * d * yrs);
      break;
    case "MX":
      law = "Mexican Federal Labour Law";
      add("Constitutional indemnity: 3 months", 3 * m);
      add("20 days per year worked", 20 * d * yrs);
      add("Seniority premium: 12 days per year", 12 * d * yrs);
      break;
    case "AR": {
      law = "Argentine Employment Contract Law";
      const x = y >= 2020 && y < 2022 ? 2 : 1;
      add(`One month per year worked${x > 1 ? " (doubled during the 2020–21 emergency)" : ""}`, x * Math.max(1, Math.round(yrs)) * m);
      add("Notice paid in lieu", (yrs < 5 ? 1 : 2) * m);
      break;
    }
    case "BR":
      law = "Brazilian CLT";
      add("Notice: 30 days + 3 per year (since 2011)", (30 + (y >= 2011 ? Math.min(60, 3 * Math.floor(yrs)) : 0)) * d);
      add("40% fine on their FGTS fund", 0.4 * 0.08 * (13.33 * m) * yrs);
      break;
    case "NG":
      law = "Nigerian Labour Act";
      add("Notice paid in lieu", (yrs < 2 ? 0.25 : yrs < 5 ? 0.5 : 1) * m);
      break;
    default: {
      const w = worldOf(cc);
      if (w) {
        law = w.sev(yrs, m, d, y, add);
        break;
      }
      law = kept("local law");
      add("One month per year worked", Math.max(1, Math.floor(yrs)) * m);
    }
  }
  return {
    amt: Math.round(out.reduce((a, [, v]) => a + v, 0)),
    law,
    // only read where one person's exit is shown: a big company adds up thousands of these
    get parts() {
      return out.map(([l, v]) => `${tx(l)}: ${fmt$(v)}`);
    },
  };
}
