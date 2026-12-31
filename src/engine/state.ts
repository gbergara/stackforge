import { sexOfName } from "./sex";
import { syncSkills } from "./data/skills";
import { feedMsg } from "../i18n/messages";
import { tr } from "../i18n/core";
import { syncTitles } from "./exec";
import type { GameState, Person } from "./types";
import { Rng } from "./rng";
import { feed, fmt$, rng } from "./core";
import { HOME_CITY, cityById } from "./data/offices";
import { newBooks } from "./ledger";
import { makeOffer } from "./contracts";
import { allocateDay } from "./work";
/** [M131] A new game starts on the first Monday after Epiphany, 1996: the web is a year old in Spain (Infovía opened Dec 1995). */
export const START_YEAR = 1996;
/** What brings a saved game from one format to the next: the first goes from 1 to 2, and so on. Add to the end, with a
 * test that loads a save in the format before; never change or remove one. */
const CONVERSIONS: ((s: GameState) => void)[] = [];

/** A founder with a few years behind them (tests, sims, and a possible "experienced" start). */
export function veteran(s: GameState): GameState {
  const me = s.people.find((p) => p.founder)!;
  s.age0 = 30; // [#30] an experienced founder is an adult
  s.cash = 2400;
  s.savings = 0;
  me.salary = 1200;
  s.hist.cash = [2400];
  s.hist.savings = [0];
  me.gear.pc = "beige"; // a veteran already owns a computer
  me.sk = [42, 20, 15, 25];
  me.techs = ["PHP", "HTML/CSS", "MySQL", "JavaScript", "Linux"];
  me.tp = { PHP: 50, "HTML/CSS": 60, MySQL: 40, JavaScript: 30, Linux: 25 };
  return s;
}
export function newGame(seed = (Math.random() * 2 ** 31) >>> 0, city = HOME_CITY, name?: string, startYear = START_YEAR): GameState {
  const c0 = cityById(city),
    lvl = c0.pay,
    save0 = Math.round((2400 * lvl) / 100) * 100;
  const me: Person = {
    id: "me",
    name: name?.trim().slice(0, 40) || "You",
    cc: c0.cc,
    role: "founder",
    founder: true,
    sk: [0, 0, 0, 0],
    techs: [],
    tp: {},
    morale: 78,
    fatigue: 30,
    salary: 0,
    level: 1,
    track: "ic",
    levelSince: 0,
    hired: 0,
    readySince: null,
    trait: "Founder",
    lead: 30,
    care: 0,
    rec: {},
    recSince: 0,
    workDays: 0,
    gear: { pc: "nopc", mon: "crt15", monN: 1, desk: "kitchen", chair: "kchair" },
    sick: 0,
    hours: 0,
    activities: [],
    gains: {},
    hist: [],
    rel: 0,
    sec: 0,
    db: 0,
  };
  me.sex = sexOfName(me.name);
  syncSkills(me);
  const s: GameState = {
    v: 2,
    guide: {},
    gameId: "g" + Date.now().toString(36) + seed.toString(36),
    seed,
    rng: new Rng(seed).s,
    draws: 0,
    start: startYear === 1998 ? "1998-01-05T12:00:00" : `${startYear}-01-08T12:00:00`,
    day: 0,
    acc: 0.375,
    speed: 1,
    sched: { days: "wk", hours: 8, ffw: true },
    cash: 0,
    rep: 0,
    company: null,
    bank: false,
    layout: "home",
    people: [me],
    teams: [{ id: "t0", name: "Just me", color: "#ffb547", members: ["me"], alloc: [] }],
    jobs: [],
    inbound: [],
    products: [],
    offers: [],
    contracts: [],
    clients: {},
    receivables: [],
    gigsDone: 0,
    gigHist: [],
    prospectUntil: 0,
    referral: false,
    jobOffer: null,
    employment: null,
    cv: [],
    ledger: [],
    books: newBooks(),
    monthly: [],
    retained: 0,
    firstRevDay: null,
    assets: [],
    loans: [],
    loanApps: [],
    creditBan: 0,
    research: { prog: {}, done: [], auto: true, time: 0.1 }, // [M121] 10% innovation time, automatic picks
    feed: [],
    today: { bizdev: 0, brand: 0, jobShare: 0, finance: 0 },
    delegate: { vacation: false, promotions: false, headcount: false },
    kit: {},
    perks: [],
    savings: save0,
    ptx: [{ day: 0, amt: save0, note: tr("Savings from summer jobs") }],
    repLog: [],
    informal: { yr: startYear, inc: 0, by: {}, owed: 0, untaxed: 0 },
    regDay: null,
    noPlana: false,
    offices: [],
    hq: "",
    officeMarket: [],
    ack: {},
    home: { id: "parents", own: false, value: 0, since: 0, loan: null, ...(city !== HOME_CITY ? { city } : {}) },
    hometown: city,
    car: null,
    jobBoard: [],
    applications: [],
    hist: { cash: [0], mrr: [0], users: [0], savings: [save0] },
    nextId: 1,
    format: FORMAT,
  };
  for (let i = 0; i < 3; i++) {
    const o = makeOffer(s, "gig");
    if (o && o.need <= 42) s.offers.push(o);
  }
  feed(
    s,
    "",
    feedMsg("January {{startYear}}. Fresh out of school.", { startYear }),
    feedMsg(
      "No experience yet: {{v0}} saved up from summer jobs{{v1}}, a phone line and no computer of your own in your old bedroom at your parents' place. First get a computer (Personal → Equipment: second-hand is fine), then teach yourself in the evenings, land an internship or a junior job (Career → Jobs for you), take your first small gigs, and one day build something of your own.",
      { v0: fmt$(save0), v1: city !== HOME_CITY ? ` in ${c0.l}` : "" },
    ),
  );
  allocateDay(s);
  rng(s);
  // [#134] a new game starts exactly as it would after saving and loading
  return deserialize(serialize(s));
}

/** The number of today's save format. Change what a save holds in a way older ones don't have, and it goes up by one. */
export const FORMAT = CONVERSIONS.length + 1;
/** A saved game, brought up to today's format. Refuses one it can't bring up: the caller keeps it as it is. */
export function upgrade(raw: unknown, conversions = CONVERSIONS): GameState {
  const s = raw as GameState;
  if (s?.v !== 2) throw new Error("Not a Stackforge v2 save");
  // [#400] games from v0.156 and v0.157 have no number yet: their last conversion left this mark
  const from = s.format ?? (s.mig?.cso ? 1 : 0);
  if (!from) throw new Error(tr("it's from before version 0.156, and this version can't open it"));
  for (const convert of conversions.slice(from - 1)) convert(s);
  s.format = Math.max(from, conversions.length + 1);
  syncTitles(s);
  return s;
}
export const serialize = (s: GameState) => JSON.stringify(s);
export const deserialize = (json: string) => upgrade(JSON.parse(json));
