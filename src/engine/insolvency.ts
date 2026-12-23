// [M120] Running out of money. Business cash below zero at a month's close means that month's wages went out late
// (or in part): morale falls hard, and keeps falling while it lasts (unpaid wages are the strongest single driver of
// quitting: Griffeth, Hom & Gaertner 2000). Two month-ends in a row below zero is insolvency: Spanish law gives the
// directors two months to file (Ley Concursal, RDL 1/2020 art. 5) — raise money, borrow, cut or sell to get out of it.
// If cash is still below zero at the deadline, a court-appointed administrator winds the company up: staff are let
// go (the wage guarantee fund, FOGASA, pays what's owed them), products, offices and debts go to the creditors. A
// limited company's debts die with it; a sole trader answers with their own savings (Código Civil art. 1911).
import type { GameState } from "./types";
import { feed, fmt$, year } from "./core";
import { recordExit } from "./exits";
import { expireDecisions } from "./core";

export interface Insolv { late: number; deadline?: number; since?: number }
export const FILE_DAYS = 61;
export const insolv = (s: GameState): Insolv | null => (s.insolv && (s.insolv.late || s.insolv.deadline) ? s.insolv : null);

/** Morale from late wages (non-founders): −15 the first month, −25 from the second. */
export const lateWagesMorale = (s: GameState) => { const n = s.insolv?.late ?? 0; return n <= 0 ? 0 : n === 1 ? -15 : -25; };

/** At every month close. */
export function insolvencyMonth(s: GameState) {
  if (!s.company) { s.insolv = undefined; return; }
  const staff = s.people.filter((p) => !p.founder).length;
  if (s.cash >= 0) {
    if (insolv(s)) feed(s, "good", "Back above zero", s.insolv!.deadline ? "The company can pay its debts again: no insolvency filing. Wages go out on time." : "Wages went out on time this month.");
    s.insolv = undefined; return;
  }
  const v: Insolv = s.insolv ?? { late: 0 };
  v.late++; v.since ??= s.day; s.insolv = v;
  if (v.late === 1) feed(s, "bad", staff ? "Wages paid late" : "The company is below zero", `${s.company.name} closed the month at ${fmt$(s.cash)}.${staff ? " Salaries went out late and in part: everyone's morale drops, and keeps dropping until it's fixed." : ""} Another month-end below zero and the company is insolvent: raise money, borrow, move your own money in, pay yourself less, cut costs or sell something (Finance, Personal → Bank account).`);
  else if (!v.deadline) {
    v.deadline = s.day + FILE_DAYS;
    feed(s, "bad", `${s.company.name} is insolvent`, `Two month-ends below zero (${fmt$(s.cash)} now). The law gives you two months, until ${new Date(new Date(s.start).getTime() + v.deadline * 864e5).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}, to get back above zero: raise a round, take a loan, move your own money in, pay yourself less, cut costs or sell a product. After that an administrator winds the company up${s.company.form === "sole" ? ", and as a sole trader you answer for its debts with your own savings" : ""}.`);
  } else feed(s, "bad", "Wages late again", `${fmt$(s.cash)}. ${Math.max(0, v.deadline - s.day)} days left before the company is wound up.`);
}
/** Daily: the deadline. */
export function insolvencyDay(s: GameState) {
  const v = s.insolv; if (!v?.deadline || !s.company || s.day < v.deadline) return;
  if (s.cash >= 0) { s.insolv = undefined; feed(s, "good", "Insolvency avoided", "Cash is above zero: no filing."); return; }
  windUp(s);
}

/** The company is liquidated: everyone but you leaves, the creditors take what's left. You're a freelancer again. */
export function windUp(s: GameState): string {
  const c = s.company; if (!c) return "";
  const me = s.people.find((p) => p.founder)!, staff = s.people.filter((p) => !p.founder);
  const debt = -Math.min(0, s.cash), sole = c.form === "sole";
  for (const p of staff) recordExit(s, p, "let go", { pay: 1, reasons: [{ k: "The company was wound up", v: 0 }] });
  s.people = [me];
  s.retired = [...(s.retired ?? []), ...s.products.map((p) => ({ name: p.name, from: p.created, to: s.day, revenue: 0 }))];
  s.pastCos = [...(s.pastCos ?? []), { name: c.name, founded: c.founded, closed: s.day, staff: staff.length, products: s.products.length, debt: Math.round(debt), form: c.form }];
  s.products = []; s.offices = []; s.hq = ""; s.layout = "home";
  s.teams = [{ id: "t0", name: "Just me", color: "#ffb547", members: [me.id], alloc: [] }];
  s.orgs = []; s.jobs = []; s.inbound = []; s.offers = []; s.contracts = []; s.receivables = [];
  s.loans = []; s.loanApps = []; s.assets = []; s.kit = {}; s.perks = []; s.subs = [];
  s.budget = undefined; s.exec = undefined; s.termSheet = undefined; s.autoClients = undefined; s.cap = undefined; s.meSeat = undefined;
  me.salary = 0; me.office = undefined; me.mode = undefined;
  if (sole) s.savings -= debt;
  s.books.fin += debt; // written off (a limited company) or paid by you (a sole trader): booked so the books match the cash
  s.cv.push({ company: c.name, ctype: "Your company", from: s.myRoles?.[0]?.day ?? s.regDay ?? 0, to: s.day, why: "Wound up", roles: (s.myRoles?.length ? s.myRoles : [{ day: s.regDay ?? 0, title: "Founder" }]).map((r) => ({ ...r })) });
  s.myRoles = undefined;
  s.cash = 0; s.company = null; s.bank = false; s.insolv = undefined;
  expireDecisions(s); // questions about people and things that are gone
  // [M134] a listed company is delisted: its shares are worthless, and the cap table goes with it
  if (s.stock) { feed(s, "bad", `${s.stock.ticker} is delisted`, "Trading in the shares stopped. Shareholders get nothing back."); s.stock = undefined; }
  s.cap = undefined; s.rounds = undefined; s.lastPost = undefined;
  feed(s, "bad", `${c.name} was wound up`, `An administrator closed the company in ${year(s)}. ${staff.length ? `${staff.length} people lost their jobs (the wage guarantee fund pays what they were owed). ` : ""}${s.retired.length ? "The products and offices went to the creditors. " : ""}${sole ? `As a sole trader you answer for the debts: ${fmt$(debt)} came out of your savings.` : `It was a limited company: its ${fmt$(debt)} of debts died with it. Your savings are yours.`} You can start again: take client work, then register a new company.`);
  return `${c.name} was wound up.`;
}
