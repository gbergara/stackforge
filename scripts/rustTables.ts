// [#321] Writes dzygar/game/src/tables.json: the engine's plain lists (cities, equipment, holidays…) for the rules on
// Dzygar, so both engines read the same data. Usage: npx vite-node scripts/rustTables.ts
import { BUY_RULES } from "../src/engine/data/propertyRules";
import { GENERIC_SELF, RES_ROUTES } from "../src/engine/data/residence";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { COUNTRIES } from "../src/engine/data/countries";
import { CHANNELS, CNAME, FEMALE, LV, POOL, ROLES, jobTitle } from "../src/engine/data/people";
import { NAMES } from "../src/engine/data/nameLists";
import { CITIES, REAL_SPACES } from "../src/engine/data/offices";
import { OSM_CITIES, osmPool } from "../src/engine/data/osm";
import { AGENCIES } from "../src/engine/agents";
import { HOUSE_AREAS, areasOf } from "../src/engine/homes";
import { genericAreas } from "../src/engine/data/districts";
import { listingAreas } from "../src/engine/data/districts";
import { CATS, MODELS, MODEL_HOW } from "../src/engine/data/categories";
import { CURRENCIES } from "../src/engine/data/currency";
import { NC_DEFAULT, NC_LAW } from "../src/engine/data/clauses";
import { PROBATION } from "../src/engine/data/probation";
import { DISMISSAL_RULES } from "../src/engine/data/dismissals";
import { BASE_RATE } from "../src/engine/data/finance";
import {
  BIG_CLIENTS,
  BIG_TYPES,
  CLIENTS,
  GIG_KINDS,
  NC_FIRST,
  NC_PLACE,
  NC_SUR,
  PROJECT_KINDS,
  type GigKind,
} from "../src/engine/data/gigs";
import { GEO } from "../src/engine/data/geo";
import { BOX_SHARE, MEDIA_COST } from "../src/engine/data/hosting";
import { INDUSTRY } from "../src/engine/data/industries";
import { PLATFORM_SHARE } from "../src/engine/data/platforms";
import { SOFTWARE_PRICES } from "../src/engine/data/softwarePrices";
import { GEAR, PERKS } from "../src/engine/data/gear";
import { CARS, HOMES, RENT_M2, interp } from "../src/engine/data/life";
import { MEGAS } from "../src/engine/data/megacorps";
import { PIT, type Pit } from "../src/engine/data/pit";
import { STACKS, TECH } from "../src/engine/data/tech";
import { COST } from "../src/engine/family";
import { TECHS } from "../src/engine/research";
import { MULT } from "../src/engine/funding";
import { SECTOR_MULT } from "../src/engine/ranking";
import { GDP, NEWS, TECH as TECH_MOOD } from "../src/engine/macro";
import { BASE as SELF_BASE, SMI } from "../src/engine/data/selfEmployed";
import { SELF } from "../src/engine/data/selfemp";
import { SKILL_DEF } from "../src/engine/data/skills";
import { BASE, PATH } from "../src/engine/data/wagePaths";
import { WORLD } from "../src/engine/data/world";
import { MORE } from "../src/engine/career";
import { BANKS } from "../src/engine/data/banks";
import { BANK_LOANS, LENDERS, REG_FEES, type Lender } from "../src/engine/data/finance";
import {
  AI_USER,
  API_CALLS,
  API_REQ_COST,
  DIST_MB,
  HOST_BASE,
  HOST_GB,
  LICENCE,
  LINE_GB,
  PAGE_MB,
  PAGES,
} from "../src/engine/data/hosting";
import { agencyName, localFirms } from "../src/engine/localNames";
import { womenPoints } from "../src/engine/sex";
import { PROVIDERS } from "../src/engine/employment";
import { roleTools } from "../src/engine/data/roleTools";
import { CONTINENT_OF } from "../src/engine/data/atlas/parse";
import * as permits from "../src/engine/data/permits";
import { FILING } from "../src/engine/data/gestorias";
import { firmLang } from "../src/engine/data/localFirms";
import { STRICT } from "../src/engine/employment";
import { ONLINE } from "../src/engine/data/onlineAccountants";
import { EXCHANGES } from "../src/engine/market";
import { GENERIC, REG } from "../src/engine/registry";
import { holidayList } from "../src/engine/holidays";

/** a holiday as [code, first year, last year] */
const hol = (cc: string) => holidayList(cc).map((h) => (typeof h === "string" ? [h, 0, 9999] : [h[0], h[1], h[2] ?? 9999]));
/** The few tax rules that are functions, by name: a fixed credit, or a formula written in Rust. */
const credit = (cc: string, p: Pit): [string, number] | null => {
  if (!p.credit) return null;
  if (cc === "IT" || cc === "NL") return [cc, 0];
  if (cc === "EE") return [cc, p.br![0][1]];
  if (p.credit(0) !== p.credit(1e6)) throw new Error(`${cc}: write this tax credit in dzygar/game/src/living.rs`);
  return ["fixed", p.credit(0)];
};
// JSON has no infinity: it is written as null
const pit = (cc: string, p: Pit) => {
  if (p.formula && cc !== "DE") throw new Error(`${cc}: write this tax formula in dzygar/game/src/living.rs`);
  return {
    from: p.from,
    ss: p.ss.map((b) => [b.from, b.to, b.rate]),
    ded: p.ssDeduct,
    allow: p.allow,
    br: p.br ?? [],
    formula: !!p.formula,
    on: p.onTax ?? 0,
    credit: credit(cc, p),
    levy: p.levy ?? [],
  };
};
/** paid holidays by law, as [from year, days] */
const vac = (v: (typeof WORLD)[number]["vac"]) => {
  if (typeof v === "number") return [[0, v]];
  const all = Array.from({ length: 80 }, (_, i) => [1990 + i, v(1990 + i)]);
  return all.filter(([, d], i) => !i || d !== all[i - 1][1]);
};
const codes = [...new Set([...Object.keys(CNAME), ...WORLD.map((w) => w.cc), ...CITIES.map((c) => c.cc)])];
const gig = (k: GigKind) => ({ ...k, rep: k.rep ?? 0, tail: k.tail ?? "", to: k.to, mix: Object.entries(k.mix) });
const route = (r: permits.Route) => {
  const min = typeof r.need === "object" ? r.need.min : [];
  return { ...r, need: min.length ? "min" : r.need, min };
};
/** the clients of each type, in order */
const byType = (all: [string, string][]) => {
  const out: [string, string[]][] = [];
  for (const [type, name] of all) {
    const last = out[out.length - 1];
    if (last?.[0] === type) last[1].push(name);
    else out.push([type, [name]]);
  }
  return out;
};
/** what matters of a loan's terms once you've asked for it */
const terms = (l: Omit<Lender, "id" | "n" | "from" | "prod"> & { prod?: string }) => ({
  prod: l.prod ?? "",
  kind: l.kind,
  guar: l.guar,
  grace: l.grace ?? 0,
  fee: l.fee,
  min: l.zMin,
  req: l.req,
  least: l.min,
  most: l.max,
  terms: l.terms,
  spread: l.spread,
  days: l.days,
  dscr: l.dscr,
  sales: l.revCap ?? 0,
  own: l.match ?? 0,
});
/** the kinds of work a job title belongs to */
const TRACKS = [0, 1, 2, 3, 4, 5, 6];
const cycles = [...new Set(CITIES.map((c) => JSON.stringify(c.cycle)))];
const ownAreas = (c: (typeof CITIES)[number]) =>
  listingAreas(c.id, c.cc).join() !==
  genericAreas(c.cc)
    .map(([n]) => n)
    .join();
const tables = {
  roles: ROLES.map((r) => ({ id: r.id, l: r.l, from: r.from ?? 0, tools: roleTools(r.id, 9999) })),
  countries: codes.map((cc) => ({ cc, name: CNAME[cc] ?? cc, hol: hol(cc) })),
  // thousands of them: the values alone, in the order of the Rust struct
  cities: CITIES.map((c) => [c.id, c.l, c.cc, c.pay, c.price, cycles.indexOf(JSON.stringify(c.cycle)), c.rent, c.desk]),
  /** office prices against 2019, by year: most cities share one */
  cycles: cycles.map((c) => JSON.parse(c)),
  areas: Object.fromEntries(CITIES.filter(ownAreas).map((c) => [c.id, listingAreas(c.id, c.cc)])),
  genericAreas: Object.fromEntries([...new Set(CITIES.map((c) => c.cc))].map((cc) => [cc, genericAreas(cc).map(([n]) => n)])),
  osmOffices: Object.fromEntries(Object.keys(OSM_CITIES).map((id) => [id, osmPool(id).map((b) => b.id)])),
  osmHomes: Object.fromEntries(Object.keys(OSM_CITIES).map((id) => [id, osmPool(id, "home").map((b) => b.id)])),
  homeAreas: Object.fromEntries(
    CITIES.filter((c) => JSON.stringify(areasOf(c.id, false)) !== JSON.stringify(genericAreas(c.cc))).map((c) => [
      c.id,
      areasOf(c.id, false),
    ]),
  ),
  houseAreas: HOUSE_AREAS,
  agencies: AGENCIES.map((a) => ({
    id: a.id,
    name: a.name,
    pool: a.pool,
    skill: a.skill,
    neg: a.neg,
    off: a.offMkt,
    from: a.from,
    kinds: a.kinds,
    reach: a.reach,
    buyFee: a.buyFee,
    rentFee: a.rentFee,
    flat: a.flat ?? 0,
    retainer: a.retainer,
    days: a.days,
    excl: a.excl,
  })),
  buyRules: BUY_RULES,
  residence: RES_ROUTES,
  ownResidence: GENERIC_SELF(0),
  agencyNames: Object.fromEntries(
    codes.map((cc) => [
      cc,
      Object.fromEntries(
        AGENCIES.map((a) => [a.id, agencyName(a, cc), a.name] as const)
          .filter(([, n, usual]) => n !== usual)
          .map(([id, n]) => [id, n]),
      ),
    ]),
  ),
  spaces: REAL_SPACES,
  gear: GEAR.map((g) => ({
    id: g.id,
    name: g.name,
    ergo: g.ergo ?? 0,
    stand: !!g.stand,
    from: g.from,
    cls: g.cls ?? 1,
    inch: g.inch ?? 0,
    crt: g.panel === "CRT",
    cat: g.cat,
    price: g.price,
    brand: g.brand,
    to: g.to,
  })),
  homes: HOMES.map((h) => ({ id: h.id, l: h.l, m2: h.m2, share: h.share ?? 1, parents: !!h.parents, mor: h.mor, buy: h.buy })),
  cars: CARS.map((c) => ({ id: c.id, brand: c.brand, name: c.name, from: c.from, to: c.to, price: c.price, ev: !!c.ev, mor: c.mor })),
  perks: PERKS.map((p) => ({
    id: p.id,
    name: p.name,
    group: p.group,
    morale: p.morale,
    monthly: p.monthly,
    from: p.from,
    price: p.price,
    place: p.minLayout,
    note: p.note,
  })),
  noncompete: [...Object.entries(NC_LAW), ["", NC_DEFAULT] as const].map(([cc, l]) => ({ cc, max: l.max, pay: l.pay, enforce: l.enforce })),
  probation: PROBATION,
  severance: WORLD.flatMap((w) => (w.terms ? [{ cc: w.cc, notice: w.terms[0], weeks: w.terms[1], cap: w.terms[2] }] : [])),
  dismissals: DISMISSAL_RULES,
  bigTypes: [...BIG_TYPES],
  gigs: { gig: GIG_KINDS.map(gig), project: PROJECT_KINDS.map(gig) },
  languages: ["PHP", "Perl", "Python", "JavaScript", "Java"].map((l) => [l, TECH[l].y]),
  firms: {
    small: CLIENTS,
    big: BIG_CLIENTS,
    first: NC_FIRST,
    last: NC_SUR,
    place: NC_PLACE,
    local: [...new Set(CITIES.map((c) => c.cc))]
      .filter((cc) => cc !== "ES")
      .map((cc) => ({ cc, small: byType(localFirms(cc).small), big: byType(localFirms(cc).big), emp: localFirms(cc).emp })),
    /** more employers in Spain */
    emp: MORE,
  },
  jobs: [1990, 2008, 2012, 2016].map((from) => ({
    from,
    intern: TRACKS.map((t) => jobTitle(t, 0, true, from)),
    titles: TRACKS.map((t) => LV.map((_, l) => jobTitle(t, l, false, from))),
  })),
  base: Object.entries(BASE_RATE).map(([y, v]) => [+y, v]),
  employers: Object.entries(COUNTRIES).map(([cc, c]) => ({
    cc,
    l: c.l,
    ss: c.ss,
    cit: c.cit,
    setup: c.setup,
    // the first year in which only profits paid out are taxed
    kept: Array.from({ length: 80 }, (_, i) => 1990 + i).find((y) => c.distributed?.(y)) ?? null,
  })),
  selfBase: SELF_BASE,
  selfEmployed: Object.entries(SELF).map(([cc, all]) => ({
    cc,
    all: all.map((x) => ({
      from: x.from,
      name: x.name,
      bands: x.bands.map((b) => [b.from, b.to, b.rate]),
      min: x.min,
      start: x.start ? [x.start.months, x.start.fee] : null,
    })),
  })),
  news: NEWS.map(([day, title, text]) => [day, title.key, text.key]),
  skillNames: Object.values(SKILL_DEF).map((d) => d.l),
  holidays: WORLD.map((w) => ({ cc: w.cc, days: vac(w.vac) })),
  giants: MEGAS.map((m) => ({
    id: m.id,
    name: m.name,
    cc: m.cc,
    city: m.city,
    founded: m.founded,
    arc: m.arc,
    rpe: m.rpe,
    enters: m.enters,
  })),
  rent: RENT_M2,
  child: COST,
  pit: Object.entries(PIT).map(([cc, all]) => ({ cc, all: all.map((p) => pit(cc, p)) })),
  wages: Object.entries(PATH).map(([cc, path]) => ({ cc, path, now: BASE[cc] ? interp(BASE[cc], 2024) : null })),
  stacks: Object.entries(STACKS).flatMap(([g, all]) => all.map((o) => ({ g, ...o }))),
  langs: Object.entries(TECH).flatMap(([id, x]) => (x.lang ? [{ id, lang: x.lang }] : [])),
  techs: TECHS.map((x) => ({ id: x.id, g: x.g, v: x.o.v, cost: x.cost })),
  cats: Object.entries(CATS).map(([id, c]) => ({
    id,
    l: c.l,
    from: c.from,
    b2b: c.b2b,
    size: c.M,
    p: c.p,
    q: c.q,
    churn: c.churn,
    hype: c.hype,
    features: c.features,
    requests: c.requests,
    group: c.need?.group ?? "",
    any: c.need?.any ?? [],
  })),
  models: Object.entries(MODELS).map(([id, m]) => ({
    id,
    price: m.price,
    conv: m.conv,
    reach: MODEL_HOW[id as keyof typeof MODEL_HOW].reach,
    note: m.note,
  })),
  industries: Object.values(INDUSTRY).map((i) => ({
    id: i.id,
    l: i.l,
    share: i.share,
    value: i.value,
    rules: i.rules.map((r) => ({ from: r.from, l: r.l, f: r.f ?? "" })),
  })),
  devices: PLATFORM_SHARE,
  software: SOFTWARE_PRICES,
  boxes: { desktop: BOX_SHARE.desktop, game: BOX_SHARE.game, media: MEDIA_COST },
  /** what the stock market pays for a software company's yearly sales */
  sector: SECTOR_MULT,
  multiples: Object.entries(MULT).map(([y, v]) => [+y, v]),
  gdp: Object.entries(GDP).map(([y, v]) => [+y, v]),
  mood: Object.entries(TECH_MOOD).map(([y, v]) => [+y, v]),
  minimum: Object.entries(SMI).map(([y, v]) => [+y, v]),
  currencies: Object.entries(CURRENCIES).map(([cc, c]) => ({
    cc,
    code: c.code,
    rate: c.rate ?? [],
    peg: c.peg ?? null,
    euro: c.euroFrom ?? null,
  })),
  geo: Object.entries(GEO).map(([cc, g]) => ({ cc, ...g })),
  names: Object.entries(NAMES).map(([cc, [first, last]]) => ({ cc, first, last, women: womenPoints(cc) })),
  banks: BANKS.map((b) => ({
    id: b.id,
    n: b.n,
    cc: b.cc,
    kind: b.kind,
    from: b.from,
    to: b.to ?? null,
    next: b.next ?? null,
    fee: b.fee,
    biz: b.biz,
    od: b.od,
  })),
  /** what each kind of bank lends */
  loans: Object.entries(BANK_LOANS).map(([kind, all]) => ({ kind, all: all.map(terms) })),
  /** lenders that aren't banks, and those of old saves */
  lenders: LENDERS.map((l) => ({ id: l.id, n: l.n, from: l.from, ...terms(l) })),
  hosting: {
    base: HOST_BASE,
    gb: HOST_GB,
    page: PAGE_MB,
    pages: PAGES,
    line: LINE_GB,
    licence: LICENCE,
    ai: AI_USER,
    request: API_REQ_COST,
    calls: API_CALLS,
    download: DIST_MB,
  },
  techYears: Object.fromEntries(Object.entries(TECH).map(([id, x]) => [id, x.y])),
  channels: CHANNELS.map(([id, , cost, rate, bonus]) => ({ id, cost, rate, bonus })),
  /** the biggest pools of developers first */
  pool: Object.entries(POOL).sort((a, b) => b[1] - a[1]),
  continents: CONTINENT_OF,
  providers: PROVIDERS.map((p) => ({ id: p.id, name: p.name, from: p.from, fee: p.fee, n: p.n, q: p.q, cm: p.cm })),
  strict: STRICT,
  filings: Object.entries(FILING).map(([cc, f]) => ({ cc, ...f })),
  /** the online accountant in the country's language */
  online: Object.fromEntries(
    codes.filter((cc) => (ONLINE[firmLang(cc)] ?? "TaxDesk") !== "TaxDesk").map((cc) => [cc, ONLINE[firmLang(cc)]]),
  ),
  exchanges: EXCHANGES.map((e) => ({
    id: e.id,
    name: e.name,
    index: e.index,
    from: e.from,
    close: Object.entries(e.close).map(([y, v]) => [+y, v]),
  })),
  forming: Object.fromEntries(
    [...Object.entries(REG), ["", GENERIC] as const].map(([cc, r]) => {
      const eur = (all: typeof r.cap.llc) => all.map(([y, c]) => [y, c ? (c.eur ?? (c.cur === "EUR" ? c.amt : 0)) : 0]);
      return [
        cc,
        { registry: r.registry, deed: r.deed, notary: r.notary.map(([y, v]) => [y, +v]), llc: eur(r.cap.llc), corp: eur(r.cap.corp) },
      ];
    }),
  ),
  regFees: REG_FEES,
  permits: {
    eeaFrom: permits.EEA_FROM,
    eeaTo: permits.EEA_TO,
    transitions: permits.TRANSITIONS.map((x) => ({ ...x, gaps: x.gaps ?? [] })),
    candidates: permits.CANDIDATES,
    routes: Object.fromEntries([...Object.keys(permits.ROUTES), "DK"].map((cc) => [cc, permits.routesOf(cc, true).map(route)])),
    eu: permits.routesOf("", true).map(route),
    other: permits.routesOf("", false).map(route),
    blue: permits.BLUE_DE,
    km: permits.KM_NL,
    h1b: Array.from({ length: 60 }, (_, i) => [1990 + i, permits.h1bOdds(1990 + i)]),
  },
  female: [...FEMALE],
};
writeFileSync(fileURLToPath(new URL("../dzygar/game/src/tables.json", import.meta.url)), JSON.stringify(tables));
