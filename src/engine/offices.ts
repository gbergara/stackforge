import { feedMsg, renderMessage, type FeedMessage, type FeedText } from "../i18n/messages";
import { kept, tr } from "../i18n/core";
import { CNAME } from "./data/people";
import { POOL } from "./data/people";
// [M58] The office market: listings to rent or buy, branches, renovations and subletting.
import type { Person, GameState, Office, OfficeListing } from "./types";
import { person, fmt$, rng, uid, year } from "./core";
import { CITIES, HOME_CITY, M2_PER_DESK, REAL_SPACES, citiesIn, cityById, condOf } from "./data/offices";
import { interp } from "./data/life";
import { annuity } from "./life";
import { pickOsmBuilding } from "./data/osm";
import { cityAreas } from "./data/districts";

const yf = (s: GameState) => year(s) + (s.day % 365) / 365;
export const cycle = (s: GameState, city: string) => interp(cityById(city).cycle, yf(s));
export const rentM2 = (s: GameState, city: string) => cityById(city).rent * cycle(s, city);
export const priceM2 = (s: GameState, city: string) => cityById(city).price * cycle(s, city);
export const deskRent = (s: GameState, city: string) => Math.round((cityById(city).desk * cycle(s, city)) / 5) * 5;

/** People an office holds now: desks, minus sublet desks, halved while builders are in. */
export const officeCap = (s: GameState, o: Office) =>
  Math.max(0, Math.floor((o.desks - (o.sublet?.desks ?? 0)) * (o.renoUntil && s.day < o.renoUntil ? 0.5 : 1)));
export const occupants = (s: GameState, o: Office) => s.people.filter((p) => (p.office ?? hq(s)?.id) === o.id);
/** [M73] Desks a person needs: on-site 1, hybrid 0.5 (two hybrid people share a desk, hot-desking), remote 0. */
export const deskNeed = (mode?: string) => (mode === "remote" ? 0 : mode === "hybrid" ? 0.5 : 1);
export const desksUsed = (s: GameState, o: Office) => occupants(s, o).reduce((a, p) => a + deskNeed(p.mode), 0);
export const desksUsedAll = (s: GameState) => s.people.reduce((a, p) => a + deskNeed(p.mode), 0);
/** Move people out of over-full offices into ones with free desks (older saves seated every hire at HQ). */
export function rebalanceSeats(s: GameState): string[] {
  const moved: string[] = [];
  for (const o of s.offices) {
    while (desksUsed(s, o) > officeCap(s, o) + 1e-9) {
      const p = occupants(s, o)
        .filter((x) => !x.founder && deskNeed(x.mode) > 0)
        .pop();
      const to = p && s.offices.find((x) => x !== o && officeCap(s, x) - desksUsed(s, x) >= deskNeed(p.mode));
      if (!p || !to) break;
      p.office = to.id;
      moved.push(`${p.name} → ${to.name}`);
    }
  }
  return moved;
}
/** [#298] Where automatic hiring looks: preferred countries first, avoided countries skipped. */
export function hiringPrefs(s: GameState): { prefer: string[]; avoid: string[] } {
  const ok = (cc: unknown): cc is string => typeof cc === "string" && /^[A-Z]{2}$/.test(cc);
  const prefer = [...new Set((s.hiringPrefs?.prefer ?? []).filter(ok))],
    avoid = [...new Set((s.hiringPrefs?.avoid ?? []).filter((cc) => ok(cc) && !prefer.includes(cc)))];
  return { prefer, avoid };
}
export function hiringCountryAllowed(s: GameState, cc: string) {
  const p = hiringPrefs(s);
  return !p.avoid.includes(cc) && (!p.prefer.length || p.prefer.includes(cc));
}
export interface HirePlacement {
  office?: string;
  remote: "onsite" | "hybrid" | "remote";
  from?: string;
}
const officeCc = (o: Office) => cityById(o.city).cc;
/** [#298] Where an automatic job or incoming hire lands: preferred/allowed office with room, else remote (targeting a
 * preferred country when set). With no preference, the old rule holds: asked office, HQ, any office with room, remote. */
export function autoHirePlacement(s: GameState, mode: "onsite" | "hybrid" | "remote", want?: string): HirePlacement {
  const prefs = hiringPrefs(s);
  if (mode === "remote")
    return { remote: "remote", office: undefined, from: prefs.prefer.length ? prefs.prefer.find((cc) => !!CNAME[cc]) : undefined };
  if (prefs.prefer.length || prefs.avoid.length) {
    const allowed = officesWithRoom(s, mode).filter((o) => hiringCountryAllowed(s, officeCc(o)));
    if (allowed.length) return { remote: mode, office: allowed[0].id };
    if (prefs.prefer.length) return { remote: "remote", from: prefs.prefer.find((cc) => !!CNAME[cc]) };
    return { remote: "remote" };
  }
  const need = deskNeed(mode),
    w = want ? s.offices.find((o) => o.id === want) : hq(s);
  if (w && roomIn(s, w) >= need - 1e-9) return { remote: mode, office: w.id };
  const room = officesWithRoom(s, mode);
  return room.length ? { remote: mode, office: room[0].id } : { remote: "remote" };
}
/** Default office for manual job forms: first preferred/allowed with room, else first allowed, else HQ. */
export function defaultHireOffice(s: GameState, mode: "onsite" | "hybrid" | "remote", want?: string): string {
  const place = autoHirePlacement(s, mode, want);
  if (place.office) return place.office;
  const allowed = s.offices.filter((o) => !o.sublet?.whole && hiringCountryAllowed(s, officeCc(o)));
  return allowed.find((o) => roomIn(s, o) >= deskNeed(mode) - 1e-9)?.id ?? allowed[0]?.id ?? s.hq ?? "";
}

/** The office for a new hire: the one asked for if it has room, then preferred/allowed offices, then HQ/any. */
export function seatFor(s: GameState, mode: string | undefined, want?: string): string | undefined {
  const need = deskNeed(mode),
    fits = (o: Office) => officeCap(s, o) - desksUsed(s, o) >= need - 1e-9,
    prefs = hiringPrefs(s);
  if (!want && (prefs.prefer.length || prefs.avoid.length)) {
    const allowed = s.offices.filter((o) => hiringCountryAllowed(s, officeCc(o)));
    return (allowed.find(fits) ?? allowed[0])?.id;
  }
  const pref = [s.offices.find((o) => o.id === want), hq(s), ...s.offices].filter((o): o is Office => !!o);
  return (pref.find(fits) ?? pref[0])?.id;
}
/** [#136] Seat a new hire: at a desk if one is free; with no free desk anywhere, hybrid where half a desk is left, else
 * remote (as when an office closes, [M120]), never at a desk that is full or let to a tenant. */
export function seatNew(s: GameState, p: Person, want?: string) {
  const id = seatFor(s, p.mode, want),
    o = s.offices.find((x) => x.id === id);
  p.office = id;
  if (!o) {
    const prefs = hiringPrefs(s);
    if (!p.founder && p.mode !== "remote" && (prefs.prefer.length || prefs.avoid.length)) {
      p.mode = "remote";
      (p.log ??= []).push({ d: s.day, k: "mode", t: "Now works remote (no allowed hiring office)", sal: p.salary });
    }
    return;
  }
  if (p.founder) return;
  const mine = s.people.includes(p) ? deskNeed(p.mode) : 0,
    free = officeCap(s, o) - (desksUsed(s, o) - mine);
  if (free >= deskNeed(p.mode) - 1e-9) return;
  const was = p.mode,
    to = free >= 0.5 - 1e-9 && was !== "remote" ? "hybrid" : "remote";
  p.mode = to;
  (p.log ??= []).push({ d: s.day, k: "mode", t: `Now works ${to} (no free desk when they joined)`, sal: p.salary });
}
/** [#75] An office's name: the player's own if they gave one, else the listing's ("150 m² office floor, Stare Miasto"). */
export const officeName = (o: { name: string; label?: string }) => o.label || o.name;
/** Office, city and country: "Office · City, Country". */
export function officePlace(o: Office): FeedMessage {
  const c = cityById(o.city);
  return feedMsg("{{office}} · {{city}}, {{country}}", { office: officeName(o), city: feedMsg(c.l), country: CNAME[c.cc] ?? c.cc });
}
export const hq = (s: GameState) => s.offices.find((o) => o.id === s.hq) ?? s.offices[0];
/** Founder works from home until there's an office. */
export const capacityAll = (s: GameState) => (s.offices.length ? s.offices.reduce((a, o) => a + officeCap(s, o), 0) : 1);
/** Monthly running cost of an office: rent, or mortgage + property tax (IBI ≈ 0.4%/yr) + upkeep. */
export function officeMonthly(_s: GameState, o: Office) {
  if (!o.own) return o.kind === "cowork" ? o.desks * o.rent : o.rent;
  return (o.loan?.pay ?? 0) + Math.round((o.value * 0.006) / 12);
}
export const officesMonthly = (s: GameState) => s.offices.reduce((a, o) => a + officeMonthly(s, o), 0);
export const subletIncome = (s: GameState) => s.offices.reduce((a, o) => a + (o.sublet ? o.sublet.rent : 0), 0);
/** Morale from the place you work: coworking +2, own office +4, ± condition. */
export function officeMorale(s: GameState, pid: string) {
  const p = person(s, pid);
  const o = s.offices.find((x) => x.id === (p?.office ?? s.hq)) ?? hq(s);
  if (!o || p?.mode === "remote") return 0;
  const reno = o.renoUntil && s.day < o.renoUntil ? -3 : 0;
  const m = (o.kind === "cowork" ? 2 : 4) + Math.round((o.cond - 60) / 10) + reno;
  return p?.mode === "hybrid" ? Math.round(m / 2) : m;
}

// ---------- listings ----------
const STREETS: Record<string, string[]> = {
  iev: ["Podil", "Pechersk", "Lukianivka", "Poznyaky"],
  lwo: ["Old Town", "Pidzamche", "Halytskyi"],
  hrk: ["Centre", "Nauky Avenue", "Pushkinska", "Kholodna Hora"],
  bcn: ["Poblenou", "Eixample", "Gràcia", "22@", "Sants"],
  mad: ["Chamberí", "Salamanca", "Malasaña", "Castellana"],
  vlc: ["Ruzafa", "El Carmen", "Benimaclet"],
  lis: ["Chiado", "Alcântara", "Marvila"],
  ber: ["Kreuzberg", "Mitte", "Friedrichshain"],
  lon: ["Shoreditch", "Soho", "King's Cross"],
  par: ["Le Marais", "Sentier", "Bastille"],
  krk: ["Kazimierz", "Zabłocie"],
  blr: ["Koramangala", "Indiranagar", "Whitefield"],
  mex: ["Roma Norte", "Polanco", "Condesa"],
  bue: ["Palermo", "San Telmo", "Puerto Madero"],
};
/** [#314] Neighbourhood names for an office listing: real districts first, then curated streets, then localized generic areas. */
export const listingAreas = (city: string) => cityAreas(city, cityById(city).cc, STREETS);
const weightedCity = (r: ReturnType<typeof rng>, not: string) => {
  const cs = CITIES.filter((x) => x.id !== not),
    w = cs.map((c) => (POOL[c.cc] ?? 0.3) / Math.max(1, citiesIn(c.cc).length)),
    tot = w.reduce((a, b) => a + b, 0);
  let x = r.next() * tot;
  for (let i = 0; i < cs.length; i++) {
    x -= w[i];
    if (x <= 0) return cs[i].id;
  }
  return cs[0].id;
};
/** [#76] Real coworking spaces in the cities you live or work in, once they exist, unless already listed or yours. */
export function realListings(s: GameState): OfficeListing[] {
  const y = year(s),
    near = new Set([hq(s)?.city ?? s.home?.city ?? HOME_CITY, s.home?.city, ...s.offices.map((o) => o.city)]);
  return REAL_SPACES.filter(
    (x) => y >= x.from && near.has(x.city) && !s.officeMarket.some((l) => l.name === x.name) && !s.offices.some((o) => o.name === x.name),
  ).map((x) => ({
    id: uid(s, "ol"),
    city: x.city,
    kind: "cowork" as const,
    name: x.name,
    m2: x.desks * 6,
    desks: x.desks,
    cond: x.cond,
    rent: Math.round(deskRent(s, x.city) / 5) * 5,
    price: 0,
    expires: s.day + 35,
    url: x.url,
  }));
}
export function makeListing(s: GameState, city?: string, kind?: "cowork" | "office"): OfficeListing {
  const l = makeListing0(s, city, kind),
    r = rng(s);
  l.since = s.day;
  if (r.chance(0.08)) {
    const d = Math.round(r.range(0.08, 0.25) * 100) / 100;
    l.hot = d;
    l.rent = Math.round((l.rent * (1 - d * 0.6)) / 10) * 10;
    l.price = Math.round((l.price * (1 - d)) / 1000) * 1000;
    l.expires = s.day + r.int(7, 18);
  } // [M122] motivated sellers
  return l;
}
/** Kept in English in the name of a listing, and shown with tx(). */
const OFFICE_KINDS = [kept("office floor"), kept("loft"), kept("studio office"), kept("former warehouse"), kept("corner office")];
function makeListing0(s: GameState, city?: string, kind?: "cowork" | "office"): OfficeListing {
  const r = rng(s);
  const home = hq(s)?.city ?? s.home?.city ?? HOME_CITY;
  // [M122] most listings are near you: your city, then your country, then the world weighted by talent-pool size
  const c =
    city ??
    (r.chance(0.65)
      ? home
      : r.chance(0.5)
        ? (r.pick(citiesIn(cityById(home).cc).filter((x) => x.id !== home)) ?? r.pick(CITIES)).id
        : weightedCity(r, home));
  const k = kind ?? (r.chance(s.people.length < 4 ? 0.6 : 0.3) ? "cowork" : "office");
  const cond = Math.round(Math.max(20, Math.min(98, r.gauss(62, 18))));
  const area = r.pick(listingAreas(c));
  if (k === "cowork") {
    const desks = r.int(2, 12);
    return {
      id: uid(s, "ol"),
      osmId: pickOsmBuilding(c, `${k}:${area}:${cond}`, "office")?.id,
      city: c,
      kind: k,
      area,
      name: `${r.pick(["The Hive", "Nest", "Loft", "Hub", "Commons", "Garage"])} ${area}`,
      m2: desks * 6,
      desks,
      cond,
      rent: Math.round((deskRent(s, c) * condOf(cond).f) / 5) * 5,
      price: 0,
      expires: s.day + r.int(20, 50),
    };
  }
  const desks = r.pick([8, 12, 16, 20, 30, 45, 60]),
    m2 = desks * M2_PER_DESK,
    f = condOf(cond).f;
  return {
    id: uid(s, "ol"),
    osmId: pickOsmBuilding(c, `${k}:${m2}:${area}`, "office")?.id,
    city: c,
    kind: k,
    area,
    name: `${m2} m² ${r.pick(OFFICE_KINDS)}, ${area}`,
    m2,
    desks,
    cond,
    rent: Math.round((m2 * rentM2(s, c) * f) / 50) * 50,
    price: Math.round((m2 * priceM2(s, c) * f) / 1000) * 1000,
    expires: s.day + r.int(25, 70),
  };
}
/** [M90] Market rent for the whole office: local rent per m² × size × condition (a renovated office lets for more). */
export const marketLetRent = (s: GameState, o: Office) => Math.round((rentM2(s, o.city) * o.m2 * condOf(o.cond).f) / 50) * 50;
/** Expected weeks to find a tenant at this asking rent (1 / weekly hazard). */
export const letWaitWeeks = (s: GameState, o: Office, ask: number) =>
  1 / Math.min(0.6, 0.1 * Math.pow(ask / marketLetRent(s, o), -5) * Math.min(1.4, cycle(s, o.city)));
export function whyCantLet(s: GameState, o: Office): string {
  if (o.kind === "cowork") return tr("Coworking desks can't be let.");
  if (o.sublet?.whole) return o.own ? tr("It's already let.") : tr("It's already sublet.");
  if (o.sublet && !o.sublet.flex) return tr("{{who}} sublets desks there: end that first.", { who: o.sublet.who });
  if (o.renoUntil && s.day < o.renoUntil) return tr("Wait for the builders to finish.");
  const n = occupants(s, o).filter((p) => p.mode !== "remote").length;
  if (n)
    return tr("{{n}} {{v1}} there. Move them to another office first (or make them remote).", {
      n,
      v1: n === 1 ? tr("person works") : tr("people work"),
    });
  if (s.hq === o.id) return tr("It's your headquarters: make another office HQ first.");
  return "";
}
/** Once an office has a tenant, every other pending offer for it (whole office or desks) is declined at once. */
export function declineOfficeOffers(s: GameState, id: string, why: FeedText) {
  for (const f of s.feed)
    if (
      f.choices &&
      !f.done &&
      f.choices.some(
        (c) =>
          (c.action.t === "letOffice" && (c.action as { id: string }).id === id) ||
          (c.action.t === "sublet" && (c.action as { office: string }).office === id),
      )
    ) {
      f.done = true;
      f.expired = true;
      f.read = true;
      f.textMsg = feedMsg("{{message}} — Declined: {{why}}.", { message: f.textMsg ?? f.text, why });
      f.text = renderMessage(f.textMsg);
    }
}
/** Commercial mortgage: at least 40% down, 5–20 years; the bank wants the payment under 40% of monthly revenue. */
export const OFFICE_LTV = 0.6;
export function officeLoanFor(s: GameState, l: { price: number }, down = 0.4, years = 15) {
  down = Math.max(1 - OFFICE_LTV, Math.min(1, down));
  const loan = Math.round(l.price * (1 - down)),
    rate =
      interp(
        [
          [1998, 6.5],
          [2003, 4.5],
          [2008, 6.5],
          [2013, 5],
          [2016, 3],
          [2021, 2.5],
          [2023, 5],
          [2025, 4.2],
        ],
        yf(s),
      ) / 100;
  const pay = loan ? Math.round(annuity(loan, rate, years * 12)) : 0;
  const upfront = Math.round(l.price * down + l.price * 0.1); // ITP/AJD + notary ≈ 10%
  const revenue = s.monthly.slice(-3).reduce((a, m) => a + m.rev, 0) / Math.max(1, Math.min(3, s.monthly.length)) || 0;
  const ok = pay <= revenue * 0.4;
  return {
    loan,
    rate,
    pay,
    upfront,
    down,
    years,
    ok,
    revenue,
    why: ok
      ? ""
      : tr("The bank wants the payment ({{v0}}) under 40% of monthly revenue ({{v1}}).", { v0: fmt$(pay), v1: fmt$(Math.round(revenue)) }),
  };
}
export const RENO = {
  light: { l: "Refresh: paint, lights, furniture", perM2: 120, days: 21, to: 75 },
  full: { l: "Full renovation: floors, AC, acoustics", perM2: 380, days: 60, to: 95 },
} as const;
export const renoCost = (s: GameState, o: Office, k: keyof typeof RENO) =>
  Math.round((o.m2 * RENO[k].perM2 * Math.pow(1.025, yf(s) - 1998)) / 100) * 100;

/** [M94] A commercial agent's search fee: about one month's rent of a 50 m² office there (a fixed retainer; success fees are the landlord's). */
export const agentFee = (s: GameState, cc: string, city?: string) => {
  const cs = city ? [cityById(city)] : citiesIn(cc);
  return cs.length ? Math.max(150, Math.round((50 * Math.min(...cs.map((c) => rentM2(s, c.id)))) / 50) * 50) : 0;
};

/** Desks already promised by pending work-permit moves and hires for this office. A pending move keeps the
 * person at their old office until the permit is granted, so without this reservation several offers could
 * claim the same free desk. */
export function pendingSeatDesks(s: GameState, o: Office): number {
  let n = 0;
  for (const pm of s.permits ?? []) {
    if (pm.kind === "move" && pm.office === o.id) {
      const p = s.people.find((x) => x.id === pm.pid);
      if (p) n += deskNeed(p.mode === "remote" ? "onsite" : p.mode);
    } else if (pm.kind === "hire" && pm.hire && pm.hire.mode !== "remote" && (pm.hire.office ?? s.hq) === o.id) {
      n += deskNeed(pm.hire.mode);
    }
  }
  return n;
}
/** [M119] Free desks in an office after the people there, the on-site/hybrid posts already hiring for it, and
 * pending permit hires/moves already promised a desk. */
export function roomIn(s: GameState, o: Office): number {
  if (o.sublet?.whole) return 0;
  const pending = (s.jobs ?? [])
    .filter((j) => j.remote !== "remote" && (j.office ?? s.hq) === o.id)
    .reduce((a, j) => a + deskNeed(j.remote) * (j.count ?? 1), 0);
  return officeCap(s, o) - desksUsed(s, o) - pending - pendingSeatDesks(s, o);
}
/** Offices with room for one more person working this way, most room first. */
export const officesWithRoom = (s: GameState, mode: string) =>
  s.offices.filter((o) => roomIn(s, o) >= deskNeed(mode) - 1e-9).sort((a, b) => roomIn(s, b) - roomIn(s, a));
