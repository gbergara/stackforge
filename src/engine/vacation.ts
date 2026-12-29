import { feedMsg, renderMessage, type FeedText } from "../i18n/messages";
import { tr } from "../i18n/core";
import { worldOf } from "./data/world";
// Paid holidays: 30 calendar days a year in Spain (Estatuto de los Trabajadores, art. 38) ≈ 22 working days.
// Requests arrive as a non-homogeneous Poisson process with a seasonal intensity (peaks in August and at Christmas).
import type { GameState, Person } from "./types";
import { MONTHS, dateOf, dateStr, feed, firstName, rng, teamOf, year, DIGEST_AT, daysBetween } from "./core";
import { clamp } from "./models";
import { dowIsWeekday, workPlace } from "./people";
import { delegatedVacation } from "./leadership";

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

export function vacationTick(s: GameState) {
  const d = dateOf(s);
  if (d.getMonth() === 0 && d.getDate() === 1) {
    if (s.employment) {
      const lost = jobHolidaysAt(s, -1);
      if (lost > 0)
        feed(
          s,
          "bad",
          feedMsg("You lost {{lost}} day{{v1}} of holiday", { lost, v1: lost === 1 ? "" : "s" }),
          feedMsg("You didn't take them in {{v0}}. This year you get {{VAC_DAYS}} again: book some early.", {
            v0: d.getFullYear() - 1,
            VAC_DAYS,
          }),
        );
    }
    for (const p of s.people) {
      const unused = vacAllow(s, p) - (p.vacUsed ?? 0);
      if (!p.founder && unused > 6) {
        p.morale = clamp(p.morale - 5, 1, 100);
        feed(
          s,
          "bad",
          feedMsg("{{v0}} never took {{unused}} days of holiday", { v0: firstName(p), unused }),
          feedMsg("People who don't rest burn out. Encourage them to book time off."),
        );
      }
      p.vacUsed = 0;
    }
  }
  const r = rng(s);
  for (const p of s.people) {
    if (p.vac && s.day > p.vac.to) {
      p.vacUsed = (p.vacUsed ?? 0) + p.vac.days;
      p.vacEnd = s.day;
      p.vac = undefined;
      p.morale = clamp(p.morale + 4, 1, 100);
    }
    if (p.vacReq && s.day >= p.vacReq.from) {
      // nobody answered before the start date: the request lapses, and being ignored stings
      p.vacReq = undefined;
      p.morale = clamp(p.morale - 3, 1, 100);
      closeVacMsgs(s, p.id);
      feed(
        s,
        "bad",
        feedMsg("{{v0}}'s holiday request lapsed", { v0: firstName(p) }),
        feedMsg("Nobody answered before the start date, so they stayed at work. Answer requests or delegate them to team leads."),
      );
    }
    if (!dowIsWeekday(s) || !r.chance(vacLambda(s, p))) continue;
    const days = Math.min(vacLeft(p, s), r.chance(0.55) ? 5 : 10);
    const from = s.day + r.int(10, 35);
    p.vacReq = { from, days };
    if (delegatedVacation(s, p)) continue;
    const t = teamOf(s, p.id);
    const away = t
      ? t.members.filter((id) => {
          const x = s.people.find((q) => q.id === id);
          return x && x !== p && x.vac && x.vac.from <= from + calDays(days) && x.vac.to >= from;
        }).length
      : 0;
    feed(
      s,
      "decision",
      feedMsg("{{v0}} asks for {{days}} days off", { v0: firstName(p), days }),
      feedMsg("From {{v0}}{{v1}}. {{v2}} days of holiday left this year.{{v3}}", {
        v0: dateStr(s, from),
        v1: d.getMonth() >= 5 && d.getMonth() <= 7 ? feedMsg(" for the summer") : "",
        v2: vacLeft(p, s) + days,
        v3: away
          ? feedMsg(" {{away}} other{{v1}} on {{name}} will be away then too.", { away, v1: away > 1 ? "s" : "", name: t!.name })
          : "",
      }),
      [
        { label: feedMsg("Approve"), action: { t: "vacation", id: p.id, choice: "ok" } },
        { label: feedMsg("Ask for two weeks later"), action: { t: "vacation", id: p.id, choice: "move" } },
        { label: feedMsg("Refuse"), action: { t: "vacation", id: p.id, choice: "no" } },
      ],
    );
    // [#31] in a big company, holiday requests pile up: suggest handing them to the team leads, once
    if (!s.vacNudged && s.people.length >= DIGEST_AT && s.people.filter((x) => x.vacReq).length >= 4) {
      s.vacNudged = true;
      feed(
        s,
        "",
        feedMsg("Holiday requests are piling up"),
        feedMsg(
          "{{n}} people are waiting for an answer. Team leads can answer holiday requests for you: Team → Organization → Delegate to managers.",
          { n: s.people.filter((x) => x.vacReq).length },
        ),
      );
    }
  }
}

export const answerVacation = (s: GameState, id: string, choice: "ok" | "move" | "no") => renderMessage(vacationAnswer(s, id, choice));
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
/** Holidays left from last year's allowance, evaluated yesterday (on 1 Jan, before the reset). */
function jobHolidaysAt(s: GameState, dd: number) {
  s.day += dd;
  try {
    return jobHolidays(s).left;
  } finally {
    s.day -= dd;
  }
}
/** [M61] Rest and morale: a holiday lifts morale while it lasts, and the glow fades over about a month (de Bloom et al. 2009). */
export function holidayGlow(s: GameState, p: Person): number {
  if (onVacation(s, p)) return 8;
  if (p.vacEnd == null) return 0;
  const k = s.day - p.vacEnd;
  return k >= 0 && k < 30 ? Math.round(6 * (1 - k / 30)) : 0;
}
export function founderVacation(s: GameState, days: number): string {
  const p = s.people.find((x) => x.founder);
  if (!p) return "";
  if (p.vac) return tr("You already have time off booked.");
  if (s.employment) {
    const h = jobHolidays(s);
    if (days > h.left)
      return h.left
        ? tr("You have {{left}} day{{v1}} of holiday left this year.", { left: h.left, v1: h.left === 1 ? "" : "s" })
        : tr("No holidays left this year.");
    p.vac = { from: s.day + 1, to: s.day + calDays(days), days };
    return tr("{{client}} approved {{days}} day{{v2}} off from tomorrow. Paid, as always.", {
      client: s.employment.client,
      days,
      v2: days === 1 ? "" : "s",
    });
  }
  p.vac = { from: s.day + 1, to: s.day + calDays(days), days };
  return tr("Out of office from tomorrow for {{days}} working days. Client deadlines still run.", { days });
}
export const monthName = (m: number) => MONTHS[m];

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

/** [M84] Company closure (e.g. two weeks in August, or Christmas week): everyone takes the same days off from their
 * allowance. Common in Spain, Italy and France (fermeture annuelle). People with fewer days left take what they have;
 * pending requests that fall inside are absorbed. Shared rest is worth a little more than scattered days (+2 morale). */
export function companyClosure(s: GameState, from: number, days: number): string {
  if (from <= s.day) return tr("Pick a date in the future.");
  if (days < 1 || days > 15) return tr("Between 1 and 15 working days.");
  const to = from + calDays(days) - 1;
  let n = 0;
  const short: string[] = [];
  for (const p of s.people) {
    if (p.notice && p.notice <= to) continue;
    if (p.founder) {
      if (!p.vac && !s.employment) {
        p.vac = { from, to, days };
        n++;
      }
      continue;
    }
    if (p.vac && p.vac.to >= from && p.vac.from <= to) continue;
    if (p.vacReq && p.vacReq.from >= from && p.vacReq.from <= to) {
      p.vacReq = undefined;
      closeVacMsgs(s, p.id);
    }
    const d = Math.min(days, vacLeft(p, s));
    if (d <= 0) {
      short.push(firstName(p));
      continue;
    }
    if (p.vac) continue; // one booking at a time; they'll still be away on their own dates
    p.vac = { from, to: from + calDays(d) - 1, days: d };
    p.morale = clamp(p.morale + 2, 1, 100);
    n++;
    if (d < days) short.push(firstName(p));
  }
  return tr("Company closed {{v0}} – {{v1}}: {{n}} {{v3}} off.{{v4}} Client deadlines still run.", {
    v0: dateStr(s, from),
    v1: dateStr(s, to),
    n,
    v3: n === 1 ? "person" : "people",
    v4: short.length ? tr(" {{v0}} didn't have enough days left and will be back earlier.", { v0: short.join(", ") }) : "",
  });
}
