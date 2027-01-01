import { tr } from "../i18n/core";
// [M120] Where a leader sits when they're not in a team: C-levels lead departments from the leadership team and are never
// team members; an organization's director may be in a team (if they're also its manager) or direct from above it.
import type { GameState, Person } from "./types";
import { teamOf } from "./core";
import { chiefs, isCLevel, seatOf, SEATS } from "./exec";

/** "Leadership · CTO", "Directs Engineering", or null for everyone else. */
export function leaderPlace(s: GameState, p: Person): string | null {
  if (isCLevel(s, p)) return tr("Leadership · {{v0}}", { v0: seatOf(p, s) ?? tr("C-level") });
  const o = (s.orgs ?? []).find((x) => x.director === p.id);
  if ((!o && !p.founder) || teamOf(s, p.id)) return null;
  // [M120] you, outside the teams, sit in the leadership too: in the seat you hold (or as chair, with a hired CEO)
  if (p.founder && s.company) {
    const m = chiefs(s).mine;
    return tr("Leadership · {{v0}}", { v0: m ? (SEATS.find((x) => x[0] === m)?.[1] ?? tr("C-level")) : tr("Founder & Chair") });
  }
  return o ? tr("Directs {{name}}", { name: o.name }) : null;
}
