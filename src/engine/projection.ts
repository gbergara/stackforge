// [#321] Compact, indexed projections for the active screen. The worker owns GameState; the UI receives only
// these small row sets (never a full-state clone) and asks for pages as the player scrolls or searches.
import { runway } from "./runway";
import type { GameState } from "./types";
import { dateStr, dow, year } from "./core";
import { SCHED_DAYS } from "./people";
import { burn, mrr, oneOffSales } from "./ledger";
import { displayFeed } from "./feedText";
import { stageLabel } from "./products";

export interface DashboardProjection {
  gameId: string;
  day: number;
  date: string;
  year: number;
  company: string;
  cash: number;
  savings: number;
  people: number;
  teams: number;
  openJobs: number;
  applicants: number;
  unreadMail: number;
  speed: number;
  ff: number;
  staff: number;
  morale: number;
  mrr: number;
  burn: number;
  runway: number | null;
  liveProducts: number;
  bugs: number;
  products: { id: string; name: string; stage: string; users: number; revenue: number; oneOff: boolean; bugs: number }[];
  decisions: { id: string; title: string; text: string }[];
  feed: { id: string; day: number; type: string; title: string; text: string }[];
}

function fastForwardOf(s: GameState): number {
  if (!s.sched.ffw) return 1;
  const h = s.acc * 24,
    wd = (SCHED_DAYS[s.sched.days].d as readonly number[]).includes(dow(s)),
    [a, b] = h >= 12 ? [8, 21] : h >= 10 ? [9, 20] : h >= 8 ? [9, 18] : [9, 15];
  return wd && h >= a && h < b ? 1 : 4;
}
export function projectDashboard(s: GameState): DashboardProjection {
  const staff = s.people.filter((p) => !p.founder),
    avg = staff.length ? staff : s.people,
    morale = Math.round(avg.reduce((a, p) => a + p.morale, 0) / Math.max(1, avg.length)),
    revenue = mrr(s),
    costs = burn(s),
    pending = s.feed.filter((f) => f.choices?.length && !f.done),
    decisions = pending.slice(0, 4).map(displayFeed),
    recent = s.feed.slice(-6).reverse().map(displayFeed);
  return {
    gameId: s.gameId,
    day: s.day,
    date: dateStr(s, s.day),
    year: year(s),
    company: s.company?.name ?? "",
    cash: Math.round(s.cash),
    savings: Math.round(s.savings),
    people: s.people.length,
    teams: s.teams.length,
    openJobs: s.jobs.reduce((n, j) => n + (j.count ?? 1), 0),
    applicants: s.jobs.reduce((n, j) => n + j.apps.length, 0),
    unreadMail: s.feed.reduce((n, f) => n + (f.mail && !f.read ? 1 : 0), 0),
    speed: s.speed,
    ff: fastForwardOf(s),
    staff: staff.length,
    morale,
    mrr: Math.round(revenue),
    burn: Math.round(costs),
    runway: runway(s) === Infinity ? null : Math.round(runway(s) * 10) / 10,
    liveProducts: s.products.filter((p) => p.stage === "live").length,
    bugs: Math.round(s.products.reduce((a, p) => a + p.bugs, 0)),
    products: s.products
      .slice()
      .sort((a, b) => b.mrr - a.mrr || b.users - a.users)
      .slice(0, 4)
      .map((p) => ({
        id: p.id,
        name: p.name,
        stage: stageLabel(p),
        users: Math.round(p.users),
        revenue: p.model === "once" ? Math.round(oneOffSales(s, p.name).total) : Math.round(p.mrr),
        oneOff: p.model === "once",
        bugs: Math.round(p.bugs),
      })),
    decisions: decisions.map((f) => ({ id: f.id, title: f.title, text: f.text })),
    feed: recent.map((f) => ({ id: f.id, day: f.day, type: f.type, title: f.title, text: f.text })),
  };
}
