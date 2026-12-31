import { say } from "../i18n/messages";
import { cashPace } from "./runway";
import { homeCc } from "./data/offices";
import { tr } from "../i18n/core";
import { OVERDRAFT, odLimit, DEBT_STEPS } from "./life";
import { equipmentPath, noComputer } from "./gear";
import { atRisk, exposureOf, hrCan } from "./employment";
import { insolv } from "./insolvency";
import { stepDone, executor, staleJobs } from "./exec";
import { spreadThin } from "./work";
import { funding } from "./funding";
import { directorsFor } from "./orgs";
import { reliability } from "./reliability";
import { hrCov, recruitingAdvice } from "./hr";
import { livingCost } from "./people";
import { pcMult, pcSpeed } from "./gear";
// What the company needs right now. Derived from the same numbers the simulation uses, so the
// advice is never fake: each insight names the cause and the fix.
import type { GameState } from "./types";
import { CATS } from "./data/categories";
import { roleOf } from "./data/people";
import { dateOf, fmt$, founder, person, teamsByPerson, daysBetween } from "./core";
import { teamLabel } from "./teamNames";
import { jobHolidays } from "./vacation";
import { ticketRate } from "./products";
import { backBill, informalLimit, inspectLambda } from "./tax";
import { hireBlock } from "./hiring";

export interface Insight {
  level: "bad" | "warn" | "tip";
  title: string;
  text: string;
  go?: string;
}

/** Stable identity of an alert: its title without the numbers that change every day. */
export const alertKey = (i: Insight) =>
  i.title
    .replace(/[−\-+]?[€\d][\d.,k%]*/g, "#")
    .replace(/\s+/g, " ")
    .trim();
const RANK = { tip: 0, warn: 1, bad: 2 } as const;
export const ACK_DAYS = 30;
/** Alerts you haven't acknowledged, or that came back (30 days on) or got worse since you did. */
export function unseen(s: GameState, all = insights(s)) {
  return all.filter((i) => {
    const a = s.ack[alertKey(i)];
    return !a || s.day - a.day >= ACK_DAYS || RANK[i.level] > RANK[a.level];
  });
}

/** Names an alert gives before it says how many more there are. */
const NAMED = 12;
const hasRole = (s: GameState, d: string) => s.people.some((p) => roleOf(p.role).d === d);

export function insights(s: GameState): Insight[] {
  const out: Insight[] = [];
  // [M120] going broke comes first
  {
    const v = insolv(s);
    if (v && s.company)
      out.push({
        level: "bad",
        title: v.deadline ? tr("Insolvent: {{v0}} days to get above zero", { v0: Math.max(0, v.deadline - s.day) }) : tr("Wages paid late"),
        text: tr(
          "Business cash {{v0}}. {{v1}} Raise a round, take a loan, move your own money in (Personal → Bank account), pay yourself less, cut costs or sell a product.",
          {
            v0: fmt$(s.cash),
            v1: v.deadline
              ? tr("If it's still below zero at the deadline, the company is wound up.")
              : tr("Another month-end below zero and the company is insolvent."),
          },
        ),
        go: "finance",
      });
  }
  // [M118] the quarter's plan waits for you
  if (s.exec && !s.exec.held && s.exec.props.length)
    out.push({
      level: "warn",
      title: tr("{{q}} executive meeting: pick the plan", { q: s.exec.q }),
      text: tr("{{length}} proposals wait. Until you pick up to five, nobody works on a plan and the execs feel unheard.", {
        length: s.exec.props.length,
      }),
      go: "company",
    });
  // [M129] overdrawn
  if (s.pdebt?.plan)
    out.push({
      level: "warn",
      title: tr("Insolvency plan: {{v0}} a month, {{months}} months left", { v0: fmt$(s.pdebt.plan.monthly), months: s.pdebt.plan.months }),
      text: tr("{{v0}} still to pay. No bank will lend to you until it's finished.", { v0: fmt$(s.pdebt.plan.left) }),
      go: "life",
    });
  else if (s.savings < 0) {
    const L = odLimit(s),
      d = s.pdebt;
    out.push({
      level: "bad",
      title: d
        ? d.step
          ? tr("A debt collector is chasing you: {{v0}}", { v0: fmt$(-s.savings) })
          : tr("Payments are bouncing: {{v0}} past your limit", { v0: fmt$(-s.savings - L) })
        : tr("Your personal account is overdrawn: {{v0}}", { v0: fmt$(-s.savings) }),
      text: tr(
        "{{v0}}The bank charges about {{v1}}% a year ({{v2}} a month). Pay yourself more from the company, cut costs (cheaper home, sell the car), or take a job.",
        {
          v0: d
            ? `${d.step ? `Pay it back within ${Math.max(0, d.since + DEBT_STEPS.insolvent - s.day)} days or you'll have to declare personal insolvency. ` : `Get within your ${fmt$(L)} limit in ${Math.max(0, d.since + DEBT_STEPS.collect - s.day)} days, or it goes to a debt collector. `}`
            : tr("Your bank's limit is {{v0}}. ", { v0: fmt$(L) }),
          v1: Math.round(OVERDRAFT * 100),
          v2: fmt$(Math.round((-s.savings * OVERDRAFT) / 12)),
        },
      ),
      go: "life",
    });
  }
  // [M128] no computer yet
  if (noComputer(s))
    out.push({
      level: "warn",
      title: tr("You don't have a computer"),
      text: tr(
        "You can't code, take gigs or build a product without one. {{path}}: a second-hand laptop or tower costs a fraction of a new one.",
        { path: equipmentPath(s) },
      ),
      go: s.company ? "company:gear" : "life:gear",
    });
  // [M123] contractors who look like employees
  {
    const r = atRisk(s);
    if (r.length && !(s.delegate.employment && hrCan(s)))
      out.push({
        level: "warn",
        title: tr("{{length}} {{v1}} at risk of a labour inspection", {
          length: r.length,
          v1: r.length === 1 ? "contractor" : "contractors",
        }),
        text: tr(
          "Full-time, long-standing or managing people: inspectors could rule them employees (≈{{v0}} in back social security and fines). Company → Employment: give them a proper contract.",
          { v0: fmt$(r.reduce((a, p) => a + exposureOf(s, p), 0)) },
        ),
        go: "company:employment",
      });
  }
  // [M120] holiday requests pile up at scale: hand them to the leads
  {
    const n = s.people.filter((p) => p.vacReq && !p.founder).length;
    if (n >= 5 && !s.delegate.vacation)
      out.push({
        level: "warn",
        title: tr("{{n}} holiday requests waiting", { n }),
        text: tr(
          "Unanswered requests lapse and sting. Team → Leadership: delegate holiday requests, and team leads (or the People team's lead) decide them for you.",
        ),
        go: "team",
      });
  }
  // [M120] at scale, organizations with directors run the teams
  {
    const free = s.teams.filter((t) => t.members.length && !(s.orgs ?? []).some((o) => o.teams.includes(t.id)));
    if (free.length >= 5)
      out.push({
        level: "tip",
        title: tr("{{length}} teams you steer by hand", { length: free.length }),
        text: tr(
          "Team → Organization → Group my teams: organizations share out the work by load, and a director moves people to the teams with the most work each month.",
        ),
        go: "team",
      });
    for (const o of s.orgs ?? [])
      if (!o.director && o.teams.length >= 2) {
        const d = directorsFor(s, o).sort((a, b) => (b.lead ?? 0) - (a.lead ?? 0))[0];
        out.push({
          level: "tip",
          title: tr("{{name}} has no director", { name: o.name }),
          text: d
            ? tr("{{name}} could direct it: re-balances weekly and moves people where the work is.", { name: d.name })
            : tr(
                "Promote or hire a manager (level 4+) in that department to direct it: re-balances weekly and moves people where the work is.",
              ),
          go: "team",
        });
      }
  }
  {
    const fa = funding(s).advice;
    if (fa?.raise) out.push({ level: "tip", title: say(fa.title), text: say(fa.text), go: "finance" });
  }
  for (const t of s.teams) {
    const w = spreadThin(s, t);
    if (w)
      out.push({
        level: "tip",
        title: tr("{{name}} is spread thin", { name: t.name }),
        text: tr("{{w}} Split it into squads on its team card (Team → Teams).", { w }),
        go: "team",
      });
  }
  {
    const st = staleJobs(s);
    if (st.length)
      out.push({
        level: "warn",
        title: tr("{{length}} open post{{v1}} the {{q}} plan doesn't ask for", {
          length: st.length,
          v1: st.length === 1 ? "" : "s",
          q: s.exec!.q,
        }),
        text: tr("{{v0}}: posted for an earlier plan (or by hand). Hire anyway, or close them in Team → Hiring.", {
          v0: st.map((j) => j.role).join(", "),
        }),
        go: "team",
      });
  }
  {
    const mine = s.exec?.held
      ? s.exec.props
          .filter((o) => s.exec!.picked.includes(o.id))
          .flatMap((o) => o.steps ?? [])
          .filter((st) => !stepDone(s, st) && !executor(s, st))
      : [];
    if (mine.length)
      out.push({
        level: "tip",
        title:
          mine.length === 1
            ? tr("1 step of the quarter's plan needs you")
            : tr("{{length}} steps of the quarter's plan need you", { length: mine.length }),
        text:
          mine
            .slice(0, 3)
            .map((x) => say(x.l))
            .join(" · ") + (mine.length > 3 ? " …" : ""),
        go: "company",
      });
  }
  // [M61] unused holidays at your job: remind from September, or when you're worn out; they're lost on 31 Dec
  if (s.employment && !founder(s).vac) {
    const h = jobHolidays(s),
      d = dateOf(s),
      daysLeft = daysBetween(d, new Date(d.getFullYear(), 11, 31)),
      workdaysLeft = Math.round((daysLeft * 5) / 7),
      f = founder(s).fatigue;
    if (h.left >= 3 && (d.getMonth() >= 8 || f > 65 || h.left > workdaysLeft * 0.25))
      out.push({
        level: h.left > workdaysLeft * 0.5 || (d.getMonth() >= 10 && h.left >= 5) ? "bad" : f > 65 || d.getMonth() >= 10 ? "warn" : "tip",
        title: tr("{{left}} days of holiday left this year", { left: h.left }),
        text: tr("Unused days are lost on 31 December{{v0}}. {{v1}}", {
          v0: daysLeft < 120 ? tr(", {{daysLeft}} days from now", { daysLeft }) : "",
          v1:
            f > 65
              ? tr("You're tired (fatigue {{v0}}%): a week off resets you and lifts morale.", { v0: Math.round(f) })
              : tr("A week off resets fatigue and lifts morale for a month."),
        }),
        go: "career:job",
      });
  }
  const pace = cashPace(s);
  if (pace.months < 3)
    out.push({
      level: "bad",
      title: tr("Runway: {{v0}} months", { v0: pace.months.toFixed(1) }),
      text: tr("You spend {{v0}} more than you earn each month. Take client work, cut costs, or look at a loan.", {
        v0: fmt$(Math.round(-pace.net)),
      }),
      go: "finance",
    });
  if (!s.company && s.informal.inc > informalLimit(s.informal.yr, homeCc(s)) * 0.5) {
    const lim = informalLimit(s.informal.yr, homeCc(s)),
      over = s.informal.inc > lim;
    out.push({
      level: over ? "bad" : "warn",
      title: over
        ? tr("Freelancing unregistered")
        : tr("Unregistered income: {{v0}}% of the limit", { v0: Math.round((100 * s.informal.inc) / lim) }),
      text: over
        ? tr("You owe ≈{{v0}} if you register now. Inspection risk ≈{{v1}}% a year, and growing.", {
            v0: fmt$(backBill(s, 0.1, 0).total),
            v1: Math.round(100 * (1 - Math.exp(-inspectLambda(s)))),
          })
        : tr("{{v0}} of {{v1}} this year. Above it you must register as self-employed.", { v0: fmt$(s.informal.inc), v1: fmt$(lim) }),
      go: "company",
    });
  }
  for (const p of s.products) {
    if (p.stage === "dev") continue;
    const lam = ticketRate(p),
      W = p.fx.backlog / Math.max(0.1, lam);
    if (W > 3 && lam > 0.3)
      out.push({
        level: W > 7 ? "bad" : "warn",
        title: tr("{{name}}: customers wait {{v1}} days for support", { name: p.name, v1: Math.round(W) }),
        text: tr("{{v0}} tickets a day and {{v1}} unanswered. Slow support raises churn ×{{v2}} and lowers the rating. {{v3}}", {
          v0: lam.toFixed(1),
          v1: Math.round(p.fx.backlog),
          v2: p.fx.churn.toFixed(2),
          v3: hasRole(s, "support")
            ? tr("Give your support people more time on it.")
            : tr("Hire a support specialist and put them on this product."),
        }),
        go: "team",
      });
    if (p.gtm.marketing < 0.05 && p.users < CATS[p.cat].M * 0.2)
      out.push({
        level: "warn",
        title: tr("Nobody is marketing {{name}}", { name: p.name }),
        text: tr("Users only arrive by word of mouth. Marketing raises the rate of new users (up to ×5 the innovation rate). {{v0}}", {
          v0: hasRole(s, "marketing") ? tr("Allocate your marketers to it.") : tr("Hire a marketer."),
        }),
        go: "team",
      });
    if (p.stage === "live" && CATS[p.cat].b2b && p.gtm.sales < 0.05) {
      const hasSales = hasRole(s, "sales");
      out.push({
        level: "tip",
        title: hasSales
          ? tr("{{name}} sells to businesses, but none of your salespeople work on it", { name: p.name })
          : tr("{{name}} sells to businesses, but nobody sells it", { name: p.name }),
        text: hasSales
          ? tr("Sales people lift paid conversion (up to +150%) and close multi-seat deals. Allocate your salespeople to it.")
          : tr("Sales people lift paid conversion (up to +150%) and close multi-seat deals. Hire a salesperson (account executive)."),
        go: "team",
      });
    }
    if (p.bugs > 15 + p.users / 1000)
      out.push({
        level: p.bugs > 40 ? "bad" : "warn",
        title: tr("{{name}}: {{v1}} open bugs", { name: p.name, v1: Math.round(p.bugs) }),
        text: tr("Bugs drag the rating down and create support tickets. Raise the bug priority or add engineers and QA."),
        go: "products",
      });
    if (p.debt > 45)
      out.push({
        level: "warn",
        title: tr("{{name}}: tech debt {{v1}}%", { name: p.name, v1: Math.round(p.debt) }),
        text: tr("Every task is {{v0}}% slower. Give refactoring some priority.", {
          v0: Math.round((1 - Math.exp(-0.008 * p.debt)) * 100),
        }),
        go: "products",
      });
    {
      const need = say(reliability(s, p).need);
      if (need)
        out.push({
          level: "warn",
          title: tr("{{name}} needs operations", { name: p.name }),
          text: tr("{{need}}. Hire an ops engineer (or form a Platform team): they restore service in minutes and prevent outages.", {
            need,
          }),
          go: "team",
        });
      else if (p.users > 5000 && p.gtm.ops < 0.1)
        out.push({
          level: "warn",
          title: tr("{{name}} has {{v1}}k users and no one running servers", { name: p.name, v1: Math.round(p.users / 1000) }),
          text: tr("Outages become more likely as load grows. Hire an ops engineer."),
          go: "team",
        });
    }
    const req = p.features.filter((f) => f.status === "todo" && f.origin === "request").length;
    if (req >= 4)
      out.push({
        level: "tip",
        title: tr("{{req}} feature requests waiting on {{name}}", { req, name: p.name }),
        text: tr("Users want more than you ship. Ratings fall as the market's expectations rise. More engineers would help."),
        go: "products",
      });
  }
  const me = founder(s);
  if (me.activities.length >= 4 && s.people.length > 1)
    out.push({
      level: "tip",
      title: tr("You're doing everything yourself"),
      text: tr("Your day is split {{length}} ways. Hire people for the work you do least well.", { length: me.activities.length }),
      go: "team",
    });
  const idle = s.people.filter((p) => !p.founder && p.hours > 0 && p.activities.every((a) => !a.target));
  // [#223] someone on a team whose work has no open task for them is waiting, not without a team: say which
  const waits = (p: (typeof idle)[number]) => p.activities.some((a) => a.detail?.kind === "waiting");
  const waiting = idle.filter(waits),
    loose = idle.filter((p) => !waits(p));
  const teams = teamsByPerson(s);
  const names = (ps: typeof idle) => {
    const some = ps.slice(0, ps.length > NAMED + 1 ? NAMED : ps.length),
      list = some.map((p) => p.name.split(" ")[0]).join(", ");
    return some.length < ps.length ? tr("{{list}} and {{n}} more", { list, n: ps.length - some.length }) : list;
  };
  if (waiting.length) {
    const busy = waiting.every((p) => p.activities.some((a) => a.detail?.kind === "waiting" && a.detail.busy)),
      theirs = [...new Set(waiting.map((p) => teams.get(p.id)))].filter((t) => !!t).map((t) => teamLabel(t)),
      some = theirs.slice(0, theirs.length > NAMED + 1 ? NAMED : theirs.length),
      list = some.join(", "),
      where = some.length < theirs.length ? tr("{{list}} and {{n}} more", { list, n: theirs.length - some.length }) : list;
    out.push({
      level: "warn",
      title:
        waiting.length === 1
          ? tr("1 person is waiting for work on their team")
          : tr("{{n}} people are waiting for work on their team", { n: waiting.length }),
      text: busy
        ? tr(
            "{{names}} ({{teams}}): colleagues already have the open tasks they could do. Plan more features, or move them to a team with more work. Idle people lose morale.",
            { names: names(waiting), teams: where },
          )
        : tr(
            "{{names}} ({{teams}}): the team's work has no open task they can do today. Plan features that need them, or move them to a team with work. Idle people lose morale.",
            { names: names(waiting), teams: where },
          ),
      go: "team",
    });
  }
  if (loose.length)
    out.push({
      level: "warn",
      title: loose.length === 1 ? tr("1 person has nothing to do") : tr("{{n}} people have nothing to do", { n: loose.length }),
      text: loose.every((p) => teams.has(p.id))
        ? tr("{{names}}: their team has no work. Point the team at a product or contract. Idle people lose morale.", {
            names: names(loose),
          })
        : tr("{{v0}}: put them on a team, and point the team at a product or contract. Idle people lose morale.", { v0: names(loose) }),
      go: "team",
    });
  for (const t of s.teams)
    if (t.members.length >= 7 && !t.members.some((id) => person(s, id)?.track === "mgr"))
      out.push({
        level: "tip",
        title: tr("{{name}} is big without a manager", { name: t.name }),
        text: tr("Communication overhead grows with n(n−1)/2. Split the team or promote a lead."),
        go: "team",
      });
  if (!s.company && s.gigsDone >= 3)
    out.push({
      level: "tip",
      title: tr("Register a business"),
      text: tr("A registered company and a business bank account unlock larger clients; you'll need a company to hire."),
      go: "company",
    });
  if (s.company && !hireBlock(s) && s.people.length === 1 && s.products.some((p) => p.stage !== "dev"))
    out.push({
      level: "tip",
      title: tr("Time for your first hire?"),
      text: tr("A live product needs features, bug fixes, support and marketing. One person can't do it all."),
      go: "team",
    });
  const fin = s.people.some((p) => roleOf(p.role).d === "finance");
  if (!fin && s.company && (s.people.length >= 6 || s.loans.length > 0 || s.receivables.length >= 4))
    out.push({
      level: "tip",
      title: tr("Nobody keeps the books"),
      text: tr(
        "An accountant chases late invoices, shows the forecast's uncertainty and gives advice. Promote one to Finance Manager and you get a CFO with unit economics.",
      ),
      go: "team",
    });
  // [M91] back-office people scattered over product teams: give them their own team
  for (const [d, l] of [
    ["finance", "Finance"],
    ["people", "People (HR)"],
  ] as const) {
    const n = s.people.filter((p) => roleOf(p.role).d === d).length;
    if (n >= 2 && !s.teams.some((t) => t.duties?.includes(d)))
      out.push({
        level: "tip",
        title: tr("Give {{v0}} its own team", { v0: d === "finance" ? "finance" : tr("HR") }),
        text: tr(
          "You have {{n}} {{v1}}. A team responsible for {{l}} with a Team Lead can take over {{v3}} (Team → Delegate), and asks for more people when the company outgrows it.",
          {
            n,
            v1: d === "finance" ? "accountants" : "recruiters",
            l,
            v3: d === "finance" ? tr("the yearly budget") : tr("holiday requests and the pay review"),
          },
        ),
        go: "team",
      });
  }
  // [M91] back-office functions as you grow
  const hrN = s.people.filter((p) => roleOf(p.role).d === "people").length,
    staff = s.people.filter((p) => !p.founder).length;
  if (!hrN && s.company && (staff >= 15 || (staff >= 6 && s.jobs.length >= 3)))
    out.push({
      level: "tip",
      title: tr("Nobody runs hiring"),
      text: tr(
        "{{length}} open {{v1}} and {{staff}} staff. A recruiter brings more applicants, screens them, and as HR keeps people from quitting.",
        { length: s.jobs.length, v1: s.jobs.length === 1 ? "role" : "roles", staff },
      ),
      go: "team",
    });
  else if (hrN && staff >= 40 && hrCov(s) < 0.6)
    out.push({
      level: "tip",
      title: tr("HR is stretched"),
      text: tr("About one HR person per 60 staff is usual. With {{staff}} people, a second recruiter (or a People team) would cut quits.", {
        staff,
      }),
      go: "team",
    });
  else if (recruitingAdvice(s).short) {
    const ra = recruitingAdvice(s);
    out.push({
      level: "warn",
      title: tr("Recruiting is stretched"),
      text: tr(
        "{{openings}} open position{{v1}} with {{recruiters}} recruiter{{v3}} (one runs about a dozen roles at a time), recruiting coverage {{v2}}%. Add a recruiter in Team → Hiring so sourcing and screening keep up.",
        {
          openings: ra.openings,
          v1: ra.openings === 1 ? "" : "s",
          recruiters: ra.recruiters,
          v3: ra.recruiters === 1 ? "" : "s",
          v2: Math.round(ra.coverage * 100),
        },
      ),
      go: "team",
    });
  }
  for (const p of s.people)
    if (p.notice)
      out.push({
        level: "bad",
        title: tr("{{name}} is leaving in {{v1}} days", { name: p.name, v1: p.notice - s.day }),
        text: s.delegate.retention
          ? tr("Their manager already answered: they're going. Plan the handover.")
          : tr("Answer in the inbox: counter-offer, promote, or let them go."),
        go: "team",
      });
  const lead = s.teams.find(
    (t) =>
      t.members.length >= 5 &&
      !t.members.some((id) => {
        const x = s.people.find((q) => q.id === id);
        return x && x.track === "mgr" && x.level >= 3;
      }),
  );
  if (lead) {
    const c = s.people.find((p) => lead.members.includes(p.id) && p.track === "ic" && p.level >= 2 && p.lead >= 40);
    if (c)
      out.push({
        level: "tip",
        title: tr("{{name}} could lead {{v1}}", { name: c.name, v1: lead.name }),
        text: tr("Leadership {{v0}}. A Team Lead cuts coordination overhead, lifts morale and asks you for the people the team needs.", {
          v0: Math.round(c.lead),
        }),
        go: "team",
      });
  }
  {
    const me = s.people.find((x) => x.founder)!;
    const L = livingCost(s);
    if (me.salary < L && (s.company || s.cash > L))
      out.push({
        level: s.savings <= 0 ? "bad" : "warn",
        title: tr("You pay yourself less than you need to live"),
        text: tr("Living costs are {{v0}} a month and rising with inflation. {{v1}} Set your salary on the Team screen.", {
          v0: fmt$(L),
          v1:
            s.savings <= 0
              ? tr("With no savings left, money worries cut your focus and morale.")
              : tr("Your savings ({{v0}}) cover the gap for now.", { v0: fmt$(s.savings) }),
        }),
        go: "team",
      });
  }
  {
    const me = s.people.find((x) => x.founder)!;
    if (me.gear.pc !== "nopc" && pcMult(s, me) < 0.92)
      out.push({
        level: "tip",
        title: tr("Your computer is holding you back"),
        text: tr("It's {{v0}}% slower than a new machine. Upgrades are on the Company screen.", {
          v0: Math.round((1 - pcSpeed(s, me.gear.pc)) * 100),
        }),
        go: "company",
      });
  }
  return out;
}
