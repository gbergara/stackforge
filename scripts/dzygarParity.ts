// [#321] Runs each ported step of a day in both engines on the same games and demands the same result, to the last
// digit. Build first: sh scripts/build-dzygar.sh game. Then: npx vite-node scripts/dzygarParity.ts [days] [--json] [--only=text] [game.json …]
// Saved games given as files are played on instead of the public fixtures.
import { allHandsTick } from "../src/engine/allhands";
import { boardMonth } from "../src/engine/board";
import { leadershipTick } from "../src/engine/leadership";
import { permitTick } from "../src/engine/permitTick";
import { readFileSync, writeFileSync } from "node:fs";
import { act, deserialize, serialize, tick, type Action, type GameState } from "../src/engine";
import { CITIES } from "../src/engine/data/offices";
import { syncSkills } from "../src/engine/data/skills";
import { dateOf, rng } from "../src/engine/core";
import { Rng } from "../src/engine/rng";
import { depart, fatigueTick, learnTick, moraleAndCareers } from "../src/engine/people";
import { allocateDay } from "../src/engine/work";
import { launchReadinessTick } from "../src/engine/launchAdvice";
import { productDay } from "../src/engine/products";
import { discoveryTick } from "../src/engine/discovery";
import { familyTick } from "../src/engine/family";
import { foundersMonth, suitsTick } from "../src/engine/founders";
import { founderSeat, relocTick } from "../src/engine/relocation";
import { reputationDay } from "../src/engine/reputation";
import { sunsetTick } from "../src/engine/sunset";
import { wageTick } from "../src/engine/wages";
import { endingTick } from "../src/engine/ending";
import { payReviewTick } from "../src/engine/payreview";
import { poachTick } from "../src/engine/poach";
import { employmentMonth, freelanceNotices } from "../src/engine/employment";
import { employmentTick } from "../src/engine/contracts";
import { noticeTick } from "../src/engine/jobContract";
import { inboundTick, internTick, jobsTick } from "../src/engine/hiring";
import { execMonth, execQuarter, execWeek, founderRoleTick, latchSteps } from "../src/engine/exec";
import { vacationTick } from "../src/engine/vacation";
import { eresTick } from "../src/engine/eresidency";
import { autoClientsTick, contractsTick, offerMarket, receivablesTick } from "../src/engine/contracts";
import { autoOutsourcingTick } from "../src/engine/outsourcing";
import { boomerangMonth } from "../src/engine/boomerang";
import { staffingTick } from "../src/engine/staffing";
import { fundingTick } from "../src/engine/funding";
import { warMonth, warRussia } from "../src/engine/war";
import { foldWork } from "../src/engine/life";
import { macroTick } from "../src/engine/macro";
import { stallMonth } from "../src/engine/migration";
import { privacyMonth } from "../src/engine/privacy";
import { peopleOpsTick } from "../src/engine/hr";
import { rivalsMonth } from "../src/engine/rivals";
import { taxTick } from "../src/engine/tax";
import { dealsMonth, subsMonth } from "../src/engine/acquisitions";
import { officeAdviceTick } from "../src/engine/officeAdvice";
import { insolvencyDay, insolvencyMonth } from "../src/engine/insolvency";
import { dayEnd, entitiesReady } from "../src/engine/tick";
import { gestoriaTick } from "../src/engine/gestoria";
import { marketDay } from "../src/engine/market";
import { officeMonthEnd } from "../src/engine/offices";
import { pulseTick } from "../src/engine/pulse";
import { propHistTick } from "../src/engine/prophist";
import { incorpTick } from "../src/engine/incorporation";
import { budgetTick } from "../src/engine/budget";
import { layoffTick } from "../src/engine/layoffs";
import { officeTick } from "../src/engine/offices";
import { bankTick } from "../src/engine/banks";
import { careerTick } from "../src/engine/career";
import { loanPayments, loanTick } from "../src/engine/finance";
import { accrueDay, closeMonth, workCountry } from "../src/engine/ledger";
import { orgsTick } from "../src/engine/orgs";
import { worldMonth } from "../src/engine/ranking";
import { personalTick } from "../src/engine/people";
import { agentsDay } from "../src/engine/agents";
import {
  scramble,
  scrambleCareers,
  scrambleClients,
  scrambleExec,
  scrambleLast,
  scrambleMonth,
  scrambleCompany,
  scrambleWorld,
  scrambleMoney,
  scrambleOwned,
  scrambleStaff,
  scrambleProducts,
  scrambleRest,
} from "./dzygarScramble";
import { ACTIONS } from "./dzygarActions";
import { differ, game, plain } from "./dzygarGame";
import { fixture } from "./perfFixture";

const days = Number(process.argv[2] ?? 60);
/** --only=text: just the steps with one of these texts in their name */
const only = process.argv.find((a) => a.startsWith("--only="))?.slice(7);
const json = (s: GameState) => new TextEncoder().encode(serialize(s));

const COUNTRIES_ALL = [...new Set(CITIES.map((c) => c.cc))];
const same = () => false;
interface Step {
  ts: (s: GameState) => void;
  command: (s: GameState) => Uint8Array;
  /** what an action answered, to compare too */
  reply?: () => string;
  /** what isn't ported yet */
  skip: (s: GameState) => boolean;
  prepare?: (s: GameState, n: number) => void;
  seen?: (s: GameState) => string[];
}
/** a step that draws random numbers: the count is written back as the end of the day does */
const drawing = (step: (s: GameState) => void) => (s: GameState) => {
  step(s);
  s.draws = rng(s).draws;
};
/** the day's work, as it starts: everybody's skills are in step */
const work = {
  ts: drawing((s) => void allocateDay(s)),
  command: () => new Uint8Array([3]),
  skip: same,
};
const products = {
  ts: drawing((s) => {
    for (const p of s.products) {
      productDay(s, p);
      launchReadinessTick(s, p);
    }
  }),
  command: () => new Uint8Array([4]),
  skip: same,
};
/** the news each game made: titles and texts without their values */
const news = (s: GameState) =>
  s.feed.filter((f) => f.day === s.day).flatMap((f) => [f.titleMsg?.key ?? "", f.textMsg?.key.slice(0, 60) ?? ""]);
/** the goals and steps of the plan, what was done and what holds the rest */
const plans = (s: GameState) => {
  const key = (x: unknown) => (typeof x === "object" && x ? (x as { key: string }).key : String(x)).slice(0, 60);
  return (s.exec?.props ?? []).flatMap((o) => [
    `goal ${o.kind}: ${key(o.title)}`,
    ...(o.steps ?? []).flatMap((x) => [
      `step ${o.kind}: ${key(x.l)}`,
      ...(x.hold ? [`hold: ${key(x.hold)}`] : []),
      ...(x.by ? [`did: ${x.key.split(":")[0]} ${(x.act as { t: string } | undefined)?.t}`] : []),
    ]),
  ]);
};
const holidays = (s: GameState) => {
  vacationTick(s);
  eresTick(s);
};
/** the smaller steps, each on a normal game and on an unusual one */
const small = Object.fromEntries(
  (
    [
      ["What users think of the company", 5, reputationDay],
      ["Products sold or shut down", 6, sunsetTick],
      ["Lawsuits", 7, suitsTick],
      ["Family", 8, familyTick],
      ["Testing ideas", 9, discoveryTick],
      ["Pay in each country", 10, wageTick],
      ["Where the founder works", 11, founderSeat],
      ["Morale and careers", 12, moraleAndCareers],
      ["Learning, with news", 1, learnTick],
      ["Offers for the company, Top 100", 13, endingTick],
      ["Yearly pay review", 14, payReviewTick],
      ["Rivals hiring your people away", 15, poachTick],
      ["Freelance contracts ending", 16, freelanceNotices],
      ["Your day job", 17, employmentTick],
      ["Leaving your day job", 18, noticeTick],
      ["Internships ending", 19, internTick],
      ["Your title", 20, founderRoleTick],
      ["Holidays and e-Residency", 21, holidays],
      ["Client jobs", 22, contractsTick],
      ["Invoices", 23, receivablesTick],
      ["Sales autopilot", 24, autoClientsTick],
      ["Outsourcing company", 25, autoOutsourcingTick],
      ["Former staff coming back", 26, boomerangMonth],
      ["Term sheet", 27, fundingTick],
      ["Staff in Russia", 28, (s: GameState) => warRussia(s, (p) => workCountry(s, p) === "RU")],
      ["New client offers", 29, offerMarket],
      ["Staffing agreements", 30, staffingTick],
      ["Job posts", 31, jobsTick],
      ["People who write in", 32, inboundTick],
      ["Money from work before a company", 33, foldWork],
      ["Staff in Ukraine", 34, (s: GameState) => warMonth(s, (p) => workCountry(s, p) === "UA")],
      ["Closing the month", 35, (s: GameState) => void closeMonth(s)],
      ["The economy and the news", 36, macroTick],
      ["Products nobody works on", 37, stallMonth],
      ["People moving to another city", 38, relocTick],
      ["Data breaches", 39, privacyMonth],
      ["Who may leave", 40, peopleOpsTick],
      ["Rival companies", 41, rivalsMonth],
      ["Working unregistered", 42, taxTick],
      ["Companies you own", 43, subsMonth],
      ["Running out of desks", 44, officeAdviceTick],
      ["Money below zero", 45, insolvencyMonth],
      ["What rival founders do", 46, foundersMonth],
      ["Insolvency", 47, insolvencyDay],
      ["Companies abroad ready", 48, entitiesReady],
      ["End of the day", 49, dayEnd],
      ["Tax returns", 50, gestoriaTick],
      ["Companies for sale", 51, dealsMonth],
      ["Stock markets", 52, marketDay],
      ["Offices and homes you own", 53, officeMonthEnd],
      ["The month in good news", 54, pulseTick],
      ["History of offices and homes", 55, propHistTick],
      ["Registering the company", 56, incorpTick],
      ["How people are employed", 57, (s: GameState) => employmentMonth(s, (p, why) => depart(s, p.id, why))],
      ["The day's income and costs", 58, accrueDay],
      ["Banks and their fees", 59, bankTick],
      ["Answers to loan applications", 60, loanTick],
      ["Loan payments", 61, loanPayments],
      ["Looking for a job", 62, careerTick],
      ["Staff cuts", 63, layoffTick],
      ["The office market and tenants", 64, officeTick],
      ["The budget", 65, (s: GameState) => budgetTick(s, dateOf(s).getDate() === 1)],
      ["Organizations", 66, orgsTick],
      ["The world's companies", 67, worldMonth],
      ["Your own money", 68, personalTick],
      ["Estate agencies", 69, agentsDay],
      ["Plan steps that came true", 70, latchSteps],
      ["What leaders get done", 71, execWeek],
      ["Plans through the month", 72, execMonth],
      ["The quarterly meeting", 73, execQuarter],
      ["What leads ask for", 74, leadershipTick],
      ["Permits decided", 75, permitTick],
      ["Board meeting", 76, boardMonth],
      ["All-hands", 77, allHandsTick],
    ] as const
  ).flatMap(([name, n, run]) => {
    const step = {
      ts: drawing((s) => run(s)),
      command: () => new Uint8Array([n]),
      skip: same,
      seen: n < 70 ? news : (s: GameState) => [...news(s), ...plans(s)],
    };
    const prepare = (s: GameState, d: number) => {
      const seed = s.people.length * 1000 + d * 7 + n;
      scramble(s, seed);
      scrambleProducts(s, seed);
      if (n === 10) s.day -= s.day % (d % 2 ? 28 : 7);
      scrambleRest(s, seed);
      if (n >= 12 || n === 1) scrambleCareers(s, seed);
      if (n >= 13) scrambleStaff(s, seed, n);
      if (n >= 22) scrambleClients(s, seed, n);
      if (n >= 33) scrambleMonth(s, seed, n);
      if (n >= 50) scrambleOwned(s, seed, n);
      if (n >= 58) scrambleMoney(s, seed, n);
      if (n >= 63 && n < 66) scrambleCompany(s, seed, n);
      if (n >= 66) scrambleWorld(s, seed, n);
      s.people.forEach(syncSkills);
      if (n >= 70) scrambleExec(s, seed, n);
      if (n >= 74) scrambleLast(s, seed, n);
    };
    return [
      [name, step],
      [`${name}, anything goes`, { ...step, prepare }],
    ];
  }),
);
/** what the player and the leaders do, one of each kind a day on an unusual game */
const actions = Object.fromEntries(
  Object.entries(ACTIONS).map(([t, make], k) => {
    let a: Action = { t: "noop" },
      said = "";
    const step: Step = {
      prepare: (s, d) => {
        const seed = s.people.length * 1000 + d * 7 + k,
          n = 66;
        scramble(s, seed);
        scrambleProducts(s, seed);
        scrambleRest(s, seed);
        scrambleCareers(s, seed);
        scrambleStaff(s, seed, n);
        scrambleClients(s, seed, n);
        scrambleMonth(s, seed, n);
        scrambleOwned(s, seed, n);
        scrambleMoney(s, seed, n);
        scrambleWorld(s, seed, n);
        s.people.forEach(syncSkills);
        a = make(s, new Rng(seed * 86_028_121 + 17));
      },
      command: () => new Uint8Array([255, ...new TextEncoder().encode(JSON.stringify(a))]),
      ts: drawing((s) => void (said = act(s, structuredClone(a)))),
      reply: () => said,
      skip: same,
      seen: (s) => [...news(s), `${t}: ${said.replace(/[\d.,]+/g, "#").slice(0, 60)}`],
    };
    return [`Action ${t}`, step];
  }),
);
const steps: Record<string, Step> = {
  ...small,
  ...actions,
  "A day of the products": products,
  "A day of the products, anything goes": {
    ...products,
    prepare: (s: GameState, n: number) => {
      const seed = s.people.length * 1000 + n;
      scramble(s, seed);
      scrambleProducts(s, seed);
      s.people.forEach(syncSkills);
      allocateDay(s);
      s.draws = rng(s).draws;
    },
    // the news each game made: titles and texts without their values
    seen: (s: GameState) =>
      s.feed.filter((f) => f.day === s.day).flatMap((f) => [f.titleMsg?.key ?? "", f.textMsg?.key.slice(0, 60) ?? ""]),
  },
  "Work of the day, anything goes": {
    ...work,
    prepare: (s: GameState, n: number) => {
      scramble(s, s.people.length * 1000 + n);
      s.people.forEach(syncSkills);
    },
    seen: (s: GameState) => s.people.flatMap((p) => p.activities.map((a) => a.detail?.kind ?? "")),
  },
  "Work of the day": { ...work, prepare: (s: GameState) => s.people.forEach(syncSkills) },
  "Tiredness, overworked abroad": {
    // long hours, and everyone at home in some country on a random day: sick days, news and every holiday list
    prepare: (s: GameState, n: number) => {
      s.day += (n * 397) % 10_000;
      s.sched = { ...s.sched, days: "all", hours: 16 };
      s.people.forEach((p, i) => {
        p.fatigue = 60 + ((i * 7 + n) % 60);
        p.sick = i % 11 ? 0 : 2;
        if (p.founder) return;
        p.mode = "remote";
        p.cc = COUNTRIES_ALL[(i + n * 13) % COUNTRIES_ALL.length];
      });
    },
    ts: drawing((s) => fatigueTick(s, rng(s))),
    command: () => new Uint8Array([2]),
    skip: same,
  },
  Tiredness: { ts: drawing((s) => fatigueTick(s, rng(s))), command: () => new Uint8Array([2]), skip: same },
  "Skills in step": {
    ts: (s: GameState) => s.people.forEach(syncSkills),
    command: () => new Uint8Array([0]),
    skip: same,
  },
  "A whole day": { ts: tick, command: () => new Uint8Array([78]), skip: same, seen: news },
  "A whole day, anything goes": {
    ts: tick,
    command: () => new Uint8Array([78]),
    skip: same,
    seen: news,
    prepare: (s: GameState, n: number) => {
      const seed = s.people.length * 1000 + n;
      scramble(s, seed);
      scrambleProducts(s, seed);
      s.contracts = s.contracts.filter((c) => s.clients[c.client]);
      if (n % 3) while (dateOf(s, s.day + 1).getDate() !== 1) s.day++;
    },
  },
  Learning: {
    ts: learnTick,
    command: () => new Uint8Array([1]),
    skip: same,
  },
};
const median = (t: number[]) => t.sort((a, b) => a - b)[t.length >> 1];
let bad = 0;
/** what the unusual games made people do: a rule nobody reached is not compared */
const seen = new Map<string, number>();
const rows = [];
const files = process.argv.slice(3).filter((f) => f.endsWith(".json"));
const games = files.length
  ? files.map((f) => () => deserialize(readFileSync(f, "utf8")))
  : (process.env.PEOPLE ?? "12,100,300,1000")
      .split(",")
      .map(Number)
      .map((n) => () => fixture(n, 77 + n));
for (const make of games) {
  const s = make(),
    people = s.people.length;
  const time: Record<string, { ts: number[]; dzygar: number[]; same: number; skipped: number }> = {};
  for (let d = 0; d < days; d++) {
    tick(s);
    const saved = serialize(s);
    for (const [name, step] of Object.entries(steps)) {
      if (only && !only.split(",").some((x) => name.includes(x))) continue;
      const t = (time[name] ??= { ts: [], dzygar: [], same: 0, skipped: 0 });
      if (step.skip(s)) {
        t.skipped++;
        continue;
      }
      let a = deserialize(saved);
      if (step.prepare) {
        step.prepare(a, d);
        a = deserialize(serialize(a)); // what TypeScript remembered about the game before it was changed is out of date
        a.people.forEach(syncSkills);
      }
      const init = json(a),
        what = step.command(a);
      let t0 = performance.now();
      step.ts(a);
      t.ts.push(performance.now() - t0);
      try {
        game.start(init);
      } catch (e) {
        if (process.env.DUMP) writeFileSync(`${process.env.DUMP}/before.json`, init);
        throw new Error(`${name}: the game can't be loaded`, { cause: e });
      }
      const bytes = new Uint8Array(8 + what.length);
      bytes.set(what, 8);
      game.command(bytes);
      t0 = performance.now();
      game.advance();
      t.dzygar.push(performance.now() - t0);
      for (const k of step.seen?.(a) ?? []) seen.set(k, (seen.get(k) ?? 0) + 1);
      const answer = step.reply && new TextDecoder().decode(game.query(1)),
        diff =
          step.reply && step.reply() !== answer
            ? `answered "${answer}", not "${step.reply()}"`
            : differ(plain(serialize(a)), plain(new TextDecoder().decode(game.query(0))));
      if (diff) {
        bad++;
        // DUMP=folder: the game before, and after in each engine
        if (process.env.DUMP && bad === 1)
          for (const [k, v] of Object.entries({ before: init, ts: json(a), dzygar: game.query(0).slice() }))
            writeFileSync(`${process.env.DUMP}/${k}.json`, v);
        if (bad <= 5) console.log(`${people} people, day ${s.day}, ${name}: ${diff}`);
        // --show: what was asked and answered
        if (bad <= 5 && process.argv.includes("--show"))
          console.log(new TextDecoder().decode(what.subarray(1)).slice(0, 300), step.reply?.());
      } else t.same++;
    }
  }
  for (const [name, t] of Object.entries(time)) {
    const row = {
      people: s.people.length,
      step: name,
      same: t.same,
      skipped: t.skipped,
      tsMs: +median(t.ts).toFixed(3),
      dzygarMs: +median(t.dzygar).toFixed(3),
    };
    rows.push(row);
    if (!process.argv.includes("--json")) console.log(JSON.stringify(row));
  }
}
if (process.argv.includes("--json")) console.log(JSON.stringify(rows));
if (process.argv.includes("--seen")) console.log(Object.fromEntries(seen));
if (bad) console.log(`${bad} differences`);
process.exit(bad ? 1 : 0);
