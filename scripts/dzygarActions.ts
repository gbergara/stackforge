// [#321] One action of each kind for an unusual game, so the comparison of both engines (scripts/dzygarParity.ts) tries
// everything the player and the leaders can do, valid or not. Makers may prepare the game for it.
import type { Action, GameState } from "../src/engine";
import { CATS, MODELS, type CategoryId } from "../src/engine/data/categories";
import { CHANNELS, ROLES } from "../src/engine/data/people";
import { INDUSTRY, type IndustryId } from "../src/engine/data/industries";
import { STACKS, TECH, type StackGroup } from "../src/engine/data/tech";
import { CITIES } from "../src/engine/data/offices";
import { PERKS } from "../src/engine/data/gear";
import { PROVIDERS } from "../src/engine/employment";
import type { Rng } from "../src/engine/rng";
import type { Duty, RoleId } from "../src/engine/types";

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
};
