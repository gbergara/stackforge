import { tr } from "../i18n/core";
// Cash forecasting. Everyone sees the month-end estimate and a committed 12-month projection.
// An accountant adds the uncertainty band, expected client work, collections and advice;
// a CFO (finance manager or above) adds unit economics per product.
import { eorMonthly, entitiesMonthly } from "./employment";
import type { GameState, Person } from "./types";
import { MONTHS, dateOf, fmt$ } from "./core";
import { burn, employerSS, hostingOf, hqCountry, mrr, payroll, rentNow, hostingNow, sumO } from "./ledger";
import { citRate, countryOf } from "./data/countries";
import { suggestedBudget } from "./payreview";
import { debtService, lendersNow, reqs } from "./finance";
import { CATS } from "./data/categories";
import { roleOf } from "./data/people";
import { contractPct, reliability } from "./contracts";

/** 0 none · 1 accountant · 2 CFO */
export function financeTier(s: GameState): 0 | 1 | 2 {
  const f = s.people.filter((p) => roleOf(p.role).d === "finance");
  if (!f.length) return 0;
  return f.some((p) => p.track === "mgr" && p.level >= 4) ? 2 : 1;
}

export const PHI = 0.9;
/** [M39] Holt's linear exponential smoothing: level and trend of a series. */
export function holt(xs: number[], a = 0.5, b = 0.3): { L: number; T: number; sd: number } {
  if (!xs.length) return { L: 0, T: 0, sd: 0 };
  let L = xs[0],
    T = xs.length > 1 ? xs[1] - xs[0] : 0,
    se = 0;
  for (let i = 1; i < xs.length; i++) {
    const f = L + T,
      e = xs[i] - f;
    se += e * e;
    const L2 = a * xs[i] + (1 - a) * f;
    T = b * (L2 - L) + (1 - b) * T;
    L = L2;
  }
  return { L, T, sd: Math.sqrt(se / Math.max(1, xs.length - 1)) };
}

import { monthly } from "./docs_helpers";
const daysInMonth = (d: Date) => new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();

/** Expected payment date of an invoice: its due date plus the client's expected delay. */
export const expectPay = (s: GameState, inv: GameState["receivables"][number]) => inv.due + (1 - reliability(s, inv.client)) * 23;

/** What this month will look like when it closes. */
export function monthEnd(s: GameState) {
  const d = dateOf(s),
    dim = daysInMonth(d),
    left = dim - d.getDate();
  // cash forecast: non-cash lines (depreciation) are not money going out
  const soFarRev = sumO(s.books.rev),
    soFarExp = sumO(Object.fromEntries(Object.entries(s.books.exp).filter(([k]) => !k.includes("(non-cash)"))));
  const rec = mrr(s) * (left / dim);
  const costs = burn(s) * (left / dim);
  const invoices = s.receivables
    .filter((i) => !i.bad && (!i.stage || i.stage === "letter") && expectPay(s, i) <= s.day + left)
    .reduce((a, i) => a + i.amt, 0);
  const rev = soFarRev + rec + invoices,
    exp = soFarExp + costs;
  return { label: `${MONTHS[d.getMonth()]} ${d.getFullYear()}`, rev, exp, net: rev - exp, left, invoices };
}

export interface FcMonth {
  label: string;
  committed: number;
  expected: number;
  lo: number;
  hi: number;
  rev: number;
  cost: number;
  gigs: number;
  tax?: number;
  raise?: number;
}
/** 12-month cash projection. committed = recurring income, known invoices and contracts, minus all costs. */
export function projection(s: GameState, months = 12): { rows: FcMonth[]; outDate: string | null; trend: number; gigAvg: number } {
  const h = holt(monthly(s.hist.mrr));
  const gigHist = s.monthly
    .slice(-6)
    .map((m) => sumO(Object.fromEntries(Object.entries(m.books.rev).filter(([k]) => k.startsWith("Client work")))));
  const gigAvg = gigHist.length ? gigHist.reduce((a, b) => a + b, 0) / gigHist.length : 0;
  const nets = s.monthly.slice(-12).map((m) => m.rev - m.cost);
  const mean = nets.length ? nets.reduce((a, b) => a + b, 0) / nets.length : 0;
  const sd = nets.length > 2 ? Math.sqrt(nets.reduce((a, b) => a + (b - mean) ** 2, 0) / (nets.length - 1)) : Math.max(500, burn(s) * 0.25);
  const d0 = dateOf(s);
  let c = s.cash,
    e = s.cash,
    out: string | null = null;
  const loans = s.loans.map((l) => ({ pmt: l.pmt, left: l.left }));
  const rows: FcMonth[] = [];
  // [M71] corporate tax falls due in January on last year's profit; [M85] January's pay review lifts payroll from then on
  const y0 = d0.getFullYear(),
    corp = !!s.company && s.company.form !== "sole",
    cc = hqCountry(s);
  let fy =
      s.monthly.filter((m) => m.label.endsWith(" " + y0)).reduce((a, m) => a + m.rev - m.cost, 0) +
      sumO(s.books.rev) -
      sumO(s.books.exp) -
      (s.taxLoss ?? 0),
    fyYear = y0;
  let profitYears = s.profitYears ?? 0,
    raise = 0;
  const staffPay =
    s.people.filter((p) => !p.founder).reduce((a, p) => a + p.salary * (1 + employerSS(s, p)), 0) + eorMonthly(s) + entitiesMonthly(s); // [M123]
  for (let k = 1; k <= months; k++) {
    const from = s.day + (k - 1) * 30,
      to = s.day + k * 30;
    // damped trend (Gardner & McKenzie 1985): growth fades instead of running on forever; φ = 0.9 a month
    const subs = Math.max(0, h.L + (h.T * (PHI * (1 - PHI ** k))) / (1 - PHI));
    const inv = s.receivables.filter((i) => !i.bad && expectPay(s, i) > from && expectPay(s, i) <= to).reduce((a, i) => a + i.amt, 0);
    // contracts in progress: what's left to invoice, when they're expected to finish
    const con = s.contracts.reduce((a, x) => {
      const pct = Math.max(5, contractPct(x));
      const fin = x.start + (s.day - x.start) * (100 / pct);
      const pay = expectPayAt(fin + x.net);
      return a + (pay > from && pay <= to ? x.pay - x.paidDep : 0);
    }, 0);
    const debtPay = loans.reduce((a, l) => a + (l.left >= k ? l.pmt : 0), 0);
    const dk0 = new Date(d0);
    dk0.setDate(dk0.getDate() + k * 30);
    let tax = 0;
    if (dk0.getFullYear() > fyYear) {
      // crossed 1 January
      if (corp && fy > 0 && !countryOf(cc).distributed?.(fyYear)) {
        const rate = cc === "ES" && fyYear >= 2013 && profitYears < 2 ? 0.15 : citRate(cc, fyYear);
        tax = fy * rate;
        profitYears++;
      }
      fy = Math.min(0, fy);
      fyYear = dk0.getFullYear();
      if (!(s.review?.y === fyYear && s.review.done)) raise = staffPay * (suggestedBudget(s) / 100) * 0.85;
    }
    const mortEnded = s.offices.reduce((a, o) => a + (o.loan && o.loan.left < k ? o.loan.pay : 0), 0); // office mortgages paid off during the year
    const cost = burn(s) - mortEnded + raise + debtPay + tax;
    const rev = subs + inv + con;
    fy += rev + gigAvg * (s.contracts.length || s.offers.length ? 1 : 0.6) - (cost - debtPay - tax);
    c += rev - cost;
    const gigs = gigAvg * (s.contracts.length || s.offers.length ? 1 : 0.6);
    e += rev + gigs - cost;
    const band = 1.28 * sd * Math.sqrt(k); // 80% interval, random-walk error growth
    const dk = new Date(d0);
    dk.setDate(dk.getDate() + k * 30);
    if (out == null && c < 0) out = `${MONTHS[dk.getMonth()]} ${dk.getFullYear()}`;
    rows.push({
      label: `${MONTHS[dk.getMonth()]} ${String(dk.getFullYear()).slice(2)}`,
      committed: c,
      expected: e,
      lo: e - band,
      hi: e + band,
      rev: rev + gigs,
      cost,
      gigs,
      tax: tax || undefined,
      raise: raise || undefined,
    });
  }
  return { rows, outDate: out, trend: h.T, gigAvg };
  function expectPayAt(d: number) {
    return d + 5;
  }
}

/** [M40] Customer lifetime value (Gupta & Lehmann 2003) and acquisition cost per product. */
export function unitEconomics(s: GameState) {
  return s.products
    .filter((p) => p.stage !== "dev")
    .map((p) => {
      const gtm = s.people.map(
        (x) =>
          [
            x,
            x.activities
              .filter(
                (a) =>
                  a.target?.kind === "product" && a.target.id === p.id && (a.detail?.kind === "marketing" || a.detail?.kind === "sales"),
              )
              .reduce((a, y) => a + y.share, 0),
          ] as [Person, number],
      );
      const gtmCost = gtm.reduce((a, [x, sh]) => a + x.salary * sh, 0);
      const wk = p.hist.slice(-5);
      const newUsers = Math.max(0, wk.length > 1 ? (wk[wk.length - 1].users - wk[0].users) * (30 / ((wk.length - 1) * 7)) : 0);
      const conv = p.users ? p.paying / p.users : 0;
      const arpu = p.paying ? p.mrr / p.paying : 0;
      const churn = CATS[p.cat].churn;
      const margin = p.mrr ? Math.max(0, 1 - hostingOf(p, s) / p.mrr) : 0;
      const ltv = churn ? (arpu * margin) / churn : 0;
      const cac = gtmCost / Math.max(1, newUsers * Math.max(conv, 0.02));
      return {
        p,
        arpu,
        churn,
        margin,
        ltv,
        cac,
        ratio: cac ? ltv / cac : 0,
        payback: arpu * margin ? cac / (arpu * margin) : Infinity,
        gtmCost,
        newUsers,
      };
    });
}

export interface Advice {
  level: "good" | "warn" | "bad";
  text: string;
}
/** What your accountant (and CFO) tells you. */
export function advice(s: GameState): Advice[] {
  const t = financeTier(s);
  if (!t) return [];
  const out: Advice[] = [];
  const pj = projection(s),
    me = monthEnd(s);
  if (pj.outDate)
    out.push({
      level: "bad",
      text: tr(
        "On committed income alone, cash runs out in {{outDate}}. Cut costs, raise prices, take client work or borrow before then.",
        { outDate: pj.outDate },
      ),
    });
  else if (pj.rows[11].committed > s.cash * 1.5 && s.cash > burn(s) * 6)
    out.push({
      level: "good",
      text: tr("Cash keeps growing. You could afford about {{v0}} more hires and still keep six months of runway.", {
        v0: Math.floor((pj.rows[11].committed - burn(s) * 6) / 12 / 3200),
      }),
    });
  out.push({
    level: me.net >= 0 ? "good" : "warn",
    text: tr("{{label}} should close at {{v1}}{{v2}}{{v3}}.", {
      label: me.label,
      v1: me.net >= 0 ? "+" : "−",
      v2: fmt$(Math.abs(me.net)),
      v3: me.invoices ? tr(", counting {{v0}} of invoices expected in", { v0: fmt$(me.invoices) }) : "",
    }),
  });
  const late = s.receivables.filter((i) => s.day > i.due);
  if (late.length)
    out.push({
      level: "warn",
      text: tr("{{length}} invoice{{v1}} overdue ({{v2}}). I'm chasing them; ask for deposits from {{v3}} next time.", {
        length: late.length,
        v1: late.length > 1 ? tr("s are") : " is",
        v2: fmt$(late.reduce((a, i) => a + i.amt, 0)),
        v3: [...new Set(late.map((i) => i.client))].slice(0, 2).join(" and "),
      }),
    });
  const rev = mrr(s);
  if (payroll(s) > 0 && rev > 0 && payroll(s) / rev > 1.2 && s.people.length > 3)
    out.push({
      level: "warn",
      text: tr("Salaries are {{v0}}% of recurring revenue. Healthy software companies keep it under 60–70%.", {
        v0: Math.round((payroll(s) / rev) * 100),
      }),
    });
  if (hostingNow(s) > 0 && mrr(s) > 0 && hostingNow(s) / mrr(s) > 0.25)
    out.push({
      level: "warn",
      text: tr("Hosting eats {{v0}}% of subscription revenue. An ops engineer or a better stack would help margins.", {
        v0: Math.round((hostingNow(s) / mrr(s)) * 100),
      }),
    });
  if (rentNow(s) > 0 && rentNow(s) > burn(s) * 0.3)
    out.push({
      level: "warn",
      text: tr("Rent is {{v0}}% of costs. That's high for your size.", { v0: Math.round((rentNow(s) / burn(s)) * 100) }),
    });
  const hi = s.loans.filter((l) => l.apr > 12);
  if (hi.length && s.cash > burn(s) * 6)
    out.push({
      level: "warn",
      text: tr("{{lender}} charges {{v1}}%. You have the cash to repay it early and save the interest.", {
        lender: hi[0].lender,
        v1: hi[0].apr.toFixed(1),
      }),
    });
  if ((pj.outDate || s.cash < burn(s) * 3) && !s.loans.length) {
    const L = lendersNow(s).find((l) => reqs(s, l).every((r) => r.ok));
    if (L)
      out.push({
        level: "warn",
        text: tr("You qualify for {{n}}. Apply before you need it: banks lend to companies that don't look desperate.", { n: L.n }),
      });
  }
  if (debtService(s) > 0)
    out.push({
      level: debtService(s) > mrr(s) * 0.4 ? "warn" : "good",
      text: tr("Loan payments: {{v0}} a month.", { v0: fmt$(debtService(s)) }),
    });
  if (t >= 2)
    for (const u of unitEconomics(s)) {
      if (u.gtmCost > 0 && u.ratio > 0 && u.ratio < 1)
        out.push({
          level: "bad",
          text: tr(
            "{{name}}: each paying customer costs {{v1}} to win and is worth {{v2}}. Growth loses money: raise the price or cut acquisition spend.",
            { name: u.p.name, v1: fmt$(u.cac), v2: fmt$(u.ltv) },
          ),
        });
      else if (u.ratio >= 3)
        out.push({
          level: "good",
          text: tr("{{name}}: lifetime value is {{v1}}× acquisition cost. Spend more on marketing and sales.", {
            name: u.p.name,
            v1: u.ratio.toFixed(1),
          }),
        });
      if (u.p.model !== "once" && u.p.rating >= 4.2 && u.churn < 0.04)
        out.push({
          level: "good",
          text: tr("{{name}} is well rated and sticky: there is room to raise the price ~10%.", { name: u.p.name }),
        });
    }
  return out;
}
