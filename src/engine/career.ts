import { feedMsg } from "../i18n/messages";
import { tr } from "../i18n/core";
import { priceLevel, citiesIn, cityById, homeCityOf } from "./data/offices";
import { CONTINENT_OF } from "./data/atlas/parse";
/** [M122] markets that hire remote developers from abroad, biggest first */
const ABROAD = ["US", "GB", "DE", "NL", "CH", "IE", "CA", "SE", "IL", "AU", "FR", "DK", "NO", "SG", "AE", "FI", "AT", "BE", "LU", "JP"];
// The job market for you: openings at companies, applications, interviews, annual reviews and promotions.
import type { GameState, Opening } from "./types";
import { dateStr, feed, fmt$, isSolo, rng, uid, year } from "./core";
import { BIG_CLIENTS, CLIENTS } from "./data/gigs";
import { localFirms } from "./localNames";
import { BAND, JOB_NEED, NAMES, TOP_IC, TRACK_SKILLS, trackSkill, jobStack, jobTitle, marketPay, payDraw } from "./data/people";
import { core } from "./people";
import { demand } from "./macro";
import { salaryStr, payday, personal } from "./life";
import { techLevel } from "./work";
import { clamp, logistic } from "./models";

export const MORE: [string, string][] = [
  ["consultancy", "Accenda Consulting"],
  ["software house", "Indra Soluciones"],
  ["e-commerce", "TiendaRed"],
  ["startup", "Kubo Labs"],
  ["games studio", "Pixel Norte"],
  ["media group", "Grupo Prensa Sur"],
];
const COMPANIES = [...BIG_CLIENTS, ...MORE];
/** [#89] employers where you live: Spain's originals, or local names in the local language */
const companiesFor = (cc: string): [string, string][] => (cc === "ES" ? COMPANIES : (({ big, emp }) => [...big, ...emp])(localFirms(cc)));

/** Weekly arrival of openings that fit you: Poisson with λ = (0.6, or 1.2 with no experience) × demand(year) × (1 + rep/100). */
export function careerTick(s: GameState) {
  const r = rng(s);
  s.jobBoard = s.jobBoard.filter((o) => o.expires > s.day && o.company !== s.employment?.client);
  if (s.day % 7 === 3 && s.jobBoard.length < 6) {
    // beginners see more: companies hire many more interns and juniors than seniors
    const n = r.poisson((0.6 + (core(s.people.find((p) => p.founder)!) < JOB_NEED[0] ? 0.6 : 0)) * demand(s) * (1 + s.rep / 100));
    for (let i = 0; i < n; i++) {
      const o = opening(s);
      if (o) s.jobBoard.push(o);
    }
  }
  for (const a of s.applications.slice()) if (s.day >= a.decide) decide(s, a);
  reviewTick(s);
}
/** [M60] Which job you're offered follows your skills: the family is drawn with weight (skill + 5)², the level is your
 * level in that skill ± 1. With no experience (skill under the Junior bar) most openings are internships. */
export function trackOdds(s: GameState): number[] {
  const me = s.people.find((p) => p.founder)!,
    // [#131] specialist families only once you have that skill (skill², no head start), SRE jobs from 2003
    w = [...me.sk.map((v) => (v + 5) ** 2), ...[4, 5, 6].map((k) => (k === 4 && year(s) < 2003 ? 0 : trackSkill(me, k) ** 2))],
    t = w.reduce((a, x) => a + x, 0);
  return w.map((x) => x / t);
}
export const levelIn = (v: number) => JOB_NEED.reduce((a, m, i) => (v >= m ? i : a), -1);
/** [#116] where a client is; older saves: a name from Spain's client lists is Spanish, in the Spanish city where you own a
 * home, else Spain's first city; any other client is where you live */
export function clientPlace(s: GameState, c: { cc?: string; city?: string; name: string }): { cc: string; city: string } {
  if (c.cc && c.city) return { cc: c.cc, city: c.city };
  if ([...CLIENTS, ...BIG_CLIENTS].some(([, n]) => n === c.name)) {
    const own = (s.props ?? []).map((p) => (p as { city?: string }).city).find((x) => x && cityById(x).cc === "ES");
    return { cc: "ES", city: own ?? (cityById(homeCityOf(s)).cc === "ES" ? homeCityOf(s) : citiesIn("ES")[0].id) };
  }
  const h = homeCityOf(s);
  return { cc: cityById(h).cc, city: h };
}
/** [#121] offers saved without a city meant "where you live", so they followed you when you moved: place them where the
 * employer is (a Spanish firm in Spain) */
export function fixOpenings(s: GameState) {
  for (const o of [...(s.jobBoard ?? []), ...(s.applications ?? []).map((a) => a.opening)])
    if (o && !o.city) o.city = clientPlace(s, s.clients?.[o.company] ?? { name: o.company }).city;
}
/** [#389] The top of an employer's pay range: 120% of the going rate for the level where the job is (compa-ratio 1.2). */
export const RANGE_TOP = 1.2;
export function rangeTop(s: GameState, o: { lvl?: number; intern?: boolean; city?: string; remote?: boolean }): number {
  const home = cityById(homeCityOf(s)),
    at = o.city ? cityById(o.city) : home,
    local = at.cc === home.cc ? priceLevel(s) : at.pay * (o.remote ? 0.8 : 1);
  return Math.round((marketPay(o.lvl ?? 1, year(s)) * local * (o.intern ? 0.5 : 1) * RANGE_TOP) / 50) * 50;
}
function opening(s: GameState): Opening | null {
  const r = rng(s),
    me = s.people.find((p) => p.founder)!;
  const odds = trackOdds(s);
  let u = r.next(),
    track = 0;
  while (track < odds.length - 1 && u > odds[track]) {
    u -= odds[track];
    track++;
  }
  while (track > 0 && !odds[track]) track--;
  const raw = clamp(Math.round(r.gauss(levelIn(trackSkill(me, track)), 0.6)), -1, TOP_IC),
    intern = raw < 0,
    lvl = Math.max(0, raw);
  // happy clients you've freelanced for post openings too, and think of you first
  const e = s.employment,
    mine = (n: string) => e?.client === n;
  const happy = Object.values(s.clients).filter((c) => c.gigs > 0 && c.sat >= 65 && !mine(c.name));
  const others = companiesFor(cityById(homeCityOf(s)).cc).filter(([, n]) => !mine(n));
  const fan = happy.length && r.chance(0.3) ? r.pick(happy) : null;
  const [ctype, company] = fan ? [fan.type, fan.name] : r.pick(others);
  // interns: Spanish "becas" paid about half a junior wage
  let sal = Math.round((marketPay(lvl, year(s)) * priceLevel(s) * (intern ? 0.5 : 1) * payDraw(r, lvl)) / 50) * 50;
  // recruiters don't pitch a step down; to poach you they aim for 10–25% more than you earn now, as far as their pay range goes
  if (e && (intern || lvl < (e.intern ? 0 : (e.lvl ?? 0)))) return null;
  let raise = e ? Math.round((e.salary * r.range(1.1, 1.25)) / 50) * 50 : 0;
  // [M122] where: mostly your own city; some elsewhere in your country (remote, more so after 2010); a few remote roles
  // abroad from the big hiring markets once remote work spreads (Upwork 2005, remote-first firms 2010s, 2020 boom).
  // Pay: the employer's market, with a remote discount for location-based pay (GitLab-style geo pay ≈ ×0.8).
  const y = year(s),
    home = cityById(homeCityOf(s)),
    remoteP = y >= 2020 ? 0.5 : y >= 2010 ? 0.15 : 0.04;
  let city: string | undefined,
    remote = y >= 2020 && r.chance(0.5);
  const u2 = r.next();
  if (u2 < remoteP * 0.35 && !intern) {
    const big = ABROAD.filter((cc) => cc !== home.cc && (y >= 2008 || CONTINENT_OF[cc] === CONTINENT_OF[home.cc]));
    const cc = big.length ? big[Math.min(big.length - 1, Math.floor(Math.pow(r.next(), 1.6) * big.length))] : home.cc; // the biggest markets most often
    const c = r.pick(citiesIn(cc));
    if (c && c.cc !== home.cc) {
      city = c.id;
      remote = true;
      sal = Math.max(sal, Math.round((marketPay(lvl, y) * c.pay * 0.8 * payDraw(r, lvl)) / 50) * 50);
    }
  } else if (u2 < remoteP) {
    const c = r.pick(citiesIn(home.cc).filter((x) => x.id !== home.id));
    if (c) {
      city = c.id;
      remote = true;
    }
  }
  // [#116] a former client in another country hires where it is: on site there, or remote as often as remote roles appear
  if (fan) {
    const at = clientPlace(s, fan);
    if (at.cc !== home.cc) {
      city = at.city;
      remote = r.chance(remoteP);
      // their market's pay (×0.8 remote, as for other roles abroad)
      sal = Math.round((marketPay(lvl, y) * cityById(at.city).pay * (intern ? 0.5 : 1) * (remote ? 0.8 : 1) * payDraw(r, lvl)) / 50) * 50;
      if (e) raise = Math.round((e.salary * 1.1) / 50) * 50;
    }
  }
  if (e) {
    // [#389] nobody pays over the top of the range to poach you; an offer that doesn't beat your pay isn't made
    sal = Math.max(sal, Math.min(raise, rangeTop(s, { lvl, intern, city: city ?? home.id, remote })));
    if (sal <= e.salary) return null;
  }
  const [main, extra] = jobStack(track, year(s)),
    want = main.length ? [r.pick(main), ...extra.filter(() => r.chance(0.35)).slice(0, 2)] : [];
  const foreign = !fan && city && cityById(city).cc !== home.cc ? cityById(city).cc : undefined;
  const sur = foreign ? (NAMES[foreign]?.[1] ?? ["Global"]) : [];
  const [ctype2, company2] = foreign
    ? [
        r.pick(["software house", "startup", "SaaS company", "agency", "consultancy"]),
        `${r.pick(sur)} ${r.pick(["Labs", "Software", "Digital", "Systems", "Technologies", "& Partners"])}`,
      ]
    : [ctype, company];
  return {
    id: uid(s, "op"),
    city: city ?? home.id, // [#121] where it was posted: a move doesn't take it with you
    company: company2,
    ctype: ctype2,
    role: jobTitle(track, lvl, intern, year(s)),
    lvl,
    intern,
    track,
    techs: want,
    salary: sal,
    need: intern ? 0 : JOB_NEED[lvl],
    expires: s.day + r.int(14, 40),
    remote,
  };
}
/** [M50] Interview success: logistic in (your skill − the level's bar), plus reputation and, for past clients, what they know of your work. */
const mySkill = (s: GameState, track?: number) => {
  const me = s.people.find((p) => p.founder)!;
  return track == null ? core(me) : trackSkill(me, track);
};
/** Referral bonus (in skill points) from a client who knows your work: satisfaction above 50, plus up to three jobs together. */
export const knowsYou = (s: GameState, company: string) => {
  const c = s.clients[company];
  return c && c.gigs > 0 ? Math.max(0, (c.sat - 50) / 3) + 3 * Math.min(3, c.gigs) : 0;
};
/** How well you know what they use: mean proficiency over the job's technologies, 0–1 (null if none asked). */
export function techMatch(s: GameState, o: { techs?: string[] }): number | null {
  if (!o.techs?.length) return null;
  const me = s.people.find((p) => p.founder)!;
  return o.techs.reduce((a, t) => a + techLevel(me, t), 0) / o.techs.length / 100;
}
/** Knowing their stack is worth up to +18 skill points at interview; not knowing it costs up to −6 (interns: half). */
export const techBonus = (s: GameState, o: Opening) => {
  const m = techMatch(s, o);
  return m == null ? 0 : (m - 0.25) * 24 * (o.intern ? 0.5 : 1);
};
export const passP = (s: GameState, o: Opening) =>
  logistic(mySkill(s, o.track) - o.need + s.rep / 20 + (o.intern ? 4 : 0) + knowsYou(s, o.company) + techBonus(s, o), 0.18, 0);
export function applyJob(s: GameState, id: string): string {
  const o = s.jobBoard.find((x) => x.id === id);
  if (!o) return tr("That opening has closed.");
  if (!isSolo(s)) return tr("You have employees. You can't take a job and leave them.");
  s.jobBoard = s.jobBoard.filter((x) => x !== o);
  if (s.employment?.client === o.company)
    return tr("You already work at {{company}}. Ask for a promotion instead.", { company: o.company });
  if (s.applications.some((a) => a.opening.company === o.company))
    return tr("You're already waiting to hear from {{company}}.", { company: o.company });
  s.applications.push({ id: uid(s, "ap"), opening: o, decide: s.day + rng(s).int(5, 14) });
  return tr("Applied to {{company}}. Interviews take a week or two.", { company: o.company });
}
function decide(s: GameState, a: GameState["applications"][number]) {
  s.applications = s.applications.filter((x) => x !== a);
  const o = a.opening;
  if (s.employment?.client === o.company) return; // you joined them in the meantime
  if (!rng(s).chance(passP(s, o))) {
    feed(
      s,
      "",
      feedMsg("{{company}} said no", { company: o.company }),
      feedMsg("They went with another candidate for {{role}}.", { role: o.role }),
      undefined,
      o.company,
    );
    return;
  }
  s.jobOffer = {
    id: uid(s, "jo"),
    client: o.company,
    ctype: o.ctype,
    salary: o.salary,
    expires: s.day + 10,
    sideShare: 0.2,
    lvl: o.lvl,
    role: o.role,
    intern: o.intern,
    track: o.track,
    techs: o.techs,
    remote: o.remote,
    city: o.city ?? homeCityOf(s),
  };
  feed(
    s,
    "decision",
    feedMsg("{{company}} offers you a job", { company: o.company }),
    feedMsg("{{role}}, {{v1}}{{v2}}. Answer by {{v3}}.", {
      role: o.role,
      v1: salaryStr(o.salary, s),
      v2: o.remote ? feedMsg(", remote") : "",
      v3: dateStr(s, s.day + 10),
    }),
    [
      { label: feedMsg("Accept"), action: { t: "acceptJob" } },
      { label: feedMsg("Ask for 15% more"), action: { t: "counterJob" } },
      { label: feedMsg("Decline"), action: { t: "declineJob" } },
    ],
    o.company,
  );
}
/** Annual review: promotion when your skill meets the next bar; otherwise an inflation raise. Layoffs in downturns. */
/** Next step on the ladder: intern → Junior at the Junior bar, then each level's bar, in the job's own skill. */
export function nextStep(s: GameState) {
  const e = s.employment!,
    lvl = e.lvl ?? 1,
    track = e.track ?? 0;
  const to = e.intern ? 0 : lvl + 1;
  return {
    to,
    need: JOB_NEED[Math.min(TOP_IC, to)],
    have: mySkill(s, track),
    skill: TRACK_SKILLS[track],
    title: jobTitle(track, to, false, year(s)),
    top: !e.intern && lvl >= TOP_IC,
  };
}
function promote(s: GameState, why: string) {
  const e = s.employment!,
    n = nextStep(s);
  e.salary = e.intern
    ? Math.max(Math.round((e.salary * 1.7) / 50) * 50, marketPay(0, year(s)))
    : Math.round((e.salary * BAND[n.to]) / BAND[n.to - 1] / 10) * 10;
  e.intern = false;
  e.lvl = n.to;
  e.role = n.title;
  cvRole(s, n.title);
  feed(
    s,
    "good",
    feedMsg("{{client}}: you're now {{title}}", { client: e.client, title: n.title }),
    feedMsg("{{why}} Now {{v1}}.", { why, v1: salaryStr(e.salary, s) }),
    undefined,
    e.client,
  );
}
/** Annual review (or at the end of a six-month internship): promotion when your skill meets the next bar. Layoffs in downturns. */
function reviewTick(s: GameState) {
  const e = s.employment;
  if (!e) return;
  e.lvl ??= 1;
  if (s.day === e.raiseAt - 1) {
    e.reviews = (e.reviews ?? 0) + 1;
    const n = nextStep(s);
    e.raiseAt += e.intern ? 182 : 365;
    if (!n.top && Math.round(n.have) >= n.need)
      promote(
        s,
        `${e.intern ? "End of the internship" : "Annual review"}: your ${n.skill} ${Math.round(n.have)} meets the bar (${n.need}).`,
      );
    else if (e.intern)
      feed(
        s,
        "",
        feedMsg("{{client}} extends your internship", { client: e.client }),
        feedMsg("{{title}} needs {{skill}} {{need}}; you're at {{v3}}. Another six months.", {
          title: n.title,
          skill: feedMsg(n.skill),
          need: n.need,
          v3: Math.round(n.have),
        }),
        undefined,
        e.client,
      );
  }
  // [M51] downturn layoffs: monthly hazard 0.4% × (2 − demand)², non-trivial only in recessions
  if (s.day % 30 === 20 && rng(s).chance(0.004 * Math.max(0, 2 - demand(s)) ** 2 * (s.day - e.since > 730 ? 0.6 : 1))) {
    payday(s, true);
    s.employment = null;
    cvEnd(s, "Laid off in a downturn");
    feed(
      s,
      "bad",
      feedMsg("{{client}} let you go", { client: e.client }),
      feedMsg("Cutbacks: the economy is bad. Two months' severance: {{v0}}.", { v0: fmt$(e.salary * 2) }),
      undefined,
      e.client,
    );
    personal(s, e.salary * 2, `Severance from ${e.client}`);
  }
}
/** Your CV writes itself: jobs, titles and dates. */
export function cvStart(s: GameState, company: string, ctype: string, title: string, where?: { city?: string; remote?: boolean }) {
  s.cv.push({ company, ctype, from: s.day, roles: [{ day: s.day, title }], city: where?.city, remote: where?.remote });
}
export function cvRole(s: GameState, title: string) {
  const j = s.cv[s.cv.length - 1];
  if (j && j.to == null) j.roles.push({ day: s.day, title });
}
export function cvEnd(s: GameState, why: string) {
  const j = s.cv[s.cv.length - 1];
  if (j && j.to == null) {
    j.to = s.day;
    j.why = why;
  }
}
export function askPromotion(s: GameState): string {
  const e = s.employment;
  if (!e) return "";
  const n = nextStep(s);
  if (n.top) return tr("You're at the top of the ladder.");
  if (Math.round(n.have) < n.need)
    return tr("Your manager says not yet: {{title}} needs {{skill}} {{need}} (you're at {{v3}}).", {
      title: n.title,
      skill: n.skill,
      need: n.need,
      v3: Math.round(n.have),
    });
  if (s.day - e.since < (e.intern ? 90 : 180)) return tr("Too soon: you joined less than {{v0}} months ago.", { v0: e.intern ? 3 : 6 });
  promote(s, "You asked, and your work backs it up.");
  return "";
}
