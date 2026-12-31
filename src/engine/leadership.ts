import { hiringFreeze } from "./layoffs";
import { canAfford } from "./runway";
import { teamMsg } from "./teamNames";
import { feedMsg, type FeedMessage, type FeedText } from "../i18n/messages";
import { tr } from "../i18n/core";
import type { ProbationReview } from "./exits";
import { craftOf } from "./people";
import { reliability } from "./reliability";
import { logCareer } from "./people";
import { deptCap, hrCov, recruitingAdvice } from "./hr";
import { teamHeadroom } from "./budget";
import { clientPolicy, gigPayFor, teamFreeIn, teamMeetsBar } from "./contracts";
// Leads, managers and directors run part of the company for you. Every month each lead looks at
// what their team works on and asks for the people it lacks, with a reason; directors propose
// new teams when a team gets too big to manage or mixes unrelated jobs.
import type { Duty, GameState, JobPost, Person, Product, RoleId, Team } from "./types";
import { covers, allProducts, sharesOf, supportQ, TICKETS_PER_DAY } from "./work";
import { feed, fmt$, person } from "./core";
import { CATS } from "./data/categories";
import { roleOf } from "./data/people";
import { productMarket, ticketRate } from "./products";
import { hireBlock, postJob, jobMarket } from "./hiring";
import { localMarket } from "./people";
import { leadShare, perfOf, probationPerf } from "./people";
import { vacationAnswer } from "./vacation";
import { rng } from "./core";

/** [M34] Graicunas (1933): relationships a manager handles with n direct reports. */
export const graicunas = (n: number) => n * (Math.pow(2, n - 1) + n - 1);
/** [M35] square-root staffing (Halfin & Whitt 1981): agents = R + β√R, R = λ/μ offered load. */
export const sqrtStaffing = (lambda: number, mu: number, beta = 0.5) => {
  const R = lambda / mu;
  return R + beta * Math.sqrt(R);
};
/** [M35] Effective support agents a product needs on a working day: square-root staffing with μ = 40 tickets per
 * effective agent-day ([M67]; each support person counts by supportQ × their share of time on the product). */
export const supportNeed = (p: Product) => sqrtStaffing((ticketRate(p) * 7) / 5, TICKETS_PER_DAY);
/** Effective support agents already answering a product: actual work allocation when the day has run, else an
 * estimate from the support rosters so weekend ticks and fresh saves use the same capacity model. */
export function supportHave(s: GameState, p: Product): number {
  if ((p.gtm?.support ?? 0) > 0) return p.gtm.support;
  let n = 0;
  for (const x of s.people) {
    if (x.founder || roleOf(x.role).d !== "support") continue;
    const share = sharesOf(s, x).find((a) => a.target.kind === "product" && a.target.id === p.id)?.share ?? 0;
    if (share > 0) n += share * supportQ(x) * Math.min(1.15, x.morale / 75);
  }
  return n;
}
/** Support capacity against ticket demand in calendar-day tickets, using the same effective-agent model as work. */
export function supportLoad(s: GameState) {
  let capacity = 0,
    demand = 0,
    need = 0;
  for (const p of s.products) {
    if (p.stage === "dev") continue;
    const lam = ticketRate(p);
    demand += lam;
    capacity += supportHave(s, p) * TICKETS_PER_DAY * (5 / 7);
    if (lam > 0.8) need += supportNeed(p);
  }
  return { capacity, demand, ratio: demand > 0 ? capacity / demand : 0, need };
}
export const supportOverstaffed = (s: GameState) => {
  const x = supportLoad(s);
  return x.demand > 0 && x.capacity >= x.demand;
};
/** Products past their demand ceiling and already well rated do not need more builders: move them to new markets,
 * growth or new products instead of hiring developers to pile features into a saturated product. */
export const BUILD_SATURATION_RATING = 4.3;
export const saturatedForBuild = (s: GameState, p: Product) =>
  p.stage !== "dev" && p.frozen == null && p.users >= productMarket(s, p).M && p.rating >= BUILD_SATURATION_RATING;
export const buildHasRoom = (s: GameState) => s.products.some((p) => p.stage === "dev" || (p.frozen == null && !saturatedForBuild(s, p)));

export interface Need {
  role: RoleId;
  why: FeedMessage;
  weight: number /** [M120] how many people it takes (default 1) */;
  n?: number /** [M120] the product it is for; company-wide needs (HR, finance) have none */;
  pid?: string;
}

/** What a team is missing, judged from the products and contracts it works on. */
/** The lead of Finance or People: the senior lead in a dedicated team, else the department head even when teamless
 * (C-levels sit in Leadership, not in teams). */
export function backOfficeLead(s: GameState, duty: "finance" | "people"): Person | null {
  const inTeams = s.teams
    .filter((t) => t.duties?.includes(duty))
    .flatMap((t) => t.members.map((id) => person(s, id)))
    .filter((p): p is Person => !!p && !p.founder && leadShare(p) > 0 && !p.notice);
  const deptHeads = s.people.filter((p) => !p.founder && !p.notice && leadShare(p) > 0 && p.level >= 4 && roleOf(p.role).d === duty);
  return [...new Set([...inTeams, ...deptHeads])].sort((a, b) => b.level - a.level || b.lead - a.lead)[0] ?? null;
}
export interface TeamNeedsContext {
  onProd: Map<string, Team[]>;
  has: Map<string, number>;
  staff?: number;
  supportOver?: boolean;
  /** rebalancing may move an existing support person even when the company already has enough capacity overall */
  rebalance?: boolean;
}
export const teamNeedsContext = (): TeamNeedsContext => ({ onProd: new Map(), has: new Map() });
export function teamNeeds(s: GameState, t: Team, ctx: TeamNeedsContext = teamNeedsContext()): Need[] {
  const out: Need[] = [];
  // [M91] dedicated back-office teams ask for people when the company outgrows them
  let staff = ctx.staff;
  if (staff == null) {
    staff = 0;
    for (const p of s.people) if (!p.founder) staff++;
    ctx.staff = staff;
  }
  if (t.duties?.includes("people")) {
    if (staff >= 25 && hrCov(s) < 0.6)
      out.push({
        role: "recruiter",
        weight: 3,
        n: Math.max(1, Math.ceil(((0.8 - hrCov(s)) * staff) / 60)),
        why: feedMsg("{{staff}} staff and HR covers {{v1}}% of them (about one HR person per 60 is usual)", {
          staff,
          v1: Math.round(hrCov(s) * 100),
        }),
      });
    else {
      const ra = recruitingAdvice(s);
      if (ra.short)
        out.push({
          role: "recruiter",
          weight: 2.5,
          why: feedMsg(
            "{{openings}} open position{{v1}} with {{recruiters}} recruiter{{v3}} (one runs about a dozen at a time); recruiting coverage is {{v2}}%",
            {
              openings: ra.openings,
              v1: ra.openings === 1 ? "" : "s",
              recruiters: ra.recruiters,
              v3: ra.recruiters === 1 ? "" : "s",
              v2: Math.round(ra.coverage * 100),
            },
          ),
        });
    }
  }
  if (t.duties?.includes("finance")) {
    const f = deptCap(s, "finance").cap;
    if (staff > 40 * Math.max(0.5, f))
      out.push({
        role: "accountant",
        weight: 2.5,
        n: Math.max(1, Math.ceil(staff / 40 - f)),
        why: feedMsg("{{staff}} staff for {{v1}} accountants' worth of capacity (payroll, budgets, taxes)", { staff, v1: f.toFixed(1) }),
      });
    else if (s.receivables.length > 10 * Math.max(0.5, f))
      out.push({ role: "accountant", weight: 2, why: feedMsg("{{length}} unpaid invoices to chase", { length: s.receivables.length }) });
  }
  // Client teams: their work is contracts, not products. When they are at the policy's job or time limit and
  // fitting offers are waiting, they need one more person for the work they actually deliver.
  if (t.focus === "clients" || t.duties?.includes("clients")) {
    const mine = s.contracts.filter((c) => t.alloc.some((a) => a.target.kind === "contract" && a.target.id === c.id && (a.share ?? 0) > 0));
    if (mine.length) {
      const pol = clientPolicy(s),
        lim = pol.maxJobs > 0 ? pol.maxJobs : Math.max(1, Math.ceil(t.members.length / 3)),
        free = teamFreeIn(s, t.id),
        atJobs = mine.length >= lim,
        atTime = free.committed >= pol.maxShare - 0.05,
        // the quick checks come first: who could do the work takes a look at everybody's skills
        waiting =
          atJobs || atTime
            ? s.offers.filter(
                (o) =>
                  !o.skip &&
                  gigPayFor(s, o) / Math.max(1, o.d) >= pol.minDay &&
                  o.d >= pol.minDays &&
                  o.d <= pol.maxDays &&
                  teamMeetsBar(s, t.id, o).ok,
              ).length
            : 0;
      if (waiting > 0) {
        const rem = new Map<string, number>();
        for (const c of mine)
          for (const task of c.tasks) {
            const left = Math.max(0, task.total - task.done);
            if (left > 0.01) rem.set(task.kind, (rem.get(task.kind) ?? 0) + left);
          }
        const topKind = [...rem.entries()].sort((a, b) => b[1] - a[1])[0]?.[0],
          ROLE: Record<string, RoleId> = {
            Backend: "backend",
            Frontend: "frontend",
            Mobile: "mobile",
            Design: "designer",
            QA: "qa",
            Ops: "ops",
            Run: "ops",
            Bugfix: "backend",
            Refactor: "backend",
          },
          counts = new Map<RoleId, number>();
        for (const id of t.members) {
          const p = person(s, id);
          if (p && !p.founder && ["eng", "qa", "design", "ops"].includes(roleOf(p.role).d))
            counts.set(p.role, (counts.get(p.role) ?? 0) + 1);
        }
        const role = (topKind ? ROLE[topKind] : undefined) ?? [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "fullstack";
        out.push({
          role,
          weight: 3.5 + (atJobs ? 0.5 : 0) + Math.min(1.5, waiting / 2),
          n: 1,
          pid: `clients:${t.id}`,
          why: feedMsg(
            "{{active}} active client job{{v1}} for {{members}} people at a limit of {{lim}}{{waiting}}: another {{role}} adds capacity.",
            {
              active: mine.length,
              v1: mine.length === 1 ? "" : "s",
              members: t.members.length,
              lim,
              waiting: waiting ? feedMsg(" and {{n}} open offer{{v2}} waiting", { n: waiting, v2: waiting === 1 ? "" : "s" }) : "",
              role: roleOf(role).l.toLowerCase(),
            },
          ),
        });
      }
    }
  }
  const onProdCache = ctx.onProd,
    hasCache = ctx.has,
    mineCache = new Map<string, boolean>();
  const onProd = (pid: string, duty: Duty) => {
    const k = `${pid}|${duty}`;
    let r = onProdCache.get(k);
    if (!r) {
      r = s.teams.filter((o) => covers(o, duty) && o.alloc.some((a) => a.target.kind === "product" && a.target.id === pid));
      onProdCache.set(k, r);
    }
    return r;
  };
  /** [M83] people of a department covering this duty on the product, across every team; and whether this team is the one to ask */
  const has = (pid: string, duty: Duty, d: string) => {
    const k = `${pid}|${duty}|${d}`;
    let n = hasCache.get(k);
    if (n == null) {
      n = onProd(pid, duty).reduce((q, o) => q + o.members.map((id) => person(s, id)).filter((p) => p && roleOf(p.role).d === d).length, 0);
      hasCache.set(k, n);
    }
    return n;
  };
  const mine = (pid: string, duty: Duty) => {
    const k = `${pid}|${duty}`;
    let v = mineCache.get(k);
    if (v == null) {
      if (!covers(t, duty)) v = false;
      else {
        const spec = onProd(pid, duty).filter((o) => o.duties?.includes(duty));
        v = !spec.length || spec.includes(t);
      }
      mineCache.set(k, v);
    }
    return v;
  };
  for (const a of t.alloc) {
    if (a.target.kind !== "product") continue;
    const p = s.products.find((x) => x.id === (a.target as { id: string }).id);
    if (!p) continue;
    const n0 = out.length;
    if (p.stage !== "dev") {
      const need = supportNeed(p),
        sup = supportHave(s, p),
        over = (ctx.supportOver ??= supportOverstaffed(s));
      if (mine(p.id, "support") && (!over || ctx.rebalance) && need > sup + 0.4 && ticketRate(p) > 0.8)
        out.push({
          role: "support",
          weight: 3 + need - sup,
          n: Math.max(1, Math.ceil(need - sup)),
          why: feedMsg("{{name}} gets {{v1}} support tickets a day; square-root staffing needs {{v2}} effective agents, {{v3}}", {
            name: p.name,
            v1: ticketRate(p).toFixed(1),
            v2: need.toFixed(1),
            v3: sup ? feedMsg("{{n}} answer now", { n: sup.toFixed(1) }) : feedMsg("there are none"),
          }),
        });
      if (mine(p.id, "growth") && !has(p.id, "growth", "marketing") && p.users < CATS[p.cat].M * 0.2)
        out.push({
          role: "marketer",
          weight: 2,
          why: feedMsg("nobody markets {{name}}; users only come by word of mouth", { name: p.name }),
        });
      if (mine(p.id, "growth") && p.stage === "live" && CATS[p.cat].b2b && !has(p.id, "growth", "sales"))
        out.push({ role: "sales", weight: 2, why: feedMsg("{{name}} sells to businesses and nobody is selling it", { name: p.name }) });
      {
        const { need } = reliability(s, p);
        if (mine(p.id, "ops") && (need || (p.users > 5000 && !has(p.id, "ops", "ops"))))
          out.push({
            role: "ops",
            weight: need ? 3 : 2.5,
            why:
              need || feedMsg("{{name}} has {{v1}}k users and no one runs the servers", { name: p.name, v1: Math.round(p.users / 1000) }),
          });
      }
      if (mine(p.id, "build") && p.frozen == null && p.bugs > 15 + p.users / 1000 && !has(p.id, "build", "qa"))
        out.push({
          role: "qa",
          weight: 1.5,
          why: feedMsg("{{v0}} open bugs on {{name}} and no QA", { v0: Math.round(p.bugs), name: p.name }),
        });
    }
    if (!mine(p.id, "build") || p.frozen != null) {
      for (let i = n0; i < out.length; i++) out[i].pid = p.id;
      continue;
    } // frozen: no builders wanted
    const req = p.features.filter((f) => f.status === "todo" && f.origin === "request").length;
    const eng = has(p.id, "build", "eng") + has(p.id, "build", "founder"),
      saturated = saturatedForBuild(s, p);
    if (!saturated && req >= 3 && eng < 6)
      out.push({
        role: p.tech.client ? "mobile" : p.tech.frontend ? "fullstack" : "backend",
        weight: 1 + req / 3,
        n: Math.max(1, Math.min(6 - eng, Math.ceil(req / 3))),
        why: feedMsg("{{req}} feature requests are waiting on {{name}}", { req, name: p.name }),
      });
    const stuck = (p.tasks || []).filter((x) => x.done < x.total && !x.who.length).map((x) => x.kind);
    if (!saturated && stuck.includes("Design") && !has(p.id, "build", "design"))
      out.push({
        role: "designer",
        weight: 1.5,
        why: feedMsg("design work on {{name}} is waiting and nobody designs for it", { name: p.name }),
      });
    for (let i = n0; i < out.length; i++) out[i].pid = p.id;
  }
  const seen = new Set<string>();
  return out.sort((a, b) => b.weight - a.weight).filter((n) => !seen.has(n.role) && seen.add(n.role));
}

/** Monthly: leads ask for headcount; directors propose team changes. */
/** [M96] Delegated: once a month the most senior manager moves one person from a team with slack to a team short of
 * that role. Their read is right with probability 0.5 + leadership/200 (the [M42] judgment idea). */
export function rebalanceTeams(s: GameState) {
  if (!s.delegate.rebalance) return;
  const m = s.people
    .filter((p) => !p.founder && leadShare(p) > 0 && p.level >= 4 && !p.notice)
    .sort((a, b) => b.level - a.level || b.lead - a.lead)[0];
  if (!m || !rng(s).chance(0.5 + m.lead / 200)) return;
  const ctx = teamNeedsContext();
  ctx.rebalance = true;
  for (const t of s.teams) {
    const need = teamNeeds(s, t, ctx)[0];
    if (!need) continue;
    for (const o of s.teams) {
      if (o === t || teamNeeds(s, o, ctx).some((n) => n.role === need.role)) continue;
      const same = o.members.map((id) => person(s, id)).filter((p): p is Person => !!p && p.role === need.role);
      const mover = same.filter((p) => !p.founder && leadShare(p) === 0 && p.notice == null).sort((a, b) => a.hired - b.hired)[0];
      if (!mover || same.length < 2) continue;
      o.members = o.members.filter((id) => id !== mover.id);
      t.members.push(mover.id);
      logCareer(s, mover, "team", `Moved to ${t.name} from ${o.name} by ${m.name}`);
      feed(
        s,
        "",
        feedMsg("{{v0}} moved {{name}} to {{v2}}", { v0: m.name.split(" ")[0], name: mover.name, v2: teamMsg(t) }),
        feedMsg("From {{name}}, which has {{length}} {{v2}}s and doesn't need them all: {{why}}. You delegated rebalancing teams.", {
          name: o.name,
          length: same.length,
          v2: roleOf(need.role).l.toLowerCase(),
          why: need.why,
        }),
      );
      return;
    }
  }
}
/** [M120] A team's own lead (a manager in the team), if any. */
export const teamLead = (s: GameState, t: Team) =>
  t.members
    .map((id) => person(s, id))
    .filter((p): p is Person => !!p && !p.founder && leadShare(p) > 0)
    .sort((a, b) => b.level - a.level || b.lead - a.lead)[0] ?? null;
/** [M120] Delegated headcount, weekly: each lead posts what their team still asks for (net of open posts), all of it,
 * at the market salary, while 6 months of runway survive the cost and the team's salary budget has room (or the
 * budget is delegated too: the finance lead then lifts the line to cover the posts). */
/** [M120] Why an ask isn't posted by its lead (or "" when they will post it at the next weekly round). */
export function askHold(s: GameState, x: { team: Team; role: RoleId; n: number }): string {
  if (!s.delegate.headcount) return tr("headcount isn't delegated");
  const lead = teamLead(s, x.team);
  if (!lead) return tr("no team lead: post it yourself");
  const hb = hireBlock(s);
  if (hb) return hb;
  if (hiringFreeze(s)) return tr("no new posts within three months of job cuts");
  const sal = jobMarket(s, { lvl: 1, remote: "hybrid", role: x.role }),
    cost = sal * x.n * 1.3;
  if (!canAfford(s, cost)) return tr("{{v0}} holds it: less than 6 months of runway after the cost", { v0: lead.name.split(" ")[0] });
  if (!s.delegate.budget && teamHeadroom(s, x.team.id) < cost)
    return tr("{{v0}} holds it: the team's salary budget has no room (raise it, or delegate the budget)", { v0: lead.name.split(" ")[0] });
  return "";
}
export function delegatedAsks(s: GameState): string[] {
  if (!s.delegate.headcount || hireBlock(s) || hiringFreeze(s)) return [];
  const out: string[] = [];
  for (const x of teamAsks(s)) {
    const lead = teamLead(s, x.team);
    if (!lead) continue;
    const sal = jobMarket(s, { lvl: 1, remote: "hybrid", role: x.role }),
      cost = sal * x.n * 1.3;
    if (!canAfford(s, cost)) continue;
    if (!s.delegate.budget && teamHeadroom(s, x.team.id) < cost) continue;
    const err = postJob(s, {
      role: x.role,
      lvl: 1,
      sal,
      remote: "hybrid",
      lang: "",
      chan: "board",
      team: x.team.id,
      count: x.n,
      auto: true,
    } as never);
    if (err) continue;
    if (s.jobs[0]) s.jobs[0].src = feedMsg("{{team}} asked: {{why}}", { team: x.team.name, why: x.why });
    out.push(`${lead.name.split(" ")[0]} (${x.team.name}): ${x.n} × ${roleOf(x.role).l}`);
  }
  if (out.length)
    feed(
      s,
      "",
      feedMsg("Your leads opened {{length}} post{{v1}}", { length: out.length, v1: out.length === 1 ? "" : "s" }),
      feedMsg("{{v0}}. What their teams asked for, net of posts already open. You delegated headcount requests.", { v0: out.join(" · ") }),
    );
  return out;
}

/** Who decides for this person: the best lead on their team, or for a lead, a more senior manager. */
export function managerOf(s: GameState, p: Person): Person | null {
  const t = s.teams.find((x) => x.members.includes(p.id));
  const leads = (t ? t.members.map((id) => person(s, id)) : []).filter(
    (x): x is Person => !!x && x !== p && !x.founder && leadShare(x) > 0 && (leadShare(p) === 0 || x.level > p.level),
  );
  const senior = s.people.filter((x) => x !== p && !x.founder && leadShare(x) > 0 && x.level > p.level && x.level >= 4);
  return [...leads, ...senior].sort((a, b) => b.level - a.level || b.lead - a.lead)[0] ?? null;
}
/** [M42] A manager's call is the right call plus noise that shrinks with leadership: σ = (100 − lead)/250. */
const judgment = (s: GameState, m: Person) => rng(s).gauss(0, (100 - m.lead) / 250);

/** Who decides a holiday request when vacation is delegated: the person's manager, else the People lead (the
 * Head of People even when teamless); the People lead's own request goes to the hired CEO. */
export function vacationApprover(s: GameState, p: Person): Person | null {
  if (!s.delegate.vacation || p.founder) return null;
  let m = managerOf(s, p) ?? backOfficeLead(s, "people");
  if (m === p) m = s.people.find((x) => x.role === "ceo" && !x.founder) ?? null;
  return m && m !== p ? m : null;
}
export function delegatedVacation(s: GameState, p: Person): boolean {
  const m = vacationApprover(s, p);
  if (!m || !p.vacReq) return false;
  const t = s.teams.find((x) => x.members.includes(p.id));
  const from = p.vacReq.from,
    to = from + Math.ceil((p.vacReq.days * 7) / 5);
  const away = t
    ? t.members.filter((id) => {
        const x = person(s, id);
        return x && x !== p && x.vac && x.vac.from <= to && x.vac.to >= from;
      }).length
    : 0;
  const crowded = t ? away / Math.max(1, t.members.length - 1) + judgment(s, m) > 0.34 : false;
  const msg = vacationAnswer(s, p.id, crowded ? "move" : "ok");
  const names = { manager: m.name.split(" ")[0], person: p.name.split(" ")[0] };
  feed(
    s,
    "",
    crowded ? feedMsg("{{manager}} moved {{person}}'s holiday", names) : feedMsg("{{manager}} approved {{person}}'s holiday", names),
    crowded ? feedMsg("{{message}} Too many people away at once.", { message: msg }) : msg,
  );
  return true;
}
/** [M120] Who answers resignations and outside offers when you delegate them: the person's manager, else the People lead. */
export function retentionDecider(s: GameState, p: Person): Person | null {
  if (!s.delegate.retention || p.founder) return null;
  const m = managerOf(s, p) ?? backOfficeLead(s, "people");
  return m && m !== p ? m : null;
}
/** [M120] What keeping someone is worth: the cost of replacing them, about 21% of a year's pay (Boushey & Glynn 2012),
 * ×2 for the top 20% (their output is hard to replace), ×0.3 for the bottom quarter. */
export function keepValue(s: GameState, p: Person): number {
  const pct = perfOf(s, p)?.pct ?? 0.5;
  return p.salary * 12 * 0.21 * (pct >= 0.8 ? 2 : pct >= 0.5 ? 1.2 : pct < 0.25 ? 0.3 : 0.8);
}
/** [M120] An outside offer, delegated: match, meet halfway or let go, whichever has the best expected value
 * P(stay | counter)·(replacement cost − a year of the raise). */
export function delegatedPoach(s: GameState, p: Person, accept: (sal: number) => number, answer: (sal: number) => FeedText): boolean {
  const m = retentionDecider(s, p);
  if (!m || !p.poach) return false;
  const keep = keepValue(s, p),
    o = p.poach,
    half = Math.round((p.salary + o.sal) / 2 / 50) * 50,
    j = judgment(s, m) * keep;
  const best = [o.sal, half].map((sal) => ({ sal, ev: accept(sal) * (keep - (sal - p.salary) * 12) })).sort((a, b) => b.ev - a.ev)[0];
  const sal = best.ev + j > 0 ? best.sal : 0,
    f = m.name.split(" ")[0];
  const r = answer(sal);
  feed(
    s,
    sal && p.notice == null ? "good" : "",
    feedMsg("{{f}} answered {{by}}'s offer to {{v2}}", { f, by: o.by, v2: p.name.split(" ")[0] }),
    feedMsg("{{v0}}{{r}} Replacing them costs about {{v2}}. Delegated: resignations and offers.", {
      v0: sal
        ? feedMsg("Countered with {{v0}}{{v1}}. ", { v0: fmt$(sal), v1: sal === o.sal ? feedMsg(" (matched)") : feedMsg(" (halfway)") })
        : feedMsg("Let them go: matching wasn't worth it. "),
      r,
      v2: fmt$(keep),
    }),
  );
  return true;
}
/** [M120] A probation review, delegated to the manager (else the People lead). Confirm by default; end it only when
 * the new hire did no work at all, is a very poor performer (output percentile + the manager's judgment noise under
 * 0.1: the bottom tenth of their department), or is well overpaid (over 130% of the local market) while below the
 * median. */
/** [M120] The numbers a probation review looks at. */
export function probationStats(s: GameState, p: Person): Omit<ProbationReview, "by" | "why"> {
  const sum = (x: Person) => Object.values(x.rec ?? {}).reduce((a: number, v) => a + (typeof v === "number" ? v : 0), 0);
  const peers = s.people.filter((x) => x !== p && x.role === p.role && !x.founder),
    pf = probationPerf(s, p);
  const roleWork = peers.length
    ? (peers.reduce((a, x) => a + sum(x) / Math.max(1, x.workDays), 0) / peers.length) * Math.max(1, p.workDays)
    : undefined;
  return {
    pct: pf?.pct,
    peers: pf ? pf.peers + 1 : undefined,
    days: p.workDays,
    expected: Math.round(((s.day - p.hired) * 5) / 7),
    work: sum(p),
    roleWork,
    pay: p.salary / Math.max(1, localMarket(s, p)),
    morale: Math.round(p.morale),
    skill: Math.round(craftOf(p.role, p.sk, p.care ?? 0).v),
  };
}
/** [M120] Attach the evidence to the leaver's record. */
export function recordReview(s: GameState, id: string, r: ProbationReview) {
  const x = [...(s.exits ?? [])].reverse().find((e) => e.id === id && e.kind === "probation");
  if (x) x.review = r;
}
/** [M120] Who judges a person's work: their team's lead, else a senior manager (level 4+) of their own department,
 * else the People lead. A CMO doesn't decide a support specialist's probation. */
export function deptDecider(s: GameState, p: Person): Person | null {
  const t = s.teams.find((x) => x.members.includes(p.id)),
    d = roleOf(p.role).d;
  const lead = t ? teamLead(s, t) : null;
  if (lead && lead !== p) return lead;
  const head = s.people
    .filter((x) => x !== p && !x.founder && leadShare(x) > 0 && x.level >= 4 && roleOf(x.role).d === d)
    .sort((a, b) => b.level - a.level || b.lead - a.lead)[0];
  return head ?? backOfficeLead(s, "people");
}
export function delegatedProbation(s: GameState, p: Person, letGo: () => string): boolean {
  if (!s.delegate.probation || p.founder) return false;
  const m = deptDecider(s, p);
  if (!m || m === p) return false;
  const pf = probationPerf(s, p),
    f = m.name.split(" ")[0],
    n = p.name.split(" ")[0],
    st = probationStats(s, p);
  const sum = (x: Person) => Object.values(x.rec ?? {}).reduce((a: number, v) => a + (typeof v === "number" ? v : 0), 0),
    pay = st.pay;
  // did nothing: hardly showed up, or recorded no work while colleagues in the same role do (roles that log no output are never judged on it)
  const idle =
    p.workDays < (0.25 * (s.day - p.hired) * 5) / 7 || (sum(p) <= 0 && s.people.some((x) => x !== p && x.role === p.role && sum(x) > 0));
  // probation compares output only when the gap is material (at least 30% below peers), as well as a low percentile
  const lowOutput = !!pf && pf.rate < pf.mean * 0.7 && pf.pct + judgment(s, m) < 0.1;
  const why = idle
    ? tr("did next to no work in probation")
    : lowOutput
      ? tr("output at the {{v0}}th percentile of {{v1}} in their department", { v0: Math.round(pf!.pct * 100), v1: pf!.peers + 1 })
      : pf && pay > 1.3 && pf.pct < 0.2
        ? tr("paid {{v0}}% over market with output in the bottom fifth", { v0: Math.round((pay - 1) * 100) })
        : "";
  const note = pf
    ? tr("Output at the {{v0}}th percentile of {{v1}} in their department", { v0: Math.round(pf.pct * 100), v1: pf.peers + 1 })
    : tr("Too new to compare with peers");
  if (why) {
    const id = p.id,
      r = letGo();
    recordReview(s, id, { ...st, by: m.name, why });
    feed(
      s,
      "",
      feedMsg("{{f}} ended {{n}}'s probation", { f, n }),
      feedMsg("{{n}} {{why}}. {{r}} The evidence is in Team → Leavers. Delegated: probation reviews.", { n, why, r }),
    );
  } else
    feed(
      s,
      "",
      feedMsg("{{f}} confirmed {{n}} after probation", { f, n }),
      feedMsg("{{note}}; paid {{v1}}% of market. Delegated: probation reviews.", { note, v1: Math.round(pay * 100) }),
    );
  return true;
}

/** [M118] The team a new hire for this role should join: one whose duties fit the role (support → support duty,
 * marketer/sales → growth, ops → ops, security → security, SRE → SRE, finance, people, legal; engineers, QA,
 * designers → build), that works on the product, and whose lead asked for the role; smaller teams win ties. */
export function teamForRole(s: GameState, role: RoleId, pid?: string, clients = false): string {
  const d = roleOf(role).d;
  const duty = dutyOfRole(role);
  const ctx = teamNeedsContext();
  const score = (t: Team) => {
    let v = 0;
    if (t.duties?.length) v += t.duties.includes(duty) ? 6 : -6;
    else v += duty === "build" ? 2 : 0; // a general squad does a bit of everything
    if (t.focus === "clients" || t.duties?.includes("clients")) v += clients ? 8 : duty === "build" || d === "sales" ? -1 : -4;
    else if (clients) v -= 2;
    if (pid && (t.alloc.some((a) => a.target.kind === "product" && a.target.id === pid) || allProducts(t))) v += 3;
    if (teamNeeds(s, t, ctx).some((n) => n.role === role)) v += 4;
    return v - t.members.length * 0.05;
  };
  // each team is scored once: in a company of a thousand a score takes a while
  const all = s.teams.map((t) => ({ id: t.id, v: score(t) }));
  return all.sort((a, b) => b.v - a.v)[0]?.id ?? "";
}

/** [M118] The duty a role's work belongs to. */
export const dutyOfRole = (role: RoleId): Duty => {
  if (role === "sre") return "sre";
  const d = roleOf(role).d;
  return d === "product"
    ? "product"
    : d === "support"
      ? "support"
      : d === "sales" || d === "marketing"
        ? "growth"
        : d === "ops"
          ? "ops"
          : d === "security"
            ? "security"
            : d === "finance"
              ? "finance"
              : d === "people"
                ? "people"
                : d === "legal"
                  ? "legal"
                  : "build";
};
const DUTY_TEAM: Record<Duty, string> = {
  build: "Product",
  product: "Product discovery",
  support: "Support",
  growth: "Growth",
  ops: "Platform",
  sre: "SRE",
  security: "Security",
  clients: "Client work",
  finance: "Finance",
  people: "People",
  legal: "Legal",
};
/** [M118] Does a hire for this role need a new team first? A duty nobody covers (every team has other duties), client
 * work with no client team, or the product's team already at 9+ people (Scrum Guide: 3–9 per team). */
export function newTeamNeed(
  s: GameState,
  role: RoleId,
  pid?: string,
  clients = false,
): { name: string; duties: Duty[]; pid?: string; why: FeedMessage } | null {
  if (!s.teams.length) return null;
  const duty: Duty = clients ? "clients" : dutyOfRole(role);
  if (clients && !s.teams.some((t) => t.focus === "clients" || t.duties?.includes("clients")))
    return {
      name: DUTY_TEAM.clients,
      duties: ["clients"],
      why: feedMsg("Nobody does client work full-time: a team that only takes client jobs delivers on time and sells more."),
    };
  if (!clients && duty !== "build" && !s.teams.some((t) => covers(t, duty)))
    return {
      name: DUTY_TEAM[duty],
      duties: [duty],
      why: feedMsg("No team has the {{duty}} duty: the new {{v1}} would have nothing to do in a team that only does other work.", {
        duty,
        v1: roleOf(role).l.toLowerCase(),
      }),
    };
  if (duty === "build" && pid) {
    const id = teamForRole(s, role, pid, clients),
      t = s.teams.find((x) => x.id === id),
      p = s.products.find((x) => x.id === pid);
    if (t && t.members.length >= 9 && p)
      return {
        name: `${p.name} squad ${s.teams.filter((x) => x.name.startsWith(p.name)).length + 2}`,
        duties: ["build"],
        pid,
        why: feedMsg(
          "{{name}} already has {{length}} people: past 9, meetings and coordination eat the extra hands (Scrum Guide; Brooks's law). A second team on {{v2}}.",
          { name: t.name, length: t.members.length, v2: p.name },
        ),
      };
  }
  return null;
}
/** [M118] Open positions sitting in a team that doesn't do that kind of work move to one that does (your choices
 * that fit are kept). Returns how many moved. */
export function rehomeJobs(s: GameState): number {
  let n = 0;
  for (const j of s.jobs ?? []) {
    const t = s.teams.find((x) => x.id === j.team),
      duty = dutyOfRole(j.role);
    const fits = !!t && (t.duties?.includes(duty) || (t.focus === "clients" && (duty === "build" || duty === "growth")));
    // a general squad ("everything") keeps engineering jobs, and other jobs only while no team specialises in them
    const general = !!t && !t.duties?.length && t.focus !== "clients";
    if (fits || (general && (duty === "build" || !s.teams.some((x) => x.duties?.includes(duty))))) continue;
    const tg = t?.alloc.find((a) => a.target.kind === "product")?.target,
      pid = tg && tg.kind === "product" ? tg.id : undefined;
    const to = s.teams.find((x) => x.id === teamForRole(s, j.role, pid));
    if (to && to.id !== j.team && to.duties?.includes(duty)) {
      j.team = to.id;
      j.brief = undefined;
      n++;
    }
  }
  return n;
}

/** [M118] Duplicate open posts: the same role (and level) for the same team. Keeps the one with the most applicants
 * (then the oldest); returns the ids of the others. */
export function duplicateJobs(s: GameState): string[] {
  const best = new Map<string, JobPost>(),
    out: string[] = [];
  const key = (j: JobPost) => `${j.team}|${j.role}|${j.mgr ? "m" : ""}`;
  for (const j of s.jobs) {
    const k = key(j),
      b = best.get(k);
    if (!b || j.apps.length > b.apps.length || (j.apps.length === b.apps.length && j.posted < b.posted)) best.set(k, j);
  }
  for (const j of s.jobs) if (best.get(key(j)) !== j) out.push(j.id);
  return out;
}

/** [M120] The company's needs, once each: a product's need is shared by every team on it (the most urgent asker
 * keeps it), a company-wide one (HR, finance) counts once. */
export function pooledNeeds(s: GameState): { team: Team; role: RoleId; n: number; why: FeedMessage; pid?: string; w: number }[] {
  const ctx = teamNeedsContext(),
    all = s.teams.flatMap((t) =>
      teamNeeds(s, t, ctx).map((nd) => ({ team: t, role: nd.role, n: nd.n ?? 1, why: nd.why, pid: nd.pid, w: nd.weight })),
    );
  const seen = new Set<string>();
  return all
    .sort((a, b) => b.w - a.w)
    .filter((x) => {
      const k = `${x.pid ?? "co"}|${x.role}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
}
/** [M120] What the teams still ask for once the posts already open are counted: each opening covers one need,
 * the asking team's own posts first, then posts of a team on the same product, then posts with no team (any post of
 * the role, for company-wide needs). Recomputed from scratch every time, so it follows hires and closed posts. */
export function teamAsks(s: GameState): { team: Team; role: RoleId; n: number; why: FeedMessage }[] {
  const left = new Map(s.jobs.map((j) => [j.id, j.count ?? 1]));
  const onP = (tid: string, pid?: string) =>
    !!pid && !!s.teams.find((t) => t.id === tid)?.alloc.some((a) => a.target.kind === "product" && a.target.id === pid);
  const take = (n: number, ok: (j: JobPost) => boolean) => {
    let got = 0;
    for (const j of s.jobs) {
      if (got >= n || !ok(j)) continue;
      const k = Math.min(n - got, left.get(j.id) ?? 0);
      got += k;
      left.set(j.id, (left.get(j.id) ?? 0) - k);
    }
    return got;
  };
  const out: { team: Team; role: RoleId; n: number; why: FeedMessage }[] = [];
  for (const nd of pooledNeeds(s)) {
    let n = nd.n;
    n -= take(n, (j) => j.role === nd.role && j.team === nd.team.id);
    n -= take(n, (j) => j.role === nd.role && onP(j.team, nd.pid));
    n -= take(n, (j) => j.role === nd.role && (!nd.pid || !j.team || !s.teams.some((t) => t.id === j.team)));
    if (n > 0) out.push({ team: nd.team, role: nd.role, n, why: nd.why });
  }
  return out;
}
