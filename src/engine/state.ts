import { oneTopSeat } from "./people";
import { uniqueTeamNames } from "./teamNames";
import { syncSkills } from "./data/skills";
import { canPay, maxPrice, refPrice } from "./products";
import { sexOfName } from "./sex";
import { resizeHostMove } from "./migration";
import { fixLeases } from "./property";
import { fixOpenings } from "./career";
import { messageFields } from "./feedText";
import { feedMsg } from "../i18n/messages";
import { tr } from "../i18n/core";
import { baseEntities, engOf } from "./ledger";
import { backfillMedals } from "./allhands";
import { fixHeadsPlans, fixRevenueGoals } from "./exec";
import { releaseFrozen } from "./work";
import { clevelsOutOfTeams } from "./exec";
import { setHasCeo, setFounderSeat } from "./people";
import { founderTitle, refreshPlans } from "./exec";
import { rehomeJobs } from "./leadership";
import { ensureMarket } from "./market";
import { ensureProductOrg } from "./orgs";
import { seedWorld } from "./ranking";
import { dateOf, year } from "./core";
import { archiveBudget } from "./budget";
import { mailOf } from "./core";
import { FEMALE, fullName, topRole } from "./data/people";
import { dutiesFromName, setTeamDuties } from "./work";
// Creating, saving and restoring a game. A save is the whole state as JSON, including the RNG
// state, so a loaded game continues exactly where it left off.
import { careStart, moraleTarget, relStart, secStart, dbStart } from "./people";
import { listingAreas, rebalanceSeats } from "./offices";
import { repairAlloc, targetValid } from "./work";
import type { GameState, Person } from "./types";
import { fnv, Rng } from "./rng";
import { feed, fmt$, rng } from "./core";
import { HOME_CITY, cityById } from "./data/offices";
import { newBooks } from "./ledger";
import { makeOffer } from "./contracts";
import { defaultTp } from "./hiring";
import { allocateDay } from "./work";

export const SAVE_VERSION = 2;
/** [M131] A new game starts on the first Monday after Epiphany, 1996: the web is a year old in Spain (Infovía opened Dec 1995). */
export const START_YEAR = 1996;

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
  };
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
    mig: { cso: true },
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
  // [#134] a new game goes through the same upgrade as a loaded save, so it starts exactly as it would after saving
  // and loading (every default filled in, every one-off save fix marked as done)
  return deserialize(serialize(s));
}

/** Fill in fields that older v2 saves may lack, so they still load. */
/** The first day as a plain date at noon, the same in every time zone. Older saves kept midnight where they were made,
 * written in UTC ("1996-01-07T23:00:00.000Z" for 8 January in Spain): half a day later is that day again, from UTC−11 to +12. */
export const zoneless = (start: string) =>
  start.endsWith("Z") ? `${new Date(Date.parse(start) + 12 * 36e5).toISOString().slice(0, 10)}T12:00:00` : start;
export function upgrade(raw: unknown): GameState {
  const s = raw as GameState;
  if (s?.v !== 2) throw new Error("Not a Stackforge v2 save");
  if (s.start) s.start = zoneless(s.start);
  s.cv ??= [];
  // [#308] old six-level ladder -> nine levels: old Principal (4) becomes new Principal (5), old Distinguished (5)
  // becomes Distinguished (7); management levels (3/4/5) stay put. Runs before any level-based default is derived.
  if (!s.mig?.levels2) {
    const remap = (lvl: number) => (lvl === 4 ? 5 : lvl === 5 ? 7 : lvl);
    for (const p of s.people ?? [])
      if (!p.founder && p.track !== "mgr" && !topRole(p.role) && (p.level === 4 || p.level === 5)) p.level = remap(p.level);
    for (const j of s.jobs ?? []) if (!j.mgr && (j.lvl === 4 || j.lvl === 5)) j.lvl = remap(j.lvl);
    for (const o of s.jobBoard ?? []) if (o.lvl === 4 || o.lvl === 5) o.lvl = remap(o.lvl);
    for (const a of s.applications ?? [])
      if (a.opening && (a.opening.lvl === 4 || a.opening.lvl === 5)) a.opening.lvl = remap(a.opening.lvl);
    if (s.jobOffer?.lvl === 4 || s.jobOffer?.lvl === 5) s.jobOffer.lvl = remap(s.jobOffer.lvl);
    if (s.employment?.lvl === 4 || s.employment?.lvl === 5) s.employment.lvl = remap(s.employment.lvl);
    for (const e of s.exits ?? []) {
      if (e.track !== "mgr" && (e.level === 4 || e.level === 5)) e.level = remap(e.level);
      if (e.snap && !e.snap.founder && e.snap.track !== "mgr" && (e.snap.level === 4 || e.snap.level === 5))
        e.snap.level = remap(e.snap.level);
    }
    for (const a of s.inbound ?? []) if (a.lvl === 4 || a.lvl === 5) a.lvl = remap(a.lvl);
    s.mig = { ...(s.mig ?? {}), levels2: true };
  }
  // [#332] management ladder gains Senior Manager (5) and Director (6); old Director/C-level (5) becomes Executive (7).
  if (!s.mig?.mgmt2) {
    for (const p of s.people ?? []) if (p.track === "mgr" && p.level === 5) p.level = 7;
    for (const j of s.jobs ?? []) if (j.mgr && j.lvl === 5) j.lvl = 7;
    for (const e of s.exits ?? []) {
      if (e.track === "mgr" && e.level === 5) e.level = 7;
      if (e.snap && e.snap.track === "mgr" && e.snap.level === 5) e.snap.level = 7;
    }
    s.mig = { ...(s.mig ?? {}), mgmt2: true };
  }
  // [#77] prices used to have no upper limit: bring a runaway price back into range, and cap enterprise MRR booked at it
  // (at most every user on a 25×-reference seat), so the game goes on from a sane state. Past revenue stays as booked.
  for (const p of s.products ?? []) {
    if (!Number.isFinite(p.price)) p.price = refPrice(p);
    if (p.price > maxPrice(p)) {
      p.price = maxPrice(p);
      p.paying = (p.paying ?? 0) * canPay(p);
    } // customers who couldn't pay are gone
    const cap = Math.max(0, p.users) * refPrice(p) * 25;
    if (!Number.isFinite(p.bonusMrr) || p.bonusMrr > cap) p.bonusMrr = cap;
  }
  // an old bug left running gigs at 0% of the team when a new one was taken at 100%: give them back their share,
  // and the time they lost: the deadline moves so the work left fits at the new pace (as originally planned)
  for (const t of s.teams ?? []) {
    t.alloc = (t.alloc ?? []).filter((a) => targetValid(s, a.target));
    const fixed = t.manual ? repairAlloc(t).map((r) => ("id" in r ? r.id : "")) : [];
    // saves that loaded the first fix (shares back, no extra days): one pass over every running gig
    const once = !s.mig?.stall;
    for (const r of t.alloc.map((x) => x.target)) {
      const c = r.kind === "contract" ? s.contracts.find((x) => x.id === r.id) : null;
      if (!c || (!fixed.includes(c.id) && !once)) continue;
      const share = t.alloc.find((a) => a.target.kind === "contract" && a.target.id === c.id)!.share;
      const total = c.tasks.reduce((a, k) => a + k.total, 0) || 1,
        left = c.tasks.reduce((a, k) => a + Math.max(0, k.total - k.done), 0);
      const need = Math.ceil((c.dl * left) / total / Math.max(0.2, share)) + 2,
        old = c.dl;
      c.dl = Math.max(c.dl, s.day - c.start + need);
      if (c.dl > old && !fixed.includes(c.id) && c.dl - old < 3) {
        c.dl = old;
        continue;
      }
      if (c.dl > old) {
        c.ext = (c.ext ?? 0) + c.dl - old;
        s.feed.unshift({
          id: `fx${c.id}`,
          day: s.day,
          type: "good",
          ...messageFields(
            feedMsg("{{client}} moved the deadline", { client: c.client }),
            feedMsg("{{title}}: {{v1}} more days, since the work was stalled. It's back on your team's plan at {{v2}}%.", {
              title: c.title,
              v1: c.dl - old,
              v2: Math.round(share * 100),
            }),
          ),
        });
      }
    }
  }
  s.mig = { ...s.mig, stall: true };
  // saves where a finished gig left the rest of the team's time below 100%: scale it back up
  for (const t of s.teams ?? []) {
    const tot = t.alloc.reduce((x, y) => x + y.share, 0);
    if (tot > 0.001 && Math.abs(tot - 1) > 0.01) for (const y of t.alloc) y.share /= tot;
  }
  for (const p of s.products ?? []) resizeHostMove(p); // [#102]
  fixLeases(s); // [#114]
  fixOpenings(s); // [#121]
  // [#100] the job you hold now knows where it is
  const open = s.cv[s.cv.length - 1];
  if (open && open.to == null && open.city == null && s.employment) {
    open.city = s.employment.city;
    open.remote = s.employment.remote;
  }
  s.ptx ??= [];
  // an old bug paid you from an empty work account: settle the overdraft from your personal account
  // no business, no business account: fold it into your personal account (an old bug could leave it overdrawn)
  if (!s.company && s.cash) {
    s.savings += s.cash;
    s.ptx.push({
      day: s.day,
      amt: Math.round(s.cash),
      note: s.cash < 0 ? tr("Work account overdraft settled") : tr("Work account closed: back to you"),
    });
    s.cash = 0;
    s.hist.cash = s.hist.cash.map(() => 0);
  }
  if (s.employment && !s.cv.length)
    s.cv.push({
      company: s.employment.client,
      ctype: "",
      from: s.employment.since,
      roles: [{ day: s.employment.since, title: s.employment.role ?? "Web developer" }],
      city: s.employment.city,
      remote: s.employment.remote,
    });
  s.today = s.today || { bizdev: 0, brand: 0, jobShare: 0 };
  s.hist = s.hist || { cash: [], mrr: [], users: [] };
  for (const p of s.products) {
    // #173. Older saves only have the rolling transaction log. Skip ambiguous names.
    if (!p.sponsorships) {
      const unique = !s.products.some((other) => other !== p && other.name === p.name);
      p.sponsorships =
        unique && p.deals
          ? (s.ledger ?? [])
              .filter((t) => t.cat === "Sponsorships|" + p.name && t.day >= p.created && t.amt > 0)
              .slice(-p.deals)
              .map((t) => ({ day: t.day, amount: t.amt }))
          : [];
    }
    p.lastNews ??= -99;
    p.fx ??= { p: 1, conv: 1, churn: 1, deals: 0, backlog: 0 };
    p.rsum ??= p.rating * p.votes;
  }
  s.loanApps ||= [];
  s.loans ||= [];
  s.receivables ||= [];
  s.inbound ||= [];
  for (const p of s.people) {
    p.care ??= careStart(p.role, p.level, p.sk[3]);
    p.rel ??= relStart(p.role, p.level, p.sk[2]);
    p.sec ??= secStart(p.role, p.level, p.sk[0], p.sk[2]);
    p.db ??= dbStart(p.role, p.level, p.sk[0], p.sk[2]);
    p.lead ??= p.founder ? 30 : 10 + p.level * 8;
    if (!p.skills) syncSkills(p); // [#183] the thirteen skills, from these; stored ones are left as saved (#353), the day's start syncs them
    p.rec ||= {};
    p.recSince ??= p.levelSince;
    p.workDays ??= 0;
  }
  oneTopSeat(s); // older saves may hold two CTOs
  // [parents] older saves: the city of the parents' place in the home history, else the current one if you live there
  if (!s.hometown) {
    const rec = Object.values(s.propHist ?? {}).find((r) => r.id.startsWith("h:parents:"));
    s.hometown = rec ? (rec.city ?? HOME_CITY) : s.home.id === "parents" ? (s.home.city ?? HOME_CITY) : HOME_CITY;
  }
  // [#219] a team with the Client work duty is a client team (making another one used to clear its focus)
  for (const t of s.teams ?? []) if (t.duties?.includes("clients")) t.focus = "clients";
  uniqueTeamNames(s); // [Run4] older saves may hold two teams with one name, sharing a payroll line
  s.today.finance ??= 0;
  s.delegate ||= { vacation: false, promotions: false, headcount: false };
  s.kit ||= {};
  s.perks ||= [];
  s.savings ??= 0;
  s.repLog ||= [];
  s.informal ||= { yr: year(s), inc: 0, by: {}, owed: 0, untaxed: 0 };
  s.regDay ??= s.company ? s.day : null;
  s.noPlana ??= false;
  if (!s.offices) {
    s.offices = [];
    s.officeMarket = [];
    s.hq = "";
    if (s.layout === "cowork")
      s.offices.push({
        id: "of0",
        city: "bcn",
        kind: "cowork",
        name: "The Hive Poblenou",
        m2: 36,
        desks: 6,
        cond: 65,
        own: false,
        rent: 300,
        value: 0,
        deposit: 0,
        since: s.day,
        loan: null,
      });
    if (s.layout === "office")
      s.offices.push({
        id: "of0",
        city: "bcn",
        kind: "office",
        name: "190 m² office floor, Poblenou",
        m2: 190,
        desks: 19,
        cond: 65,
        own: false,
        rent: 9000,
        value: 0,
        deposit: 0,
        since: s.day,
        loan: null,
      });
    if (s.offices.length) s.hq = "of0";
  }
  for (const p of s.people) p.tp ||= defaultTp(p);
  s.ack ||= {};
  s.home ||= { id: "studio", own: false, value: 0, since: s.day, loan: null };
  if (s.home.loan && s.home.loan.left == null) {
    const L = s.home.loan as { left: number; months: number; bal: number; rate: number; pay: number };
    const r = L.rate / 12;
    L.left = Math.max(1, Math.ceil(-Math.log(1 - (L.bal * r) / L.pay) / Math.log(1 + r)));
    L.months = 360;
  }
  s.car ??= null;
  s.hist.savings ||= [];
  s.jobBoard ||= [];
  s.applications ||= [];
  for (const p of s.people)
    p.gear ||= p.founder
      ? { pc: "beige", mon: "crt15", monN: 1, desk: "kitchen", chair: "kchair" }
      : { pc: "presario", mon: "crt15", monN: 1, desk: "galant", chair: "basic" };
  s.gigHist ||= [];
  // #173. Older saves included cancelled contracts in late, but never in delivered jobs.
  for (const c of [...Object.values(s.clients ?? {}), ...(s.pastCos ?? []).map((co) => co.clientWork)]) {
    if (!c || !(c.gigs >= c.onTime)) continue;
    const deliveredLate = c.gigs - c.onTime;
    if (c.late > deliveredLate) {
      c.cancelled = (c.cancelled ?? 0) + c.late - deliveredLate;
      c.late = deliveredLate;
    }
  }
  s.jobs ||= [];
  // saves where the sales/marketing average started on a weekend at zero: start it again on the next working day
  // teams named "Support", "Sales"… that never had duties covered everything: give them the duties their name says
  // women's surnames in Polish, Czech, Lithuanian… agree with gender (Kasia Kamińska, not Kamiński)
  // Mail: sort the news already received (answered or old news counts as read)
  // mentors who left (firing didn't clear it), and jobs for deleted teams or offices
  for (const x of s.people ?? []) if (x.mentor && !s.people.some((q) => q.id === x.mentor)) x.mentor = undefined;
  for (const j of s.jobs ?? []) {
    if (!s.teams.some((t) => t.id === j.team)) j.team = s.teams[0]?.id ?? "";
    if (j.office && !s.offices.some((o) => o.id === j.office)) j.office = s.hq || undefined;
  }
  // budgets: file any past year that wasn't archived
  if (s.budget && s.budget.y < dateOf(s).getFullYear()) archiveBudget(s, s.budget.y);
  for (const p of s.people ?? []) for (const e of p.log ?? []) if (e.t === "Now works undefined") e.t = "Now works on-site";
  if (!s.mig?.mail1) {
    s.mig = { ...(s.mig ?? {}), mail1: true };
    for (const f of s.feed ?? []) {
      const m = mailOf(s, f);
      if (m) {
        f.mail = true;
        f.from = m;
        f.read = f.done || !f.choices?.length;
      }
    }
  }
  if (!s.mig?.fem1) {
    s.mig = { ...(s.mig ?? {}), fem1: true };
    const fix = (x: { name: string; cc?: string }) => {
      const [f, ...rest] = x.name.split(" ");
      if (x.cc && rest.length && FEMALE.has(f)) x.name = fullName(x.cc, f, rest.join(" "));
    };
    for (const p of s.people ?? []) if (!p.founder) fix(p);
    for (const j of s.jobs ?? []) for (const a of j.apps) fix(a);
    for (const a of s.inbound ?? []) fix(a);
  }
  // [#126] record each person's sex from their first name
  for (const p of s.people ?? []) p.sex ??= sexOfName(p.name);
  if (!s.mig?.duties1) {
    s.mig = { ...(s.mig ?? {}), duties1: true };
    for (const t of s.teams ?? [])
      if (!t.duties?.length) {
        const ds = dutiesFromName(t.name, true); // Keep the original inference for pre-duties saves.
        if (ds.length && !ds.includes("build")) setTeamDuties(s, t.id, ds);
      }
  }
  if (!s.mig?.gtm0) {
    s.mig = { ...(s.mig ?? {}), gtm0: true };
    for (const p of s.products) if (p.gtmAvg && p.gtmAvg.sales + p.gtmAvg.marketing < 0.02) p.gtmAvg = undefined;
  }
  setHasCeo((s.people ?? []).some((p) => p.role === "ceo"));
  if (s.company) setFounderSeat(founderTitle(s));
  for (const p of s.products) if (p.frozen != null && p.thawTeams == null) releaseFrozen(s, p); // [M118] frozen products leave development teams
  fixHeadsPlans(s); // [M119] hiring goals: one counted step per role for the whole gap
  fixRevenueGoals(s); // [#327] open revenue goals from before one-off asset sales were excluded
  rehomeJobs(s); // [M118] open positions in a team that doesn't do that work move to one that does
  if (s.exec) refreshPlans(s, true); // [M117] goals approved before plans existed get their steps
  clevelsOutOfTeams(s);
  // [#302] old saves: put product managers under their Product organization and CPO
  if (!s.mig?.productOrg) {
    s.mig = { ...(s.mig ?? {}), productOrg: true };
    ensureProductOrg(s);
  }
  // [#314] old office listings fell back to a generic "Centre": give them a real district and keep it for the map card
  if (!s.mig?.officeAreas) {
    s.mig = { ...(s.mig ?? {}), officeAreas: true };
    for (const l of s.officeMarket ?? []) {
      if (l.area || l.url) continue;
      const areas = listingAreas(l.city),
        found = areas.find((a) => l.name.endsWith(` ${a}`) || l.name.endsWith(`, ${a}`));
      if (found) {
        l.area = found;
        continue;
      }
      const m = l.name.match(/^(.*?)(,? )Centre$/);
      if (m) {
        const a = areas[fnv(`${l.id}:${l.city}`) % areas.length];
        l.area = a;
        l.name = `${m[1]}${m[2]}${a}`;
      }
    }
  }
  // [M111] the world ranking: existing games get the league table straight away
  // [#353] in the first month there is none yet: the month's end creates it, loading must not do it sooner
  if (s.company && s.world?.v !== 2 && (s.world || s.monthly.length)) seedWorld(s); // the real-scale league (M112) replaces the first, miniature one
  if (s.offices?.length && !s.mig?.seats) {
    s.mig = { ...(s.mig ?? {}), seats: true };
    const moved = rebalanceSeats(s);
    if (moved.length)
      feed(
        s,
        "",
        feedMsg("Desks sorted out"),
        feedMsg("Some people had no desk, so they moved to an office with room: {{v0}}.", { v0: moved.join(", ") }),
      );
  }
  // [M120] every departure used to cut everyone's morale by 3, whatever the company's size: give back most of it
  // [M120] medal entries say the place in the organization and what the % compares against
  if (!s.mig?.medal1) {
    s.mig = { ...(s.mig ?? {}), medal1: true };
    const P: Record<string, number> = { "🥇": 1, "🥈": 2, "🥉": 3 };
    for (const p of [...(s.people ?? []), ...((s.exits ?? []).map((x) => x.snap).filter(Boolean) as Person[])])
      for (const e of p.log ?? [])
        if (e.k === "star")
          e.t = e.t.replace(
            /^(🥇|🥈|🥉) Top performer of (.+?) in (.+): top (\d+)% of (\d+)$/u,
            (_m, md, q, g) => `${md} Top ${P[md]} in ${g} · ${q} all-hands`,
          );
  }
  if (!s.mig?.medal2) {
    s.mig = { ...(s.mig ?? {}), medal2: true };
    backfillMedals(s);
  }
  if (!s.mig?.emp1) {
    s.mig = { ...(s.mig ?? {}), emp1: true };
    if (s.company) s.entities ??= baseEntities(s).map((e) => ({ ...e }));
    for (const p of s.people ?? []) if (!p.founder && !p.eng) p.eng = engOf(s, p);
  } // [M123]
  if (!s.mig?.morale1) {
    s.mig = { ...(s.mig ?? {}), morale1: true };
    for (const p of s.people ?? [])
      if (!p.founder) {
        const t = moraleTarget(s, p);
        if (t > p.morale) p.morale = p.morale + 0.6 * (t - p.morale);
      }
  }
  // [#374] the free advisor became a person: tell games that were already using it
  if (!s.mig?.cso) {
    s.mig = { ...(s.mig ?? {}), cso: true };
    if (s.company && s.company.form !== "sole")
      feed(
        s,
        "",
        feedMsg("Strategic advice now comes from a person"),
        feedMsg(
          "Company → Advisor still warns you about what anyone would notice, such as cash running out. For the rest, buy a review from a consultant, promote a manager to CSO or hire one: the better they are, the more they see. Goals already in your plan stay.",
        ),
      );
  }
  if (s.mkt) ensureMarket(s); // [#91] an older save lacks the newer indices
  return s;
}
export const serialize = (s: GameState) => JSON.stringify(s);
export const deserialize = (json: string) => upgrade(JSON.parse(json));
