// [#400] The tests' `act` and `tick`: the rules on the Dzygar kernel, the ones the game runs. Tests change a game by hand
// between two steps, so the kernel takes it from them each time, and gives it back into the same objects: a contract or a
// person that a test holds stays the one in the game.
import { fitOf, jobQuote, offerView } from "./engine/clientWork";
import { game } from "../scripts/dzygarGame";
import type { Action, GameState } from "./engine";
import type { FeedItem, FeedType, Team } from "./engine/types";
import type { AdvisorPage } from "./engine/advisor";
import { insights } from "./engine/insights";
import { type FeedMessage, type FeedText, say } from "./i18n/messages";
import type { Sub } from "./engine/acquisitions";
import type { Org } from "./engine/orgs";
import type { CategoryId } from "./engine/data/categories";
import type { HomeListing } from "./engine/homes";
import type { StaffRequest } from "./engine/placements";
import type { Form } from "./engine/registry";
import type { Applicant, JobPost, Offer, OfficeListing, Person, Product, RoleId, Sk } from "./engine/types";
import { HOME_CITY } from "./engine/data/offices";
import { answerWith, ask } from "./engine/ask";
import { chances } from "./engine/career";
import { candidate } from "./engine/jobMarket";
import { staffRow } from "./engine/people";
import { rng, touchPeople } from "./engine/core";
import { ownTitles } from "./engine/people";
import { agenda, type GoalNow, type Okr, type Step, type Strategy } from "./engine/exec";
import { serialize, START_YEAR } from "./engine/state";
import { feedMsg, renderMessage } from "./i18n/messages";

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
const asked = (s: GameState, question: string): unknown => {
  load(s);
  return JSON.parse(text.decode(game.query(5, bytes.encode(question))));
};
answerWith(asked);
/** Does something that leaves the game as it is, with every answer kept: the screens ask once until it changes. */
export function asScreens<T>(work: () => T): T {
  const kept = new Map<string, unknown>();
  answerWith((s, question) => {
    if (!kept.has(question)) kept.set(question, asked(s, question));
    return kept.get(question);
  });
  try {
    return work();
  } finally {
    answerWith(asked);
  }
}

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
  ownTitles(s);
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
/** the hours everyone works today, and how tired they get */
export const hoursDay = part(2);
export const learnTick = part(1);
/** the day of every product */
export const productDays = part(4);
export const sunsetTick = part(6);
export const suitsTick = part(7);
export const familyTick = part(8);
export const discoveryTick = part(9);
/** you sit only in an office where you live */
export const founderSeat = part(11);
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

/** A new game, as `newGame` in src/ui/rules.ts starts one. */
export function newGame(seed = (Math.random() * 2 ** 31) >>> 0, city: string = HOME_CITY, name = "", year = START_YEAR): GameState {
  known = "";
  game.start(new Uint8Array([0, ...bytes.encode(JSON.stringify({ seed, city, name, year, id: `g${seed.toString(36)}` }))]));
  const s = JSON.parse(text.decode(game.query(0))) as GameState;
  game.query(3);
  ownTitles(s);
  known = serialize(s);
  return s;
}
/** A founder with a few years behind them. */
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

/** Sets a game up without playing the days that would lead there (dzygar/game/src/fixtures.rs), and gives what it made. */
function setUp<T>(s: GameState, f: string, fields: object = {}): T {
  send(s, new Uint8Array([254, ...bytes.encode(JSON.stringify({ f, ...fields }))]));
  return JSON.parse(text.decode(game.query(6))) as T;
}
/** the company, registered on the spot */
export const registerNow = (s: GameState, name: string, form: Form) => setUp<null>(s, "company", { name, form });
type Draft = Pick<Product, "name" | "cat" | "model" | "stack"> & { features: string[]; industry?: string };
export function createProduct(s: GameState, o: Draft): Product {
  setUp(s, "product", { o });
  return s.products[s.products.length - 1];
}
/** somebody to put on the team: they aren't on it yet */
export const makePerson = (
  s: GameState,
  a: { name: string; cc: string; sk: Sk; techs: string[]; trait: string; lead?: number },
  role: RoleId,
  pay: number,
) => setUp<Person>(s, "person", { a: { id: "", ask: pay, iv: false, ...a }, role, pay });
/** somebody who applies for a post */
export const genApp = (s: GameState, job: JobPost) => setUp<Applicant>(s, "applicant", { job });
export const makeOffer = (s: GameState, kind: "gig" | "project", from?: string) =>
  setUp<Offer | null>(s, "offer", { project: kind === "project", from });
export const makeHomeListing = (s: GameState, city?: string) => setUp<HomeListing>(s, "home", { city });
export const makeListing = (s: GameState, city?: string, kind?: "cowork" | "office") => setUp<OfficeListing>(s, "office", { city, kind });
/** the ranked companies of the world, and those for sale */
export const seedWorld = (s: GameState) => setUp<null>(s, "world");
export const dealsMonth = (s: GameState) => setUp<null>(s, "deals");
export const seedRivals = (s: GameState, cat: CategoryId) => setUp<null>(s, "rivals", { cat });
export const listCompany = (s: GameState, worth: number) => setUp<null>(s, "listed", { worth });
/** the company is closed by an administrator */
export const windUp = (s: GameState) => setUp<null>(s, "windUp");
export const makeRequest = (s: GameState, x: Sub) => setUp<StaffRequest>(s, "request", { sub: x.id });
/** how many requests a working day brings it */
export const requestRate = (s: GameState, x: Sub) => setUp<number>(s, "demand", { sub: x.id });
const asMessage = (x: FeedText): FeedMessage => (typeof x === "string" ? feedMsg(x) : x);
/** a message for the player */
export function feed(
  s: GameState,
  kind: FeedType,
  title: FeedText,
  text: FeedText,
  choices?: { label: FeedText; action: Action }[],
  from?: FeedText,
): FeedItem {
  setUp(s, "news", {
    kind,
    title: asMessage(title),
    text: asMessage(text),
    choices: choices?.map((c) => [asMessage(c.label), c.action]),
    from: from && asMessage(from),
  });
  return s.feed[0];
}

// Rules a day plays with others, on their own.
export const expireDecisions = (s: GameState) => setUp<null>(s, "expire");
/** somebody hands in their notice: the decision it asks of you */
export function noticeDecision(s: GameState, p: Person): FeedItem {
  setUp(s, "notice", { id: p.id });
  return s.feed[0];
}
/** whether a manager answered another company's offer for you */
export const delegatedPoach = (s: GameState, p: Person) => setUp<boolean>(s, "poached", { id: p.id });
export const delegatedVacation = (s: GameState, p: Person) => setUp<boolean>(s, "holiday", { id: p.id });
/** the review at the end of their probation */
export const probationReview = (s: GameState, p: Person) => setUp<null>(s, "probation", { id: p.id });
/** a new hire gets a desk */
export const seatNew = (s: GameState, p: Person) => void Object.assign(p, setUp<Person>(s, "seat", { p }));
/** your home is in another city now */
export const afterMove = (s: GameState) => setUp<null>(s, "moved");
export const corporateTax = (s: GameState, year: number) => setUp<null>(s, "corporateTax", { year });
/** managers post what their teams ask for (how many posts), move people, and send posts to the right team */
export const delegatedAsks = (s: GameState) => setUp<number>(s, "teamPosts");
export const rebalanceTeams = (s: GameState) => setUp<null>(s, "rebalance");
export const rehomeJobs = (s: GameState) => setUp<number>(s, "rehome");
/** a job is over */
export const releaseContract = (s: GameState, id: string) => setUp<null>(s, "release", { id });
/** a team splits its time again */
export const workloadShares = (s: GameState, t: Team) => setUp<null>(s, "reshare", { team: t.id });
/** a director looks at the teams, and moves people */
export const applyOrg = (s: GameState, o: Org) => setUp<null>(s, "direct", { org: o.id });
export const staffOrg = (s: GameState, o: Org) => setUp<null>(s, "movePeople", { org: o.id });
/** what a product manager would build in a category */
export const productDraft = (s: GameState, cat: CategoryId) => setUp<(Draft & { team?: string }) | null>(s, "draft", { cat });
/** everybody's day of work */
export const allocateDay = part(3);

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
export const goalOf = (s: GameState, o: Okr) => ask<GoalNow>(s, { q: "goal", goal: o });
export const measure = (s: GameState, o: Okr) => goalOf(s, o).now;
export const scoreOf = (s: GameState, o: Okr) => goalOf(s, o).score;
const step = (s: GameState, st: Step) =>
  goalOf(s, { id: "", who: "", seat: "", title: "", why: "", kind: "gigs", base: 0, target: 1, dir: 1, steps: [st] }).steps[0];
export const stepDone = (s: GameState, st: Step) => step(s, st).done;
export const stepChance = (s: GameState, st: Step) => step(s, st).chance;
export const executors = (s: GameState, st: Step) => step(s, st).who.map((id) => s.people.find((p) => p.id === id)!);
export const executor = (s: GameState, st: Step) => executors(s, st)[0] ?? null;

/** everything the company advisor could find, also what nobody sees yet */
export const advisorReport = (s: GameState) => {
  const page = ask<AdvisorPage>(s, { q: "everything" }),
    said = <T extends { title: FeedText; detail: FeedText }>(x: T) => ({ ...x, title: say(x.title), detail: say(x.detail) });
  return { ...page, findings: page.report.findings.map(said), actions: page.report.actions.map(said) };
};

/** the alerts as the player reads them */
export const alerts = (s: GameState) => insights(s).map((i) => ({ ...i, title: say(i.title), text: say(i.text) }));

/** What an applicant says to a mode and a salary (or what they ask), whether or not they applied to a post yet. */
export function reply(s: GameState, a: Applicant, mode: JobPost["remote"], salary?: number, post: Partial<JobPost> = s.jobs[0] ?? {}) {
  if (s.jobs.some((j) => j.apps.includes(a)) || s.inbound.some((x) => x.id === a.id)) return candidate(s, a.id, mode, salary);
  const j = {
    role: "backend",
    lvl: 1,
    sal: 3000,
    lang: "",
    chan: "board",
    team: "",
    posted: s.day,
    ...post,
    id: "asked",
    remote: mode,
    apps: [a],
  };
  s.jobs.push(j as JobPost);
  try {
    return candidate(s, a.id, mode, salary);
  } finally {
    s.jobs.pop();
  }
}
/** Your chance at a job, whether or not it's on the board. */
export function chanceAt(s: GameState, o: GameState["jobBoard"][number]) {
  const board = s.jobBoard;
  s.jobBoard = [o];
  try {
    return chances(s)[0].odds;
  } finally {
    s.jobBoard = board;
  }
}
/** What the market pays for someone's job. */
export const marketOf = (s: GameState, p: Person) => staffRow(s, p.id).market;
/** The offers a team can do well and on time with a part of its time, best paid per day first. */
export function fitting(s: GameState, team: string, share = 1) {
  const pay = (o: Offer) => offerView(s, o.id).pay;
  return s.offers
    .filter((o) => fitOf(s, o.id, team).ok && (jobQuote(s, o.id, team, share)?.days ?? Infinity) <= o.dl)
    .sort((x, y) => pay(y) / y.d - pay(x) / x.d);
}
/** What someone does on the first working day from today. */
export function workday(s: GameState, p: Person) {
  for (let i = 0; i < 7; i++, s.day++) {
    hoursDay(s);
    if (p.hours > 0) break;
  }
  allocateDay(s);
  return p.activities;
}
/** The products and client jobs someone works on that day. */
export const worksOn = (s: GameState, p: Person) => [
  ...new Set(workday(s, p).flatMap((a) => (a.target?.kind === "product" || a.target?.kind === "contract" ? [a.target.id] : []))),
];
/** How fast someone works on one kind of task, on their own: person-days of a long job done in a day. */
export function paceOf(s: GameState, p: Person, kind = "Backend") {
  const x: GameState = JSON.parse(JSON.stringify(s)),
    o = { ...makeOffer(x, "gig")!, id: "long", d: 1e8, mix: { [kind]: 1 }, tech: null } as Offer;
  x.offers = [o];
  x.teams = [{ ...x.teams[0], id: "solo", members: [p.id], alloc: [], assign: undefined, manual: true }];
  x.orgs = [];
  return o.d / jobQuote(x, "long", "solo", 1)!.days!;
}
