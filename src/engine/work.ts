import { tr, kept } from "../i18n/core";

import type { Duty, Activity, GameState, Person, Team, TargetRef } from "./types";

export const targetKey = (t: TargetRef) => (t.kind === "product" || t.kind === "contract" ? `${t.kind}:${t.id}` : t.kind);

/** Who is working on a target today (for the UI). */
export function peopleOn(s: GameState, t: TargetRef): { p: Person; a: Activity }[] {
  const k = targetKey(t);
  const out: { p: Person; a: Activity }[] = [];
  for (const p of s.people) for (const a of p.activities) if (a.target && targetKey(a.target) === k) out.push({ p, a });
  return out;
}

/** [M67] Share of a top agent's pace someone answers tickets at: 0.3 for anyone, up to 1.0 with full support skill
 * (support 70%, sales 15%, code and ops 7.5% each). A top specialist answers 40 tickets a day (TICKETS_PER_DAY). */
export const TICKETS_PER_DAY = 40;

/** [M83] Team duties. A team covers any mix of: building (features, bugs, debt), support (tickets), growth (marketing
 * and sales), ops (servers) and client work. No duties = a general squad that does everything on its products.
 * Functional teams (no building) cover every live product by default; squads that build cover the products you choose.
 * Ownership follows the "you build it, you run it" / functional split debate (Skelton & Pais 2019, Team Topologies:
 * stream-aligned vs. platform/enabling teams). */
export const DUTIES: { id: Duty; l: string; d: string[]; tip: string }[] = [
  { id: "build", l: "Build", d: ["eng", "design", "qa", "founder"], tip: kept("Features, bugs, tech debt, migrations") },
  {
    id: "product",
    l: "Product",
    d: ["product"],
    tip: kept("Product discovery: testing backlog ideas on every product it covers before the team builds them"),
  },
  { id: "support", l: "Support", d: ["support"], tip: kept("Answer customers' tickets") },
  { id: "growth", l: "Sales & marketing", d: ["marketing", "sales"], tip: kept("Marketing brings users, sales closes deals") },
  { id: "ops", l: "Ops", d: ["ops"], tip: kept("Run the servers, keep it up") },
  {
    id: "security",
    l: "Security",
    d: ["security", "eng", "ops"],
    tip: kept("Security work on every product it covers: cheaper, shorter breaches"),
  },
  { id: "sre", l: "SRE", d: ["ops", "eng"], tip: kept("Reliability engineering: fewer failed releases, every live product") },
  {
    id: "clients",
    l: "Client work",
    d: ["eng", "design", "qa", "founder"],
    tip: kept("Takes new gigs by default; finds clients between them"),
  },
  { id: "finance", l: "Finance", d: ["finance"], tip: kept("Books, budgets, collections, the property desk. Company-wide, no products") },
  { id: "people", l: "People (HR)", d: ["people"], tip: kept("Recruiting, onboarding, reviews, holidays. Company-wide, no products") },
  { id: "legal", l: "Legal", d: ["legal"], tip: kept("Contracts, subsidiaries, compliance, disputes. Company-wide, no products") },
];
/** Back-office duties serve the whole company, not products. */
export const BACK_OFFICE: Duty[] = ["finance", "people", "legal"];
export const covers = (t: Team, d: Duty) => !t.duties?.length || t.duties.includes(d);
/** [M139] The work-record buckets are saved in English and translated where they're shown; listed here so every language file has them. */
export const recLabels = () => [
  tr("Leading the team"),
  tr("Account management"),
  tr("Client delivery"),
  tr("Brand marketing"),
  tr("New business"),
  tr("Bug fixing"),
  tr("Customer support"),
  tr("Running servers"),
  tr("Sales"),
  tr("Marketing"),
  tr("Refactoring"),
  tr("Testing"),
  tr("Design"),
  tr("Feature work"),
  tr("Finance"),
];
