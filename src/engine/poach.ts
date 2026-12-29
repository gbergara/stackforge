import { ncShield } from "./clauses";
import { feedMsg, renderMessage, type FeedText } from "../i18n/messages";
import { delegatedPoach } from "./leadership";
import { poacher } from "./founders";
// [M87] Competing offers. Good people paid low in their range get approached by recruiters, more so in hot markets.
// Monthly hazard h = 0.012 × e^(4·heat) × (1.8 if top performer, 1.3 if strong) × (2 if under P25, 1 if under P50, 0.3 otherwise)
// × (1.5 if senior or above). The offer lands at P60–P80 of their market. You can match it, meet them halfway (they
// accept with a logistic chance in how much of the gap you close), or let them go. No answer in 7 days = they take it.
// Search-and-matching view of on-the-job search: Burdett & Mortensen (1998), Wage differentials, employer size, and
// unemployment; counter-offers: Barron, Berger & Black (2006). Retention payoff: Boushey & Glynn (2012), the cost of
// replacing an employee ≈ 20% of a year's pay.
import type { GameState, Person } from "./types";
import { feed, fmt$, rng } from "./core";
import { clamp } from "./models";
import { heat, marketRole, payWhere, percentileIn, bandOf } from "./wages";
import { isManagement } from "./data/people";
import { firstName, logCareer, perfOf, titleOf, workPlace } from "./people";

const RIVALS = [
  "Nubetec",
  "Datalia",
  "Pixelmar",
  "Kodaro",
  "Vantix",
  "Lumbra Software",
  "Orbe Digital",
  "Quantia",
  "Telaris",
  "Brisa Labs",
  "Nexora",
  "Sendero Tech",
  "Cobalto",
  "Mirador Systems",
  "Ferrovia Data",
  "Alto Cloud",
];

export function poachHazard(s: GameState, p: Person) {
  if (p.founder || p.notice || p.poach || p.internUntil != null || s.day - p.hired < 180) return 0;
  const mgr = isManagement(p.track, p.level),
    med = marketRole(s, payWhere(s, p), p.role, p.level, s.day, false, mgr),
    pc = percentileIn(p.salary, med, p.level, mgr),
    pf = perfOf(s, p)?.pct ?? 0.5;
  const h = heat(s, workPlace(s, p).cc).v;
  return (
    ncShield(s, p) *
    Math.min(
      0.15,
      0.012 *
        Math.exp(4 * h) *
        (pf >= 0.85 ? 1.8 : pf >= 0.55 ? 1.3 : 0.8) *
        (pc < 0.25 ? 2 : pc < 0.5 ? 1 : 0.3) *
        (p.level >= 2 ? 1.5 : 1),
    )
  );
}

export function poachTick(s: GameState) {
  for (const p of s.people) {
    if (p.poach && s.day >= p.poach.until) {
      const by = p.poach.by;
      p.poach = undefined;
      p.notice = s.day + 14;
      p.leftFor = by;
      logCareer(s, p, "notice", `Took an offer from ${by}`);
      closePoachMsgs(s, p.id);
      feed(
        s,
        "bad",
        feedMsg("{{name}} accepted {{by}}'s offer", { name: p.name, by }),
        feedMsg("Nobody answered, so they took it. They leave in 14 days."),
      );
    }
  }
  if (s.day % 30 !== 21 || !s.company) return;
  const r = rng(s);
  for (const p of s.people) {
    if (!r.chance(poachHazard(s, p))) continue;
    const mgr = isManagement(p.track, p.level),
      med = marketRole(s, payWhere(s, p), p.role, p.level, s.day, false, mgr),
      b = bandOf(med, p.level, mgr);
    const sal = Math.max(Math.round((p.salary * 1.08) / 50) * 50, Math.round((b.p50 + (b.p75 - b.p50) * r.range(0.4, 1.3)) / 50) * 50);
    const by = poacher(s, r)?.name ?? r.pick(RIVALS),
      half = Math.round((p.salary + sal) / 2 / 50) * 50;
    p.poach = { sal, by, until: s.day + 7 };
    if (
      delegatedPoach(
        s,
        p,
        (x) => poachAcceptP(p, x),
        (x) => poachAnswer(s, p.id, x),
      )
    )
      continue;
    feed(
      s,
      "decision",
      feedMsg("{{by}} wants {{name}}", { by, name: firstName(p) }),
      feedMsg(
        "{{v0}}. {{by}} offered {{v2}} a month (+{{v3}}%); you pay {{v4}}, the market median is {{v5}}. They'll decide within 7 days. Replacing them costs about {{v6}} in hiring and lost output.",
        {
          v0: titleOf(p),
          by,
          v2: fmt$(sal),
          v3: Math.round((sal / p.salary - 1) * 100),
          v4: fmt$(p.salary),
          v5: fmt$(med),
          v6: fmt$(p.salary * 12 * 0.2),
        },
      ),
      [
        { label: feedMsg("Match {{v0}}", { v0: fmt$(sal) }), action: { t: "poach", id: p.id, sal } },
        {
          label: feedMsg("Meet halfway {{v0}} ({{v1}}%)", { v0: fmt$(half), v1: Math.round(poachAcceptP(p, half) * 100) }),
          action: { t: "poach", id: p.id, sal: half },
        },
        { label: feedMsg("Let them go"), action: { t: "poach", id: p.id, sal: 0 } },
      ],
    );
  }
}
/** Chance they stay for a counter of `sal`: logistic in the share of the gap closed, lower if morale is low. */
export function poachAcceptP(p: Person, sal: number) {
  if (!p.poach) return 0;
  const g = (sal - p.salary) / Math.max(1, p.poach.sal - p.salary);
  if (g >= 1) return clamp(0.75 + (p.morale - 50) / 200, 0.5, 0.95);
  return clamp(1 / (1 + Math.exp(-(6 * g - 3.6 + (p.morale - 60) / 20))), 0.03, 0.9);
}
function closePoachMsgs(s: GameState, id: string) {
  for (const f of s.feed)
    if (f.choices && !f.done && f.choices.some((c) => c.action.t === "poach" && (c.action as { id: string }).id === id)) f.done = true;
}
export const answerPoach = (s: GameState, id: string, sal: number) => renderMessage(poachAnswer(s, id, sal));
export function poachAnswer(s: GameState, id: string, sal: number): FeedText {
  const p = s.people.find((x) => x.id === id);
  if (!p?.poach) return "";
  const o = p.poach;
  closePoachMsgs(s, id);
  if (sal <= 0) {
    p.leftFor = o.by;
    p.poach = undefined;
    p.notice = s.day + 14;
    logCareer(s, p, "notice", `Left for ${o.by}`);
    return feedMsg("{{v0}} takes the job at {{by}} and leaves in 14 days.", { v0: firstName(p), by: o.by });
  }
  const P = poachAcceptP(p, sal);
  p.poach = undefined;
  if (rng(s).chance(P)) {
    const was = p.salary;
    p.salary = sal;
    logCareer(s, p, "stay", `Turned down ${o.by}: stayed for ${fmt$(sal)}`, was);
    p.morale = clamp(p.morale + 6, 1, 100);
    return feedMsg("{{v0}} stays for {{v1}} a month.", { v0: firstName(p), v1: fmt$(sal) });
  }
  p.notice = s.day + 14;
  p.leftFor = o.by;
  logCareer(s, p, "notice", `Left for ${o.by}`);
  p.morale = clamp(p.morale - 5, 1, 100);
  return feedMsg("{{v0}} thanks you, but takes {{by}}'s offer. They leave in 14 days.", { v0: firstName(p), by: o.by });
}
