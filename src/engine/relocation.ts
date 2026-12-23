// [M80] Relocating people between cities. Moving is an investment decision for the employee (Sjaastad 1962, the
// human-capital model of migration): they move if the gain in real pay outweighs the cost of uprooting. Real pay =
// salary relative to the local market, so a pay cut to a cheaper city can still be a fair deal. "Roots" (family,
// friends, a partner's job) vary by person and grow with the years they've lived there (Mincer 1978, family migration).
import type { GameState, Person } from "./types";
import { cityById } from "./data/offices";
import { CNAME } from "./data/people";
import { hasEntity } from "./ledger";
import { feed, firstName, fmt$, rng } from "./core";
import { logistic } from "./models";
import { fnv } from "./rng";
import { marketRole, payLevel, payWhere } from "./wages";
import { localMarket, logCareer, workPlace } from "./people";
import { deskNeed, desksUsed, officeCap } from "./offices";
import { spend } from "./ledger";
import { homeCity } from "./homes";

/** The city someone lives in: set when they relocate; otherwise their office's city (on-site/hybrid). Remote: none known. */
export function livesIn(s: GameState, p: Person): string | null {
  if (p.founder) return homeCity(s);
  if (p.city) return p.city;
  if (p.mode === "remote") return null;
  const o = s.offices.find((x) => x.id === p.office) ?? s.offices.find((x) => x.id === s.hq);
  return o ? o.city : null;
}
/** Does working at this office mean moving house? (remote people in the same country can commute in) */
export function needsMove(s: GameState, p: Person, oid: string) {
  const o = s.offices.find((x) => x.id === oid);
  if (!o) return false;
  const home = livesIn(s, p);
  return home ? home !== o.city : cityById(o.city).cc !== p.cc;
}
/** Personal attachment to where they live, 0–1: a fixed share of who they are, plus time in the place. */
export const roots = (s: GameState, p: Person) => Math.min(1, ((fnv(p.id + "roots" + s.seed) % 1000) / 1000) * 0.7 + Math.min(0.3, (s.day - p.hired) / 365 / 20));
/** One-off cost to the company: a relocation allowance (≈ a month's new pay) + moving + €1,500 more across borders. */
export const relocCost = (s: GameState, p: Person, oid: string, salary: number) => {
  const o = s.offices.find((x) => x.id === oid)!, from = livesIn(s, p), intl = from ? cityById(from).cc !== cityById(o.city).cc : p.cc !== cityById(o.city).cc;
  return Math.round(salary + 2500 + (intl ? 1500 : 0));
};
/** Their pay where they'd go if their position against the market stayed the same. */
export function fairOffer(s: GameState, p: Person, oid: string) {
  const o = s.offices.find((x) => x.id === oid)!;
  const now = localMarket(s, p), there = marketRole(s, { city: o.city }, p.role, p.level);
  return Math.max(200, Math.round((p.salary * there) / Math.max(1, now) / 50) * 50);
}
/** P(they say yes): logistic in the change of real pay, the pull of a richer place, roots and personality. */
/** Moving back to their own country is the easiest move to accept; leaving it for a foreign one the hardest
 * (return migration and home bias: DaVanzo 1983, Repeat migration in the United States; Dustmann 2003). */
export function homeTie(s: GameState, p: Person, city: string) {
  const to = cityById(city).cc, from = workPlace(s, p).cc;
  return to === p.cc && from !== p.cc ? 2 : from === p.cc && to !== p.cc ? -0.6 : 0;
}
export function relocP(s: GameState, p: Person, oid: string, salary: number) {
  const o = s.offices.find((x) => x.id === oid);
  if (!o) return 0;
  const now = localMarket(s, p), there = marketRole(s, { city: o.city }, p.role, p.level);
  const real = (salary / Math.max(1, there)) / (p.salary / Math.max(1, now));
  const pull = Math.log(payLevel(s, { city: o.city }) / Math.max(0.05, payLevel(s, payWhere(s, p))));
  const trait = p.trait === "Ambitious" ? 0.6 : p.trait === "Calm" ? -0.3 : 0;
  const recent = p.relocNo && s.day - p.relocNo < 180 ? -1 : 0;
  return logistic(0.8 + 7 * Math.log(real) + 0.6 * pull - 3 * roots(s, p) + trait + recent + (p.morale - 60) / 40 + homeTie(s, p, o.city));
}

export function relocate(s: GameState, pid: string, oid: string, salary: number): string {
  const p = s.people.find((x) => x.id === pid), o = s.offices.find((x) => x.id === oid);
  if (!p || !o || p.founder) return "";
  if (!needsMove(s, p, oid)) return "";
  if (p.relocAsk && s.day - p.relocAsk < 30) return `You asked ${firstName(p)} less than a month ago.`;
  if (o.sublet?.whole) return `${o.name} is let to ${o.sublet.who}.`;
  if (officeCap(s, o) - desksUsed(s, o) < deskNeed(p.mode === "remote" ? "onsite" : p.mode)) return `${o.name} is full.`;
  { const cc = cityById(o.city).cc; if ((p.eng ?? "employee") === "employee" && s.entities && !hasEntity(s, cc, false)) return `You have no legal entity in ${CNAME[cc] ?? cc} to employ ${firstName(p)} there. Company → Employment: register one first.`; } // [M123]
  const cost = relocCost(s, p, oid, salary);
  if (s.cash < cost) return `A relocation costs ${fmt$(cost)}: not enough in the business account.`;
  p.relocAsk = s.day;
  const city = cityById(o.city).l;
  if (!rng(s).chance(relocP(s, p, oid, salary))) {
    p.relocNo = s.day;
    p.morale = Math.max(1, p.morale - 2);
    logCareer(s, p, "no", `Turned down a move to ${city} for ${fmt$(salary)}`);
    return `${firstName(p)} doesn't want to move to ${city}${salary < fairOffer(s, p, oid) ? " for that money" : ": their life is where they are"}.`;
  }
  const was = p.salary, from = livesIn(s, p);
  spend(s, "Recruiting|Relocation", cost, `${p.name} relocates to ${city}`);
  p.salary = Math.round(salary / 50) * 50;
  p.office = o.id; p.city = o.city;
  if (p.mode === "remote") p.mode = "onsite";
  p.morale = Math.min(100, p.morale + 4);
  logCareer(s, p, "office", `Relocated${from ? ` from ${cityById(from).l}` : ""} to ${city}`, was);
  feed(s, "good", `${p.name} moves to ${city}`, `New salary ${fmt$(p.salary)}/month (was ${fmt$(was)}). Relocation package: ${fmt$(cost)}.`);
  return `${firstName(p)} said yes: moving to ${city}.`;
}

/** You live where your home is: you can only sit in an office in that city. Fix it if offices or homes changed. */
export function founderSeat(s: GameState) {
  const me = s.people.find((p) => p.founder);
  if (!me || me.mode === "remote" || !s.offices.length) return;
  const o = s.offices.find((x) => x.id === me.office) ?? s.offices.find((x) => x.id === s.hq);
  const home = homeCity(s);
  if (o && o.city === home) { me.office = o.id; return; }
  const near = s.offices.find((x) => x.city === home);
  if (near) { me.office = near.id; return; }
  me.mode = "remote"; s.meAutoRemote = true;
  feed(s, "", "You work from home", `You live in ${cityById(home).l} and none of your offices is there. To work in an office, open one in ${cityById(home).l} or rent a home in a city where you have one (Personal → Home).`);
}

/** Everyone at one office moves to another in the same country. Same city: they just change desks.
 * Another city: each who'd have to move gets a relocation offer at their fair moving salary (they may say no and stay). */
export function movePlan(s: GameState, from: string, to: string) {
  const a = s.offices.find((x) => x.id === from), b = s.offices.find((x) => x.id === to);
  if (!a || !b) return null;
  const ppl = s.people.filter((p) => (p.office ?? s.hq) === from);
  const rows = ppl.map((p) => {
    if (p.founder) return { p, kind: homeCity(s) === b.city ? "desk" : "founder", cost: 0, sal: p.salary };
    if (p.mode === "remote" || !needsMove(s, p, to)) return { p, kind: "desk", cost: 0, sal: p.salary };
    const sal = Math.max(p.salary, fairOffer(s, p, to));
    return { p, kind: "move", cost: relocCost(s, p, to, sal), sal };
  });
  return { a, b, rows, free: officeCap(s, b) - desksUsed(s, b), need: rows.filter((r) => r.kind !== "founder").reduce((t, r) => t + deskNeed(r.p.mode), 0) };
}
export function moveEveryone(s: GameState, from: string, to: string): string {
  const pl = movePlan(s, from, to);
  if (!pl) return "";
  if (cityById(pl.a.city).cc !== cityById(pl.b.city).cc) return "Pick an office in the same country.";
  if (pl.b.sublet?.whole) return `${pl.b.name} is let to ${pl.b.sublet.who}.`;
  let moved = 0, yes = 0, no = 0, full = 0, broke = 0, founder = false;
  for (const r of pl.rows) {
    const p = r.p;
    if (r.kind === "founder") { founder = true; continue; }
    if (officeCap(s, pl.b) - desksUsed(s, pl.b) < deskNeed(p.mode === "remote" ? "remote" : p.mode) - 1e-9) { full++; continue; }
    if (r.kind === "desk") { const was = p.office; p.office = to; if (was !== to) { logCareer(s, p, "office", `Moved to ${pl.b.name}`); moved++; } continue; }
    if (s.cash < r.cost) { broke++; continue; }
    const m = relocate(s, p.id, to, r.sal);
    if (/said yes/.test(m)) yes++; else no++;
  }
  const parts = [moved && `${moved} moved desks`, yes && `${yes} agreed to relocate`, no && `${no} said no or were asked too recently and stay`, full && `${full} didn't fit (${pl.b.name} is full)`, broke && `${broke} couldn't be paid a relocation`, founder && `you'd need a home in ${cityById(pl.b.city).l} first`].filter(Boolean);
  const left = s.people.filter((p) => (p.office ?? s.hq) === from).length;
  return `To ${pl.b.name}: ${parts.join(", ") || "nobody to move"}.${left ? "" : ` ${pl.a.name} is empty now: rent it out, sublet it or leave it.`}`;
}
