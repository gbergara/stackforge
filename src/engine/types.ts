import type { FeedMessage, FeedText } from "../i18n/messages";
import type { CategoryId, Model } from "./data/categories";
import type { StackGroup } from "./data/tech";
import type { RngState } from "./rng";
import type { Org } from "./orgs";

export type Sk = [number, number, number, number]; // code, design, ops, sales
export type TaskKind = "Design" | "Backend" | "Frontend" | "Mobile" | "QA" | "Ops" | "Bugfix" | "Refactor" | "Run";
export type RoleId =
  | "backend"
  | "frontend"
  | "fullstack"
  | "mobile"
  | "ops"
  | "qa"
  | "designer"
  | "sales"
  | "marketer"
  | "support"
  | "accountant"
  | "recruiter"
  | "lawyer"
  | "pm"
  | "coo"
  | "cso"
  | "security"
  | "sre"
  | "dba"
  | "ceo"
  | "founder";

/** What a team (or a share of its time) is pointed at. */
export type TargetRef =
  { kind: "product"; id: string } | { kind: "contract"; id: string } | { kind: "bizdev" } | { kind: "employer" } | { kind: "lead" };
export interface Allocation {
  target: TargetRef;
  share: number;
  /** priority when the team splits by workload: 0.5 low, 1 normal, 2 high */
  prio?: number;
  why?: string;
}

/** One slice of a person's working day, recomputed every tick. */
export interface Activity {
  detail?: import("./activity").ActivityDetail;
  target: TargetRef | null;
  label: string;
  task?: TaskKind;
  tech?: string | null;
  share: number;
  output?: number;
  w?: Sk;
  /** [#183] the named skills this work uses and trains (else from its task or duty, else the four families w) */
  sk?: Partial<Record<import("./data/skills").SkillId, number>>;
}

export interface Office {
  /** [#75] the player's own name for it ("Acme HQ Kraków"); unset = the listing name */ label?: string;
  /** [#270] precomputed OpenStreetMap building id */
  osmId?: string;
  idleSince?: number;
  idleAsked?: number;
  id: string;
  city: string;
  kind: "cowork" | "office";
  name: string;
  m2: number;
  desks: number;
  maxDesks?: number;
  cond: number;
  own: boolean;
  rent: number;
  value: number;
  deposit: number;
  since: number;
  loan: { bal: number; rate: number; pay: number; left: number; months: number /** [#111] the lending bank */; bank?: string } | null;
  renoUntil?: number;
  /** [#81] an office that came with an acquisition: its lease runs until this day; leaving earlier costs 3 months' rent */
  leaseTo?: number;
  sublet?: {
    who: string;
    desks: number;
    rent: number;
    until: number;
    whole?: boolean;
    kind?: string;
    since?: number /** [M110] month to month while the office is listed: leaves when a long-term tenant signs */;
    flex?: boolean;
  };
  /** [M90] listed for rent as a whole: asking rent and since when */
  letting?: { ask: number; since: number };
  /** [M99] own value drift (log); price paid; last tip */ idio?: number;
  paid?: number;
  tipDay?: number;
}
export interface OfficeListing {
  /** [#76] a real space's website */ url?: string;
  /** [#270] precomputed OpenStreetMap building id */
  osmId?: string /** [M122] motivated seller: share under market */;
  hot?: number /** [M122] day listed */;
  since?: number;
  id: string;
  city: string;
  kind: "cowork" | "office";
  /** [#314] neighbourhood chosen for the listing (optional for old saves) */
  area?: string;
  name: string;
  m2: number;
  desks: number;
  cond: number;
  rent: number;
  price: number;
  expires: number;
  deal?: { est: number; who: string; yield: number };
  agent?: boolean /** [M125] found by this agency, for this brief */;
  via?: string;
  brief?: string;
}
/** One line of someone's career with you; sal = monthly salary after it, was = before (pay changes only). */
export interface CareerEv {
  d: number;
  k: "pay" | "promo" | "mgr" | "no" | "team" | "office" | "mode" | "train" | "mentor" | "intern" | "notice" | "stay" | "star" | "seat";
  t: string;
  sal: number;
  was?: number;
}
export interface Person {
  /** [M120] day a director last moved them */ teamDay?: number;
  /** [M120] the title they joined with */ joinedAs?: string;
  /** [M103] works on research full-time */ rd?: boolean;
  /** [M100] the company that hired them away (set when they accept an offer) */ leftFor?: string;
  /** [M80] city they live in after a relocation; when you last asked them to move, and when they said no */
  city?: string;
  relocAsk?: number;
  relocNo?: number;
  /** [M87] an outside offer they're weighing: salary, who, answer by */
  poach?: { sal: number; by: string; until: number; asked?: number };
  /** [#19] the clauses in their contract (unset = none) */ clauses?: JobClauses;
  /** weekly [day, morale, morale target] */
  mh?: number[][];
  /** career history with you (newest last) */
  log?: CareerEv[];
  /** total salary paid so far */
  paid?: number;
  /** salary the career log last saw: a change outside the logged actions is picked up as a pay change */
  logSal?: number;
  id: string;
  name: string;
  cc: string;
  role: RoleId;
  founder?: boolean;
  sk: Sk;
  /** [#183] the thirteen skills (data/skills.ts); older saves get them on load, from sk and the five older skills */
  skills?: Partial<Record<import("./data/skills").SkillId, number>>;
  techs: string[];
  /** proficiency 0–100 in each language, framework or tool they know */
  tp: Record<string, number>;
  /** office they work from (default: HQ) */
  office?: string;
  /** [M123] how they're engaged: employee of your entity, contractor (B2B), freelancer (fixed term) or through an EOR provider.
   *  Unset = the old rule (remote abroad = contractor, else employee). */ eng?: "employee" | "contractor" | "freelance" | "eor";
  /** [M123] the EOR provider employing them for you */ eor?: string;
  /** [M123] a freelancer's contract ends on this day */ until?: number;
  /** [M123] contractor paperwork run through a provider (compliant contracts: lower misclassification risk) */ cman?: string;
  /** [M73] how they work: on-site (a desk of their own), hybrid (shares a desk), remote (no desk). Unset = on-site. */
  mode?: "onsite" | "hybrid" | "remote";
  /** [M74] their mentor's id */
  mentor?: string;
  /** the founder chose to lead their team (30% of their time) */
  leads?: boolean;
  /** the promotion round (year×12+month) they last asked in */
  askedRound?: number;
  /** [M74] a course, conference or self-study in progress; sk = skill index trained */
  training?: { kind: "books" | "course" | "conf"; sk: number; from: number; until: number; tech?: string };
  morale: number;
  /** [#361] filtered morale from job cuts, excluded from quit hazard because downsizing has its own turnover rate */
  cut?: number;
  fatigue: number;
  salary: number;
  level: number;
  track: "ic" | "mgr";
  levelSince: number;
  hired: number;
  readySince: number | null;
  trait: string;
  sick: number;
  /** [#126] recorded for laws that depend on it; never shown or used for hiring */
  sex?: "f" | "m";
  /** [#80] mobilised into Ukraine's armed forces on this day: away, unpaid, job kept */
  service?: number;
  hours: number;
  /** hidden learning multiplier (true score); interns can have a lot of it */
  potential?: number;
  internUntil?: number;
  /** [#160] the day you were asked whether to keep them */
  internAsk?: number;
  /** leadership 1–100: grows with seniority, much faster while leading a team */
  lead: number;
  lastAsk?: number /** [M118] day they joined through an acquisition */;
  acquired?: number;
  /** [#276] the company they came from and its M&A deal key */
  acqFrom?: string;
  acqDeal?: string;
  /** [#81] you reviewed them after the acquisition and kept them */
  acqKept?: boolean;
  /** the salary they asked for after turning down a promotion offer */
  counter?: number;
  /** customer support skill, 0–100: grows by answering customers [M67] */
  care?: number;
  /** [#129] reliability (SRE) skill, 0–100: learned by keeping products running and making them more reliable */
  rel?: number;
  /** [#130] security skill, 0–100: learned by doing security work */
  sec?: number;
  /** [#131] database skill, 0–100: the pace of database work */
  db?: number;
  /** work record since the last promotion: output by kind of work, plus counters */
  rec: Record<string, number>;
  recSince: number;
  workDays: number;
  gear: { pc: string; mon: string; monN: number; desk: string; chair: string; per?: string };
  /** day a promotion request was refused, and day they handed in notice */
  refused?: number;
  notice?: number /** a replacement was posted while they serve their notice */;
  replacing?: boolean;
  /** booked holiday, pending request, working days used this year */
  vac?: { from: number; to: number; days: number };
  vacReq?: { from: number; days: number };
  vacUsed?: number;
  vacEnd?: number;
  activities: Activity[];
  /** learning credit: source label → skill points gained */
  gains: Record<string, Sk>;
  hist: number[][]; // weekly [day, code, design, ops, sales, lead, support, reliability, security, database] (older saves: the first four only)
}

export interface Team {
  id: string;
  name: string;
  color: string;
  members: string[];
  alloc: Allocation[];
  /** [M120] renamed by the player: directors keep the name */ noOrg?: boolean;
  userNamed?: boolean;
  /** [M119] who works on which projects (more than 2): personId → target keys; re-solved weekly */
  assign?: { sig: string; day: number; map: Record<string, string[]> };
  /** [M96] last day the work split was re-tuned, and how many pieces of work it had then */
  balanced?: number;
  balN?: number;
  /** [M72] split time by workload (default) instead of fixed percentages */
  manual?: boolean;
  /** [#238] Restrict delivery to phone client tasks. */
  mobileOnly?: boolean;
  /** [#220] with fixed percentages: the share of the team's time you give client jobs, kept for each new one */
  jobShare?: number;
  /** a team dedicated to client work: takes new gigs, finds clients between them, no products */
  focus?: "clients";
  /** what this team is responsible for (any mix); none = everything on the products it works on */
  duties?: Duty[];
  /** which products: every live one (default for teams that don't build) or the ones you choose */
  scope?: "all" | "chosen";
  /** by workload: share of time always kept for products, however many client deadlines there are (0–0.7) */
  keep?: number;
  /** [#266] outsourcing subsidiary that owns this team and the people in it */
  sub?: string;
}
export type Duty = "build" | "product" | "support" | "growth" | "ops" | "sre" | "security" | "clients" | "finance" | "people" | "legal";

export interface Task {
  id: string;
  kind: TaskKind;
  tech: string | null;
  total: number;
  done: number;
  who: string[];
  /** [#131] database work (moving the database): done at each person's database skill */
  db?: boolean;
}

export interface Feature {
  id: string;
  name: string;
  status: "todo" | "wip" | "done";
  origin: "mvp" | "request" | "category" | "compliance";
  votes: number;
  shipped?: number;
  ver?: string;
  /** [#34] a product manager's verdict on its worth (2 hit, 1 average, 0 unused) */
  seen?: 0 | 1 | 2;
  /** [#34] a test running on it */
  test?: { from: number; days: number; how: "ab" | "talk"; by: string };
}

export interface Product {
  /** [M120] how much each kind of work matters on this product: 0.5 low, 1 normal, 2 high (organizations weigh their split by it) */ focus?: {
    build?: number;
    support?: number;
    marketing?: number;
    sales?: number;
  };
  /** [M118] teams that dropped it when it froze, to pick it up again on resume */ thawTeams?: string[];
  /** day development was frozen: no engineering or design time; ops, support, sales and marketing go on */ frozen?: number;
  /** [M76] day it goes offline after a shutdown notice */
  closing?: number;
  /** [M76] day a buyer's offer arrives */
  sale?: number;
  /** [#26] the day a rival last bid for it */
  bid?: number;
  /** [#28] the day you were told it misses people on phones */
  reachWarned?: number;
  /** moving average of marketing and sales effort (working days) */
  gtmAvg?: { marketing: number; sales: number };
  /** latest press review: score 1–10 and a temporary boost to new-user arrivals */
  press?: { day: number; outlet: string; score: number; boost: number; quote: string };
  /** [#414] its launch night: what was chosen, how the audience felt and what it left. `at` is where the show is */
  night?: {
    day: number;
    at: "open" | "crash" | "close" | "done";
    venue: "club" | "theatre" | "arena";
    seats: number;
    came: number;
    cost: number;
    feature: string;
    demo: "live" | "video" | "none";
    /** settled when it starts: whether the live demo works, and whether it does after a restart */
    works: boolean;
    again: boolean;
    rival?: string;
    mood: number;
    peak: number;
    /** the audience's mood after each thing that happened */
    marks: { k: string; v: number }[];
    open?: string;
    crash?: string;
    close?: string;
    score?: number;
    signups?: number;
    /** what it adds to the people who hear of the product, fading in a month */
    boost?: number;
  };
  id: string;
  name: string;
  cat: CategoryId;
  model: Model;
  price: number;
  /** [#412] what the market pays for it, in times the price for its kind: the year, its rivals and its rating move it, a bit
   * each month. Missing in games from before prices moved */
  mkt?: number;
  /** [#413] buyers against what its price should bring, left from before buyers reacted as they do now; fades in months */
  ease?: number;
  /** [#412] customers who kept an older, lower price when it went up: how many, and what they pay */
  kept?: { n: number; price: number };
  conv: number;
  color: string;
  stack: Record<StackGroup, string | null>;
  tech: Record<StackGroup, string | null>;
  stage: "dev" | "beta" | "live";
  created: number;
  betaDay?: number;
  /** [#246] The first launch-readiness notice; also identifies the product from the feed. */
  launchReadyNotice?: string;
  launchDay?: number /** [M118] day it came with an acquisition */;
  acquired?: number;
  /** [#276] source company and deal key when the product came with an acquisition/merger */
  acqFrom?: string;
  acqDeal?: string;
  ver: [number, number, number];
  features: Feature[];
  /** [#33] the one industry it's built for (business products only); none = every industry */
  industry?: import("./data/industries").IndustryId;
  /** tasks of the feature in progress (current = the wip feature) */
  tasks: Task[] | null;
  /** a layer being moved to new technology [M66] */
  mig?: {
    g: StackGroup;
    to: string;
    start: number;
    tasks: Task[] /** [#102] resized to a rehost (2: the smaller size) */;
    resized?: number;
    /** [#175] the last day any of it moved, and the last day you were told it stalled */
    moved?: number;
    warned?: number;
  };
  /** [#175] the last day you were told nobody is building this product */
  idleWarn?: number;
  /** [#125] the old version of an installed client after a rewrite: the share of users still on it; off = the day it's switched off */
  legacy?: { from: string; start: number; share: number; off?: number };
  priorities: { features: number; bugs: number; debt: number; mig?: number /** [#101] the founder's time on running it */; ops?: number };
  autoPick: boolean;
  users: number;
  paying: number;
  mrr: number;
  revenue: number;
  bugs: number;
  latent: number;
  debt: number;
  stackQuality: number;
  rating: number;
  votes: number;
  rsum: number;
  ratingNow: number;
  uptime: number;
  outageDays: number;
  /** [M106] incidents (hours down), the availability promised (SLO/SLA; 0 = none), SLA months missed */
  incidents?: import("./reliability").Incident[];
  slo?: number;
  /** [#36] stop feature work while the error budget is spent (Google SRE Workbook policy); unset = on */
  ebPolicy?: boolean;
  /** [#36] feature releases halted by that policy since this day */
  ebHalt?: number;
  slaMiss?: number /** ops effort averaged over working days */;
  opsAvg?: number;
  /** today's go-to-market effort (person-days, skill-weighted) */
  gtm: { marketing: number; sales: number; support: number; ops: number; sre?: number; sec?: number };
  /** [#130] security effort, averaged over working days */
  secAvg?: number;
  /** [#129] reliability engineering effort, averaged over working days */
  sreAvg?: number;
  /** what the go-to-market effort does today, for display */
  fx: {
    p: number;
    conv: number;
    churn: number;
    deals: number;
    backlog: number;
    ans?: number;
    /** [M102] why users change, a month's moving average of users a month: arrivals, ceiling, and leavers by cause */
    why?: {
      gain: number;
      /** [#226] arrivals from marketing (Bass innovators), users a month */
      inn?: number;
      M: number;
      share: number;
      hype: number;
      base: number;
      support: number;
      ads: number;
      rating: number;
      rivals: number;
    };
  };
  hostBase: number;
  bugsFixed: number;
  lastNews: number;
  deals: number;
  sponsorships?: { day: number; amount: number }[];
  bonusMrr: number;
  hist: {
    d: number;
    users: number;
    mrr: number;
    rating: number;
    bugs: number;
    paying?: number;
    wait?: number;
    debt?: number;
    churn?: number;
    tickets?: number;
    mkt?: number;
    sales?: number;
  }[];
  /** [#277] acquisition changelog kept from the target product (launch, releases, pricing, incidents…) */
  changelog?: import("./dealProducts").TargetHistoryEvent[];
}

export interface Offer {
  id: string;
  key: string;
  client: string;
  ctype: string;
  big: boolean;
  kind: "gig" | "project";
  title: string;
  desc: string;
  d: number;
  need: number;
  tech: string | null;
  mix: Partial<Record<TaskKind, number>>;
  pay: number;
  res: number;
  patience: number;
  exp: number;
  dl: number;
  dep: number;
  net: number;
  rep: number;
  arr: number;
  replies: string[];
  neg: { p?: boolean; t?: boolean; d?: boolean; n?: boolean; c?: Record<string, boolean> };
  /** [M108] the sales autopilot negotiated it and it still didn't fit the rules */ skip?: boolean;
  /** payment clauses agreed: late fees written in, code kept until paid */
  cl?: Clauses;
}
export interface Contract {
  id: string;
  key: string;
  client: string;
  ctype: string;
  kind: "gig" | "project";
  title: string;
  tech: string | null;
  big?: boolean;
  pay: number;
  tasks: Task[];
  start: number;
  dl: number;
  dep: number;
  paidDep: number;
  net: number;
  rep: number;
  /** deadline extension requests made, and days granted */
  asks?: number;
  ext?: number;
  /** [#164] the day the player was told it was heading for a late delivery */
  lateWarned?: number;
  /** [#213] work done so far at the last tick, and the smoothed work per working day at a whole team's time */
  doneY?: number;
  pace?: number;
  paceN?: number;
  cl?: Clauses /** [M109] the deadline as agreed, in working days (dl = the calendar days it spans) */;
  wdl?: number /** taken by the sales autopilot [M105] */;
  auto?: boolean;
  /** [#266] outsourcing subsidiary delivering the contract (unset = parent company) */
  sub?: string;
}
export interface Client {
  /** [#116] where the client is: your country and city when you first worked for them */
  cc?: string;
  city?: string;
  name: string;
  type: string;
  big: boolean;
  gigs: number;
  paid: number;
  days: number;
  onTime: number;
  /** delivered late */
  late: number;
  /** jobs the client cancelled for being very late (not delivered; older saves counted them in late) */
  cancelled?: number;
  latePay: number;
  sat: number;
  since: number;
  last: number;
  lastOffer: number;
  asked: number;
  courted: number;
  offeredJob?: number;
  /** how readily they move deadlines, 0–1; you learn it by working with them */
  flex?: number;
  flexKnown?: boolean;
  /** invoices never paid, and whether you took them to court or an agency (they stop offering work) */
  unpaid?: number;
  sued?: boolean;
  /** [#278/#271] collection/dunning timeline for this customer, oldest first */
  dunning?: CollectionEvent[];
}
/** One collection step (or its outcome), manual or automatic, kept on the customer for the timeline. */
export interface CollectionEvent {
  id: string;
  day: number;
  invId: string;
  kind: "remind" | "letter" | "court" | "agency" | "paid" | "writeOff";
  title?: string;
  /** the person who did it (employee id), when a person did */
  by?: string;
  byName?: string;
  /** job/seat label stored in English (job titles stay English); display can translate "rule" */
  byRole?: string;
  /** true when the finance/collections policy did it without a click */
  auto?: boolean;
  /** structured outcome code, rendered with translated labels */
  result?: string;
  cost?: number;
  amount?: number;
  extra?: number;
}
export interface Receivable {
  id: string;
  client: string;
  title: string;
  amt: number;
  issued: number;
  due: number;
  pays: number;
  bad: boolean;
  note: string;
  reminded?: number;
  cl?: Clauses;
  stage?: "letter" | "court" | "agency";
  stageDay?: number;
  resolve?: number;
  win?: boolean;
  extra?: number;
  /** [#266] outsourcing subsidiary that earned this invoice */
  sub?: string;
}
export interface Clauses {
  late?: boolean;
  keep?: boolean;
}
export interface JobOffer {
  id: string;
  client: string;
  ctype: string;
  salary: number;
  expires: number;
  sideShare: number;
  lvl?: number;
  role?: string;
  intern?: boolean;
  track?: number;
  techs?: string[];
  /** [#90] a remote job, and the employer's city */ remote?: boolean;
  city?: string;
}
export interface Employment {
  client: string;
  salary: number;
  since: number;
  sideShare: number;
  raiseAt: number;
  lvl?: number;
  role?: string;
  reviews?: number;
  intern?: boolean;
  track?: number;
  accrued?: number;
  techs?: string[];
  /** [#90] a remote job (it moves with you), and the employer's city (older saves: on site, where you live) */ remote?: boolean;
  city?: string;
  /** [#95] you handed in your notice: your last day */
  leaving?: number;
}
/** One line of your CV: a job (with its roles over time) */
export interface CvJob {
  company: string;
  ctype: string;
  from: number;
  to?: number;
  why?: string;
  roles: { day: number; title: string }[];
  /** [#100] where the job was: the employer's city (or your company's headquarters), and whether you worked remotely */
  city?: string;
  remote?: boolean;
}
export interface Opening {
  /** [M122] where the employer is (default: your city) */ city?: string;
  id: string;
  company: string;
  ctype: string;
  role: string;
  lvl: number;
  salary: number;
  need: number;
  expires: number;
  remote: boolean;
  intern?: boolean;
  track?: number;
  techs?: string[];
}

export interface Tx {
  day: number;
  cat: string;
  amt: number;
  note: string;
  kind: "" | "capex" | "fin" | "recurring";
}
export interface Books {
  rev: Record<string, number>;
  exp: Record<string, number>;
  capex: number;
  fin: number;
  days: number /** capex by category (older months: missing) */;
  capexBy?: Record<string, number>;
}
export interface MonthClose {
  label: string;
  rev: number;
  cost: number;
  books: Books /** employees at month end [M100] */;
  heads?: number;
  /** month-end balances: business cash, personal savings, MRR, loans and mortgages owed */
  cash?: number;
  savings?: number;
  mrr?: number;
  debt?: number;
  day?: number;
}
export interface Loan {
  id: string;
  lid: string;
  lender: string;
  kind: string;
  P: number;
  bal: number;
  apr: number;
  term: number;
  left: number;
  grace: number;
  pmt: number;
  start: number;
  missed: number;
  /** [#366] who answers for it, as signed */
  guar?: string;
}
export interface LoanApp {
  id: string;
  lid: string;
  amt: number;
  term: number;
  day: number;
  decide: number;
  p: number;
  apr: number;
}

export interface Applicant {
  screened?: boolean;
  /** [#126] */
  sex?: "f" | "m";
  id: string;
  name: string;
  cc: string;
  sk: Sk;
  techs: string[];
  tp?: Record<string, number>;
  ask: number;
  trait: string;
  iv: boolean;
  potential?: number;
  signal?: number;
  lead?: number;
  /** hidden: their best outside option as a multiple of the ask; counter is revealed after a refusal */
  cmp?: number;
  counter?: number /** your recruiter already asked you about them */;
  flagged?: boolean;
  /** [M98] where they want to work from (hidden until interviewed) */ pref?: "onsite" | "hybrid" | "remote";
}
export interface Inbound extends Applicant {
  role: RoleId;
  intern: boolean;
  exp: number;
  arr: number;
  note: string;
  /** [M107] a former employee coming back: their exit record key, and their level now */ back?: string;
  lvl?: number;
}
export interface JobPost {
  /** [M120] the recruiter running its brief */ rec?: string /** [M119] openings left on this post (default 1): it closes when the last one is filled */;
  count?: number /** [M118] what asked for it: a plan step or market advice */;
  src?: FeedText;
  id: string;
  role: RoleId;
  lvl: number;
  sal: number;
  remote: "onsite" | "hybrid" | "remote";
  lang: string;
  chan: string;
  team: string;
  office?: string;
  posted: number;
  apps: Applicant[];
  /** handed to your recruiters: they interview and hire within it (minimum role skill, maximum monthly salary) */
  brief?: {
    minSk: number;
    maxSal: number;
    day: number;
    told?: boolean /** [M120] a manager runs it (delegated hiring), not a recruiter */;
    by?: string /** [M120] waiting for a desk or budget (told you once) */;
    held?: boolean /** work modes the recruiter may offer (default: the post's) */;
    modes?: ("onsite" | "hybrid" | "remote")[];
  };
  /** remote or hybrid posts aimed at one country's candidates */
  from?: string;
  /** a management post: Team Lead (3), Manager (4), Senior Manager (5), Director (6), Executive (7) */
  mgr?: boolean;
}

export type FeedType = "" | "good" | "bad" | "decision";
export interface FeedItem {
  titleMsg?: FeedMessage;
  textMsg?: FeedMessage;
  fromMsg?: FeedMessage;
  id: string;
  day: number;
  type: FeedType;
  title: string;
  text: string;
  choices?: { label: string; labelMsg?: FeedMessage; action: import("./actions").Action }[];
  answerIndex?: number;
  done?: boolean /** important: also an email in Mail */;
  mail?: boolean;
  from?: string;
  read?: boolean;
  expired?: boolean /** [M139] the English title, when shown in another language */;
  /** [#31] routine news in a big company: grouped in the Inbox, never pushes other news out */
  quiet?: boolean;
  en?: string /** the sender in English (folders sort by it) */;
  fromEn?: string;
}

export interface FundingRound {
  k: string;
  l: string;
  day: number;
  inv: number;
  pre: number;
  by: string;
}
export interface GameState {
  /** products sold or shut down */
  retired?: { name: string; from: number; to: number; revenue: number }[];
  /** [M79] job market: cyclical log-multiplier by country (x) and monthly history (h), with your average pay ÷ market (compa) */
  wages?: { x: Record<string, number>; h: { d: number; x: Record<string, number>; compa?: number }[] };
  /** [M70] venture funding */
  /** [M71] corporate tax: losses carried forward, profitable years so far */
  taxLoss?: number;
  profitYears?: number;
  rounds?: FundingRound[];
  cap?: { n: string; pct: number; color: string }[];
  lastPost?: number;
  pitchAfter?: number;
  termSheet?: { k: string; l: string; by: string; inv: number; pre: number; expires: number; countered: boolean };
  /** one-time save migrations already applied */
  /** the number of the save format (`CONVERSIONS` in state.ts) */
  format?: number;
  mig?: Record<string, boolean>;
  guide?: import("./guide").GuideState;
  /** [#19] the clauses new hires sign */
  jobClauses?: JobClauses;
  /** [#18] hires and moves waiting for a work permit */
  permits?: Permit[];
  /** relocations accepted but waiting for a free desk */
  relocHolds?: RelocHold[];
  /** [#280] [#279] two reviews that were never switched on (dropped in #400): what an old save may keep of them */
  relocReview?: { last?: number; hiddenUntil?: number; dismissed?: Record<string, number> };
  footprintReview?: {
    last?: number;
    afterAcq?: number;
    acquired?: string;
    acqDay?: number;
    acqOffice?: string;
    acqTarget?: string;
    hiddenUntil?: number;
    dismissed?: Record<string, number>;
  };
  /** [#264] persisted company stage transitions with from/to stage and milestones at the moment */
  stageHistory?: {
    day: number;
    from: number;
    to: number;
    heads: number;
    rev: number;
    users: number;
    mrr: number;
    countries: number;
    value: number;
    rank: number;
  }[];
  /** [#257] last month a monthly People Ops retention warning was checked (YYYY-MM) */
  peopleOpsMonth?: string;
  /** [#248] last month a monthly company pulse was sent (YYYY-MM) */
  pulseMonth?: string;
  /** [#315] last day an office-space shortage mail was sent */
  officeAdviceAt?: number;
  /** [#279/#276] permanent M&A and footprint decision history (structured events) */
  maHistory?: import("./maHistory").MaEvent[];
  /** [#278] how the Finance/Legal team chases overdue invoices automatically */
  collections?: import("./collectionsPolicy").CollectionsPolicy;
  /** [#104] decisions on your own residence and buying-permit applications */
  permitLog?: import("./permitMail").PermitLog[];
  /** [#106] the country where your bank last told you about conversion fees */
  fxNotice?: string;
  /** [#96] permits to buy a home, by country: valid until this day */
  buyPermits?: Record<string, number>;
  /** [#90] residence permits the founder holds, by country */
  residence?: Record<string, { name: string; kind: import("./data/residence").Stay; since: number }>;
  /** [#187] app version that wrote this save (older saves lack it; never overwritten by an older build) */
  app?: string;
  v: 2;
  gameId: string;
  seed: number;
  rng: RngState;
  draws: number;
  start: string; // ISO date of day 0
  day: number;
  acc: number;
  speed: number;
  sched: { days: "wk" | "six" | "all"; hours: number; ffw: boolean };
  cash: number;
  rep: number;
  /** months (0–11) when promotions are decided; [] = any time; missing = March and September */
  promoRounds?: number[];
  /** [M103] research: the technology being studied, points so far, what is done */
  research?: {
    cur?: string;
    prog: Record<string, number>;
    done: string[] /** [M121] up next, in order */;
    queue?: string[] /** [M121] pick the next one by itself when the queue is empty (default on) */;
    auto?: boolean /** [M121] share of every engineer's week on research (0, 0.1, 0.2) */;
    time?: number /** [M121] told you there was nothing left */;
    idle?: boolean;
  };
  /** [M102] competitors in each product category */
  rivals?: import("./rivals").Rival[];
  /** [#26] lawsuits brought by rivals */
  suits?: import("./founders").Suit[];
  /** [#27] the board of directors, after the first priced round */
  board?: import("./board").Board;
  /** [#29] how the story ended (you may play on); a banker's search for a buyer; the buyer's offer; the last Top 100 year */
  ended?: import("./ending").Ending;
  saleCoAt?: number;
  saleCo?: { price: number; by: string; until: number };
  top100?: number;
  /** [#412] the chief who answers for prices makes small changes without asking */
  priceAuto?: boolean;
  /** [#31] the tip to delegate holiday requests was shown */
  vacNudged?: boolean;
  /** [#30] your age when the game started (17 if missing) */
  age0?: number;
  /** [#30] partner and children */
  family?: import("./family").Family;
  /** [#80] joined Diia City on this day */
  diia?: number;
  /** [#80] Russian IT accreditation on this day */
  itAcc?: number;
  /** [#20] data breaches: day, product, records, response cost, fine, the law then */
  breaches?: { d: number; prod: string; records: number; cost: number; fine: number; law: string; days?: number }[];
  /** [M100] everyone who has left, for the retention report */
  exits?: import("./exits").ExitRec[];
  /** [#355] rounds of staff cuts, cuts announced and waiting, and the last time the CFO raised it */
  layoffs?: import("./layoffs").LayoffRound[];
  layoffNotice?: import("./layoffs").LayoffNotice;
  layoffAsk?: number;
  /** [M97] history of every office, home and rental (see prophist.ts) */
  propHist?: Record<string, import("./prophist").PropRec>;
  /** [M85] last yearly pay review */
  budget?: {
    y: number;
    lines: Record<string, number>;
    by?: string;
    day: number;
    method?: string /** [M120] every change: line ("*" = the whole budget), from → to, by whom, why */;
    log?: {
      day: number;
      k: string;
      from: number;
      to: number;
      by: string;
      why: string;
    }[] /** [M120] last month the finance lead revised it */;
    rev?: number;
  };
  /** past years: the budget you set and what was really spent, per line (monthly averages) */
  budgetHist?: { y: number; lines: Record<string, number>; actual: Record<string, number>; months: number; by?: string; method?: string }[];
  review?: { y: number; budget: number; done?: boolean; day?: number; n?: number; cost?: number };
  company: {
    name: string;
    form: "sole" | "llc" | "corp";
    founded: number /** [M141] registered in (country, city, day) and each form change */;
    cc?: string;
    city?: string;
    regDay?: number;
    hist?: { day: number; form: "sole" | "llc" | "corp" }[] /** [M145] the registration steps, done */;
    steps?: { l: string; day: number; fee: number }[];
  } | null;
  /** [M145] a registration (or change of legal form) under way */
  incorp?: import("./incorporation").Incorp;
  /** [M146] personal and business bank ids (default: the biggest local bank); bfin false = you chose, Finance leaves it */
  pbank?: string;
  bbank?: string;
  bfin?: boolean;
  /** [#366] the day your personal and business accounts moved to the bank they are at (none: from the start) */
  pbankDay?: number;
  bbankDay?: number;
  /** [M147] your outside accountant (firm kind), and the day your own paperwork ends */
  gestor?: string;
  paperUntil?: number;
  /** [#374] the strategist's old job (to give it back), and the last review you bought: who, how good, what they saw.
   * `told`: advice you haven't followed yet, and since when. `calls`: advice you followed, newest first, with the number
   * it is judged by, the range they expected 90 days later and what it was. `said`: what their last Monday mail was about. */
  strat?: {
    was?: { id: string; role: RoleId; track: "ic" | "mgr"; level: number };
    review?: { day: number; kind: string; ids: string[] };
    told?: { id: string; f: string; by: string; day: number; l: FeedText }[];
    calls?: {
      id: string;
      f: string;
      by: string;
      day: number;
      l: FeedText;
      what?: string;
      pid?: string;
      from?: number;
      lo?: number;
      hi?: number;
      end?: number;
    }[];
    said?: string;
  };
  /** [M148] Estonian e-Residency: applied, card ready to collect */
  eres?: { applied: number; ready: number; told?: boolean };
  bank: boolean;
  layout: "home" | "cowork" | "office";
  people: Person[];
  teams: Team[];
  jobs: JobPost[];
  inbound: Inbound[];
  products: Product[];
  offers: Offer[];
  contracts: Contract[];
  clients: Record<string, Client>;
  receivables: Receivable[];
  gigsDone: number;
  gigHist: {
    title: string;
    client: string;
    pay: number;
    penalty?: number;
    late: boolean;
    day: number;
    team: string;
    /** added later (older entries lack them): gig or project, client type, big client, calendar days taken, person-days, taken by the sales autopilot, technology */
    kind?: "gig" | "project";
    ctype?: string;
    big?: boolean;
    took?: number;
    pd?: number;
    auto?: boolean;
    tech?: string;
    /** [#266] outsourcing subsidiary that delivered it */
    sub?: string;
  }[];
  prospectUntil: number;
  referral: boolean;
  jobOffer: JobOffer | null;
  employment: Employment | null;
  cv: CvJob[];
  ledger: Tx[];
  books: Books;
  monthly: MonthClose[];
  retained: number;
  firstRevDay: number | null;
  assets: { cost: number; day: number; life: number }[];
  loans: Loan[];
  loanApps: LoanApp[];
  creditBan: number;
  feed: FeedItem[];
  /** effort computed by today's work allocation (not a stock) */
  today: { bizdev: number; brand: number; jobShare: number; finance: number; drawn?: number };
  /** decisions handed to managers */
  /** [M123] legal entities: where you can employ people yourself */ entities?: {
    cc: string;
    kind: "hq" | "sub";
    opened: number;
    ready: number;
  }[];
  /** [M123] EOR provider accounts: plan, and for annual plans the prepaid seats and renewal day */ eorAcc?: Record<
    string,
    { since: number; plan: "monthly" | "annual"; seats?: number; until?: number }
  >;
  delegate: {
    employment?: boolean;
    vacation: boolean;
    promotions: boolean;
    headcount: boolean;
    retention?: boolean;
    hiring?: boolean;
    probation?: boolean;
    budget?: boolean;
    payreview?: boolean;
    rebalance?: boolean;
  };
  /** company standard kit for new hires, and office perks owned */
  spares?: Record<string, number>;
  kit: { pc?: string; mon?: string; monN?: number; desk?: string; chair?: string; per?: string };
  perks: string[];
  /** the founder's personal savings (outside the company) */
  savings: number;
  /** [#120] the day you last moved into a home you own */
  movedDay?: number;
  /** [#118] your other personal accounts: bank, country, balance, statement, this month's daily flows */
  paccts?: { id: string; bank: string; cc: string; bal: number; tx: GameState["ptx"]; acc?: Record<string, number> }[];
  /** [#118] which account receives your pay, pays living costs and your home, and each let home's bills (absent: main) */
  route?: { pay?: string; living?: string; props?: Record<string, string> };
  /** movements in your personal account (latest last) */
  /** [#98] personal account movements; dd: a monthly booking of a bucket (its note is the bucket key) */
  ptx: {
    day: number;
    amt: number;
    note: string;
    dd?: 1 /** [#113] a home's line: note is the home */;
    k?: "rent" | "pcost" | "pmort" | "ptax" | "xto" | "xfrom" | "xfee";
  }[];
  /** [#98] this month's small flows, booked on the 1st; the day the statement started; rounding carried */
  /** [#406] the month's running income and costs by category, pending in the company's account until it's booked */
  cashAcc?: Record<string, number>;
  stmtAcc?: Record<string, number>;
  stmtFrom?: number;
  /** every reputation change with its reason; small daily gains are merged per month */
  repLog: { day: number; d: number; why: string }[];
  informal: { yr: number; inc: number; by: Record<string, number>; owed: number; untaxed: number };
  regDay: number | null;
  noPlana: boolean;
  /** [M120] organizations: teams grouped by duty, splitting their work automatically */ orgs?: Org[];
  /** [M120] wages late / insolvency (see insolvency.ts), and companies you closed */ insolv?: import("./insolvency").Insolv;
  pastCos?: {
    name: string;
    founded: number;
    closed: number;
    staff: number;
    products: number;
    debt: number;
    form?: string;
    /** [#169] its monthly statements, client jobs and totals, kept apart from the next company's */
    monthly?: GameState["monthly"];
    gigHist?: GameState["gigHist"];
    gigsDone?: number;
    clientWork?: { paid: number; gigs: number; onTime: number; late: number; cancelled: number };
  }[];
  /** [M120] the titles you held in your own company, for your CV */ myRoles?: { day: number; title: string }[];
  /** [M120] other cities you look at for homes (newest last) */ homeLook?: string[];
  /** [M120] company events (lunches, offsites, parties, all-hands) */ events?: import("./events").CoEvent[];
  /** [#415] the all-hands on stage now, or the last one */ meeting?: StaffMeeting;
  /** [#415] what you promised in front of everybody, oldest first */ vows?: Vow[];
  /** [M120] each closed quarter's top performers, by organization */ qStars?: Record<string, import("./allhands").QStar[]>;
  /** [M120] funding pitches: day, round, chance, whether it got a term sheet */ pitches?: {
    day: number;
    round: string;
    p: number;
    ok: boolean;
  }[];
  offices: Office[];
  hq: string;
  officeMarket: OfficeListing[];
  /** [M106] last time engineering asked for an ops hire */ opsAsked?: number;
  /** [M111] the world's software companies and your rank over time (monthly [day, rank]), best rank, days at #1 now and at best, tiers announced */
  /** the game made you remote (no office in your city), so moving next to one brings you back */
  meAutoRemote?: boolean;
  /** [M117] the C-level seat you hold yourself: exec (CEO), eng (CTO), marketing (CMO), sales, finance, people; null = chair only */
  meSeat?: string | null;
  /** [M118] market-advice actions you took: key → day (re-evaluated after ADVICE_DAYS) */
  adviceDone?: Record<string, number>;
  world?: {
    v?: number;
    firms: import("./ranking").Firm[];
    next: number;
    rankHist: [number, number][];
    best: number;
    at1: number;
    at1Best: number;
    seen: number[];
    T?: number;
    /** ranks a month and a year ago, by id */ lm?: Record<string, number>;
    ly?: Record<string, number> /** monthly [day, your revenue, #1's revenue, #1's id] */;
    top?: [number, number, number, string][] /** total months at #1 */;
    m1?: number;
    /** its own random stream, so the league never shifts the game's */ rng?: [number, number, number, number];
    /** [M112] giants' noise and fight-back */ mega?: Record<string, { f: number; fight?: number }> /** "megaId:cat" entries done */;
    entered?: string[] /** highest company stage reached */;
    stage?: number;
    /** [M114] companies for sale, and the deal market's random stream */ deals?: import("./acquisitions").Deal[];
    drng?: [number, number, number, number];
  };
  /** [M113] quarterly executive meetings and OKRs */
  exec?: import("./exec").ExecState;
  /** [M112] companies you bought: revenue, margin, staff and products count toward your size */
  subs?: import("./acquisitions").Sub[];
  /** [M105] sales autopilot rules for client work */
  autoClients?: { on: boolean; minDay: number; maxJobs: number; neg?: { price?: boolean; time?: boolean; pay?: boolean } };
  /** [#275] client work intake/capacity policy set by the VP of Sales or Client work director */
  clientPolicy?: ClientPolicy;
  /** [#298] automatic hiring preference by country: preferred countries first, avoided countries skipped */
  hiringPrefs?: { prefer?: string[]; avoid?: string[] };
  ack: Record<string, { day: number; level: "bad" | "warn" | "tip" }>;
  /** homes you let out (see property.ts) */
  props?: import("./property").Property[];
  home: {
    id: string;
    /** [#270] precomputed OpenStreetMap building id */
    osmId?: string;
    own: boolean;
    value: number;
    since: number;
    loan: { bal: number; rate: number; pay: number; left: number; months: number /** [#111] the lending bank */; bank?: string } | null;
    /** [M77] from a listing: city, neighbourhood, size, condition, price factor f and rent factor fr against the standard home */
    city?: string;
    area?: string;
    m2?: number;
    rooms?: number;
    baths?: number;
    cond?: number;
    f?: number;
    fr?: number;
    idio?: number;
    cyc0?: number;
  };
  /** [parents] the city your parents live in (where the game started): moving back to them takes you there */
  hometown?: string;
  homeMarket?: import("./homes").HomeListing[];
  /** [M134] stock markets, your listed shares, index funds you own and where you'd list */
  mkt?: import("./market").MarketState;
  stock?: import("./market").StockState;
  port?: Record<string, { units: number; cost: number }>;
  ipoEx?: import("./market").ExId;
  /** [M132] past the overdraft limit: when it started, the step (0 refused, 1 collection, 2 insolvency) and the court's payment plan */
  pdebt?: {
    since: number;
    step: number;
    /** [#194] neg: first day below zero during the plan; missed: instalments not paid in full */
    plan?: { left: number; monthly: number; months: number; neg?: number; missed?: number };
  };
  /** [M129] overdraft interest paid so far */
  odInt?: number;
  /** [M125] searches you gave to estate agents */
  briefs?: import("./agents").Brief[];
  car: { id: string; price: number; day: number } | null;
  jobBoard: Opening[];
  applications: { id: string; opening: Opening; decide: number }[];
  hist: { cash: number[]; mrr: number[]; users: number[]; savings: number[] };
  nextId: number;
}

/** [#18] A work permit being processed: a hire who joins when it's granted, or an employee's move. */
export interface Permit {
  /* [#104] decisions on your own applications are kept in GameState.permitLog */
  id: string;
  kind: "hire" | "move" | "stay" | "prop";
  name: string;
  cc: string;
  dest: string;
  route: string;
  routeName: string;
  start: number;
  ready: number;
  refuse: number;
  fee: number;
  /** a hire: everything needed to take them on when the permit comes */ hire?: import("./hiring").PendingHire;
  /** a move: who, to which office, at what pay */ pid?: string;
  office?: string;
  salary?: number;
  /** [#90] a founder's residence permit: what it allows */ stay?: import("./data/residence").Stay;
}
/** A relocation accepted but on hold because its office has no free desk yet. */
export interface RelocHold {
  id: string;
  pid: string;
  office: string;
  salary: number;
  since: number;
  until: number;
  permit: boolean;
  feedId?: string;
}
/** [#19] Employment contract clauses: non-compete months (0 = none), IP assignment, confidentiality. */
export interface JobClauses {
  nc: number;
  ip: boolean;
  conf: boolean;
}

/** [#275] Client work intake and capacity policy. Optional fields keep old saves loading; legacy autoClients minDay /
 * maxJobs / neg are the fallback until a policy is saved. */
export interface ClientPolicy {
  maxJobs?: number;
  maxShare?: number;
  minDay?: number;
  minDays?: number;
  maxDays?: number;
  risk?: "strict" | "balanced" | "bold";
  neg?: { price?: boolean; time?: boolean; pay?: boolean };
  teams?: string[];
  spread?: "even" | "fill";
  setBy?: string;
  setByName?: string;
  setByRole?: string;
  setDay?: number;
}

/** [#415] The quarterly all-hands held live. `at` is where it is; `mood` and `peak`, how much the staff trust you. */
export interface StaffMeeting {
  day: number;
  q: string;
  event: string /** the company event it counts as */;
  at: "story" | "pick" | "answer" | "close" | "done";
  asks: "open" | "paper" | "none";
  medals: "top" | "quiet" | "none";
  food: number;
  n: number;
  cost: number;
  news?: StaffNews /** the news you'd rather not tell */;
  caught: boolean /** whether somebody brings up what you leave out, settled as you walk in */;
  winners: StaffWinner[];
  hands: StaffHand[];
  now?: number /** whose question you're answering */;
  asked: number;
  mood: number;
  peak: number;
  marks: StaffMark[];
  flat?: boolean /** nobody is choosing any more */;
  story?: string;
  close?: string;
  note?: string /** what most of the notes ask for */;
  vows: number /** promises made */;
  score?: number;
  lift?: number;
}
export interface StaffMark {
  k: string;
  v: number;
}
export interface StaffNews {
  k: "cuts" | "loss" | "quits" | "sales";
  v: number;
}
export interface StaffWinner {
  id: string;
  name: string;
  role: string;
}
/** Someone with a question. */
export interface StaffHand {
  id: string;
  name: string;
  role: string;
  k: "broken" | "cuts" | "quits" | "loss" | "pay" | "tired" | "step" | "plan" | "next";
  v: number;
  vow?: string /** the broken promise it's about */;
  said?: string /** how you answered */;
}
/** A promise made in front of everybody: to one person, or to all. */
export interface Vow {
  id: string;
  day: number;
  due: number;
  k: string;
  who?: string;
  name?: string;
  v: number /** what it's measured against: a salary, a level, people, sales */;
  kept?: boolean;
  end?: number;
  said?: boolean /** somebody has already asked about it */;
}
