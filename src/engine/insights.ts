import { OVERDRAFT, odLimit, DEBT_STEPS } from "./life";
import { noComputer } from "./gear";
import { atRisk, exposureOf, hrCan } from "./employment";
import { insolv } from "./insolvency";
import { stepDone, executor, staleJobs } from "./exec";
import { spreadThin } from "./work";
import { fundingAdvice } from "./funding";
import { directorsFor } from "./orgs";
import { opsNeed } from "./reliability";
import { hrCov } from "./hr";
import { livingCost } from "./people";
import { pcMult, pcSpeed } from "./gear";
// What the company needs right now. Derived from the same numbers the simulation uses, so the
// advice is never fake: each insight names the cause and the fix.
import type { GameState } from "./types";
import { CATS } from "./data/categories";
import { roleOf } from "./data/people";
import { dateOf, fmt$, founder } from "./core";
import { jobHolidays } from "./vacation";
import { burn, mrr } from "./ledger";
import { ticketRate } from "./products";
import { backBill, informalLimit, inspectLambda } from "./tax";
import { hireBlock } from "./hiring";

export interface Insight { level: "bad" | "warn" | "tip"; title: string; text: string; go?: string }

/** Stable identity of an alert: its title without the numbers that change every day. */
export const alertKey = (i: Insight) => i.title.replace(/[−\-+]?[€\d][\d.,k%]*/g, "#").replace(/\s+/g, " ").trim();
const RANK = { tip: 0, warn: 1, bad: 2 } as const;
export const ACK_DAYS = 30;
/** Alerts you haven't acknowledged, or that came back (30 days on) or got worse since you did. */
export function unseen(s: GameState, all = insights(s)) {
  return all.filter((i) => { const a = s.ack[alertKey(i)]; return !a || s.day - a.day >= ACK_DAYS || RANK[i.level] > RANK[a.level]; });
}

const hasRole = (s: GameState, d: string) => s.people.some((p) => roleOf(p.role).d === d);

export function insights(s: GameState): Insight[] {
  const out: Insight[] = [];
  // [M120] going broke comes first
  { const v = insolv(s); if (v && s.company) out.push({ level: "bad", title: v.deadline ? `Insolvent: ${Math.max(0, v.deadline - s.day)} days to get above zero` : "Wages paid late", text: `Business cash ${fmt$(s.cash)}. ${v.deadline ? "If it's still below zero at the deadline, the company is wound up." : "Another month-end below zero and the company is insolvent."} Raise a round, take a loan, move your own money in (Personal → Bank account), pay yourself less, cut costs or sell a product.`, go: "finance" }); }
  // [M118] the quarter's plan waits for you
  if (s.exec && !s.exec.held && s.exec.props.length) out.push({ level: "warn", title: `${s.exec.q} executive meeting: pick the plan`, text: `${s.exec.props.length} proposals wait. Until you pick up to three, nobody works on a plan and the execs feel unheard.`, go: "company" });
  // [M129] overdrawn
  if (s.pdebt?.plan) out.push({ level: "warn", title: `Insolvency plan: ${fmt$(s.pdebt.plan.monthly)} a month, ${s.pdebt.plan.months} months left`, text: `${fmt$(s.pdebt.plan.left)} still to pay. No bank will lend to you until it's finished.`, go: "life" });
  else if (s.savings < 0) { const L = odLimit(s), d = s.pdebt;
    out.push({ level: "bad", title: d ? (d.step ? `A debt collector is chasing you: ${fmt$(-s.savings)}` : `Payments are bouncing: ${fmt$(-s.savings - L)} past your limit`) : `Your personal account is overdrawn: ${fmt$(-s.savings)}`,
      text: `${d ? `${d.step ? `Pay it back within ${Math.max(0, d.since + DEBT_STEPS.insolvent - s.day)} days or you'll have to declare personal insolvency. ` : `Get within your ${fmt$(L)} limit in ${Math.max(0, d.since + DEBT_STEPS.collect - s.day)} days, or it goes to a debt collector. `}` : `Your bank's limit is ${fmt$(L)}. `}The bank charges about ${Math.round(OVERDRAFT * 100)}% a year (${fmt$(Math.round(-s.savings * OVERDRAFT / 12))} a month). Pay yourself more from the company, cut costs (cheaper home, sell the car), or take a job.`, go: "life" }); }
  // [M128] no computer yet
  if (noComputer(s)) out.push({ level: "warn", title: "You don't have a computer", text: "You can't code, take gigs or build a product without one. Company → Equipment: a second-hand laptop or tower costs a fraction of a new one.", go: "company:gear" });
  // [M123] contractors who look like employees
  { const r = atRisk(s); if (r.length && !(s.delegate.employment && hrCan(s))) out.push({ level: "warn", title: `${r.length} ${r.length === 1 ? "contractor" : "contractors"} at risk of a labour inspection`, text: `Full-time, long-standing or managing people: inspectors could rule them employees (≈${fmt$(r.reduce((a, p) => a + exposureOf(s, p), 0))} in back social security and fines). Company → Employment: give them a proper contract.`, go: "company:employment" }); }
  // [M120] holiday requests pile up at scale: hand them to the leads
  { const n = s.people.filter((p) => p.vacReq && !p.founder).length;
    if (n >= 5 && !s.delegate.vacation) out.push({ level: "warn", title: `${n} holiday requests waiting`, text: "Unanswered requests lapse and sting. Team → Leadership: delegate holiday requests, and team leads (or the People team's lead) decide them for you.", go: "team" }); }
  // [M120] at scale, organizations with directors run the teams
  { const free = s.teams.filter((t) => t.members.length && !(s.orgs ?? []).some((o) => o.teams.includes(t.id)));
    if (free.length >= 5) out.push({ level: "tip", title: `${free.length} teams you steer by hand`, text: "Team → Teams → Group my teams: organizations share out the work by load, and a director moves people to the teams with the most work each month.", go: "team" });
    for (const o of s.orgs ?? []) if (!o.director && o.teams.length >= 2) { const d = directorsFor(s, o).sort((a, b) => (b.lead ?? 0) - (a.lead ?? 0))[0];
      out.push({ level: "tip", title: `${o.name} has no director`, text: d ? `${d.name} could direct it: re-balances weekly and moves people where the work is.` : "Promote or hire a manager (level 4+) in that department to direct it: re-balances weekly and moves people where the work is.", go: "team" }); } }
  { const fa = fundingAdvice(s); if (fa?.raise) out.push({ level: "tip", title: fa.title, text: fa.text, go: "finance" }); }
  for (const t of s.teams) { const w = spreadThin(s, t); if (w) out.push({ level: "tip", title: `${t.name} is spread thin`, text: `${w} Split it into squads on its team card (Team → Teams).`, go: "team" }); }
  { const st = staleJobs(s); if (st.length) out.push({ level: "warn", title: `${st.length} open post${st.length === 1 ? "" : "s"} the ${s.exec!.q} plan doesn't ask for`, text: `${st.map((j) => j.role).join(", ")}: posted for an earlier plan (or by hand). Hire anyway, or close them in Team → Hiring.`, go: "team" }); }
  { const mine = s.exec?.held ? s.exec.props.filter((o) => s.exec!.picked.includes(o.id)).flatMap((o) => o.steps ?? []).filter((st) => !stepDone(s, st) && !executor(s, st)) : [];
    if (mine.length) out.push({ level: "tip", title: `${mine.length} step${mine.length === 1 ? "" : "s"} of the quarter's plan need you`, text: mine.slice(0, 3).map((x) => x.l).join(" · ") + (mine.length > 3 ? " …" : ""), go: "company" }); }
  const monthlyNet = mrr(s) - burn(s);
  // [M61] unused holidays at your job: remind from September, or when you're worn out; they're lost on 31 Dec
  if (s.employment && !founder(s).vac) {
    const h = jobHolidays(s), d = dateOf(s), daysLeft = Math.round((new Date(d.getFullYear(), 11, 31).getTime() - d.getTime()) / 864e5), workdaysLeft = Math.round((daysLeft * 5) / 7), f = founder(s).fatigue;
    if (h.left >= 3 && (d.getMonth() >= 8 || f > 65 || h.left > workdaysLeft * 0.25))
      out.push({ level: h.left > workdaysLeft * 0.5 || (d.getMonth() >= 10 && h.left >= 5) ? "bad" : f > 65 || d.getMonth() >= 10 ? "warn" : "tip", title: `${h.left} days of holiday left this year`, text: `Unused days are lost on 31 December${daysLeft < 120 ? `, ${daysLeft} days from now` : ""}. ${f > 65 ? `You're tired (fatigue ${Math.round(f)}%): a week off resets you and lifts morale.` : "A week off resets fatigue and lifts morale for a month."}`, go: "work" });
  }
  if (monthlyNet < 0 && s.cash / -monthlyNet < 3) out.push({ level: "bad", title: `Runway: ${Math.max(0, s.cash / -monthlyNet).toFixed(1)} months`, text: `You spend ${fmt$(-monthlyNet)} more than recurring income each month. Take client work, cut costs, or look at a loan.`, go: "finance" });
  if (!s.company && s.informal.inc > informalLimit(s.informal.yr) * 0.5) {
    const lim = informalLimit(s.informal.yr), over = s.informal.inc > lim;
    out.push({ level: over ? "bad" : "warn", title: over ? "Freelancing unregistered" : `Unregistered income: ${Math.round((100 * s.informal.inc) / lim)}% of the limit`, text: over ? `You owe ≈${fmt$(backBill(s, 0.1, 0).total)} if you register now. Inspection risk ≈${Math.round(100 * (1 - Math.exp(-inspectLambda(s))))}% a year, and growing.` : `${fmt$(s.informal.inc)} of ${fmt$(lim)} this year. Above it you must register as self-employed.`, go: "company" });
  }
  for (const p of s.products) {
    if (p.stage === "dev") continue;
    const lam = ticketRate(p), W = p.fx.backlog / Math.max(0.1, lam);
    if (W > 3 && lam > 0.3) out.push({ level: W > 7 ? "bad" : "warn", title: `${p.name}: customers wait ${Math.round(W)} days for support`, text: `${lam.toFixed(1)} tickets a day and ${Math.round(p.fx.backlog)} unanswered. Slow support raises churn ×${p.fx.churn.toFixed(2)} and lowers the rating. ${hasRole(s, "support") ? "Give your support people more time on it." : "Hire a support specialist and put them on this product."}`, go: "team" });
    if (p.gtm.marketing < 0.05 && p.users < CATS[p.cat].M * 0.2) out.push({ level: "warn", title: `Nobody is marketing ${p.name}`, text: `Users only arrive by word of mouth. Marketing raises the rate of new users (up to ×5 the innovation rate). ${hasRole(s, "marketing") ? "Allocate your marketers to it." : "Hire a marketer."}`, go: "team" });
    if (p.stage === "live" && CATS[p.cat].b2b && p.gtm.sales < 0.05) out.push({ level: "tip", title: `${p.name} sells to businesses, but nobody sells it`, text: "Sales people lift paid conversion (up to +150%) and close multi-seat deals. Hire an account executive.", go: "team" });
    if (p.bugs > 15 + p.users / 1000) out.push({ level: p.bugs > 40 ? "bad" : "warn", title: `${p.name}: ${Math.round(p.bugs)} open bugs`, text: "Bugs drag the rating down and create support tickets. Raise the bug priority or add engineers and QA.", go: "products" });
    if (p.debt > 45) out.push({ level: "warn", title: `${p.name}: tech debt ${Math.round(p.debt)}%`, text: `Every task is ${Math.round((1 - Math.exp(-0.008 * p.debt)) * 100)}% slower. Give refactoring some priority.`, go: "products" });
    { const need = opsNeed(s, p); if (need) out.push({ level: "warn", title: `${p.name} needs operations`, text: `${need}. Hire an ops engineer (or form a Platform team): they restore service in minutes and prevent outages.`, go: "team" });
      else if (p.users > 5000 && p.gtm.ops < 0.1) out.push({ level: "warn", title: `${p.name} has ${Math.round(p.users / 1000)}k users and no one running servers`, text: "Outages become more likely as load grows. Hire an ops engineer.", go: "team" }); }
    const req = p.features.filter((f) => f.status === "todo" && f.origin === "request").length;
    if (req >= 4) out.push({ level: "tip", title: `${req} feature requests waiting on ${p.name}`, text: "Users want more than you ship. Ratings fall as the market's expectations rise. More engineers would help.", go: "products" });
  }
  const me = founder(s);
  if (me.activities.length >= 4 && s.people.length > 1) out.push({ level: "tip", title: "You're doing everything yourself", text: `Your day is split ${me.activities.length} ways. Hire people for the work you do least well.`, go: "team" });
  const idle = s.people.filter((p) => !p.founder && p.hours > 0 && p.activities.every((a) => !a.target));
  if (idle.length) out.push({ level: "warn", title: `${idle.length} ${idle.length === 1 ? "person has" : "people have"} nothing to do`, text: `${idle.map((p) => p.name.split(" ")[0]).join(", ")}: put them on a team, and point the team at a product or contract. Idle people lose morale.`, go: "team" });
  for (const t of s.teams) if (t.members.length >= 7 && !t.members.some((id) => s.people.find((p) => p.id === id)?.track === "mgr")) out.push({ level: "tip", title: `${t.name} is big without a manager`, text: "Communication overhead grows with n(n−1)/2. Split the team or promote a lead.", go: "team" });
  if (!s.company && s.gigsDone >= 3) out.push({ level: "tip", title: "Register a business", text: "Company invoices plus a bank account pay 10% more, and you'll need a company to hire.", go: "company" });
  if (s.company && !hireBlock(s) && s.people.length === 1 && s.products.some((p) => p.stage !== "dev")) out.push({ level: "tip", title: "Time for your first hire?", text: "A live product needs features, bug fixes, support and marketing. One person can't do it all.", go: "team" });
  const fin = s.people.some((p) => roleOf(p.role).d === "finance");
  if (!fin && s.company && (s.people.length >= 6 || s.loans.length > 0 || s.receivables.length >= 4)) out.push({ level: "tip", title: "Nobody keeps the books", text: "An accountant chases late invoices, shows the forecast's uncertainty and gives advice. Promote one to Finance Manager and you get a CFO with unit economics.", go: "team" });
  // [M91] back-office people scattered over product teams: give them their own team
  for (const [d, l] of [["finance", "Finance"], ["people", "People (HR)"]] as const) {
    const n = s.people.filter((p) => roleOf(p.role).d === d).length;
    if (n >= 2 && !s.teams.some((t) => t.duties?.includes(d))) out.push({ level: "tip", title: `Give ${d === "finance" ? "finance" : "HR"} its own team`, text: `You have ${n} ${d === "finance" ? "accountants" : "recruiters"}. A team responsible for ${l} with a Team Lead can take over ${d === "finance" ? "the yearly budget" : "holiday requests and the pay review"} (Team → Delegate), and asks for more people when the company outgrows it.`, go: "team" });
  }
  // [M91] back-office functions as you grow
  const hrN = s.people.filter((p) => roleOf(p.role).d === "people").length, staff = s.people.filter((p) => !p.founder).length;
  if (!hrN && s.company && (staff >= 15 || (staff >= 6 && s.jobs.length >= 3))) out.push({ level: "tip", title: "Nobody runs hiring", text: `${s.jobs.length} open ${s.jobs.length === 1 ? "role" : "roles"} and ${staff} staff. A recruiter brings more applicants, screens them, and as HR keeps people from quitting.`, go: "team" });
  else if (hrN && staff >= 40 && hrCov(s) < 0.6) out.push({ level: "tip", title: "HR is stretched", text: `About one HR person per 60 staff is usual. With ${staff} people, a second recruiter (or a People team) would cut quits.`, go: "team" });
  for (const p of s.people) if (p.notice) out.push({ level: "bad", title: `${p.name} is leaving in ${p.notice - s.day} days`, text: s.delegate.retention ? "Their manager already answered: they're going. Plan the handover." : "Answer in the inbox: counter-offer, promote, or let them go.", go: "team" });
  const lead = s.teams.find((t) => t.members.length >= 5 && !t.members.some((id) => { const x = s.people.find((q) => q.id === id); return x && x.track === "mgr" && x.level >= 3; }));
  if (lead) { const c = s.people.find((p) => lead.members.includes(p.id) && p.track === "ic" && p.level >= 2 && p.lead >= 40); if (c) out.push({ level: "tip", title: `${c.name} could lead ${lead.name}`, text: `Leadership ${Math.round(c.lead)}. A Team Lead cuts coordination overhead, lifts morale and asks you for the people the team needs.`, go: "team" }); }
  { const me = s.people.find((x) => x.founder)!; const L = livingCost(s);
    if (me.salary < L && (s.company || s.cash > L)) out.push({ level: s.savings <= 0 ? "bad" : "warn", title: "You pay yourself less than you need to live", text: `Living costs are ${fmt$(L)} a month and rising with inflation. ${s.savings <= 0 ? "With no savings left, money worries cut your focus and morale." : `Your savings (${fmt$(s.savings)}) cover the gap for now.`} Set your salary on the Team screen.`, go: "team" }); }
  { const me = s.people.find((x) => x.founder)!; if (me.gear.pc !== "nopc" && pcMult(s, me) < 0.92) out.push({ level: "tip", title: "Your computer is holding you back", text: `It's ${Math.round((1 - pcSpeed(s, me.gear.pc)) * 100)}% slower than a new machine. Upgrades are on the Company screen.`, go: "company" }); }
  return out;
}
