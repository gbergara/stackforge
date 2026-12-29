import { feedMsg, renderMessage, type FeedMessage } from "../i18n/messages";
import { kept } from "../i18n/core";
// [M106] Reliability: incidents measured in hours, availability, SLOs and SLAs, error budgets.
// Failures arrive as a Poisson process whose rate rises with load (M/M/1, [M28]), tech debt and recent releases
// (change failure rate, DORA: Forsgren, Humble & Kim 2018). Time to restore (MTTR) is lognormal; its median falls with
// on-call ops coverage. Availability = 1 − downtime ÷ time. An SLO sets an error budget = (1 − SLO) × time
// (Beyer et al. 2016, Site Reliability Engineering, ch. 3); a B2B SLA pays service credits when missed
// (tiers like the big clouds': under the SLA 10% of the month's fee, under 99% 25%, under 95% 50%).
import type { GameState, Person, Product } from "./types";
import { fnv } from "./rng";
import { CATS } from "./data/categories";
import { STACKS } from "./data/tech";
import { dateOf, feed, fmt$, numLoc, repAdd, rng, MONTHS } from "./core";
import { spend } from "./ledger";
import { roleOf } from "./data/people";
import { jobMarket } from "./hiring";
import { isOfflineProduct } from "./hosting";

export interface Incident {
  d: number;
  h: number;
  users: number;
  cause: string;
  credit?: number;
  /** [#36] outside working hours: who was woken up */
  night?: string;
}
export const SLOS = [0, 0.99, 0.995, 0.999, 0.9995] as const;
export const sloL = (v: number) => (v ? `${+(v * 100).toFixed(2)}%` : "none");
/** default promise: B2B products sell with 99.5%, consumer products promise nothing */
export const sloOf = (p: Product) => p.slo ?? (CATS[p.cat].b2b ? 0.995 : 0);

/** Ops effort an on-call rota needs: grows with the logarithm of users (a rota covers a service; tooling and
 * automation absorb scale: Beyer et al. 2016 ch. 5 and 11, SRE teams sized by services, not by traffic).
 * An average ops engineer on one product puts in ≈0.6; the rota needs ≈0.34 at 15k users, 0.5 at 200k, 0.65 at 2M:
 * about one ops engineer per product covers it fully. */
export const opsNeedEffort = (p: Product) => 0.2 + 0.15 * Math.log10(1 + p.users / 2000);
/** Ops effort on the product, averaged over working days (a rota covers weekends too). */
export const opsEffort = (p: Product) => p.opsAvg ?? p.gtm.ops;
/** How well its servers are watched: ops effort against what the load needs (0–1). */
export const opsCover = (p: Product) => Math.min(1, opsEffort(p) / opsNeedEffort(p));
/** Median hours to restore: about 9 h when nobody's on call (noticed next morning), under an hour with full coverage. */
export const mttrMedian = (p: Product) => 0.6 + 8.5 * Math.pow(1 - opsCover(p), 1.5);
/** Expected incidents a day. */
export function failRate(s: GameState, p: Product) {
  if (isOfflineProduct(p)) return 0; // runs on the customer's device: no servers to go down
  const hostRl = STACKS.host.find((o) => o.v === p.stack.host)?.rl ?? 5;
  const rho = Math.min(0.95, (p.users / 15000 + 0.05) / (0.25 + p.gtm.ops + hostRl / 20));
  const recent = p.features.some((f) => f.status === "done" && f.shipped != null && s.day - f.shipped <= 3);
  // [#129] a release's extra risk falls with SRE maturity, as change failure rates do across DORA's bands
  return 0.002 * (1 + rho / (1 - rho)) * (1 + p.debt / 200) * (recent ? 1 + (0.5 * cfrOf(p)) / CFR_LOW : 1);
}
/** Downtime hours in the last `days`. */
export const downHours = (s: GameState, p: Product, days: number) =>
  (p.incidents ?? []).filter((i) => s.day - i.d < days).reduce((a, i) => a + i.h, 0);
export const availability = (s: GameState, p: Product, days: number) => {
  const live = Math.max(1, Math.min(days, s.day - (p.launchDay ?? s.day - days)));
  return 1 - downHours(s, p, live) / (live * 24);
};
export function errorBudget(s: GameState, p: Product) {
  const slo = sloOf(p);
  if (!slo) return null;
  const budget = (1 - slo) * 30 * 24,
    used = downHours(s, p, 30);
  return { slo, budget, used, left: budget - used };
}
export const mtbfDays = (p: Product) => {
  const inc = p.incidents ?? [];
  if (inc.length < 2) return null;
  return (inc[inc.length - 1].d - inc[0].d) / (inc.length - 1);
};

/** One day: maybe an incident. Returns hours down today (0 if none). */
export function reliabilityDay(s: GameState, p: Product): number {
  ebPolicyDay(s, p);
  const r = rng(s),
    wd = dateOf(s).getDay();
  if (wd !== 0 && wd !== 6) {
    p.opsAvg = p.opsAvg == null ? p.gtm.ops : p.opsAvg * 0.85 + p.gtm.ops * 0.15; // ≈ two working weeks
    p.sreAvg = (p.sreAvg ?? 0) * 0.85 + (p.gtm.sre ?? 0) * 0.15;
    p.secAvg = (p.secAvg ?? 0) * 0.85 + (p.gtm.sec ?? 0) * 0.15;
  }
  if (p.outageDays > 0) p.outageDays--;
  if (!r.chance(failRate(s, p))) return 0;
  let h = Math.min(72, Math.max(0.1, r.lognormal(mttrMedian(p), 0.8)));
  const cause = r.pick(
    p.debt > 40
      ? ["a database overload", "a bad deploy", "a memory leak in old code", "a full disk"]
      : ["a bad deploy", "a traffic spike", "the hosting provider", "an expired certificate", "a database overload"],
  );
  // [#131] fixing a database overload is database work: it goes at the best database skill on the rota, against the
  // typical engineer's (rate [M25]: 0.3 + skill/100); a DBA fixes it up to about three times faster, never slower
  if (cause === "a database overload") h = Math.max(0.1, h * dbFix(s, p));
  const inc: Incident = { d: s.day, h: +h.toFixed(1), users: Math.round(p.users), cause };
  (p.incidents ??= []).push(inc);
  if (p.incidents.length > 80) p.incidents.shift();
  p.outageDays = Math.ceil(h / 24);
  const paged = pageAtNight(s, p, h);
  if (paged) inc.night = paged.id;
  // users: a few leave, more the longer it lasts
  p.users *= 1 - Math.min(0.05, 0.002 * h);
  // reviews: a burst of angry ones, proportional to users hit and hours down
  const angry = p.users * 0.0004 * Math.min(12, 1 + h) * 1.5;
  p.votes += angry;
  p.rsum += angry * 1.3;
  // company reputation: only outages people notice (popular products, long outages); B2B buyers notice more
  const seen = Math.min(1, p.users / 20000) * Math.min(3, h / 4) * (CATS[p.cat].b2b ? 0.5 : 0.3);
  if (seen >= 0.05) repAdd(s, -seen, `${p.name} outage (${fmtH(h)})`);
  const cover = opsCover(p);
  suggestOps(s, p, h);
  feed(
    s,
    "bad",
    feedMsg("{{name}} was down for {{v1}}", { name: p.name, v1: fmtH(h) }),
    feedMsg("Cause: {{cause}}. {{v1}} users affected; angry reviews came in.{{v2}}", {
      cause,
      v1: inc.users.toLocaleString(numLoc()), // the users on it when it went down, as the incident history records
      v2:
        cover < 0.3
          ? feedMsg(
              " Nobody was on call: it took until someone noticed. An ops engineer (or a Platform team) restores service much faster.",
            )
          : paged
            ? feedMsg(" It happened out of hours: {{who}} was paged and fixed it at night (coverage {{v0}}%).", {
                who: paged.name.split(" ")[0],
                v0: Math.round(cover * 100),
              })
            : feedMsg(" The ops team restored it (coverage {{v0}}%).", { v0: Math.round(cover * 100) }),
    }),
  );
  return h;
}

/** On the 1st: last month's availability against the SLA; B2B customers get service credits when it's missed. */
export function slaMonth(s: GameState, p: Product) {
  const slo = sloOf(p);
  if (!slo || !p.mrr) return;
  const d1 = s.day,
    prev = dateOf(s, d1 - 1),
    days = prev.getDate();
  const live = Math.min(days, d1 - (p.launchDay ?? 0));
  if (live < 7) return;
  const a = 1 - (p.incidents ?? []).filter((i) => i.d >= d1 - days && i.d < d1).reduce((x, i) => x + i.h, 0) / (live * 24);
  if (a >= slo) return;
  const pct = a < 0.95 ? 0.5 : a < 0.99 ? 0.25 : 0.1,
    credit = Math.round(p.mrr * pct);
  spend(
    s,
    "Products|SLA service credits",
    credit,
    `${p.name}: ${MONTHS[prev.getMonth()]} availability ${(a * 100).toFixed(2)}% < ${sloL(slo)}`,
  );
  const last = p.incidents?.[p.incidents.length - 1];
  if (last) last.credit = (last.credit ?? 0) + credit;
  p.slaMiss = (p.slaMiss ?? 0) + 1;
  feed(
    s,
    "bad",
    feedMsg("{{name}} missed its SLA", { name: p.name }),
    feedMsg(
      "{{v0}}: {{v1}}% up against the {{v2}} you promise. Customers get {{v3}}% of the month back as service credits: {{v4}}. Lower the promise or invest in operations.",
      { v0: MONTHS[prev.getMonth()], v1: (a * 100).toFixed(2), v2: sloL(slo), v3: Math.round(pct * 100), v4: fmt$(credit) },
    ),
  );
}
/** B2B buyers pay for a promise: each step up the SLA ladder raises paid conversion (enterprise procurement asks for SLAs). */
export const slaSell = (p: Product) =>
  CATS[p.cat].b2b ? 1 + 0.08 * Math.max(0, SLOS.indexOf(sloOf(p) as never)) - (sloOf(p) ? 0 : 0.1) : 1;
export const fmtH = (h: number) => (h < 1 ? `${Math.round(h * 60)} min` : h < 48 ? `${+h.toFixed(1)} h` : `${(h / 24).toFixed(1)} days`);

/** Who speaks for engineering: the most senior engineer (a CTO or lead), else "Your engineers". */
const engVoice = (s: GameState) => {
  const e = s.people
    .filter((p) => !p.founder && (roleOf(p.role).d === "eng" || roleOf(p.role).d === "ops"))
    .sort((a, b) => b.level - a.level || b.sk[2] - a.sk[2])[0];
  return e && e.level >= 3 ? e.name.split(" ")[0] : kept("Your engineers");
};
/** Is reliability hurting this product enough to need (more) ops people? Long or repeated downtime, a missed SLA, or a
 * big user base with thin on-call coverage. Returns the reason, or "". */
export function opsNeedMsg(s: GameState, p: Product): FeedMessage | null {
  if (p.stage === "dev" || isOfflineProduct(p)) return null;
  const cover = opsCover(p);
  if (cover >= 0.7) return null;
  // ops hired in the last few weeks are still ramping up: wait for them before asking for more
  const ops = s.people.filter((x) => roleOf(x.role).d === "ops");
  if (ops.some((x) => s.day - x.hired < 30)) return null;
  const h30 = downHours(s, p, 30),
    eb = errorBudget(s, p),
    misses = (p.incidents ?? []).filter((i) => i.credit && s.day - i.d < 90).length;
  const nums = feedMsg("on-call coverage {{v0}}%: ops effort {{v1}} of {{v2}} needed{{v3}}", {
    v0: Math.round(cover * 100),
    v1: opsEffort(p).toFixed(2),
    v2: opsNeedEffort(p).toFixed(2),
    v3:
      ops.length && opsEffort(p) < 0.05
        ? feedMsg("; none of your {{n}} ops engineers works on it (put them in a team responsible for Ops on it, e.g. a Platform team)", {
            n: ops.length,
          })
        : "",
  });
  if (misses) return feedMsg("{{name}} missed its SLA recently and paid service credits ({{nums}})", { name: p.name, nums });
  if (eb && eb.left < 0)
    return feedMsg("{{name}} used its whole error budget: {{v1}} down in 30 days ({{nums}})", { name: p.name, v1: fmtH(h30), nums });
  if (h30 >= 4)
    return feedMsg("{{name}} was down {{v1}} in the last 30 days; it takes ≈{{v2}} to restore ({{nums}})", {
      name: p.name,
      v1: fmtH(h30),
      v2: fmtH(mttrMedian(p)),
      nums,
    });
  if (p.users > 5000 && cover < 0.4)
    return feedMsg("{{name}} has {{v1}}k users ({{nums}})", { name: p.name, v1: Math.round(p.users / 1000), nums });
  return null;
}
export function opsNeed(s: GameState, p: Product): string {
  const m = opsNeedMsg(s, p);
  return m ? renderMessage(m) : "";
}

/** After an outage that hurt (2 h or more, or thousands of users), engineering asks for an ops engineer: a decision that
 * posts the job at the market rate. At most every 60 days, and not while an ops job is open. */
function suggestOps(s: GameState, p: Product, h: number) {
  if (!s.company || (h < 2 && p.users < 2000)) return;
  const why =
    opsNeedMsg(s, p) ??
    (opsCover(p) < 0.5
      ? feedMsg("{{v0}} was just down {{v1}} and {{v2}} watch the servers", {
          v0: p.name,
          v1: fmtH(h),
          v2: opsCover(p) < 0.2 ? feedMsg("nobody") : feedMsg("too few people"),
        })
      : null);
  if (!why || s.jobs.some((j) => j.role === "ops") || (s.opsAsked != null && s.day - s.opsAsked < 60)) return;
  s.opsAsked = s.day;
  const platform = s.teams.find((t) => t.duties?.includes("ops")),
    team =
      platform?.id ??
      s.teams.find((t) => t.alloc.some((a) => a.target.kind === "product" && a.target.id === p.id))?.id ??
      s.teams[0]?.id ??
      "";
  const sal = jobMarket(s, { lvl: 2, remote: "hybrid", role: "ops" }),
    who = engVoice(s);
  feed(
    s,
    "decision",
    feedMsg("{{who}}: we need someone on call for {{name}}", { who, name: p.name }),
    feedMsg(
      "{{why}}. An ops engineer watches the servers, restores service in minutes instead of hours and prevents outages as load grows.{{v1}} Market rate ≈ {{v2}}/month.",
      {
        why,
        v1: platform
          ? feedMsg(" They'd join {{name}}, your Platform team.", { name: platform.name })
          : feedMsg(" With two or more, a Platform team (Team → Teams, Responsible for: Ops) covers every product."),
        v2: fmt$(sal),
      },
    ),
    [
      {
        label: feedMsg("Post a job: Ops engineer · {{v0}}/mo", { v0: fmt$(sal) }),
        action: { t: "postJob", role: "ops", lvl: 2, sal, remote: "hybrid", lang: "", chan: "board", team } as never,
      },
      { label: feedMsg("Not now"), action: { t: "noop" } },
    ],
  );
}

// ---------- [#36] Error-budget policy and on-call fatigue ----------
/** Google's example error-budget policy (Beyer et al. 2018, The Site Reliability Workbook, appendix B): when a service
 *  has spent its error budget over the last four weeks, feature releases stop and the team works on reliability (bugs,
 *  tech debt, keeping it running) until it's back within its SLO. On unless you turn it off. */
export const ebPolicyOn = (p: Product) => p.ebPolicy !== false;
export function ebPolicyDay(s: GameState, p: Product) {
  const eb = errorBudget(s, p);
  const halt = ebPolicyOn(p) && p.stage !== "dev" && !!eb && eb.left < 0;
  if (halt && p.ebHalt == null) {
    p.ebHalt = s.day;
    feed(
      s,
      "bad",
      feedMsg("{{name}}: feature releases stop", { name: p.name }),
      feedMsg(
        "It has used its whole error budget ({{v0}} down in 30 days, {{v1}} allowed). Under the error-budget policy the team fixes bugs, pays down debt and keeps it running until it's back within its SLA. Turn the policy off under Products → Reliability.",
        { v0: fmtH(eb!.used), v1: fmtH(eb!.budget) },
      ),
    );
  } else if (!halt && p.ebHalt != null) {
    const days = s.day - p.ebHalt;
    delete p.ebHalt;
    feed(
      s,
      "good",
      feedMsg("{{name}}: back within its error budget", { name: p.name }),
      feedMsg("After {{v0}} days of reliability work, feature releases start again.", { v0: days }),
    );
  }
}
/** Working hours are 40 of the week's 168: an incident (a Poisson arrival, uniform in time) falls outside them with
 *  probability 128/168 (deterministic draw per product and day, no game RNG). */
export const OFF_HOURS = 128 / 168;
/** The ops people on call for a product: those keeping it running (in its team, or a Platform team covering it). */
/** [#131] how much of a database outage's usual length is left, given the best database skill on call */
export function dbFix(s: GameState, p: Product) {
  const best = Math.max(0, ...rota(s, p).map((x) => x.db ?? 0));
  return Math.min(1, (0.3 + 0.15) / (0.3 + best / 100));
}
export function rota(s: GameState, p: Product): Person[] {
  return s.people
    .filter((x) =>
      x.activities.some((a) => a.target?.kind === "product" && a.target.id === p.id && (a.task === "Run" || a.detail?.kind === "ops")),
    )
    .sort((a, b) => (a.id < b.id ? -1 : 1));
}
/** Google SRE (Beyer et al. 2016, ch. 11): one-week shifts, at most a quarter of the time on call, so a single-site rota
 *  needs at least eight people; with fewer, each is on call more often. */
export const ROTA_MIN = 8;
/** An out-of-hours incident wakes the week's on-call engineer: the hours it takes count as hours worked (Banister
 *  fatigue). */
export function pageAtNight(s: GameState, p: Product, h: number): Person | null {
  if ((fnv(`${p.id}:${s.day}:night`) >>> 0) / 2 ** 32 >= OFF_HOURS) return null;
  const r = rota(s, p);
  if (!r.length) return null;
  const who = r[Math.floor(s.day / 7) % r.length];
  who.fatigue += Math.min(12, h);
  return who;
}
/** Night pages in the last `days`, and how many hit each person. */
export function pages(s: GameState, p: Product, days = 30) {
  const n = new Map<string, number>();
  for (const i of p.incidents ?? []) if (i.night && s.day - i.d < days) n.set(i.night, (n.get(i.night) ?? 0) + 1);
  return n;
}

// ---------- [#129] SRE ----------
/** Change failure rate by DORA performance band (Forsgren, Humble & Kim 2018, Accelerate; State of DevOps 2018–19):
 *  low performers 46–60% of changes fail, elite 0–15% (midpoints 53% and 7.5%). */
export const CFR_LOW = 0.53,
  CFR_ELITE = 0.075;
/** SRE maturity, 0–1: reliability-engineering effort on the product (averaged over working days, at each person's
 *  reliability skill) against the same need as its on-call rota. */
export const sreLevel = (p: Product) => Math.min(1, (p.sreAvg ?? 0) / opsNeedEffort(p));
/** the share of releases that fail, from low (no SRE) to elite (full SRE) */
export const cfrOf = (p: Product) => CFR_LOW - (CFR_LOW - CFR_ELITE) * sreLevel(p);
