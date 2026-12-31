// [#315] Office-space advice: Head of People + CFO flag when desks are running out, recommend buying a space for
// the team's own use (not as an investment), and feed the quarterly plan. Uses the existing desk and mortgage models.
import type { GameState, OfficeListing, Person } from "./types";
import { deskNeed, officeCap, officeLoanFor, roomIn } from "./offices";
import { TOP_MGR, roleOf } from "./data/people";

export interface OfficeBuyCandidate {
  listing: OfficeListing;
  upfront: number;
  monthly: number;
  ok: boolean;
  why?: string;
}

export interface OfficeShortage {
  short: boolean;
  /** total desks free today, before open posts */
  free: number;
  /** desks free after the on-site/hybrid posts already open */
  room: number;
  openPosts: number;
  /** extra desks recommended for the open posts and next hires */
  needed: number;
  peopleLead: Person | null;
  cfo: Person | null;
  candidates: OfficeBuyCandidate[];
}

const leadOf = (s: GameState, d: string): Person | null => {
  const pool = s.people.filter((p) => !p.founder && !p.notice && roleOf(p.role).d === d);
  return (
    pool.filter((p) => p.track === "mgr" && p.level >= TOP_MGR).sort((a, b) => b.level - a.level || b.lead - a.lead)[0] ??
    pool.sort((a, b) => b.lead - a.lead || Math.max(...b.sk) - Math.max(...a.sk))[0] ??
    null
  );
};

/** The seat label a person speaks for in office advice: Head of People / CFO when a senior manager, else their job. */
export const officeAdvisorTitleKey = (p: Person, dept: "people" | "finance") =>
  p.track === "mgr" && p.level >= TOP_MGR ? (dept === "people" ? "Head of People" : "CFO") : roleOf(p.role).l;

/** Total usable desks across the company's offices. */
export const officeDesks = (s: GameState) => s.offices.reduce((a, o) => a + officeCap(s, o), 0);

export function officeShortage(s: GameState): OfficeShortage {
  const offices = s.offices ?? [],
    hqCity = offices.find((o) => o.id === s.hq)?.city ?? offices[0]?.city ?? "",
    peopleLead = leadOf(s, "people"),
    cfo = leadOf(s, "finance"),
    free = offices.length ? officeDesks(s) - s.people.reduce((a, p) => a + deskNeed(p.mode), 0) : 0,
    room = offices.reduce((a, o) => a + roomIn(s, o), 0),
    openPosts = (s.jobs ?? []).reduce((a, j) => a + (j.remote === "remote" ? 0 : deskNeed(j.remote) * (j.count ?? 1)), 0),
    short = !!s.company && offices.length > 0 && (room <= 0 || free < 1),
    needed = Math.max(1, Math.ceil(openPosts + 4 - free)),
    candidates = (s.officeMarket ?? [])
      .filter((l) => l.kind === "office" && l.expires > s.day)
      .map((listing) => {
        const loan = officeLoanFor(s, listing, 0.4, 15);
        return { listing, upfront: loan.upfront, monthly: loan.pay, ok: loan.ok, why: loan.why };
      })
      .sort((a, b) => {
        const fit = (x: OfficeBuyCandidate) => (x.listing.desks >= needed ? 0 : 1000 + Math.abs(x.listing.desks - needed));
        return (
          fit(a) - fit(b) ||
          (a.listing.city === hqCity ? 0 : 1) - (b.listing.city === hqCity ? 0 : 1) ||
          a.listing.price / Math.max(1, a.listing.desks) - b.listing.price / Math.max(1, b.listing.desks)
        );
      })
      .slice(0, 3);
  return { short, free: Math.max(0, free), room, openPosts, needed, peopleLead, cfo, candidates };
}
