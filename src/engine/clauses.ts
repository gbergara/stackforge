// [#19] Contract clauses: non-compete, IP assignment and confidentiality. You set a template; new hires sign it.
// - Non-compete: rivals are less keen to hire someone who can't join them (poaching falls with how enforceable it is);
//   candidates treat it as a pay cut (a compensating differential, Rosen 1986); where the law requires it, you pay
//   compensation when they leave (lump sum = salary × legal share × months).
// - IP assignment: employees' code is the company's by law (Spain LPI art. 97.4, Germany UrhG §69b, US "work made for
//   hire"), but a contractor keeps the copyright without a written assignment: when one leaves, they may claim it.
// - Confidentiality: without it, someone leaving for a rival can take your know-how with them.
import { feedMsg } from "../i18n/messages";
import { tr } from "../i18n/core";
import type { JobClauses, GameState, Person } from "./types";
import { feed, firstName, fmt$, rng } from "./core";
import { spend, hqCountry } from "./ledger";
import { ncLaw } from "./data/clauses";
import { legalCov } from "./employment";
import { cityById } from "./data/offices";

export const NO_CLAUSES: JobClauses = { nc: 0, ip: false, conf: false };
export const template = (s: GameState): JobClauses => s.jobClauses ?? NO_CLAUSES;
/** Where someone works, for the law that applies to their contract. */
const lawCc = (s: GameState, p: Person) => {
  const o = s.offices.find((x) => x.id === p.office);
  return p.mode === "remote" ? p.cc : o ? cityById(o.city).cc : hqCountry(s);
};
/** Contractors and freelancers are not employees: no non-compete for them, and their code needs an IP assignment. */
const notEmployee = (p: Person) => p.eng === "contractor" || p.eng === "freelance";

/** Set the template for new hires. The non-compete is capped by the law where you're based. */
export function setClauses(s: GameState, c: JobClauses): string {
  const law = ncLaw(hqCountry(s)),
    nc = Math.max(0, Math.min(law.max, Math.round(c.nc)));
  s.jobClauses = { nc, ip: !!c.ip, conf: !!c.conf };
  return tr("New contracts: {{v0}}.", { v0: clauseText(s.jobClauses) });
}
export const clauseText = (c: JobClauses) =>
  [
    c.nc ? tr("{{n}}-month non-compete", { n: c.nc }) : tr("no non-compete"),
    c.ip ? tr("IP assignment") : tr("no IP assignment"),
    c.conf ? tr("confidentiality") : tr("no confidentiality"),
  ].join(", ");
/** The clauses a person signs under a template: contractors get no non-compete. */
export const clausesFor = (p: Person, t: JobClauses): JobClauses => ({ ...t, nc: notEmployee(p) ? 0 : t.nc });
/** Whether someone's existing contract has the current template. */
export function clausesMatch(p: Person, t: JobClauses) {
  const a = p.clauses ?? NO_CLAUSES,
    b = clausesFor(p, t);
  return a.nc === b.nc && !!a.ip === !!b.ip && !!a.conf === !!b.conf;
}
/** What a new hire signs. */
export function signClauses(s: GameState, p: Person) {
  const t = template(s);
  if (t.nc || t.ip || t.conf) p.clauses = clausesFor(p, t);
}
/** Re-paper existing staff to the current template, one person or everyone who differs. */
export function updateClauses(s: GameState, id?: string): string {
  const t = template(s),
    people = s.people.filter((p) => !p.founder && !p.notice && (!id || p.id === id)),
    targets = people.filter((p) => !clausesMatch(p, t));
  if (!targets.length)
    return id ? tr("That contract already matches the current clauses.") : tr("Every contract already matches the current clauses.");
  for (const p of targets) p.clauses = clausesFor(p, t);
  return id ? tr("Updated {{name}}'s contract.", { name: targets[0].name }) : tr("Updated {{n}} contracts.", { n: targets.length });
}

/** How much a non-compete puts candidates off, as a share of pay (unpaid ones more). */
export function ncPenalty(s: GameState, cc: string): number {
  const n = template(s).nc;
  if (!n) return 0;
  return (ncLaw(cc).pay > 0 ? 0.03 : 0.06) * (n / 12);
}
/** Poaching multiplier: an enforceable non-compete keeps rivals away. */
export function ncShield(s: GameState, p: Person): number {
  const n = p.clauses?.nc ?? 0;
  if (!n) return 1;
  return 1 - 0.6 * ncLaw(lawCc(s, p)).enforce * Math.min(1, n / 12);
}
/** Compensation owed when someone with a paid non-compete leaves. */
export function ncCost(s: GameState, p: Person): number {
  const n = p.clauses?.nc ?? 0,
    law = ncLaw(lawCc(s, p));
  return n && law.pay ? Math.round(p.salary * law.pay * Math.min(n, law.max)) : 0;
}

/** On departure: pay the non-compete, and the risks of missing clauses. `rival` = they left for another company. */
export function clausesOnExit(s: GameState, p: Person, rival?: string) {
  const c = p.clauses ?? NO_CLAUSES,
    r = rng(s);
  const owed = ncCost(s, p);
  if (owed) {
    spend(s, "Salaries|Non-compete", owed, `Non-compete compensation for ${p.name}`);
    feed(
      s,
      "",
      feedMsg("Non-compete: {{name}}", { name: p.name }),
      feedMsg("They can't work for a competitor for {{n}} months. The law makes you pay for that: {{v}}.", { n: c.nc, v: fmt$(owed) }),
    );
  }
  // a contractor without an IP assignment owns what they wrote (Spain LPI art. 51; US 17 U.S.C. §201(b) needs a writing)
  if (notEmployee(p) && !c.ip && s.products.length && r.chance(0.25)) {
    const amt = Math.round((p.salary * r.range(2, 5)) / 100) * 100;
    feed(
      s,
      "decision",
      feedMsg("{{name}} claims the code they wrote", { name: p.name }),
      feedMsg(
        "Their contract had no IP assignment, so they say the copyright on their work is still theirs. They'll sign it over for {{amt}}, or you can fight it in court.",
        { amt: fmt$(amt) },
      ),
      [
        { label: feedMsg("Pay {{amt}}", { amt: fmt$(amt) }), action: { t: "ipClaim", name: p.name, amt, fight: false } },
        { label: feedMsg("Fight it"), action: { t: "ipClaim", name: p.name, amt, fight: true } },
      ],
    );
  }
  // without confidentiality, a rival learns what you're building
  if (rival && !c.conf && s.products.length && r.chance(0.3)) {
    const pr = [...s.products].sort((a, b) => b.users - a.users)[0];
    if (pr.users > 0) {
      const lost = Math.round(pr.users * 0.03);
      pr.users -= lost;
      feed(
        s,
        "bad",
        feedMsg("{{rival}} launches something familiar", { rival }),
        feedMsg(
          "{{v0}} had no confidentiality clause and took what they knew of {{product}} to {{rival}}. Some users try the copy: −{{lost}}.",
          { v0: firstName(p), product: pr.name, rival, lost },
        ),
      );
    }
  }
}
/** Settle or fight an IP claim. In court: a lawyer raises the odds; losing costs the claim and the legal bill. */
export function ipClaim(s: GameState, name: string, amt: number, fight: boolean): string {
  for (const f of s.feed)
    if (f.choices && !f.done && f.choices.some((c) => c.action.t === "ipClaim" && (c.action as { name: string }).name === name))
      f.done = true;
  if (!fight) {
    spend(s, "Professional services|IP settlements", amt, `IP assignment from ${name}`);
    return tr("{{name}} signs the code over to you for {{amt}}.", { name, amt: fmt$(amt) });
  }
  const fees = Math.round(amt * 0.5),
    win = 0.45 + 0.3 * legalCov(s);
  spend(s, "Professional services|Court costs", fees, `IP case against ${name}`);
  if (rng(s).chance(win)) return tr("You won: the court found the work was done for you. Legal costs {{fees}}.", { fees: fmt$(fees) });
  spend(s, "Professional services|IP settlements", amt * 2, `IP case lost to ${name}`);
  return tr("You lost: you pay {{v0}} for the rights, plus {{fees}} in legal costs.", { v0: fmt$(amt * 2), fees: fmt$(fees) });
}
