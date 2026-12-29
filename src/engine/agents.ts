import { feedMsg } from "../i18n/messages";
import { tr, kept } from "../i18n/core";
// [M125] Estate agents. You pick an agency (each with its own terms) and give it a brief; after a few days it
// brings a shortlist. Models:
//  · search: the agent screens `pool` candidates in the area (search theory, Stigler 1961: more search = better best offer)
//  · hard limits first (satisficing, Simon 1955), then additive multi-attribute utility (MAUT, Keeney & Raiffa 1976)
//    U = Σ wᵢ·uᵢ(x), each uᵢ min–max scaled across the candidates
//  · the agent judges with noise: Û = U + N(0, σ), σ = 0.3·(1 − skill) (Thurstone 1927, case V)
//  · negotiation: price × (1 − neg·U(0.5,1.5)); off-market stock comes in at a forced-sale discount (Campbell, Giglio & Pathak 2011)
//  · fees: European norms (flat fees and retainers move with each country's pay, see localAgency): buyer's agent 2–5% of the price, renter one month's rent; commercial tenant reps are
//    paid by the landlord, so they charge you a retainer. Exclusive agreements: if you close anything of that kind in the
//    brief's area while it runs, the fee is due anyway (that's what exclusivity means).
import type { GameState } from "./types";
import { feed, fmt$, rng, uid, year } from "./core";
import { citiesIn, cityById } from "./data/offices";
import { CNAME } from "./data/people";
import { HOMES } from "./data/life";
import { personal, priceOf, rentOf } from "./life";
import { homeCity, makeHomeListing, type HomeListing } from "./homes";
import { makeListing } from "./offices";
import { spend } from "./ledger";
import { idx } from "./pit";
import { localFirms } from "./localNames";
import { firmLang } from "./data/localFirms";
import type { OfficeListing } from "./types";

export type AgKind = "home" | "office";
export interface Agency {
  id: string;
  name: string;
  tag: string;
  color: string;
  from: number;
  kinds: AgKind[];
  reach: "city" | "country" | "world";
  /** success fee: share of the price when buying; months of rent when renting */
  buyFee: number;
  rentFee: number;
  flat?: number;
  retainer: number;
  days: [number, number];
  pool: number;
  skill: number;
  neg: number;
  offMkt: number;
  excl: number;
  note: string;
}
export const AGENCIES: Agency[] = [
  {
    id: "barrio",
    name: "Barrio Fincas",
    tag: "BF",
    color: "#b7791f",
    from: 1990,
    kinds: ["home", "office"],
    reach: "city",
    buyFee: 0.03,
    rentFee: 1,
    retainer: 0,
    days: [10, 20],
    pool: 8,
    skill: 0.55,
    neg: 0.02,
    offMkt: 0.1,
    excl: 0,
    note: kept("The high-street agency round the corner. Knows the neighbourhood and the owners; slow and small, but no upfront fee."),
  },
  {
    id: "cardinal",
    name: "Cardinal Estates",
    tag: "CE",
    color: "#7c3aed",
    from: 1990,
    kinds: ["home", "office"],
    reach: "country",
    buyFee: 0.05,
    rentFee: 1.5,
    retainer: 600,
    days: [7, 14],
    pool: 20,
    skill: 0.85,
    neg: 0.05,
    offMkt: 0.35,
    excl: 60,
    note: kept("Premium buyer's agent. Off-market homes and tough negotiators. Expensive, and exclusive for 60 days."),
  },
  {
    id: "atlas",
    name: "Atlas Tenant Advisors",
    tag: "AT",
    color: "#0e7490",
    from: 1990,
    kinds: ["office"],
    reach: "world",
    buyFee: 0.02,
    rentFee: 0,
    retainer: 1500,
    days: [14, 30],
    pool: 30,
    skill: 0.9,
    neg: 0.08,
    offMkt: 0.25,
    excl: 90,
    note: kept(
      "Corporate tenant representation, any country. The landlord pays their commission; you pay a retainer. Best at lease terms.",
    ),
  },
  {
    id: "relocate",
    name: "Relocate Global",
    tag: "RG",
    color: "#2563eb",
    from: 2001,
    kinds: ["home"],
    reach: "world",
    buyFee: 0.04,
    rentFee: 1,
    retainer: 800,
    days: [10, 21],
    pool: 15,
    skill: 0.75,
    neg: 0.03,
    offMkt: 0.15,
    excl: 0,
    note: kept("Relocation specialists: a home anywhere in the world, viewings done for you. A fee up front."),
  },
  {
    id: "pisoya",
    name: "PisoYa",
    tag: "PY",
    color: "#e11d48",
    from: 2006,
    kinds: ["home", "office"],
    reach: "country",
    buyFee: 0,
    rentFee: 0,
    flat: 490,
    retainer: 0,
    days: [3, 7],
    pool: 40,
    skill: 0.35,
    neg: 0,
    offMkt: 0,
    excl: 0,
    note: kept("Online agency: a flat fee if you close, and fast. Filters by numbers, so it misjudges condition and feel. No haggling."),
  },
  {
    id: "brickdata",
    name: "BrickData",
    tag: "BD",
    color: "#059669",
    from: 2022,
    kinds: ["home", "office"],
    reach: "world",
    buyFee: 0.015,
    rentFee: 0.5,
    retainer: 0,
    days: [2, 4],
    pool: 60,
    skill: 0.8,
    neg: 0.02,
    offMkt: 0.05,
    excl: 0,
    note: kept("Data-driven search across every listing and price history. Quick, cheap and good, but little off-market stock."),
  },
];
/** [#91] online agencies by language: a made-up brand in the local words for "home" and "now" */
const ONLINE: Record<string, string> = {
  en: "MoveDirect",
  us: "HomeNow",
  es: "PisoYa",
  pt: "CasaJá",
  fr: "LogisVite",
  de: "WohnDirekt",
  it: "CasaSubito",
  nl: "HuisNu",
  pl: "DomTeraz",
  ro: "CasaAcum",
  et: "KoduKohe",
  uk: "DomZaraz",
  ru: "DomSeichas",
  sv: "BostadNu",
  cs: "BytHned",
  hu: "LakásMost",
  tr: "EvHemen",
};
const initials = (n: string) => (n.match(/\p{Lu}/gu) ?? [n[0]]).slice(0, 2).join("");
/** [#91] An agency as it is in that country: local agencies (the high-street one and the online one) take local names;
 * flat fees and retainers move with the country's pay (the pay index used for every other local amount, pit.ts idx);
 * percentage fees stay as they are. Spain keeps the originals. */
export function localAgency(ag: Agency, cc: string, y: number): Agency {
  if (cc === "ES") return ag;
  const k = idx(cc, y) / idx("ES", y),
    money = (v: number) => (v ? Math.max(50, Math.round((v * k) / 10) * 10) : 0);
  let name = ag.name;
  if (ag.id === "barrio") name = localFirms(cc).small.find(([t]) => t === "real-estate agency")?.[1] ?? name;
  else if (ag.id === "pisoya") name = ONLINE[firmLang(cc)] ?? name;
  return {
    ...ag,
    name,
    tag: name === ag.name ? ag.tag : initials(name),
    flat: ag.flat ? money(ag.flat) : ag.flat,
    retainer: money(ag.retainer),
  };
}
/** an agency; with a country, as it is there */
export const agencyById = (id?: string, cc?: string, y = 2024) => {
  const a = AGENCIES.find((x) => x.id === id);
  return a && cc ? localAgency(a, cc, y) : a;
};
export const agenciesNow = (s: GameState, kind?: AgKind, cc?: string) =>
  AGENCIES.filter((a) => a.from <= year(s) && (!kind || a.kinds.includes(kind))).map((a) => (cc ? localAgency(a, cc, year(s)) : a));

export interface BriefW {
  price: number;
  morale: number;
  cond: number;
  size: number;
}
export interface Brief {
  id: string;
  ag: string;
  kind: AgKind;
  deal: "buy" | "rent";
  cc: string;
  city?: string;
  /** most you'd pay: price to buy, monthly rent to rent */
  max?: number;
  minSize?: number;
  minCond?: number;
  w: BriefW;
  at: number;
  due: number;
  done?: boolean;
  found?: string[];
  until: number;
}

/** Can this agency search there? A city agency only in cities you know (home, offices); a country one in its country. */
export function canSearch(s: GameState, ag: Agency, cc: string, city?: string) {
  if (ag.reach === "world") return "";
  const here = cityById(homeCity(s));
  if (ag.reach === "country" && cc !== here.cc && !s.offices.some((o) => cityById(o.city).cc === cc))
    return tr("{{name}} only works in countries where you live or have an office.", { name: ag.name });
  if (ag.reach === "city" && (!city || (city !== here.id && !s.offices.some((o) => o.city === city))))
    return tr("{{name}} only works in a city where you live or have an office: pick one.", { name: ag.name });
  return "";
}

/** The things a brief scores: price (lower is better), morale, condition, size. */
export function attrs(s: GameState, l: HomeListing | OfficeListing, kind: AgKind, deal: "buy" | "rent" = "rent") {
  if (kind === "home") {
    const h = l as HomeListing,
      t = HOMES.find((x) => x.id === h.type)!;
    return {
      price: h.sale ? priceOf(s, h.type) * h.f : rentOf(s, h.type) * h.fr,
      morale: t.mor + Math.round((h.cond - 60) / 20),
      cond: h.cond,
      size: h.m2,
    };
  }
  const o = l as OfficeListing;
  return {
    price: deal === "buy" ? o.price : o.kind === "cowork" ? o.rent * o.desks : o.rent,
    morale: (o.kind === "office" ? 4 : 2) + (o.cond - 60) / 10,
    cond: o.cond,
    size: o.desks,
  };
}
/** MAUT score of each candidate, min–max scaled across the set. */
export function maut(xs: { price: number; morale: number; cond: number; size: number }[], w: BriefW) {
  const keys = ["price", "morale", "cond", "size"] as const,
    tw = keys.reduce((a, k) => a + w[k], 0) || 1;
  const lo = Object.fromEntries(keys.map((k) => [k, Math.min(...xs.map((x) => x[k]))])),
    hi = Object.fromEntries(keys.map((k) => [k, Math.max(...xs.map((x) => x[k]))]));
  return xs.map(
    (x) =>
      keys.reduce((a, k) => {
        const span = hi[k] - lo[k];
        const u = span ? (x[k] - lo[k]) / span : 0.5;
        return a + w[k] * (k === "price" ? 1 - u : u);
      }, 0) / tw,
  );
}

/** What the agency charges on a deal of this value (price or monthly rent). */
export function successFee(ag: Agency, deal: "buy" | "rent", v: number) {
  if (ag.flat) return ag.flat;
  return Math.round(deal === "buy" ? v * ag.buyFee : v * ag.rentFee);
}

export function placeBrief(s: GameState, b: Omit<Brief, "id" | "at" | "due" | "until">): string {
  const ag = agencyById(b.ag, b.cc, year(s));
  if (!ag || ag.from > year(s)) return tr("That agency isn't around yet.");
  if (!ag.kinds.includes(b.kind)) return tr("{{name}} doesn't do {{v1}}.", { name: ag.name, v1: b.kind === "home" ? "homes" : "offices" });
  if (b.kind === "office" && !s.company) return tr("Register a company first: offices are leased by the company.");
  const why = canSearch(s, ag, b.cc, b.city);
  if (why) return why;
  s.briefs ??= [];
  const ex = s.briefs.find((x) => !x.done && x.kind === b.kind && x.ag !== ag.id && agencyById(x.ag)!.excl && s.day < x.until);
  if (ex)
    return tr("You signed an exclusive search with {{name}} until {{v1}} days from now.", {
      name: agencyById(ex.ag, ex.cc, year(s))!.name,
      v1: ex.until - s.day,
    });
  if (s.briefs.some((x) => !x.done && x.kind === b.kind && x.ag === ag.id))
    return tr("{{name}} is already searching for you.", { name: ag.name });
  const pay = b.kind === "home" ? s.savings : s.cash;
  if (pay < ag.retainer) return tr("{{name}} wants a {{v1}} retainer upfront.", { name: ag.name, v1: fmt$(ag.retainer) });
  if (ag.retainer) {
    if (b.kind === "home") personal(s, -ag.retainer, `${ag.name}: home search retainer`);
    else spend(s, "Office|Agent fees", ag.retainer, `${ag.name}: search retainer`);
  }
  const r = rng(s),
    due = s.day + r.int(ag.days[0], ag.days[1]);
  s.briefs.push({ ...b, id: uid(s, "br"), at: s.day, due, until: s.day + Math.max(ag.excl, due - s.day + 30) });
  const where = b.city ? cityById(b.city).l : (CNAME[b.cc] ?? b.cc);
  return tr("{{name}} is searching {{where}} for you: a shortlist in about {{v2}} days.{{v3}}", {
    name: ag.name,
    where,
    v2: due - s.day,
    v3: ag.excl ? tr(" Exclusive for {{excl}} days.", { excl: ag.excl }) : "",
  });
}
export function cancelBrief(s: GameState, id: string): string {
  const b = (s.briefs ?? []).find((x) => x.id === id);
  if (!b) return "";
  b.done = true;
  b.until = Math.min(b.until, s.day + (agencyById(b.ag)?.excl ? 14 : 0)); // the exclusive period runs out two weeks after you cancel
  return tr("Search with {{name}} cancelled.", { name: agencyById(b.ag, b.cc, year(s))?.name });
}

/** Run one search: screen the pool, keep what meets the hard limits, score, shortlist three. */
export function runSearch(s: GameState, b: Brief) {
  const ag = agencyById(b.ag, b.cc, year(s))!,
    r = rng(s);
  const cities = b.city ? [b.city] : citiesIn(b.cc).map((c) => c.id);
  const cands: (HomeListing | OfficeListing)[] = [];
  for (let i = 0; i < ag.pool * 3 && cands.length < ag.pool; i++) {
    const c = r.pick(cities)!;
    let l: HomeListing | OfficeListing;
    if (b.kind === "home") {
      const h = makeHomeListing(s, c);
      if (h.sale !== (b.deal === "buy")) {
        if (!HOMES.find((x) => x.id === h.type)!.buy && b.deal === "buy") continue;
        h.sale = b.deal === "buy";
      }
      l = h;
    } else {
      const o = makeListing(s, c, b.deal === "buy" ? "office" : undefined);
      if (b.deal === "buy" && !o.price) continue;
      l = o;
    }
    if (r.chance(ag.offMkt)) {
      const d = Math.round(r.range(0.06, 0.18) * 100) / 100;
      discount(l, b.kind, d);
      l.hot = d;
    }
    cands.push(l);
  }
  const ok = cands.filter((l) => {
    const x = attrs(s, l, b.kind, b.deal);
    return (!b.max || x.price <= b.max) && (!b.minSize || x.size >= b.minSize) && (!b.minCond || x.cond >= b.minCond);
  });
  const U = maut(
      ok.map((l) => attrs(s, l, b.kind, b.deal)),
      b.w,
    ),
    sig = 0.3 * (1 - ag.skill);
  const pick = ok
    .map((l, i) => ({ l, u: U[i] + r.gauss(0, sig) }))
    .sort((a, b) => b.u - a.u)
    .slice(0, 3)
    .map((x) => x.l);
  for (const l of pick) {
    if (ag.neg) discount(l, b.kind, ag.neg * r.range(0.5, 1.5));
    Object.assign(l, { via: ag.id, brief: b.id, expires: s.day + 30, since: s.day });
    if (b.kind === "home") (s.homeMarket ??= []).push(l as HomeListing);
    else s.officeMarket.push(l as OfficeListing);
  }
  b.done = true;
  b.found = pick.map((l) => l.id);
  const where = b.city ? cityById(b.city).l : (CNAME[b.cc] ?? b.cc);
  feed(
    s,
    pick.length ? "good" : "",
    pick.length
      ? feedMsg("{{name}} found {{length}} {{v2}} in {{where}}", {
          name: ag.name,
          length: pick.length,
          v2: pick.length === 1 ? "match" : "matches",
          where,
        })
      : feedMsg("{{name}} found nothing in {{where}}", { name: ag.name, where }),
    pick.length
      ? feedMsg(
          "They screened {{length}} places; {{v1}} met your limits. The shortlist is in {{v2}} for 30 days, marked with their name.",
          {
            length: cands.length,
            v1: ok.length,
            v2: b.kind === "home" ? feedMsg("Personal → Home → Market") : feedMsg("Company → Offices → Market"),
          },
        )
      : feedMsg(
          "They screened {{length}} places and none met your limits ({{v1}} of {{v2}}). Loosen the budget, size or condition, and try again.",
          { length: cands.length, v1: ok.length, v2: cands.length },
        ),
  );
}
function discount(l: HomeListing | OfficeListing, kind: AgKind, d: number) {
  if (kind === "home") {
    const h = l as HomeListing;
    if (h.sale) h.f *= 1 - d;
    else h.fr *= 1 - d * 0.6;
  } else {
    const o = l as OfficeListing;
    o.price = Math.round((o.price * (1 - d)) / 1000) * 1000;
    o.rent = Math.round((o.rent * (1 - d * 0.6)) / 5) * 5;
  }
}
/** Daily: deliver shortlists that are due. */
export function agentsDay(s: GameState) {
  for (const b of s.briefs ?? []) if (!b.done && s.day >= b.due) runSearch(s, b);
  if (s.briefs && s.briefs.length > 30) s.briefs = s.briefs.filter((b) => !b.done || s.day < b.until || s.day - b.at < 365).slice(-30);
}
/** After you close on a listing: the agency's fee, if it found it or if an exclusive search covers that area. */
export function agentDeal(
  s: GameState,
  kind: AgKind,
  l: (HomeListing | OfficeListing) & { via?: string },
  deal: "buy" | "rent",
  value: number,
): string {
  const cc = cityById(l.city).cc;
  const ex = (s.briefs ?? []).find((b) => b.kind === kind && agencyById(b.ag)!.excl && s.day < b.until && b.cc === cc && b.ag !== l.via);
  const ag = agencyById(l.via, cc, year(s)) ?? (ex ? agencyById(ex.ag, cc, year(s)) : undefined);
  if (!ag) return "";
  const fee = successFee(ag, deal, value);
  if (!fee) return tr(" {{name}}'s fee is paid by the landlord.", { name: ag.name });
  if (kind === "home") personal(s, -fee, `${ag.name}: agency fee`);
  else spend(s, "Office|Agent fees", fee, `${ag.name}: success fee`);
  return tr(" {{name}}'s fee: {{v1}}{{v2}}.", {
    name: ag.name,
    v1: fmt$(fee),
    v2: !l.via && ex ? tr(" (your exclusive agreement with them covers it, though you found it yourself)") : "",
  });
}
