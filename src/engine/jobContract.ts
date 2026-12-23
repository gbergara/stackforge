// [#95] Your job as a contract: what you signed (place, hours, probation, pay in how many payments), what you get each
// month (a payslip from the country's income tax and employee social security), what it costs your employer, the
// notice you give when you resign, and what they'd owe you if they let you go (the country's severance law).
// Resigning works as it does in real life: you give notice and keep working until your last day, or you walk out
// today and the notice you didn't give comes off your final pay.
import { feedMsg } from "../i18n/messages";
import { tr } from "../i18n/core";
import type { GameState, Person } from "./types";
import { feed, year } from "./core";
import { cityById, homeCityOf } from "./data/offices";
import { probation } from "./data/probation";
import { paysAYear, resignNotice } from "./data/jobLaw";
import { personalTax } from "./pit";
import { ssRate } from "./data/countries";
import { employerHours } from "./people";
import { severance } from "./labour";
import { jobHolidays } from "./vacation";
import { quitJob } from "./contracts";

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
export type JobContract = NonNullable<ReturnType<typeof jobContract>>;

/** give notice: you keep working (and being paid) until your last day */
export function resign(s: GameState): string {
  const c = jobContract(s);
  if (!c || !s.employment) return "";
  if (s.employment.leaving != null) return tr("You've already handed in your notice.");
  if (!c.notice.days) {
    quitJob(s);
    return "";
  }
  s.employment.leaving = s.day + c.notice.days;
  feed(
    s,
    "",
    feedMsg("You handed in your notice at {{client}}", { client: s.employment.client }),
    feedMsg("Your last day is in {{days}} days. You keep working and being paid until then.", { days: c.notice.days }),
    undefined,
    s.employment.client,
  );
  return "";
}
export function withdrawNotice(s: GameState): string {
  if (s.employment) s.employment.leaving = undefined;
  return "";
}
/** walk out today: the notice you didn't work comes off your final pay */
export function leaveNow(s: GameState): string {
  const c = jobContract(s),
    e = s.employment;
  if (!c || !e) return "";
  const owed = e.leaving != null ? Math.max(0, e.leaving - s.day) : c.notice.days;
  if (owed > 0) e.accrued = (e.accrued ?? 0) - (owed * c.month.net * 12) / 365;
  quitJob(s);
  return "";
}
/** daily: your last day comes */
export function noticeTick(s: GameState) {
  const e = s.employment;
  if (e?.leaving != null && s.day >= e.leaving) quitJob(s);
}
