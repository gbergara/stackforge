import { feedMsg } from "../i18n/messages";
import { tr } from "../i18n/core";
/** [M65] Collecting unpaid invoices in Spain, and payment clauses for new jobs.
 *  Escalation ladder (dunning): reminder → formal demand by burofax → court claim or collections agency.
 *  - Late-payment interest between businesses: Ley 3/2004 (from 2005): ECB rate + 7pp (+8pp from 2013), plus €40
 *    per invoice from 2013 (Ley 11/2013, Directive 2011/7/EU). Before 2005: the legal interest rate (≈4.25%).
 *  - Court: before 2001 an ordinary claim needs a lawyer; from 8 Jan 2001 the "proceso monitorio" (LEC 1/2000):
 *    no lawyer or court agent needed under €2,000; the debtor has 20 days to pay, object or ignore it.
 *  - Collections agency: works on success, keeping ≈20%.
 *  Rates are rough industry figures; outcomes are drawn once when the step starts and settle on a date. */
import type { CollectionEvent, GameState, Receivable } from "./types";
import { feed, fmt$, rng, uid, year } from "./core";
import { earn, spend } from "./ledger";
import { baseRate } from "./data/finance";
import { legalCov } from "./employment";

export type Stage = "letter" | "court" | "agency";
export interface CollectionActor {
  by?: string;
  byName?: string;
  byRole?: string;
  auto?: boolean;
}
const LETTER_COST = 25,
  AGENCY_FEE = 0.2;
const days = (s: GameState, inv: Receivable) => Math.max(0, s.day - inv.due);

/** Who did a manual action: you, the founder (the staff seats are recorded by the automatic policy). */
export function manualCollectionActor(s: GameState): CollectionActor {
  const me = s.people.find((p) => p.founder);
  return { by: me?.id, byName: me?.name, auto: false };
}
/** Append a collection step/outcome to the customer's timeline (#271 format). */
export function logCollection(
  s: GameState,
  inv: Receivable,
  kind: CollectionEvent["kind"],
  ev: Omit<CollectionEvent, "id" | "day" | "invId" | "kind" | "title"> = {},
) {
  const c = s.clients[inv.client];
  if (!c) return;
  const list = (c.dunning ??= []);
  list.push({ ...ev, id: uid(s, "cl"), day: s.day, invId: inv.id, kind, title: inv.title });
  if (list.length > 120) list.splice(0, list.length - 120);
}
/** All collection events for a customer, oldest first. */
export const clientCollectionEvents = (s: GameState, client: string) => s.clients[client]?.dunning ?? [];
/** All collection events in the company, newest last. */
export function allCollectionEvents(s: GameState): (CollectionEvent & { client: string })[] {
  return Object.entries(s.clients)
    .flatMap(([client, c]) => (c.dunning ?? []).map((ev) => ({ ...ev, client })))
    .sort((a, b) => a.day - b.day || a.id.localeCompare(b.id));
}

/** What you can add to the claim: late interest, and €40 compensation from 2013. Only a registered business claims it. */
export function lateExtra(s: GameState, inv: Receivable) {
  if (!s.company) return 0;
  const y = year(s),
    rate = y < 2005 ? 4.25 : baseRate(y) + (y >= 2013 ? 8 : 7);
  return Math.round(inv.amt * (rate / 100) * (days(s, inv) / 365) + (y >= 2013 ? 40 : 0));
}
export const courtName = (s: GameState) => (year(s) < 2001 ? "Take them to court" : "Court claim (proceso monitorio)");
export function courtCost(s: GameState, inv: Receivable) {
  const discount = 1 - 0.4 * legalCov(s);
  if (year(s) < 2001) return Math.round((300 + inv.amt * 0.15) * discount); // lawyer and court agent
  return inv.amt < 2000 ? 0 : Math.round(150 * discount); // monitorio: no lawyer below €2,000; a court agent above
}
export function canChase(s: GameState, inv: Receivable, st: Stage): string {
  if (s.day <= inv.due) return tr("It isn't due yet.");
  if (inv.stage === "court" || inv.stage === "agency")
    return inv.stage === "court" ? tr("The court claim is under way.") : tr("The agency is on it.");
  if (st === "letter") {
    if (inv.stage === "letter") return tr("You already sent a formal demand.");
    if (days(s, inv) < 7) return tr("Give them a week past the due date first.");
  }
  if (st !== "letter" && days(s, inv) < 30) return tr("Usually after 30 days overdue, and after a formal demand.");
  const cost = st === "letter" ? LETTER_COST : st === "court" ? courtCost(s, inv) : 0;
  const funds = s.company ? s.cash : Math.max(0, s.cash) + Math.max(0, s.savings); // before registering, act() lends your account to work actions
  if (cost > funds) return tr("It costs {{v0}}.", { v0: fmt$(cost) });
  return "";
}

export function chase(s: GameState, id: string, st: Stage, actor?: CollectionActor): string {
  const inv = s.receivables.find((x) => x.id === id);
  if (!inv) return "";
  const why = canChase(s, inv, st);
  if (why) return why;
  const act = actor ?? manualCollectionActor(s);
  const r = rng(s),
    c = s.clients[inv.client],
    cl = inv.cl ?? {},
    legal = legalCov(s),
    extra = lateExtra(s, inv);
  inv.stage = st;
  inv.stageDay = s.day;
  if (st === "letter") {
    spend(s, "Legal & admin|Collections", LETTER_COST, `Burofax to ${inv.client}`);
    if (c) c.sat = Math.max(0, c.sat - 15);
    const p = (inv.bad ? 0.3 : 0.75) + (cl.late ? 0.1 : 0) + (cl.keep ? 0.1 : 0) + 0.15 * legal;
    inv.win = r.chance(Math.min(0.95, p));
    inv.resolve = s.day + r.int(3, 10);
    inv.extra = extra;
    logCollection(s, inv, "letter", { ...act, result: "sent", cost: LETTER_COST, extra });
    return tr("Formal demand sent to {{client}} by burofax{{v1}}.", {
      client: inv.client,
      v1: extra ? tr(", claiming {{v0}} with late interest", { v0: fmt$(inv.amt + extra) }) : "",
    });
  }
  const wasBad = inv.bad;
  if (c) {
    c.sat = 0;
    c.sued = true;
  }
  inv.pays = 1e9;
  inv.bad = false;
  inv.extra = extra;
  if (st === "agency") {
    const p = (wasBad ? 0.4 : 0.65) + (cl.keep ? 0.1 : 0);
    inv.win = r.chance(p);
    inv.resolve = s.day + r.int(30, 90);
    logCollection(s, inv, "agency", { ...act, result: "sent" });
    return tr("A collections agency is chasing {{client}}. They keep {{v1}}% of what they recover.", {
      client: inv.client,
      v1: AGENCY_FEE * 100,
    });
  }
  const cost = courtCost(s, inv);
  if (cost) spend(s, "Legal & admin|Collections", cost, `Court claim against ${inv.client}`);
  logCollection(s, inv, "court", { ...act, result: "filed", cost });
  if (year(s) < 2001) {
    inv.win = r.chance(Math.min(0.95, 0.7 + (cl.late ? 0.05 : 0) + 0.15 * legal));
    inv.resolve = s.day + r.int(180, 360);
    return tr("You sued {{client}}. A judgment takes six months to a year.", { client: inv.client });
  }
  // monitorio: the debtor pays (≈45%), ignores it and gets enforced (≈35%, recovered if solvent), or objects (≈20%, goes to trial)
  const u = r.next();
  if (u < 0.45) {
    inv.win = true;
    inv.resolve = s.day + r.int(20, 40);
  } else if (u < 0.8) {
    inv.win = r.chance(Math.min(0.95, 0.65 + 0.1 * legal));
    inv.resolve = s.day + r.int(60, 180);
  } else {
    inv.win = r.chance(Math.min(0.95, 0.75 + (cl.late ? 0.05 : 0) + 0.15 * legal));
    inv.resolve = s.day + r.int(150, 300);
  }
  return tr("Claim filed against {{client}}. The court gives them 20 days to pay or object.", { client: inv.client });
}

/** Settle any collection step that has reached its date. Returns the invoices still open. */
export function collectionsTick(s: GameState) {
  s.receivables = s.receivables.filter((inv) => {
    if (inv.resolve == null || s.day < inv.resolve) return true;
    const st = inv.stage!,
      extra = inv.extra ?? 0,
      total = inv.amt + extra,
      c = s.clients[inv.client];
    inv.resolve = undefined;
    const prior = c?.dunning
      ?.slice()
      .reverse()
      .find((e) => e.invId === inv.id && e.kind === st);
    const logActor: CollectionActor = prior
      ? { by: prior.by, byName: prior.byName, byRole: prior.byRole, auto: prior.auto }
      : { auto: true, byRole: "rule" };
    if (inv.win) {
      earn(
        s,
        "Client work|Invoices",
        total,
        `${inv.note || inv.title} · recovered${st === "court" ? " through the court" : st === "agency" ? " by the agency" : " after a burofax"}`,
        inv.sub,
        inv.client,
      );
      if (st === "agency") spend(s, "Legal & admin|Collections", Math.round(total * AGENCY_FEE), `Agency fee (${AGENCY_FEE * 100}%)`);
      logCollection(s, inv, st, {
        ...logActor,
        result: "recovered",
        amount: total,
        extra,
        cost: st === "agency" ? Math.round(total * AGENCY_FEE) : 0,
      });
      feed(
        s,
        "good",
        feedMsg("{{client}} paid", { client: inv.client }),
        feedMsg("{{v0}}{{v1}}{{v2}}.", {
          v0: fmt$(total),
          v1: extra ? feedMsg(" including {{v0}} of late interest", { v0: fmt$(extra) }) : "",
          v2: st === "agency" ? feedMsg(", minus the agency's {{v0}}", { v0: fmt$(Math.round(total * AGENCY_FEE)) }) : "",
        }),
      );
      if (c) {
        c.latePay++;
        c.paid += total; // [#178] cash received, with any late interest
      }
      return false;
    }
    if (st === "letter") {
      logCollection(s, inv, "letter", { ...logActor, result: "failed" });
      feed(
        s,
        "bad",
        feedMsg("{{client}} ignored your burofax", { client: inv.client }),
        feedMsg("Next step: a court claim or a collections agency."),
      );
      return true;
    }
    if (st === "court" && year(s) >= 2001 && inv.amt >= 2000) {
      const fee = Math.round(400 * (1 - 0.4 * legalCov(s)));
      if (fee) spend(s, "Legal & admin|Collections", fee, "Lawyer for the trial");
    }
    logCollection(s, inv, st, { ...logActor, result: "failed", amount: inv.amt });
    feed(
      s,
      "bad",
      feedMsg("{{client}} never paid", { client: inv.client }),
      st === "court"
        ? feedMsg("The court couldn't recover {{v0}}: the client has nothing to seize.", { v0: fmt$(inv.amt) })
        : feedMsg("The agency gave up on {{v0}}.", { v0: fmt$(inv.amt) }),
    );
    if (c) c.unpaid = (c.unpaid ?? 0) + 1;
    return false;
  });
}

/** [M64] Dunning: a reminder on an overdue invoice. Late payers usually pay within a week (≈60%, less for slow payers);
 * a client heading for default pays after all ≈15% of the time. Each reminder costs a little goodwill; one a fortnight. */
export function remindInvoice(s: GameState, id: string, actor?: CollectionActor): string {
  const inv = s.receivables.find((x) => x.id === id);
  if (!inv) return "";
  if (s.day <= inv.due) return tr("It isn't due yet.");
  if (inv.reminded != null && s.day - inv.reminded < 14) return tr("You reminded them recently. Give it two weeks.");
  inv.reminded = s.day;
  const c = s.clients[inv.client],
    r = rng(s),
    act = actor ?? manualCollectionActor(s);
  if (c) c.sat = Math.max(0, c.sat - 1);
  if (inv.bad) {
    if (r.chance(0.15)) {
      inv.bad = false;
      inv.pays = s.day + r.int(3, 10);
      logCollection(s, inv, "remind", { ...act, result: "paidSoon" });
      return tr("{{client}} apologised: payment in a few days.", { client: inv.client });
    }
    logCollection(s, inv, "remind", { ...act, result: "ignored" });
    return tr("{{client}} doesn't answer.", { client: inv.client });
  }
  const p = 0.6 * (c ? 0.5 + c.sat / 200 : 0.75) + (inv.cl?.late ? 0.15 : 0);
  if (r.chance(p)) {
    inv.pays = Math.min(inv.pays, s.day + r.int(2, 7));
    logCollection(s, inv, "remind", { ...act, result: "paidSoon" });
    return tr("{{client}} says the payment is on its way.", { client: inv.client });
  }
  logCollection(s, inv, "remind", { ...act, result: "willCheck" });
  return tr("{{client}} says they'll look into it.", { client: inv.client });
}

/** Payment clauses for a new job: late fees written in, or you keep the code until you're paid. A client who owes you
 * money accepts more readily, and can be asked to settle the old invoice first. */
export function owedBy(s: GameState, client: string) {
  return s.receivables.filter((i) => i.client === client && s.day > i.due && i.stage !== "court" && i.stage !== "agency");
}
export function askClause(s: GameState, offerId: string, kind: "late" | "keep" | "settle"): string {
  const g = s.offers.find((x) => x.id === offerId);
  if (!g) return "";
  g.cl ??= {};
  g.neg.c ??= {};
  if (g.neg.c[kind]) return "";
  g.neg.c[kind] = true;
  const r = rng(s),
    owes = owedBy(s, g.client),
    c = s.clients[g.client],
    weak = owes.length > 0 || (c?.unpaid ?? 0) > 0;
  const say = (m: string) => {
    g.replies.push(m);
    return m;
  };
  if (kind === "settle") {
    if (!owes.length) return "";
    const p = owes.some((i) => i.bad) ? 0.4 : 0.75;
    if (!r.chance(p)) return say("“We'll sort that out, but separately.”");
    for (const inv of owes) {
      earn(s, "Client work|Invoices", inv.amt, `${inv.note || inv.title} · paid before the new job`, inv.sub, inv.client);
      if (s.clients[inv.client]) s.clients[inv.client].paid += inv.amt; // [#178]
    }
    s.receivables = s.receivables.filter((i) => !owes.includes(i));
    return say(`“Fair enough. We've just paid the ${fmt$(owes.reduce((a, i) => a + i.amt, 0))} we owed you.”`);
  }
  const p = kind === "late" ? (weak ? 0.9 : 0.65) : (weak ? 0.75 : 0.4) - (g.big ? 0.2 : 0);
  if (!r.chance(p)) {
    g.patience = Math.max(0, g.patience - 0.1);
    return say(kind === "late" ? "“We don't sign that kind of clause.”" : "“We need the code when it's delivered, not later.”");
  }
  g.cl[kind] = true;
  return say(kind === "late" ? "“OK, late fees in the contract.”" : "“Fine: you hand over the code once we've paid.”");
}
