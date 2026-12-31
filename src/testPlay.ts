// [#400] The tests' `act` and `tick`: the rules on the Dzygar kernel, the ones the game runs. Tests change a game by hand
// between two steps, so the kernel takes it from them each time, and gives it back into the same objects: a contract or a
// person that a test holds stays the one in the game.
import { game } from "../scripts/dzygarGame";
import type { Action, GameState } from "./engine";
import { answerWith, ask } from "./engine/ask";
import { rng, touchPeople } from "./engine/core";
import { agenda, type GoalNow, type Okr, type Step, type Strategy, syncTitles } from "./engine/exec";
import { serialize } from "./engine/state";
import { renderMessage } from "./i18n/messages";

const text = new TextDecoder(),
  bytes = new TextEncoder();
/** the whole day, among the steps the kernel can run (`STEPS` in dzygar/game/src/host.rs) */
const DAY = 78;
type Bag = Record<string, unknown>;
const isBag = (x: unknown): x is Bag => !!x && typeof x === "object" && !Array.isArray(x);

/** What is new, in the objects there were: a list's are found by their id, or by their place when they have none. */
function into(old: unknown, now: unknown): unknown {
  if (Array.isArray(old) && Array.isArray(now)) {
    const before = [...old];
    old.splice(0, old.length);
    now.forEach((x, i) => {
      const at = isBag(x) && x.id != null ? before.findIndex((o) => isBag(o) && o.id === x.id) : -1,
        was = at < 0 ? (isBag(x) && x.id != null ? undefined : before[i]) : before[at];
      if (at >= 0) before[at] = null; // some test games use an id twice
      old.push(into(was, x));
    });
    return old;
  }
  if (!isBag(old) || !isBag(now)) return now;
  for (const k of Object.keys(old)) if (!(k in now)) delete old[k];
  for (const [k, v] of Object.entries(now)) old[k] = into(old[k], v);
  return old;
}

type News = { set: Bag; gone?: string[] };
const update = (it: Bag, { set, gone }: News) => {
  for (const [k, v] of Object.entries(set)) it[k] = into(it[k], v);
  for (const k of gone ?? []) delete it[k];
};
/** the game the kernel has, as text: nothing to load when no test changed it by hand */
let known = "";

function load(s: GameState) {
  s.draws = rng(s).draws;
  const now = serialize(s);
  if (now === known) return;
  known = "";
  game.start(bytes.encode(now));
  game.query(3); // all of it: the test has it already
  known = now;
}
answerWith((s, question) => {
  load(s);
  return JSON.parse(text.decode(game.query(5, bytes.encode(question))));
});

function send(s: GameState, what: Uint8Array) {
  load(s);
  known = "";
  const command = new Uint8Array(8 + what.length);
  new DataView(command.buffer).setBigUint64(0, BigInt(game.tick()), true);
  command.set(what, 8);
  game.command(command);
  game.advance();
  const said = text.decode(game.query(2));
  // what changed, as in `src/ui/rules.ts`
  const news = JSON.parse(text.decode(game.query(3))) as { game: News; lists: Record<string, { was?: number[]; now: [number, News][] }> };
  const { acc } = s; // the kernel has no time of day
  update(s as unknown as Bag, news.game);
  s.acc = acc;
  for (const [name, { was, now }] of Object.entries(news.lists)) {
    const all = (s as unknown as Record<string, Bag[]>)[name];
    if (was) {
      const rows = [...all];
      all.splice(0, all.length, ...was.map((i) => (i < 0 ? {} : rows[i])));
    }
    for (const [i, x] of now) update(all[i], x);
  }
  syncTitles(s);
  touchPeople(s); // nothing worked out from the people before is reused
  rng(s).draws = s.draws; // the same stream goes on, for the rules a test calls itself
  known = serialize(s);
  return said ? JSON.parse(said) : null;
}

/** Does something in the game, and says how it went. */
export function act(s: GameState, a: Action): string {
  const said = answer(s, a);
  return said ? renderMessage(said) : "";
}
/** The same, with the answer as the rules give it: a text to translate and its values. */
export const answer = (s: GameState, a: Action) => send(s, new Uint8Array([255, ...bytes.encode(JSON.stringify(a))]));
/** A day goes by. */
export const tick = (s: GameState): void => void send(s, new Uint8Array([DAY]));

/** One part of the day on its own, by its number in `STEPS` (dzygar/game/src/host.rs). */
const part =
  (n: number) =>
  (s: GameState): void =>
    void send(s, new Uint8Array([n]));
export const learnTick = part(1);
/** the day of every product */
export const productDays = part(4);
export const sunsetTick = part(6);
export const suitsTick = part(7);
export const familyTick = part(8);
export const discoveryTick = part(9);
export const moraleAndCareers = part(12);
export const endingTick = part(13);
export const freelanceNotices = part(16);
export const internTick = part(19);
export const contractsTick = part(22);
export const receivablesTick = part(23);
export const autoClientsTick = part(24);
export const autoOutsourcingTick = part(25);
export const warRussia = part(28);
export const staffingTick = part(30);
export const inboundTick = part(32);
export const warMonth = part(34);
export const stallMonth = part(37);
export const privacyMonth = part(39);
export const peopleOpsTick = part(40);
export const officeAdviceTick = part(44);
export const insolvencyMonth = part(45);
export const foundersMonth = part(46);
export const insolvencyDay = part(47);
export const marketDay = part(52);
export const pulseTick = part(54);
export const propHistTick = part(55);
export const employmentMonth = part(57);
export const accrueDay = part(58);
export const loanPayments = part(61);
export const careerTick = part(62);
export const officeTick = part(64);
export const orgsTick = part(66);
export const worldMonth = part(67);
/** your own day: health, home, money */
export const personalTick = part(68);
export const latchSteps = part(70);
export const execWeek = part(71);
export const refreshPlans = part(72);
export const quarterStart = part(73);
export const leadershipTick = part(74);
export const permitTick = part(75);
export const boardMonth = part(76);
export const allHandsTick = part(77);

/** Actions, by the name of what they do. */
const does =
  (t: Action["t"], ...fields: string[]) =>
  (s: GameState, ...v: unknown[]): string =>
    act(s, { t, ...Object.fromEntries(fields.map((f, i) => [f, v[i]])) } as unknown as Action);
export const runStep = does("okrStep", "okr", "step");
export const execMeet = does("execMeet");
export const execPick = does("execPick", "ids");
export const replan = does("execReplan");
export const setFocus = does("execFocus", "focus");
export const adoptAdvisorGoal = does("advisorAdopt");
export const autoOrgs = does("autoOrgs");
export const mergeSub = does("mergeSub", "id");
export const trimSub = does("trimSub", "id", "n");
export const sellSub = does("sellSub", "id");
export const askBack = does("askBack", "id");
export const setMentor = does("mentor", "id", "mentor");
export const lookHomes = does("lookHomes", "city");
export const remindInvoice = does("remindInvoice", "id");
export const setCollectionsPolicy = does("collectionsPolicy", "v");
export const pitch = does("pitch");
export const startMigration = does("migrate", "id", "g", "to");
export const chase = does("chase", "id", "stage");
export const payOffMortgage = does("payMortgage", "amt", "mode");
export const approveHeadcount = does("approveHeadcount", "role", "team", "lvl");
export const createTeamFor = does("createTeamFor", "name", "people", "from", "duty");
export const setBudget = does("setBudget", "lines", "by");
export const setBudgetLine = does("budgetLine", "k", "v");
export const listForRent = does("listForRent", "id", "ask");
export const promote = does("promote", "id", "track", "salary");
export const agentSearch = does("agentSearch", "cc", "city", "kind");
export const assignOffice = does("assignOffice", "person", "office");
export const endSublet = does("endSublet", "id");
export const leaseOffice = does("leaseOffice", "id", "desks");
export const sublet = does("sublet", "office", "who", "desks", "rent", "months", "kind", "flex");
export const letOffice = does("letOffice", "id", "who", "rent", "years", "kind");
export const moveEveryone = does("moveEveryone", "from", "to");
export const relocate = does("relocate", "id", "office", "salary");
export const newOrg = does("newOrg", "duty");
export const answerPoach = does("poach", "id", "sal");
export const setRd = does("setRd", "id", "on");
export const setResearch = does("research", "id");
export const hireInbound = does("hireInbound", "id", "team", "salary", "mode", "eng", "provider");
export const makeOfferTo = does("hire", "job", "app", "salary", "mode", "eng", "provider");
/** someone who handed in their notice leaves today */
export const depart = does("acceptResignation", "id");
export const launch = (s: GameState, p: { id: string }): string => act(s, { t: "launch", id: p.id } as Action);
export const postJob = (s: GameState, post: object): string => act(s, { t: "postJob", ...post } as Action);

/** Parts of the day that hold more than one rule. */
export const poachTick = part(15);
export const macroTick = part(36);
export const rivalsMonth = part(41);
export const lifeTick = personalTick;
export const propertyTick = personalTick;
export const homeMarketTick = personalTick;

/** the day of every product: users, outages, the error budget, an older version, sponsors */
export const productDay = productDays;
export const reliabilityDay = productDays;
export const ebPolicyDay = productDays;
export const legacyDay = productDays;
/** what your accountant and your estate agent notice about your property */
export const propertyTips = part(53);
/** meetings, and what a delegated manager answers: goals, posts, pay, holidays */
export const briefTick = part(31);

/** a hired CEO calls the first meeting */
export const ceoArrives = execMeet;

/** What the chiefs would say, before any meeting (dzygar/game/src/ask.rs). */
export const proposals = (s: GameState, focus = s.exec?.strategy?.kinds[0]) => ask<Okr[]>(s, { q: "proposals", focus });
export const planFor = (s: GameState, goal: Okr) => ask<Step[]>(s, { q: "steps", goal });
export const strategyOf = (s: GameState) => ask<Strategy>(s, { q: "strategy" });
export const focusOptions = (s: GameState) => agenda(s).focus;
/** the plan they would recommend out of these goals */
export function recommended(s: GameState, props: Okr[], strategy = s.exec?.strategy): Okr[] {
  const x = { ...s, exec: { q: "", day: s.day, picked: [], held: false, hist: [], ...s.exec, props, strategy } } as GameState;
  const ids = agenda(x).recommended;
  return props.filter((o) => ids.includes(o.id));
}
/** any goal, in the plan or not */
const goal = (s: GameState, o: Okr) => ask<GoalNow>(s, { q: "goal", goal: o });
export const measure = (s: GameState, o: Okr) => goal(s, o).now;
export const scoreOf = (s: GameState, o: Okr) => goal(s, o).score;
const step = (s: GameState, st: Step) =>
  goal(s, { id: "", who: "", seat: "", title: "", why: "", kind: "gigs", base: 0, target: 1, dir: 1, steps: [st] }).steps[0];
export const stepDone = (s: GameState, st: Step) => step(s, st).done;
export const stepChance = (s: GameState, st: Step) => step(s, st).chance;
export const executors = (s: GameState, st: Step) => step(s, st).who.map((id) => s.people.find((p) => p.id === id)!);
export const executor = (s: GameState, st: Step) => executors(s, st)[0] ?? null;
