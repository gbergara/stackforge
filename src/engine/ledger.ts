import { tr } from "../i18n/core";
import { feedMsg } from "../i18n/messages";
import { diiaSS, RU_IT_SS, ruItCit } from "./war";
import { isCLevel } from "./exec";
import { logCareer } from "./people";
import { perksMonthly } from "./gear";
// Bookkeeping: every euro that moves is a transaction; revenue and expenses accrue into the
// month's books by category; the books close on the 1st.
import type { Books, GameState } from "./types";
import { dateOf, feed, fmt$, MONTHS, teamOf } from "./core";
import { channelFee, hostBill, productAnnualRevenue } from "./hosting";
import { pushPtx, stmtAdd } from "./statement";
const yf = (s: GameState) => dateOf(s).getFullYear() + dateOf(s).getMonth() / 12;
import { cuota, informalIncome } from "./tax";
import { ssRate, citRate, countryOf } from "./data/countries";
import { cityById, HOME_CITY } from "./data/offices";
import { officesMonthly, subletIncome } from "./offices";
import { eorMonthly, entitiesMonthly } from "./employment";

/** One-off receipts in the open books, grouped by the same product names as Finance. */
export function oneOffSales(s: GameState, name: string) {
  const licences = s.books.rev["Licence sales|" + name] ?? 0,
    sponsors = s.books.rev["Sponsorships|" + name] ?? 0;
  return { licences, sponsors, total: licences + sponsors };
}

export const newBooks = (): Books => ({ rev: {}, exp: {}, capex: 0, fin: 0, days: 0 });
export const sumO = (o: Record<string, number>) => Object.values(o).reduce((a, v) => a + v, 0);

export function logTx(s: GameState, cat: string, amt: number, note = "", kind: "" | "capex" | "fin" | "recurring" = "") {
  s.ledger.push({ day: s.day, cat, amt, note, kind });
  if (s.ledger.length > 500) s.ledger.shift();
}
export function earn(s: GameState, cat: string, amt: number, note = "", subId = "", client = "") {
  if (amt <= 0) return;
  if (subId) {
    // [#266] attribute client receipts to the outsourcing subsidiary that actually delivered the work.
    const x = (s.subs ?? []).find((v) => v.id === subId && v.kind === "outsourcing");
    if (x) {
      const log = (x.revLog ??= []);
      log.push({ d: s.day, amt, ...(client ? { client } : {}) });
      if (log.length && log[0].d < s.day - 730) x.revLog = log.filter((e) => e.d >= s.day - 730);
      x.earnedRev = (x.earnedRev ?? 0) + amt;
      if (x.acct != null) x.acct += amt;
      x.rev = (x.revLog ?? []).filter((e) => e.d > s.day - 365).reduce((a, e) => a + e.amt, 0);
    }
  }
  if (s.firstRevDay == null) s.firstRevDay = s.day;
  // no business yet: product sales and sponsors are income you should declare too
  if (!s.company && !cat.startsWith("Client work") && /^(Licence sales|Sponsorships)\|/.test(cat))
    informalIncome(s, (cat.startsWith("Licence") ? "online:" : "sponsor:") + cat.split("|")[1], amt);
  // no business yet: clients pay you, into your personal account
  if (!s.company && cat.startsWith("Client work")) {
    s.savings += amt;
    pushPtx(s, { day: s.day, amt, note: note || cat.split("|")[1] });
    logTx(s, cat, amt, `${note} · to your personal account`, "fin");
    return;
  }
  s.cash += amt;
  logTx(s, cat, amt, note);
  s.books.rev[cat] = (s.books.rev[cat] || 0) + amt;
}
/** [M120] A month's profit before corporate tax. Tax is paid once a year on the whole year's profit, so it would
 * otherwise turn one month into a loss; "profitable" means the business made money (profit before tax, IAS 1). */
export const preTax = (m: GameState["monthly"][number]) => m.rev - m.cost + (m.books?.exp?.["Taxes|Corporate tax"] ?? 0);
/** [M120] Why a closed month made or lost money: profit before tax and its one-off costs (not part of the monthly burn). */
export const ONE_OFF = [
  "Recruiting|",
  "Salaries|Severance",
  "Office|Lease break",
  "Office|Agent fees",
  "Professional services|",
  "Legal & admin|",
  "Taxes|Back",
  "Finance|Early repayment",
  "Finance|Late fees",
  "Finance|Loan fees",
  "Products|SLA",
];
export function monthWhy(m: GameState["monthly"][number]) {
  const exp = m.books?.exp ?? {},
    one: [string, number][] = [];
  for (const [k, v] of Object.entries(exp)) {
    const g = ONE_OFF.find((p) => k.startsWith(p));
    if (g && v > 0) {
      const l = g.replace(/\|$/, "").replace("|", ": ").toLowerCase();
      const i = one.findIndex((x) => x[0] === l);
      if (i >= 0) one[i][1] += v;
      else one.push([l, v]);
    }
  }
  const oneOff = one.reduce((a, x) => a + x[1], 0);
  return { label: m.label, profit: preTax(m), oneOff, without: preTax(m) + oneOff, top: one.sort((a, b) => b[1] - a[1]).slice(0, 3) };
}
/** Closed months in profit (before tax), counting back from the last one until a loss. */
export function profitStreak(s: GameState, max = 3) {
  let n = 0;
  for (let i = s.monthly.length - 1; i >= 0 && n < max; i--) {
    if (preTax(s.monthly[i]) > 0) n++;
    else break;
  }
  return n;
}
export function spend(s: GameState, cat: string, amt: number, note = "", capex = false) {
  if (amt <= 0) return;
  s.cash -= amt;
  logTx(s, cat, -amt, note, capex ? "capex" : "");
  if (capex) {
    s.books.capex += amt;
    s.books.capexBy = { ...(s.books.capexBy ?? {}), [cat]: (s.books.capexBy?.[cat] ?? 0) + amt };
    s.assets.push({ cost: amt, day: s.day, life: 1080 });
  } else s.books.exp[cat] = (s.books.exp[cat] || 0) + amt;
}
export function financing(s: GameState, cat: string, amt: number, note: string) {
  s.cash += amt;
  s.books.fin += amt;
  logTx(s, cat, amt, note, "fin");
}

export const rentNow = (s: GameState) => officesMonthly(s);
/** [#99] a product's hosting bill this month: its hosting's price that year, its traffic and licences (hosting.ts) */
export const hostingOf = (p: GameState["products"][number], s: GameState) => (p.stage === "dev" ? 0 : hostBill(p, yf(s)).total);
export const hostingNow = (s: GameState) => s.products.reduce((a, p) => a + hostingOf(p, s), 0);
/** Monthly cost of people: gross salaries plus employer social security for employees (founders pay RETA instead). */
/** [M71] The country the company is registered in: where its headquarters office is (home city before that). */
export function hqCountry(s: GameState) {
  const o = s.offices?.find((x) => x.id === s.hq);
  return cityById(o?.city ?? s.home?.city ?? HOME_CITY).cc;
}
type PLike = { office?: string; mode?: string; cc?: string; founder?: boolean; eng?: string; salary?: number };
const officeCountry = (s: GameState, p: { office?: string }) => {
  const o = p.office ? s.offices?.find((x) => x.id === p.office) : undefined;
  return o ? cityById(o.city).cc : hqCountry(s);
};
/** [M123] Your legal entities (old saves: the headquarters' country and every office country). */
type Ent = { cc: string; kind: "hq" | "sub"; opened: number; ready: number; acq?: string };
/** The entities you set up yourself (what the save stores). */
export function baseEntities(s: GameState): Ent[] {
  if (s.entities) return s.entities;
  const ccs = [...new Set([...(s.company ? [hqCountry(s)] : []), ...(s.offices ?? []).map((o) => cityById(o.city).cc)])];
  return ccs.map((cc, i) => ({ cc, kind: (i === 0 ? "hq" : "sub") as "hq" | "sub", opened: 0, ready: 0 }));
}
/** Every company you have, including the ones you bought. */
export function entities(s: GameState): Ent[] {
  const base = baseEntities(s);
  // [#82] a company you bought is a registered company in its own country: you can employ people there through it
  const acq = (s.subs ?? [])
    .filter((x) => x.cc && !base.some((e) => e.cc === x.cc))
    .map((x) => ({ cc: x.cc!, kind: "sub" as const, opened: x.since, ready: x.ready ?? x.since, acq: x.name }));
  return acq.length ? [...base, ...acq.filter((x, i) => acq.findIndex((y) => y.cc === x.cc) === i)] : base;
}
export const hasEntity = (s: GameState, cc: string, ready = true) => entities(s).some((e) => e.cc === cc && (!ready || e.ready <= s.day));
/** [M123] How someone is engaged (old saves: remote abroad = contractor). */
export function engOf(s: GameState, p: PLike): "employee" | "contractor" | "freelance" | "eor" {
  if (p.eng) return p.eng as never;
  return !p.founder && p.mode === "remote" && p.cc && p.cc !== officeCountry(s, p) ? "contractor" : "employee";
}
/** Where a person is employed: EOR hires in their own country; remote employees where you have an entity in their country; else their office's, else the headquarters'. */
export function workCountry(s: GameState, p: PLike) {
  if (p.cc && p.eng === "eor") return p.cc;
  if (p.cc && p.eng === "employee" && p.mode === "remote" && hasEntity(s, p.cc)) return p.cc;
  return officeCountry(s, p);
}
/** [M73][M123] Contractors and freelancers invoice you: no employer social security (they pay their own). */
export const isContractor = (s: GameState, p: PLike) => !p.founder && ["contractor", "freelance"].includes(engOf(s, p));
export const employerSS = (s: GameState, p: PLike) => {
  if (isContractor(s, p)) return 0;
  const cc = workCountry(s, p),
    r = ssRate(cc, dateOf(s).getFullYear());
  if (s.itAcc != null && cc === "RU") return RU_IT_SS; // [#80]
  return s.diia != null && cc === "UA" ? diiaSS(s, p.salary ?? 0, r) : r; // [#80]
};
/** [M71] Corporate tax so far this year, if the year ended today (with losses carried forward). */
export function citEstimate(s: GameState) {
  const yr = dateOf(s).getFullYear(),
    cc = hqCountry(s),
    c = countryOf(cc);
  const months = s.monthly.filter((m) => m.label.endsWith(" " + yr));
  const profit = months.reduce((a, m) => a + m.rev - m.cost, 0) + sumO(s.books.rev) - sumO(s.books.exp) - (s.taxLoss ?? 0);
  let rate = (cc === "RU" ? ruItCit(s, yr) : null) ?? citRate(cc, yr); // [#80] accredited IT company
  if (cc === "ES" && yr >= 2013 && (s.profitYears ?? 0) < 2) rate = 0.15;
  const kept = !!c.distributed?.(yr);
  return {
    yr,
    profit,
    rate: kept ? 0 : rate,
    tax: profit > 0 && !kept ? Math.round(profit * rate) : 0,
    country: c.l,
    kept,
    loss: s.taxLoss ?? 0,
  };
}
export const payroll = (s: GameState) =>
  s.people.reduce(
    (a, p) => a + ((p.founder && !s.company) || p.service != null ? 0 : p.salary * (p.founder ? 1 : 1 + employerSS(s, p))),
    0,
  ) +
  eorMonthly(s) +
  entitiesMonthly(s);
/** Without a business, what you move from your work account to your personal one is a transfer, not a cost. */
export const drawings = (s: GameState) => (s.company ? 0 : (s.people.find((p) => p.founder)?.salary ?? 0));
export const mrr = (s: GameState) => s.products.reduce((a, p) => a + p.mrr, 0);
/** recurring monthly costs */
/** [bot finding] The founder's own social security is booked under one key in every country ("Taxes|Social security
 * (RETA)", kept for old saves); shown as RETA only in Spain, where that is its name. */
export const SS_KEY = "Social security (RETA)";
export const ssLabel = (s: GameState) => (hqCountry(s) === "ES" ? tr("Social security (RETA)") : tr("Self-employed social security"));
export const bookLabel = (s: GameState, c: string) => (c === SS_KEY ? ssLabel(s) : tr(c));
/** the ledger lines with no other label in the code */
export const ledgerLabels = () => [tr("Depreciation (non-cash)")];
export const burn = (s: GameState) => payroll(s) + rentNow(s) + hostingNow(s) + perksMonthly(s) + cuota(s) - subletIncome(s);
export const deprMonthly = (s: GameState) => s.assets.reduce((a, x) => a + (s.day - x.day < x.life ? (x.cost / x.life) * 30 : 0), 0);

function salaryCat(s: GameState, pid: string, founder: boolean) {
  if (founder && !s.company) return "Living costs|You";
  const t = teamOf(s, pid),
    p = s.people.find((x) => x.id === pid);
  return "Salaries|" + (t ? t.name : p && isCLevel(p) ? "Leadership" : "Unassigned");
}

/** One day of recurring flows (scale = 12/365 of a month). */
export function accrueDay(s: GameState) {
  const scale = 12 / 365;
  const add = (type: "rev" | "exp", cat: string, v: number) => {
    if (!v) return;
    s.books[type][cat] = (s.books[type][cat] || 0) + v * scale;
    s.cash += (type === "rev" ? 1 : -1) * v * scale;
  };
  for (const p of s.products) {
    if (p.mrr) {
      add("rev", (p.model === "ads" ? "Advertising|" : "Subscriptions|") + p.name, p.mrr); // ads aren't subscriptions
      if (!s.company) informalIncome(s, "online:" + p.name, p.mrr * scale);
      const fee = channelFee(p, yf(s), p.mrr, productAnnualRevenue(s, p));
      if (fee > 0) add("exp", "Products|Store and platform fees", fee);
    }
    // [#98] no company: it all lands in your own account, so name it on your statement
    if (!s.company) {
      if (p.mrr) stmtAdd(s, (p.model === "ads" ? "ads|" : "sub|") + p.name, p.mrr * scale);
      const h = hostingOf(p, s);
      if (h) stmtAdd(s, "host|" + p.name, -h * scale);
    }
  }
  // only what's there: an empty work account can't pay you
  {
    const d = Math.min(drawings(s) * scale, Math.max(0, s.cash));
    s.today.drawn = Math.max(d, 0);
    if (d > 0) {
      s.cash -= d;
      s.books.fin -= d;
    }
  }
  for (const p of s.people) {
    if (p.logSal == null) p.logSal = p.salary;
    else if (p.logSal !== p.salary) {
      const w = p.logSal;
      logCareer(s, p, "pay", p.salary > w ? "Pay rise" : "Pay cut", w);
    }
    if ((p.founder && !s.company) || p.service != null) continue; // [#80] serving in the armed forces: unpaid
    p.paid = (p.paid ?? 0) + p.salary * scale;
    add("exp", salaryCat(s, p.id, !!p.founder), p.salary);
    if (!p.founder) add("exp", "Salaries|Employer social security", p.salary * employerSS(s, p));
  }
  add("exp", "People|EOR and contractor fees", eorMonthly(s)); // [M123]
  add("exp", "Admin|Local entities", entitiesMonthly(s));
  add("exp", "Office|Rent", rentNow(s));
  add("rev", "Office|Sublet income", subletIncome(s));
  add("exp", "Infrastructure|Hosting", hostingNow(s));
  add("exp", "Office|Perks running costs", perksMonthly(s));
  add("exp", "Taxes|Social security (RETA)", cuota(s));
  const dep = deprMonthly(s);
  if (dep) s.books.exp["Office|Depreciation (non-cash)"] = (s.books.exp["Office|Depreciation (non-cash)"] || 0) + dep * scale;
  s.books.days += 1;
  if (s.firstRevDay == null && (mrr(s) > 0 || s.employment)) s.firstRevDay = s.day;
}

/** Close the month on the 1st. Returns true if a month closed. */
/** [M71] Corporate income tax, once a year on the year's profit, at the headquarters country's rate (paid with the
 * year-end return; simplified to January). Sole proprietors pay personal income tax instead (not modelled here).
 * Estonia from 2000 taxes only distributed profits: nothing while you keep them in the company.
 * Spain from 2013: 15% for a new company's first two profitable years. Losses carry forward. */
export function corporateTax(s: GameState, yr: number) {
  if (!s.company || s.company.form === "sole") return;
  const months = s.monthly.filter((m) => m.label.endsWith(" " + yr));
  const profit = months.reduce((a, m) => a + preTax(m), 0) - (s.taxLoss ?? 0);
  if (profit <= 0) {
    s.taxLoss = -profit;
    return;
  }
  s.taxLoss = 0;
  const cc = hqCountry(s),
    c = countryOf(cc);
  if (c.distributed?.(yr)) {
    feed(
      s,
      "",
      feedMsg("No corporate tax in {{l}}", { l: c.l }),
      feedMsg("{{v0}} profit in {{yr}}, kept in the company: Estonia taxes profits only when they're paid out.", { v0: fmt$(profit), yr }),
    );
    return;
  }
  let rate = citRate(cc, yr);
  if (cc === "ES" && yr >= 2013 && (s.profitYears ?? 0) < 2) rate = 0.15;
  s.profitYears = (s.profitYears ?? 0) + 1;
  const tax = Math.round(profit * rate);
  spend(s, "Taxes|Corporate tax", tax, `Corporate tax ${yr} (${c.l}, ${Math.round(rate * 100)}% of ${fmt$(profit)})`);
  feed(
    s,
    "bad",
    feedMsg("Corporate tax for {{yr}}: {{v1}}", { yr, v1: fmt$(tax) }),
    feedMsg("{{v0}}% of {{v1}} profit, in {{l}}.", { v0: Math.round(rate * 100), v1: fmt$(profit), l: c.l }),
  );
}
export function closeMonth(s: GameState): boolean {
  const d = dateOf(s);
  if (d.getDate() !== 1 || s.day === 0) return false;
  const prev = new Date(d);
  prev.setDate(0);
  const label = MONTHS[prev.getMonth()] + " " + prev.getFullYear();
  const b = s.books;
  for (const [k, v] of Object.entries(b.rev))
    if (/^(Subscriptions|Employment)\||^Office\|Sublet/.test(k)) logTx(s, k, v, `Monthly total · ${label}`, "recurring");
  for (const [k, v] of Object.entries(b.exp))
    if (
      (/^(Salaries|Living costs)\|/.test(k) && k !== "Salaries|Severance") ||
      k === "Office|Rent" ||
      k === "Infrastructure|Hosting" ||
      k === "Taxes|Social security (RETA)"
    )
      logTx(s, k, -v, `Monthly total · ${label}`, "recurring");
  s.monthly.push({
    label,
    rev: sumO(b.rev),
    cost: sumO(b.exp),
    books: b,
    heads: s.people.filter((p) => !p.founder).length,
    cash: Math.round(s.cash),
    savings: Math.round(s.savings),
    mrr: Math.round(mrr(s)),
    debt: Math.round(s.loans.reduce((a, l) => a + l.bal, 0) + s.offices.reduce((a, o) => a + (o.loan?.bal ?? 0), 0)),
    day: s.day,
  });
  if (s.monthly.length > 240) s.monthly.shift(); // twenty years of months
  s.retained += sumO(b.rev) - sumO(b.exp);
  s.books = newBooks();
  if (prev.getMonth() === 11) corporateTax(s, prev.getFullYear());
  return true;
}

/** The asset side of Finance → Balance sheet, also used for company size. */
export function businessAssets(s: GameState) {
  const recv = s.receivables.filter((i) => !i.bad).reduce((a, i) => a + i.amt, 0);
  const owned = s.offices.filter((o) => o.own).reduce((a, o) => a + o.value, 0);
  const gear = s.assets.reduce((a, x) => a + Math.max(0, x.cost * (1 - (s.day - x.day) / x.life)), 0);
  return { recv, owned, gear, total: s.cash + recv + owned + gear };
}
