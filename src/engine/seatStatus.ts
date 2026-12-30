// [#272] What each C-level seat is doing for the company right now: the boost it gives its department,
// how many people that covers, and the numbers its own seat moves. Used by Leadership and the tests.
import type { GameState, Person } from "./types";
import {
  directorOf,
  executors,
  ORG_SEATS,
  SEATS,
  stepDone,
  cooWork,
  gaps,
  isCLevel,
  mgmtBoost,
  pmCovers,
  productManagers,
  seatHolder,
  secFloor,
  testedCount,
} from "./exec";
import { opsCover } from "./reliability";
import { opportunities } from "./rivals";
import { hrCov, recruitCov } from "./hr";
import { atRisk, legalCov } from "./employment";
import { financeTier } from "./forecast";
import { roleOf } from "./data/people";

export type SeatFactKey =
  | "staff"
  | "openBugs"
  | "minCoverage"
  | "users"
  | "openMarkets"
  | "clientRevenue"
  | "financeTier"
  | "runwayMonths"
  | "hrCoverage"
  | "recruitCoverage"
  | "legalCoverage"
  | "atRiskContractors"
  | "openCases"
  | "productManagers"
  | "ideasTested"
  | "uncoveredProducts"
  | "securityMaturity"
  | "securityEngineers"
  | "breaches"
  | "pendingSteps"
  | "doneSteps"
  | "emptySeats";

export interface SeatFact {
  k: SeatFactKey;
  v: number;
}

export interface SeatStatus {
  boostPct: number;
  staff: number;
  facts: SeatFact[];
}

const fam = (d: string) => (["eng", "ops", "qa"].includes(d) ? "eng" : d);
const domainOf = (d: string) => fam(d);

export function seatStatus(s: GameState, d: string): SeatStatus {
  const held = new Map<string, boolean>(),
    led = (area: string) => {
      const known = held.get(area) ?? !!seatHolder(s, area).who;
      held.set(area, known);
      return known;
    };
  const h = seatHolder(s, d),
    boostPct =
      d === "exec"
        ? Math.round((mgmtBoost(s) - 1) * 1000) / 10
        : !h.who || d === "cso"
          ? 0
          : d === "coo"
            ? Math.round(0.02 * (h.who.lead ?? 0) * 10) / 10
            : Math.round(0.04 * (h.who.lead ?? 0) * 10) / 10,
    key = domainOf(d),
    staff =
      d === "exec"
        ? s.people.filter((p) => !p.founder).length
        : d === "coo"
          ? s.people.filter((p) => !p.founder && !isCLevel(p) && !led(fanOf(p))).length
          : s.people.filter((p) => !p.founder && !isCLevel(p) && fanOf(p) === key).length,
    facts: SeatFact[] = [];
  const push = (k: SeatFactKey, v: number, opt = false) => {
    if (opt || !facts.some((x) => x.k === k)) facts.push({ k, v });
  };
  const live = s.products.filter((p) => p.stage !== "dev");
  if (d === "exec") {
    push("staff", staff);
  } else if (d === "eng") {
    push("staff", staff);
    push("openBugs", Math.round(s.products.reduce((a, p) => a + p.bugs, 0)));
    push("minCoverage", live.length ? Math.round(Math.min(...live.map(opsCover)) * 100) : 100);
  } else if (d === "marketing") {
    push("staff", staff);
    const top = [...live].sort((a, b) => b.users - a.users)[0];
    push("users", Math.round(top?.users ?? 0));
    const mine = new Set(s.products.map((p) => p.cat));
    push("openMarkets", opportunities(s).filter((o) => !mine.has(o.cat)).length);
  } else if (d === "sales") {
    push("staff", staff);
    push("clientRevenue", Math.round((s.gigHist ?? []).filter((g) => s.day - g.day < 91).reduce((a, g) => a + g.pay, 0)));
  } else if (d === "finance") {
    push("staff", staff);
    push("financeTier", financeTier(s));
  } else if (d === "people") {
    push("staff", staff);
    push("hrCoverage", Math.round(hrCov(s) * 100));
    push("recruitCoverage", Math.round(recruitCov(s) * 100));
  } else if (d === "legal") {
    push("staff", staff);
    push("legalCoverage", Math.round(legalCov(s) * 100));
    push("atRiskContractors", atRisk(s).length);
    push("openCases", (s.suits ?? []).filter((x) => x.done == null).length);
  } else if (d === "product") {
    push("staff", productManagers(s));
    push("ideasTested", testedCount(s));
    push("uncoveredProducts", s.products.filter((p) => !pmCovers(s, p)).length);
  } else if (d === "security") {
    push("staff", s.people.filter((p) => !p.founder && !isCLevel(p) && roleOf(p.role).d === "security").length);
    push("securityMaturity", Math.round(secFloor(s) * 100));
    push("breaches", (s.breaches ?? []).length);
  } else if (d === "coo") {
    const w = cooWork(s);
    push("staff", staff);
    push("pendingSteps", w.pending);
    push("doneSteps", w.done);
    push("emptySeats", gaps(s).filter((g) => g.d !== "exec" && !g.you).length);
  }
  return { boostPct, staff, facts };
}

/** [#357] One organization's director at work: who they stand behind, their teams, and their part of the plan. */
export interface DirectorStatus {
  org: string;
  name: string;
  who: Person | null;
  /** the chief's title for that area, and whether that chief exists */
  seat: string;
  chief: boolean;
  teams: number;
  people: number;
  /** plan steps they own or back up, still open; and done by them */
  open: number;
  done: number;
}
export function directorStatus(s: GameState): DirectorStatus[] {
  const e = s.exec,
    steps = e?.held ? e.props.filter((o) => e.picked.includes(o.id)).flatMap((o) => o.steps ?? []) : [];
  return (s.orgs ?? [])
    .filter((o) => o.teams.length)
    .map((o) => {
      const seats = ORG_SEATS[o.duty] ?? [],
        who = s.people.find((p) => p.id === o.director) ?? null,
        acts = !!who && seats.some((d) => directorOf(s, d) === who),
        by = who ? who.name.split(" ")[0] + " (" : "",
        inTeams = new Set(s.teams.filter((t) => o.teams.includes(t.id)).flatMap((t) => t.members));
      return {
        org: o.id,
        name: o.name,
        who,
        seat: SEATS.find((x) => x[0] === seats[0])?.[1] ?? "CEO",
        chief: seats.some((d) => !!seatHolder(s, d).who),
        teams: o.teams.length,
        people: inTeams.size,
        open: acts ? steps.filter((st) => !stepDone(s, st) && executors(s, st).slice(0, 2).includes(who)).length : 0,
        done: acts ? steps.filter((st) => st.done && st.by?.startsWith(by)).length : 0,
      };
    });
}

function fanOf(p: { role: string }): string {
  return fam(roleOf(p.role as never).d);
}
