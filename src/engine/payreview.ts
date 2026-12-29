import { feedMsg, renderMessage, type FeedMessage } from "../i18n/messages";
import { tr } from "../i18n/core";
import { backOfficeLead } from "./leadership";
import { logCareer } from "./people";
import { person } from "./core";
// [M85] The yearly pay review. Most European employers review pay once a year (January or April) against a merit
// budget set from market movement (WorldatWork Salary Budget Survey; Mercer, Total Remuneration Surveys).
// The suggested budget = expected market movement over the next 12 months where your people work (payroll-weighted)
// + 1.5 points for merit, rounded to 0.5 and kept between 1% and 10%. Skipping a review when the market moved upsets
// those paid under the median.
import type { GameState } from "./types";
import { dateOf, feed, fmt$, year } from "./core";
import { forecast, marketRole, meritPlan, payWhere, percentileIn } from "./wages";
import { isManagement } from "./data/people";
import { clamp } from "./models";
import { workPlace } from "./people";

export function suggestedBudget(s: GameState) {
  const ppl = s.people.filter((p) => !p.founder && !p.notice && p.internUntil == null);
  const pay = ppl.reduce((a, p) => a + p.salary, 0);
  if (!pay) return 3;
  const move = ppl.reduce((a, p) => a + p.salary * (forecast(s, workPlace(s, p).cc, 12).mid - 1), 0) / pay;
  return clamp(Math.round((move * 100 + 1.5) * 2) / 2, 1, 10);
}

export function payReviewTick(s: GameState) {
  const d = dateOf(s);
  if (d.getMonth() !== 0 || d.getDate() !== 15 || !s.company) return;
  const ppl = s.people.filter((p) => !p.founder && !p.notice && p.internUntil == null && s.day - p.hired > 120);
  if (ppl.length < 2 || s.review?.y === year(s) || (s.review?.day != null && s.day - s.review.day < 300)) return;
  const b = suggestedBudget(s),
    plan = meritPlan(s, b),
    cost = plan.rows.reduce((a, r) => a + raiseTarget(r.p.salary, r.pct) - r.p.salary, 0);
  const under = ppl.filter(
    (p) =>
      percentileIn(
        p.salary,
        marketRole(s, payWhere(s, p), p.role, p.level, s.day, false, isManagement(p.track, p.level)),
        p.level,
        isManagement(p.track, p.level),
      ) < 0.5,
  ).length;
  s.review = { y: year(s), budget: b };
  const pl = s.delegate.payreview ? backOfficeLead(s, "people") : null;
  if (pl) {
    const m = payReviewed(s, b, (id, pct) => giveRaise(s, id, pct));
    feed(
      s,
      "",
      feedMsg("{{v0}} ran the {{v1}} pay review", { v0: pl.name.split(" ")[0], v1: year(s) }),
      feedMsg("A {{b}}% merit budget, as you delegated to the People team. {{m}}", { b, m }),
    );
    return;
  }
  feed(
    s,
    "decision",
    feedMsg("Annual pay review {{v0}}", { v0: year(s) }),
    feedMsg(
      "The market is expected to move about {{v0}}% this year where your people work. A {{b}}% merit budget costs {{v2}} a month: more for strong performers and those low in their range. {{under}} of {{length}} are paid under their market median. Tune it in Team → Job market → Raise planner.",
      { v0: (b - 1.5).toFixed(1), b, v2: fmt$(cost), under, length: ppl.length },
    ),
    [
      { label: feedMsg("Apply the {{b}}% plan", { b }), action: { t: "payReview", budget: b } },
      {
        label: feedMsg("A lean {{v0}}% plan", { v0: Math.max(1, Math.round((b / 2) * 2) / 2) }),
        action: { t: "payReview", budget: Math.max(1, Math.round((b / 2) * 2) / 2) },
      },
      { label: feedMsg("Skip this year"), action: { t: "payReview", budget: 0 } },
    ],
  );
}

/** The planner's own raises (edited by you): counts as this year's review. Once a year. */
export function applyRaises(
  s: GameState,
  rows: { id: string; pct: number }[],
  budget: number,
  raise: (id: string, pct: number) => void,
): string {
  const y = year(s);
  if (s.review?.y === y && s.review.done && s.review.day != null)
    return tr("You already ran the {{y}} pay review. Off-cycle raises: from each person's card.", { y });
  let n = 0,
    cost = 0;
  for (const r of rows) {
    const p = s.people.find((x) => x.id === r.id);
    if (!p || p.founder || r.pct <= 0) continue;
    const w = p.salary;
    raise(p.id, r.pct);
    cost += p.salary - w;
    n++;
  }
  s.review = { y, budget, done: true, day: s.day, n, cost };
  for (const f of s.feed) if (f.choices && !f.done && f.choices.some((c) => c.action.t === "payReview")) f.done = true;
  return tr("Pay review {{y}} done: {{n}} raises, +{{v2}} a month.", { y, n, v2: fmt$(cost) });
}
/** Apply a merit plan (budget % of payroll); 0 = skip the review. */
export const applyPayReview = (s: GameState, budget: number, raise: (id: string, pct: number) => void) =>
  renderMessage(payReviewed(s, budget, raise));
export function payReviewed(s: GameState, budget: number, raise: (id: string, pct: number) => void): FeedMessage {
  if (s.review?.y === year(s) && s.review.day != null) return feedMsg("You already ran the {{v0}} pay review.", { v0: year(s) });
  s.review = { y: year(s), budget, done: true, day: s.day, n: 0, cost: 0 };
  for (const f of s.feed) if (f.choices && !f.done && f.choices.some((c) => c.action.t === "payReview")) f.done = true;
  if (budget <= 0) {
    let n = 0;
    for (const p of s.people)
      if (
        !p.founder &&
        !p.notice &&
        percentileIn(
          p.salary,
          marketRole(s, payWhere(s, p), p.role, p.level, s.day, false, isManagement(p.track, p.level)),
          p.level,
          isManagement(p.track, p.level),
        ) < 0.5
      ) {
        p.morale = clamp(p.morale - 4, 1, 100);
        n++;
      }
    return n
      ? n === 1
        ? feedMsg("No raises this year. The one person paid under the market median noticed.")
        : feedMsg("No raises this year. {{n}} people paid under the market median noticed.", { n })
      : feedMsg("No raises this year. Nobody is under the market median, so it passed quietly.");
  }
  const plan = meritPlan(s, budget);
  let n = 0,
    cost = 0;
  for (const r of plan.rows)
    if (r.pct > 0) {
      const w = r.p.salary;
      raise(r.p.id, r.pct);
      cost += r.p.salary - w;
      n++;
    }
  s.review.n = n;
  s.review.cost = cost;
  return feedMsg("{{n}} raises applied: +{{v1}} a month.", { n, v1: fmt$(cost) });
}

/** A raise, as from the person's card. */
export function raiseTarget(salary: number, pct: number) {
  if (!Number.isFinite(pct) || pct <= 0) return salary;
  const increase = (salary * pct) / 100;
  // Round small increases to euros so the usual €50 step does not swallow them.
  return salary + (increase < 50 ? Math.max(1, Math.round(increase)) : Math.round(increase / 50) * 50);
}

export function giveRaise(s: GameState, id: string, pct: number) {
  const p = person(s, id);
  if (!p || p.founder || !Number.isFinite(pct) || pct <= 0) return;
  const w = p.salary;
  p.salary = raiseTarget(w, pct);
  logCareer(s, p, "pay", `Raise of ${pct}%`, w);
  p.morale = Math.min(100, p.morale + pct / 2);
  return p;
}
