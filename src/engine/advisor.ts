// [#335] Deterministic company advisor: reads the same GameState as the simulation and produces a prioritized
// diagnosis (portfolio ceilings, one-off roll-off, allocation, pricing, hiring, retention, subsidiaries).
// Pure engine code: no UI, no network, no model; every number comes from the existing cited models.
import type { GameState, Product } from "./types";
import { dateOf, fmt$ } from "./core";
import { tr } from "../i18n/core";
import { CATS } from "./data/categories";
import { INDUSTRY, type IndustryId } from "./data/industries";
import { bestAdRate, hypeFactor, priceEffect, productMarket, refPrice, ticketRate } from "./products";
import { shares } from "./rivals";
import { burn, employerSS, payroll } from "./ledger";
import { operatingRevenue, ranking, stageMetrics, stageOf, myRevenue, STAGES } from "./ranking";
import { peopleCare } from "./hr";
import { subsidiaryAdvice, suggestedTrim } from "./subsidiaryReview";
import { EXEC_PICK_MAX, hasExecTeam, seatHolder, staleJobs, type Okr, type Step } from "./exec";
import { supportLoad } from "./leadership";
import type { Action } from "./actions";

export type AdvisorSeverity = "critical" | "warn" | "info" | "good";
export interface AdvisorEvidence {
  label: string;
  value: string;
}
export interface AdvisorFinding {
  id: string;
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
  horizon: AdvisorHorizon;
  title: string;
  detail: string;
  effect: string;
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
    clientTeams = s.teams.filter((t) => t.focus === "clients" || t.duties?.includes("clients")),
    clientPeople = new Set(clientTeams.flatMap((t) => t.members)).size;
  const clientRevenue = last12.reduce(
      (a, m) => a + Object.entries(m.books?.rev ?? {}).reduce((b, [k, v]) => b + (k.startsWith("Client work|") ? v : 0), 0),
      0,
    ),
    clientCost =
      clientTeams.reduce(
        (a, t) =>
          a +
          t.members.reduce((b, id) => {
            const p = s.people.find((x) => x.id === id);
            return b + (p ? p.salary * (1 + employerSS(s, p)) : 0);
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
    heads: s.people.length + (s.subs ?? []).reduce((a, x) => a + x.heads, 0),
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
    clientCost,
    highRisk,
    delegated,
    supportSlots,
    supportRoleShare,
    supportStaffingNeed,
    stalePosts: staleList.length,
  };
  const findings: AdvisorFinding[] = [];
  const add = (f: AdvisorFinding) => findings.push(f);
  const totalMrr = Math.max(1, mrrNow);

  // 1. One-off asset sales inflate reported trailing revenue.
  if (oneOffTTM > Math.max(500_000, reportedTTM * 0.05)) {
    const organic = reportedTTM - oneOffTTM;
    add({
      id: "one-off-cliff",
      severity: "critical",
      title: tr("Reported revenue includes {{v0}} of one-off asset sales", { v0: fmt$(oneOffTTM) }),
      detail: tr(
        "Trailing revenue is {{v1}}, but {{v2}} is organic operations. As those sales roll out of the 12-month window, reported revenue and valuation drop unless organic revenue grows.",
        { v1: fmt$(reportedTTM), v2: fmt$(organic) },
      ),
      evidence: [
        { label: tr("Reported TTM"), value: fmt$(reportedTTM) },
        { label: tr("Operating TTM"), value: fmt$(operatingTTM) },
        { label: tr("One-off asset sales"), value: fmt$(oneOffTTM) },
      ],
      go: "finance",
    });
  }
  // 2. Organic revenue trend.
  if (organicPrev6 > 0 && organicGrowth6 < 0.05) {
    add({
      id: "organic-stall",
      severity: organicGrowth6 < -0.02 ? "critical" : "warn",
      title: tr("Organic revenue is flat or falling"),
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
      go: "products",
    });
  }
  // 3. Products above their market ceiling: organic acquisition is zero there.
  const atCeiling = products.filter((p) => p.atCeiling),
    ceilingMrr = atCeiling.reduce((a, p) => a + p.mrr, 0),
    ceilingShare = ceilingMrr / totalMrr;
  if (atCeiling.length >= 2 && ceilingShare >= 0.2) {
    add({
      id: "portfolio-ceiling",
      severity: ceilingShare >= 0.5 ? "critical" : "warn",
      title: tr("{{n}} products are above their demand ceiling ({{p}}% of MRR)", {
        n: atCeiling.length,
        p: Math.round(ceilingShare * 100),
      }),
      detail: tr(
        "Unless users are below the share-based market ceiling, Bass adoption adds no new users. These products can only shrink or be revived with more share, a wider market/industry, pricing changes or new products.",
      ),
      evidence: [
        { label: tr("Products at ceiling"), value: `${atCeiling.length} / ${products.length}` },
        { label: tr("MRR at ceiling"), value: fmt$(ceilingMrr) },
        {
          label: tr("Top affected"),
          value: atCeiling
            .slice(0, 4)
            .map((p) => p.name)
            .join(", "),
        },
      ],
      go: "products",
    });
  }
  // 4. Industry-restricted products.
  const locked = products.filter((p) => p.industry);
  if (locked.length) {
    const lockedMrr = locked.reduce((a, p) => a + p.mrr, 0);
    add({
      id: "industry-locks",
      severity: "warn",
      title: tr("{{n}} products are limited to one industry ({{v0}} of MRR)", {
        n: locked.length,
        v0: fmt$(lockedMrr),
      }),
      detail: tr(
        "The industry multiplies both the market size and the price customers pay. Broadening to Every industry increases the addressable market but lowers the market reference price; test it product by product and reprice, especially where enterprise deals dominate.",
      ),
      evidence: locked.map((p) => ({
        label: p.name,
        value: `${INDUSTRY[p.industry!]?.l ?? p.industry} · ${Math.round((INDUSTRY[p.industry!]?.share ?? 0) * 1000) / 10}% of buyers · broad ceiling ~${Math.round(p.ceiling / Math.max(0.001, INDUSTRY[p.industry!]?.share ?? 1)).toLocaleString()}`,
      })),
      go: "products",
    });
  }
  // 5. No marketing on material products.
  const noMkt = products.filter((p) => p.marketing <= 0.001 && p.mrr >= 1000),
    noMktMrr = noMkt.reduce((a, p) => a + p.mrr, 0);
  if (noMkt.length && noMktMrr / totalMrr >= 0.05) {
    add({
      id: "no-marketing",
      severity: "warn",
      title: tr("{{n}} products worth {{v0}}/month have no marketing", { n: noMkt.length, v0: fmt$(noMktMrr) }),
      detail: tr(
        "Marketing raises new-user arrivals (adstock curve). Reassign growth time or teams from overstaffed support/build before buying more capacity.",
      ),
      evidence: noMkt.slice(0, 6).map((p) => ({ label: p.name, value: `${fmt$(p.mrr)}/mo · mkt 0` })),
      go: "team",
    });
  }
  // 6. Support overcapacity.
  if (supportRatio > 1.5 && supportDemand > 0) {
    add({
      id: "support-overcapacity",
      severity: "warn",
      title: tr("Support capacity is {{v0}}× ticket demand", { v0: supportRatio.toFixed(1) }),
      detail: tr(
        "Effective support answers {{v1}} tickets/day against {{v2}} coming in. Only products with waits over 2 days need more; move excess support people to sales, marketing or new products.",
        {
          v1: supportCapacity.toFixed(0),
          v2: supportDemand.toFixed(0),
        },
      ),
      evidence: [
        { label: tr("Support people"), value: String(supportPeople) },
        { label: tr("Tickets/day"), value: supportDemand.toFixed(0) },
        { label: tr("Capacity/day"), value: supportCapacity.toFixed(0) },
        {
          label: tr("Products with wait > 2d"),
          value:
            products
              .filter((p) => p.wait > 2)
              .map((p) => p.name)
              .join(", ") || "—",
        },
      ],
      go: "team",
    });
  }
  // 7. Feature work is not the bottleneck.
  const avgRating = products.length ? products.reduce((a, p) => a + p.rating, 0) / products.length : 0;
  if (buildPeople >= 20 && atCeiling.length >= 3 && avgRating >= 4.3) {
    add({
      id: "build-overcapacity",
      severity: "warn",
      title: tr("{{n}} builders are improving products that are already at the market ceiling", { n: buildPeople }),
      detail: tr(
        "Average rating is {{v0}} and {{v1}} products have no acquisition because users are above their ceiling. Pause feature work on at-ceiling products and move builders to new products, sales or capacity that opens new markets.",
        { v0: avgRating.toFixed(2), v1: atCeiling.length },
      ),
      evidence: [
        { label: tr("Build people"), value: String(buildPeople) },
        { label: tr("Growth people"), value: String(growthPeople) },
        { label: tr("Average rating"), value: avgRating.toFixed(2) },
      ],
      go: "team",
    });
  }
  // 8. Client work economics.
  if (clientPeople >= 3 && clientCost > 0 && clientRevenue < clientCost * 1.15 && clientRevenue < operatingTTM * 0.1) {
    add({
      id: "client-work-return",
      severity: "warn",
      title: tr("Client work uses {{n}} people for {{v0}} a year", { n: clientPeople, v0: fmt$(clientRevenue) }),
      detail: tr(
        "Client work revenue over the last 12 months is {{v0}} against roughly {{v1}} of direct salary and employer cost. Consider spinning the team into an outsourcing subsidiary or redeploying people to product growth.",
        { v0: fmt$(clientRevenue), v1: fmt$(clientCost) },
      ),
      evidence: [
        { label: tr("Client revenue (12m)"), value: fmt$(clientRevenue) },
        { label: tr("Direct cost (12m)"), value: fmt$(clientCost) },
        { label: tr("Client people"), value: String(clientPeople) },
      ],
      go: "work",
    });
  }
  // 9. No new product in development.
  const dev = s.products.filter((p) => p.stage !== "live").length;
  if (products.length >= 6 && dev === 0) {
    add({
      id: "no-new-product",
      severity: "warn",
      title: tr("No new product is in development"),
      detail: tr(
        "All {{n}} products are live, and {{c}} products are already at their ceiling. Without a new S-curve, new categories or acquisitions, the portfolio can only trade share.",
        { n: products.length, c: atCeiling.length },
      ),
      evidence: [
        { label: tr("Live products"), value: String(products.length) },
        { label: tr("In development"), value: "0" },
        { label: tr("Growth people"), value: String(growthPeople) },
      ],
      go: "products",
    });
  }
  // 10. Growth engines worth protecting.
  const engines = products.filter((p) => p.growthYoy != null && p.growthYoy >= 0.15 && p.mrr >= 1000);
  if (engines.length) {
    add({
      id: "growth-engines",
      severity: "good",
      title: tr("{{n}} products are still growing", { n: engines.length }),
      detail: tr(
        "These are your current growth engines. Give them marketing and sales people first; they have momentum and can pay back faster than a new bet alone.",
      ),
      evidence: engines
        .slice(0, 6)
        .map((p) => ({ label: p.name, value: `${fmt$(p.mrr)}/mo · ${Math.round(p.growthYoy! * 100)}% YoY MRR` })),
      go: "products",
    });
  }
  // 11. Loss-making / shrinking acquired subsidiaries.
  for (const x of s.subs ?? []) {
    if (x.kind === "outsourcing") continue;
    const adv = subsidiaryAdvice(s, x),
      trim = suggestedTrim(s, x);
    if ((x.margin < -0.02 || x.g < -0.05) && (adv.action === "sell" || adv.action === "trim")) {
      add({
        id: `subsidiary-${x.id}`,
        severity: "warn",
        title: tr("{{name}} is losing money or shrinking", { name: x.name }),
        detail: tr(
          "Revenue is {{rev}} a year, margin {{margin}}%, growth {{g}}. The portfolio review suggests {{action}}: sell for about {{sell}} or trim {{trim}} people (about {{cost}} severance).",
          {
            rev: fmt$(x.rev),
            margin: Math.round(x.margin * 100),
            g: `${x.g < 0 ? "−" : "+"}${Math.abs(Math.round(x.g * 100))}%`,
            action: adv.action === "sell" ? tr("sell") : tr("trim staff"),
            sell: fmt$(adv.sellPrice),
            trim: trim.n,
            cost: fmt$(trim.cost),
          },
        ),
        evidence: [
          { label: tr("Value now"), value: fmt$(Math.round(adv.worth)) },
          { label: tr("Sale price"), value: fmt$(adv.sellPrice) },
        ],
        go: "company:subs",
      });
    }
  }
  // 12. Hiring pipeline.
  const stale = s.jobs.filter((j) => s.day - j.posted > 180),
    supportJobs = s.jobs.filter((j) => j.role === "support").length,
    hired12 = s.people.filter((p) => s.day - p.hired <= 365).length,
    exits12 = (s.exits ?? []).filter((e) => s.day - e.d <= 365).length;
  if (s.jobs.length && (stale.length >= 2 || (s.jobs.length >= 5 && supportJobs / s.jobs.length >= 0.5))) {
    add({
      id: "hiring-pipeline",
      severity: "warn",
      title: tr("Hiring is concentrated in old support posts"),
      detail: tr(
        "{{jobs}} open posts, {{old}} older than 180 days; {{support}} are support. Last 12 months: {{hired}} hires and {{leavers}} leavers. Refresh the pipeline and post for sales, marketing and new-product roles; check held hires (manager, desk or budget).",
        {
          jobs: s.jobs.length,
          old: stale.length,
          support: supportJobs,
          hired: hired12,
          leavers: exits12,
        },
      ),
      evidence: [
        { label: tr("Open posts"), value: String(s.jobs.length) },
        { label: tr("Over 180 days"), value: String(stale.length) },
        { label: tr("Candidates waiting"), value: String(s.inbound.length) },
      ],
      go: "team:hiring",
    });
  }
  // 13. Retention risk.
  if (highRisk >= 5) {
    add({
      id: "retention-risk",
      severity: "warn",
      title: tr("{{n}} people have high flight risk", { n: highRisk }),
      detail: tr(
        "Promotions, pay, acquired-company friction and morale are driving attrition risk. Fix the top risks before they cost key people.",
      ),
      evidence: [{ label: tr("People high risk"), value: `${highRisk} / ${s.people.filter((p) => !p.founder).length}` }],
      go: "team:care",
    });
  }
  // 14. Plan execution.
  const hist = s.exec?.hist?.slice(0, 3) ?? [];
  if (hist.length >= 2) {
    const avg = hist.reduce((a, h) => a + h.avg, 0) / hist.length;
    if (avg < 0.55)
      add({
        id: "execution",
        severity: "info",
        title: tr("Quarterly plan scores are weak ({{v0}}%)", { v0: Math.round(avg * 100) }),
        detail: tr(
          "Recent plan scores: {{list}}. Pick fewer goals tied directly to the binding constraints (portfolio ceilings, sales/marketing coverage, new products) instead of long-shot targets.",
          { list: hist.map((h) => `${h.q}: ${Math.round(h.avg * 100)}%`).join(", ") },
        ),
        evidence: hist.map((h) => ({ label: h.q, value: `${Math.round(h.avg * 100)}%` })),
        go: "company:lead",
      });
  }
  // 15. Idle cash.
  const burnNow = Math.max(1, burn(s)),
    monthsCash = s.cash / burnNow;
  if (s.cash > 5_000_000 && monthsCash > 12) {
    add({
      id: "cash-not-constraint",
      severity: "info",
      title: tr("Cash is not the constraint: {{v0}}, about {{v1}} months of burn", {
        v0: fmt$(s.cash),
        v1: Math.round(monthsCash),
      }),
      detail: tr("Put idle cash to work in new products, sales and marketing or acquisitions; keep a sensible reserve."),
      evidence: [
        { label: tr("Cash"), value: fmt$(s.cash) },
        { label: tr("Monthly burn"), value: fmt$(burnNow) },
        { label: tr("Monthly payroll"), value: fmt$(payroll(s)) },
      ],
      go: "finance",
    });
  }
  // 16. Ad rate check.
  const badAds = products.filter((p) => {
    const rp = s.products.find((x) => x.id === p.id);
    return rp && rp.model === "ads" && Math.abs(rp.price - bestAdRate(rp)) > 0.02 && rp.users > 1000;
  });
  for (const p of badAds) {
    const rp = s.products.find((x) => x.id === p.id)!;
    add({
      id: `ad-rate-${p.id}`,
      severity: "info",
      title: tr("{{name}}'s ad rate is not at the long-run optimum", { name: p.name }),
      detail: tr("Current €{{v0}}/user vs long-run optimum €{{v1}}/user. The product page has a one-click Set button.", {
        v0: rp.price.toFixed(2),
        v1: bestAdRate(rp).toFixed(2),
      }),
      evidence: [{ label: p.name, value: `€${rp.price.toFixed(2)} → €${bestAdRate(rp).toFixed(2)}` }],
      go: "products",
    });
  }
  // 17. Delegated management rules: explain who caused the misallocation.
  if (delegated.length >= 4 && (supportRatio > 1.5 || buildPeople >= 20)) {
    add({
      id: "management-delegation",
      severity: "warn",
      title: tr("{{n}} people decisions run on delegated automatic rules", { n: delegated.length }),
      detail: tr(
        "Delegated: {{list}}. Advisor guardrails now keep those rules honest: support requests compare square-root staffing (40 tickets per effective support agent-day) with real effective support capacity, builders are not requested for products at their market ceiling with a rating of 4.3 or more, and headcount plans past 50 people only hire for the work that asks instead of filling gaps with the current mix (support is {{support}}% of staff). This save still has {{slots}} open support slots ({{stale}} stale posts) and {{ratio}}× ticket capacity against demand.",
        {
          list: delegated.map((d) => tr(DELEG_LABEL[d] ?? d)).join(", "),
          support: Math.round(supportRoleShare * 100),
          ratio: supportRatio.toFixed(1),
          slots: supportSlots,
          stale: staleList.length,
        },
      ),
      evidence: [
        { label: tr("Delegated controls"), value: delegated.map((d) => tr(DELEG_LABEL[d] ?? d)).join(", ") },
        { label: tr("Open support slots"), value: String(supportSlots) },
        { label: tr("Square-root staffing needs"), value: tr("{{n}} effective agents", { n: Math.ceil(supportStaffingNeed) }) },
        { label: tr("Stale job posts"), value: String(staleList.length) },
      ],
      go: "team:teams",
    });
  }
  if (s.people.filter((p) => !p.founder).length >= 25 && !chair.held) {
    add({
      id: "no-cpo",
      severity: "info",
      title: tr("No CPO owns the product portfolio"),
      detail: tr(
        "The CPO seat is empty, so portfolio ceilings, build allocation and the new-product pipeline have no executive owner. Hire or appoint a CPO in Company → Leadership; the CPO can chair this advisor review and turn product bottlenecks into goals.",
      ),
      evidence: [
        { label: tr("Product seat"), value: tr("Empty") },
        { label: tr("Advisor chair"), value: tr("Founder (acting)") },
      ],
      go: "company:lead",
    });
  }
  // 18. Action plan: concrete, prioritized steps with safe one-click actions where available.
  const actions: AdvisorAction[] = [];
  const addAction = (a: AdvisorAction) => {
    if (!actions.some((x) => x.id === a.id)) actions.push(a);
  };
  if (oneOffTTM > Math.max(500_000, reportedTTM * 0.05))
    addAction({
      id: "track-operating-revenue",
      horizon: "now",
      title: tr("Manage to operating revenue, not reported TTM"),
      detail: tr(
        "Reported TTM includes {{one}} of one-off asset sales; operating TTM is {{op}}. Judge plans, investment and rank against operating revenue.",
        { one: fmt$(oneOffTTM), op: fmt$(operatingTTM) },
      ),
      effect: tr("Avoids decisions based on revenue that will disappear"),
      go: "finance",
    });
  if (staleList.length > 0)
    addAction({
      id: "close-stale-jobs",
      horizon: "now",
      title: tr("Close {{n}} stale job posts", { n: staleList.length }),
      detail: tr(
        "These posts predate this quarter's plan or are no longer needed. Closing them removes outdated roles from the hiring pipeline without firing anyone.",
      ),
      effect: tr("Removes stale roles from the hiring pipeline"),
      go: "team:hiring",
      act: { t: "closeStaleJobs" },
    });
  const supportPosts = s.jobs.filter((j) => j.role === "support"),
    supportPostSlots = supportPosts.reduce((a, j) => a + (j.count ?? 1), 0);
  if (supportRatio > 1.5 && supportPosts.length)
    addAction({
      id: "close-support-posts",
      horizon: "now",
      title: tr("Cancel {{n}} open support posts ({{slots}} slots)", { n: supportPosts.length, slots: supportPostSlots }),
      detail: tr(
        "Support already has {{ratio}}× the ticket capacity it needs; filling these posts would lock in the overhang. Close them, then reallocate existing support people before posting selectively.",
        { ratio: supportRatio.toFixed(1) },
      ),
      effect: tr("Stops the support overhang from being hired"),
      go: "team:hiring",
      act: { t: "closeJobs", ids: supportPosts.map((j) => j.id) },
    });
  for (const p of products.filter((x) => x.industry && x.mrr > 0)) {
    const raw = s.products.find((x) => x.id === p.id)!,
      ind = INDUSTRY[p.industry!],
      value = p.model === "ads" ? 1 : (ind?.value ?? 1),
      newRef = p.model === "ads" ? refPrice(raw) : refPrice(raw) / Math.max(0.01, value),
      oldRef = refPrice(raw),
      share = ind?.share ?? 0.01;
    if (newRef >= oldRef * 0.95)
      addAction({
        id: `industry-${p.id}`,
        horizon: "now",
        title: tr("Switch {{name}} to Every industry", { name: p.name }),
        detail: tr(
          "It is limited to {{ind}} ({{share}}% of buyers, {{value}}× spending). The broad market's expected price is {{price}}; recheck the price after switching.",
          {
            ind: tr(ind?.l ?? p.industry ?? ""),
            share: (share * 100).toFixed(1),
            value: value.toFixed(2),
            price: fmt$(newRef),
          },
        ),
        effect: tr("Opens the full category (~{{x}}× addressable spending)", { x: (1 / Math.max(0.001, share * value)).toFixed(0) }),
        go: "products",
        product: p.id,
        act: { t: "industry", id: p.id, industry: "" },
      });
    else
      addAction({
        id: `keep-niche-${p.id}`,
        horizon: "next",
        title: tr("Keep {{name}} as a high-value niche for now", { name: p.name }),
        detail: tr(
          "{{ind}} pays {{value}}× the reference price; switching lowers the expected price to {{price}} and can cut revenue while enterprise deals dominate. Plan a broad-market successor instead.",
          { ind: tr(ind?.l ?? p.industry ?? ""), value: value.toFixed(2), price: fmt$(newRef) },
        ),
        effect: tr("Protects current high-price enterprise revenue"),
        go: "products",
        product: p.id,
      });
  }
  if (noMkt.length)
    addAction({
      id: "assign-marketing",
      horizon: "now",
      title: tr("Assign marketing to {{n}} products", { n: noMkt.length }),
      detail: tr(
        "{{names}} have zero current marketing and carry {{mrr}}/month. Move growth time or a growth team there before hiring more people.",
        { names: noMkt.map((p) => p.name).join(", "), mrr: fmt$(noMktMrr) },
      ),
      effect: tr("Unblocks new-user acquisition on {{p}}% of MRR", { p: Math.round((noMktMrr / totalMrr) * 100) }),
      go: "team:teams",
    });
  if (supportRatio > 1.5 && supportDemand > 0) {
    const excess = Math.max(1, Math.round(supportPeople * (1 - 1 / supportRatio)));
    addAction({
      id: "rebalance-support",
      horizon: "now",
      title: tr("Move up to {{n}} support people to growth or new products", { n: excess }),
      detail: tr(
        "Effective support answers {{cap}} tickets/day against {{demand}} coming in ({{ratio}}× demand). Keep cover for waits over 2 days, then move excess people to sales/marketing or new-product squads.",
        { cap: supportCapacity.toFixed(0), demand: supportDemand.toFixed(0), ratio: supportRatio.toFixed(1) },
      ),
      effect: tr("Adds growth or product capacity with no hiring cost"),
      go: "team:teams",
    });
  }
  if (buildPeople >= 20 && atCeiling.length >= 3)
    addAction({
      id: "pause-feature-work",
      horizon: "now",
      title: tr("Pause feature work on products at their ceiling"),
      detail: tr(
        "{{n}} products are above their share-based ceiling ({{mrr}}/month, {{p}}% of MRR); average rating is already {{rating}}. Move builders to new products, sales or a broader market play.",
        {
          n: atCeiling.length,
          mrr: fmt$(ceilingMrr),
          p: Math.round(ceilingShare * 100),
          rating: avgRating.toFixed(2),
        },
      ),
      effect: tr("Frees builder time from products that cannot acquire users"),
      go: "team:teams",
    });
  if (clientPeople >= 3 && clientCost > 0 && clientRevenue < clientCost * 1.15 && clientRevenue < operatingTTM * 0.1)
    addAction({
      id: "fix-client-work",
      horizon: "now",
      title: tr("Spin out or redeploy the client-work team"),
      detail: tr(
        "{{n}} people generate {{rev}}/year against {{cost}} of direct salary and employer cost. Open the Outsourcing workspace to spin the team into its own subsidiary, or move people to product growth.",
        { n: clientPeople, rev: fmt$(clientRevenue), cost: fmt$(clientCost) },
      ),
      effect: tr("Stops a loss-making distraction or gives it a standalone P&L"),
      go: "work:delivery",
    });
  for (const x of s.subs ?? []) {
    if (x.kind === "outsourcing") continue;
    const adv = subsidiaryAdvice(s, x),
      trim = suggestedTrim(s, x);
    if ((x.margin < -0.02 || x.g < -0.05) && (adv.action === "sell" || adv.action === "trim"))
      addAction({
        id: `subsidiary-${x.id}`,
        horizon: "now",
        title: tr("Decide {{name}}: sell or trim", { name: x.name }),
        detail: tr(
          "Sell for about {{sell}}, or trim {{trim}} people ({{cost}} severance) to restore margin. The portfolio review suggests {{action}}.",
          {
            sell: fmt$(adv.sellPrice),
            trim: trim.n,
            cost: fmt$(trim.cost),
            action: adv.action === "sell" ? tr("sell") : tr("trim staff"),
          },
        ),
        effect: tr("Stops value erosion and refocuses management"),
        go: "company:subs",
      });
  }
  for (const p of badAds) {
    const rp = s.products.find((x) => x.id === p.id)!;
    addAction({
      id: `ad-rate-${p.id}`,
      horizon: "now",
      title: tr("Set {{name}} ad rate to €{{price}}", { name: p.name, price: bestAdRate(rp).toFixed(2) }),
      detail: tr("Current €{{v0}}/user vs the long-run optimum €{{v1}}/user. This is the one-click Set on the product page.", {
        v0: rp.price.toFixed(2),
        v1: bestAdRate(rp).toFixed(2),
      }),
      effect: tr("More ad revenue over each user's lifetime"),
      go: "products",
      product: p.id,
      act: { t: "price", id: p.id, price: bestAdRate(rp) },
    });
  }
  if (products.length >= 6 && dev === 0) {
    const openCats = categoryRows
      .filter((c) => c.headroom > 0)
      .sort((a, b) => b.headroom - a.headroom)
      .slice(0, 4)
      .map((c) => tr(c.label));
    addAction({
      id: "fund-new-products",
      horizon: "next",
      title: tr("Start 2–3 new products in categories with headroom"),
      detail: tr(
        "No product is in development and {{n}} are at their ceiling. Headroom remains in {{cats}}. Fund a small discovery/builder squad and launch before the cash cows decline further.",
        { n: atCeiling.length, cats: openCats.join(", ") },
      ),
      effect: tr("Creates new S-curves outside saturated products"),
      go: "products",
    });
  }
  if (growthPeople < Math.max(10, supportPeople * 0.6))
    addAction({
      id: "rebuild-growth",
      horizon: "next",
      title: tr("Rebuild sales and marketing capacity"),
      detail: tr(
        "Growth has {{g}} people vs {{s}} in support; {{p}}% of MRR is enterprise deals that decay and need selling. Add sales/marketers from the rebalanced pool and give big growth teams managers.",
        { g: growthPeople, s: supportPeople, p: Math.round((bonusMrr / Math.max(1, mrrNow)) * 100) },
      ),
      effect: tr("Raises new-user acquisition and enterprise renewals"),
      go: "team:hiring",
    });
  if (s.jobs.length || s.inbound.length)
    addAction({
      id: "refresh-hiring",
      horizon: "next",
      title: tr("Refresh roles and unblock held hires"),
      detail: tr(
        "There are {{jobs}} open posts and {{inbound}} inbound candidates. Post for sales, marketing and new-product roles; check held hires for manager, free desk or salary budget.",
        { jobs: s.jobs.length, inbound: s.inbound.length },
      ),
      effect: tr("Turns the headcount budget into the roles growth needs"),
      go: "team:hiring",
    });
  if (highRisk >= 5)
    addAction({
      id: "fix-retention",
      horizon: "next",
      title: tr("Fix the top {{n}} retention risks", { n: highRisk }),
      detail: tr("Review promotions, pay and acquired-company friction in Team → People care before key people leave."),
      effect: tr("Protects team knowledge and avoids replacement costs"),
      go: "team:care",
    });
  if (hist.length >= 2 && hist.reduce((a, h) => a + h.avg, 0) / hist.length < 0.55)
    addAction({
      id: "reset-plan",
      horizon: "next",
      title: tr("Reset the quarterly plan around the binding constraints"),
      detail: tr(
        "Recent plan scores are low. Pick 2–3 goals tied to portfolio ceilings, growth coverage and new products instead of long-shot targets.",
      ),
      effect: tr("Makes executive effort visible and measurable"),
      go: "company:lead",
    });
  if (s.cash > 5_000_000 && monthsCash > 12)
    addAction({
      id: "deploy-cash",
      horizon: "later",
      title: tr("Put idle cash to work"),
      detail: tr(
        "Cash is {{cash}} (about {{m}} months of burn). Fund new product squads, sales expansion or acquisitions while keeping a reserve; IPO needs a corporation form, ~€50M ARR recurring and profitable quarters.",
        { cash: fmt$(s.cash), m: Math.round(monthsCash) },
      ),
      effect: tr("Uses the balance sheet as growth fuel instead of leaving it idle"),
      go: "finance",
    });
  const hOrder: Record<AdvisorHorizon, number> = { now: 0, next: 1, later: 2 };
  actions.sort((a, b) => hOrder[a.horizon] - hOrder[b.horizon]);
  const order: Record<AdvisorSeverity, number> = { critical: 0, warn: 1, info: 2, good: 3 };
  findings.sort((a, b) => order[a.severity] - order[b.severity]);
  return { day: s.day, year: dateOf(s).getFullYear(), chair, metrics, products, categories: categoryRows, findings, actions };
}

/** Turn the advisor's priority actions into steps for a quarterly goal. */
function advisorPlanFields(r: AdvisorReport): Omit<Okr, "id" | "who" | "seat"> | null {
  const acts = r.actions.filter((a) => a.horizon === "now").slice(0, 12);
  if (!acts.length) return null;
  const steps: Step[] = acts.map((a) => {
    const [screen, tab] = a.go?.split(":") ?? [];
    const st: Step = {
      id: a.id,
      l: a.title,
      why: tr("{{detail}} Effect: {{effect}}", { detail: a.detail, effect: a.effect }),
      key: `advisor:${a.id}`,
    };
    if (a.act) st.act = a.act;
    else if (screen) st.go = [screen, tab ? { [screen]: tab } : undefined];
    return st;
  });
  return {
    title: tr("Fix the company advisor's {{n}} priority actions", { n: steps.length }),
    why: tr("Prioritized fixes from the company advisor: portfolio ceilings, growth coverage, support, hiring and cash."),
    kind: "advisor",
    base: 0,
    target: steps.length,
    dir: 1,
    steps,
  };
}
/** The advisor's current action plan as OKR fields (for the CPO's quarterly proposals). */
export function advisorProposal(s: GameState): Omit<Okr, "id" | "who" | "seat"> | null {
  return advisorPlanFields(advisorReport(s));
}
/** Fresh steps for an advisor goal (stable step keys match advisor action ids). */
export function advisorSteps(s: GameState): Step[] {
  return advisorPlanFields(advisorReport(s))?.steps ?? [];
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
    const done = new Map((existing.steps ?? []).filter((st) => st.done).map((st) => [st.key, st]));
    goal = { ...fresh, id: existing.id, start: existing.start };
    for (const st of goal.steps ?? []) {
      const was = done.get(st.key);
      if (was) Object.assign(st, { done: true, by: was.by });
    }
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
        replaced = drop.title;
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
