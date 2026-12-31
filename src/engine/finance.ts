import { funds } from "./ledger";
import { demand } from "./macro";
// Loans, credit scoring and lending decisions.
import type { GameState, Loan } from "./types";
import { BANK_LOANS, LENDERS, REQ_LABEL, baseRate, type Lender, type ReqKey } from "./data/finance";
import { bankById, type Bank } from "./data/banks";
import { banksNow, knownBy, localBank, moneyCc, resolveBank } from "./banks";
import { year } from "./core";
import { altmanZ2, annuity, bisect, clamp, logistic, pvAnnuity } from "./models";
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
/** [#366] A bank that has held your account for a while has seen the money come and go, so it asks for less history.
 *  Relationships widen the access to credit more than they lower its price (Petersen & Rajan 1994). */
const KNOWN: Partial<Record<ReqKey, ReqKey>> = { hist12: "hist6", hist6: "hist3" };
export const reqs = (s: GameState, L: Lender) => {
  const known = !!L.bank && knownBy(s, L.bank);
  return L.req.flatMap((k) => {
    if (known && k === "hist3") return [];
    const need = (known && KNOWN[k]) || k;
    return [{ label: REQ_LABEL[need], ok: reqOk(s, need) }];
  });
};

/** [M20] Altman Z''-score (private, non-manufacturing) + debt service coverage. */
export function credit(s: GameState) {
  const TA = Math.max(1, funds(s) + owedTotal(s) + equipNet(s)),
    L = debt(s);
  const cur = s.loans.reduce((a, l) => a + Math.min(l.bal, 12 * l.pmt), 0),
    WC = funds(s) + owedTotal(s) - cur;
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
/** [#366] What you already owe, or have asked for, on this kind of loan at any bank. Lenders see it in the credit register
 *  (Spain's CIRBE; Jappelli & Pagano 2002), so ten banks don't mean ten times the credit. */
const prodOf = (lid: string) => lid.split("/").pop();
const sameKind = (s: GameState, L: Lender) =>
  L.prod === "biz" || L.prod === "other"
    ? s.loanApps.reduce((a, x) => a + (x.lid !== L.id ? x.amt : 0), 0)
    : [...s.loans.map((l) => ({ lid: l.lid, v: l.bal })), ...s.loanApps.map((x) => ({ lid: x.lid, v: x.amt }))].reduce(
        (a, x) => a + (prodOf(x.lid) === L.prod ? x.v : 0),
        0,
      );
export function maxLoan(s: GameState, L: Lender, c: Credit, term: number): number {
  let cap = L.max - sameKind(s, L);
  const r = rateFor(s, L, c) / 1200;
  if (L.dscr) {
    const room = Math.max(0, c.noi) / 1.25 - c.svc;
    cap = Math.min(cap, room > 0 ? pvAnnuity(room, r, term - (L.grace || 0)) : 0);
  }
  if (L.revCap) cap = Math.min(cap, L.revCap * s.monthly.slice(-3).reduce((a, m) => a + m.rev, 0));
  if (L.match) cap = Math.min(cap, funds(s) / L.match);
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
const NON_BANKS = ["online", "gov"];
const offers = (b: Bank): Lender[] => BANK_LOANS[b.kind].map((o) => ({ ...o, id: `${b.id}/${o.prod}`, n: b.n, from: b.from, bank: b.id }));
/** [#366] Who lends to you this year: every bank of the country your money is in, and the lenders that aren't banks. */
export const lendersNow = (s: GameState): Lender[] => {
  const cc = moneyCc(s);
  return [
    ...banksNow(s, cc).flatMap(offers),
    ...LENDERS.filter((L) => NON_BANKS.includes(L.id) && year(s) >= L.from).map((L) => ({
      ...L,
      prod: "other" as const,
      n: L.id === "gov" && cc === "ES" ? "ENISA" : L.n, // Spain's public lender to new firms
    })),
  ];
};
/** A lender by the id kept on a loan or an application, following the bank through mergers. */
export const lenderById = (s: GameState, id: string): Lender | undefined => {
  const [bank, prod] = id.split("/");
  if (!prod) return lendersNow(s).find((L) => L.id === id) ?? LENDERS.find((L) => L.id === id);
  const b = bankById(resolveBank(bank, year(s)));
  if (!b) return undefined;
  const at = (x: Bank) => offers(localBank(x, moneyCc(s))).find((L) => L.prod === prod);
  return at(b) ?? at({ ...b, kind: "bank" });
};
/** Who a loan is owed to now: banks merge and change their names. */
export const loanLender = (s: GameState, l: Loan) => (l.lid.includes("/") ? (lenderById(s, l.lid)?.n ?? l.lender) : l.lender);
/** What a lender asks for and offers you, for the comparison table: the longest loan it would give you, and its price. */
export function loanOffer(s: GameState, L: Lender) {
  const c = credit(s),
    term = L.terms[L.terms.length - 1],
    cap = Math.min(L.max, maxLoan(s, L, c, term)),
    ok = s.creditBan <= s.day && cap >= L.min && reqs(s, L).every((r) => r.ok),
    q = loanQuote(s, L, c, Math.max(L.min, Math.min(cap, 10000)), term);
  return { cap, ok, apr: q.apr, eff: q.eff, p: ok ? q.p : 0 };
}
/** The cheapest business loan you could ask for today (for a sole trader or a freelancer, a personal one). */
export const bestLender = (s: GameState) =>
  lendersNow(s)
    .map((L) => ({ L, o: loanOffer(s, L) }))
    .filter((x) => x.o.ok && x.L.prod !== "card")
    .sort((a, b) => Number(b.L.prod !== "pers") - Number(a.L.prod !== "pers") || a.o.eff - b.o.eff)[0]?.L;

/** Whether you answer for a loan yourself: you signed for it, or you trade as yourself (Código Civil art. 1911). */
const YOURS = new Set(["Personal guarantee from you", "Personal guarantee", "You are personally liable"]);
export const isGuaranteed = (s: GameState, l: Loan) =>
  !s.company || s.company.form === "sole" || YOURS.has(l.guar ?? LENDERS.find((x) => x.id === l.lid)?.guar ?? "");
