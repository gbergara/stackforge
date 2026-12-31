// [M85] The yearly pay review. Most European employers review pay once a year (January or April) against a merit
// budget set from market movement (WorldatWork Salary Budget Survey; Mercer, Total Remuneration Surveys).
// The suggested budget = expected market movement over the next 12 months where your people work (payroll-weighted)
// + 1.5 points for merit, rounded to 0.5 and kept between 1% and 10%. Skipping a review when the market moved upsets
// those paid under the median.
import type { GameState } from "./types";
import { forecast } from "./wages";
import { clamp } from "./models";
import { workPlace } from "./people";

export function suggestedBudget(s: GameState) {
  const ppl = s.people.filter((p) => !p.founder && !p.notice && p.internUntil == null);
  const pay = ppl.reduce((a, p) => a + p.salary, 0);
  if (!pay) return 3;
  const move = ppl.reduce((a, p) => a + p.salary * (forecast(s, workPlace(s, p).cc, 12).mid - 1), 0) / pay;
  return clamp(Math.round((move * 100 + 1.5) * 2) / 2, 1, 10);
}

/** A raise, as from the person's card. */
export function raiseTarget(salary: number, pct: number) {
  if (!Number.isFinite(pct) || pct <= 0) return salary;
  const increase = (salary * pct) / 100;
  // Round small increases to euros so the usual €50 step does not swallow them.
  return salary + (increase < 50 ? Math.max(1, Math.round(increase)) : Math.round(increase / 50) * 50);
}
