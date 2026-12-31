import { priceLevel, citiesIn, cityById, homeCityOf } from "./data/offices";
// The job market for you: openings at companies, applications, interviews, annual reviews and promotions.
import type { GameState, Opening } from "./types";
import { year } from "./core";
import { BIG_CLIENTS, CLIENTS } from "./data/gigs";
import { JOB_NEED, TOP_IC, TRACK_SKILLS, trackSkill, jobTitle, marketPay } from "./data/people";
import { core } from "./people";
import { techLevel } from "./work";
import { logistic } from "./models";

export const MORE: [string, string][] = [
  ["consultancy", "Accenda Consulting"],
  ["software house", "Indra Soluciones"],
  ["e-commerce", "TiendaRed"],
  ["startup", "Kubo Labs"],
  ["games studio", "Pixel Norte"],
  ["media group", "Grupo Prensa Sur"],
];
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
