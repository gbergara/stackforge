import { feedMsg, type FeedText } from "../i18n/messages";
import { worldOf } from "./data/world";
// Paid holidays: 30 calendar days a year in Spain (Estatuto de los Trabajadores, art. 38) ≈ 22 working days.
// Requests arrive as a non-homogeneous Poisson process with a seasonal intensity (peaks in August and at Christmas).
import type { GameState, Person } from "./types";
import { dateOf, dateStr, firstName, year, daysBetween } from "./core";
import { clamp } from "./models";
import { workPlace } from "./people";

export const VAC_DAYS = 22;
/** [M84] Statutory paid holiday by country, in working days on a 5-day week (legal minimums; calendar-day laws × 5/7).
 * ES Estatuto art. 38 (30 cal.) · PT Código do Trabalho art. 238 · FR Code du travail L3141-3 (5 weeks) · DE BUrlG §3 (24 Werktage)
 * · GB Working Time Regs 1998 (3 weeks, 4 from 1999; bank holidays on top) · IT D.Lgs 66/2003 · PL Kodeks pracy art. 154 (20; 26 after 10 years)
 * · EE Töölepingu seadus (28 cal.) · UA Law on Leave 1996 (24 cal.) · RO Codul muncii · IN Shops & Establishments Acts (~15)
 * · MX LFT art. 76 (6 days, 12 from 2023) · AR LCT art. 150 (14 cal.) · BR CLT art. 130 (30 cal.) · NG Labour Act s.18 (6). */
export function vacAllow(s: GameState, p: Person): number {
  const cc = workPlace(s, p).cc,
    y = year(s),
    yrs = (s.day - (p.hired ?? 0)) / 365;
  const T: Record<string, number> = {
    ES: 22,
    PT: 22,
    FR: 25,
    DE: 20,
    GB: y < 1999 ? 15 : 20,
    IT: 20,
    PL: yrs >= 10 ? 26 : 20,
    EE: 20,
    UA: 17,
    RO: 20,
    IN: 15,
    MX: y >= 2023 ? 12 : 6,
    AR: 10,
    BR: 22,
    NG: 6,
  };
  const w = worldOf(cc);
  return T[cc] ?? (w ? (typeof w.vac === "number" ? w.vac : w.vac(y)) : VAC_DAYS);
}
/** Relative request intensity by month (Jan..Dec). */
export const SEASON = [0.5, 0.5, 0.8, 1, 0.8, 1.2, 2.2, 3.5, 0.9, 0.7, 0.6, 2.0];
const BASE = 3.2 / 250; // ≈ 3 requests a year per person on a flat calendar

export const calDays = (work: number) => Math.ceil((work * 7) / 5);
export const onVacation = (s: GameState, p: Person) => !!p.vac && s.day >= p.vac.from && s.day <= p.vac.to;
export const vacLeft = (p: Person, s?: GameState) =>
  (s ? vacAllow(s, p) : VAC_DAYS) - (p.vacUsed ?? 0) - (p.vac ? p.vac.days : 0) - (p.vacReq ? p.vacReq.days : 0);

/** [M41] daily request intensity λ(t) = base × season(month) × remaining share × (2 if tired). */
export function vacLambda(s: GameState, p: Person) {
  if (p.founder || p.internUntil != null || p.vac || p.vacReq || p.notice) return 0;
  const left = vacLeft(p, s);
  if (left < 3) return 0;
  return BASE * SEASON[dateOf(s).getMonth()] * (left / vacAllow(s, p)) * (p.fatigue > 60 ? 2 : 1);
}
export function vacationAnswer(s: GameState, id: string, choice: "ok" | "move" | "no"): FeedText {
  const p = s.people.find((x) => x.id === id);
  if (!p?.vacReq) return "";
  const q = p.vacReq;
  p.vacReq = undefined;
  closeVacMsgs(s, p.id);
  if (choice === "no") {
    p.morale = clamp(p.morale - 6, 1, 100);
    return feedMsg("{{v0}} isn't happy about it.", { v0: firstName(p) });
  }
  if (choice === "move") {
    q.from += 14;
    p.morale = clamp(p.morale - 2, 1, 100);
  }
  p.vac = { from: q.from, to: q.from + calDays(q.days) - 1, days: q.days };
  return feedMsg("{{v0}} is off {{v1}} – {{v2}}.", { v0: firstName(p), v1: dateStr(s, p.vac.from), v2: dateStr(s, p.vac.to) });
}

/** You can take time off too: fatigue falls fast when hours are zero (Banister). */
/** [M61] Holidays at a job: 22 working days a year (ET art. 38), pro rata for the part of this year you're employed. */
export function jobHolidays(s: GameState) {
  const e = s.employment,
    p = s.people.find((x) => x.founder);
  if (!e || !p) return { total: 0, left: 0 };
  const d = dateOf(s),
    jan1 = s.day - daysBetween(new Date(d.getFullYear(), 0, 1), d);
  const start = Math.max(e.since, jan1),
    yearDays = jan1 + 365 - start;
  const total = Math.round((VAC_DAYS * yearDays) / 365);
  return { total, left: Math.max(0, total - (p.vacUsed ?? 0) - (p.vac ? p.vac.days : 0)) };
}
/** [M61] Rest and morale: a holiday lifts morale while it lasts, and the glow fades over about a month (de Bloom et al. 2009). */
export function holidayGlow(s: GameState, p: Person): number {
  if (onVacation(s, p)) return 8;
  if (p.vacEnd == null) return 0;
  const k = s.day - p.vacEnd;
  return k >= 0 && k < 30 ? Math.round(6 * (1 - k / 30)) : 0;
}

/** Mark a person's open holiday-request messages as answered (answered from the calendar, or lapsed). */
export function closeVacMsgs(s: GameState, id: string) {
  for (const f of s.feed)
    if (
      f.choices &&
      !f.done &&
      f.choices.some((c) => (c.action as { t: string; id?: string }).t === "vacation" && (c.action as { id?: string }).id === id)
    )
      f.done = true;
}
