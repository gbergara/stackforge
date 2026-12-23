import { feedMsg } from "../i18n/messages";
import { tr } from "../i18n/core";
import { demand } from "./macro";
// Loans, credit scoring and lending decisions.
import type { GameState, LoanApp } from "./types";
import { LENDERS, REQ_LABEL, baseRate, type Lender, type ReqKey } from "./data/finance";
import { dateStr, feed, fmt$, rng, uid, year, repAdd } from "./core";
import { altmanZ2, annuity, bisect, clamp, logistic, pvAnnuity } from "./models";
import { financing, logTx, spend } from "./ledger";
import { owedTotal } from "./contracts";

export const histMonths = (s: GameState) => (s.firstRevDay == null ? 0 : Math.floor((s.day - s.firstRevDay) / 30));
export const debt = (s: GameState) => s.loans.reduce((a, l) => a + l.bal, 0);
export const debtService = (s: GameState) => s.loans.reduce((a, l) => a + l.pmt, 0);
const equipNet = (s: GameState) => s.assets.reduce((a, x) => a + Math.max(0, x.cost * (1 - (s.day - x.day) / x.life)), 0);
const interest12 = (s: GameState) =>
  s.ledger.filter((t) => t.cat === "Finance|Interest" && s.day - t.day <= 365).reduce((a, t) => a - t.amt, 0);

export function reqOk(s: GameState, k: ReqKey): boolean {
  switch (k) {
    case "business":
      return !!s.company && s.company.form !== "sole";
    case "registered":
      return !!s.company;
    case "hist12":
      return histMonths(s) >= 12;
    case "hist6":
      return histMonths(s) >= 6;
    case "hist3":
      return histMonths(s) >= 3;
    case "product":
      return s.products.length > 0;
    case "vc":
      return false;
  }
}
export const reqs = (s: GameState, L: Lender) => L.req.map((k) => ({ label: REQ_LABEL[k], ok: reqOk(s, k) }));

/** [M20] Altman Z''-score (private, non-manufacturing) + debt service coverage. */
export function credit(s: GameState) {
  const TA = Math.max(1, s.cash + owedTotal(s) + equipNet(s)),
    L = debt(s);
  const cur = s.loans.reduce((a, l) => a + Math.min(l.bal, 12 * l.pmt), 0),
    WC = s.cash + owedTotal(s) - cur;
  const ms = s.monthly.slice(-12),
    n = ms.length,
    rev = ms.reduce((a, m) => a + m.rev, 0),
    cost = ms.reduce((a, m) => a + m.cost, 0);
  const EBIT = n ? ((rev - cost) * 12) / n + interest12(s) : 0,
    RE = s.retained,
    eq = TA - L;
  const x4 = L > 0 ? Math.min(4, eq / L) : 4;
  const z = clamp(altmanZ2(WC / TA, RE / TA, EBIT / TA, x4), -5, 8);
  const noi = n ? (rev - cost) / n + interest12(s) / 12 : 0,
    svc = debtService(s);
  return {
    TA,
    L,
    WC,
    RE,
    EBIT,
    x: [WC / TA, RE / TA, EBIT / TA, x4],
    z,
    zone: z > 2.6 ? "Safe" : z > 1.1 ? "Grey zone" : "Distress",
    noi,
    svc,
    dscr: svc ? noi / svc : null,
  };
}
export type Credit = ReturnType<typeof credit>;

export const rateFor = (s: GameState, L: Lender, c: Credit) =>
  Math.max(0.5, baseRate(year(s)) + L.spread + (L.zMin < -50 ? 0 : Math.max(0, 2.6 - c.z) * 1.2));
export function maxLoan(s: GameState, L: Lender, c: Credit, term: number): number {
  let cap = L.max;
  const r = rateFor(s, L, c) / 1200;
  if (L.dscr) {
    const room = Math.max(0, c.noi) / 1.25 - c.svc;
    cap = Math.min(cap, room > 0 ? pvAnnuity(room, r, term - (L.grace || 0)) : 0);
  }
  if (L.revCap) cap = Math.min(cap, L.revCap * s.monthly.slice(-3).reduce((a, m) => a + m.rev, 0));
  if (L.match) cap = Math.min(cap, s.cash / L.match);
  return Math.max(0, Math.floor(cap / 500) * 500);
}
export function approveP(s: GameState, L: Lender, c: Credit): number {
  if (!reqs(s, L).every((x) => x.ok) || s.creditBan > s.day) return 0;
  // credit tightens in recessions (the 2008–2013 credit crunch)
  return clamp((L.zMin < -50 ? 0.9 : logistic(c.z - L.zMin, 2.2, 0)) * Math.min(1, demand(s)), 0, 0.97);
}
export function schedule(P: number, apr: number, term: number, grace: number): number[] {
  const r = apr / 1200,
    out: number[] = [];
  let bal = P;
  for (let m = 1; m <= term; m++) {
    const i = bal * r,
      pay = m <= grace ? i : annuity(bal, r, term - m + 1);
    bal -= pay - i;
    out.push(pay);
  }
  return out;
}
/** [M21] effective APR: the IRR of the loan's cash flows, by bisection [M12]. */
export function effAPR(P: number, apr: number, term: number, grace: number, fee: number): number {
  const pays = schedule(P, apr, term, grace),
    net = P * (1 - fee);
  const npv = (i: number) => net - pays.reduce((a, p, k) => a + p / Math.pow(1 + i, k + 1), 0);
  return (Math.pow(1 + bisect(npv, 0, 0.2), 12) - 1) * 100;
}
export function loanQuote(s: GameState, L: Lender, c: Credit, amt: number, term: number) {
  const apr = rateFor(s, L, c),
    pays = schedule(amt, apr, term, L.grace || 0),
    total = pays.reduce((a, b) => a + b, 0);
  return {
    apr,
    eff: effAPR(amt, apr, term, L.grace || 0, L.fee),
    first: pays[0],
    later: pays[L.grace || 0] ?? pays[0],
    totalCost: total - amt + amt * L.fee,
    p: approveP(s, L, c),
  };
}
export const lendersNow = (s: GameState) => LENDERS.filter((L) => year(s) >= L.from);

/** Apply for a loan. Returns an error message, or "" when the application was sent. */
export function applyLoan(s: GameState, lid: string, amt: number, term: number): string {
  const L = LENDERS.find((x) => x.id === lid);
  if (!L) return tr("Unknown lender.");
  if (s.loanApps.some((a) => a.lid === lid)) return tr("You already have an application pending at {{n}}.", { n: L.n });
  if (s.creditBan > s.day) return tr("After a default, lenders won't talk to you for a while.");
  const missing = reqs(s, L).filter((x) => !x.ok);
  if (missing.length) return tr("{{n}} needs: {{v1}}.", { n: L.n, v1: missing.map((x) => x.label.toLowerCase()).join(", ") });
  if (!L.terms.includes(term)) return tr("Pick one of the terms they offer.");
  const c = credit(s),
    mx = Math.min(L.max, maxLoan(s, L, c, term));
  if (mx < L.min) return tr("Your income doesn't support a loan from {{n}} yet (they lend from {{v1}}).", { n: L.n, v1: fmt$(L.min) });
  if (!(amt >= L.min && amt <= mx)) return tr("Choose an amount between {{v0}} and {{v1}}.", { v0: fmt$(L.min), v1: fmt$(mx) });
  const q = loanQuote(s, L, c, amt, term);
  const r = rng(s);
  const app: LoanApp = {
    id: uid(s, "la"),
    lid,
    amt,
    term,
    day: s.day,
    decide: s.day + L.days[0] + r.int(0, L.days[1] - L.days[0]),
    p: q.p,
    apr: q.apr,
  };
  s.loanApps.push(app);
  feed(
    s,
    "",
    feedMsg("Loan application sent to {{n}}", { n: L.n }),
    feedMsg("{{v0}} over {{term}} months. They usually answer within {{v2}} day{{v3}}.", {
      v0: fmt$(amt),
      term,
      v2: L.days[1],
      v3: L.days[1] === 1 ? "" : "s",
    }),
  );
  if (app.decide <= s.day) loanTick(s); // a card balance is decided on the spot
  return "";
}

export function loanTick(s: GameState) {
  const r = rng(s);
  for (const a of s.loanApps.slice()) {
    if (s.day < a.decide) continue;
    s.loanApps = s.loanApps.filter((x) => x !== a);
    const L = LENDERS.find((x) => x.id === a.lid)!;
    const c = credit(s);
    if (r.chance(approveP(s, L, c))) {
      const pmt = L.grace ? schedule(a.amt, a.apr, a.term, L.grace)[0] : annuity(a.amt, a.apr / 1200, a.term);
      s.loans.push({
        id: uid(s, "ln"),
        lid: L.id,
        lender: L.n,
        kind: L.kind,
        P: a.amt,
        bal: a.amt,
        apr: a.apr,
        term: a.term,
        left: a.term,
        grace: L.grace || 0,
        pmt,
        start: s.day,
        missed: 0,
      });
      financing(s, "Financing|Loan from " + L.n, a.amt, `${L.kind}: ${fmt$(a.amt)} at ${a.apr.toFixed(2)}% over ${a.term} months`);
      if (L.fee) spend(s, "Finance|Loan fees", Math.round(a.amt * L.fee), `${L.n}: arrangement fee ${(L.fee * 100).toFixed(1)}%`);
      feed(
        s,
        "good",
        feedMsg("{{n}} approved your loan", { n: L.n }),
        feedMsg("{{v0}} is in your account. Payments of about {{v1}} are taken on the 1st of each month.", {
          v0: fmt$(a.amt),
          v1: fmt$(pmt),
        }),
      );
    } else
      feed(
        s,
        "bad",
        feedMsg("{{n}} declined your loan", { n: L.n }),
        feedMsg("Their risk team said no. Your credit score (Altman Z'' {{v0}}) {{v1}}.", {
          v0: c.z.toFixed(2),
          v1: c.z < 1.1 ? feedMsg("is in the distress zone") : feedMsg("could be stronger"),
        }),
      );
  }
}

/** Monthly payments on the 1st. Three missed payments and the loan defaults. */
export function loanPayments(s: GameState) {
  for (const l of s.loans) {
    const r = l.apr / 1200,
      i = l.bal * r,
      grace = s.day - l.start < l.grace * 30;
    const pay = grace ? i : Math.min(l.bal + i, annuity(l.bal, r, Math.max(1, l.left)));
    if (s.cash >= pay) {
      spend(s, "Finance|Interest", i, `${l.lender}: interest`);
      const pr = pay - i;
      s.cash -= pr;
      s.books.fin -= pr;
      if (pr > 0) logTx(s, "Financing|Loan repayment", -pr, `${l.lender}: principal`, "fin");
      l.bal = Math.max(0, l.bal - pr);
      l.left--;
      l.pmt = pay;
      l.missed = 0;
    } else {
      l.missed++;
      const fee = Math.round(pay * 0.05);
      spend(s, "Finance|Late fees", fee, `${l.lender}: missed payment`);
      feed(
        s,
        "bad",
        feedMsg("Missed a loan payment to {{lender}}", { lender: l.lender }),
        feedMsg("Not enough cash for {{v0}}. Late fee {{v1}}. {{v2}}", {
          v0: fmt$(pay),
          v1: fmt$(fee),
          v2: 3 - l.missed > 0 ? feedMsg("{{v0}} more and the loan defaults.", { v0: 3 - l.missed }) : "",
        }),
      );
      if (l.missed >= 3) {
        s.creditBan = s.day + 365;
        repAdd(s, -10, `Defaulted on a loan from ${l.lender}`);
        feed(
          s,
          "bad",
          feedMsg("Your loan from {{lender}} defaulted", { lender: l.lender }),
          feedMsg("They've passed it to collections. No lender will talk to you until {{v0}}.", { v0: dateStr(s, s.creditBan) }),
        );
        l.missed = 0;
      }
    }
  }
  s.loans = s.loans.filter((l) => {
    if (l.bal < 1) {
      feed(s, "good", feedMsg("Loan from {{lender}} paid off", { lender: l.lender }), feedMsg("One less monthly payment."));
      return false;
    }
    return true;
  });
}
export function repayLoan(s: GameState, id: string): string {
  const l = s.loans.find((x) => x.id === id);
  if (!l) return "";
  const fee = l.lid === "card" ? 0 : Math.round(l.bal * 0.01),
    tot = l.bal + fee;
  if (s.cash < tot) return tr("You need {{v0}} to repay it.", { v0: fmt$(tot) });
  if (fee) spend(s, "Finance|Early repayment fees", fee, `${l.lender}: 1% early repayment fee`);
  s.cash -= l.bal;
  s.books.fin -= l.bal;
  logTx(s, "Financing|Loan repayment", -l.bal, `${l.lender}: repaid early`, "fin");
  s.loans = s.loans.filter((x) => x !== l);
  return "";
}
