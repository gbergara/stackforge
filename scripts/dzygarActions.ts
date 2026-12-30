// [#321] One action of each kind for an unusual game, so the comparison of both engines (scripts/dzygarParity.ts) tries
// everything the player and the leaders can do, valid or not. Makers may prepare the game for it.
import { AGENCIES } from "../src/engine/agents";
import { BANKS } from "../src/engine/data/banks";
import { BUY_RULES } from "../src/engine/data/propertyRules";
import { RES_ROUTES } from "../src/engine/data/residence";
import { CARS, HOMES } from "../src/engine/data/life";
import { makeHomeListing } from "../src/engine/homes";
import { makeListing } from "../src/engine/offices";
import { residenceInfo } from "../src/engine/residence";
import type { Action, GameState } from "../src/engine";
import { CATS, MODELS, type CategoryId } from "../src/engine/data/categories";
import { CHANNELS, ROLES } from "../src/engine/data/people";
import { INDUSTRY, type IndustryId } from "../src/engine/data/industries";
import { STACKS, TECH, type StackGroup } from "../src/engine/data/tech";
import { CITIES, cityById } from "../src/engine/data/offices";
import { syncSkills } from "../src/engine/data/skills";
import { PERKS } from "../src/engine/data/gear";
import { PROVIDERS } from "../src/engine/employment";
import { dealsMonth } from "../src/engine/acquisitions";
import { spinLocations } from "../src/engine/outsourcing";
import { focusOptions, planFor, proposals, strategyOf } from "../src/engine/exec";
import { makeRequest } from "../src/engine/staffing";
import type { Rng } from "../src/engine/rng";
import type { Duty, Office, RoleId } from "../src/engine/types";
import { feed, year } from "../src/engine/core";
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
      if (t.members.includes(p.id) && !p.founder && (p.track === "mgr" || p.role === "ceo" || p.role === "coo"))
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

export const ACTIONS: Record<string, Make> = {
  price: (s, r) => ({ t: "price", id: one(r, s.products), price: r.pick([0, r.range(0.5, 200), r.range(0, 1e5)]) }),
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
    if (r.chance(0.3)) s.people = s.people.filter((p) => p.role !== "coo" && p.role !== "ceo");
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
    return { t: "mySeat", d: r.pick(["exec", "eng", "sales", "coo", null]) };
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
    return { t: "myVacation", days: r.pick([1, 5, 10, 40]) };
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
      open = residenceInfo(s, cc).routes;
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
      at = spinLocations(s, t.id);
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
      const now = proposals(s, strategyOf(s));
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
  advisorAdopt: (s, r) => {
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
};
