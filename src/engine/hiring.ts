import { officeName } from "./offices";
import { firstNameFor, sexOfName, womenShare } from "./sex";
import { ncPenalty, signClauses } from "./clauses";
import { teamMsg } from "./teamNames";
import { feedMsg, renderMessage, type FeedMessage } from "../i18n/messages";
import { tr } from "../i18n/core";
import type { Eng } from "./employment";
import { CONTINENT_OF } from "./data/atlas/parse";
import { ceoArrives, seatHolder } from "./exec";
import { homeCc } from "./data/offices";
import { mgrTitle } from "./people";
import { hqCountry } from "./ledger";
import { deptCap } from "./hr";
// Hiring: job posts attract applicants (Poisson), interviews reveal skill, offers are accepted
import { marketRole, payLevel, rolePay } from "./wages";
// with a logistic probability in offered pay ÷ asking pay.
import { careStart, relStart, secStart, dbStart, craftOf, postTitle, titleOf } from "./people";
import { autoHirePlacement, defaultHireOffice, deskNeed, desksUsedAll, hiringPrefs, seatNew, roomIn, officesWithRoom } from "./offices";
import type { Applicant, GameState, Inbound, JobPost, Person, RoleId, Sk, Team } from "./types";
import { CHANNELS, HQ, NAMES, ROLES, TRAITS, marketPay, payDraw, roleOf, topRole, POOL, fullName } from "./data/people";
import { roleTools } from "./data/roleTools";
import { STACKS, TECH, type StackGroup } from "./data/tech";
import { feed, fmt$, rng, uid, year } from "./core";
import { clamp } from "./models";
import { spend } from "./ledger";
import { equipNewHire } from "./gear";
import { capacity, levelFor, core, leadShare } from "./people";
import { teamHeadroom } from "./budget";
import { cityById } from "./data/offices";
import { TOP_IC, TOP_MGR, LV_MIN, M_MIN } from "./data/people";
import { INTERN_DEFAULT_DAYS } from "./data/internLaw";

/** [Run4] One CEO and one COO: an executive role can't be hired while someone holds it or a post for it is open. */
function takenMsg(s: GameState, role: string, ignoreJobs = false): FeedMessage | null {
  if (!topRole(role)) return null;
  const who = s.people.find((p) => p.role === role && !p.founder);
  if (who) return feedMsg("You already have a {{top}}: {{name}}.", { top: role.toUpperCase(), name: who.name });
  if (!ignoreJobs && s.jobs.some((j) => j.role === role)) return feedMsg("You're already hiring a {{top}}.", { top: role.toUpperCase() });
  return null;
}
const say = (m: FeedMessage | null) => (m ? renderMessage(m) : "");
export const execTaken = (s: GameState, role: string, ignoreJobs = false) => say(takenMsg(s, role, ignoreJobs));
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

function roleTech(s: GameState, role: RoleId): string[] {
  const r = rng(s),
    yr = year(s),
    out = new Set<string>();
  const opts = (g: StackGroup) => STACKS[g].filter((o) => o.v !== "none" && o.yr <= yr);
  const add = (g: StackGroup) => {
    const o = opts(g);
    if (!o.length) return;
    const x = r.pick(o);
    out.add(x.skill);
    if (x.lang) out.add(x.lang);
  };
  const d = roleOf(role).d;
  if (role === "backend") {
    add("backend");
    if (r.chance(0.5)) add("backend");
    add("db");
  } else if (role === "frontend") {
    out.add("HTML/CSS");
    out.add("JavaScript");
    add("frontend");
  } else if (role === "fullstack") {
    add("backend");
    add("frontend");
    add("db");
  } else if (role === "mobile") {
    const m = opts("client").filter((o) => ["ios", "android", "rn", "flutter", "win32"].includes(o.v));
    if (m.length) {
      const x = r.pick(m);
      out.add(x.skill);
      if (x.lang) out.add(x.lang);
    }
  } else if (d === "ops") {
    out.add("Linux");
    add("host");
    if (r.chance(0.5)) out.add(r.pick(["Perl", "Python"]));
  } else if (d === "qa") out.add(r.pick(["Python", "JavaScript", "Java"]));
  else if (role === "designer") out.add("HTML/CSS");
  // Keep the stack and base language together. Fill gaps from the occupation's highest available tier.
  const { demand, hot, other } = roleTools(role, yr);
  const pool = demand.length ? demand : hot.length ? hot : other;
  if (pool.length && !pool.some((t) => out.has(t))) out.add(r.pick(pool));
  return [...out].filter((t) => TECH[t] && TECH[t].y <= yr);
}

export function genApp(s: GameState, j: JobPost): Applicant {
  const r = rng(s);
  const ccs = Object.keys(NAMES),
    avoid = new Set(hiringPrefs(s).avoid),
    pickable = ccs.filter((c) => !avoid.has(c));
  // [M88] remote applicants come from each country in proportion to its developer pool
  const of = s.offices.find((o) => o.id === j.office) ?? s.offices.find((o) => o.id === s.hq),
    local = of ? cityById(of.city).cc : HQ,
    payF = of ? payLevel(s, { city: of.city }) : payLevel(s, { cc: "ES" });
  // [M122] remote applicants: pool size × closeness (same continent full weight, elsewhere a third: time zones, language)
  const near = (c: string) => (POOL[c] ?? 0.5) * (CONTINENT_OF[c] === CONTINENT_OF[local] ? 1 : 0.33);
  const pickCc = () => {
    const pool = pickable.length ? pickable : ccs,
      tot = pool.reduce((a, c) => a + near(c), 0);
    let x = r.next() * tot;
    for (const c of pool) {
      x -= near(c);
      if (x <= 0) return c;
    }
    return pool[0];
  };
  // remote posts aimed at one country draw from it; hybrid ones mostly (people living near an office or travelling in)
  const cc =
    j.from && NAMES[j.from] && j.remote !== "onsite"
      ? j.remote === "remote" || r.chance(0.8)
        ? j.from
        : local
      : j.remote === "onsite"
        ? r.chance(0.85)
          ? local
          : pickCc()
        : j.remote === "hybrid"
          ? r.chance(0.6)
            ? local
            : pickCc()
          : pickCc();
  let name = "";
  const sex: "f" | "m" = r.chance(womenShare(cc, year(s))) ? "f" : "m"; // [#126]
  for (let k = 0; k < 20; k++) {
    name = fullName(
      cc,
      firstNameFor(NAMES[cc][0], sex, (xs) => r.pick(xs)),
      r.pick(NAMES[cc][1]),
    );
    if (!s.people.some((p) => p.name === name) && !j.apps.some((a) => a.name === name)) break;
  }
  const w = roleOf(j.role).w,
    ch = CHANNELS.find((c) => c[0] === j.chan)!;
  const top = clamp(Math.round(r.gauss(LV_MIN[Math.min(TOP_IC, j.mgr ? Math.max(2, j.lvl - 1) : j.lvl)] + 5 + ch[4], 7)), 5, 99); // [M2] managers: strong in the craft, a level below
  const sk = [0, 1, 2, 3].map((i) =>
    w[i] >= 0.5 ? top : w[i] > 0 ? Math.round(top * r.range(0.5, 0.85)) : Math.round(r.range(5, 30)),
  ) as Sk;
  const techs = roleTech(s, j.role);
  if (j.lang && TECH[j.lang]?.y <= year(s) && !techs.includes(j.lang) && r.chance(0.7)) techs.unshift(j.lang);
  const ccPay = cc === local ? payF : payLevel(s, { cc });
  const askLvl = j.mgr ? j.lvl : levelFor(top);
  const ask0 =
    marketPay(askLvl, year(s), !!j.mgr) * rolePay(j.role, year(s)) * payDraw(r, askLvl, !!j.mgr) * (j.remote === "remote" ? ccPay : payF);
  // round to €50, or to €5 for low-wage countries (Ethiopia in 1996 is ≈2% of Spain), never to zero
  const ask = ask0 >= 1000 ? Math.round(ask0 / 50) * 50 : Math.max(5, Math.round(ask0 / 5) * 5);
  const lead = clamp(Math.round(r.gauss(j.mgr ? 35 + (j.lvl - 3) * 15 : 8 + j.lvl * 12, 8)), 1, 95);
  const cmp = r.lognormal(1, 0.06) * (1 + Math.max(0, top - 60) / 200); // strong people have better alternatives
  const tp: Record<string, number> = {};
  techs.forEach((t, i) => (tp[t] = Math.round(Math.max(10, Math.min(95, r.gauss(Math.max(...sk) * (i === 0 ? 1 : 0.8), 10))))));
  return {
    id: uid(s, "a"),
    name,
    sex: sexOfName(name),
    cc,
    sk,
    techs,
    tp,
    ask,
    iv: false,
    trait: r.pick(TRAITS),
    lead,
    cmp,
    pref: drawPref(r, year(s), cc !== jobCountry(s, j)),
  };
}

export function postJob(
  s: GameState,
  o: {
    /** openings (1–20) */ count?: number /** a leader or advice posted it: find a desk, or go remote */;
    auto?: boolean;
    role: RoleId;
    lvl: number;
    sal: number;
    remote: JobPost["remote"];
    lang: string;
    chan: string;
    team: string;
    from?: string;
    mgr?: boolean;
    office?: string;
    brief?: { minSk: number; maxSal: number; modes?: JobPost["remote"][] };
  },
): string {
  // Older callers used a locale code in place of a tool. Keep the post without a bogus requirement.
  if (o.lang && !Object.hasOwn(TECH, o.lang)) o = { ...o, lang: "" };
  if (o.lang && TECH[o.lang].y > year(s)) return tr("That tool is unavailable this year.");
  // [#108] a pop-up answered after its team was deleted: the post goes to the first team instead
  if (!s.teams.some((t) => t.id === o.team)) {
    if (!s.teams[0]) return tr("You have no team to hire into.");
    o = { ...o, team: s.teams[0].id };
  }
  // [#298] automatic posts follow the country preferences: preferred/allowed office with room, else remote
  if (o.auto) {
    const place = autoHirePlacement(s, o.remote, o.office);
    o = { ...o, office: place.office, remote: place.remote, from: o.from ?? place.from };
  }
  // a leader's or advice's post with no desk anywhere hires remote instead of failing
  if (o.auto && o.remote !== "remote" && hireBlock(s, o.remote) && !hireBlock(s, "remote"))
    o = { ...o, remote: "remote", office: undefined };
  const why = hireBlock(s, o.remote) || execTaken(s, o.role);
  if (why) return why;
  // one CTO, one CFO…: a top title can't be hired twice (open posts count too)
  if (o.mgr && o.lvl >= TOP_MGR) {
    const top = mgrTitle(o.role, TOP_MGR),
      who = s.people.find((p) => p.track === "mgr" && p.level >= TOP_MGR && mgrTitle(p.role, TOP_MGR) === top);
    if (who) return tr("You already have a {{top}}: {{name}}.", { top, name: who.name });
    if (s.jobs.some((j) => j.mgr && j.lvl >= TOP_MGR && mgrTitle(j.role, TOP_MGR) === top))
      return tr("You're already hiring a {{top}}.", { top });
  }
  const n = (o.mgr && (o.lvl ?? 0) >= TOP_MGR) || topRole(o.role) ? 1 : clamp(Math.round(o.count ?? 1), 1, 20); // one CEO, COO, CTO, CFO…
  const ch = CHANNELS.find((c) => c[0] === o.chan);
  if (!ch) return tr("Pick a channel.");
  if (o.chan === "inhouse" && !deptCap(s, "people").cap)
    return tr("You have no recruiter to source this. Hire one, or post on a job board.");
  // automatic posts pay the market where they finally hire (office, or target country for remote)
  if (o.auto) o = { ...o, sal: jobMarket(s, o) };
  const floor = Math.max(50, Math.round((jobMarket(s, o) * 0.4) / 50) * 50);
  if (!(o.sal >= floor)) return tr("Set a monthly salary of at least {{v0}} (40% of the market here).", { v0: fmt$(floor) });
  if (o.from && o.remote === "onsite") o = { ...o, from: undefined };
  // [M88] on-site and hybrid posts hire for a given office (its city's people and pay); remote posts don't need one
  if (o.remote === "remote" || !s.offices.some((x) => x.id === (o.office ?? s.hq)))
    o = { ...o, office: o.remote === "remote" ? undefined : o.office };
  else {
    const of = s.offices.find((x) => x.id === (o.office ?? s.hq))!;
    if (of.sublet?.whole) return tr("{{name}} is let to {{who}}.", { name: officeName(of), who: of.sublet.who });
  }
  // [M119] an on-site or hybrid post needs a free desk in its office (people there + posts already hiring for it)
  if (o.remote !== "remote" && s.offices.length) {
    const want = s.offices.find((x) => x.id === (o.office ?? s.hq)),
      room = officesWithRoom(s, o.remote);
    if (!want || roomIn(s, want) < deskNeed(o.remote) * (o.auto ? 1 : n) - 1e-9) {
      if (o.auto) {
        const place = autoHirePlacement(s, o.remote, o.office);
        o = { ...o, office: place.office, remote: place.remote, from: o.from ?? place.from };
      } else
        return room.length
          ? tr("{{v0}} is full (counting the posts already hiring for it). Pick {{v1}}, or post it remote.", {
              v0: want?.name ?? tr("That office"),
              v1: room.map((x) => x.name).join(" or "),
            })
          : tr("No office has a free desk (counting the posts already hiring). Lease more desks, or post it remote.");
    }
  }
  if (s.cash < ch[2]) return tr("Not enough cash to post this.");
  spend(s, "Recruiting|Job posts", ch[2], `Job post: ${postTitle(o.role, o.lvl, o.mgr)}`);
  if (!(o.mgr && o.lvl >= 3)) o = { ...o, mgr: undefined };
  const brief =
    o.brief && deptCap(s, "people").cap
      ? {
          minSk: clamp(Math.round(o.brief.minSk), 0, 100),
          maxSal: Math.max(o.sal, Math.round(o.brief.maxSal)),
          day: s.day,
          modes: o.brief.modes?.length ? [...new Set([o.remote, ...o.brief.modes])] : [o.remote],
        }
      : undefined;
  // the action's own fields don't belong in the post
  const { auto: _a, t: _t, replaces: _r, ...post } = o as typeof o & { t?: string; replaces?: string };
  s.jobs.unshift({ id: uid(s, "j"), ...post, count: n > 1 ? n : undefined, brief, posted: s.day, apps: [] });
  return "";
}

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
/** [M120] What a manager may pay: the post's salary up to +5% over the local market median for the level, never
 * more than 10% above the best-paid colleague in the same role and level (internal equity: Adams 1963), and within
 * the team's salary budget. 0 = the budget can't take the post at all. */
export function hiringCeiling(s: GameState, j: JobPost): number {
  const med = jobMarket(s, j);
  const peers = s.people.filter((p) => !p.founder && p.role === j.role && p.level === j.lvl).map((p) => p.salary);
  let cap = Math.max(j.sal, Math.min(j.sal * 1.1, med * 1.05));
  if (peers.length) cap = Math.min(cap, Math.max(j.sal, Math.max(...peers) * 1.1));
  if (j.team) {
    const head = teamHeadroom(s, j.team);
    if (head < j.sal) return 0;
    cap = Math.min(cap, head);
  }
  return Math.round(cap / 50) * 50;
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
/** [M120] Delegated hiring: every post of a team with a lead gets a brief from that lead: the level's minimum
 * skill, and the cautious ceiling above. */
export function delegateBriefs(s: GameState) {
  if (!s.delegate?.hiring) return;
  for (const j of s.jobs) {
    // [M120] a lead takes over their team's posts, recruiter-run ones too (the recruiter keeps sourcing); a post whose
    // manager left, or whose team lost its lead, goes back to you
    const m = hiringManager(s, j);
    if (j.brief?.by && j.brief.by !== m?.id) j.brief = undefined;
    if (!m || j.brief?.by === m.id) continue;
    const cap = hiringCeiling(s, j);
    j.brief = { minSk: hireBar(j.role, j.lvl, !!j.mgr), maxSal: cap || j.sal, day: s.day, modes: [j.remote], by: m.id };
  }
  // the lead's own briefs follow today's numbers (bar, salary ceiling)
  for (const j of s.jobs)
    if (j.brief?.by) {
      j.brief.minSk = hireBar(j.role, j.lvl, !!j.mgr);
      j.brief.maxSal = hiringCeiling(s, j) || j.sal;
    }
}

// ---------- people who come to you: unsolicited applications and internships ----------
// [M31] arrivals are a Poisson process whose rate grows with reputation (weekdays only).
// [M32] potential is a latent "true score"; an interview gives a noisy reading of it
// (classical test theory: observed = true + error, Spearman 1904; Lord & Novick 1968).
export const inboundLambda = (s: GameState) => {
  if (!s.company || s.company.form === "sole" || s.employment) return { job: 0, intern: 0 };
  return { job: 0.01 + s.rep / 2500 + s.people.length / 400, intern: 0.006 + s.rep / 5000 };
};
/** An interview reads someone's potential with ±0.25 noise (the interview validity in docs "potential"). */
export function interviewRead(s: GameState, a: { iv?: boolean; signal?: number; potential?: number }) {
  a.iv = true;
  a.signal ??= clamp((a.potential ?? 1) + rng(s).gauss(0, 0.25), 0.4, 2.8);
}
export const inboundCountry = (s: GameState, mode: JobPost["remote"]) =>
  workCc(s, mode === "remote" ? undefined : defaultHireOffice(s, mode));
/** Internships last four months by default, capped by the local law where one exists (Spain RD 592/2014 and France
 *  Code de l'éducation L124-5: up to 6 months), and end with a decision. Leave it unanswered for two weeks and they say
 *  goodbye. An offer to stay is accepted if morale plus what they learned clears 75: otherwise they turn it down. */
export const INTERN_DAYS = INTERN_DEFAULT_DAYS;

export const defaultTp = (a: { techs: string[]; sk: Sk; tp?: Record<string, number> }) =>
  a.tp ?? Object.fromEntries(a.techs.map((t, i) => [t, Math.round(Math.max(20, Math.max(...a.sk) * (i ? 0.75 : 0.95)))]));
export function makePerson(
  s: GameState,
  a: { name: string; cc: string; sk: Sk; techs: string[]; trait: string; lead?: number },
  role: RoleId,
  salary: number,
): Person {
  const p: Person = {
    id: uid(s, "h"),
    name: a.name,
    sex: (a as { sex?: "f" | "m" }).sex ?? sexOfName(a.name),
    cc: a.cc,
    role,
    sk: a.sk.slice() as Sk,
    techs: a.techs.slice(),
    tp: { ...defaultTp(a) },
    morale: 86,
    fatigue: 20,
    salary,
    level: levelFor(craftOf(role, a.sk, careStart(role, levelFor(core(a)), a.sk[3])).v),
    track: "ic",
    levelSince: s.day,
    hired: s.day,
    readySince: null,
    trait: a.trait,
    lead: a.lead ?? 10,
    care: careStart(role, levelFor(core(a)), a.sk[3]),
    rel: relStart(role, levelFor(core(a)), a.sk[2]),
    sec: secStart(role, levelFor(core(a)), a.sk[0], a.sk[2]),
    db: dbStart(role, levelFor(core(a)), a.sk[0], a.sk[2]),
    rec: {},
    recSince: s.day,
    workDays: 0,
    gear: { pc: "presario", mon: "crt15", monN: 1, desk: "galant", chair: "basic" },
    sick: 0,
    hours: 0,
    activities: [],
    gains: {},
    hist: [],
  };
  p.joinedAs = titleOf(p); // [M120] the title they joined with, for their history
  return p;
}

/** [M36] Binary logit against the candidate's outside option (McFadden 1974):
 * U_us − U_out = 14·ln(salary / outside) + 0.015·(reputation − 30) + remote fit + trait.
 * `real` uses the hidden outside option; otherwise the estimate the player sees, centred on the ask. */
/** [M98] Where people want to work from. Before 2020 most wanted an office; after the pandemic hybrid is the
 * favourite and full remote common (Barrero, Bloom & Davis 2021, "Why working from home will stick"; WFH Research
 * SWAA). People abroad lean remote: moving country is the alternative. */
export function drawPref(r: { next: () => number }, y: number, abroad: boolean): Applicant["pref"] {
  const [on, hy] = y >= 2020 ? [0.25, 0.5] : y >= 2010 ? [0.55, 0.3] : [0.75, 0.17];
  const x = r.next() * (abroad ? 0.7 : 1) + (abroad ? 0.3 : 0);
  return x < on ? "onsite" : x < on + hy ? "hybrid" : "remote";
}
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
function hireNews(s: GameState, p: Person, team?: Team, left = 0, returning = false) {
  const details = {
    role: titleOf(p),
    pay: fmt$(p.salary),
    more: left > 0 ? feedMsg(" {{left}} more to hire on this post.", { left }) : "",
  };
  feed(
    s,
    "good",
    returning ? feedMsg("{{name}} is back", { name: p.name }) : feedMsg("{{name}} joined", { name: p.name }),
    team
      ? feedMsg("{{role}}. Team: {{team}}. Monthly pay: {{pay}}.{{more}}", { ...details, team: teamMsg(team) })
      : feedMsg("{{role}}. Monthly pay: {{pay}}.{{more}}", details),
    undefined,
    feedMsg("People team"),
  );
}
/** [#27] Seat someone hired outside the hiring flow (the board's CEO): a manager at a level, at the headquarters. */
export function admitDirect(s: GameState, p: Person, lvl: number) {
  p.eng = "employee";
  p.track = "mgr";
  p.level = Math.max(p.level, lvl);
  p.levelSince = s.day;
  seatNew(s, p, s.hq);
  signClauses(s, p);
  s.people.push(p);
  if (p.role === "ceo") ceoArrives(s);
  equipNewHire(s, p);
  hireNews(s, p);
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
