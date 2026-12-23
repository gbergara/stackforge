// [M97] Property history: a ledger of what happened to each office, home and rental you have had, and its value
// month by month (the market-index valuation the game already uses). Built by comparing each property with
// yesterday's snapshot, so every path (buying, leasing, renovating, tenants, selling) is recorded the same way.
import type { GameState } from "./types";
import { dateOf, fmt$ } from "./core";
import { cityById, condOf } from "./data/offices";
import { HOMES } from "./data/life";
import { label, propMonth } from "./property";
import { officeMonthly } from "./offices";

export interface PropEv {
  d: number;
  t: string;
  v?: number;
}
/** Money a property moved, from when tracking began: up = paid upfront (down payment, taxes, deposit), reno =
 * renovations, run = rent or mortgage + upkeep (+ owner costs and tax for rentals), inc = rent received from tenants,
 * back = what came back at the end (net sale after the mortgage, or the deposit). */
export interface PropCF {
  up: number;
  reno: number;
  run: number;
  inc: number;
  back: number;
  from: number /** started after the property was acquired: the purchase isn't included */;
  part?: boolean;
}
export interface PropRec {
  cf?: PropCF;
  id: string;
  name: string;
  kind: "office" | "cowork" | "home" | "rental";
  city?: string;
  ev: PropEv[];
  vals: [number, number][];
  closed?: number;
  snap?: Record<string, unknown>;
}

const MAXV = 240;
function rec(s: GameState, id: string, name: string, kind: PropRec["kind"], city?: string): PropRec {
  const h = (s.propHist ??= {});
  return (h[id] ??= { id, name, kind, city, ev: [], vals: [] });
}
const ev = (s: GameState, r: PropRec, t: string, v?: number, d = s.day) => {
  r.ev.push({ d, t, ...(v != null ? { v: Math.round(v) } : {}) });
  if (r.ev.length > 120) r.ev.splice(0, r.ev.length - 120);
};
/** the latest ledger amount today whose note mentions this place (to price a renovation or a sale) */
const paidToday = (s: GameState, cat: string, name: string) => {
  for (let i = s.ledger.length - 1; i >= 0 && s.ledger[i].day >= s.day - 1; i--)
    if (s.ledger[i].cat === cat && s.ledger[i].note.includes(name)) return Math.abs(s.ledger[i].amt);
  return undefined;
};

const cfOf = (s: GameState, r: PropRec) => (r.cf ??= { up: 0, reno: 0, run: 0, inc: 0, back: 0, from: s.day });
/** the latest personal-account amount today whose note mentions this place */
const ptxToday = (s: GameState, start: string, name: string) => {
  for (let i = s.ptx.length - 1; i >= 0 && s.ptx[i].day >= s.day - 1; i--)
    if (s.ptx[i].note.startsWith(start) && s.ptx[i].note.includes(name)) return Math.abs(s.ptx[i].amt);
  return 0;
};
const DAY = 12 / 365;
export function propHistTick(s: GameState) {
  const monthStart = dateOf(s).getDate() === 1;
  const seen = new Set<string>();
  // offices
  for (const o of s.offices) {
    const id = "o:" + o.id,
      cityL = cityById(o.city).l;
    seen.add(id);
    const r = rec(s, id, `${o.name}, ${cityL}`, o.kind === "cowork" ? "cowork" : "office", o.city),
      p = r.snap ?? {};
    const now = {
      own: o.own,
      cond: o.cond,
      rent: o.rent,
      desks: o.desks,
      sub: o.sublet ? `${o.sublet.who}|${o.sublet.rent}|${o.sublet.whole ? 1 : 0}` : "",
      let: o.letting?.ask ?? 0,
      loan: !!o.loan,
    };
    if (!r.snap) {
      const c = cfOf(s, r);
      c.up += (paidToday(s, "Office|Property purchase", o.name) ?? 0) + (paidToday(s, "Office|Deposits", o.name) ?? 0);
    } else if (!r.cf) r.cf = { up: 0, reno: 0, run: 0, inc: 0, back: 0, from: s.day, part: true };
    if (r.snap && r.cf) {
      r.cf.run += officeMonthly(s, o) * DAY;
      if (o.sublet) r.cf.inc += o.sublet.rent * DAY;
    }
    if (!r.snap)
      ev(
        s,
        r,
        o.own
          ? `Bought for ${fmt$(o.value)}${o.loan ? `, with a mortgage of ${fmt$(o.loan.bal)}` : ""}`
          : o.kind === "cowork"
            ? `Took ${o.desks} coworking desks at ${fmt$(o.rent)}/desk`
            : `Leased at ${fmt$(o.rent)} a month`,
        o.own ? o.value : o.rent,
        (o as { since?: number }).since ?? s.day,
      );
    else {
      if (now.own && !p.own) ev(s, r, `Bought for ${fmt$(o.value)}`, o.value);
      if (now.cond > (p.cond as number) + 2) {
        const c = paidToday(s, "Office|Renovation", o.name);
        ev(s, r, `Renovated: now ${condOf(o.cond).l.toLowerCase()}${c ? ` (cost ${fmt$(c)})` : ""}`, c);
        if (r.cf && c) r.cf.reno += c;
      }
      if (now.rent !== p.rent && !o.own && o.kind !== "cowork")
        ev(s, r, `Rent ${now.rent > (p.rent as number) ? "up" : "down"} to ${fmt$(o.rent)} a month`, o.rent);
      if (o.kind === "cowork" && now.desks !== p.desks) ev(s, r, `${now.desks} desks (was ${p.desks})`);
      if (now.sub !== p.sub) {
        if (o.sublet)
          ev(
            s,
            r,
            o.sublet.whole
              ? `Let whole to ${o.sublet.who} at ${fmt$(o.sublet.rent)} a month`
              : `${o.sublet.who} sublets ${o.sublet.desks} desks at ${fmt$(o.sublet.rent)} a month`,
            o.sublet.rent,
          );
        else ev(s, r, `${String(p.sub).split("|")[0]} moved out`);
      }
      if (now.let && now.let !== p.let) ev(s, r, `Listed for rent at ${fmt$(now.let)} a month`, now.let);
      if (p.loan && !now.loan && o.own) ev(s, r, "Mortgage paid off");
    }
    r.snap = now;
    r.closed = undefined;
    r.name = `${o.name}, ${cityL}`;
    if (monthStart || !r.vals.length) {
      r.vals.push([s.day, o.own ? o.value : o.kind === "cowork" ? o.rent * o.desks : o.rent]);
      if (r.vals.length > MAXV) r.vals.shift();
    }
  }
  // rentals you own (buy-to-let and old homes kept)
  for (const pr of s.props ?? []) {
    const id = "p:" + pr.id;
    seen.add(id);
    const r = rec(s, id, label(pr), "rental", pr.city),
      p = r.snap ?? {};
    const now = { ten: pr.tenant ? `${pr.tenant.rent}|${pr.tenant.since}` : "", arr: pr.tenant?.arrears ?? 0, loan: !!pr.loan };
    if (!r.snap) cfOf(s, r).up += ptxToday(s, "Bought", label(pr));
    else if (!r.cf) r.cf = { up: 0, reno: 0, run: 0, inc: 0, back: 0, from: s.day, part: true };
    if (r.snap && r.cf && dateOf(s).getDate() === 1) {
      const m = propMonth(s, pr);
      r.cf.inc += m.rent;
      r.cf.run += m.costs + m.pay + m.tax;
    }
    if (!r.snap)
      ev(
        s,
        r,
        pr.paid
          ? `Bought for ${fmt$(pr.paid)}${pr.loan ? `, mortgage ${fmt$(pr.loan.bal)}` : ""}`
          : `Kept as a rental (worth ${fmt$(pr.value)})`,
        pr.paid || pr.value,
        pr.since ?? s.day,
      );
    else {
      if (now.ten !== p.ten) {
        if (pr.tenant) ev(s, r, `New tenant at ${fmt$(pr.tenant.rent)} a month`, pr.tenant.rent);
        else ev(s, r, (p.arr as number) > 0 ? "Eviction went through" : "Tenant moved out");
      }
      if (now.arr > 0 && !(p.arr as number)) ev(s, r, "Tenant stopped paying");
      if (p.loan && !now.loan) ev(s, r, "Mortgage paid off");
    }
    r.snap = now;
    r.closed = undefined;
    if (monthStart || !r.vals.length) {
      r.vals.push([s.day, pr.value]);
      if (r.vals.length > MAXV) r.vals.shift();
    }
  }
  // your home
  {
    const h = s.home,
      id = `h:${h.id}:${h.since}`;
    seen.add(id);
    const hl = HOMES.find((x) => x.id === h.id)?.l.split(",")[0] ?? "Home";
    const r = rec(s, id, `${h.own ? "Your home" : "Rented home"}: ${hl}${h.area ? ` in ${h.area}` : ""}`, "home", h.city);
    if (!r.snap)
      ev(
        s,
        r,
        h.own ? `Bought for ${fmt$(h.value)}${h.loan ? `, mortgage ${fmt$(h.loan.bal)}` : ""}` : "Moved in (renting)",
        h.own ? h.value : undefined,
        h.since ?? s.day,
      );
    else if (r.snap.loan && !h.loan && h.own) ev(s, r, "Mortgage paid off");
    r.snap = { loan: !!h.loan };
    r.closed = undefined;
    if (h.own && (monthStart || !r.vals.length)) {
      r.vals.push([s.day, h.value]);
      if (r.vals.length > MAXV) r.vals.shift();
    }
  }
  // gone since yesterday: sold, lease ended, moved out
  for (const r of Object.values(s.propHist ?? {}))
    if (!seen.has(r.id) && r.closed == null) {
      const nm = r.name.split(",")[0],
        sold = r.kind === "office" ? paidToday(s, "Office|Property sale", nm) : undefined;
      if (r.cf)
        r.cf.back +=
          r.kind === "office"
            ? (sold ?? 0) + (paidToday(s, "Office|Deposits returned", nm) ?? 0)
            : r.kind === "rental"
              ? ptxToday(s, "Sold", r.name)
              : 0;
      ev(
        s,
        r,
        r.kind === "home"
          ? "Moved out"
          : r.kind === "rental"
            ? "Sold"
            : r.snap?.own
              ? `Sold${sold ? ` (${fmt$(sold)} to you after 5% fees and the mortgage)` : ""}`
              : "Gave it up",
        sold,
      );
      r.closed = s.day;
    }
}
