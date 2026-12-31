import type { GameState, Person } from "./types";
import { year } from "./core";
import { cityById, homeCityOf } from "./data/offices";
import { probation } from "./data/probation";
import { paysAYear, resignNotice } from "./data/jobLaw";
import { personalTax } from "./pit";
import { ssRate } from "./data/countries";
import { employerHours } from "./people";
import { severance } from "./labour";
import { jobHolidays } from "./vacation";

/** where the job is (the employer's city), for its labour law and tax */
export const jobCity = (s: GameState) => cityById(s.employment?.city ?? homeCityOf(s));
export function jobContract(s: GameState) {
  const e = s.employment;
  if (!e) return null;
  const city = jobCity(s),
    cc = city.cc,
    y = year(s),
    yrs = Math.max(0, (s.day - e.since) / 365);
  const probM = e.intern ? 0 : probation(cc),
    probEnd = e.since + Math.round(probM * 30.4),
    onProb = s.day < probEnd;
  const gross = e.salary * 12,
    t = personalTax(cc, y, gross),
    pays = paysAYear(cc);
  const notice = resignNotice(cc, yrs);
  // what they'd owe you if they let you go: the severance law for someone in your seat
  const sev = severance(s, { salary: e.salary, hired: e.since, cc, eng: "eor", founder: false } as unknown as Person, onProb);
  return {
    cc,
    city: city.l,
    remote: !!e.remote,
    since: e.since,
    type: e.intern ? "internship" : "permanent",
    probMonths: probM,
    probEnd,
    onProb,
    weekHours: Math.round(employerHours(s) * 5) || 40,
    gross,
    pays,
    perPay: Math.round(gross / pays),
    month: {
      gross: e.salary,
      ss: Math.round(t.ss / 12),
      tax: Math.round((t.tax + t.levy) / 12),
      net: Math.round(t.net / 12),
    },
    employerSS: Math.round(gross * ssRate(cc, y)),
    nextReview: e.raiseAt,
    reviews: e.reviews ?? 0,
    holidays: jobHolidays(s),
    notice: { days: onProb ? 0 : notice.days, law: onProb ? "On probation: either side can end it without notice" : notice.law },
    severance: sev,
    leaving: e.leaving,
  };
}
