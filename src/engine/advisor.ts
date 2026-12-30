// [#335] Deterministic company advisor: reads the same GameState as the simulation and produces a prioritized
// diagnosis (portfolio ceilings, one-off roll-off, allocation, pricing, hiring, retention, subsidiaries).
// Pure engine code: no UI, no network, no model; every number comes from the existing cited models.
import { goalSolves } from "./planning";
import { cashPace, EASY_MONTHS, runway } from "./runway";
import type { GameState, Person, Product } from "./types";
import { dateOf, fmt$, fmtMoney } from "./core";
import { tr } from "../i18n/core";
import { type FeedText, feedMsg, say } from "../i18n/messages";
import { CATS } from "./data/categories";
import { INDUSTRY, type IndustryId } from "./data/industries";
import { bestAdRate, hypeFactor, priceEffect, productMarket, refPrice, ticketRate } from "./products";
import { shares } from "./rivals";
import { burn, employerSS, payroll } from "./ledger";
import { operatingRevenue, ranking, stageMetrics, stageOf, myRevenue, STAGES } from "./ranking";
import { peopleCare } from "./hr";
import { subsidiaryAdvice, suggestedTrim } from "./subsidiaryReview";
import { EXEC_PICK_MAX, costCuts, hasExecTeam, seatHolder, staleJobs, stepDone, type Okr, type Step } from "./exec";
import { supportLoad } from "./leadership";
import type { Action } from "./actions";
import { groupSubHeads, isOutsourcingSub, outsourcingCapacity, outsourcingClients, outsourcingStats } from "./outsourcing";
import { UTIL_TARGET, candidatesFor, directorOf } from "./staffing";
import { agreementsOf } from "./placements";
import { opsCover } from "./reliability";
import { isOfflineProduct } from "./hosting";
import { secLevel } from "./privacy";
import { opportunities } from "./rivals";

export type AdvisorSeverity = "critical" | "warn" | "info" | "good";
export interface AdvisorEvidence {
  label: string;
  value: string;
}
/** [#351] What part of the company a finding is about, and the seat that answers for it. */
export type AdvisorArea = "money" | "products" | "tech" | "people" | "services";
export const AREA_SEAT: Record<AdvisorArea, string> = {
  money: "finance",
  products: "product",
  tech: "eng",
  people: "people",
  services: "coo",
};
export const ADVISOR_AREAS = Object.keys(AREA_SEAT) as AdvisorArea[];
export interface AdvisorFinding {
  id: string;
  area: AdvisorArea;
  severity: AdvisorSeverity;
  title: string;
  detail: string;
  evidence: AdvisorEvidence[];
  /** where to act in the game (screen id), when there is an obvious place */
  go?: string;
}
export interface AdvisorProduct {
  id: string;
  name: string;
  cat: string;
  model: string;
  industry?: IndustryId;
  users: number;
  ceiling: number;
  headroom: number;
  atCeiling: boolean;
  mrr: number;
  baseMrr: number;
  bonusMrr: number;
  growth13: number | null;
  growthYoy: number | null;
  marketing: number;
  sales: number;
  support: number;
  wait: number;
  rating: number;
  price: number;
  ref: number;
  buyers: number;
}
export interface AdvisorCategory {
  cat: string;
  label: string;
  market: number;
  share: number;
  users: number;
  ceiling: number;
  headroom: number;
  mrr: number;
  saturation: number;
}
export interface AdvisorMetrics {
  year: number;
  day: number;
  cash: number;
  monthlyProfit: number;
  mrr: number;
  baseMrr: number;
  bonusMrr: number;
  reportedTTM: number;
  operatingTTM: number;
  oneOffTTM: number;
  organic6: number;
  organicPrev6: number;
  organicGrowth6: number;
  heads: number;
  rank: number;
  stage: string;
  nextStage: string | null;
  supportCapacity: number;
  supportDemand: number;
  supportRatio: number;
  buildPeople: number;
  supportPeople: number;
  growthPeople: number;
  clientPeople: number;
  clientRevenue: number;
  /** months of cash at the pace of the last closed months; Infinity when cash isn't shrinking */
  runway: number;
  clientCost: number;
  highRisk: number;
  delegated: string[];
  supportSlots: number;
  supportRoleShare: number;
  supportStaffingNeed: number;
  stalePosts: number;
}
export type AdvisorHorizon = "now" | "next" | "later";
export interface AdvisorAction {
  id: string;
  /** the finding it solves */
  solves: string;
  horizon: AdvisorHorizon;
  title: FeedText;
  detail: FeedText;
  effect: FeedText;
  /** screen to open: "screen" or "screen:tab" */
  go?: string;
  /** product selected on the Products screen */
  product?: string;
  /** a safe, reversible action the player can execute directly from the advisor */
  act?: Action;
}
export interface AdvisorChair {
  seat: "CPO" | "Founder";
  name: string;
  held: boolean;
}
export interface AdvisorReport {
  day: number;
  year: number;
  chair: AdvisorChair;
  /** who answers for each area: a hired chief, or nobody (you) */
  owners: Record<AdvisorArea, Person | null>;
  metrics: AdvisorMetrics;
  products: AdvisorProduct[];
  categories: AdvisorCategory[];
  findings: AdvisorFinding[];
  actions: AdvisorAction[];
}

const assetSales = (m: GameState["monthly"][number]) =>
  Object.entries(m.books?.rev ?? {}).reduce((a, [k, v]) => a + (k.startsWith("Asset sales|") ? v : 0), 0);
const DELEG_LABEL: Record<string, string> = {
  vacation: "Vacations",
  promotions: "Promotions",
  headcount: "Headcount",
  budget: "Budget",
  retention: "Retention",
  probation: "Probation",
  rebalance: "Team rebalancing",
  hiring: "Hiring",
  employment: "Employment",
  payreview: "Pay review",
};

/** Conditions shared by a finding, its action and the check that the action worked. */
const SUPPORT_OVER = 1.5,
  SUPPORT_SHORT = 0.8,
  DEBT_HIGH = 50,
  PRICE_LOW = 0.75;
const liveOf = (s: GameState) => s.products.filter((p) => p.stage === "live");
const isFull = (s: GameState, p: Product) => p.stage !== "dev" && p.users >= productMarket(s, p).M;
/** Marketing brings nobody to a product whose market is full: only the ones with room count. */
const noMarketing = (s: GameState) => liveOf(s).filter((p) => p.gtm.marketing <= 0.001 && p.mrr >= 1000 && !isFull(s, p));
const lowPrice = (p: Product) => p.model !== "ads" && p.price > 0 && p.price < refPrice(p) * PRICE_LOW;
const deepDebt = (p: Product) => p.frozen == null && p.debt >= DEBT_HIGH;
const buggy = (p: Product) => p.frozen == null && p.bugs > 15 && p.ratingNow < 3.8;
const unwatched = (p: Product) => !isOfflineProduct(p) && p.users >= 1000 && opsCover(p) < 0.5;
const insecure = (p: Product) => !isOfflineProduct(p) && p.users >= 5000 && secLevel(p) < 0.25;
const overdue = (s: GameState) => s.receivables.filter((i) => i.due < s.day);
const badAdRate = (p: Product) => p.model === "ads" && p.users > 1000 && Math.abs(p.price - bestAdRate(p)) > 0.02;
/** [#351] Is this action's problem solved? Cheap checks on the state itself, so a goal's step ticks when you fix it your own way. */
export function advisorDone(s: GameState, id: string): boolean {
  const prod = (pre: string) => s.products.find((q) => q.id === id.slice(pre.length)),
    sub = (pre: string) => (s.subs ?? []).find((x) => x.id === id.slice(pre.length));
  if (id.startsWith("industry-")) return !prod("industry-")?.industry;
  if (id.startsWith("ad-rate-")) {
    const p = prod("ad-rate-");
    return !p || Math.abs(p.price - bestAdRate(p)) < 0.005;
  }
  if (id.startsWith("raise-price-")) {
    const p = prod("raise-price-");
    return !p || !lowPrice(p);
  }
  if (id.startsWith("pay-debt-")) {
    const p = prod("pay-debt-");
    return !p || !deepDebt(p) || p.priorities.debt / Math.max(0.01, p.priorities.debt + p.priorities.bugs + p.priorities.features) >= 0.3;
  }
  if (id.startsWith("fix-bugs-")) {
    const p = prod("fix-bugs-");
    return !p || !buggy(p) || p.priorities.bugs / Math.max(0.01, p.priorities.debt + p.priorities.bugs + p.priorities.features) >= 0.55;
  }
  if (id.startsWith("ease-build-")) {
    const p = prod("ease-build-");
    return !p || !isFull(s, p) || p.frozen != null || (p.focus?.build ?? 1) <= 0.5;
  }
  if (id.startsWith("subsidiary-")) {
    const x = sub("subsidiary-");
    return !x || !["sell", "trim"].includes(subsidiaryAdvice(s, x).action);
  }
  if (id.startsWith("arm-bench-")) {
    const x = sub("arm-bench-");
    return !x || (outsourcingCapacity(s, x).utilization ?? 1) >= UTIL_TARGET - 0.1 || outsourcingCapacity(s, x).bench === 0;
  }
  if (id.startsWith("arm-requests-")) {
    const x = sub("arm-requests-");
    return !x || !(x.requests ?? []).some((q) => candidatesFor(s, x, q).length);
  }
  if (id.startsWith("arm-director-")) {
    const x = sub("arm-director-");
    return !x || !!directorOf(s, x);
  }
  switch (id) {
    case "track-operating-revenue": // not something you can do: goals from older saves count it as read
      return true;
    case "stop-cash-drain":
      return runway(s) >= 6;
    case "chase-invoices":
      return overdue(s).reduce((a, i) => a + i.amt, 0) < burn(s) * 0.5;
    case "earn-something":
      return s.contracts.length > 0 || liveOf(s).length > 0;
    case "close-support-posts":
      return !s.jobs.some((j) => j.role === "support");
    case "close-stale-jobs":
      return staleJobs(s).length === 0;
    case "assign-marketing":
      return noMarketing(s).length === 0;
    case "rebalance-support":
      return supportLoad(s).ratio <= SUPPORT_OVER;
    case "add-support":
      return supportLoad(s).ratio >= SUPPORT_SHORT || s.jobs.some((j) => j.role === "support");
    case "watch-servers":
      return !liveOf(s).some(unwatched);
    case "secure-products":
      return !liveOf(s).some(insecure);
    case "pause-feature-work":
      return !liveOf(s).some((p) => isFull(s, p) && p.frozen == null && (p.focus?.build ?? 1) > 0.5);
    case "fix-client-work":
      return !s.teams.some((t) => !t.sub && t.members.length && (t.focus === "clients" || t.duties?.includes("clients")));
    case "fund-new-products":
      return s.products.some((p) => p.stage === "dev");
    default:
      return false;
  }
}

function productRow(s: GameState, p: Product): AdvisorProduct {
  const pm = productMarket(s, p),
    hist = p.hist ?? [],
    h13 = hist[Math.max(0, hist.length - 14)],
    h52 = hist[Math.max(0, hist.length - 53)],
    wait = p.fx.backlog / Math.max(0.1, ticketRate(p));
  return {
    id: p.id,
    name: p.name,
    cat: p.cat,
    model: p.model,
    industry: p.industry,
    users: Math.round(p.users),
    ceiling: Math.round(pm.M),
    headroom: Math.round(pm.M - p.users),
    atCeiling: p.stage !== "dev" && p.users >= pm.M,
    mrr: Math.round(p.mrr),
    baseMrr: Math.round(p.paying * p.price),
    bonusMrr: Math.round(p.bonusMrr ?? 0),
    growth13: h13?.users ? p.users / h13.users - 1 : null,
    growthYoy: h52?.mrr ? p.mrr / h52.mrr - 1 : null,
    marketing: p.gtm.marketing,
    sales: p.gtm.sales,
    support: p.gtm.support,
    wait,
    rating: p.rating,
    price: p.price,
    ref: refPrice(p),
    buyers: priceEffect(p),
  };
}

/** Build the advisor report from the current state. Deterministic: same state and language -> same report. */
export function advisorReport(s: GameState): AdvisorReport {
  const live = s.products.filter((p) => p.stage === "live"),
    products = live.map((p) => productRow(s, p)).sort((a, b) => b.mrr - a.mrr),
    rows = ranking(s),
    me = rows.find((r) => r.me),
    sm = stageMetrics(s, rows),
    st = stageOf(s, sm);
  const last12 = s.monthly.slice(-12),
    reportedTTM = myRevenue(s).ttm,
    operatingTTM = operatingRevenue(s),
    oneOffTTM = last12.reduce((a, m) => a + assetSales(m), 0),
    last6 = s.monthly.slice(-6),
    prev6 = s.monthly.slice(-12, -6),
    organic6 = last6.reduce((a, m) => a + m.rev - assetSales(m), 0),
    organicPrev6 = prev6.reduce((a, m) => a + m.rev - assetSales(m), 0),
    organicGrowth6 = organicPrev6 > 0 ? organic6 / organicPrev6 - 1 : 0;
  const mrrNow = live.reduce((a, p) => a + p.mrr, 0),
    baseMrr = live.reduce((a, p) => a + p.paying * p.price, 0),
    bonusMrr = live.reduce((a, p) => a + (p.bonusMrr ?? 0), 0);
  const load = supportLoad(s),
    supportCapacity = load.capacity,
    supportDemand = load.demand,
    supportRatio = load.ratio;
  const teamPeople = (duty: string) =>
    new Set(s.teams.filter((t) => (t.duties?.length ? t.duties.includes(duty as never) : true)).flatMap((t) => t.members)).size;
  const buildPeople = teamPeople("build"),
    supportPeople = new Set(s.teams.filter((t) => t.duties?.includes("support")).flatMap((t) => t.members)).size,
    growthPeople = new Set(s.teams.filter((t) => t.duties?.includes("growth")).flatMap((t) => t.members)).size,
    // [#351] an outsourcing company's teams have their own review: they are not "client work in the parent"
    clientTeams = s.teams.filter((t) => !t.sub && (t.focus === "clients" || t.duties?.includes("clients"))),
    clientPeople = new Set(clientTeams.flatMap((t) => t.members)).size;
  const armRevenue = (s.subs ?? []).reduce(
      (a, x) => a + (x.kind === "outsourcing" ? (x.revLog ?? []).filter((e) => e.d > s.day - 365).reduce((b, e) => b + e.amt, 0) : 0),
      0,
    ),
    clientRevenue = Math.max(
      0,
      last12.reduce(
        (a, m) => a + Object.entries(m.books?.rev ?? {}).reduce((b, [k, v]) => b + (k.startsWith("Client work|") ? v : 0), 0),
        0,
      ) - armRevenue,
    ),
    clientCost =
      clientTeams.reduce(
        (a, t) =>
          a +
          t.members.reduce((b, id) => {
            const p = s.people.find((x) => x.id === id);
            return b + (p && !p.founder ? p.salary * (1 + employerSS(s, p)) : 0);
          }, 0),
        0,
      ) * 12;
  const care = peopleCare(s),
    highRisk = care.items.filter((x) => x.risk >= 0.3).length;
  // Category market view (serviceable users = sum of each product's ceiling).
  const categoryRows: AdvisorCategory[] = [...new Set(live.map((p) => p.cat))].map((cat) => {
    const cps = s.products.filter((p) => p.cat === cat && p.stage !== "dev"),
      sh = shares(s, cat).filter((x) => x.mine),
      market = CATS[cat].M * hypeFactor(s, cat),
      share = sh.reduce((a, x) => a + x.share, 0),
      ceiling = cps.reduce((a, p) => a + productMarket(s, p).M, 0),
      users = cps.reduce((a, p) => a + p.users, 0),
      catMrr = cps.reduce((a, p) => a + p.mrr, 0);
    return {
      cat,
      label: CATS[cat].l,
      market,
      share,
      users: Math.round(users),
      ceiling: Math.round(ceiling),
      headroom: Math.round(ceiling - users),
      mrr: Math.round(catMrr),
      saturation: ceiling > 0 ? users / ceiling : 0,
    };
  });
  const supportStaffingNeed = load.need,
    delegated = Object.entries(s.delegate ?? {})
      .filter(([, v]) => v)
      .map(([k]) => k),
    supportSlots = s.jobs.filter((j) => j.role === "support").reduce((a, j) => a + (j.count ?? 1), 0),
    supportRoles = s.people.filter((p) => !p.founder && p.role === "support").length,
    supportRoleShare = supportRoles / Math.max(1, s.people.length - 1),
    staleList = staleJobs(s);
  const cpo = seatHolder(s, "product"),
    cpoHeld = cpo.who && !cpo.you ? cpo.who : null,
    founder = s.people.find((p) => p.founder),
    chair: AdvisorChair = cpoHeld
      ? { seat: "CPO", name: cpoHeld.name, held: true }
      : { seat: "Founder", name: founder?.name ?? "You", held: false };
  const metrics: AdvisorMetrics = {
    year: dateOf(s).getFullYear(),
    day: s.day,
    cash: s.cash,
    monthlyProfit: last12.length ? s.monthly.at(-1)!.rev - s.monthly.at(-1)!.cost : 0,
    mrr: mrrNow,
    baseMrr,
    bonusMrr,
    reportedTTM,
    operatingTTM,
    oneOffTTM,
    organic6,
    organicPrev6,
    organicGrowth6,
    heads: s.people.length + groupSubHeads(s),
    rank: me?.rank ?? 0,
    stage: st.l,
    nextStage: STAGES[st.k + 1]?.l ?? null,
    supportCapacity,
    supportDemand,
    supportRatio,
    buildPeople,
    supportPeople,
    growthPeople,
    clientPeople,
    clientRevenue,
    runway: runway(s),
    clientCost,
    highRisk,
    delegated,
    supportSlots,
    supportRoleShare,
    supportStaffingNeed,
    stalePosts: staleList.length,
  };
  const findings: AdvisorFinding[] = [],
    actions: AdvisorAction[] = [];
  /** One problem, with the ways to solve it. */
  const add = (f: AdvisorFinding, ...acts: Omit<AdvisorAction, "solves">[]) => {
    findings.push(f);
    for (const a of acts) if (!actions.some((x) => x.id === a.id)) actions.push({ ...a, solves: f.id });
  };
  const totalMrr = Math.max(1, mrrNow),
    raw = (id: string) => s.products.find((x) => x.id === id)!,
    names = (l: { name: string }[], n = 4) =>
      l.length > n
        ? tr("{{list}} and {{n}} more", {
            list: l
              .slice(0, n)
              .map((x) => x.name)
              .join(", "),
            n: l.length - n,
          })
        : l.map((x) => x.name).join(", "),
    staff = s.people.length - 1;

  // ── Money ────────────────────────────────────────────────────────────────────────────────────────────────────────
  const months = metrics.runway;
  if (s.company && months < EASY_MONTHS) {
    const loss = -cashPace(s).net,
      cuts = costCuts(s).slice(0, 3);
    add(
      {
        id: "runway",
        area: "money",
        severity: months < 6 ? "critical" : "warn",
        title:
          months < 0.5 ? tr("The money is running out now") : tr("Money for {{n}} more months", { n: months.toFixed(months < 3 ? 1 : 0) }),
        detail: tr(
          "At today's pace {{v0}} more goes out than comes in each month, and {{v1}} is left in the bank. Hiring and new bets wait until income covers more of it, or new money comes in.",
          { v0: fmt$(Math.round(loss)), v1: fmt$(Math.round(s.cash)) },
        ),
        evidence: [
          { label: tr("Cash"), value: fmt$(Math.round(s.cash)) },
          { label: tr("Monthly payroll"), value: fmt$(Math.round(payroll(s))) },
          ...(cuts.length ? [{ label: tr("Could be cut"), value: cuts.map((c) => say(c.l)).join(" · ") }] : []),
        ],
        go: "finance",
      },
      {
        id: "stop-cash-drain",
        horizon: "now",
        title: feedMsg("Get to six months of cash"),
        detail: feedMsg(
          "Take client work, cut the costs listed here, or raise money or a loan before you need it: terms are worse when cash is gone.",
        ),
        effect: feedMsg("Buys time for everything else"),
        go: "finance",
      },
    );
  }
  if (s.company && staff > 0 && !live.length && !s.contracts.length && !(s.subs ?? []).length)
    add(
      {
        id: "no-income",
        area: "money",
        severity: "warn",
        title: tr("Nothing brings in money yet"),
        detail: tr("People are on the payroll, but no product is live and no client job is running."),
        evidence: [
          { label: tr("Monthly payroll"), value: fmt$(Math.round(payroll(s))) },
          { label: tr("In development"), value: String(s.products.filter((p) => p.stage !== "live").length) },
          { label: tr("Open offers"), value: String(s.offers.length) },
        ],
        go: "work",
      },
      {
        id: "earn-something",
        horizon: "now",
        title: feedMsg("Take a client job or launch"),
        detail: feedMsg("Client work pays within weeks; a product takes months to find its users."),
        effect: feedMsg("Pays part of the salaries while the product grows"),
        go: s.offers.length ? "work:offers" : "products",
      },
    );
  const late = overdue(s),
    lateAmt = late.reduce((a, i) => a + i.amt, 0);
  if (lateAmt > burn(s) * 0.5 && lateAmt > 2000)
    add(
      {
        id: "overdue-invoices",
        area: "money",
        severity: lateAmt > burn(s) * 2 ? "critical" : "warn",
        title: tr("Clients owe you {{v0}} past the due date", { v0: fmt$(Math.round(lateAmt)) }),
        detail: tr("That is {{n}} months of costs you have already earned. Remind them, or let Finance collect with a policy.", {
          n: (lateAmt / Math.max(1, burn(s))).toFixed(1),
        }),
        evidence: [...late]
          .sort((a, b) => b.amt - a.amt)
          .slice(0, 4)
          .map((i) => ({ label: i.client, value: tr("{{v0}}, {{n}} days late", { v0: fmt$(i.amt), n: s.day - i.due }) })),
        go: "finance:inv",
      },
      {
        id: "chase-invoices",
        horizon: "now",
        title: feedMsg("Collect the overdue invoices"),
        detail: feedMsg("Start with the largest ones."),
        effect: feedMsg("Cash you don't have to earn again"),
        go: "finance:inv",
      },
    );
  if (oneOffTTM > Math.max(500_000, reportedTTM * 0.05))
    add({
      id: "one-off-cliff",
      area: "money",
      severity: oneOffTTM > reportedTTM * 0.25 ? "critical" : "warn",
      title: tr("Reported revenue includes {{v0}} of one-off asset sales", { v0: fmt$(oneOffTTM) }),
      detail: tr(
        "Trailing revenue is {{v1}}, but {{v2}} is organic operations. As those sales roll out of the 12-month window, reported revenue and valuation drop unless organic revenue grows.",
        { v1: fmt$(reportedTTM), v2: fmt$(reportedTTM - oneOffTTM) },
      ),
      evidence: [
        { label: tr("Reported TTM"), value: fmt$(reportedTTM) },
        { label: tr("Operating TTM"), value: fmt$(operatingTTM) },
        { label: tr("One-off asset sales"), value: fmt$(oneOffTTM) },
      ],
      go: "finance",
    });
  // half-years are only compared once both are complete
  if (s.monthly.length >= 12 && organicPrev6 > 0 && organicGrowth6 < 0.05)
    add({
      id: "organic-stall",
      area: "money",
      severity: organicGrowth6 < -0.1 ? "critical" : "warn",
      title: organicGrowth6 < -0.02 ? tr("Organic revenue is falling") : tr("Organic revenue has stopped growing"),
      detail: tr("The last six months produced {{v0}} of operating revenue versus {{v1}} in the previous six ({{v2}}).", {
        v0: fmt$(organic6),
        v1: fmt$(organicPrev6),
        v2: `${organicGrowth6 < 0 ? "−" : "+"}${Math.abs(Math.round(organicGrowth6 * 100))}%`,
      }),
      evidence: [
        { label: tr("Last 6 months"), value: fmt$(organic6) },
        { label: tr("Previous 6 months"), value: fmt$(organicPrev6) },
        { label: tr("MRR now"), value: fmt$(mrrNow) },
      ],
      go: live.length ? "products" : "work",
    });
  const burnNow = Math.max(1, burn(s)),
    monthsCash = s.cash / burnNow;
  if (s.cash > 1_000_000 && monthsCash > 24)
    add(
      {
        id: "cash-not-constraint",
        area: "money",
        severity: "info",
        title: tr("Idle cash: {{v0}}", { v0: fmt$(Math.round(s.cash)) }),
        detail: tr(
          "It covers {{v1}} months of costs. Two years is a careful reserve; the rest earns more in products, people or companies.",
          {
            v1: Math.round(monthsCash),
          },
        ),
        evidence: [
          { label: tr("Monthly burn"), value: fmt$(burnNow) },
          { label: tr("Free above two years"), value: fmt$(Math.round(s.cash - 24 * burnNow)) },
        ],
        go: "finance",
      },
      {
        id: "deploy-cash",
        horizon: "later",
        title: feedMsg("Put idle cash to work"),
        detail: feedMsg("Fund a new product, more sales, or look at the companies for sale."),
        effect: feedMsg("Growth from money that is doing nothing"),
        go: "world:buy",
      },
    );

  // ── Products ─────────────────────────────────────────────────────────────────────────────────────────────────────
  const atCeiling = products.filter((p) => p.atCeiling),
    ceilingMrr = atCeiling.reduce((a, p) => a + p.mrr, 0),
    ceilingShare = ceilingMrr / totalMrr,
    dev = s.products.filter((p) => p.stage !== "live").length,
    avgRating = products.length ? products.reduce((a, p) => a + p.rating, 0) / products.length : 0;
  if (atCeiling.length >= 2 && ceilingShare >= 0.2)
    add({
      id: "portfolio-ceiling",
      area: "products",
      severity: ceilingShare >= 0.5 ? "critical" : "warn",
      title: tr("Full markets: {{n}} products, {{p}}% of MRR", { n: atCeiling.length, p: Math.round(ceilingShare * 100) }),
      detail: tr(
        "Everyone who would use them, at your share of the market, already does: marketing and features bring nobody new. They grow only with more share, a wider industry or new prices; new growth needs new products.",
      ),
      evidence: [
        { label: tr("Products at ceiling"), value: `${atCeiling.length} / ${products.length}` },
        { label: tr("MRR at ceiling"), value: fmt$(ceilingMrr) },
        { label: tr("Top affected"), value: names(atCeiling) },
      ],
      go: "products",
    });
  const locked = products
    .filter((p) => p.industry)
    .map((p) => {
      const q = raw(p.id),
        ind = INDUSTRY[p.industry!],
        value = p.model === "ads" ? 1 : (ind?.value ?? 1),
        ref = refPrice(q);
      return { p, ind, value, share: ind?.share ?? 0.01, broad: ref / Math.max(0.01, value), open: value <= 1 / 0.95 };
    });
  if (locked.length) {
    const wide = locked.filter((l) => l.open);
    add(
      {
        id: "industry-locks",
        area: "products",
        severity: wide.length ? "warn" : "info",
        title: tr("Sold to one industry only: {{list}}", { list: names(locked.map((l) => l.p)) }),
        detail: wide.length
          ? tr("Opening them to every industry reaches many more buyers at about the same price.")
          : tr(
              "Their industry pays well above the market: opening them up would cut the price more than it helps. Keep them, and plan a separate product for everyone else.",
            ),
        evidence: locked.map((l) => ({
          label: l.p.name,
          value: tr("{{ind}}: {{p}}% of buyers, pay ×{{v}}", {
            ind: tr(l.ind?.l ?? l.p.industry ?? ""),
            p: (l.share * 100).toFixed(1),
            v: l.value.toFixed(2),
          }),
        })),
        go: "products",
      },
      ...wide.map((l) => ({
        id: `industry-${l.p.id}`,
        horizon: "now" as const,
        title: feedMsg("Switch {{name}} to Every industry", { name: l.p.name }),
        detail: feedMsg("The broad market expects about {{price}}: check the price after switching.", { price: fmt$(l.broad) }),
        effect: feedMsg("Opens the full category (~{{x}}× addressable spending)", {
          x: (1 / Math.max(0.001, l.share * l.value)).toFixed(0),
        }),
        go: "products",
        product: l.p.id,
        act: { t: "industry", id: l.p.id, industry: "" } as Action,
      })),
    );
  }
  const noMkt = noMarketing(s),
    noMktMrr = noMkt.reduce((a, p) => a + p.mrr, 0);
  if (noMkt.length && noMktMrr / totalMrr >= 0.05)
    add(
      {
        id: "no-marketing",
        area: "products",
        severity: "warn",
        title: tr("Nobody markets {{list}}", { list: names(noMkt) }),
        detail: tr("They still have room to grow and bring in {{v0}} a month, but new users only find them by word of mouth.", {
          v0: fmt$(Math.round(noMktMrr)),
        }),
        evidence: noMkt.slice(0, 6).map((p) => ({ label: p.name, value: tr("{{v0}} a month", { v0: fmt$(Math.round(p.mrr)) }) })),
        go: "team:teams",
      },
      {
        id: "assign-marketing",
        horizon: "now",
        title: feedMsg("Put a marketer on them"),
        detail: feedMsg("Give a team the marketing duty for these products, or hire a marketer."),
        effect: feedMsg("New users for {{p}}% of your MRR", { p: Math.round((noMktMrr / totalMrr) * 100) }),
        go: "team:teams",
      },
    );
  for (const q of live
    .filter(lowPrice)
    .sort((a, b) => b.mrr - a.mrr)
    .slice(0, 3)) {
    const ref = refPrice(q),
      to = Math.round(ref * 0.9 * 100) / 100;
    add(
      {
        id: `low-price-${q.id}`,
        area: "products",
        severity: "info",
        title: tr("{{name}} is priced well under the market", { name: q.name }),
        detail: tr("You charge {{v0}}; customers expect about {{v1}}. A low price wins users, but it can leave money on the table.", {
          v0: fmt$(q.price),
          v1: fmt$(ref),
        }),
        evidence: [
          { label: tr("Your price"), value: fmt$(q.price) },
          { label: tr("Market price"), value: fmt$(ref) },
        ],
        go: "products",
      },
      {
        id: `raise-price-${q.id}`,
        horizon: "next",
        title: feedMsg("Raise {{name}} to {{v0}}", { name: q.name, v0: fmt$(to) }),
        detail: feedMsg("Still 10% under the market."),
        effect: feedMsg("More revenue from every new customer"),
        go: "products",
        product: q.id,
        act: { t: "price", id: q.id, price: to } as Action,
      },
    );
  }
  for (const q of live.filter(badAdRate)) {
    const best = bestAdRate(q);
    add(
      {
        id: `ad-rate-${q.id}`,
        area: "products",
        severity: "info",
        title: tr("{{name}}'s ad rate is not at the long-run optimum", { name: q.name }),
        detail:
          q.price > best
            ? tr("Too many ads: people leave sooner than the extra ads pay.")
            : tr("You could show more ads before people start to leave over them."),
        evidence: [{ label: tr("Ad rate per user"), value: `${fmtMoney(q.price, 2)} → ${fmtMoney(best, 2)}` }],
        go: "products",
      },
      {
        id: `ad-rate-${q.id}`,
        horizon: "now",
        title: feedMsg("Set {{name}} ad rate to €{{price}}", { name: q.name, price: best.toFixed(2) }),
        detail: feedMsg("Current €{{v0}}/user vs the long-run optimum €{{v1}}/user. This is the one-click Set on the product page.", {
          v0: q.price.toFixed(2),
          v1: best.toFixed(2),
        }),
        effect: feedMsg("More ad revenue over each user's lifetime"),
        go: "products",
        product: q.id,
        act: { t: "price", id: q.id, price: best } as Action,
      },
    );
  }
  if (products.length >= 2 && dev === 0 && (ceilingShare >= 0.3 || products.length >= 6)) {
    const mine = new Set(s.products.map((p) => p.cat)),
      open = opportunities(s)
        .filter((o) => !mine.has(o.cat))
        .slice(0, 3);
    add(
      {
        id: "no-new-product",
        area: "products",
        severity: "warn",
        title: tr("No new product is in development"),
        detail: tr(
          "Every product slows down as its market fills. The next one has to start before that shows in revenue: it takes months to build and years to grow.",
        ),
        evidence: [
          { label: tr("Live products"), value: String(products.length) },
          ...open.map((o) => ({
            label: tr(CATS[o.cat].l),
            value: tr("{{v0}} a month for a good product", { v0: fmt$(Math.round(o.rev)) }),
          })),
        ],
        go: "products",
      },
      {
        id: "fund-new-products",
        horizon: "next",
        title: open[0] ? feedMsg("Start a product: {{cat}}", { cat: feedMsg(CATS[open[0].cat].l) }) : feedMsg("Start a new product"),
        detail: feedMsg("Two or three builders are enough for a first version."),
        effect: feedMsg("The next product that grows"),
        go: "products",
      },
    );
  }
  const engines = products.filter((p) => p.growthYoy != null && p.growthYoy >= 0.15 && p.mrr >= 1000);
  if (engines.length)
    add({
      id: "growth-engines",
      area: "products",
      severity: "good",
      title: tr("Still growing: {{list}}", { list: names(engines) }),
      detail: tr("Give these marketing and sales people first: they pay back sooner than a new bet."),
      evidence: engines.slice(0, 6).map((p) => ({
        label: p.name,
        value: tr("{{v0}} a month, +{{p}}% in a year", { v0: fmt$(p.mrr), p: Math.round(p.growthYoy! * 100) }),
      })),
      go: "products",
    });

  // ── Technology ───────────────────────────────────────────────────────────────────────────────────────────────────
  for (const q of live.filter(buggy).slice(0, 3))
    add(
      {
        id: `bugs-${q.id}`,
        area: "tech",
        severity: q.ratingNow < 3 ? "critical" : "warn",
        title: tr("Bugs are sinking {{name}}", { name: q.name }),
        detail: tr("Users rate it {{v0}}★ now and {{n}} bugs are open. Each one also adds support tickets.", {
          v0: q.ratingNow.toFixed(1),
          n: Math.round(q.bugs),
        }),
        evidence: [
          { label: tr("Open bugs"), value: String(Math.round(q.bugs)) },
          { label: tr("Rating"), value: `${q.ratingNow.toFixed(1)}★` },
        ],
        go: "products",
      },
      {
        id: `fix-bugs-${q.id}`,
        horizon: "now",
        title: feedMsg("Bugs first on {{v0}}", { v0: q.name }),
        detail: feedMsg("Priorities 60% bugs, 30% features, 10% tech debt."),
        effect: feedMsg("The rating recovers, and fewer people leave"),
        go: "products",
        product: q.id,
        act: { t: "priorities", id: q.id, bugs: 0.6, features: 0.3, debt: 0.1 } as Action,
      },
    );
  for (const q of live
    .filter(deepDebt)
    .sort((a, b) => b.debt - a.debt)
    .slice(0, 3))
    add(
      {
        id: `debt-${q.id}`,
        area: "tech",
        severity: q.debt >= 75 ? "critical" : "warn",
        title: tr("{{name}} is buried in technical debt", { name: q.name }),
        detail: tr("Everything on it is slower to build, breaks more often and drags its quality down. It only gets dearer to fix."),
        evidence: [
          { label: tr("Technical debt"), value: `${Math.round(q.debt)} / 100` },
          { label: tr("Uptime"), value: `${q.uptime.toFixed(2)}%` },
        ],
        go: "products",
      },
      {
        id: `pay-debt-${q.id}`,
        horizon: "now",
        title: feedMsg("Pay down debt on {{name}}", { name: q.name }),
        detail: feedMsg("Priorities 40% tech debt, 30% features, 30% bugs until it is under control."),
        effect: feedMsg("Faster features and fewer outages later"),
        go: "products",
        product: q.id,
        act: { t: "priorities", id: q.id, debt: 0.4, features: 0.3, bugs: 0.3 } as Action,
      },
    );
  const dark = live.filter(unwatched);
  if (dark.length)
    add(
      {
        id: "servers-unwatched",
        area: "tech",
        severity: "warn",
        title: tr("Nobody watches the servers of {{list}}", { list: names(dark) }),
        detail: tr("With so little ops time an outage is noticed late: hours of downtime instead of minutes."),
        evidence: dark.slice(0, 5).map((p) => ({ label: p.name, value: tr("{{p}}% covered", { p: Math.round(opsCover(p) * 100) }) })),
        go: "team:teams",
      },
      {
        id: "watch-servers",
        horizon: "now",
        title: feedMsg("Cover operations"),
        detail: feedMsg("Give a team the operations duty for them, or hire an ops engineer."),
        effect: feedMsg("Outages end in minutes, not hours"),
        go: "team:teams",
      },
    );
  const weak = live.filter(insecure);
  if (weak.length)
    add(
      {
        id: "weak-security",
        area: "tech",
        severity: weak.some((p) => p.users > 100_000) ? "critical" : "warn",
        title: tr("Weak security on {{list}}", { list: names(weak) }),
        detail: tr("{{n}} people trust you with their data. A breach takes longer to find and costs more when nobody works on security.", {
          n: weak.reduce((a, p) => a + Math.round(p.users), 0).toLocaleString(),
        }),
        evidence: weak.slice(0, 5).map((p) => ({ label: p.name, value: tr("{{p}}% covered", { p: Math.round(secLevel(p) * 100) }) })),
        go: "team:teams",
      },
      {
        id: "secure-products",
        horizon: "next",
        title: feedMsg("Give someone security work"),
        detail: feedMsg("A team with the security duty, or a security engineer."),
        effect: feedMsg("Fewer, shorter and cheaper breaches"),
        go: "team:teams",
      },
    );
  const easing = atCeiling.filter((p) => raw(p.id).frozen == null && (raw(p.id).focus?.build ?? 1) > 0.5);
  if (buildPeople >= 20 && atCeiling.length >= 3 && avgRating >= 4.3)
    add(
      {
        id: "build-overcapacity",
        area: "tech",
        severity: "warn",
        title: tr("Builders keep improving products that can't grow"),
        detail: tr("{{n}} people can build, {{v1}} products have full markets and the average rating is already {{v0}}★.", {
          n: buildPeople,
          v1: atCeiling.length,
          v0: avgRating.toFixed(1),
        }),
        evidence: [
          { label: tr("Build people"), value: String(buildPeople) },
          { label: tr("Growth people"), value: String(growthPeople) },
          { label: tr("Full markets"), value: names(atCeiling) },
        ],
        go: "team:teams",
      },
      ...easing.slice(0, 3).map((p) => ({
        id: `ease-build-${p.id}`,
        horizon: "now" as const,
        title: feedMsg("Low development priority on {{name}}", { name: p.name }),
        detail: feedMsg("Its market is full: teams with other work spend less time on it."),
        effect: feedMsg("Frees builder time from products that cannot acquire users"),
        go: "products",
        product: p.id,
        act: { t: "prodFocus", id: p.id, duty: "build", v: 0.5 } as Action,
      })),
    );

  // ── People ───────────────────────────────────────────────────────────────────────────────────────────────────────
  const slow = products.filter((p) => p.wait > 2);
  const posts = s.jobs.filter((j) => j.role === "support");
  if (supportRatio > SUPPORT_OVER && ((supportDemand > 0 && supportPeople > 0) || (posts.length > 0 && live.length > 0))) {
    const excess = Math.max(1, Math.round(supportPeople * (1 - 1 / supportRatio)));
    add(
      {
        id: "support-overcapacity",
        area: "people",
        severity: supportPeople >= 5 ? "warn" : "info",
        title:
          supportPeople > 0 && supportDemand > 0
            ? tr("Support capacity is {{v0}}× ticket demand", { v0: supportRatio.toFixed(1) })
            : tr("Open support posts without the tickets for them"),
        detail: tr("Support can answer {{v1}} tickets a day and {{v2}} come in. Some of these people could do other work.", {
          v1: supportCapacity.toFixed(0),
          v2: supportDemand.toFixed(0),
        }),
        evidence: [
          { label: tr("Support people"), value: String(supportPeople) },
          { label: tr("Could move"), value: String(excess) },
          { label: tr("Products with wait > 2d"), value: slow.length ? names(slow) : "—" },
        ],
        go: "team:teams",
      },
      ...(posts.length
        ? [
            {
              id: "close-support-posts",
              horizon: "now" as const,
              title: feedMsg("Cancel the open support posts ({{n}})", { n: supportSlots }),
              detail: feedMsg("There is already more support than tickets."),
              effect: feedMsg("Stops the support overhang from being hired"),
              go: "team:hiring",
              act: { t: "closeJobs", ids: posts.map((j) => j.id) } as Action,
            },
          ]
        : []),
      ...(supportPeople >= 3
        ? [
            {
              id: "rebalance-support",
              horizon: "now" as const,
              title: feedMsg("Move spare support people ({{n}}) to growth or new products", { n: excess }),
              detail: feedMsg("Keep enough of them where people wait over two days."),
              effect: feedMsg("Adds growth or product capacity with no hiring cost"),
              go: "team:teams",
            },
          ]
        : []),
    );
  } else if (supportDemand >= 5 && supportRatio < SUPPORT_SHORT)
    add(
      {
        id: "support-short",
        area: "people",
        severity: supportRatio < 0.5 ? "critical" : "warn",
        title: tr("Support answers only {{p}}% of the tickets", { p: Math.round(supportRatio * 100) }),
        detail: tr("{{v2}} tickets come in a day and there is time for {{v1}}. The queue grows, ratings fall and people leave.", {
          v1: supportCapacity.toFixed(0),
          v2: supportDemand.toFixed(0),
        }),
        evidence: [
          { label: tr("Support people"), value: String(supportPeople) },
          { label: tr("Agents needed"), value: String(Math.ceil(supportStaffingNeed)) },
          { label: tr("Products with wait > 2d"), value: slow.length ? names(slow) : "—" },
        ],
        go: "team:hiring",
      },
      {
        id: "add-support",
        horizon: "now",
        title: feedMsg("Hire for support, or give a team the support duty"),
        detail: feedMsg("The cheapest way to keep the users you already have."),
        effect: feedMsg("Fewer people leave over slow answers"),
        go: "team:hiring",
      },
    );
  // sales and marketing against the size of the company: only with something to sell, and room to sell it
  if (staff >= 10 && live.length && atCeiling.length < products.length && growthPeople < Math.max(2, staff * 0.1))
    add(
      {
        id: "thin-growth",
        area: "people",
        severity: "info",
        title: tr("Few people sell: {{g}} of {{n}}", { g: growthPeople, n: staff }),
        detail: tr(
          "Products with room to grow need someone to find their customers. {{p}}% of your MRR is enterprise deals that fade unless somebody renews them.",
          {
            p: Math.round((bonusMrr / Math.max(1, mrrNow)) * 100),
          },
        ),
        evidence: [
          { label: tr("Growth people"), value: String(growthPeople) },
          { label: tr("Support people"), value: String(supportPeople) },
        ],
        go: "team:hiring",
      },
      {
        id: "rebuild-growth",
        horizon: "next",
        title: feedMsg("Add sales and marketing people"),
        detail: feedMsg("Move people who have spare time first, then hire."),
        effect: feedMsg("Raises new-user acquisition and enterprise renewals"),
        go: "team:hiring",
      },
    );
  const oldPosts = s.jobs.filter((j) => s.day - j.posted > 180),
    hired12 = s.people.filter((p) => s.day - p.hired <= 365).length,
    exits12 = (s.exits ?? []).filter((e) => s.day - e.d <= 365).length;
  if (staleList.length || oldPosts.length >= 2)
    add(
      {
        id: "hiring-pipeline",
        area: "people",
        severity: oldPosts.length >= 2 ? "warn" : "info",
        title: tr("Old job posts are still open"),
        detail: tr(
          "{{old}} posts have been open for over six months and {{stale}} no longer fit this quarter's plan. In the last year: {{hired}} hires, {{leavers}} leavers.",
          {
            old: oldPosts.length,
            stale: staleList.length,
            hired: hired12,
            leavers: exits12,
          },
        ),
        evidence: [
          { label: tr("Open posts"), value: String(s.jobs.length) },
          { label: tr("Candidates waiting"), value: String(s.inbound.length) },
        ],
        go: "team:hiring",
      },
      ...(staleList.length
        ? [
            {
              id: "close-stale-jobs",
              horizon: "now" as const,
              title: feedMsg("Close the posts the plan doesn't need ({{n}})", { n: staleList.length }),
              detail: feedMsg(
                "These posts predate this quarter's plan or are no longer needed. Closing them removes outdated roles from the hiring pipeline without firing anyone.",
              ),
              effect: feedMsg("Removes stale roles from the hiring pipeline"),
              go: "team:hiring",
              act: { t: "closeStaleJobs" } as Action,
            },
          ]
        : []),
    );
  if (highRisk >= Math.max(2, Math.min(5, Math.ceil(staff * 0.15))))
    add(
      {
        id: "retention-risk",
        area: "people",
        severity: highRisk >= staff * 0.3 ? "critical" : "warn",
        title: tr("People close to leaving: {{n}} of {{of}}", { n: highRisk, of: staff }),
        detail: tr("Pay, promotions and morale are pushing them out. Replacing someone costs months of work and what they know."),
        evidence: care.items
          .filter((x) => x.risk >= 0.3)
          .sort((a, b) => b.risk - a.risk)
          .slice(0, 4)
          .map((x) => ({ label: x.p.name, value: `${Math.round(x.risk * 100)}%` })),
        go: "team:care",
      },
      {
        id: "fix-retention",
        horizon: "next",
        title: feedMsg("Talk to them first"),
        detail: feedMsg("Team → People care lists what each of them is missing."),
        effect: feedMsg("Protects team knowledge and avoids replacement costs"),
        go: "team:care",
      },
    );
  const hist = s.exec?.hist?.slice(0, 3) ?? [],
    histAvg = hist.length ? hist.reduce((a, h) => a + h.avg, 0) / hist.length : 1;
  if (hist.length >= 2 && histAvg < 0.55)
    add(
      {
        id: "execution",
        area: "people",
        severity: "info",
        title: tr("Quarterly plan scores are weak ({{v0}}%)", { v0: Math.round(histAvg * 100) }),
        detail: tr("Fewer goals, chosen for what holds the company back today, get finished more often than long shots."),
        evidence: hist.map((h) => ({ label: h.q, value: `${Math.round(h.avg * 100)}%` })),
        go: "company:lead",
      },
      {
        id: "reset-plan",
        horizon: "next",
        title: feedMsg("Pick two or three goals next quarter"),
        detail: feedMsg("Start with the problems marked critical here."),
        effect: feedMsg("Makes executive effort visible and measurable"),
        go: "company:lead",
      },
    );
  if (delegated.length >= 4 && (supportRatio > SUPPORT_OVER || buildPeople >= 20))
    add({
      id: "management-delegation",
      area: "people",
      severity: "info",
      title: tr("Automatic rules decide a lot here ({{n}})", { n: delegated.length }),
      detail: tr(
        "Hiring and team sizes follow the rules you delegated. If the mix of people looks wrong, check them before moving anyone by hand.",
      ),
      evidence: [{ label: tr("Delegated controls"), value: delegated.map((d) => tr(DELEG_LABEL[d] ?? d)).join(", ") }],
      go: "team:teams",
    });
  if (staff >= 25 && live.length && !chair.held)
    add({
      id: "no-cpo",
      area: "people",
      severity: "info",
      title: tr("No CPO owns the product portfolio"),
      detail: tr(
        "With this many people and products, someone should decide full-time what to build next. Until then these problems land on your desk.",
      ),
      evidence: [{ label: tr("Product seat"), value: tr("Empty") }],
      go: "company:lead",
    });

  // ── Services: client work, the outsourcing company, bought companies ─────────────────────────────────────────────
  if (clientPeople >= 3 && clientCost > 0 && clientRevenue < clientCost * 1.15 && clientRevenue < Math.max(1, operatingTTM) * 0.5)
    add(
      {
        id: "client-work-return",
        area: "services",
        severity: "warn",
        title: tr("Client work doesn't pay for its people"),
        detail: tr("{{n}} people brought in {{v0}} in a year and cost about {{v1}}. Short jobs leave gaps between them.", {
          n: clientPeople,
          v0: fmt$(Math.round(clientRevenue)),
          v1: fmt$(Math.round(clientCost)),
        }),
        evidence: [
          { label: tr("Client revenue (12m)"), value: fmt$(Math.round(clientRevenue)) },
          { label: tr("Direct cost (12m)"), value: fmt$(Math.round(clientCost)) },
        ],
        go: "work",
      },
      {
        id: "fix-client-work",
        horizon: "now",
        title: feedMsg("Found an outsourcing company with this team"),
        detail: feedMsg(
          "It can rent people to clients by the day for months at a time, which fills the gaps. Or move them to your products.",
        ),
        effect: feedMsg("Steady income instead of one job at a time"),
        go: "work:delivery",
      },
    );
  for (const x of s.subs ?? []) {
    if (!isOutsourcingSub(x)) {
      const adv = subsidiaryAdvice(s, x),
        trim = suggestedTrim(s, x);
      if ((x.margin < -0.02 || x.g < -0.05) && (adv.action === "sell" || adv.action === "trim"))
        add(
          {
            id: `subsidiary-${x.id}`,
            area: "services",
            severity: "warn",
            title: tr("{{name}} is losing money or shrinking", { name: x.name }),
            detail: tr("Revenue is {{rev}} a year, margin {{margin}}%, growth {{g}}.", {
              rev: fmt$(x.rev),
              margin: Math.round(x.margin * 100),
              g: `${x.g < 0 ? "−" : "+"}${Math.abs(Math.round(x.g * 100))}%`,
            }),
            evidence: [
              { label: tr("Sale price"), value: fmt$(adv.sellPrice) },
              { label: tr("Trim instead"), value: tr("{{n}} people, {{cost}} severance", { n: trim.n, cost: fmt$(trim.cost) }) },
            ],
            go: "company:subs",
          },
          {
            id: `subsidiary-${x.id}`,
            horizon: "now",
            title: feedMsg("Decide {{name}}: sell or trim", { name: x.name }),
            detail: feedMsg("The portfolio review suggests: {{action}}.", {
              action: adv.action === "sell" ? feedMsg("sell") : feedMsg("trim staff"),
            }),
            effect: feedMsg("Stops value erosion and refocuses management"),
            go: "company:subs",
          },
        );
      continue;
    }
    const st = outsourcingStats(s, x),
      cap = outsourcingCapacity(s, x),
      go = `sub?sub=${x.id}`,
      age = s.day - x.since,
      fits = (x.requests ?? []).filter((q) => candidatesFor(s, x, q).length);
    if (fits.length && x.auto === false)
      add(
        {
          id: `arm-requests-${x.id}`,
          area: "services",
          severity: "warn",
          title: tr("Clients are waiting for an answer from {{name}}", { name: x.name }),
          detail: tr("You have people who fit. Requests go to a competitor after three weeks."),
          evidence: fits.slice(0, 4).map((q) => ({
            label: q.client,
            value: tr("{{n}} people, {{v0}} a day each", { n: q.seats, v0: fmt$(q.rate) }),
          })),
          go,
        },
        {
          id: `arm-requests-${x.id}`,
          horizon: "now",
          title: feedMsg("Answer the requests"),
          detail: feedMsg("Sign them yourself, or let the company run its sales."),
          effect: feedMsg("Months of steady income"),
          go,
        },
      );
    if (age > 90 && cap.billable && (cap.utilization ?? 1) < UTIL_TARGET - 0.1 && cap.bench > 0)
      add(
        {
          id: `arm-bench-${x.id}`,
          area: "services",
          severity: (cap.utilization ?? 1) < 0.4 ? "critical" : "warn",
          title: tr("{{name}} bills only {{p}}% of its time", { name: x.name, p: Math.round((cap.utilization ?? 0) * 100) }),
          detail: tr(
            "Healthy services firms bill about 75%. People waiting for work cost {{v0}} a month: lower the price, sell more, or give them other work.",
            {
              v0: fmt$(Math.round(cap.benchCost)),
            },
          ),
          evidence: [
            { label: tr("On the bench"), value: `${cap.bench} / ${cap.billable}` },
            { label: tr("Profit/mo"), value: fmt$(Math.round(st.monthlyProfit)) },
          ],
          go,
        },
        {
          id: `arm-bench-${x.id}`,
          horizon: "now",
          title: feedMsg("Fill the bench at {{name}}", { name: x.name }),
          detail: feedMsg("A salesperson or a director in the company brings more requests; a lower price does too."),
          effect: feedMsg("Turns waiting time into revenue"),
          go,
        },
      );
    else if (age > 365 && st.monthlyProfit < 0)
      add({
        id: `arm-loss-${x.id}`,
        area: "services",
        severity: "warn",
        title: tr("{{name}} loses {{v0}} a month", { name: x.name, v0: fmt$(Math.round(-st.monthlyProfit)) }),
        detail: tr(
          "Its people are busy, so the price or the cost is wrong: charge more, or send people whose level matches what clients ask for.",
        ),
        evidence: [
          { label: tr("Revenue (12m)"), value: fmt$(Math.round(st.revenue)) },
          { label: tr("Cost/mo"), value: fmt$(Math.round(st.avgCost)) },
        ],
        go,
      });
    if (cap.billable >= 6 && !directorOf(s, x))
      add(
        {
          id: `arm-director-${x.id}`,
          area: "services",
          severity: "info",
          title: tr("Nobody runs {{name}}", { name: x.name }),
          detail: tr("A managing director spends half their time finding clients."),
          evidence: [{ label: tr("People"), value: String(st.heads) }],
          go,
        },
        {
          id: `arm-director-${x.id}`,
          horizon: "next",
          title: feedMsg("Name a managing director"),
          detail: feedMsg("Pick someone who leads and sells well."),
          effect: feedMsg("More requests from clients"),
          go,
        },
      );
    const top = outsourcingClients(s, x).rows[0];
    if (age > 365 && top && top.share > 0.5 && agreementsOf(x).length > 1)
      add({
        id: `arm-client-${x.id}`,
        area: "services",
        severity: "info",
        title: tr("{{name}} depends on one client", { name: x.name }),
        detail: tr("{{client}} pays {{p}}% of its revenue. If they leave, so does most of the income.", {
          client: top.name,
          p: Math.round(top.share * 100),
        }),
        evidence: [{ label: top.name, value: fmt$(Math.round(top.revenue)) }],
        go,
      });
  }
  const hOrder: Record<AdvisorHorizon, number> = { now: 0, next: 1, later: 2 };
  actions.sort((a, b) => hOrder[a.horizon] - hOrder[b.horizon]);
  const order: Record<AdvisorSeverity, number> = { critical: 0, warn: 1, info: 2, good: 3 };
  findings.sort((a, b) => order[a.severity] - order[b.severity]);
  const owners = Object.fromEntries(
    ADVISOR_AREAS.map((a) => {
      const h = seatHolder(s, AREA_SEAT[a]);
      return [a, h.who && !h.you ? h.who : null];
    }),
  ) as Record<AdvisorArea, Person | null>;
  return { day: s.day, year: dateOf(s).getFullYear(), chair, owners, metrics, products, categories: categoryRows, findings, actions };
}

/** [#351] The seat that carries out an advisor step: the one that owns the area, else the CPO who chairs the review. */
export function advisorSeat(s: GameState, id: string): string {
  const area: AdvisorArea = /^(chase|stop|earn|deploy)/.test(id)
      ? "money"
      : /^(fix-bugs|pay-debt|ease-build|watch|secure|pause)/.test(id)
        ? "tech"
        : /^(close|rebalance|add-support|rebuild|fix-retention)/.test(id)
          ? "people"
          : /^(subsidiary|arm|fix-client)/.test(id)
            ? "services"
            : "products",
    h = seatHolder(s, AREA_SEAT[area]);
  return h.who && !h.you ? AREA_SEAT[area] : "product";
}

/** Turn the advisor's priority actions into steps for a quarterly goal. */
function advisorPlanFields(r: AdvisorReport, skip?: (finding: string) => boolean): Omit<Okr, "id" | "who" | "seat"> | null {
  const urgent = new Set(r.findings.filter((f) => f.severity === "critical").map((f) => f.id)), // [#352] a critical problem can't wait
    acts = r.actions.filter((a) => (a.horizon === "now" || urgent.has(a.solves)) && !skip?.(a.solves)).slice(0, 6); // a quarter fits a handful of fixes
  if (!acts.length) return null;
  const steps: Step[] = acts.map((a) => {
    const [screen, tab] = a.go?.split(":") ?? [];
    const st: Step = {
      id: a.id,
      l: a.title,
      why: feedMsg("{{detail}} Effect: {{effect}}", { detail: a.detail, effect: a.effect }),
      key: `advisor:${a.id}`,
    };
    if (a.act) st.act = a.act;
    else if (screen) st.go = [screen, tab ? { [screen]: tab } : undefined];
    return st;
  });
  return {
    title: feedMsg("Fix what the company advisor found"),
    why: feedMsg("The most urgent problems across money, products, technology, people and services."),
    kind: "advisor",
    base: 0,
    target: steps.length,
    dir: 1,
    steps,
  };
}
/** [#352] What no chief's own goal answers, as one goal for the quarterly meeting. */
export function advisorProposal(r: AdvisorReport, goals: Okr[]): Omit<Okr, "id" | "who" | "seat"> | null {
  return advisorPlanFields(r, (id) => goals.some((o) => goalSolves(o, id, r)));
}
/** Fresh steps for an advisor goal (stable step keys match advisor action ids). */
export function advisorSteps(s: GameState, others: Okr[] = []): Step[] {
  const r = advisorReport(s);
  return advisorPlanFields(r, (id) => others.some((o) => o.kind !== "advisor" && goalSolves(o, id, r)))?.steps ?? [];
}
/** The advisor's plan as an owned goal: CPO when appointed, otherwise the founder/CEO. */
export function advisorPlanOkr(s: GameState, id?: string, start?: number): Okr | null {
  const fields = advisorPlanFields(advisorReport(s));
  if (!fields) return null;
  const cpo = seatHolder(s, "product"),
    cpoHeld = cpo.who && !cpo.you ? cpo.who : null,
    who = cpoHeld ?? s.people.find((p) => p.founder);
  if (!who) return null;
  return {
    ...fields,
    id: id ?? `adv${s.day}`,
    who: who.id,
    seat: cpoHeld ? "Chief Product Officer" : "CEO",
    ...(start != null ? { start } : {}),
  };
}
/** Put the advisor review into the current quarter's goals (idempotent). If the plan is full, a headcount goal is
 * replaced first, else the last picked goal. */
export function adoptAdvisorGoal(s: GameState): string {
  if (!hasExecTeam(s)) return tr("Hire a C-level or take a seat first: quarterly goals need an executive team.");
  const fresh = advisorPlanOkr(s);
  if (!fresh) return tr("The advisor has no priority actions for this quarter.");
  const e = (s.exec ??= { q: "", day: s.day, props: [], picked: [], held: false, hist: [] });
  if (!e.props.length && !e.held) {
    const d = dateOf(s);
    e.q = `${d.getFullYear()} Q${Math.floor(d.getMonth() / 3) + 1}`;
    e.day = s.day;
  }
  const existing = e.props.find((o) => o.kind === "advisor" && o.end == null);
  let goal = fresh;
  if (existing) {
    // [#351] what you already solved stays in the goal, ticked, even though the advisor no longer lists it
    const done = (existing.steps ?? []).filter((st) => stepDone(s, st)).map((st) => ({ ...st, done: true })),
      keys = new Set(done.map((st) => st.key)),
      steps = [...done, ...(fresh.steps ?? []).filter((st) => !keys.has(st.key))];
    goal = { ...fresh, id: existing.id, start: existing.start, steps, target: steps.length };
    Object.assign(existing, goal);
  } else {
    if (e.props.some((o) => o.id === goal.id)) goal.id = `${goal.id}-${e.props.length}`;
    if (e.held) goal.start = s.day;
    e.props.unshift(goal);
  }
  if (!e.held)
    return existing ? tr("Advisor plan refreshed for this quarter's meeting.") : tr("Advisor plan added to this quarter's meeting.");
  let replaced = "";
  if (!e.picked.includes(goal.id)) {
    if (e.picked.length >= EXEC_PICK_MAX) {
      const picked = e.props.filter((o) => e.picked.includes(o.id) && o.end == null && o.kind !== "advisor");
      const drop = picked.find((o) => o.kind === "heads") ?? picked[picked.length - 1];
      if (drop) {
        replaced = say(drop.title);
        e.picked = e.picked.filter((id) => id !== drop.id);
        e.props = e.props.filter((o) => o !== drop);
      }
    }
    e.picked.push(goal.id);
  }
  return replaced
    ? tr('Advisor plan added to this quarter\'s goals (replaced "{{title}}").', { title: replaced })
    : existing
      ? tr("Advisor plan refreshed in this quarter's goals.")
      : tr("Advisor plan added to this quarter's goals.");
}
