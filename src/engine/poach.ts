import { ncShield } from "./clauses";
// [M87] Competing offers. Good people paid low in their range get approached by recruiters, more so in hot markets.
// Monthly hazard h = 0.012 × e^(4·heat) × (1.8 if top performer, 1.3 if strong) × (2 if under P25, 1 if under P50, 0.3 otherwise)
// × (1.5 if senior or above). The offer lands at P60–P80 of their market. You can match it, meet them halfway (they
// accept with a logistic chance in how much of the gap you close), or let them go. No answer in 7 days = they take it.
// Search-and-matching view of on-the-job search: Burdett & Mortensen (1998), Wage differentials, employer size, and
// unemployment; counter-offers: Barron, Berger & Black (2006). Retention payoff: Boushey & Glynn (2012), the cost of
// replacing an employee ≈ 20% of a year's pay.
import type { GameState, Person } from "./types";
import { heat, marketRole, payWhere, percentileIn } from "./wages";
import { isManagement } from "./data/people";
import { perfOf, workPlace } from "./people";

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
