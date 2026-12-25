// [#272] What each C-level seat is doing for the company right now: the boost it gives its department,
// how many people that covers, and the numbers its own seat moves. Used by Leadership and the tests.
import type { GameState } from "./types";
import { cooWork, gaps, isCLevel, mgmtBoost, pmCovers, productManagers, seatHolder, secFloor, testedCount } from "./exec";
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
  const h = seatHolder(s, d),
    boostPct =
      d === "exec"
        ? Math.round((mgmtBoost(s) - 1) * 1000) / 10
        : d === "coo" || !h.who
          ? 0
          : Math.round(0.04 * (h.who.lead ?? 0) * 10) / 10,
    key = domainOf(d),
    staff =
      d === "exec"
        ? s.people.filter((p) => !p.founder).length
        : d === "coo"
          ? 0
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
    push("pendingSteps", w.pending);
    push("doneSteps", w.done);
    push("emptySeats", gaps(s).filter((g) => g.d !== "exec" && !g.you).length);
  }
  return { boostPct, staff, facts };
}

function fanOf(p: { role: string }): string {
  return fam(roleOf(p.role as never).d);
}
