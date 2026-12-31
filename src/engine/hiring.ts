import { ncPenalty } from "./clauses";
import { feedMsg, renderMessage, type FeedMessage } from "../i18n/messages";
import type { Eng } from "./employment";
import { seatHolder } from "./exec";
import { homeCc } from "./data/offices";
import { hqCountry } from "./ledger";
// Hiring: job posts attract applicants (Poisson), interviews reveal skill, offers are accepted
import { marketRole } from "./wages";
import { defaultHireOffice, deskNeed, desksUsedAll } from "./offices";
import type { Applicant, GameState, Inbound, JobPost, Person, RoleId } from "./types";
import { ROLES, roleOf } from "./data/people";
import { capacity, leadShare } from "./people";
import { cityById } from "./data/offices";
import { TOP_IC, TOP_MGR, LV_MIN, M_MIN } from "./data/people";
const say = (m: FeedMessage | null) => (m ? renderMessage(m) : "");
function blockMsg(s: GameState, mode: JobPost["remote"]): FeedMessage | null {
  if (s.employment) return feedMsg("You work full time for {{client}}. Quit before building a team.", { client: s.employment.client });
  if (!s.company) return feedMsg("Register a company first (Company screen).");
  if (s.company.form === "sole") return feedMsg("A sole proprietor can't hire. Convert to a limited company.");
  if (!s.bank) return feedMsg("Open a business bank account first.");
  if (desksUsedAll(s) + deskNeed(mode) > capacity(s) + 1e-9)
    return mode === "remote"
      ? null
      : !s.offices.length
        ? feedMsg("There's no room at home. Hire remote, or rent coworking desks or an office (Company → Offices).")
        : s.offices.some((o) => o.sublet)
          ? feedMsg(
              "Every desk is taken. Rent more space or open a branch (Company → Offices), or hire remote. You sublet {{desks}} desks: you can end that on Team → Hiring.",
              { desks: s.offices.reduce((n, o) => n + (o.sublet?.desks ?? 0), 0) },
            )
          : feedMsg("Every desk is taken. Rent more space or open a branch (Company → Offices), or hire remote.");
  return null;
}
export const hireBlock = (s: GameState, mode: JobPost["remote"] = "onsite") => say(blockMsg(s, mode));

/** [M91] Jobs handed to your recruiters: once a week they interview every new applicant (their read of skill has an
 * error that shrinks with their own skill), offer the strongest who clears your bar at their real number if it's within
 * your maximum, ask you about strong ones who want more, and tell you when nobody fits. */
/** [M120] Who hires for a job when you delegate hiring: the team's own lead (a manager in the team). [#357] Without one:
 * the director of the team's organization, the role's chief, the Head of People, the COO, then a hired CEO (often the only manager in a
 * small company). With none of them, posts stay with you. */
export function hiringManager(s: GameState, j: { team: string; role: RoleId }): Person | null {
  const t = s.teams.find((x) => x.id === j.team);
  const lead =
    (t?.members ?? [])
      .map((id) => s.people.find((p) => p.id === id))
      .filter((p): p is Person => !!p && !p.founder && leadShare(p) > 0)
      .sort((a, b) => b.level - a.level || (b.lead ?? 0) - (a.lead ?? 0))[0] ?? null;
  if (lead || !t) return lead;
  const org = s.orgs?.find((o) => o.teams.includes(t.id)),
    dir = org?.director ? s.people.find((p) => p.id === org.director && !p.founder) : undefined;
  if (dir) return dir;
  const d = roleOf(j.role).d,
    seat = ["ops", "qa", "design"].includes(d) ? "eng" : d;
  for (const k of [seat, "people", "coo", "exec"]) {
    const h = seatHolder(s, k);
    if (h.who && !h.you) return h.who;
  }
  return null;
}
/** [M120] The skill bar for a level, in the skill the role is judged on: support staff on Support, which starts at
 * 25 + 12 × level (a Mid ≈ 37, a Senior ≈ 49); everyone else 90% of the level's minimum (mixed roles like full-stack
 * blend in a weaker skill). Less 3 points: an interviewer's read is noisy. */
export const hireBar = (role: string, lvl: number, mgr = false) =>
  Math.max(
    1,
    Math.round(
      (role === "support"
        ? Math.min(99, 25 + 12 * lvl)
        : ((mgr ? M_MIN[Math.min(TOP_MGR, lvl)] : LV_MIN[Math.min(TOP_IC, lvl)]) ?? 40) * 0.9) - 3,
    ),
  );

// ---------- people who come to you: unsolicited applications and internships ----------
// [M31] arrivals are a Poisson process whose rate grows with reputation (weekdays only).
// [M32] potential is a latent "true score"; an interview gives a noisy reading of it
// (classical test theory: observed = true + error, Spearman 1904; Lord & Novick 1968).
export const inboundLambda = (s: GameState) => {
  if (!s.company || s.company.form === "sole" || s.employment) return { job: 0, intern: 0 };
  return { job: 0.01 + s.rep / 2500 + s.people.length / 400, intern: 0.006 + s.rep / 5000 };
};
export const inboundCountry = (s: GameState, mode: JobPost["remote"]) =>
  workCc(s, mode === "remote" ? undefined : defaultHireOffice(s, mode));
const MODE_I = { onsite: 0, hybrid: 1, remote: 2 } as const;
/** [M98] How much a work mode suits them, in logit units (14 per ln of pay): the match is worth about 2–3% of pay,
 * one step off a little less than nothing, the opposite end ≈ 6% of pay (Barrero, Bloom & Davis: workers value
 * their preferred arrangement at ~5–8% of pay). */
export const prefFit = (pref: Applicant["pref"], mode: JobPost["remote"]) =>
  pref == null ? 0 : [0.35, -0.15, -0.85][Math.abs(MODE_I[pref] - MODE_I[mode])];
function acceptU(s: GameState, a: Applicant, remote: JobPost["remote"], real: boolean, where?: string) {
  const outside = a.ask * (real ? (a.cmp ?? 1) : a.iv ? (a.cmp ?? 1) : 1.02);
  // moving country for an on-site job is the big hurdle; the job's country, not Spain (bug: every non-Spaniard was treated as moving)
  const known = (real || a.iv) && a.pref != null;
  const rem =
    a.cc !== (where ?? hqCountry(s))
      ? remote === "remote"
        ? 0.4
        : remote === "hybrid"
          ? -0.3
          : -1.2
      : known
        ? 0
        : remote === "onsite"
          ? -0.1
          : 0.15;
  const trait = a.trait === "Ambitious" ? -0.3 : a.trait === "Eager" ? 0.4 : 0;
  const fit = real || a.iv ? prefFit(a.pref, remote) : 0; // you learn where they want to work in the interview
  return { outside, other: 0.015 * (s.rep - 30) + rem + trait + fit + 0.6 };
}
/** The salary they'd say yes to for sure: where the logit reaches 95%, rounded up (their real number once you know it). */
export function askFor(s: GameState, a: Applicant, remote: JobPost["remote"] = "hybrid", real = false, where?: string) {
  const { outside, other } = acceptU(s, a, remote, real, where);
  return Math.ceil((outside * Math.exp((Math.log(19) - other) / 14)) / 50) * 50;
}
/** Do you know their real number? After an interview (other offers, how they feel about the work mode) or a counter. */
export const knowsAsk = (a: Applicant) => !!a.iv || !!a.counter;
export function acceptP(
  s: GameState,
  a: Applicant,
  sal: number,
  remote: JobPost["remote"] = "hybrid",
  real = false,
  where?: string,
): number {
  // offering the displayed ask/counter is a yes, whatever the work mode or engagement: one source of truth
  if (a.counter && sal >= a.counter) return 1;
  if (sal >= askFor(s, a, remote, knowsAsk(a), where)) return 1;
  const { outside, other } = acceptU(s, a, remote, real, where);
  if (!(sal > 0)) return 0;
  if (!(outside > 0)) return 1;
  // [#19] a non-compete in the contract feels like a pay cut
  const feel = sal / (1 + ncPenalty(s, where ?? hqCountry(s)));
  return 1 / (1 + Math.exp(-(14 * Math.log(feel / outside) + other)));
}
/** [#18] The country an on-site or hybrid hire would live in: the job's office, else headquarters. */
export const workCc = (s: GameState, office?: string) => {
  const o = s.offices.find((x) => x.id === office) ?? s.offices.find((x) => x.id === s.hq);
  return o ? cityById(o.city).cc : hqCountry(s);
};
/** [#18] A hire who said yes, waiting to be taken on (now, or when their work permit comes). */
export interface PendingHire {
  src: "offer" | "inbound";
  a: Applicant | Inbound;
  role: RoleId;
  sal: number;
  eng?: Eng;
  provider?: string;
  mode: JobPost["remote"];
  mgr?: boolean;
  lvl?: number;
  office?: string;
  team: string;
}
export const ROLE_OPTIONS = ROLES.filter((r) => r.id !== "founder");

/** Market pay for a job post where the hire will work: the office's city, or the target country for remote posts aimed at one. */
export function jobMarket(
  s: GameState,
  j: { lvl: number; remote: JobPost["remote"]; from?: string; office?: string; role?: string; mgr?: boolean },
) {
  const of = s.offices.find((o) => o.id === j.office) ?? s.offices.find((o) => o.id === s.hq);
  return marketRole(
    s,
    j.from && j.remote !== "onsite" ? { cc: j.from } : of ? { city: of.city } : { cc: homeCc(s) },
    j.role ?? "backend",
    j.lvl,
    s.day,
    false,
    !!j.mgr,
  );
}

/** The country a post hires in: the target country for remote posts aimed at one, else the office's. */
export function jobCountry(s: GameState, j: { remote: JobPost["remote"]; from?: string; office?: string }) {
  if (j.from && j.remote !== "onsite") return j.from;
  const of = s.offices.find((o) => o.id === j.office) ?? s.offices.find((o) => o.id === s.hq);
  return of ? cityById(of.city).cc : homeCc(s);
}
