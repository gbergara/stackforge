// [#315] Office-space advice: Head of People + CFO flag when desks are running out, recommend buying a space for
// the team's own use (not as an investment), and feed the quarterly plan. Uses the existing desk and mortgage models.
import type { GameState, OfficeListing, Person } from "./types";
import { deskNeed, officeCap, officeLoanFor, roomIn } from "./offices";
import { TOP_MGR, roleOf } from "./data/people";
import { feed, firstName, fmt$ } from "./core";
import { feedMsg, type FeedMessage } from "../i18n/messages";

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

/** Weekly-ish (90-day cooldown): mail when desks are tight, with the best office to buy for the team. */
export function officeAdviceTick(s: GameState) {
  if (!s.company) return;
  const a = officeShortage(s);
  if (!a.short) {
    if (s.officeAdviceAt != null) s.officeAdviceAt = undefined;
    return;
  }
  if (s.officeAdviceAt != null && s.day - s.officeAdviceAt < 90) return;
  s.officeAdviceAt = s.day;
  const speaker = (p: Person, dept: "people" | "finance"): FeedMessage =>
      feedMsg("{{name}} ({{role}})", { name: firstName(p), role: feedMsg(officeAdvisorTitleKey(p, dept)) }),
    people = a.peopleLead ? speaker(a.peopleLead, "people") : null,
    finance = a.cfo ? speaker(a.cfo, "finance") : null,
    who = people && finance ? feedMsg("{{v0}} and {{v1}}", { v0: people, v1: finance }) : (people ?? finance ?? feedMsg("Your team"));
  const top = a.candidates[0],
    cand = top
      ? feedMsg("Best option on the market: {{name}}, {{desks}} desks, {{price}} ({{upfront}} upfront, {{monthly}}/month).", {
          name: top.listing.name,
          desks: top.listing.desks,
          price: fmt$(top.listing.price),
          upfront: fmt$(top.upfront),
          monthly: fmt$(top.monthly),
        })
      : feedMsg("No office is for sale right now: search the listings or lease space.");
  feed(
    s,
    "bad",
    feedMsg("Office space is running short", {}),
    feedMsg(
      "{{who}}: {{free}} desks free for {{people}} people{{posts}}. You need about {{needed}} more desks for open roles and planned growth. {{cand}} Buy for your team to use, not as an investment. Open Company → Offices.",
      {
        who,
        free: a.free,
        people: s.people.length,
        posts: a.openPosts ? feedMsg(" ({{n}} already promised to open posts)", { n: a.openPosts.toFixed(1) }) : "",
        needed: a.needed,
        cand,
      },
    ),
    undefined,
    who,
  );
}
