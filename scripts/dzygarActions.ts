import {
  dealsMonth,
  feed,
  focusOptions,
  listCompany,
  makeHomeListing,
  makeListing,
  makeOffer,
  makeRequest,
  planFor,
  proposals,
  strategyOf,
} from "../src/testPlay";
// [#321] One action of each kind for an unusual game, so the fuzz test (scripts/dzygarFuzz.ts) tries
// everything the player and the leaders can do, valid or not. Makers may prepare the game for it.
import { AGENCIES } from "../src/engine/agents";
import { BANKS } from "../src/engine/data/banks";
import { BUY_RULES } from "../src/engine/data/propertyRules";
import { RES_ROUTES } from "../src/engine/data/residence";
import { CARS, HOMES } from "../src/engine/data/life";
import { countryFacts } from "../src/engine/countryInfo";
import type { Action, GameState } from "../src/engine";
import { CATS, MODELS, type CategoryId } from "../src/engine/data/categories";
import { CHANNELS, ROLES, topRole } from "../src/engine/data/people";
import { INDUSTRY, type IndustryId } from "../src/engine/data/industries";
import { STACKS, TECH, type StackGroup } from "../src/engine/data/tech";
import { CITIES, cityById } from "../src/engine/data/offices";
import { syncSkills } from "../src/engine/data/skills";
import { GEAR, PERKS } from "../src/engine/data/gear";
import { EVENTS } from "../src/engine/events";
import { lendersNow } from "../src/engine/finance";
import { usedPCs } from "../src/engine/gear";
import { EXCHANGES } from "../src/engine/market";
import { PROVIDERS } from "../src/engine/employment";
import { spinOuts } from "../src/engine/group";
import { banking } from "../src/engine/banks";
import type { Rng } from "../src/engine/rng";
import type { Duty, Office, RoleId } from "../src/engine/types";
import { year } from "../src/engine/core";
import { feedMsg } from "../src/i18n/messages";
import { scrambleExec } from "./dzygarScramble";

const DUTIES: Duty[] = ["build", "support", "growth", "ops", "sre", "security", "clients", "product", "finance", "people", "legal"];
type Make = (s: GameState, r: Rng) => Action;

/** one of them, or sometimes something that isn't there */
const one = (r: Rng, all: { id: string }[], miss = 0.03) => (all.length && !r.chance(miss) ? r.pick(all).id : "nothing");
const some = <T>(r: Rng, all: readonly T[], p: number) => all.filter(() => r.chance(p));
const roles = ROLES.map((x) => x.id);
/** mostly a company that can hire */
function ready(s: GameState, r: Rng) {
  if (r.chance(0.9)) s.employment = null;
  if (s.company && r.chance(0.9)) s.company.form = s.company.form === "sole" ? "llc" : s.company.form;
  if (r.chance(0.9)) s.bank = true;
  if (r.chance(0.8)) s.cash = r.range(1_000, 5e6);
  if (r.chance(0.7)) for (const o of s.offices) o.desks += r.int(0, 60);
}
/** something about your own money, sometimes before there is a company */
function own(s: GameState, r: Rng, a: Action): Action {
  if (r.chance(0.3)) s.company = null as never;
  if (r.chance(0.5)) s.savings = r.range(0, 5_000);
  return a;
}
const rich = (s: GameState, r: Rng) => {
  s.cash = r.pick([r.range(0, 5e3), r.range(0, 1e5), 5e6]);
};
/** an office listing, maybe from an agency or in another country */
const listing = (s: GameState, r: Rng) => {
  const l = makeListing(s, r.chance(0.3) ? r.pick(CITIES).id : undefined, r.chance(0.6) ? "office" : "cowork");
  if (r.chance(0.5)) l.via = r.pick(AGENCIES).id;
  s.officeMarket.push(l);
  if (r.chance(0.3)) signed(s, r, "office", l.city);
  return r.chance(0.03) ? "gone" : l.id;
};
/** an exclusive search in the same country */
const signed = (s: GameState, r: Rng, kind: "home" | "office", city: string) =>
  (s.briefs ??= []).push({
    ...brief(s, r),
    ag: r.pick(AGENCIES.filter((a) => a.excl)).id,
    id: "br-y",
    kind,
    cc: cityById(city).cc,
    at: s.day - 3,
    due: s.day + 9,
    until: s.day + r.int(-3, 60),
  });
const brief = (s: GameState, r: Rng) => {
  const c = cityById(r.pick([s.home.city ?? "bcn", ...s.offices.map((o) => o.city), r.pick(CITIES).id]));
  return {
    ag: r.pick(AGENCIES).id,
    deal: r.pick(["buy", "rent"] as const),
    cc: c.cc,
    ...(r.chance(0.6) ? { city: c.id } : {}),
    ...(r.chance(0.5) ? { max: r.int(500, 5_000), minSize: r.int(20, 80), minCond: 50 } : {}),
    w: { price: r.int(0, 5), morale: 2, cond: 1, size: 3 },
  };
};
const premises = (s: GameState, r: Rng) => {
  while (s.offices.length < 2) s.offices.push({ ...structuredClone(s.offices[0] ?? OFFICE), id: `of-x${s.offices.length}` });
  return r.pick(s.offices);
};
const OFFICE = {
  id: "",
  city: "bcn",
  kind: "office",
  name: "Harbour Works",
  m2: 120,
  desks: 12,
  cond: 60,
  own: false,
  rent: 900,
  value: 0,
  deposit: 1_800,
  since: 0,
  loan: null,
} as Office;
/** other tenants asking about an office */
const asks = (s: GameState, r: Rng, id: string) => {
  if (r.chance(0.6))
    feed(s, "decision", feedMsg("They said no."), feedMsg("They said no."), [
      { label: feedMsg("Not now"), action: { t: "letOffice", id, who: "Other", rent: 900, years: 2 } },
      { label: feedMsg("Not now"), action: { t: "sublet", office: id, who: "Other", desks: 2, rent: 90, months: 2 } },
    ]);
};
const debt = (r: Rng) => ({
  bal: r.int(1, 200_000),
  rate: 0.045,
  pay: r.int(1_500, 3_000),
  left: r.int(100, 200),
  months: 240,
  ...(r.chance(0.5) ? { bank: r.pick(BANKS).id } : {}),
});
const part = (r: Rng) => ({
  ...(r.chance(0.7) ? { amt: r.pick([0, 0.4, 900, 5_000, 1e6]) } : {}),
  ...(r.chance(0.6) ? { mode: r.pick(["pay", "term"] as const) } : {}),
});
/** somebody with money, maybe a job, a home of their own, debts or homes to let */
const homeowner = (s: GameState, r: Rng) => {
  s.savings = r.pick([r.range(-500, 5e3), r.range(0, 1e5), 3e6]);
  if (r.chance(0.6))
    s.home = {
      id: r.pick(["studio", "flat2", "house", s.home.id]),
      own: true,
      value: r.int(40_000, 300_000),
      since: s.day - 90,
      loan: r.chance(0.7) ? debt(r) : null,
      city: r.pick(["bcn", s.home.city ?? "bcn", r.pick(CITIES).id]),
      area: "Centre",
      f: 1.1,
      fr: 0.9,
    };
  if (!HOMES.some((h) => h.id === s.home.id)) s.home.id = r.pick(HOMES.filter((h) => h.buy)).id;
  if (r.chance(0.5)) for (const p of s.people) if (p.founder) p.salary = r.int(0, 40_000);
  if (r.chance(0.1)) s.pdebt = { since: s.day - 90, step: r.int(0, 2) } as never;
  if (r.chance(0.1)) s.age0 = 2;
  if (r.chance(0.3)) s.hometown = r.pick(CITIES).id;
  if (r.chance(0.3)) for (const p of s.people) if (p.founder) [p.mode, s.meAutoRemote] = ["remote", r.chance(0.6)];
  abroad(s, r);
};
const abroad = (s: GameState, r: Rng) => {
  if (r.chance(0.4)) for (const p of s.people) if (p.founder) p.cc = r.pick(CITIES).cc;
  if (r.chance(0.3)) s.savings = 5e5;
  if (r.chance(0.2))
    (s.permits ??= []).push({
      id: "x",
      kind: r.pick(["stay", "prop"]),
      name: "You",
      pid: "me",
      cc: "ES",
      dest: r.pick(["US", "PL", "HU"]),
      route: "self",
      routeName: "Business person visa",
      start: s.day,
      ready: s.day + 50,
      refuse: 0.1,
      fee: 5,
    } as never);
  if (r.chance(0.2)) (s.residence ??= {})[r.pick(CITIES).cc] = { name: "E-2 treaty investor visa", kind: "invest", since: 1 };
  if (r.chance(0.3)) s.buyPermits = Object.fromEntries(Object.keys(BUY_RULES).map((cc) => [cc, s.day + r.int(-9, 90)]));
};
const home = (s: GameState, r: Rng) => {
  const l = makeHomeListing(
    s,
    r.pick(
      [s.home.city ?? "bcn", s.home.city ?? "bcn", r.pick(CITIES).id, r.pick(["waw", "bud", "zag", "syd"])].filter((c) =>
        CITIES.some((x) => x.id === c),
      ),
    ),
  );
  if (r.chance(0.5)) l.via = r.pick(AGENCIES).id;
  (s.homeMarket ??= []).push(l);
  if (r.chance(0.3)) signed(s, r, "home", l.city);
  return l;
};
/** a home you let, or keep empty */
const letHome = (s: GameState, r: Rng) => {
  homeowner(s, r);
  const l = home(s, r);
  (s.props ??= []).push({
    id: "pr-x",
    type: l.type,
    area: l.area,
    value: r.int(40_000, 300_000),
    paid: r.int(40_000, 200_000),
    since: s.day - 90,
    loan: r.chance(0.7) ? debt(r) : null,
    tenant: r.chance(0.5)
      ? { rent: 700, until: s.day + r.int(10, 900), arrears: 0, since: s.day - 60, ...(r.chance(0.2) ? { out: s.day + 9 } : {}) }
      : null,
    vacantSince: s.day,
    ...(r.chance(0.7) ? { city: l.city, m2: l.m2, f: l.f, fr: l.fr, cond: l.cond } : {}),
    ...(r.chance(0.6) ? { use: r.pick(["let", "empty"] as const), noRenew: r.chance(0.5) } : {}),
  });
  if (r.chance(0.1)) s.movedDay = s.day;
  return r.chance(0.03) ? "gone" : "pr-x";
};
/** an outsourcing company with clients and people of its own */
const arm = (s: GameState, r: Rng) => {
  const x = r.pick(s.subs!);
  if (r.chance(0.85)) x.kind = "outsourcing";
  if (r.chance(0.5)) x.cc ??= "ES";
  for (const t of s.teams) if (r.chance(0.5)) t.sub = x.id;
  for (const d of x.deals ?? []) if (r.chance(0.3)) d.people = d.people.slice(1);
  if (x.kind === "outsourcing") while ((x.requests ??= []).length < 3) x.requests.push(makeRequest(s, x));
  for (const q of x.requests ?? []) if (r.chance(0.5)) q.need = r.int(0, 50);
  if (r.chance(0.3)) x.deals = [];
  return x;
};
/** a team that works for clients, sometimes with something that keeps it at home */
const clientTeam = (s: GameState, r: Rng) => {
  const t = r.pick(s.teams);
  if (r.chance(0.9)) t.sub = undefined;
  if (r.chance(0.9)) t.focus = "clients";
  if (r.chance(0.8)) t.alloc = t.alloc.filter((a) => a.target.kind !== "product");
  if (r.chance(0.8))
    for (const p of s.people)
      if (t.members.includes(p.id) && !p.founder && (p.track === "mgr" || topRole(p.role)))
        Object.assign(p, { track: "ic", level: Math.min(p.level, 5), role: "backend" });
  if (r.chance(0.8)) t.members = t.members.filter((id) => !s.people.find((p) => p.id === id)?.founder);
  for (const p of s.people) if (r.chance(0.1)) p.mode = "remote";
  if (r.chance(0.8)) s.cash = 5e5;
  return t;
};
/** a quarter's meeting with goals and steps */
const meeting = (s: GameState, r: Rng) => {
  scrambleExec(s, r.int(1, 1e6), 73);
  if (r.chance(0.2)) s.exec = undefined;
};
const companies = (s: GameState, r: Rng) => {
  s.world ??= undefined as never;
  if (r.chance(0.7)) dealsMonth(s);
  const all = s.world?.deals ?? [];
  if (all[0] && r.chance(0.3)) all[0].firm = s.world!.firms[0]?.id;
  for (const d of all) {
    if (r.chance(0.3)) d.heads = r.int(1, 80);
    if (r.chance(0.3)) d.dd = true;
    if (r.chance(0.2)) d.items = undefined;
    if (r.chance(0.2)) d.margin = 0.01;
  }
  s.cash = r.chance(0.85) ? 5e8 : 9e4;
  return all;
};
/** offices people can be asked to move to */
const elsewhere = (s: GameState, r: Rng) => {
  premises(s, r);
  s.offices.forEach((o, i) => {
    if (r.chance(0.5)) o.desks += r.int(0, 200);
    if (i && r.chance(0.5)) o.city = r.pick([s.offices[0].city, "mad", "vlc", r.pick(CITIES).id]);
    if (r.chance(0.8)) o.sublet = undefined;
  });
  if (r.chance(0.5)) s.jobs = [];
  if (r.chance(0.8)) s.cash = 5e6;
  if (r.chance(0.7)) s.entities = undefined;
  for (const p of s.people) if (r.chance(0.6)) p.relocAsk = undefined;
  if (r.chance(0.6)) s.permits = undefined;
};
const topic = (r: Rng) => {
  const g = r.pick(Object.keys(STACKS) as StackGroup[]);
  return `${g}:${r.pick(STACKS[g]).v}`;
};
/** what an offer says, or leaves to the post */
const terms = (r: Rng, ask: number) => ({
  ...(r.chance(0.8) ? { salary: r.pick([50, ask * 0.8, ask, ask * 1.2, ask * 1.5]) } : {}),
  ...(r.chance(0.6) ? { mode: r.pick(["onsite", "hybrid", "remote"] as const) } : {}),
  ...(r.chance(0.6) ? { eng: r.pick(["employee", "contractor", "freelance", "eor"] as const) } : {}),
  ...(r.chance(0.2) ? { provider: r.pick(PROVIDERS).id } : {}),
});
/** a team with several things to do, in all kinds of setups */
function busy(s: GameState, r: Rng) {
  const t = r.pick(s.teams);
  if (r.chance(0.7))
    t.alloc = [
      ...some(r, s.products, 0.6).map((p) => ({ target: { kind: "product" as const, id: p.id }, share: r.range(0, 1) })),
      ...some(r, s.contracts, 0.4).map((c) => ({ target: { kind: "contract" as const, id: c.id }, share: r.range(0, 1) })),
      ...(r.chance(0.3) ? [{ target: { kind: "bizdev" as const }, share: r.range(0, 1) }] : []),
    ];
  if (r.chance(0.4)) t.duties = r.chance(0.5) ? undefined : some(r, DUTIES, 0.3);
  return t;
}

/** the same game some years later or earlier */
const era = (s: GameState, y: number, m = 1) => {
  s.start = new Date(Date.UTC(y, m - 1, 15) - s.day * 864e5).toISOString().slice(0, 10) as typeof s.start;
};
/** just you, maybe with a job, before or after having a company */
const alone = (s: GameState, r: Rng, job = 0.9) => {
  if (r.chance(0.95)) s.people = s.people.filter((p) => p.founder);
  if (r.chance(0.5)) s.company = null as never;
  if (r.chance(0.85)) s.contracts = [];
  const me = s.people.find((p) => p.founder)!;
  if (r.chance(0.5)) me.sk = [r.int(5, 99), r.int(5, 99), r.int(5, 99), r.int(5, 99)];
  if (r.chance(0.3)) me.vacUsed = r.int(0, 25);
  if (!r.chance(job)) return;
  const o = opening(s, r),
    since = s.day - r.pick([5, 100, 200, 500, 1_500, 2_500]);
  s.employment = {
    client: o.company,
    salary: o.salary,
    since,
    sideShare: 0.2,
    raiseAt: s.day + 90,
    lvl: o.lvl,
    role: o.role,
    reviews: 0,
    intern: o.intern,
    track: o.track,
    remote: false,
    accrued: r.range(0, 2_000),
    ...(r.chance(0.8) ? { city: o.city } : {}),
    ...(r.chance(0.3) ? { leaving: s.day + r.int(0, 20) } : {}),
  };
  s.cv.push({ company: o.company, ctype: o.ctype, from: since, roles: [{ day: since, title: o.role }] });
};
const opening = (s: GameState, r: Rng) => {
  const intern = r.chance(0.2),
    known = Object.keys(s.clients);
  return {
    id: "op-x",
    company: known.length && r.chance(0.5) ? r.pick(known) : "Harbour Works",
    ctype: "startup",
    role: "Web developer",
    lvl: intern ? 0 : r.int(0, 8),
    track: r.int(0, 6),
    intern,
    techs: ["PHP", "SQL"],
    salary: r.int(20, 90) * 50,
    need: 40,
    expires: s.day + 20,
    remote: r.chance(0.3),
    city: r.pick(CITIES).id,
  };
};
const offered = (s: GameState, r: Rng) => {
  if (r.chance(0.05)) return;
  const { id, company, need, expires, ...o } = opening(s, r);
  s.jobOffer = { ...o, id, client: company, expires: s.day + r.int(-1, 9), sideShare: 0.2 };
};
/** client work on the table, some of it from people who owe you money */
const offers = (s: GameState, r: Rng) => {
  ready(s, r);
  while (s.offers.length < 5) {
    const o = makeOffer(s, r.chance(0.4) ? "project" : "gig");
    if (o) s.offers.push(o);
  }
  const o = r.pick(s.offers);
  if (r.chance(0.5)) o.patience = r.next();
  if (r.chance(0.5)) o.net = r.pick([0, 15, 60]);
  if (r.chance(0.3)) o.dl = 2;
  if (r.chance(0.15)) o.neg = { p: true, t: true, d: true, n: true };
  if (r.chance(0.5)) {
    invoice(s, r, o.client);
    invoice(s, r, o.client);
  }
  return r.chance(0.03) ? "gone" : o.id;
};
const invoice = (s: GameState, r: Rng, client?: string) => {
  const known = Object.keys(s.clients),
    due = s.day - r.pick([-5, 3, 12, 40, 90]);
  const x = {
    id: `inv-x${s.receivables.length}`,
    client: client ?? (known.length ? r.pick(known) : "Harbour Works"),
    title: "New shop",
    amt: r.pick([300, 1_500, 9_000]),
    issued: due - 30,
    due,
    pays: due + 60,
    bad: r.chance(0.4),
    note: r.chance(0.5) ? "Final invoice" : "",
    ...(r.chance(0.3) ? { reminded: s.day - r.int(2, 30) } : {}),
    ...(r.chance(0.3) ? { cl: { late: r.chance(0.6), keep: r.chance(0.6) } } : {}),
    ...(r.chance(0.3) ? { stage: r.pick(["letter", "letter", "court", "agency"] as const) } : {}),
  };
  s.receivables.push(x as GameState["receivables"][number]);
  if (r.chance(0.3)) s.cash = 10;
  return r.chance(0.03) ? "gone" : x.id;
};
/** other accounts of yours, some of them abroad, that pay for something */
const accounts = (s: GameState, r: Rng) => {
  homeowner(s, r);
  if (r.chance(0.4)) era(s, r.pick([1999, 2003, 2015, 2024]), 8);
  if (r.chance(0.2)) s.pbank = r.pick(BANKS).id;
  s.paccts = Array.from({ length: r.int(0, 3) }, (_, i) => {
    const b = r.pick(BANKS);
    return { id: `pa-${i}`, bank: b.id, cc: b.cc === "*" ? r.pick(["ES", "GB", "UA"]) : b.cc, bal: r.pick([0, 40, 9_000]), tx: [] };
  });
  const id = one(r, s.paccts);
  if (r.chance(0.6))
    s.route = { pay: id, ...(r.chance(0.5) ? { living: id } : {}), ...(r.chance(0.6) ? { props: { a: id, b: "pa-1" } } : {}) };
  return r.chance(0.3) ? "main" : one(r, s.paccts);
};
/** a company or an office in a country */
const present = (s: GameState, r: Rng, cc: string) => {
  if (r.chance(0.7)) era(s, r.pick([2022, 2023, 2025]), r.pick([1, 3, 11]));
  if (r.chance(0.7)) (s.entities ??= []).push({ cc, kind: "sub", opened: 0, ready: 0 } as never);
};
const relative = (s: GameState, r: Rng) => {
  if (r.chance(0.7))
    s.family = {
      kids: r.chance(0.5) ? [{ name: "Ada", born: s.day - 9 }] : [],
      ...(r.chance(0.7) ? { partner: { name: "Noa", since: 5, ...(r.chance(0.4) ? { home: 9 } : {}) } } : {}),
      ...(r.chance(0.2) ? { due: { day: s.day + 50, carrier: "me" as const } } : {}),
      ...(r.chance(0.5) ? { lastLeave: 112 } : {}),
      ...(r.chance(0.3) ? { leaveDone: true } : {}),
      ...(r.chance(0.3) ? { looking: 4 } : {}),
    };
  if (r.chance(0.3)) s.age0 = -10;
  if (r.chance(0.3)) s.home.id = "parents";
};

/** loans, money and a past good enough to borrow more, or not */
const owing = (s: GameState, r: Rng) => {
  ready(s, r);
  if (r.chance(0.8)) s.creditBan = 0;
  if (r.chance(0.7)) s.firstRevDay = s.day - r.int(100, 900);
  if (r.chance(0.6)) for (const m of s.monthly) m.rev = m.cost * r.range(1, 3);
  if (r.chance(0.4)) s.loanApps = [];
  if (r.chance(0.5)) s.pbankDay = s.day - r.int(0, 400);
  if (r.chance(0.5)) s.loans.length = Math.min(1, s.loans.length);
  if (r.chance(0.6)) {
    const l = r.pick(lendersNow(s));
    const bal = r.int(500, 20_000);
    const { kind, guar } = l;
    const grace = l.grace ?? 0;
    s.loans.push({
      id: "ln-x",
      lid: l.id,
      lender: l.n,
      kind,
      guar,
      P: bal,
      bal,
      apr: 7,
      term: 24,
      left: 20,
      grace,
      pmt: 90,
      start: s.day - 90,
      missed: 0,
    });
  }
};
const boarded = (s: GameState, r: Rng) => {
  if (r.chance(0.4)) s.board = undefined;
  else if (r.chance(0.7)) {
    const seat = (k: "founder" | "investor" | "independent", i: number) => ({ n: `Member ${i}`, k });
    const seats = [seat("founder", 0), ...[1, 2, 3].map((i) => seat(r.pick(["investor", "independent"]), i))];
    s.board = { seats, conf: r.int(5, 95), hist: [], since: 0 };
  }
};
const ROUNDS = [
  { k: "angel", l: "Angel round", inv: 150_000, floor: 600_000 },
  { k: "seed", l: "Seed", inv: 600_000, floor: 2_500_000 },
  { k: "A", l: "Series A", inv: 4_000_000, floor: 12_000_000 },
  { k: "B", l: "Series B", inv: 15_000_000, floor: 50_000_000 },
  { k: "C", l: "Series C", inv: 40_000_000, floor: 150_000_000 },
  { k: "ipo", l: "IPO", inv: 150_000_000, floor: 800_000_000 },
];
/** a company investors may want */
const fundable = (s: GameState, r: Rng) => {
  boarded(s, r);
  if (s.company) s.company.form = r.pick(["corp", "corp", "llc", "sole"]);
  s.rounds = ROUNDS.slice(0, r.int(0, 6)).map((x) => ({
    k: x.k,
    l: x.l,
    day: s.day - 90,
    inv: x.inv,
    pre: x.floor,
    by: "Two local angels",
  }));
  if (r.chance(0.5)) s.cap = undefined;
  if (r.chance(0.9)) [s.termSheet, s.pitchAfter] = [undefined, undefined];
  if (r.chance(0.6) && s.products[0]) s.products[0].mrr = r.pick([9e4, 3e5, 1.2e6, 6e6]);
  if (r.chance(0.5))
    for (const p of s.people) if (r.chance(0.2) && !p.founder) Object.assign(p, { role: "accountant", track: "mgr", level: 5 });
  if (r.chance(0.5)) for (const m of s.monthly) m.rev = m.cost * 3;
  if (r.chance(0.2)) s.products.forEach((p) => (p.stage = r.pick(["dev", "beta", "live"])));
  if (r.chance(0.1)) s.products = [];
};
/** a company on the stock market, most times past the lock-up */
const listed = (s: GameState, r: Rng) => {
  boarded(s, r);
  rich(s, r);
  s.cap = [
    { n: "You", pct: r.range(0.001, 70), color: "#a98bff" },
    { n: "Halcyon Fund", pct: 12.5, color: "#5ad49a" },
  ];
  if (r.chance(0.7)) s.cap.push({ n: "Public shareholders", pct: 17.5, color: "#ff8f6b" });
  s.stock = undefined;
  if (r.chance(0.05)) return;
  listCompany(s, r.range(1e6, 9e8));
  const k = s.stock as unknown as NonNullable<GameState["stock"]>;
  if (r.chance(0.9)) k.lockUntil = s.day;
  if (r.chance(0.4)) k.issued = [[s.day - r.int(0, 700), r.int(0, 2e7)]];
};
/** kit in the store */
const spares = (s: GameState, r: Rng) => {
  const g = r.pick(GEAR);
  const id = r.chance(0.5) ? g.id : r.pick(s.people).gear.mon;
  if (r.chance(0.95)) (s.spares ??= {})[id] = r.int(1, 3);
  return id;
};
export const ACTIONS: Record<string, Make> = {
  price: (s, r) => ({ t: "price", id: one(r, s.products), price: r.pick([0, r.range(0.5, 200), r.range(0, 1e5)]), keep: r.chance(0.5) }),
  prices: (s, r) => ({ t: "prices", to: [[one(r, s.products), r.range(0.5, 200)]], keep: r.chance(0.5) }),
  endKept: (s, r) => ({ t: "endKept", id: one(r, s.products) }),
  priceAuto: (_, r) => ({ t: "priceAuto", v: r.chance(0.7) }),
  priorities: (s, r) => ({
    t: "priorities",
    id: one(r, s.products),
    ...(r.chance(0.7) ? { features: r.next(), bugs: r.next() } : {}),
    ...(r.chance(0.5) ? { debt: r.next() } : {}),
    ...(r.chance(0.3) ? { mig: r.next(), ops: r.next() } : {}),
  }),
  autoPick: (s, r) => ({ t: "autoPick", id: one(r, s.products), v: r.chance(0.5) }),
  prodFocus: (s, r) => ({
    t: "prodFocus",
    id: one(r, s.products),
    duty: r.pick(["build", "support", "marketing", "sales"] as const),
    v: r.pick([0, 0.5, 1, 2]),
  }),
  industry: (s, r) => ({
    t: "industry",
    id: one(r, s.products),
    industry: r.pick([...Object.keys(INDUSTRY), "", ""]) as IndustryId,
  }),
  newProduct: (s, r) => {
    const cat = r.pick(Object.keys(CATS)) as CategoryId,
      stack = Object.fromEntries((Object.keys(STACKS) as StackGroup[]).map((g) => [g, r.pick(STACKS[g]).v]));
    if (r.chance(0.05)) for (const p of s.people) p.gear.pc = "nopc";
    return {
      t: "newProduct",
      name: r.pick(["  Nube Nueva ", "Pilot", "Pilot", "Atlas", "Orbit", r.chance(0.3) ? "" : "Lumen", s.products[0]?.name ?? "One"]),
      cat,
      model: r.pick(Object.keys(MODELS)) as keyof typeof MODELS,
      stack: stack as never,
      features: r.chance(0.05) ? [] : some(r, CATS[cat].features, 0.5).concat("Something new"),
      team: one(r, s.teams, 0.2),
      ...(r.chance(0.4) ? { industry: r.pick(Object.keys(INDUSTRY)) as IndustryId } : {}),
    };
  },
  launch: (s, r) => {
    const id = one(r, s.products),
      p = s.products.find((x) => x.id === id);
    if (p && r.chance(0.8)) {
      p.stage = "beta";
      if (r.chance(0.8)) p.frozen = p.closing = undefined;
    }
    return { t: "launch", id };
  },
  night: (s, r) => {
    const id = one(r, s.products),
      p = s.products.find((x) => x.id === id);
    if (p && r.chance(0.8)) {
      p.stage = "beta";
      if (r.chance(0.8)) p.frozen = p.closing = undefined;
    }
    const done = p?.features.filter((f) => f.status === "done") ?? [];
    return {
      t: "night",
      id,
      venue: r.pick(["club", "theatre", "arena", "moon"]),
      feature: done.length ? r.pick(done).name : "Nothing",
      demo: r.pick(["live", "video", "none"]),
      ...(r.chance(0.4) ? { price: r.range(0.5, 200) } : {}),
    };
  },
  nightStep: (s, r) => {
    const id = one(r, s.products),
      p = s.products.find((x) => x.id === id),
      at = r.pick(["open", "crash", "close", "done"] as const);
    if (p && r.chance(0.9)) {
      p.stage = "beta";
      p.frozen = p.closing = undefined;
      p.night = {
        day: s.day,
        at,
        venue: r.pick(["club", "theatre", "arena"] as const),
        seats: 500,
        came: r.int(0, 500),
        cost: 9000,
        feature: p.features[0]?.name ?? "Nothing",
        demo: r.pick(["live", "video", "none"] as const),
        works: r.chance(0.5),
        again: r.chance(0.5),
        mood: r.range(4, 100),
        peak: 100,
        marks: [],
        ...(r.chance(0.5) && s.rivals?.length ? { rival: r.pick(s.rivals).name } : {}),
      };
    }
    return { t: "nightStep", id, k: r.pick(["story", "numbers", "rival", "joke", "tape", "blame", "more", "team", "buy", "skip"]) };
  },
  meeting: (_s, r) => ({
    t: "meeting",
    asks: r.pick(["open", "paper", "none", "shout"]),
    medals: r.pick(["top", "quiet", "none"]),
    food: r.pick([0, 1, 2, 7]),
  }),
  meetingStep: (s, r) => {
    const who = (x: GameState["people"][number]) => ({ id: x.id, name: x.name, role: x.role });
    if (r.chance(0.9)) {
      const hands = s.people.slice(0, r.int(0, 3)).map((x) => ({
        ...who(x),
        k: r.pick(["broken", "cuts", "quits", "loss", "pay", "tired", "step", "plan", "next"] as const),
        v: r.int(0, 9),
        ...(r.chance(0.3) ? { said: "honest" } : {}),
      }));
      s.meeting = {
        day: s.day,
        q: "2001 Q2",
        event: s.events?.at(-1)?.id ?? "none",
        at: r.pick(["story", "pick", "answer", "close", "done"] as const),
        asks: r.pick(["open", "paper", "none"] as const),
        medals: r.pick(["top", "quiet", "none"] as const),
        food: r.int(0, 2),
        n: s.people.length,
        cost: 100,
        ...(r.chance(0.5) ? { news: { k: r.pick(["cuts", "loss", "quits", "sales"] as const), v: r.int(1, 50) } } : {}),
        caught: r.chance(0.5),
        winners: s.people.slice(0, r.int(0, 3)).map(who),
        hands,
        ...(r.chance(0.6) ? { now: r.int(0, 3) } : {}),
        asked: r.int(0, 2),
        mood: r.range(4, 100),
        peak: 100,
        marks: [],
        vows: 0,
      };
    }
    return {
      t: "meetingStep",
      k: r.pick(["straight", "spin", "hide", "0", "1", "2", "honest", "promise", "dodge", "change", "dinner", "work", "skip"]),
    };
  },
  freeze: (s, r) => {
    const id = one(r, s.products),
      p = s.products.find((x) => x.id === id),
      on = r.chance(0.5);
    if (p && r.chance(0.9)) {
      p.frozen = on ? undefined : s.day - r.int(1, 90);
      if (!on) p.thawTeams = r.chance(0.8) ? some(r, s.teams, 0.4).map((t) => t.id) : undefined;
    }
    for (const t of s.teams) if (r.chance(0.4)) t.duties = ["build"];
    return { t: "freeze", id, on };
  },
  postJob: (s, r) => {
    ready(s, r);
    const role = r.pick([...roles, "coo", "ceo"]) as RoleId,
      pid = r.chance(0.6) ? one(r, s.products) : "";
    if (r.chance(0.3)) s.people = s.people.filter((p) => !topRole(p.role));
    if (r.chance(0.2)) s.hiringPrefs = { prefer: some(r, ["ES", "DE", "PL", "ZZ", "US"], 0.4), avoid: some(r, ["FR", "ES"], 0.4) };
    const gone = s.exits?.length ? r.pick(s.exits) : null;
    return {
      t: "postJob",
      role,
      lvl: r.int(0, 8),
      sal: r.pick([900, 2_500, 4_000, 9_000, 30_000]),
      remote: r.pick(["onsite", "hybrid", "remote"] as const),
      lang: r.pick(["", "", "es", ...Object.keys(TECH)]),
      chan: r.chance(0.03) ? "pigeon" : r.pick(CHANNELS)[0],
      team: r.chance(0.5) ? `auto:${pid}${r.chance(0.3) ? ":1" : ""}` : one(r, s.teams, 0.1),
      ...(r.chance(0.4) ? { count: r.int(1, 25) } : {}),
      ...(r.chance(0.3) ? { mgr: true } : {}),
      ...(r.chance(0.3) ? { from: r.pick(CITIES).cc } : {}),
      ...(r.chance(0.5) ? { office: one(r, s.offices, 0.1) } : {}),
      ...(r.chance(0.3) && gone ? { replaces: `${gone.id}@${gone.d}` } : {}),
      ...(r.chance(0.3) ? { brief: { minSk: r.range(-5, 120), maxSal: r.range(1_000, 9_000), modes: ["remote", "hybrid"] as never } } : {}),
    } as Action;
  },
  closeJobs: (s, r) => ({ t: "closeJobs", ids: some(r, s.jobs, 0.5).map((j) => j.id) }),
  closeStaleJobs: (s, r) => {
    if (s.exec) {
      s.exec.held = r.chance(0.9);
      s.exec.day = s.day - r.int(0, 90);
      if (s.exec.props[0] && s.jobs[0]) {
        const key = r.pick([`job:${s.jobs[0].role}`, `jobs:${s.jobs[0].role}:3`, "job:mkt", "job:design", "price:1"]);
        s.exec.props[0].steps = [{ id: "z", l: "x", why: "y", key }];
        if (r.chance(0.8)) s.exec.picked = [s.exec.props[0].id];
      }
    }
    for (const j of s.jobs) {
      j.posted = s.day - r.int(0, 200);
      if (r.chance(0.2)) j.src = "Market advice: hire";
    }
    return { t: "closeStaleJobs" };
  },
  newDutyTeam: (s, r) => ({
    t: "newDutyTeam",
    name: r.pick(["Support", "Growth", "Platform 2", "Client work", "Nova"]),
    duties: some(r, DUTIES, 0.2).concat(r.pick(DUTIES)),
    ...(r.chance(0.4) ? { pid: one(r, s.products) } : {}),
  }),
  teamDuties: (s, r) => ({
    t: "teamDuties",
    team: one(r, s.teams),
    duties: r.chance(0.2) ? [] : some(r, DUTIES, 0.25),
    ...(r.chance(0.4) ? { scope: r.pick(["all", "chosen"] as const) } : {}),
  }),
  autoClients: (s, r) => {
    if (r.chance(0.3)) s.autoClients = undefined;
    return {
      t: "autoClients",
      v: {
        ...(r.chance(0.7) ? { on: r.chance(0.5) } : {}),
        ...(r.chance(0.5) ? { minDay: r.int(0, 900) } : {}),
        ...(r.chance(0.5) ? { maxJobs: r.int(0, 9) } : {}),
        ...(r.chance(0.5) ? { neg: { price: r.chance(0.5), time: r.chance(0.5), pay: r.chance(0.5) } } : {}),
      },
    };
  },
  raise: (s, r) => ({ t: "raise", id: one(r, s.people), pct: r.pick([0, -3, 1, 5, 12.5]) }),
  setEng: (s, r) => ({
    t: "setEng",
    id: one(r, s.people),
    eng: r.pick(["employee", "contractor", "freelance", "eor"] as const),
    ...(r.chance(0.5) ? { provider: one(r, PROVIDERS, 0.1) } : {}),
  }),
  updateClauses: (s, r) => {
    if (r.chance(0.6)) s.jobClauses = { nc: r.pick([0, 6, 12]), ip: r.chance(0.5), conf: r.chance(0.5) };
    return { t: "updateClauses", ...(r.chance(0.5) ? { id: one(r, s.people) } : {}) };
  },
  dropPerk: (_, r) => ({ t: "dropPerk", id: r.pick(PERKS).id }),
  leaveOffice: (s, r) => {
    if (r.chance(0.5)) ready(s, r);
    const id = one(r, s.offices),
      o = s.offices.find((x) => x.id === id);
    if (o && !o.own && r.chance(0.3)) o.leaseTo = s.day + r.int(-50, 400);
    return { t: "leaveOffice", id };
  },
  listForRent: (s, r) => {
    const id = one(r, s.offices),
      o = s.offices.find((x) => x.id === id);
    if (o && s.offices.length > 1 && r.chance(0.7)) {
      const to = s.offices.find((x) => x !== o)!.id;
      for (const p of s.people) if ((p.office ?? s.hq) === id) p.office = to;
      if (s.hq === id && r.chance(0.8)) s.hq = to;
    }
    return { t: "listForRent", id, ask: r.pick([0, 500, 2_500, 9_000, 40_000]), ...(r.chance(0.5) ? { relist: true } : {}) } as Action;
  },
  dueDiligence: (s, r) => {
    if (r.chance(0.7)) s.cash = r.range(0, 1e6);
    return { t: "dueDiligence", id: one(r, s.world?.deals ?? []) };
  },
  sellSub: (s, r) => ({ t: "sellSub", id: one(r, s.subs ?? []) }),

  // --- the company's settings, teams and posts
  guide: (_, r) =>
    r.chance(0.5)
      ? { t: "guide", op: "skip", goal: r.pick(["a", "b"]) as never }
      : { t: "guide", op: r.pick(["hide", "resume", "reset"] as const) },
  mySeat: (s, r) => {
    if (r.chance(0.6)) s.people = s.people.filter((p) => p.role !== "ceo");
    return { t: "mySeat", d: r.pick(["exec", "eng", "sales", "coo", "cso", null]) };
  },
  delegate: (s, r) => {
    ready(s, r);
    if (r.chance(0.6)) s.jobs = [];
    if (r.chance(0.5)) s.delegate.budget = true;
    const key = r.pick([
      "headcount",
      "headcount",
      "hiring",
      "hiring",
      "vacation",
      "promotions",
      "retention",
      "probation",
      "budget",
      "payreview",
      "rebalance",
      "employment",
    ] as const);
    for (const j of s.jobs)
      if (r.chance(0.5))
        j.brief = { minSk: 30, maxSal: 3_000, day: s.day - 3, modes: ["hybrid"], ...(r.chance(0.6) ? { by: one(r, s.people) } : {}) };
    return { t: "delegate", key, v: r.chance(0.7) };
  },
  briefJob: (s, r) => {
    if (r.chance(0.8)) for (const p of s.people.slice(-2)) if (!p.founder) p.role = "recruiter";
    return {
      t: "briefJob",
      id: one(r, s.jobs),
      ...(r.chance(0.85) ? { minSk: r.range(-10, 120) } : {}),
      ...(r.chance(0.5) ? { maxSal: r.range(500, 12_000) } : {}),
      ...(r.chance(0.5) ? { modes: some(r, ["onsite", "hybrid", "remote", "x"], 0.5) as never } : {}),
      ...(r.chance(0.5) ? { office: one(r, s.offices, 0.2) } : {}),
    };
  },
  promoRounds: (_, r) => ({ t: "promoRounds", months: some(r, [11, 3, 3, 0, 6, 12, -1, 2.5], 0.4) }),
  founderLead: (_, r) => ({ t: "founderLead", v: r.chance(0.6) }),
  readMail: (s, r) => ({ t: "readMail", id: one(r, s.feed), ...(r.chance(0.3) ? { all: true } : {}) }),
  postAsks: (s, r) => {
    ready(s, r);
    if (r.chance(0.7)) s.jobs = [];
    return { t: "postAsks", ...(r.chance(0.3) ? { team: one(r, s.teams) } : {}), ...(r.chance(0.2) ? { role: r.pick(roles) } : {}) };
  },
  interview: (s, r) => {
    const j = s.jobs.filter((x) => x.apps.length),
      k = j.length ? r.pick(j) : null;
    if (k && r.chance(0.5)) for (const a of k.apps) a.signal = undefined;
    return { t: "interview", job: k?.id ?? "nothing", app: one(r, k?.apps ?? []) };
  },
  hiringPref: (s, r) => {
    if (r.chance(0.6)) s.hiringPrefs = { prefer: some(r, ["ES", "DE", "PL"], 0.4), avoid: some(r, ["FR", "US"], 0.4) };
    return { t: "hiringPref", cc: r.pick(["ES", "FR", "DE", "x", "es"]), pref: r.pick(["prefer", "avoid", ""] as const) };
  },
  setKit: (_, r) => ({
    t: "setKit",
    cat: r.pick(["pc", "mon", "desk", "chair", "per"] as const),
    id: r.pick(["a", "b"]),
    ...(r.chance(0.5) ? { n: r.int(1, 3) } : {}),
  }),
  ack: (_, r) => ({ t: "ack", key: r.pick(["cash", "team"]), level: r.pick(["bad", "warn", "tip"] as const) }),
  myName: (_, r) => ({ t: "myName", v: r.pick(["  Ada ", "", "Someone with a very long name that goes on and on and on"]) }),
  mySalary: (s, r) => own(s, r, { t: "mySalary", v: r.pick([-5, 0, 1_234, 5_000]) }),
  invest: (s, r) => own(s, r, { t: "invest", amt: r.pick([0, 12.4, 500, 1e7]) }),
  withdraw: (s, r) => own(s, r, { t: "withdraw", amt: r.pick([0, 500]) }),
  ipoEx: (s, r) => {
    if (r.chance(0.8)) s.stock = undefined as never;
    return { t: "ipoEx", ex: r.pick(["nasdaq", "bme", "lse", "nothing"]) };
  },
  setClauses: (_, r) => ({ t: "setClauses", nc: r.pick([-3, 0, 3.4, 6, 12, 24, 99]), ip: r.chance(0.5), conf: r.chance(0.5) }),
  pickFeature: (s, r) => {
    const id = one(r, s.products);
    return { t: "pickFeature", id, feature: one(r, s.products.find((p) => p.id === id)?.features ?? []) };
  },
  ebPolicy: (s, r) => ({ t: "ebPolicy", id: one(r, s.products), on: r.chance(0.5) }),
  slo: (s, r) => ({ t: "slo", id: one(r, s.products), v: r.pick([0, 0.99, 0.999, 0.99955]) }),
  okrMark: (s, r) => {
    const o = s.exec?.props.length ? r.pick(s.exec.props) : null;
    if (o && !o.steps?.length) o.steps = [{ id: "z", l: "x", why: "y", key: "price:1", fail: "no" }];
    return { t: "okrMark", okr: o?.id ?? "nothing", step: one(r, o?.steps ?? []), v: r.chance(0.6) };
  },
  execPick: (s, r) => ({ t: "execPick", ids: some(r, s.exec?.props ?? [], 0.5).map((o) => o.id) }),
  declineJob: () => ({ t: "declineJob" }),
  nameOffice: (s, r) => ({
    t: "nameOffice",
    id: one(r, s.offices),
    name: r.pick([" Casa ", "", s.offices[0]?.name ?? "x", "A name far too long to fit on the sign above the door of any office"]),
  }),
  makeHQ: (s, r) => {
    for (const p of s.people) if (r.chance(0.2)) p.office = undefined;
    return { t: "makeHQ", id: one(r, s.offices) };
  },
  assignOffice: (s, r) => {
    if (r.chance(0.5)) ready(s, r);
    const p = r.chance(0.3) ? s.people.find((x) => x.founder)! : r.pick(s.people),
      o = s.offices.length ? r.pick(s.offices) : null;
    if (o && r.chance(0.5)) p.city = o.city;
    if (o && p.founder && r.chance(0.6)) s.home.city = o.city;
    if (r.chance(0.3)) p.mode = "remote";
    return { t: "assignOffice", person: p.id, office: o?.id ?? "nothing" };
  },
  workMode: (s, r) => {
    if (r.chance(0.5)) ready(s, r);
    const p = r.chance(0.3) ? s.people.find((x) => x.founder)! : r.pick(s.people);
    if (p.founder && s.offices.length && r.chance(0.6)) s.home.city = r.pick(s.offices).city;
    return { t: "workMode", id: p.id, mode: r.pick(["onsite", "hybrid", "remote"] as const) };
  },
  letGo: (s, r) => ({ t: "letGo", id: one(r, s.people) }),
  acceptResignation: (s, r) => ({
    t: "acceptResignation",
    id: one(
      r,
      s.people.filter((p) => !p.founder),
    ),
  }),
  newOrg: (s, r) => {
    if (r.chance(0.5)) s.orgs = undefined;
    return { t: "newOrg", duty: r.pick(DUTIES) };
  },
  orgTeam: (s, r) => ({ t: "orgTeam", org: one(r, s.orgs ?? []), team: one(r, s.teams), on: r.chance(0.6) }),
  orgScope: (s, r) => ({
    t: "orgScope",
    org: one(r, s.orgs ?? []),
    scope: r.chance(0.5) ? "all" : some(r, s.products, 0.5).map((p) => p.id),
  }),
  orgManual: (s, r) => ({ t: "orgManual", org: one(r, s.orgs ?? []), manual: r.chance(0.5) }),
  orgDirector: (s, r) => ({
    t: "orgDirector",
    org: one(r, s.orgs ?? []),
    ...(r.chance(0.7) ? { who: r.chance(0.2) ? "" : one(r, s.people) } : {}),
  }),
  orgBalance: (s, r) => ({ t: "orgBalance", org: one(r, s.orgs ?? []) }),
  autoOrgs: (s, r) => {
    if (r.chance(0.7)) s.orgs = r.chance(0.5) ? undefined : [];
    return { t: "autoOrgs" };
  },
  deleteOrg: (s, r) => ({ t: "deleteOrg", org: one(r, s.orgs ?? []) }),
  splitTeam: (s, r) => {
    const t = busy(s, r);
    if (r.chance(0.5)) t.name += " squad 2";
    return { t: "splitTeam", id: t.id };
  },
  newTeam: (_, r) => ({
    t: "newTeam",
    name: r.pick([
      "  ",
      "Platform",
      "Help desk",
      "Growth & sales",
      "DevOps",
      "SRE",
      "HR",
      "Legal",
      "Books",
      "Mobile app",
      "Agency security",
      "Zeta",
    ]),
  }),
  renameTeam: (s, r) => ({
    t: "renameTeam",
    id: one(r, s.teams),
    name: r.pick([" Nova ", "", "A team name that is longer than thirty letters"]),
  }),
  deleteTeam: (s, r) => {
    if (s.clientPolicy && r.chance(0.5)) s.clientPolicy.teams = s.teams.map((t) => t.id);
    return { t: "deleteTeam", id: one(r, s.teams) };
  },
  moveMember: (s, r) => ({ t: "moveMember", person: one(r, s.people), team: r.chance(0.2) ? "" : one(r, s.teams) }),
  teamJobShare: (s, r) => ({ t: "teamJobShare", team: busy(s, r).id, v: r.pick([0, 0.4, 0.8, 1.5]) }),
  setAlloc: (s, r) => {
    const t = busy(s, r);
    if (r.chance(0.5)) t.manual = r.chance(0.7) || undefined;
    const alloc = [
      ...some(r, t.alloc, 0.7),
      ...some(r, s.products, 0.3).map((p) => ({ target: { kind: "product" as const, id: p.id }, share: 0 })),
    ].map((a) => ({
      ...a,
      share: r.pick([0, 0.0005, 0.2, 0.5, 1]),
    }));
    return { t: "setAlloc", team: r.chance(0.1) ? "nothing" : t.id, alloc };
  },
  teamKeep: (s, r) => ({ t: "teamKeep", team: busy(s, r).id, keep: r.pick([-1, 0, 0.3, 0.555, 0.9]) }),
  teamMobileOnly: (s, r) => ({ t: "teamMobileOnly", team: busy(s, r).id, on: r.chance(0.6) }),
  teamMode: (s, r) => ({ t: "teamMode", team: busy(s, r).id, manual: r.chance(0.5) }),
  teamFocus: (s, r) => ({ t: "teamFocus", team: busy(s, r).id, clients: r.chance(0.7) }),
  assignContract: (s, r) => {
    if (r.chance(0.2)) for (const t of s.teams) t.members = [];
    return { t: "assignContract", id: one(r, s.contracts), team: one(r, s.teams), share: r.pick([0, 0.4, 1]) };
  },
  clientPolicy: (s, r) => {
    if (r.chance(0.4)) s.clientPolicy = undefined;
    if (r.chance(0.3)) s.autoClients = undefined;
    const o = s.orgs?.find((x) => x.duty === "clients");
    if (o && r.chance(0.5)) o.director = one(r, s.people);
    return {
      t: "clientPolicy",
      v: {
        ...(r.chance(0.5) ? { maxJobs: r.range(-2, 40) } : {}),
        ...(r.chance(0.5) ? { maxShare: r.range(0, 1.4) } : {}),
        ...(r.chance(0.5) ? { minDay: r.int(-10, 900) } : {}),
        ...(r.chance(0.5) ? { minDays: r.int(-1, 30) } : {}),
        ...(r.chance(0.5) ? { maxDays: r.int(0, 90) } : {}),
        ...(r.chance(0.5) ? { risk: r.pick(["careful", "balanced", "bold"]) as never } : {}),
        ...(r.chance(0.5) ? { neg: { price: r.chance(0.5), ...(r.chance(0.5) ? { pay: false } : {}) } } : {}),
        ...(r.chance(0.5) ? { teams: some(r, s.teams, 0.6).map((t) => t.id) } : {}),
        ...(r.chance(0.5) ? { spread: r.pick(["even", "fill"] as const) } : {}),
      },
    } as Action;
  },
  payReview: (s, r) => {
    if (r.chance(0.7)) s.review = undefined;
    return { t: "payReview", budget: r.pick([0, 500, 5_000, 80_000]) };
  },
  approveHeadcount: (s, r) => {
    ready(s, r);
    return { t: "approveHeadcount", role: r.pick(roles), team: one(r, s.teams), lvl: r.int(0, 3) };
  },
  keepAcquired: (s, r) => ({ t: "keepAcquired", id: one(r, s.people) }),
  speed: (_, r) => ({ t: "speed", v: r.int(0, 4) }),
  sched: (_, r) => ({
    t: "sched",
    ...(r.chance(0.5) ? { days: "all" as never } : {}),
    ...(r.chance(0.5) ? { hours: r.int(4, 14) } : {}),
    ...(r.chance(0.5) ? { ffw: r.chance(0.5) } : {}),
  }),
  bankAuto: () => ({ t: "bankAuto" }),
  bank: (s, r) => {
    if (r.chance(0.6)) s.bank = false;
    return { t: "bank" };
  },
  dismissExit: (s, r) => ({ t: "dismissExit", id: s.exits?.length ? `${r.pick(s.exits).id}@${r.pick(s.exits).d}` : "x" }),
  sideShare: (_, r) => ({ t: "sideShare", v: r.pick([-1, 0.2, 0.9]) }),
  pass: (s, r) => {
    const j = s.jobs.filter((x) => x.apps.length),
      k = j.length ? r.pick(j) : null;
    return { t: "pass", job: k?.id ?? "nothing", app: one(r, k?.apps ?? []) };
  },
  closeJob: (s, r) => ({ t: "closeJob", id: one(r, s.jobs) }),
  dismissInbound: (s, r) => ({ t: "dismissInbound", id: one(r, s.inbound) }),

  // --- people: hiring, pay, training, holidays, research, entities
  train: (s, r) => {
    const p = r.chance(0.3) ? s.people.find((x) => x.founder)! : r.pick(s.people);
    if (r.chance(0.7)) p.training = undefined;
    const kind = r.pick(["books", "course", "conf"] as const);
    return own(s, r, {
      t: "train",
      id: p.id,
      kind,
      sk: r.int(0, 3),
      ...(r.chance(0.5) ? { tech: r.pick(["", ...Object.keys(TECH)]) } : {}),
    });
  },
  mentor: (s, r) => {
    const p = r.pick(s.people),
      m = r.chance(0.3) ? s.people.find((x) => x.founder)! : r.pick(s.people);
    if (r.chance(0.6)) m.sk = m.sk.map(() => 95) as never;
    if (r.chance(0.3)) p.mentor = m.id;
    if (r.chance(0.3)) for (const x of s.people.slice(0, 4)) if (x !== m) x.mentor = m.id;
    if (r.chance(0.3)) p.name = `${m.name.split(" ")[0]} Two`;
    s.people.forEach(syncSkills);
    return { t: "mentor", id: p.id, mentor: r.chance(0.2) ? "" : m.id };
  },
  keepIntern: (s, r) => ({ t: "keepIntern", id: one(r, s.people), salary: r.int(900, 4_000) }),
  interviewInbound: (s, r) => {
    for (const a of s.inbound) if (r.chance(0.6)) [a.iv, a.signal] = [false, undefined];
    return { t: "interviewInbound", id: one(r, s.inbound) };
  },
  applyRaises: (s, r) => {
    if (r.chance(0.7)) s.review = undefined;
    return { t: "applyRaises", rows: some(r, s.people, 0.5).map((p) => ({ id: p.id, pct: r.pick([-1, 0, 2, 4.5]) })), budget: 900 };
  },
  myVacation: (s, r) => {
    if (r.chance(0.7)) s.people.find((x) => x.founder)!.vac = undefined;
    return { t: "myVacation", days: r.pick([0, 1, 4, 5, 10, 11, 40]) };
  },
  closure: (s, r) => {
    for (const p of s.people) if (r.chance(0.3)) p.vacUsed = r.int(10, 25);
    return { t: "closure", from: s.day + r.int(-1, 30), days: r.pick([0, 1, 5, 10, 15, 16]) };
  },
  closeDupJobs: (s, r) => {
    for (const j of s.jobs) if (r.chance(0.5)) [j.role, j.team] = [s.jobs[0].role, s.jobs[0].team];
    return { t: "closeDupJobs" };
  },
  createTeamFor: (s, r) => ({
    t: "createTeamFor",
    name: "Nova",
    people: r.chance(0.1) ? ["gone"] : some(r, s.people, 0.3).map((p) => p.id),
    from: busy(s, r).id,
    ...(r.chance(0.4) ? { duty: r.pick(DUTIES) } : {}),
  }),
  replaceNotice: (s, r) => {
    ready(s, r);
    const p = r.pick(s.people);
    if (r.chance(0.7)) p.notice = s.day + 9;
    return { t: "replaceNotice", id: p.id, ...(r.chance(0.4) ? { team: one(r, s.teams) } : {}) };
  },
  vacation: (s, r) => ({
    t: "vacation",
    id: one(r, s.people.filter((p) => p.vacReq).concat(s.people.slice(0, 1))),
    choice: r.pick(["ok", "move", "no"] as const),
  }),
  poach: (s, r) => {
    const p = r.pick(s.people);
    if (r.chance(0.8) && !p.founder) p.poach = { by: "Rival", sal: Math.round(p.salary * 1.2), until: s.day + 5 } as never;
    return { t: "poach", id: p.id, sal: r.pick([0, p.salary, p.salary * 1.1, p.salary * 1.3]) };
  },
  promote: (s, r) => {
    const p = r.pick(s.people);
    if (r.chance(0.8)) [p.sk, p.care, p.lead, p.internUntil] = [p.sk.map(() => 97) as never, 97, 97, undefined];
    if (r.chance(0.2)) p.counter = Math.round(p.salary * 1.05);
    s.people.forEach(syncSkills);
    return {
      t: "promote",
      id: p.id,
      ...(r.chance(0.4) ? { track: r.pick(["ic", "mgr"] as const) } : {}),
      ...(r.chance(0.6) ? { salary: Math.round(p.salary * r.pick([0.8, 1, 1.05, 1.1, 1.3])) } : {}),
    };
  },
  toManagement: (s, r) => {
    const p = r.pick(s.people);
    if (r.chance(0.8)) [p.lead, p.track, p.level] = [r.int(30, 90), "ic", r.int(1, 7)];
    return { t: "toManagement", id: r.chance(0.05) ? "nobody" : p.id };
  },
  refusePromo: (s, r) => {
    const p = r.pick(s.people);
    if (r.chance(0.8)) [p.sk, p.care, p.lead, p.internUntil] = [p.sk.map(() => 97) as never, 97, 97, undefined];
    s.people.forEach(syncSkills);
    return { t: "refusePromo", id: p.id };
  },
  retain: (s, r) => {
    const p = r.pick(s.people);
    if (r.chance(0.8)) p.notice = s.day + 9;
    return { t: "retain", id: p.id, pct: r.pick([0, 5, 10, 20]) };
  },
  askBack: (s, r) => {
    const all = s.exits ?? [];
    for (const e of all) {
      if (r.chance(0.6)) e.asked = undefined;
      if (r.chance(0.6)) e.back = undefined;
      if (e.kind === "probation" && r.chance(0.6)) e.kind = "let go";
      const p = s.people.find((x) => !x.founder);
      if (!e.snap && p && r.chance(0.8)) e.snap = structuredClone(p) as never;
    }
    return { t: "askBack", id: one(r, all) };
  },
  research: (s, r) => {
    if (r.chance(0.2)) s.research = undefined;
    return { t: "research", ...(r.chance(0.8) ? { id: topic(r) } : {}) };
  },
  rdQueue: (s, r) => {
    if (r.chance(0.2)) s.research = undefined;
    return { t: "rdQueue", id: topic(r), op: r.pick(["add", "top", "remove"] as const) };
  },
  rdSettings: (_, r) => ({
    t: "rdSettings",
    ...(r.chance(0.5) ? { auto: r.chance(0.5) } : {}),
    ...(r.chance(0.5) ? { time: r.pick([0, 0.1, 0.155, 0.9]) } : {}),
  }),
  setRd: (s, r) => ({ t: "setRd", id: one(r, s.people), on: r.chance(0.6) }),
  openEntity: (s, r) => {
    if (r.chance(0.3)) s.entities = undefined;
    if (r.chance(0.7)) s.cash = r.range(0, 1e5);
    return { t: "openEntity", cc: r.pick(["RU", "CU", "ZZ", r.pick(CITIES).cc, r.pick(CITIES).cc, r.pick(CITIES).cc]) };
  },
  closeEntity: (s, r) => {
    if (r.chance(0.2)) s.entities = undefined;
    const cc = r.pick(["FR", "PL", s.entities?.length ? r.pick(s.entities).cc : "ES"]);
    if (s.entities && r.chance(0.5) && !s.entities.some((e) => e.cc === cc)) s.entities.push({ cc, kind: "sub", opened: 0, ready: 0 });
    if (r.chance(0.5)) for (const p of s.people) if (!p.founder && p.mode === "remote" && p.cc === cc) p.eng = "contractor";
    return { t: "closeEntity", cc };
  },
  eorPlan: (_, r) => ({ t: "eorPlan", id: one(r, PROVIDERS), plan: r.pick(["monthly", "annual", "close"] as const) }),
  setCman: (s, r) => ({ t: "setCman", id: one(r, s.people), ...(r.chance(0.7) ? { provider: one(r, PROVIDERS) } : {}) }),
  renewFreelance: (s, r) => {
    const p = r.pick(s.people);
    if (r.chance(0.7)) [p.eng, p.until] = ["freelance", r.chance(0.5) ? s.day + 9 : undefined];
    return { t: "renewFreelance", id: p.id };
  },
  hire: (s, r) => {
    ready(s, r);
    const j = s.jobs.filter((x) => x.apps.length),
      k = j.length ? r.pick(j) : null,
      a = k ? r.pick(k.apps) : null;
    return { t: "hire", job: k?.id ?? "nothing", app: a?.id ?? "nobody", ...terms(r, a?.ask ?? 2_000) };
  },
  hireInbound: (s, r) => {
    ready(s, r);
    const a = s.inbound.length ? r.pick(s.inbound) : null;
    return { t: "hireInbound", id: a?.id ?? "nobody", team: one(r, s.teams), ...terms(r, a?.ask ?? 2_000) };
  },

  // --- offices, homes, cars and moving abroad
  leaseOffice: (s, r) => {
    rich(s, r);
    if (r.chance(0.2)) s.offices = [];
    s.bank = r.chance(0.95);
    const l = listing(s, r);
    return { t: "leaseOffice", id: l, ...(r.chance(0.5) ? { desks: r.int(0, 20) } : {}) };
  },
  buyOffice: (s, r) => {
    rich(s, r);
    if (r.chance(0.5)) for (const m of s.monthly) m.rev = r.int(0, 200_000);
    return { t: "buyOffice", id: listing(s, r), ...(r.chance(0.6) ? { down: r.pick([0.2, 0.5, 1]), years: r.pick([5, 10, 20]) } : {}) };
  },
  setDesks: (s, r) => {
    const o = premises(s, r);
    if (r.chance(0.8)) o.kind = "cowork";
    if (r.chance(0.5)) o.maxDesks = r.int(4, 40);
    return { t: "setDesks", id: o.id, n: r.range(0, 40) };
  },
  askExtension: (s, r) => {
    const k = s.contracts.length ? r.pick(s.contracts) : null;
    if (k && r.chance(0.3)) k.asks = r.int(0, 3);
    if (k && r.chance(0.4)) k.dl = r.int(5, 400);
    return { t: "askExtension", id: k?.id ?? "nothing", days: r.pick([1, 3, 5, 7, 14]) };
  },
  renovate: (s, r) => {
    rich(s, r);
    const o = premises(s, r);
    [o.cond, o.desks] = [r.int(20, 99), r.pick([o.desks, 1_000])];
    if (r.chance(0.7)) o.renoUntil = undefined;
    if (r.chance(0.3)) o.own = true;
    return { t: "renovate", id: o.id, k: r.pick(["light", "full"] as const) };
  },
  sublet: (s, r) => {
    const o = premises(s, r);
    if (r.chance(0.7)) [o.sublet, o.desks, o.kind] = [undefined, 1_000, "office"];
    asks(s, r, o.id);
    return {
      t: "sublet",
      office: o.id,
      who: "Harbour Notaries",
      desks: r.int(0, 8),
      rent: r.int(100, 9_000),
      months: r.int(1, 24),
      ...(r.chance(0.5) ? { kind: "notary" } : {}),
      ...(r.chance(0.5) ? { flex: r.chance(0.6) } : {}),
    };
  },
  endSublet: (s, r) => {
    rich(s, r);
    const o = premises(s, r);
    if (r.chance(0.8))
      o.sublet = {
        who: "Harbour Notaries",
        desks: 3,
        rent: r.int(100, 9_000),
        until: s.day + 90,
        ...(r.chance(0.6) ? { whole: true } : {}),
      };
    return { t: "endSublet", id: o.id };
  },
  letOffice: (s, r) => {
    const o = premises(s, r);
    if (r.chance(0.7)) {
      o.kind = "office";
      o.sublet = r.chance(0.5) ? { who: "Harbour Notaries", desks: 3, rent: 300, until: s.day + 90, flex: true } : undefined;
      o.renoUntil = undefined;
      const other = s.offices.find((x) => x !== o);
      if (other) s.hq = other.id;
      for (const p of s.people) if ((p.office ?? o.id) === o.id) p.office = other?.id;
    }
    asks(s, r, o.id);
    return { t: "letOffice", id: o.id, who: "Delta Press", rent: r.int(500, 20_000), years: r.pick([1, 3, 10]), kind: "newspaper" };
  },
  payOfficeLoan: (s, r) => {
    rich(s, r);
    const o = premises(s, r);
    if (r.chance(0.8)) o.loan = debt(r);
    return { t: "payOfficeLoan", office: o.id, ...part(r) };
  },
  cowork: (s, r) => {
    rich(s, r);
    if (r.chance(0.4)) s.offices = [];
    s.bank = r.chance(0.95);
    return { t: "cowork" };
  },
  office: (s, r) => {
    rich(s, r);
    if (r.chance(0.6)) for (const o of s.offices) if (r.chance(0.7)) o.kind = "cowork";
    return { t: "office" };
  },
  homeBrief: (s, r) => own(s, r, { t: "homeBrief", ...brief(s, r) }),
  officeBrief: (s, r) => ({ t: "officeBrief", ...brief(s, r) }),
  cancelBrief: (s, r) => {
    const b = brief(s, r);
    if (r.chance(0.7))
      (s.briefs ??= []).push({ ...b, id: "br-x", kind: "office", at: s.day - 3, due: s.day + 9, until: s.day + r.int(1, 60) });
    return { t: "cancelBrief", id: one(r, s.briefs ?? []) };
  },
  lookHomes: (s, r) => ({ t: "lookHomes", city: r.pick(["nowhere", s.home.city ?? "bcn", r.pick(CITIES).id, r.pick(CITIES).id]) }),
  browseListings: (s, r) => {
    const c = r.pick([...s.offices.map((o) => o.city), r.pick(CITIES).id, r.pick(CITIES).id]),
      cc = cityById(c).cc;
    return {
      t: "browseListings",
      cc,
      ...(r.chance(0.5) ? { city: c } : {}),
      ...(r.chance(0.5) ? { kind: r.pick(["office", "cowork"] as const) } : {}),
    };
  },
  moveHome: (s, r) => {
    homeowner(s, r);
    const l = home(s, r),
      id = l && r.chance(0.7) ? l.type : r.pick(["parents", "parents", ...HOMES.map((h) => h.id)]),
      free = id === "parents" || r.chance(0.3);
    return own(s, r, {
      t: "moveHome",
      id,
      buy: free ? r.chance(0.4) : r.chance(0.9) ? l!.sale : !l!.sale,
      ...(free ? {} : { lid: r.chance(0.05) ? "gone" : l!.id }),
      ...(r.chance(0.5) ? { keep: r.chance(0.7), empty: r.chance(0.5) } : {}),
      ...(r.chance(0.5) ? { years: r.pick([10, 20, 30]), down: r.pick([0.1, 0.4, 1]) } : {}),
    });
  },
  buyToLet: (s, r) => {
    homeowner(s, r);
    const l = home(s, r);
    if (l && r.chance(0.7)) l.sale = true;
    return own(s, r, {
      t: "buyToLet",
      type: r.pick(HOMES).id,
      ...(l && r.chance(0.7) ? { lid: l.id } : {}),
      ...(r.chance(0.5) ? { use: r.pick(["let", "empty"] as const) } : {}),
      ...(r.chance(0.5) ? { years: r.pick([10, 20, 25]), down: r.pick([0.1, 0.4, 1]) } : {}),
    });
  },
  moveIntoProp: (s, r) => own(s, r, { t: "moveIntoProp", id: letHome(s, r) }),
  sellLet: (s, r) => own(s, r, { t: "sellLet", id: letHome(s, r) }),
  letProp: (s, r) => own(s, r, { t: "letProp", id: letHome(s, r) }),
  stopLetting: (s, r) => own(s, r, { t: "stopLetting", id: letHome(s, r) }),
  endLeaseEarly: (s, r) => own(s, r, { t: "endLeaseEarly", id: letHome(s, r) }),
  payPropLoan: (s, r) => own(s, r, { t: "payPropLoan", id: letHome(s, r), ...part(r) }),
  payMortgage: (s, r) => {
    homeowner(s, r);
    return own(s, r, { t: "payMortgage", ...part(r) });
  },
  buyCar: (s, r) => {
    s.savings = r.int(0, 60_000);
    if (r.chance(0.2)) s.age0 = 12;
    const now = CARS.filter((c) => c.from <= year(s) && c.to >= year(s));
    if (r.chance(0.5)) s.car = { id: r.pick(CARS).id, price: r.int(3_000, 30_000), day: s.day - r.int(0, 2_000) };
    return own(s, r, { t: "buyCar", id: one(r, r.chance(0.8) ? now : CARS) });
  },
  sellCar: (s, r) => {
    if (r.chance(0.8)) s.car = { id: r.pick(CARS).id, price: r.int(3_000, 30_000), day: s.day - r.int(0, 2_000) };
    return own(s, r, { t: "sellCar" });
  },
  applyResidence: (s, r) => {
    abroad(s, r);
    const cc = r.pick(["US", "GB", "CH", "IE", r.pick(Object.keys(RES_ROUTES)), r.pick(CITIES).cc]),
      open = countryFacts(s, cc).moving.routes;
    return own(s, r, { t: "applyResidence", cc, route: r.chance(0.8) && open.length ? r.pick(open).id : "self" });
  },
  applyBuyPermit: (s, r) => {
    abroad(s, r);
    return own(s, r, { t: "applyBuyPermit", cc: r.chance(0.7) ? r.pick(Object.keys(BUY_RULES)) : r.pick(CITIES).cc });
  },

  // --- companies of the group, staff cuts, moving people and the quarter's plan
  mergeSub: (s, r) => {
    const x = r.pick(s.subs!);
    if (r.chance(0.9)) x.kind = undefined;
    x.heads = r.pick([1, 2, 9, 25, 80]);
    x.products = r.int(1, 3);
    x.city = r.pick([undefined, x.city, "Madrid", "vlc", "Berlin"]);
    x.cc = r.pick(["ES", "ES", "DE", x.cc]);
    x.what = r.pick(["logistics tracking", "a CRM", x.what]);
    if (r.chance(0.3)) s.offices = [];
    if (r.chance(0.3)) s.entities = undefined;
    if (r.chance(0.2)) s.company = null as never;
    return { t: "mergeSub", id: r.chance(0.03) ? "gone" : x.id };
  },
  trimSub: (s, r) => {
    const x = r.pick(s.subs!);
    if (r.chance(0.9)) x.kind = undefined;
    x.heads = r.pick([1, 5, 40]);
    if (r.chance(0.3)) x.rev = 9e6;
    if (r.chance(0.7)) s.cash = 9e6;
    return { t: "trimSub", id: r.chance(0.03) ? "gone" : x.id, n: r.pick([0, 1, 3.4, 12, 99]) };
  },
  buyCompany: (s, r) => {
    const all = companies(s, r);
    return { t: "buyCompany", id: one(r, all), ...(r.chance(0.5) ? { merge: r.chance(0.7) } : {}) };
  },
  spinOut: (s, r) => {
    const t = clientTeam(s, r),
      at = spinOuts(s).find((x) => x.team === t.id)?.places ?? [];
    return {
      t: "spinOut",
      team: r.chance(0.03) ? "gone" : t.id,
      name: r.pick(["", " Delivery House ", s.company?.name ?? "x", "A name far too long to fit on the door of any company"]),
      ...(r.chance(0.5) ? { place: r.chance(0.8) && at.length ? r.pick(at).key : "ES:nowhere" } : {}),
    };
  },
  moveTeamToSub: (s, r) => {
    const t = clientTeam(s, r),
      x = r.pick(s.subs!);
    if (r.chance(0.9)) x.kind = "outsourcing";
    return { t: "moveTeamToSub", team: t.id, sub: r.chance(0.03) ? "gone" : x.id };
  },
  returnTeam: (s, r) => {
    arm(s, r);
    return { t: "returnTeam", team: one(r, s.teams) };
  },
  dissolveSub: (s, r) => {
    const x = arm(s, r);
    for (const i of s.receivables) if (r.chance(0.3)) i.sub = x.id;
    return { t: "dissolveSub", id: x.id };
  },
  outSubAuto: (s, r) => ({ t: "outSubAuto", id: arm(s, r).id, v: r.chance(0.5) }),
  armSet: (s, r) => {
    const x = arm(s, r),
      mine = s.teams.filter((t) => t.sub === x.id).flatMap((t) => t.members);
    return {
      t: "armSet",
      id: r.chance(0.03) ? "gone" : x.id,
      ...(r.chance(0.3) ? { name: r.pick([" New name ", " ", x.name, s.company?.name ?? "x"]) } : {}),
      ...(r.chance(0.4) ? { color: r.pick(["#12ab9F", "red", "#12"]) } : {}),
      ...(r.chance(0.4) ? { stance: r.pick(["value", "premium", "odd"]) as "value" } : {}),
      ...(r.chance(0.6) ? { md: r.pick(["", ...mine, ...mine, r.pick(s.people).id]) } : {}),
    };
  },
  armSign: (s, r) => {
    const x = arm(s, r);
    return {
      t: "armSign",
      id: x.id,
      req: one(r, x.requests ?? []),
      ...(r.chance(0.5) ? { people: some(r, s.people, 0.5).map((p) => p.id) } : {}),
    };
  },
  armDecline: (s, r) => {
    const x = arm(s, r);
    return { t: "armDecline", id: x.id, req: one(r, x.requests ?? []) };
  },
  armSeat: (s, r) => {
    const x = arm(s, r),
      d = x.deals?.length ? r.pick(x.deals) : null,
      on = r.chance(0.6),
      staff = s.teams.filter((t) => t.sub === x.id).flatMap((t) => t.members);
    if (d && r.chance(0.6)) d.need = 5;
    const who = on ? staff : (d?.people ?? []);
    return { t: "armSeat", id: x.id, deal: d?.id ?? "gone", person: who.length ? r.pick(who) : "gone", on };
  },
  armEnd: (s, r) => {
    const x = arm(s, r);
    return { t: "armEnd", id: x.id, deal: one(r, x.deals ?? []) };
  },
  layoff: (s, r) => {
    if (r.chance(0.8)) s.layoffNotice = undefined;
    if (r.chance(0.8)) s.cash = r.pick([1e5, 9e7]);
    const cc = r.pick(["US", "GB", "ES", "DE", "FR"]);
    if (r.chance(0.6)) for (const p of s.people) Object.assign(p, { mode: "remote", cc, eng: "eor" });
    if (r.chance(0.3)) s.layoffs = [{ d: s.day - r.int(1, 99), n: 9, of: 90, by: { [cc]: r.int(1, 60) } }];
    return {
      t: "layoff",
      ids: some(r, s.people, r.pick([0, 0.05, 0.2, 0.6])).map((p) => p.id),
      ...(r.chance(0.5) ? { care: r.chance(0.6) } : {}),
    };
  },
  layoffCancel: (s, r) => {
    if (r.chance(0.7)) s.layoffNotice = { ids: [], day: s.day, due: s.day + 9 };
    return { t: "layoffCancel" };
  },
  relocate: (s, r) => {
    elsewhere(s, r);
    const p = r.pick(s.people);
    if (r.chance(0.2)) p.cc = "UA";
    if (r.chance(0.3)) p.city = r.pick(CITIES).id;
    return {
      t: "relocate",
      id: r.chance(0.02) ? "gone" : p.id,
      office: one(r, s.offices),
      salary: Math.round(p.salary * r.pick([0.6, 1, 1.4, 4])),
    };
  },
  relocHold: (s, r) => {
    elsewhere(s, r);
    const p = r.pick(s.people),
      o = r.pick(s.offices);
    s.relocHolds = [
      {
        id: "rh-x",
        pid: r.chance(0.05) ? "gone" : p.id,
        office: o.id,
        salary: 3_000,
        since: s.day - 5,
        until: s.day + r.int(1, 30),
        permit: false,
      },
    ];
    if (r.chance(0.5)) {
      const f = feed(s, "decision", feedMsg("They said no."), feedMsg("They said no."), [
        { label: feedMsg("Not now"), action: { t: "noop" } },
      ]);
      s.relocHolds[0].feedId = f.id;
    }
    return { t: "relocHold", id: "rh-x", op: r.pick(["office", "office", "wait", "cancel"] as const), office: one(r, s.offices) };
  },
  moveEveryone: (s, r) => {
    elsewhere(s, r);
    if (r.chance(0.8)) for (const o of s.offices) if (cityById(o.city).cc !== "ES") o.city = r.pick(["mad", "bcn", "vlc"]);
    if (r.chance(0.5)) s.offices[1].desks = 900;
    return { t: "moveEveryone", from: one(r, s.offices, 0.01), to: one(r, s.offices, 0.01) };
  },
  execFocus: (s, r) => {
    meeting(s, r);
    if (r.chance(0.8)) s.people = s.people.filter((p) => p.role !== "ceo");
    if (s.exec && r.chance(0.8)) s.exec.held = false;
    return { t: "execFocus", focus: r.chance(0.9) ? r.pick(focusOptions(s)).focus : "survive" };
  },
  execMeet: (s, r) => {
    meeting(s, r);
    if (r.chance(0.1)) {
      s.people = s.people.filter((p) => p.founder);
      s.meSeat = undefined;
    }
    return { t: "execMeet" };
  },
  execDelegate: (s, r) => {
    meeting(s, r);
    if (s.exec && r.chance(0.7)) s.exec.held = false;
    return { t: "execDelegate", v: r.chance(0.8) };
  },
  execReplan: (s, r) => {
    meeting(s, r);
    if (s.exec && r.chance(0.7)) {
      // goals agreed when the company was another
      const now = proposals(s, strategyOf(s).kinds[0]);
      s.exec.props = now.length ? now : s.exec.props;
      s.exec.picked = s.exec.props.map((o) => o.id);
      for (const o of s.exec.props) {
        if (r.chance(0.4)) o.title = `${typeof o.title === "string" ? o.title : o.title.key} before`;
        if (r.chance(0.3)) o.seat = "CTO";
        if (r.chance(0.2)) o.kind = "heads";
        if (r.chance(0.5)) o.steps = planFor(s, o);
        for (const st of o.steps ?? []) if (r.chance(0.3)) st.done = true;
        for (const j of s.jobs) if (r.chance(0.2)) j.src = typeof o.title === "string" ? `${o.title} → hire` : o.title;
      }
      for (const j of s.jobs) if (r.chance(0.5)) j.count = r.int(1, 4);
    }
    return { t: "execReplan" };
  },
  buyReview: (s, r) => {
    ready(s, r);
    return { t: "buyReview", kind: r.pick(["solo", "firm", "top", "top", "none"]) };
  },
  appointCso: (s, r) => {
    if (r.chance(0.7)) s.people = s.people.filter((p) => p.role !== "cso");
    if (r.chance(0.8)) s.jobs = s.jobs.filter((j) => j.role !== "cso");
    return { t: "appointCso", id: one(r, r.chance(0.8) ? s.people.filter((p) => p.track === "mgr") : s.people) };
  },
  returnCso: (s, r) => {
    const p = r.pick(s.people);
    if (!p.founder && r.chance(0.8)) {
      p.role = "cso";
      s.strat = {
        was: { id: r.chance(0.9) ? p.id : "gone", role: r.pick(roles.filter((x) => x !== "founder")), track: "mgr", level: r.int(4, 7) },
      };
    }
    return { t: "returnCso" };
  },
  advisorAdopt: (s, r) => {
    if (r.chance(0.5))
      s.strat = { review: { day: s.day - r.int(0, 120), kind: "top", ids: ["organic-stall", "no-marketing", "weak-security"] } };
    meeting(s, r);
    if (s.exec && r.chance(0.5)) s.exec.props = s.exec.props.filter((o) => o.kind !== "advisor");
    if (s.exec && r.chance(0.5)) s.exec.picked = s.exec.props.slice(0, 5).map((o) => o.id);
    return { t: "advisorAdopt" };
  },
  okrStep: (s, r) => {
    meeting(s, r);
    const o = r.pick((s.exec?.props ?? []).filter((x) => x.steps?.length));
    return { t: "okrStep", okr: o?.id ?? "gone", step: one(r, o?.steps ?? []) };
  },
  advicePlay: (s, r) => {
    const id = one(r, s.products);
    if (r.chance(0.5)) s.adviceDone = { a: s.day - 300, b: s.day - 9 };
    ready(s, r);
    const act = r.pick([
      () => ({ t: "price", id, price: r.pick([1, 50]) }) as Action,
      () => ACTIONS.postJob(s, r),
      () => ({ t: "noop" }) as Action,
      () => ACTIONS.priorities(s, r),
    ])();
    return { t: "advicePlay", key: `${id}:x`, act };
  },
  register: (s, r) => {
    era(s, r.pick([1996, 2005, 2012, 2016, 2023]), 6);
    s.incorp = r.chance(0.05) ? s.incorp : undefined;
    if (r.chance(0.6)) s.company = null as never;
    if (r.chance(0.7)) s.stock = undefined as never;
    if (r.chance(0.7)) s.cap = undefined as never;
    if (r.chance(0.6)) s.eres = { applied: s.day - 50, ready: s.day - 10 };
    if (r.chance(0.6)) s.offices = [];
    if (r.chance(0.6)) s.home.city = r.pick(CITIES).id;
    const cc = cityById(s.home.city ?? "bcn").cc;
    if (r.chance(0.2)) s.residence = { [cc]: { name: "Visa", kind: "nomad", since: 0 } };
    if (r.chance(0.6)) s.gestor = r.pick(["small", "firm", "premium", "online"]);
    if (r.chance(0.1)) s.age0 = -10;
    if (r.chance(0.8)) s.savings = 90_000;
    if (r.chance(0.8) && s.company) s.cash = 90_000;
    return {
      t: "register",
      name: r.pick(["", " Tiny Works ", "A company name that is much too long for the door"]),
      form: r.pick(["sole", "llc", "corp"]),
      ...(r.chance(0.4) ? { cc: r.pick(["EE", "EE", cc, "FR"]) } : {}),
    };
  },
  cancelRegister: (s, r) => {
    if (r.chance(0.7)) s.incorp = { name: "x", form: "llc", cc: "ES", city: "bcn", start: 0, steps: [] };
    return { t: "cancelRegister" };
  },
  applyEres: (s, r) => {
    if (r.chance(0.85)) era(s, r.pick([2014, 2016, 2018, 2022]), 12);
    if (r.chance(0.2)) s.eres = { applied: 0, ready: s.day + r.int(-5, 5) };
    if (r.chance(0.8)) s.savings = 3_000;
    if (r.chance(0.1)) {
      s.offices = [];
      s.home.city = "tll";
    }
    return own(s, r, { t: "applyEres" });
  },
  pickBank: (s, r) => {
    accounts(s, r);
    for (const p of s.props ?? []) if (p.loan && r.chance(0.5)) p.loan.bank = undefined;
    return own(s, r, {
      t: "pickBank",
      who: r.chance(0.6) ? "me" : "biz",
      id: r.chance(0.03) ? "gone" : r.pick((r.chance(0.8) ? banking(s).personal : BANKS).map((b) => b.id)),
    });
  },
  pickGestor: (s, r) => {
    if (r.chance(0.5)) era(s, 2019);
    if (r.chance(0.5) && s.company) s.company.cc = r.pick(CITIES).cc;
    return { t: "pickGestor", id: r.pick(["", "small", "firm", "premium", "online", "gone"]) };
  },
  suit: (s, r) => {
    s.suits = [0, 1, 2].map((i) => ({
      id: `su${i}`,
      rival: "Harbour Works",
      founder: "Ada",
      prod: "Boat",
      claim: 90_000,
      demand: 20_000,
      fees: 12_000,
      filed: s.day - 5,
      due: s.day + 20,
      ...(i === 1 ? { ends: s.day + 90 } : {}),
      ...(i === 2 && r.chance(0.5) ? { done: s.day - 1 } : {}),
    }));
    return { t: "suit", id: one(r, s.suits), a: r.pick(["settle", "fight"]) };
  },
  joinDiia: (s, r) => {
    present(s, r, "UA");
    if (r.chance(0.1)) s.diia = 90;
    return { t: "joinDiia" };
  },
  accreditIT: (s, r) => {
    present(s, r, "RU");
    if (r.chance(0.1)) s.itAcc = 90;
    return { t: "accreditIT" };
  },
  ipClaim: (s, r) => {
    const a = { t: "ipClaim", name: "Ada Works", amt: r.int(500, 9_000), fight: r.chance(0.7) } as const;
    if (r.chance(0.7)) feed(s, "decision", feedMsg("They said no."), feedMsg("They said no."), [{ label: feedMsg("Not now"), action: a }]);
    return a;
  },
  exploreSale: (s, r) => {
    if (r.chance(0.8)) s.saleCo = s.saleCoAt = undefined;
    if (r.chance(0.15)) for (const p of s.products) p.mrr = 0;
    if (r.chance(0.1)) s.company = null as never;
    return { t: "exploreSale" };
  },
  endGame: (s, r) => {
    accounts(s, r);
    if (r.chance(0.8)) s.saleCo = { price: 9e6, by: "Harbour Works", until: s.day + 30 };
    if (r.chance(0.5) && s.world) s.world.at1Best = 400;
    if (r.chance(0.5)) s.lastPost = 5e6;
    if (r.chance(0.4)) s.cap = [{ n: "You", pct: 61.5, color: "#123456" }];
    if (r.chance(0.5)) s.car = { id: r.pick(CARS).id, price: 9_000, day: s.day - 400 };
    if (s.board && r.chance(0.7)) s.board.conf = r.int(0, 100);
    return { t: "endGame", k: r.pick(["ipo", "top", "sale", "sale", "sale", "retire"]) };
  },
  takeOffer: (s, r) => {
    const id = offers(s, r),
      t = clientTeam(s, r);
    if (r.chance(0.6)) for (const o of s.offers) o.need = r.int(0, 60);
    if (r.chance(0.3)) t.jobShare = 0.2;
    if (r.chance(0.1)) s.company = null as never;
    if (r.chance(0.05)) for (const p of s.people) p.gear.pc = "nopc";
    if (r.chance(0.2)) s.referral = true;
    return { t: "takeOffer", id, team: r.chance(0.03) ? "gone" : t.id, share: r.pick([0.2, 0.5, 1]) };
  },
  negotiate: (s, r) => ({ t: "negotiate", id: offers(s, r), kind: r.pick(["p10", "p25", "t", "dep", "dep", "net", "net"]) }),
  prospect: (s, r) => {
    if (r.chance(0.7)) s.prospectUntil = 0;
    return { t: "prospect" };
  },
  court: (s, r) => {
    const all = Object.values(s.clients);
    for (const c of all) {
      if (r.chance(0.8)) c.asked = -999;
      if (r.chance(0.7)) c.sat = r.int(50, 100);
      if (r.chance(0.3)) c.big = true;
    }
    if (r.chance(0.8)) s.offers = s.offers.slice(0, 3);
    if (r.chance(0.6)) s.rep = 90;
    return { t: "court", name: all.length && r.chance(0.97) ? r.pick(all).name : "Nobody" };
  },
  salesNegotiate: (s, r) => {
    const id = offers(s, r),
      t = r.pick(s.teams);
    if (r.chance(0.8)) for (const p of s.people) if (r.chance(0.2) && !p.founder) p.role = "sales";
    if (r.chance(0.5)) clientTeam(s, r);
    return { t: "salesNegotiate", id, ...(r.chance(0.5) ? { team: t.id } : {}) };
  },
  remindInvoice: (s, r) => ({ t: "remindInvoice", id: invoice(s, r) }),
  collectionsPolicy: (s, r) => {
    const n = () => r.pick([-5, 0, 3, 10.5, 45, 200, 9_999]);
    const set = () => ({
      ...(r.chance(0.4) ? { enabled: r.chance(0.5) } : {}),
      ...(r.chance(0.4) ? { remindAfter: n() } : {}),
      ...(r.chance(0.4) ? { demandAfter: n() } : {}),
      ...(r.chance(0.4) ? { escalateAfter: n() } : {}),
      ...(r.chance(0.4) ? { escalateTo: r.pick(["court", "agency"] as const) } : {}),
      ...(r.chance(0.4) ? { minAmount: n() } : {}),
      ...(r.chance(0.4) ? { writeOffAfter: n() } : {}),
    });
    if (r.chance(0.5)) s.collections = set() as never;
    return { t: "collectionsPolicy", v: set() };
  },
  chase: (s, r) => {
    if (r.chance(0.3)) era(s, 1999);
    return { t: "chase", id: invoice(s, r), stage: r.pick(["letter", "court", "agency"]) };
  },
  clause: (s, r) => ({ t: "clause", id: offers(s, r), kind: r.pick(["late", "keep", "settle"]) }),
  acceptJob: (s, r) => {
    alone(s, r, 0.4);
    offered(s, r);
    return { t: "acceptJob" };
  },
  counterJob: (s, r) => {
    offered(s, r);
    return { t: "counterJob" };
  },
  quitJob: (s, r) => {
    alone(s, r);
    return { t: "quitJob" };
  },
  resign: (s, r) => {
    alone(s, r);
    return { t: "resign" };
  },
  withdrawNotice: (s, r) => {
    alone(s, r);
    return { t: "withdrawNotice" };
  },
  leaveNow: (s, r) => {
    alone(s, r);
    return { t: "leaveNow" };
  },
  applyJob: (s, r) => {
    alone(s, r, 0.5);
    s.jobBoard = [opening(s, r)] as never;
    if (r.chance(0.2)) s.applications = [{ id: "ap-x", opening: s.jobBoard[0], decide: s.day + 4 }];
    return { t: "applyJob", id: one(r, s.jobBoard) };
  },
  askPromotion: (s, r) => {
    alone(s, r);
    return { t: "askPromotion" };
  },
  family: (s, r) => {
    relative(s, r);
    return {
      t: "family",
      a: r.pick(["look", "stopLook", "moveIn", "moveIn", "tryMe", "tryPartner", "stopTry", "takeLeave", "takeLeave", "skipLeave"]),
    };
  },
  agentSearch: (s, r) => {
    ready(s, r);
    const c = r.pick(CITIES);
    if (r.chance(0.1)) s.officeMarket.push(...Array.from({ length: 6 }, () => ({ ...makeListing(s), agent: true })));
    return {
      t: "agentSearch",
      cc: c.cc,
      ...(r.chance(0.5) ? { city: c.id } : {}),
      ...(r.chance(0.5) ? { kind: r.pick(["office", "cowork"] as const) } : {}),
    };
  },
  openAcct: (s, r) => {
    accounts(s, r);
    if (r.chance(0.7)) s.paccts = s.paccts?.slice(0, 1);
    const w = r.pick(banking(s).openable);
    return own(s, r, {
      t: "openAcct",
      bank: r.pick((r.chance(0.9) ? w.banks : BANKS).map((b) => b.id)),
      ...(r.chance(0.5) ? { cc: w.cc } : {}),
    });
  },
  closeAcct: (s, r) => own(s, r, { t: "closeAcct", id: accounts(s, r) }),
  transfer: (s, r) => {
    const from = accounts(s, r);
    return own(s, r, {
      t: "transfer",
      from,
      to: r.chance(0.5) ? "main" : one(r, s.paccts ?? []),
      amt: r.pick([0, 12.345, 30, 800, 1e7]),
    });
  },
  setRoute: (s, r) => {
    const id = accounts(s, r);
    return own(s, r, { t: "setRoute", what: r.pick(["pay", "living", "a", "home"]), id });
  },
  applyLoan: (s, r) => {
    owing(s, r);
    const l = r.pick(lendersNow(s));
    if (r.chance(0.1)) s.loanApps.push({ id: "la-y", lid: l.id, amt: 900, term: 12, day: s.day, decide: s.day + 5, p: 0.5, apr: 7 });
    return {
      t: "applyLoan",
      lid: r.chance(0.04) ? r.pick(["med", "nothing"]) : l.id,
      amt: r.pick([l.min, l.min, r.int(l.min, l.max), l.max]),
      term: r.chance(0.04) ? 7 : r.pick(l.terms),
    };
  },
  repayLoan: (s, r) => {
    owing(s, r);
    return { t: "repayLoan", id: one(r, s.loans) };
  },
  pitch: (s, r) => {
    fundable(s, r);
    return { t: "pitch" };
  },
  termSheet: (s, r) => {
    fundable(s, r);
    const next = ROUNDS.find((x) => !s.rounds?.some((y) => y.k === x.k)) ?? ROUNDS[5];
    const by = r.pick(["Sprout Capital", "Halcyon Fund"]);
    if (r.chance(0.95))
      s.termSheet = { k: next.k, l: next.l, by, inv: next.inv, pre: next.floor, expires: s.day + 9, countered: r.chance(0.2) };
    if (r.chance(0.4)) s.stock = undefined;
    if (r.chance(0.3)) s.ipoEx = r.pick(EXCHANGES).id;
    return { t: "termSheet", a: r.pick(["accept", "accept", "accept", "counter", "walk"]) };
  },
  sellShares: (s, r) => {
    listed(s, r);
    return { t: "sellShares", pct: r.pick([0, 0.01, 0.2, 1, 2]) };
  },
  buyback: (s, r) => {
    listed(s, r);
    return { t: "buyback", amt: r.pick([0, 1, 5_000, 90_000, s.cash]) };
  },
  offering: (s, r) => {
    listed(s, r);
    return { t: "offering", amt: r.pick([0, 1, 90_000, 1e6, 1e12]) };
  },
  dividend: (s, r) => {
    listed(s, r);
    return { t: "dividend", v: r.pick([0, 0.1, 0.33, 2]) };
  },
  investIndex: (s, r) => {
    const ex = r.pick(EXCHANGES).id;
    if (r.chance(0.5)) (s.port ??= {})[ex] = { units: r.range(0, 9), cost: r.int(0, 9_000) };
    s.savings = r.range(0, 1e5);
    return own(s, r, { t: "investIndex", ex, amt: r.pick([0.2, 100, 3_000, 1e7, -50, -2_000, -1e7]) });
  },
  setBudget: (s, r) => {
    if (r.chance(0.3)) s.budget = undefined;
    const lines = Object.fromEntries(
      ["Office", "Training", "Other", `team:${r.pick(s.teams).id}`].map((k) => [k, r.pick([-5, 0, 80.6, r.int(0, 90_000)])]),
    );
    return { t: "setBudget", lines, ...(r.chance(0.4) ? { by: "Ada" } : {}) };
  },
  budgetLine: (s, r) => {
    if (r.chance(0.7)) s.budget ??= { y: year(s), lines: { Office: 900 }, day: s.day };
    return { t: "budgetLine", k: r.pick(["Office", "Training", "Other"]), v: r.pick([-1, 0, 900, 45.7]) };
  },
  buyUsed: (s, r) => {
    rich(s, r);
    const used = usedPCs(s).map((x) => x.g);
    const id = one(r, r.chance(0.9) ? used : GEAR);
    return own(s, r, { t: "buyUsed", id, ...(r.chance(0.7) ? { who: one(r, s.people) } : {}) });
  },
  assignSpare: (s, r) => ({ t: "assignSpare", id: spares(s, r), who: one(r, s.people) }),
  sellSpare: (s, r) => own(s, r, { t: "sellSpare", id: spares(s, r) }),
  buyGear: (s, r) => {
    rich(s, r);
    const now = GEAR.filter((g) => g.from <= year(s) && g.to >= year(s));
    const g = r.pick(now.length && r.chance(0.9) ? now : GEAR);
    const who = r.chance(0.2) ? "all" : one(r, s.people);
    return own(s, r, { t: "buyGear", who, id: g.id, ...(g.cat === "mon" ? { n: r.int(1, 3) } : {}) });
  },
  buyPerk: (s, r) => {
    rich(s, r);
    if (r.chance(0.3)) s.layout = r.pick(["home", "cowork"]);
    const id = r.chance(0.8)
      ? one(
          r,
          PERKS.filter((k) => k.from <= year(s)),
        )
      : one(r, PERKS);
    return own(s, r, { t: "buyPerk", id });
  },
  sellProduct: (s, r) => {
    for (const p of s.products) if (r.chance(0.7)) [p.sale, p.closing] = [undefined, undefined];
    return { t: "sellProduct", id: one(r, s.products) };
  },
  shutDown: (s, r) => ({ t: "shutDown", id: one(r, s.products) }),
  acceptSale: (s, r) => {
    boarded(s, r);
    if (r.chance(0.2)) s.products.splice(1);
    return { t: "acceptSale", id: one(r, s.products), price: r.pick([900, 90_000, 4e6]) };
  },
  migrate: (s, r) => {
    const p = r.pick(s.products);
    if (!p) return { t: "migrate", id: "nothing", g: "host", to: "none" };
    if (r.chance(0.85)) p.mig = undefined;
    const g = r.pick(["backend", "frontend", "client", "db", "host"] as StackGroup[]);
    const o = r.pick(STACKS[g].filter((x) => x.yr <= year(s) || r.chance(0.1)));
    if (r.chance(0.3)) (s.research ??= { prog: {}, done: [] }).done.push(`${g}:${o.v}`);
    return { t: "migrate", id: p.id, g, to: o.v };
  },
  cancelMigration: (s, r) => {
    const p = r.pick(s.products);
    if (!p) return { t: "cancelMigration", id: "nothing" };
    if (!p.mig && r.chance(0.8)) ACTIONS.migrate(s, r);
    if (!p.mig && r.chance(0.8))
      p.mig = {
        g: "host",
        to: STACKS.host[0].v,
        start: s.day,
        tasks: [{ id: "t-x", kind: "Ops", tech: null, total: 3, done: 1, who: [] }],
      };
    return { t: "cancelMigration", id: p.id };
  },
  sunsetLegacy: (s, r) => {
    const p = r.pick(s.products);
    if (!p) return { t: "sunsetLegacy", id: "nothing" };
    if (r.chance(0.8)) p.legacy ??= { from: STACKS.client[0].v, start: s.day - 9, share: r.next() };
    return { t: "sunsetLegacy", id: p.id };
  },
  holdEvent: (s, r) => {
    rich(s, r);
    const k = r.pick(EVENTS).k;
    return own(s, r, { t: "holdEvent", k, ...(r.chance(0.6) ? { team: one(r, s.teams) } : {}) });
  },
  // a question about any of the other actions, already prepared
  resolve: (s, r) => {
    const others = Object.keys(ACTIONS).filter((k) => k !== "resolve");
    const choices = [r.pick(others), r.pick(others)].map((k) => ({
      label: feedMsg("Not now"),
      action: r.chance(0.1) ? { t: "noop" } : (JSON.parse(JSON.stringify(ACTIONS[k as "noop"](s, r))) as never),
    }));
    const f = feed(s, "decision", feedMsg("They said no."), feedMsg("They said no."), choices as never);
    if (r.chance(0.05)) f.done = true;
    return { t: "resolve", feed: f.id, choice: r.chance(0.05) ? 5 : r.int(0, 1) };
  },
};
