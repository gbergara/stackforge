import { feedMsg, renderMessage, type FeedMessage, type FeedText } from "../i18n/messages";
import { kept, locale, tr } from "../i18n/core";
import { hasEntity } from "./ledger";
import { CNAME } from "./data/people";
import { deptCap, suggestAsk } from "./hr";
import { dealFind } from "./hr";
import { NAMES, POOL } from "./data/people";
import { ensureEntity } from "./employment";
import { livesIn, needsMove } from "./relocation";
// [M58] The office market: listings to rent or buy, branches, renovations and subletting.
import type { Person, GameState, Office, OfficeListing } from "./types";
import { person, feed, fmt$, rng, uid, year } from "./core";
import { CITIES, HOME_CITY, M2_PER_DESK, REAL_SPACES, citiesIn, cityById, condOf } from "./data/offices";
import { interp } from "./data/life";
import { PREPAY_FEE, annuity, prepay } from "./life";
import { homeCity, officeNearHome } from "./homes";
import { pickOsmBuilding } from "./data/osm";
import { cityAreas } from "./data/districts";
import { spend, earn, financing } from "./ledger";
import { officeValue, propertyTips, valuationMonth } from "./valuation";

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
/** [M120] Your first office: people move in while it has desks (you first, then on-site, then hybrid); whoever
 * doesn't fit keeps working from home, as they did, now as remote. */
export function moveInFirst(s: GameState, o: Office) {
  const order = [...s.people].sort((a, b) => (b.founder ? 1 : 0) - (a.founder ? 1 : 0) || deskNeed(b.mode) - deskNeed(a.mode));
  for (const p of order) p.office = undefined;
  const left: string[] = [];
  for (const p of order) {
    p.office = o.id;
    if (p.founder || officeCap(s, o) - desksUsed(s, o) >= -1e-9) continue;
    p.mode = "remote";
    (p.log ??= []).push({ d: s.day, k: "mode", t: "Now works remote (no desk for them yet)", sal: p.salary });
    left.push(p.name);
  }
  if (left.length)
    feed(
      s,
      "",
      feedMsg("{{length}} {{v1}} working from home", {
        length: left.length,
        v1: left.length === 1 ? feedMsg("person keeps") : feedMsg("people keep"),
      }),
      feedMsg("{{name}} has room for {{v1}}. {{v2}}{{v3}} work remote until you have desks for them (their card → Works).", {
        name: o.name,
        v1: officeCap(s, o),
        v2: left.slice(0, 6).join(", "),
        v3: left.length > 6 ? feedMsg(" and {{v0}} more", { v0: left.length - 6 }) : "",
      }),
    );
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
/** Localized country name for messages and cards (Intl region names, fallback to CNAME). */
export function countryName(cc: string): string {
  try {
    return new Intl.DisplayNames([locale()], { type: "region" }).of(cc) ?? tr(CNAME[cc] ?? cc);
  } catch {
    return tr(CNAME[cc] ?? cc);
  }
}
/** Office, city and country: "Office · City, Country". */
export function officePlace(o: Office): FeedMessage {
  const c = cityById(o.city);
  return feedMsg("{{office}} · {{city}}, {{country}}", { office: officeName(o), city: feedMsg(c.l), country: CNAME[c.cc] ?? c.cc });
}
/** [#75] Name an office; an empty name goes back to the listing's. */
export function nameOffice(s: GameState, id: string, label: string): string {
  const o = s.offices.find((x) => x.id === id);
  if (!o) return "";
  const v = label.trim().slice(0, 40);
  o.label = v && v !== o.name ? v : undefined;
  return "";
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
/** Keep the old three-stage layout (used by the office view and perks) in step with the HQ. */
export function syncLayout(s: GameState) {
  const h = hq(s);
  s.layout = !h ? "home" : h.kind === "cowork" ? "cowork" : "office";
  if (h) s.hq = h.id;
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
/** Weekly: new listings (Poisson ≈ 1.5/week), old ones go; tenants ask about spare desks. */
export function officeTick(s: GameState) {
  s.officeMarket = s.officeMarket.filter((l) => l.expires > s.day);
  const r = rng(s);
  if (s.day % 7 === 0) {
    const n = r.poisson(1.5);
    for (let i = 0; i < n && s.officeMarket.length < 10; i++) s.officeMarket.push(makeListing(s));
  }
  if (s.day % 7 === 0) for (const l of realListings(s)) s.officeMarket.push(l);
  // [M92] your accountant's property desk turns up off-market offices (estate and forced sales)
  if (s.day % 7 === 2 && !s.officeMarket.some((l) => l.deal)) {
    const d = dealFind(s, r);
    if (d) {
      const l = makeListing(s, undefined, "office"),
        mkt = l.price;
      l.price = Math.round((mkt * (1 - d.disc)) / 1000) * 1000;
      l.expires = s.day + r.int(18, 35);
      const rentY = marketLetRent(s, l as unknown as Office) * 12;
      l.deal = { est: d.est, who: d.who, yield: rentY / Math.max(1, l.price * 1.1) };
      s.officeMarket.push(l);
      feed(
        s,
        "good",
        feedMsg("{{who}} found a property deal in {{l}}", { who: d.who, l: feedMsg(cityById(l.city).l) }),
        feedMsg(
          "{{name}}: {{v1}}, about {{v2}}% under market by {{who}}'s estimate (an estate or forced sale). Let out, it would yield ≈{{v4}}% a year gross. Company → Offices → Listings.",
          { name: l.name, v1: fmt$(l.price), v2: Math.round(d.est * 100), who: d.who, v4: (l.deal.yield * 100).toFixed(1) },
        ),
      );
    }
  }
  for (const o of s.offices) {
    if (o.renoUntil && s.day === o.renoUntil) {
      feed(
        s,
        "good",
        feedMsg("{{name}}: renovation finished", { name: o.name }),
        feedMsg("Condition {{v0}}/100 ({{l}}). The team has its office back.", { v0: Math.round(o.cond), l: feedMsg(condOf(o.cond).l) }),
      );
    }
    if (s.day % 30 === 0) o.cond = Math.max(10, o.cond - 0.25); // wear: ≈3 points a year
    if (o.sublet && s.day >= o.sublet.until) {
      feed(
        s,
        "",
        feedMsg("{{who}} moved out", { who: o.sublet.who }),
        o.sublet.whole
          ? feedMsg("{{name}} is empty again: move people in, re-let it, or sell.", { name: o.name })
          : feedMsg("{{desks}} desks at {{name}} are free again.", { desks: o.sublet.desks, name: o.name }),
      );
      o.sublet = undefined;
    }
    if (o.letting && whyCantLet(s, o)) o.letting = undefined; // someone moved in or it became HQ
    // [M90] a whole office listed for rent: tenants arrive with a weekly hazard that falls steeply when you ask above market
    if (
      o.letting &&
      (!o.sublet || o.sublet.flex) &&
      s.day % 7 === 5 &&
      !s.feed.some(
        (f) => f.choices && !f.done && f.choices.some((c) => c.action.t === "letOffice" && (c.action as { id: string }).id === o.id),
      )
    ) {
      const mk = marketLetRent(s, o);
      if (r.chance(1 / letWaitWeeks(s, o, o.letting.ask))) {
        const rent = Math.round((o.letting.ask * r.range(0.9, 1)) / 50) * 50,
          years = o.own ? r.pick([3, 3, 5, 5, 10]) : r.pick([1, 2, 2, 3]);
        const tn = tenantFor(r, cityById(o.city).cc, true),
          who = tn.name,
          place = officePlace(o);
        feed(
          s,
          "decision",
          feedMsg("{{who}} wants to rent {{name}}", { who, name: place }),
          feedMsg(
            "{{name}} ({{kind}}) offers {{v2}} a month for {{place}} (you asked {{v3}}; market ≈ {{v4}}) on a {{years}}-year {{v6}}. {{v7}} Listed {{v8}} weeks ago.",
            {
              name: tn.name,
              kind: tn.kind,
              v2: fmt$(rent),
              place,
              v3: fmt$(o.letting.ask),
              v4: fmt$(mk),
              years,
              v6: o.own ? "lease" : feedMsg("sublease (your landlord agrees)"),
              v7: o.own
                ? feedMsg("You keep paying the mortgage, property tax and upkeep.")
                : feedMsg("You keep paying your own rent of {{v0}}.", { v0: fmt$(o.rent) }),
              v8: Math.round((s.day - o.letting.since) / 7),
            },
          ),
          [
            {
              label: feedMsg("Sign · {{v0}}/mo for {{years}} years", { v0: fmt$(rent), years }),
              action: { t: "letOffice", id: o.id, who, rent, years, kind: tn.kind },
            },
            { label: feedMsg("Keep looking"), action: { t: "noop" } },
          ],
        );
      }
    }
    // the accountant watches empty offices: after a month they bring it up, then every quarter
    const empty =
      o.kind === "office" &&
      !o.sublet &&
      s.hq !== o.id &&
      !occupants(s, o).some((p) => p.mode !== "remote") &&
      !(o.renoUntil && s.day < o.renoUntil);
    if (!empty) o.idleSince = undefined;
    else o.idleSince ??= s.day;
    if (empty && !o.letting && o.idleSince != null && s.day - o.idleSince >= 30 && (o.idleAsked == null || s.day - o.idleAsked >= 90)) {
      const { cap, who } = deptCap(s, "finance");
      if (cap) {
        o.idleAsked = s.day;
        const mk = marketLetRent(s, o),
          adv = suggestAsk(s, o, mk, (x) => letWaitWeeks(s, o, x))!,
          cost = officeMonthly(s, o),
          wk = Math.round(letWaitWeeks(s, o, adv.ask));
        feed(
          s,
          "decision",
          feedMsg("{{who}}: {{name}} has been empty for {{v2}} weeks", { who, name: o.name, v2: Math.round((s.day - o.idleSince) / 7) }),
          feedMsg(
            "It costs {{v0}} a month and nobody works there. {{who}} suggests letting it {{v2}}at {{v3}} a month (market ≈ {{v4}}; a tenant in ≈{{wk}} weeks){{v6}}.",
            {
              v0: fmt$(cost),
              who,
              v2: o.own ? "" : feedMsg("as a sublease "),
              v3: fmt$(adv.ask),
              v4: fmt$(mk),
              wk,
              v6: o.own
                ? feedMsg(", or selling it for about {{v0}} after the mortgage", {
                    v0: fmt$(Math.round(o.value * 0.95 - (o.loan?.bal ?? 0))),
                  })
                : feedMsg(", or giving it up"),
            },
          ),
          [
            { label: feedMsg("List it at {{v0}}", { v0: fmt$(adv.ask) }), action: { t: "listForRent", id: o.id, ask: adv.ask } },
            { label: o.own ? feedMsg("Sell it") : feedMsg("Give it up"), action: { t: "leaveOffice", id: o.id } as never },
            { label: feedMsg("Keep it empty"), action: { t: "noop" } },
          ],
        );
      }
    }
    // [M58] tenants: Poisson arrivals, more when you have spare desks in a decent office
    const spare = Math.floor(officeCap(s, o) - desksUsed(s, o));
    if (
      !o.sublet &&
      o.kind === "office" &&
      spare >= 4 &&
      s.day % 7 === 3 &&
      r.chance(0.08 * Math.min(3, spare / 4) * (o.cond / 70)) &&
      !s.feed.some((f) => f.choices && !f.done && /sublet/.test(f.title))
    ) {
      const desks = Math.min(spare, r.int(2, Math.max(2, Math.floor(spare * 0.8))));
      const flex = !!o.letting; // listed for a long-term tenant: desks only month to month, a little cheaper
      const rent = Math.round((desks * deskRent(s, o.city) * r.range(0.55, 0.85) * (flex ? 0.85 : 1)) / 10) * 10,
        months = flex ? 36 : r.pick([6, 12, 24]);
      const tn = tenantFor(r, cityById(o.city).cc, false),
        who = tn.name,
        place = officePlace(o);
      feed(
        s,
        "decision",
        feedMsg("{{who}} wants to sublet {{desks}} desks at {{place}}", { who, desks, place }),
        flex
          ? feedMsg(
              "{{who}} ({{kind}}) offers {{v2}} a month for {{desks}} desks at {{place}}, month to month: they'd leave when you sign a long-term tenant for the whole office, and the search goes on meanwhile.",
              { who, kind: tn.kind, v2: fmt$(rent), desks, place },
            )
          : feedMsg("{{who}} ({{kind}}) offers {{v2}} a month for {{desks}} desks at {{place}}, for {{months}} months.", {
              who,
              kind: tn.kind,
              v2: fmt$(rent),
              desks,
              place,
              months,
            }),
        [
          {
            label: feedMsg("Accept · {{v0}}/mo{{v1}}", { v0: fmt$(rent), v1: flex ? feedMsg(", month to month") : "" }),
            action: { t: "sublet", office: o.id, who, desks, rent, months, kind: tn.kind, flex },
          },
          { label: feedMsg("No thanks"), action: { t: "noop" } },
        ],
      );
    }
  }
}

/** A named tenant: a local firm (surnames of the country) or a branded startup. */
const TENANT_KINDS: [string, (a: string, b: string) => string, boolean][] = [
  ["a law firm", (a, b) => `${a} & ${b} Legal`, true],
  ["an architecture firm", (a, b) => `${a} ${b} Architects`, true],
  ["an engineering consultancy", (a) => `${a} Engineering`, true],
  ["an advertising agency", (a, b) => `${a}+${b} Advertising`, true],
  ["an accounting firm", (a, b) => `${a} & ${b} Accountants`, true],
  ["a translation agency", (a) => `${a} Translations`, false],
  ["a design studio", (a) => `Studio ${a}`, false],
  ["a game studio", () => "", false],
  ["a fintech startup", () => "", true],
  ["a health-tech company", () => "", true],
  ["a video production crew", (a) => `${a} Films`, false],
];
const BRANDS = [
  "Lumen",
  "Kestrel",
  "Parallax",
  "Moss",
  "Tidal",
  "Quill",
  "Ember",
  "Northstar",
  "Fable",
  "Orbit",
  "Cinder",
  "Halcyon",
  "Juniper",
  "Vela",
];
export function tenantFor(r: ReturnType<typeof rng>, cc: string, whole: boolean) {
  const kinds = TENANT_KINDS.filter((k) => !whole || k[2]),
    [kind, mk] = r.pick(kinds);
  const sur = (NAMES[cc] ?? NAMES.ES)[1],
    a = r.pick(sur),
    b = r.pick(sur.filter((x) => x !== a)) ?? a;
  const name = mk(a, b) || `${r.pick(BRANDS)} ${kind.includes("game") ? "Games" : kind.includes("fintech") ? "Pay" : "Health"}`;
  return { name, kind };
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
/** List the office for rent (ask = 0 takes it off the market). */
export function listForRent(s: GameState, id: string, ask: number): string {
  const o = s.offices.find((x) => x.id === id);
  if (!o) return "";
  if (ask <= 0) {
    o.letting = undefined;
    return o.own
      ? tr("{{name}} is off the rental market.", { name: o.name })
      : tr("{{name}} is off the sublease market.", { name: o.name });
  }
  const why = whyCantLet(s, o);
  if (why) return why;
  o.letting = { ask: Math.round(ask / 50) * 50, since: o.letting?.since ?? s.day };
  const mk = marketLetRent(s, o),
    r = ask / mk,
    v3 =
      r > 1.15
        ? tr("That's well above market: expect a long wait.")
        : r < 0.9
          ? tr("Below market: it should go quickly.")
          : tr("Typically a tenant within 2–3 months.");
  return o.own
    ? tr("{{name}} listed at {{v1}} a month (market ≈ {{v2}}). {{v3}}", { name: o.name, v1: fmt$(o.letting.ask), v2: fmt$(mk), v3 })
    : tr("{{name}} listed for sublease at {{v1}} a month (market ≈ {{v2}}). {{v3}}", {
        name: o.name,
        v1: fmt$(o.letting.ask),
        v2: fmt$(mk),
        v3,
      });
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
export function letOffice(s: GameState, id: string, who: string, rent: number, years: number, kind?: string): string {
  const o = s.offices.find((x) => x.id === id);
  if (!o) return "";
  for (const f of s.feed)
    if (f.choices && !f.done && f.choices.some((c) => c.action.t === "letOffice" && (c.action as { id: string }).id === id)) f.done = true;
  const why = whyCantLet(s, o);
  if (why) return why;
  o.letting = undefined;
  const flex = o.sublet?.flex ? o.sublet : undefined; // month-to-month desk tenants leave, as agreed
  o.sublet = { who, desks: o.desks, rent, until: s.day + Math.round(years * 365), whole: true, kind, since: s.day };
  if (flex)
    feed(
      s,
      "",
      feedMsg("{{who}} moved out", { who: flex.who }),
      feedMsg("They rented desks at {{name}} month to month while you looked for a tenant. {{who}} takes the whole office now.", {
        name: o.name,
        who,
      }),
    );
  declineOfficeOffers(s, id, feedMsg("{{office}} is let whole to {{who}}", { office: o.name, who }));
  return tr("{{who}} rents {{name}}: +{{v2}} a month for {{years}} years.", { who, name: o.name, v2: fmt$(rent), years });
}
/** End a sublet. Breaking a whole-office lease early costs three months' rent. */
export function endSublet(s: GameState, id: string): string {
  const o = s.offices.find((x) => x.id === id);
  if (!o?.sublet) return "";
  if (o.sublet.whole) {
    const fee = o.sublet.rent * 3;
    if (s.cash < fee) return tr("Breaking the lease costs {{v0}} (three months' rent).", { v0: fmt$(fee) });
    spend(s, "Office|Lease break", fee, `Ended ${o.sublet.who}'s lease early`);
    o.sublet = undefined;
    return tr("Lease ended: {{v0}} paid to the tenant. {{name}} is yours to use again.", { v0: fmt$(fee), name: o.name });
  }
  o.sublet = undefined;
  return tr("The tenant is out.");
}

// ---------- actions ----------
export function leaseOffice(s: GameState, id: string, desks?: number): string {
  const l = s.officeMarket.find((x) => x.id === id);
  if (!l) return tr("That listing is gone.");
  if (!s.bank) return tr("Open a business bank account first.");
  const n = l.kind === "cowork" ? Math.max(1, Math.min(l.desks, desks ?? l.desks)) : l.desks;
  const monthly = l.kind === "cowork" ? n * l.rent : l.rent;
  const deposit = l.kind === "cowork" ? 0 : monthly * 2; // commercial leases: 2 months (LAU art. 36)
  if (s.cash < deposit + monthly)
    return tr("You need {{v0}}: {{v1}}the first month.", { v0: fmt$(deposit + monthly), v1: deposit ? tr("a 2-month deposit and ") : "" });
  if (deposit) spend(s, "Office|Deposits", deposit, `Deposit: ${l.name}`, true);
  const o: Office = {
    id: uid(s, "of"),
    osmId: l.osmId,
    city: l.city,
    kind: l.kind,
    name: l.name,
    m2: l.m2,
    desks: n,
    maxDesks: l.kind === "cowork" ? Math.max(l.desks, 12) : undefined,
    cond: l.cond,
    own: false,
    rent: l.rent,
    value: 0,
    deposit,
    since: s.day,
    loan: null,
  };
  s.offices.push(o);
  s.officeMarket = s.officeMarket.filter((x) => x !== l);
  if (s.offices.length === 1) {
    s.hq = o.id;
    moveInFirst(s, o);
  }
  syncLayout(s);
  const reg = ensureEntity(s, cityById(o.city).cc); // [M123] an office abroad needs a local company to employ people there
  return tr("{{name}} is yours from today: {{n}} desks, {{v2}} a month.{{v3}}{{ent}}", {
    name: o.name,
    n,
    v2: fmt$(monthly),
    v3: s.offices.length > 1 ? tr(" Assign people to it on the Company screen.") : "",
    ent: reg ? ` ${renderMessage(reg)}` : "",
  });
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
export function buyOffice(s: GameState, id: string, down = 0.4, years = 15): string {
  const l = s.officeMarket.find((x) => x.id === id);
  if (l?.kind !== "office") return tr("That listing is gone.");
  if (!s.company || s.company.form === "sole") return tr("Only a limited company can buy property.");
  const m = officeLoanFor(s, l, down, years);
  if (m.loan && !m.ok) return m.why;
  if (s.cash < m.upfront)
    return tr("You need {{v0}} upfront: {{v1}}% down plus ≈10% taxes and notary.", { v0: fmt$(m.upfront), v1: Math.round(m.down * 100) });
  spend(s, "Office|Property purchase", m.upfront, `Bought ${l.name}`, true);
  const o: Office = {
    id: uid(s, "of"),
    osmId: l.osmId,
    city: l.city,
    kind: "office",
    name: l.name,
    m2: l.m2,
    desks: l.desks,
    cond: l.cond,
    own: true,
    rent: 0,
    value: l.price,
    deposit: 0,
    since: s.day,
    paid: l.price,
    loan: m.loan ? { bal: m.loan, rate: m.rate, pay: m.pay, left: years * 12, months: years * 12 } : null,
  };
  s.offices.push(o);
  s.officeMarket = s.officeMarket.filter((x) => x !== l);
  if (s.offices.length === 1) {
    s.hq = o.id;
    moveInFirst(s, o);
  }
  syncLayout(s);
  feed(
    s,
    "good",
    feedMsg("You bought {{name}}", { name: o.name }),
    m.loan
      ? feedMsg("{{v0}}: {{v1}}% down and a {{v2}} loan at {{v3}}% over {{years}} years, {{v5}} a month.", {
          v0: fmt$(l.price),
          v1: Math.round(m.down * 100),
          v2: fmt$(m.loan),
          v3: (m.rate * 100).toFixed(1),
          years,
          v5: fmt$(m.pay),
        })
      : feedMsg("{{v0}}, paid in cash.", { v0: fmt$(l.price) }),
  );
  const reg = ensureEntity(s, cityById(o.city).cc);
  return tr("{{name}} is the company's.{{v1}}", { name: o.name, v1: reg ? ` ${renderMessage(reg)}` : "" });
}
/** Month end: office mortgages amortise; property values follow the market. */
export function officeMonthEnd(s: GameState) {
  valuationMonth(s);
  propertyTips(s);
  for (const o of s.offices) {
    if (!o.own) continue;
    o.value = officeValue(s, o).value;
    const L = o.loan;
    if (L) {
      const i = (L.bal * L.rate) / 12;
      L.left--;
      L.bal = L.left <= 0 ? 0 : Math.max(0, L.bal - (L.pay - i));
      if (L.bal <= 0) {
        o.loan = null;
        feed(s, "good", feedMsg("{{name}} is paid off", { name: o.name }), feedMsg("No more office mortgage."));
      }
    }
  }
}
export function leaveOffice(s: GameState, id: string): string {
  const o = s.offices.find((x) => x.id === id);
  if (!o) return "";
  const others = s.offices.filter((x) => x !== o);
  const people = occupants(s, o);
  const room = others.reduce((a, x) => a + officeCap(s, x) - desksUsed(s, x), 0),
    needed = people.reduce((a, p) => a + deskNeed(p.mode), 0);
  if (needed && room < needed && !(people.length === 1 && people[0].founder && !others.length))
    return tr("People working there: {{length}}. Free desks in your other offices: {{room}}. Make room first.", {
      length: people.length,
      room,
    });
  // [#81] a lease that came with an acquisition: ending it early costs three months' rent (as for breaking a lease)
  const brk = !o.own && o.leaseTo != null && s.day < o.leaseTo ? o.rent * 3 : 0;
  if (brk) {
    if (s.cash < brk) return tr("Ending the lease early costs {{v0}} (three months' rent).", { v0: fmt$(brk) });
    spend(s, "Office|Lease break", brk, `Ended the lease on ${o.name} early`);
  }
  if (o.own) {
    const net = Math.round(o.value * 0.95 - (o.loan?.bal ?? 0)); // agency + notary ≈ 5%
    financing(s, "Office|Property sale", net, `Sold ${o.name} for ${fmt$(o.value)}${o.loan ? `, mortgage repaid` : ""}`);
  } else if (o.deposit) earn(s, "Office|Deposits returned", o.deposit, `Deposit back: ${o.name}`);
  s.offices = others;
  for (const p of people) {
    const t = others.find((x) => officeCap(s, x) - desksUsed(s, x) >= deskNeed(p.mode) - 1e-9);
    if (t || !others.length || p.founder) {
      p.office = (t ?? others[0])?.id;
      continue;
    }
    // [M120] no full desk left anywhere: the office with most room, hybrid if half a desk fits there, else remote
    const best = others.reduce((a, x) => (officeCap(s, x) - desksUsed(s, x) > officeCap(s, a) - desksUsed(s, a) ? x : a));
    const was = p.mode,
      free = officeCap(s, best) - desksUsed(s, best);
    p.office = best.id;
    p.mode = free >= 0.5 - 1e-9 && was !== "remote" ? "hybrid" : "remote";
    if (p.mode !== was)
      (p.log ??= []).push({ d: s.day, k: "mode", t: `Now works ${p.mode} (no desk left when ${o.name} closed)`, sal: p.salary });
  }
  if (s.hq === o.id) s.hq = others[0]?.id ?? "";
  for (const j of s.jobs) if (j.office === o.id) j.office = s.hq || undefined;
  syncLayout(s);
  return o.own ? tr("Sold {{name}}.", { name: o.name }) : tr("You left {{name}}.", { name: o.name });
}
export const RENO = {
  light: { l: "Refresh: paint, lights, furniture", perM2: 120, days: 21, to: 75 },
  full: { l: "Full renovation: floors, AC, acoustics", perM2: 380, days: 60, to: 95 },
} as const;
export const renoCost = (s: GameState, o: Office, k: keyof typeof RENO) =>
  Math.round((o.m2 * RENO[k].perM2 * Math.pow(1.025, yf(s) - 1998)) / 100) * 100;
export function renovate(s: GameState, id: string, k: keyof typeof RENO): string {
  const o = s.offices.find((x) => x.id === id);
  if (!o || o.kind === "cowork") return tr("You can't renovate a coworking space.");
  if (o.renoUntil && s.day < o.renoUntil) return tr("The builders are already in.");
  if (o.cond >= RENO[k].to) return tr("It's already in better shape than that.");
  const c = renoCost(s, o, k);
  if (s.cash < c) return tr("It costs {{v0}}.", { v0: fmt$(c) });
  if (!o.own && k === "full") return tr("A full renovation of a rented office needs the landlord: buy it, or settle for a refresh.");
  // the works take half the desks: everyone sitting there must still fit
  const half = Math.floor((o.desks - (o.sublet?.desks ?? 0)) * 0.5),
    used = desksUsed(s, o);
  if (used > half)
    return tr(
      "During the works, desks usable: {{half}}; desks needed: {{used}}. Free up {{v2}} first: move people to another office, or to hybrid or remote.",
      { half, used, v2: Math.ceil(used - half) },
    );
  spend(s, "Office|Renovation", c, `${RENO[k].l}: ${o.name}`, true);
  o.renoUntil = s.day + RENO[k].days;
  o.cond = RENO[k].to;
  if (o.own) o.value = Math.round(o.value + c * 0.7);
  return tr("Builders start tomorrow: {{days}} days with half the desks, then {{v1}}.", {
    days: RENO[k].days,
    v1: condOf(o.cond).l.toLowerCase(),
  });
}
export function sublet(
  s: GameState,
  id: string,
  who: string,
  desks: number,
  rent: number,
  months: number,
  kind?: string,
  flex?: boolean,
): string {
  const o = s.offices.find((x) => x.id === id);
  if (!o) return "";
  if (o.sublet) return tr("{{name}} already has a tenant ({{who}}).", { name: o.name, who: o.sublet.who });
  // [#153] coworking desks are a membership, not a lease: they can't be sublet (the operator's terms forbid it)
  if (o.kind !== "office") return tr("Coworking desks can't be sublet: the membership is yours alone.");
  if (desks < 1 || officeCap(s, o) - desksUsed(s, o) < desks) return tr("You no longer have that many spare desks.");
  // a tenant pays at most the city's going rate for a desk, never more than the market
  rent = Math.max(0, Math.min(rent, desks * deskRent(s, o.city)));
  o.sublet = { who, desks, rent, until: s.day + Math.round(months * 30.4), kind, since: s.day, flex: flex || undefined };
  if (!flex) declineOfficeOffers(s, id, feedMsg("{{who}} took the spare desks", { who }));
  return tr("{{who}} moves in: +{{v1}} a month.{{v2}}", {
    who,
    v1: fmt$(rent),
    v2: flex ? tr(" Month to month: they leave when a long-term tenant signs, and the search goes on.") : "",
  });
}
/** Coworking: rent more or fewer desks, month to month. */
export function setDesks(s: GameState, id: string, n: number): string {
  const o = s.offices.find((x) => x.id === id);
  if (o?.kind !== "cowork") return "";
  // can't give back desks someone sits at, or that a tenant rents from you
  const max = o.maxDesks ?? 12,
    min = Math.max(1, Math.ceil(desksUsed(s, o)) + (o.sublet?.desks ?? 0));
  o.desks = Math.max(min, Math.min(max, Math.round(n)));
  return tr("{{desks}} desks at {{name}}: {{v2}} a month.{{v3}}", {
    desks: o.desks,
    name: o.name,
    v2: fmt$(o.desks * o.rent),
    v3: o.desks === max ? tr(" That's all they have.") : "",
  });
}
/** [M73] Change how someone works. Going back on-site needs a free desk. */
export function setWorkMode(s: GameState, pid: string, mode: "onsite" | "hybrid" | "remote"): string {
  const p = s.people.find((x) => x.id === pid);
  if (!p) return "";
  const cur = p.mode ?? "onsite";
  if (cur === mode) return "";
  if (p.founder) s.meAutoRemote = false; // your own choice from now on
  // [M77] you can only come in if you live in a city with one of your offices
  if (p.founder && mode !== "remote" && s.offices.length) {
    const near = officeNearHome(s);
    if (!near)
      return tr(
        "You live in {{l}} and none of your offices is there. Move to a city with an office (Personal → Home) to work on-site or hybrid.",
        { l: cityById(homeCity(s)).l },
      );
    p.office = near.id;
  }
  const o = s.offices.find((x) => x.id === p.office) ?? hq(s);
  const extra = deskNeed(mode) - deskNeed(cur);
  if (extra > 0 && (!o || officeCap(s, o) - desksUsed(s, o) < extra - 1e-9)) {
    const alt = s.offices.find((x) => officeCap(s, x) - desksUsed(s, x) >= deskNeed(mode));
    if (!alt) return tr("No free desk for {{v0}}. Rent more space first.", { v0: p.founder ? "you" : p.name.split(" ")[0] });
    p.office = alt.id;
  }
  p.mode = mode === "onsite" ? undefined : mode;
  const who = p.founder ? "You" : p.name.split(" ")[0];
  return mode === "remote"
    ? tr("{{who}} now work{{v1}} from home: no desk needed.", { who, v1: p.founder ? "" : "s" })
    : mode === "hybrid"
      ? tr("{{who}} now come{{v1}} in part of the week and share a desk.", { who, v1: p.founder ? "" : "s" })
      : tr("{{who}} now work{{v1}} at {{v2}} every day.", {
          who,
          v1: p.founder ? "" : "s",
          v2: s.offices.find((x) => x.id === p.office)?.name ?? tr("the office"),
        });
}
export function assignOffice(s: GameState, pid: string, oid: string): string {
  const p = s.people.find((x) => x.id === pid),
    o = s.offices.find((x) => x.id === oid);
  if (!p || !o) return "";
  if (p.founder && o.city !== homeCity(s))
    return tr(
      "You live in {{l}}: to work at {{name}}, rent or buy a home in {{v2}} first (Personal → Home lists places in every city where you have an office).",
      { l: cityById(homeCity(s)).l, name: o.name, v2: cityById(o.city).l },
    );
  if (!p.founder && needsMove(s, p, o.id))
    return tr("{{v0}} lives {{v1}}: working at {{name}} means relocating. Offer it from their card (Manage → Relocate).", {
      v0: p.name.split(" ")[0],
      v1: livesIn(s, p) ? `in ${cityById(livesIn(s, p)!).l}` : "elsewhere",
      name: o.name,
    });
  // [M123] an employee can only work from a country where you have an entity (or one being registered)
  {
    const occ = cityById(o.city).cc;
    if (!p.founder && (p.eng ?? "employee") === "employee" && p.mode !== "remote" && s.entities && !hasEntity(s, occ, false))
      return tr("You have no legal entity in {{v0}} to employ {{v1}} there. Company → Employment: register one first.", {
        v0: CNAME[occ] ?? occ,
        v1: p.name.split(" ")[0],
      });
  }
  // you putting yourself in an office means you come in: a remote founder becomes on-site (if there's a desk)
  const comeIn = p.founder && (p.mode ?? "onsite") === "remote";
  if ((p.office !== o.id || comeIn) && officeCap(s, o) - desksUsed(s, o) < deskNeed(comeIn ? "onsite" : p.mode))
    return tr("{{name}} is full.", { name: o.name });
  p.office = o.id;
  if (comeIn) {
    p.mode = "onsite";
    s.meAutoRemote = false;
  }
  return tr("{{v0}} now {{v1}} at {{name}}.", {
    v0: p.founder ? tr("You") : p.name.split(" ")[0],
    v1: p.founder ? "work" : "works",
    name: o.name,
  });
}

/** Pay part or all of an office mortgage early, from the business account. Same 0.25% fee as homes. */
export function payOfficeLoan(s: GameState, id: string, amt?: number, mode: "pay" | "term" = "term"): string {
  const o = s.offices.find((x) => x.id === id),
    L = o?.loan;
  if (!o || !L) return tr("No mortgage.");
  const part = Math.min(L.bal, Math.max(0, Math.round(amt ?? L.bal))),
    fee = Math.round(part * PREPAY_FEE);
  if (part <= 0) return "";
  if (s.cash < part + fee)
    return tr("You need {{v0}} in the business account (including a {{v1}} fee).", { v0: fmt$(part + fee), v1: fmt$(fee) });
  financing(s, "Office|Mortgage repaid early", -part, `${o.name}: early repayment`);
  if (fee) spend(s, "Finance|Early repayment fees", fee, `${o.name}: early repayment fee`);
  const msg = prepay(L, part, fee, mode);
  if (L.bal <= 1) o.loan = null;
  return `${o.name}: ${msg}`;
}

/** [M94] A commercial agent's search fee: about one month's rent of a 50 m² office there (a fixed retainer; success fees are the landlord's). */
export const agentFee = (s: GameState, cc: string, city?: string) => {
  const cs = city ? [cityById(city)] : citiesIn(cc);
  return cs.length ? Math.max(150, Math.round((50 * Math.min(...cs.map((c) => rentM2(s, c.id)))) / 50) * 50) : 0;
};
/** [M94] Ask an agent to search a country (or one city): three listings there within the week, offices mostly. */
/** [M122] Free search on the listing portals for one country or city: a few public listings there (a hot deal now and then). */
export function browseListings(s: GameState, cc: string, city: string | undefined, kind: "office" | "cowork" | undefined): string {
  const cs = city ? [cityById(city)] : citiesIn(cc);
  if (!cs.length) return "";
  const here = s.officeMarket.filter((l) => cs.some((c) => c.id === l.city) && !l.agent);
  if (here.length >= 4) return tr("Those are all the listings there right now. New ones come every week.");
  const r = rng(s),
    n = 4 - here.length;
  for (let i = 0; i < n; i++) s.officeMarket.push(makeListing(s, r.pick(cs).id, kind));
  return tr("{{n}} listings in {{v1}}.", { n, v1: city ? cityById(city).l : cs.length === 1 ? cs[0].l : `${cs.length} cities` });
}
export function agentSearch(s: GameState, cc: string, city: string | undefined, kind: "office" | "cowork" | undefined): string {
  if (!s.company) return tr("Register a company first.");
  if (!s.bank) return tr("Open a business bank account first.");
  const cs = city ? [cityById(city)] : citiesIn(cc);
  if (!cs.length) return "";
  const fee = agentFee(s, cc, city);
  if (s.cash < fee) return tr("The agent wants {{v0}} upfront.", { v0: fmt$(fee) });
  if (s.officeMarket.filter((l) => l.agent).length >= 6) return tr("Your agents are still showing you the last ones.");
  spend(s, "Office|Agent fees", fee, `Office search in ${city ? cityById(city).l : cs[0].cc}`);
  const r = rng(s);
  for (let i = 0; i < 3; i++) {
    const l = makeListing(s, r.pick(cs).id, kind ?? (r.chance(0.8) ? "office" : "cowork"));
    l.agent = true;
    l.expires = s.day + r.int(30, 60);
    s.officeMarket.push(l);
  }
  return tr("The agent found 3 places in {{v0}} for {{v1}}.", {
    v0: city ? cityById(city).l : cs.length === 1 ? cs[0].l : cs.map((c) => c.l).join(", "),
    v1: fmt$(fee),
  });
}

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
