// [#279] CFO / Finance integration and footprint review: after an acquisition (and periodically), compare the real
// numbers of every office — rent, desks used and free, lease break fees, acquisition leases, coworking desk counts,
// same-city overlaps, cheaper market listings — with relocation candidates from the existing relocation model.
// Options are suggestions only: every action goes through the normal office/relocation action and consent rules.
import type { GameState, Person } from "./types";
import type { Action } from "./actions";
import { cityById } from "./data/offices";
import { roleOf } from "./data/people";
import { feed, firstName, fmt$ } from "./core";
import { feedMsg } from "../i18n/messages";
import { tr } from "../i18n/core";
import { leaderSkill, seatHolder } from "./exec";
import {
  desksUsed,
  letWaitWeeks,
  marketLetRent,
  occupants,
  officeCap,
  officeLoanFor,
  deskNeed,
  officeMonthly,
  roomIn,
  whyCantLet,
} from "./offices";
import { needsMove } from "./relocation";
import { homeCity } from "./homes";
import { permitFor } from "./permits";
import { recordMaEvent } from "./maHistory";
import { FEATURES } from "./features";
import { relocationCandidates, type RelocCandidate, type RelocConfidence, type RelocFlag, type RelocRisk } from "./relocationReview";

export const FOOTPRINT_REVIEW_DAYS = 182;
export const FOOTPRINT_SKIP_DAYS = 182;
export const FOOTPRINT_DISMISS_DAYS = 365;
export const FOOTPRINT_MAX_OPTIONS = 10;

export interface FootprintReviewState {
  last?: number;
  /** an acquisition just happened, waiting to be reviewed */
  afterAcq?: number;
  /** office the acquisition added, highlighted in the integration review */
  acquired?: string;
  acqDay?: number;
  acqOffice?: string;
  /** name of the acquired company whose integration is being reviewed */
  acqTarget?: string;
  hiddenUntil?: number;
  dismissed?: Record<string, number>;
}
export type FootprintLevel = "conservative" | "balanced" | "aggressive";
export type FootprintKind = "leave" | "sell" | "list" | "desks" | "growDesks" | "merge" | "move" | "market" | "buy" | "exitBlocked";

export interface FootprintOption {
  key: string;
  kind: FootprintKind;
  level: FootprintLevel;
  score: number;
  officeId?: string;
  otherOfficeId?: string;
  listingId?: string;
  candidate?: RelocCandidate;
  action?: Action;
  monthlySaving: number;
  annualSaving: number;
  oneTimeCost: number;
  paybackMonths: number;
  cashIn?: number;
  people?: number;
  freeDesks?: number;
  desks?: number;
  desksTo?: number;
  monthlyCost?: number;
  rentPerDesk?: number;
  breakFee?: number;
  leaseTo?: number;
  waitWeeks?: number;
  ask?: number;
  listingName?: string;
  listingRent?: number;
  listingPrice?: number;
  listingDesks?: number;
  risk?: RelocRisk;
  flags?: RelocFlag[];
}

export interface FootprintReview {
  advisor: Person;
  seat: string;
  skill: number;
  confidence: RelocConfidence;
  day: number;
  integration: boolean;
  integrationTarget?: string;
  focusOfficeId?: string;
  options: FootprintOption[];
  totalAnnualSaving: number;
  totalOneTime: number;
}

const confidenceOf = (skill: number): RelocConfidence => (skill >= 75 ? "confident" : skill >= 50 ? "fairly sure" : "a hunch");
const levelRank: Record<FootprintLevel, number> = { conservative: 0, balanced: 1, aggressive: 2 };

/** The CFO if the seat is held, else the best finance person (accountant/manager). No finance person, no review. */
export function financeAdvisor(s: GameState): { p: Person; seat: string; skill: number } | null {
  if (!s.company) return null;
  const h = seatHolder(s, "finance");
  if (h.who) return { p: h.who, seat: "CFO", skill: leaderSkill(h.who) };
  const f = s.people
    .filter((p) => !p.founder && roleOf(p.role).d === "finance" && !p.notice)
    .sort((a, b) => leaderSkill(b) - leaderSkill(a))[0];
  return f ? { p: f, seat: "Finance team", skill: leaderSkill(f) } : null;
}

/** Called when an acquisition adds an office: opens an integration review immediately when a finance advisor exists. */
export function footprintAfterAcquisition(s: GameState, officeId?: string, targetName?: string) {
  if (!FEATURES.cfoFootprintReview) return;
  const st = (s.footprintReview ??= {});
  st.afterAcq = s.day;
  st.acquired = officeId;
  st.acqTarget = targetName;
  st.hiddenUntil = undefined;
  footprintReviewTick(s);
}

/** Build the current footprint/integration review from real numbers; null if hidden, dismissed or no finance advisor. */
export function footprintReview(s: GameState): FootprintReview | null {
  if (!FEATURES.cfoFootprintReview) return null;
  const st = s.footprintReview;
  if (!st || st.last == null) return null;
  if (st.hiddenUntil != null && s.day < st.hiddenUntil) return null;
  const adv = financeAdvisor(s);
  if (!adv) return null;
  const skill = adv.skill,
    dismissed = st.dismissed ?? {},
    focus = st.acqOffice,
    options: FootprintOption[] = [];
  const push = (o: Omit<FootprintOption, "score"> & { score?: number }) => {
    const key = o.key;
    if (dismissed[key] != null && s.day - dismissed[key] < FOOTPRINT_DISMISS_DAYS) return;
    const score = o.score ?? Math.max(0, o.annualSaving) * 0.8 - o.oneTimeCost;
    if (score <= 0 && o.kind !== "growDesks" && o.kind !== "exitBlocked") return;
    options.push({ ...o, score: score + (o.officeId && o.officeId === focus ? 1_000_000 : 0) });
  };
  // Relocation candidates from offices that are expensive, underused, acquired, or the focus of an acquisition.
  const moves = relocationCandidates(s, skill, adv.p.id),
    usedMove = new Set<string>(),
    moveDestIds = new Set<string>(),
    freeByDest = new Map<string, number>();
  let addedMoves = 0;
  const monthlyPerDesk = (x: (typeof s.offices)[number]) => officeMonthly(s, x) / Math.max(1, x.desks);
  const cheapestPerDesk = Math.min(...s.offices.filter((x) => x.desks > 0).map(monthlyPerDesk));
  for (const c of moves) {
    if (addedMoves >= 6 || usedMove.has(c.pid)) continue;
    const src = c.fromOfficeId ? s.offices.find((x) => x.id === c.fromOfficeId) : undefined;
    const cap = src ? officeCap(s, src) : 0,
      used = src ? desksUsed(s, src) : 0;
    const expensive = !!src && cheapestPerDesk > 0 && monthlyPerDesk(src) > cheapestPerDesk * 1.5;
    const interesting =
      src && (src.id === focus || (cap > 0 && used / cap <= 0.8) || (src.leaseTo != null && src.leaseTo - s.day < 365) || expensive);
    if (!interesting) continue;
    const dest = s.offices.find((x) => x.id === c.officeId),
      destFree = freeByDest.get(c.officeId) ?? (dest ? roomIn(s, dest) : 0);
    if (destFree < c.deskNeeded - 1e-9) continue;
    usedMove.add(c.pid);
    addedMoves++;
    moveDestIds.add(c.officeId);
    freeByDest.set(c.officeId, destFree - c.deskNeeded);
    push({
      key: `move:${c.pid}:${c.officeId}`,
      kind: "move",
      level: c.risk === "low" ? "conservative" : c.risk === "medium" ? "balanced" : "aggressive",
      officeId: src?.id,
      otherOfficeId: c.officeId,
      candidate: c,
      action: { t: "relocate", id: c.pid, office: c.officeId, salary: c.offer } as never,
      monthlySaving: c.savingMonth,
      annualSaving: c.savingYear,
      oneTimeCost: c.oneTime,
      paybackMonths: c.paybackMonths,
      risk: c.risk,
      flags: c.flags,
    });
  }
  const mergedSources = new Set<string>();
  for (const o of s.offices) {
    const ppl = occupants(s, o),
      used = desksUsed(s, o),
      monthly = officeMonthly(s, o),
      others = s.offices.filter((x) => x !== o),
      roomOthers = others.reduce((a, x) => a + Math.max(0, officeCap(s, x) - desksUsed(s, x)), 0),
      needed = ppl.reduce((a, p) => a + (p.mode === "remote" ? 0 : p.mode === "hybrid" ? 0.5 : 1), 0),
      nonRemote = ppl.filter((p) => p.mode !== "remote").length,
      usedRatio = used / Math.max(1, o.desks),
      empty = nonRemote === 0,
      perDesk = monthly / Math.max(1, o.desks),
      expensive = cheapestPerDesk > 0 && perDesk > cheapestPerDesk * 1.5,
      breakFee = !o.own && o.leaseTo != null && s.day < o.leaseTo ? o.rent * 3 : 0,
      saleNet = o.own ? Math.round(o.value * 0.95 - (o.loan?.bal ?? 0)) : 0;
    // coworking desk contraction / expansion
    if (o.kind === "cowork") {
      const minDesks = Math.max(1, Math.ceil(used) + (o.sublet?.desks ?? 0));
      if (o.desks > minDesks) {
        const saving = (o.desks - minDesks) * o.rent;
        push({
          key: `desks:${o.id}:${minDesks}`,
          kind: "desks",
          level: "conservative",
          officeId: o.id,
          action: { t: "setDesks", id: o.id, n: minDesks } as never,
          monthlySaving: saving,
          annualSaving: saving * 12,
          oneTimeCost: 0,
          paybackMonths: 0,
          desks: o.desks,
          desksTo: minDesks,
          monthlyCost: monthly,
        });
      } else if (roomIn(s, o) < -0.01 && o.desks < (o.maxDesks ?? 12)) {
        const add = Math.min((o.maxDesks ?? 12) - o.desks, Math.max(1, Math.ceil(-roomIn(s, o)))),
          cost = add * o.rent;
        push({
          key: `growDesks:${o.id}:${o.desks + add}`,
          kind: "growDesks",
          level: "balanced",
          officeId: o.id,
          action: { t: "setDesks", id: o.id, n: o.desks + add } as never,
          monthlySaving: -cost,
          annualSaving: -cost * 12,
          oneTimeCost: 0,
          paybackMonths: 0,
          desks: o.desks,
          desksTo: o.desks + add,
          monthlyCost: monthly,
          score: 500 - cost,
        });
      }
    }
    // empty office: list for rent
    if (
      o.kind === "office" &&
      !o.sublet &&
      !o.letting &&
      !moveDestIds.has(o.id) &&
      empty &&
      s.hq !== o.id &&
      !(o.renoUntil && s.day < o.renoUntil) &&
      whyCantLet(s, o) === ""
    ) {
      const ask = marketLetRent(s, o),
        wait = letWaitWeeks(s, o, ask),
        net = ask - monthly;
      if (net > 0)
        push({
          key: `list:${o.id}`,
          kind: "list",
          level: "conservative",
          officeId: o.id,
          action: { t: "listForRent", id: o.id, ask } as never,
          monthlySaving: net,
          annualSaving: net * 12,
          oneTimeCost: 0,
          paybackMonths: 0,
          ask,
          waitWeeks: wait,
          monthlyCost: monthly,
        });
    }
    // empty or underused office: leave / sell only when everyone can stay local without a relocation (or is remote)
    if (
      !o.sublet &&
      !moveDestIds.has(o.id) &&
      s.offices.length > 1 &&
      (empty || usedRatio <= 0.5 || expensive || (focus === o.id && usedRatio <= 0.8))
    ) {
      const dests = others
        .filter((x) => !x.sublet?.whole)
        .slice()
        .sort((a, b) => roomIn(s, b) - roomIn(s, a));
      const free = new Map(dests.map((x) => [x.id, Math.max(0, officeCap(s, x) - desksUsed(s, x))]));
      let canLeave = needed <= roomOthers + 1e-9;
      for (const p of canLeave ? ppl : []) {
        if (p.mode === "remote") continue;
        const need = deskNeed(p.mode),
          to = dests.find((x) => !needsMove(s, p, x.id) && (free.get(x.id) ?? 0) >= need - 1e-9);
        if (!to) {
          canLeave = false;
          break;
        }
        free.set(to.id, (free.get(to.id) ?? 0) - need);
      }
      const level: FootprintLevel = breakFee > Math.max(1, monthly) * 12 ? "aggressive" : empty ? "conservative" : "balanced";
      if (canLeave) {
        push({
          key: `${o.own ? "sell" : "leave"}:${o.id}`,
          kind: o.own ? "sell" : "leave",
          level,
          officeId: o.id,
          action: { t: "leaveOffice", id: o.id } as never,
          monthlySaving: monthly,
          annualSaving: monthly * 12,
          oneTimeCost: breakFee,
          paybackMonths: breakFee > 0 ? Math.ceil(breakFee / Math.max(1, monthly)) : 0,
          cashIn: o.own ? saleNet : o.deposit || undefined,
          breakFee,
          leaseTo: o.leaseTo,
          people: nonRemote,
          desks: o.desks,
          monthlyCost: monthly,
        });
      } else if (!empty) {
        push({
          key: `exitBlocked:${o.id}`,
          kind: "exitBlocked",
          level: "balanced",
          officeId: o.id,
          monthlySaving: monthly,
          annualSaving: monthly * 12,
          oneTimeCost: breakFee,
          paybackMonths: breakFee > 0 ? Math.ceil(breakFee / Math.max(1, monthly)) : 0,
          people: ppl.length,
          freeDesks: others.reduce((a, x) => a + Math.max(0, officeCap(s, x) - desksUsed(s, x)), 0),
          breakFee,
          leaseTo: o.leaseTo,
          desks: o.desks,
          monthlyCost: monthly,
          score: monthly * 12 - breakFee - 1000,
        });
      }
    }
    // same-city consolidation after a merger
    for (const x of others) {
      if (x.city !== o.city || o.id > x.id || moveDestIds.has(o.id) || moveDestIds.has(x.id)) continue;
      const options: { from: typeof o; to: typeof o; ppl: typeof ppl; monthly: number; breakFee: number; founderStuck: boolean }[] = [];
      for (const [from, to] of [
        [o, x],
        [x, o],
      ] as const) {
        const pFrom = occupants(s, from);
        if (!pFrom.length || pFrom.some((p) => p.founder && homeCity(s) !== to.city)) continue;
        const needFrom = pFrom.filter((p) => p.mode !== "remote").reduce((a, p) => a + (p.mode === "hybrid" ? 0.5 : 1), 0);
        if (needFrom > roomIn(s, to) + 1e-9) continue;
        options.push({
          from,
          to,
          ppl: pFrom,
          monthly: officeMonthly(s, from),
          breakFee: !from.own && from.leaseTo != null && s.day < from.leaseTo ? from.rent * 3 : 0,
          founderStuck: false,
        });
      }
      if (!options.length) continue;
      // prefer emptying the more expensive office, and only one consolidation per source office
      const best = options.sort(
        (a, b) => b.monthly - a.monthly || occupants(s, b.to).length - occupants(s, a.to).length || roomIn(s, b.to) - roomIn(s, a.to),
      )[0];
      if (mergedSources.has(best.from.id)) continue;
      mergedSources.add(best.from.id);
      push({
        key: `merge:${best.from.id}:${best.to.id}`,
        kind: "merge",
        level: "balanced",
        officeId: best.from.id,
        otherOfficeId: best.to.id,
        action: { t: "moveEveryone", from: best.from.id, to: best.to.id } as never,
        monthlySaving: best.monthly,
        annualSaving: best.monthly * 12,
        oneTimeCost: best.breakFee,
        paybackMonths: best.breakFee > 0 ? Math.ceil(best.breakFee / Math.max(1, best.monthly)) : 0,
        breakFee: best.breakFee,
        leaseTo: best.from.leaseTo,
        people: best.ppl.length,
        desks: best.from.desks,
        monthlyCost: best.monthly,
      });
    }
    // cheaper market listing in the same city (step 1: lease it; then move people and close/sell the old office)
    if (monthly > 0 && used > 0 && !o.sublet && !moveDestIds.has(o.id)) {
      const currentPerDesk = monthly / Math.max(1, o.desks);
      for (const l of s.officeMarket.filter((x) => x.expires > s.day && x.city === o.city)) {
        const need = Math.max(1, Math.ceil(used));
        if (l.kind === "cowork") {
          if (l.desks < need) continue;
          const rent = l.rent * need,
            perDesk = l.rent;
          if (perDesk >= currentPerDesk * 0.75 || rent >= monthly * 0.85) continue;
          const saving = monthly - rent,
            oneTime = breakFee;
          if (saving > 0)
            push({
              key: `market:${o.id}:${l.id}`,
              kind: "market",
              level: "balanced",
              officeId: o.id,
              listingId: l.id,
              listingName: l.name,
              listingRent: l.rent,
              listingPrice: l.price,
              listingDesks: l.desks,
              rentPerDesk: perDesk,
              action: { t: "leaseOffice", id: l.id, desks: need } as never,
              monthlySaving: saving,
              annualSaving: saving * 12,
              oneTimeCost: oneTime,
              paybackMonths: oneTime > 0 ? Math.ceil(oneTime / Math.max(1, saving)) : 0,
              breakFee,
              monthlyCost: monthly,
            });
        } else {
          if (l.desks < need) continue;
          const perDesk = l.rent / l.desks;
          if (perDesk >= currentPerDesk * 0.75 || l.rent >= monthly * 0.85) continue;
          const saving = monthly - l.rent,
            deposit = l.rent * 2,
            oneTime = deposit + breakFee;
          if (saving > 0)
            push({
              key: `market:${o.id}:${l.id}`,
              kind: "market",
              level: "balanced",
              officeId: o.id,
              listingId: l.id,
              listingName: l.name,
              listingRent: l.rent,
              listingPrice: l.price,
              listingDesks: l.desks,
              rentPerDesk: perDesk,
              action: { t: "leaseOffice", id: l.id } as never,
              monthlySaving: saving,
              annualSaving: saving * 12,
              oneTimeCost: oneTime,
              paybackMonths: oneTime > 0 ? Math.ceil(oneTime / Math.max(1, saving)) : 0,
              breakFee,
              monthlyCost: monthly,
            });
          if (l.price > 0 && s.cash > l.price * 0.35) {
            const loan = officeLoanFor(s, l, 0.4, 15);
            if (loan.ok) {
              const ownMonthly = (loan.loan ? loan.pay : 0) + Math.round((l.price * 0.006) / 12),
                ownSaving = monthly - ownMonthly;
              if (ownSaving > 0)
                push({
                  key: `buy:${o.id}:${l.id}`,
                  kind: "buy",
                  level: "aggressive",
                  officeId: o.id,
                  listingId: l.id,
                  listingName: l.name,
                  listingPrice: l.price,
                  listingRent: l.rent,
                  listingDesks: l.desks,
                  rentPerDesk: perDesk,
                  action: { t: "buyOffice", id: l.id, down: 0.4, years: 15 } as never,
                  monthlySaving: ownSaving,
                  annualSaving: ownSaving * 12,
                  oneTimeCost: loan.upfront,
                  paybackMonths: Math.ceil(loan.upfront / Math.max(1, ownSaving)),
                  cashIn: undefined,
                  monthlyCost: monthly,
                  score: ownSaving * 12 * 3 - loan.upfront,
                });
            }
          }
        }
      }
    }
  }
  options.sort((a, b) => b.score - a.score || b.annualSaving - a.annualSaving);
  const picked = options.slice(0, FOOTPRINT_MAX_OPTIONS);
  if (!picked.length) return null;
  const totalAnnualSaving = picked.reduce((a, x) => a + Math.max(0, x.annualSaving), 0),
    totalOneTime = picked.reduce((a, x) => a + x.oneTimeCost, 0);
  return {
    advisor: adv.p,
    seat: adv.seat,
    skill,
    confidence: confidenceOf(skill),
    day: st.last,
    integration: st.acqDay != null && s.day - st.acqDay <= 365,
    integrationTarget: st.acqTarget,
    focusOfficeId: focus,
    options: picked,
    totalAnnualSaving,
    totalOneTime,
  };
}

/** After an acquisition, or every ~six months: the CFO/Finance team reviews the footprint and sends one mail. */
export function footprintReviewTick(s: GameState) {
  if (!FEATURES.cfoFootprintReview || !s.company) return;
  const st = (s.footprintReview ??= {});
  const pending = st.afterAcq != null;
  if (!pending) {
    if (st.hiddenUntil != null && s.day < st.hiddenUntil) return;
    if (st.last != null && s.day - st.last < FOOTPRINT_REVIEW_DAYS) return;
  }
  const adv = financeAdvisor(s);
  if (!adv) return;
  const acq = pending && st.acquired ? st.acquired : undefined;
  if (pending) {
    st.acqDay = s.day;
    st.acqOffice = st.acquired;
  } else if (st.acqDay != null && s.day - st.acqDay > 365) {
    st.acqDay = undefined;
    st.acqOffice = undefined;
    st.acqTarget = undefined;
  }
  st.last = s.day;
  delete st.afterAcq;
  delete st.acquired;
  const review = footprintReview(s);
  if (!review) return;
  const top = review.options[0],
    who = `${firstName(review.advisor)} (${review.seat})`,
    focus = acq ? s.offices.find((o) => o.id === acq) : undefined,
    focusName = (acq ? st.acqTarget : undefined) ?? focus?.name;
  feed(
    s,
    "",
    focusName ? feedMsg("Integration review: {{name}}", { name: focusName }) : feedMsg("Footprint review", {}),
    feedMsg(
      "{{who}} found {{n}} footprint option{{v1}}: first {{what}}, about {{v2}} a month; one-time cost {{v3}}. Open Finance for the plan and alternatives.",
      {
        who,
        n: review.options.length,
        v1: review.options.length === 1 ? "" : "s",
        what: optionHeadline(top, s),
        v2: fmt$(Math.abs(top.monthlySaving)),
        v3: fmt$(review.totalOneTime),
      },
    ),
    undefined,
    feedMsg("{{name}} ({{seat}})", { name: review.advisor.name, seat: review.seat }),
  );
}

function optionHeadline(o: FootprintOption, s: GameState): string {
  const off = o.officeId ? s.offices.find((x) => x.id === o.officeId) : undefined;
  switch (o.kind) {
    case "leave":
      return tr("leave {{office}}", { office: off?.name ?? tr("the office") });
    case "sell":
      return tr("sell {{office}}", { office: off?.name ?? tr("the office") });
    case "list":
      return tr("list {{office}} for rent", { office: off?.name ?? tr("the office") });
    case "desks":
      return tr("give back {{n}} coworking desks", { n: (o.desks ?? 0) - (o.desksTo ?? 0) });
    case "growDesks":
      return tr("add {{n}} coworking desks", { n: (o.desksTo ?? 0) - (o.desks ?? 0) });
    case "merge": {
      const to = o.otherOfficeId ? s.offices.find((x) => x.id === o.otherOfficeId) : undefined;
      return tr("consolidate {{from}} into {{to}}", { from: off?.name ?? "", to: to?.name ?? "" });
    }
    case "move":
      return tr("move {{name}} to {{city}}", {
        name: o.candidate?.name.split(" ")[0] ?? "",
        city: o.candidate ? tr(cityById(o.candidate.destCity).l) : "",
      });
    case "market":
    case "buy":
      return o.kind === "market"
        ? tr("lease cheaper {{name}}", { name: o.listingName ?? tr("office") })
        : tr("buy cheaper {{name}}", { name: o.listingName ?? tr("office") });
    case "exitBlocked":
      return tr("close {{office}} after moving people out", { office: off?.name ?? tr("the office") });
  }
}

/** State needed to tell what a footprint action actually did (the action only returns a translated message). */
export interface FootprintBefore {
  officeExists: boolean;
  officePeople: number;
  officeDesks?: number;
  listingExists: boolean;
}
export function footprintBefore(s: GameState, o: FootprintOption): FootprintBefore {
  const office = o.officeId ? s.offices.find((x) => x.id === o.officeId) : undefined;
  return {
    officeExists: !!office,
    officePeople: office ? occupants(s, office).length : 0,
    officeDesks: office?.desks,
    listingExists: !!o.listingId && s.officeMarket.some((x) => x.id === o.listingId),
  };
}
export function footprintStatus(s: GameState, o: FootprintOption, before: FootprintBefore): "done" | "declined" | "pending" | "blocked" {
  switch (o.kind) {
    case "move": {
      const c = o.candidate,
        p = c ? s.people.find((x) => x.id === c.pid) : undefined;
      if (!c || !p) return "blocked";
      if (p.relocNo != null && p.relocNo === s.day) return "declined";
      if (permitFor(s, p.id)) return "pending";
      if (p.city === c.destCity || p.office === c.officeId) return "done";
      return "blocked";
    }
    case "leave":
    case "sell":
      return s.offices.some((x) => x.id === o.officeId) ? "blocked" : "done";
    case "list": {
      const x = s.offices.find((z) => z.id === o.officeId);
      return x?.letting ? "done" : "blocked";
    }
    case "desks":
    case "growDesks": {
      const x = s.offices.find((z) => z.id === o.officeId);
      return x && x.desks === o.desksTo ? "done" : "blocked";
    }
    case "merge": {
      const x = s.offices.find((z) => z.id === o.officeId);
      return !x || occupants(s, x).length < before.officePeople ? "done" : "blocked";
    }
    case "market":
    case "buy":
      return o.listingId && s.officeMarket.some((l) => l.id === o.listingId) ? "blocked" : "done";
    case "exitBlocked":
      return "blocked";
  }
}
/** Record a CFO/Finance footprint decision and its outcome in the permanent M&A history (#276). */
export function recordFootprintOutcome(s: GameState, o: FootprintOption, status: "done" | "declined" | "pending" | "blocked") {
  const fe = s.footprintReview,
    integration = fe?.acqDay != null && s.day - fe.acqDay <= 365,
    office = o.officeId ? s.offices.find((x) => x.id === o.officeId) : undefined;
  recordMaEvent(s, {
    kind: "footprint",
    targetName: o.candidate?.name ?? o.listingName ?? office?.name,
    targetId: o.candidate?.pid,
    acqTarget: integration ? fe?.acqTarget : undefined,
    optionKey: o.key,
    optionKind: o.kind,
    level: o.level,
    status,
    officeId: o.officeId,
    otherOfficeId: o.otherOfficeId,
    listingId: o.listingId,
    monthlySaving: o.monthlySaving,
    oneTimeCost: o.oneTimeCost,
  });
}

/** Dismiss one option or hide the footprint review for six months. */
export function footprintReviewAction(s: GameState, op: "skip" | "dismiss", key?: string): string {
  if (!FEATURES.cfoFootprintReview || !s.company) return "";
  const st = (s.footprintReview ??= {});
  if (op === "skip") {
    st.hiddenUntil = s.day + FOOTPRINT_SKIP_DAYS;
    st.last = s.day;
    return tr("Footprint reviews hidden for six months.");
  }
  if (key) {
    if (!footprintReview(s)?.options.some((o) => o.key === key)) return "";
    st.dismissed ??= {};
    st.dismissed[key] = s.day;
    for (const [k, d] of Object.entries(st.dismissed)) if (s.day - d > FOOTPRINT_DISMISS_DAYS) delete st.dismissed[k];
    return tr("Option dismissed.");
  }
  return "";
}

/** The three variants: conservative only, balanced through balanced, aggressive all options. */
export function footprintOptionsByLevel(review: FootprintReview, level: FootprintLevel): FootprintOption[] {
  return review.options.filter((o) => levelRank[o.level] <= levelRank[level]);
}
