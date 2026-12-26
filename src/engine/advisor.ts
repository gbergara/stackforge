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
import { TICKETS_PER_DAY } from "./work";
import { subsidiaryAdvice, suggestedTrim } from "./subsidiaryReview";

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
}
export interface AdvisorReport {
  day: number;
  year: number;
  metrics: AdvisorMetrics;
  products: AdvisorProduct[];
  categories: AdvisorCategory[];
  findings: AdvisorFinding[];
}

const assetSales = (m: GameState["monthly"][number]) =>
  Object.entries(m.books?.rev ?? {}).reduce((a, [k, v]) => a + (k.startsWith("Asset sales|") ? v : 0), 0);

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
  const supportCapacity = live.reduce((a, p) => a + p.gtm.support * TICKETS_PER_DAY, 0),
    supportDemand = live.reduce((a, p) => a + ticketRate(p), 0),
    supportRatio = supportDemand > 0 ? supportCapacity / supportDemand : 0;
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
  const order: Record<AdvisorSeverity, number> = { critical: 0, warn: 1, info: 2, good: 3 };
  findings.sort((a, b) => order[a.severity] - order[b.severity]);
  return { day: s.day, year: dateOf(s).getFullYear(), metrics, products, categories: categoryRows, findings };
}
