import { dropRefs } from "./people";
import { feedMsg } from "../i18n/messages";
import { recordMaEvent } from "./maHistory";
import { tr } from "../i18n/core";
// [M120] Running out of money. Business cash below zero at a month's close means that month's wages went out late
// (or in part): morale falls hard, and keeps falling while it lasts (unpaid wages are the strongest single driver of
// quitting: Griffeth, Hom & Gaertner 2000). Two month-ends in a row below zero is insolvency: Spanish law gives the
// directors two months to file (Ley Concursal, RDL 1/2020 art. 5) — raise money, borrow, cut or sell to get out of it.
// If cash is still below zero at the deadline, a court-appointed administrator winds the company up: staff are let
// go (the wage guarantee fund, FOGASA, pays what's owed them), products, offices and debts go to the creditors. A
// limited company's debts die with it, except the loans you guaranteed yourself; a sole trader answers with their own
// savings (Código Civil art. 1911; a personal guarantee, the fianza of art. 1822, survives the company).
import type { GameState } from "./types";
import { feed, fmt$, year } from "./core";
import { isGuaranteed } from "./finance";
import { recordExit } from "./exits";
import { expireDecisions } from "./core";

export interface Insolv {
  late: number;
  deadline?: number;
  since?: number;
}
export const FILE_DAYS = 61;
export const insolv = (s: GameState): Insolv | null => (s.insolv && (s.insolv.late || s.insolv.deadline) ? s.insolv : null);

/** Morale from late wages (non-founders): −15 the first month, −25 from the second. */
export const lateWagesMorale = (s: GameState) => {
  const n = s.insolv?.late ?? 0;
  return n <= 0 ? 0 : n === 1 ? -15 : -25;
};

/** The company is liquidated: everyone but you leaves, the creditors take what's left. You're a freelancer again. */
export function windUp(s: GameState): string {
  const hqCity = s.offices.find((o) => o.id === s.hq)?.city; // [#100] for the CV
  const c = s.company;
  if (!c) return "";
  const me = s.people.find((p) => p.founder)!,
    staff = s.people.filter((p) => !p.founder);
  const debt = -Math.min(0, s.cash),
    sole = c.form === "sole";
  for (const p of staff) recordExit(s, p, "let go", { pay: 1, reasons: [{ k: "The company was wound up", v: 0 }] });
  s.people = [me];
  for (const p of staff) dropRefs(s, p); // [#212]
  s.retired = [
    ...(s.retired ?? []),
    ...s.products.map((p) => ({ name: p.name, from: p.created, to: s.day, revenue: Math.round(p.revenue) })), // what each earned stays on record
  ];
  s.pastCos = [
    ...(s.pastCos ?? []),
    {
      name: c.name,
      founded: c.founded,
      closed: s.day,
      staff: staff.length,
      products: s.products.length,
      debt: Math.round(debt),
      form: c.form,
      // [#169] the company's own history goes with it: the next company starts with clean statements and job counts
      monthly: s.monthly,
      gigHist: s.gigHist,
      gigsDone: s.gigsDone,
      clientWork: Object.values(s.clients).reduce(
        (a, k) => ({
          paid: a.paid + k.paid,
          gigs: a.gigs + k.gigs,
          onTime: a.onTime + k.onTime,
          late: a.late + k.late,
          cancelled: a.cancelled + (k.cancelled ?? 0),
        }),
        { paid: 0, gigs: 0, onTime: 0, late: 0, cancelled: 0 },
      ),
    },
  ];
  s.monthly = [];
  s.gigHist = [];
  s.gigsDone = 0;
  // clients remember you (satisfaction, when you last worked together), but the tallies belong to the old company
  for (const k of Object.values(s.clients)) Object.assign(k, { gigs: 0, paid: 0, days: 0, onTime: 0, late: 0, cancelled: 0, latePay: 0 });
  s.products = [];
  s.offices = [];
  s.hq = "";
  s.layout = "home";
  s.teams = [{ id: "t0", name: "Just me", color: "#ffb547", members: [me.id], alloc: [] }];
  s.orgs = [];
  s.jobs = [];
  s.inbound = [];
  s.offers = [];
  s.contracts = [];
  s.receivables = [];
  s.loans = s.loans.filter((l) => isGuaranteed(s, l));
  const owed = s.loans.reduce((a, l) => a + l.bal, 0); // yours to repay, from your own account
  s.loanApps = [];
  s.assets = [];
  s.kit = {};
  s.perks = [];
  for (const x of (s.subs ?? []).filter((v) => v.kind !== "outsourcing"))
    recordMaEvent(s, {
      kind: "closed",
      targetId: x.id,
      targetName: x.name,
      targetCc: x.cc,
      targetCity: x.city,
      founded: x.founded,
      what: x.what,
      price: 0,
      rev: x.rev,
      heads: x.heads,
      products: x.products,
      subId: x.id,
      status: "closed",
    });
  s.subs = [];
  s.budget = undefined;
  s.exec = undefined;
  s.termSheet = undefined;
  s.autoClients = undefined;
  s.cap = undefined;
  s.meSeat = undefined;
  me.salary = 0;
  me.office = undefined;
  me.mode = undefined;
  if (sole) s.savings -= debt;
  s.books.fin += debt; // written off (a limited company) or paid by you (a sole trader): booked so the books match the cash
  s.cv.push({
    company: c.name,
    ctype: "Your company",
    from: s.myRoles?.[0]?.day ?? s.regDay ?? 0,
    to: s.day,
    why: "Wound up",
    roles: (s.myRoles?.length ? s.myRoles : [{ day: s.regDay ?? 0, title: "Founder" }]).map((r) => ({ ...r })),
    city: hqCity,
  });
  s.myRoles = undefined;
  s.cash = 0;
  s.company = null;
  s.bank = false;
  s.insolv = undefined;
  expireDecisions(s); // questions about people and things that are gone
  // [M134] a listed company is delisted: its shares are worthless, and the cap table goes with it
  if (s.stock) {
    feed(
      s,
      "bad",
      feedMsg("{{ticker}} is delisted", { ticker: s.stock.ticker }),
      feedMsg("Trading in the shares stopped. Shareholders get nothing back."),
    );
    s.stock = undefined;
  }
  s.cap = undefined;
  s.rounds = undefined;
  s.lastPost = undefined;
  feed(
    s,
    "bad",
    feedMsg("{{name}} was wound up", { name: c.name }),
    feedMsg(
      "An administrator closed the company in {{v0}}. {{v1}}{{v2}}{{v3}}{{v4}} You can start again: take client work, then register a new company.",
      {
        v0: year(s),
        v1: staff.length
          ? feedMsg("{{length}} people lost their jobs (the wage guarantee fund pays what they were owed). ", { length: staff.length })
          : "",
        v2: s.retired.length ? feedMsg("The products and offices went to the creditors. ") : "",
        v3: sole
          ? feedMsg("As a sole trader you answer for the debts: {{v0}} came out of your savings.", { v0: fmt$(debt) })
          : feedMsg("It was a limited company: its {{v0}} of debts died with it. Your savings are yours.", { v0: fmt$(debt) }),
        v4: owed
          ? feedMsg(" You still owe {{v0}} on loans you signed for yourself: the payments now come out of your own account.", {
              v0: fmt$(owed),
            })
          : "",
      },
    ),
  );
  return tr("{{name}} was wound up.", { name: c.name });
}
