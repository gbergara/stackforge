import { recommended } from "./planning";
import { sunsetLegacy } from "./oldVersion";
import { ensureCompliance } from "./industry";
import type { IndustryId } from "./data/industries";
import { nameOffice, officeName } from "./offices";
import { familyAct } from "./family";
import { minorBlock } from "./age";
import { hqCountry } from "./ledger";
import { accreditIT, joinDiia } from "./war";
import { endGame, exploreSale } from "./ending";
import { answerSuit } from "./founders";
import { ipClaim, setClauses, updateClauses } from "./clauses";
import { teamMsg } from "./teamNames";
import { feedMsg } from "../i18n/messages";
import { tr } from "../i18n/core";
import { sellMyShares, buyback, offering, setDividend, investIndex, exById, type ExId } from "./market";
import { buyUsed, equipmentPath, noComputer } from "./gear";
import { placeBrief, cancelBrief, agentDeal } from "./agents";
import { priceOf, rentOf } from "./life";
import { openEntity, closeEntity, eorPlan, setEng, setCman, renewFreelance } from "./employment";
import { lookHomes } from "./homes";
import { isCLevel } from "./exec";
import { eventBlock, holdEvent } from "./events";
import { setLetGoHook, leaverShock, dropRefs } from "./people";
import { delegateBriefs } from "./hiring";
import { newOrg, orgTeam, applyOrg, autoOrgs } from "./orgs";
import { advicePlay } from "./advice";
import { announceLayoff, cancelLayoff } from "./layoffs";
import { buyCompany, mergeSub, trimSub, dueDiligence, sellSub } from "./acquisitions";
import { spinOutSub, moveTeamIntoSub, dissolveOutsourcingSub, returnTeamToParent, setOutsourcing, setOutsourcingAuto } from "./outsourcing";
import { declineRequest, endAgreement, setSeat, signRequest } from "./staffing";
import type { Stance } from "./placements";
import { execPick, execMeet, ceoOf, ceoRuns, setFocus, setCeoAct, runStep, founderTitle, replan, markStep, closeStaleJobs } from "./exec";
import { salesNegotiate } from "./contracts";
import { askBack } from "./boomerang";
import { markReplaced } from "./exits";
import { dayRate } from "./data/gigs";
import { priceLevel } from "./data/offices";
import { TOP_IC, TOP_MGR } from "./data/people";
import { setResearch, setRd, rdQueue, rdSettings } from "./research";
import { departureNews, recordExit } from "./exits";
import { deptCap } from "./hr";
import { actionInvalidReason, decisionInvalidReason, expireDecisions } from "./core";
import { isBackOffice, rememberJobShare } from "./work";
import { moveEveryone } from "./relocation";
import { relocReviewAction } from "./relocationReview";
import { footprintBefore, footprintStatus, footprintReview, footprintReviewAction, recordFootprintOutcome } from "./footprintReview";
import { setCollectionsPolicy } from "./collectionsPolicy";
import type { CollectionsPolicy } from "./collectionsPolicy";
import { agentSearch, browseListings, deskNeed, officeCap, desksUsed } from "./offices";
import { setBudget, setBudgetLine } from "./budget";
import { endSublet, letOffice, listForRent } from "./offices";
import { answerPoach } from "./poach";
import { applyPayReview, applyRaises, giveRaise } from "./payreview";
import { companyClosure } from "./vacation";
import { relocate, resolveRelocHold } from "./relocation";
import { cityById } from "./data/offices";
import { TECH } from "./data/tech";
import { acceptSale, sellProduct, shutDown } from "./sunset";
// Commands: the only way the UI changes the game. Each returns a message for a toast ("" = silent).
import {
  splitTeam,
  releaseFrozen,
  thawFrozen,
  addAlloc,
  DUTIES,
  dutiesFromName,
  MAX_PRODUCTS_PER_TEAM,
  maxProducts,
  setTeamDuties,
  setTeamFocus,
  workloadShares,
} from "./work";
import type { Allocation, GameState, JobPost, Product, RoleId, Duty } from "./types";
import { CATS, type CategoryId, type Model } from "./data/categories";
import { startIncorp, cancelIncorp } from "./incorporation";
import { pickBank } from "./banks";
import { applyEres } from "./eresidency";
import { pickGestor } from "./gestoria";
import { dateStr, feed, fmt$, person, rng, uid, year } from "./core";
import { spend, financing } from "./ledger";
import { chase, askClause } from "./collections";
import { pitch, termSheet } from "./funding";
import { startMigration, cancelMigration } from "./migration";
import {
  remindInvoice,
  acceptJob,
  counterJob,
  courtClient,
  negotiate,
  prospect,
  quitJob,
  takeOffer,
  setClientPolicy,
  type ClientPolicy,
} from "./contracts";
import { applyLoan, repayLoan } from "./finance";
import {
  makeOfferTo,
  postJob,
  hireBlock,
  interviewInbound,
  interviewRead,
  hireInbound,
  keepIntern,
  internAcceptsOffer,
  jobMarket,
} from "./hiring";
import { roleOf } from "./data/people";
import { canPay, createProduct, launch, maxPrice, startFeature } from "./products";
import { clamp } from "./models";
import {
  logCareer,
  onProbation,
  promote,
  severanceOf,
  moveToManagement,
  refusePromo,
  retain,
  depart,
  setMentor,
  train,
  localMarket,
  setFounderSeat,
} from "./people";
import { probationStats, recordReview, delegatedAsks } from "./leadership";
import { approveHeadcount, createTeamFor, teamForRole, newDutyTeam, ensureWorksOn, closeDuplicateJobs, teamAsks } from "./leadership";
import { answerVacation, founderVacation } from "./vacation";
import { buyGear, buyPerk, manageSpare } from "./gear";
import { applyJob, askPromotion } from "./career";
import { applyResidence } from "./residence";
import { leaveNow, resign, withdrawNotice } from "./jobContract";
import { pushPtx, stmtBegin, stmtEnd } from "./statement";
import { applyBuyPermit } from "./buyRules";
import { moveHome, buyCar, sellCar, payOffMortgage, moveIntoProp } from "./life";
import {
  setDesks,
  leaseOffice,
  buyOffice,
  leaveOffice,
  renovate,
  sublet,
  assignOffice,
  makeListing,
  hq,
  syncLayout,
  setWorkMode,
  payOfficeLoan,
} from "./offices";
import { askExtension } from "./extensions";
import { personal } from "./life";
import { buyToLet, sellLet, letProp, stopLetting, payPropLoan, endLeaseEarly } from "./property";
import { closeAcct, openAcct, setRoute, transfer } from "./accounts";
import { adoptAdvisorGoal } from "./advisor";
import { appointCso, buyReview, returnCso } from "./strategist";
import { COLORS } from "./products";

export type Action =
  | { t: "noop" }
  | { t: "suit"; id: string; a: "settle" | "fight" }
  | { t: "exploreSale" }
  | { t: "endGame"; k: import("./ending").EndingKind }
  | { t: "joinDiia" }
  | { t: "accreditIT" }
  | { t: "family"; a: import("./family").FamilyAct }
  | { t: "holdEvent"; k: import("./events").EventKind; team?: string }
  | { t: "postAsks"; team?: string; role?: RoleId }
  | { t: "execPick"; ids: string[] }
  | { t: "execMeet" }
  | { t: "execFocus"; focus: import("./exec").Strategy["focus"] }
  | { t: "execDelegate"; v: boolean }
  | { t: "okrStep"; okr: string; step: string }
  | { t: "dropPerk"; id: string }
  | { t: "mySeat"; d: string | null }
  | { t: "execReplan" }
  | { t: "advisorAdopt" }
  /** [#374] pay a consultant for one look at the company; promote a leader to CSO; give them their old job back */
  | { t: "buyReview"; kind: string }
  | { t: "appointCso"; id: string }
  | { t: "returnCso" }
  | { t: "closeDupJobs" }
  | { t: "closeStaleJobs" }
  | { t: "closeJobs"; ids: string[] }
  | { t: "splitTeam"; id: string }
  | { t: "newOrg"; duty: Duty }
  | { t: "orgTeam"; org: string; team: string; on: boolean }
  | { t: "orgScope"; org: string; scope: "all" | string[] }
  | { t: "orgDirector"; org: string; who?: string }
  | { t: "orgBalance"; org: string }
  | { t: "autoOrgs" }
  | { t: "deleteOrg"; org: string }
  | { t: "prodFocus"; id: string; duty: "build" | "support" | "marketing" | "sales"; v: number }
  | { t: "newDutyTeam"; name: string; duties: Duty[]; pid?: string }
  | { t: "advicePlay"; key: string; act: Action }
  | { t: "okrMark"; okr: string; step: string; v: boolean }
  | { t: "mergeSub"; id: string }
  | { t: "trimSub"; id: string; n: number }
  | { t: "spinOut"; team: string; name: string; place?: string }
  | { t: "moveTeamToSub"; team: string; sub: string }
  | { t: "armSet"; id: string; name?: string; color?: string; md?: string; stance?: Stance }
  | { t: "armSign"; id: string; req: string; people?: string[] }
  | { t: "armDecline"; id: string; req: string }
  | { t: "armSeat"; id: string; deal: string; person: string; on: boolean }
  | { t: "armEnd"; id: string; deal: string }
  | { t: "dissolveSub"; id: string }
  | { t: "returnTeam"; team: string }
  | { t: "outSubAuto"; id: string; v: boolean }
  | { t: "keepAcquired"; id: string }
  | { t: "buyCompany"; id: string; merge?: boolean }
  | { t: "dueDiligence"; id: string }
  | { t: "sellSub"; id: string }
  | { t: "layoff"; ids: string[]; care?: boolean }
  | { t: "layoffCancel" }
  | { t: "dismissExit"; id: string }
  | { t: "slo"; id: string; v: number }
  | { t: "ebPolicy"; id: string; on: boolean }
  | { t: "askBack"; id: string }
  | { t: "salesNegotiate"; id: string; team?: string }
  | {
      t: "autoClients";
      v: Partial<{ on: boolean; minDay: number; maxJobs: number; neg: { price?: boolean; time?: boolean; pay?: boolean } }>;
    }
  | { t: "clientPolicy"; v: Partial<ClientPolicy> }
  | { t: "leaseOffice"; id: string; desks?: number }
  | { t: "buyOffice"; id: string; down?: number; years?: number }
  | { t: "leaveOffice"; id: string }
  | { t: "renovate"; id: string; k: "light" | "full" }
  | { t: "sublet"; office: string; who: string; desks: number; rent: number; months: number; kind?: string; flex?: boolean }
  | { t: "assignOffice"; person: string; office: string }
  | { t: "makeHQ"; id: string }
  | { t: "endSublet"; id: string }
  | { t: "setDesks"; id: string; n: number }
  | { t: "askExtension"; id: string; days: number }
  | { t: "guide"; op: "hide" | "resume" | "reset" }
  | { t: "guide"; op: "skip"; goal: import("./guide").Goal }
  | { t: "speed"; v: number }
  | { t: "sched"; days?: GameState["sched"]["days"]; hours?: number; ffw?: boolean }
  | { t: "register"; name: string; form: "sole" | "llc" | "corp"; cc?: string }
  | { t: "applyEres" }
  | { t: "cancelRegister" }
  | { t: "pickBank"; who: "me" | "biz"; id: string }
  | { t: "bankAuto" }
  | { t: "pickGestor"; id: string }
  | { t: "bank" }
  | { t: "cowork" }
  | { t: "office" }
  | { t: "takeOffer"; id: string; team: string; share: number }
  | { t: "negotiate"; id: string; kind: "p10" | "p25" | "t" | "dep" | "net" }
  | { t: "prospect" }
  | { t: "court"; name: string }
  | { t: "acceptJob" }
  | { t: "counterJob" }
  | { t: "declineJob" }
  | { t: "quitJob" }
  | { t: "resign" }
  | { t: "withdrawNotice" }
  | { t: "leaveNow" }
  | { t: "sideShare"; v: number }
  | {
      t: "newProduct";
      name: string;
      cat: CategoryId;
      model: Model;
      stack: Product["stack"];
      features: string[];
      team: string;
      industry?: IndustryId;
    }
  | { t: "industry"; id: string; industry: IndustryId | "" }
  | { t: "launch"; id: string }
  | { t: "priorities"; id: string; features?: number; bugs?: number; debt?: number; mig?: number; ops?: number }
  | { t: "pickFeature"; id: string; feature: string }
  | { t: "autoPick"; id: string; v: boolean }
  | { t: "price"; id: string; price: number }
  | { t: "setClauses"; nc: number; ip: boolean; conf: boolean }
  | { t: "updateClauses"; id?: string }
  | { t: "ipClaim"; name: string; amt: number; fight: boolean }
  | { t: "nameOffice"; id: string; name: string }
  | { t: "newTeam"; name: string }
  | { t: "renameTeam"; id: string; name: string }
  | { t: "deleteTeam"; id: string }
  | { t: "moveMember"; person: string; team: string }
  | { t: "teamJobShare"; team: string; v: number }
  | { t: "setAlloc"; team: string; alloc: Allocation[] }
  | { t: "readMail"; id: string; all?: boolean }
  | { t: "founderLead"; v: boolean }
  | { t: "promoRounds"; months: number[] }
  | { t: "briefJob"; id: string; minSk?: number; maxSal?: number; modes?: ("onsite" | "hybrid" | "remote")[]; office?: string }
  | { t: "moveEveryone"; from: string; to: string }
  | { t: "agentSearch"; cc: string; city?: string; kind?: "office" | "cowork" }
  | {
      t: "homeBrief" | "officeBrief";
      ag: string;
      deal: "buy" | "rent";
      cc: string;
      city?: string;
      max?: number;
      minSize?: number;
      minCond?: number;
      w: { price: number; morale: number; cond: number; size: number };
    }
  | { t: "cancelBrief"; id: string }
  | { t: "setBudget"; lines: Record<string, number>; by?: string }
  | { t: "budgetLine"; k: string; v: number }
  | {
      t: "postJob";
      count?: number;
      replaces?: string;
      role: RoleId;
      lvl: number;
      sal: number;
      remote: JobPost["remote"];
      lang: string;
      chan: string;
      team: string;
      from?: string;
      mgr?: boolean;
      office?: string;
      brief?: { minSk: number; maxSal: number; modes?: ("onsite" | "hybrid" | "remote")[] };
    }
  | { t: "research"; id?: string }
  | { t: "setRd"; id: string; on: boolean }
  | { t: "rdQueue"; id: string; op: "add" | "top" | "remove" }
  | { t: "rdSettings"; auto?: boolean; time?: number }
  | { t: "interview"; job: string; app: string }
  | {
      t: "hire";
      job: string;
      app: string;
      salary?: number;
      mode?: "onsite" | "hybrid" | "remote";
      eng?: "employee" | "contractor" | "freelance" | "eor";
      provider?: string;
    }
  | { t: "buyUsed"; id: string; who?: string }
  | { t: "openEntity"; cc: string }
  | { t: "closeEntity"; cc: string }
  | { t: "eorPlan"; id: string; plan: "monthly" | "annual" | "close" }
  | { t: "setEng"; id: string; eng: "employee" | "contractor" | "freelance" | "eor"; provider?: string }
  | { t: "setCman"; id: string; provider?: string }
  | { t: "renewFreelance"; id: string }
  | { t: "pass"; job: string; app: string }
  | { t: "closeJob"; id: string }
  | { t: "letGo"; id: string }
  | { t: "sellProduct"; id: string }
  | { t: "shutDown"; id: string }
  | { t: "freeze"; id: string; on: boolean }
  | { t: "acceptSale"; id: string; price: number }
  | { t: "workMode"; id: string; mode: "onsite" | "hybrid" | "remote" }
  | { t: "mentor"; id: string; mentor: string }
  | { t: "train"; id: string; kind: "books" | "course" | "conf"; sk: number; tech?: string }
  | { t: "promote"; id: string; track?: "ic" | "mgr"; salary?: number }
  | { t: "raise"; id: string; pct: number }
  | { t: "applyLoan"; lid: string; amt: number; term: number }
  | { t: "repayLoan"; id: string }
  | { t: "interviewInbound"; id: string }
  | { t: "hiringPref"; cc: string; pref: "prefer" | "avoid" | "" }
  | {
      t: "hireInbound";
      id: string;
      team: string;
      salary?: number;
      mode?: "onsite" | "hybrid" | "remote";
      eng?: "employee" | "contractor" | "freelance" | "eor";
      provider?: string;
    }
  | { t: "dismissInbound"; id: string }
  | { t: "keepIntern"; id: string; salary: number }
  | { t: "vacation"; id: string; choice: "ok" | "move" | "no" }
  | { t: "myVacation"; days: number }
  | { t: "closure"; from: number; days: number }
  | { t: "teamKeep"; team: string; keep: number }
  | { t: "poach"; id: string; sal: number }
  | { t: "payReview"; budget: number }
  | { t: "listForRent"; id: string; ask: number }
  | { t: "letOffice"; id: string; who: string; rent: number; years: number; kind?: string }
  | { t: "applyRaises"; rows: { id: string; pct: number }[]; budget: number }
  | {
      t: "delegate";
      key:
        | "vacation"
        | "promotions"
        | "headcount"
        | "retention"
        | "hiring"
        | "probation"
        | "budget"
        | "payreview"
        | "rebalance"
        | "employment";
      v: boolean;
    }
  | { t: "assignSpare"; id: string; who: string }
  | { t: "sellSpare"; id: string }
  | { t: "buyGear"; who: string; id: string; n?: number }
  | { t: "setKit"; cat: "pc" | "mon" | "desk" | "chair" | "per"; id: string; n?: number }
  | { t: "buyPerk"; id: string }
  | { t: "sellShares"; pct: number }
  | { t: "buyback"; amt: number }
  | { t: "offering"; amt: number }
  | { t: "dividend"; v: number }
  | { t: "investIndex"; ex: string; amt: number }
  | { t: "ipoEx"; ex: string }
  | { t: "mySalary"; v: number }
  | { t: "invest"; amt: number }
  | { t: "withdraw"; amt: number }
  | { t: "remindInvoice"; id: string }
  | { t: "collectionsPolicy"; v: Partial<CollectionsPolicy> }
  | { t: "teamMobileOnly"; team: string; on: boolean }
  | { t: "teamMode"; team: string; manual: boolean }
  | { t: "teamDuties"; team: string; duties: Duty[]; scope?: "all" | "chosen" }
  | { t: "teamFocus"; team: string; clients: boolean }
  | { t: "relocate"; id: string; office: string; salary: number }
  | { t: "relocHold"; id: string; op: "office" | "wait" | "cancel"; office?: string }
  | { t: "relocReview"; op: "skip" | "dismiss"; id?: string; office?: string }
  | { t: "footprintReview"; op: "skip" | "dismiss" | "apply"; key?: string }
  | { t: "pitch" }
  | { t: "termSheet"; a: "accept" | "counter" | "walk" }
  | { t: "migrate"; id: string; g: import("./data/tech").StackGroup; to: string }
  | { t: "cancelMigration"; id: string }
  | { t: "sunsetLegacy"; id: string }
  | { t: "chase"; id: string; stage: "letter" | "court" | "agency" }
  | { t: "clause"; id: string; kind: "late" | "keep" | "settle" }
  | { t: "buyToLet"; type: string; years?: number; down?: number; lid?: string; use?: "let" | "empty" }
  | { t: "letProp"; id: string }
  | { t: "stopLetting"; id: string }
  | { t: "payPropLoan"; id: string; amt?: number; mode?: "pay" | "term" }
  | { t: "endLeaseEarly"; id: string }
  | { t: "openAcct"; bank: string; cc?: string }
  | { t: "closeAcct"; id: string }
  | { t: "transfer"; from: string; to: string; amt: number }
  | { t: "setRoute"; what: string; id: string }
  | { t: "moveIntoProp"; id: string }
  | { t: "sellLet"; id: string }
  | { t: "applyJob"; id: string }
  | { t: "askPromotion" }
  | { t: "assignContract"; id: string; team: string; share: number }
  | { t: "ack"; key: string; level: "bad" | "warn" | "tip" }
  | { t: "lookHomes"; city: string }
  | { t: "browseListings"; cc: string; city?: string; kind?: "office" | "cowork" }
  | { t: "myName"; v: string }
  | { t: "applyResidence"; cc: string; route: string }
  | { t: "applyBuyPermit"; cc: string }
  | { t: "moveHome"; id: string; buy: boolean; years?: number; down?: number; keep?: boolean; lid?: string; empty?: boolean }
  | { t: "payOfficeLoan"; office: string; amt?: number; mode?: "pay" | "term" }
  | { t: "payMortgage"; amt?: number; mode?: "pay" | "term" }
  | { t: "buyCar"; id: string }
  | { t: "sellCar" }
  | { t: "toManagement"; id: string }
  | { t: "refusePromo"; id: string }
  | { t: "retain"; id: string; pct: number }
  | { t: "acceptResignation"; id: string }
  | { t: "replaceNotice"; id: string; team?: string }
  | { t: "approveHeadcount"; role: RoleId; team: string; lvl: number }
  | { t: "createTeamFor"; name: string; people: string[]; from: string; duty?: Duty }
  | { t: "resolve"; feed: string; choice: number };

/** Actions that already work on your personal account. */
const PERSONAL = new Set<Action["t"]>([
  "guide",
  "applyEres",
  "pickBank",
  "investIndex",
  "sellShares",
  "homeBrief",
  "cancelBrief",
  "lookHomes",
  "buyToLet",
  "sellLet",
  "letProp",
  "stopLetting",
  "payPropLoan",
  "endLeaseEarly",
  "openAcct",
  "closeAcct",
  "transfer",
  "setRoute",
  "moveIntoProp",
  "moveHome",
  "applyResidence",
  "applyBuyPermit",
  "payMortgage",
  "buyCar",
  "sellCar",
  "invest",
  "withdraw",
  "mySalary",
  // [#385] these only run another action, which borrows from your account itself
  "resolve",
  "advicePlay",
]);
setCeoAct((s, a) => act(s, a));
setLetGoHook((s, id) => act(s, { t: "letGo", id } as never) || "");
export function act(s: GameState, a: Action): string {
  // before you register, work costs are paid from your own account: lend it to the action, then fold back
  stmtBegin(s);
  try {
    return act0(s, a);
  } finally {
    stmtEnd(s, ACT_LABEL[a.t] ?? "Other movements"); // [#98] whatever it changed in your account, on your statement
  }
}
/** what an action's movement is called on your statement, when it doesn't book its own line */
const ACT_LABEL: Partial<Record<Action["t"], string>> = {
  train: "Training",
  moveHome: "Moving home",
  moveIntoProp: "Moving home",
  buyCar: "Car purchase",
  sellCar: "Car sale",
  payMortgage: "Mortgage payment",
  buyToLet: "Property purchase",
  sellLet: "Property sale",
  payPropLoan: "Property loan payment",
  endLeaseEarly: "Paid a tenant to leave",
  invest: "Transfer to your company",
  withdraw: "Transfer from your company",
};
function act0(s: GameState, a: Action): string {
  if (s.company || PERSONAL.has(a.t)) return run(s, a);
  // Founder training charges savings directly. Staff training goes through the work budget.
  if (a.t === "train" && person(s, a.id)?.founder) return run(s, a);
  const before = s.savings,
    n = s.ledger.length;
  s.cash += s.savings;
  s.savings = 0;
  try {
    return run(s, a);
  } finally {
    s.savings += s.cash;
    s.cash = 0;
    // show work purchases in your personal account's movements
    const d = Math.round(s.savings - before),
      last = s.ledger[s.ledger.length - 1];
    if (d && s.ledger.length > n && !(s.ptx.length && s.ptx[s.ptx.length - 1].day === s.day && s.ptx[s.ptx.length - 1].amt === d)) {
      pushPtx(s, { day: s.day, amt: d, note: last.note || last.cat.split("|")[1] });
    }
  }
}
function run(s: GameState, a: Action): string {
  // back-office teams (finance, people) don't build products or client work
  if (a.t === "takeOffer" || a.t === "newProduct" || a.t === "assignContract" || (a.t === "setAlloc" && a.alloc.length)) {
    const tm = s.teams.find((x) => x.id === a.team);
    if (tm && isBackOffice(tm)) return tr("{{name}} is a back-office team. Give this work to a product or client team.", { name: tm.name });
  }
  switch (a.t) {
    case "guide": {
      const guide = (s.guide ??= {});
      if (a.op === "skip") {
        const skipped = (guide.skipped ??= []);
        if (!skipped.includes(a.goal)) skipped.push(a.goal);
      } else if (a.op === "reset") guide.skipped = [];
      else guide.hidden = a.op === "hide";
      return "";
    }
    case "noop":
      return "";
    case "execPick":
      return execPick(s, a.ids);
    case "execFocus":
      return setFocus(s, a.focus);
    case "execMeet":
      return execMeet(s);
    case "okrStep":
      return runStep(s, a.okr, a.step);
    case "execReplan":
      return replan(s);
    case "advisorAdopt":
      return adoptAdvisorGoal(s);
    case "buyReview":
      return buyReview(s, a.kind);
    case "appointCso":
      return appointCso(s, a.id);
    case "returnCso":
      return returnCso(s);
    case "closeDupJobs":
      return closeDuplicateJobs(s);
    case "closeStaleJobs":
      return closeStaleJobs(s);
    case "closeJobs": {
      const ids = new Set(a.ids);
      const n = s.jobs.filter((j) => ids.has(j.id)).length;
      s.jobs = s.jobs.filter((j) => !ids.has(j.id));
      return n ? tr("Closed {{n}} open post{{v1}}.", { n, v1: n === 1 ? "" : "s" }) : "";
    }
    case "newOrg":
      return newOrg(s, a.duty);
    case "orgTeam":
      return orgTeam(s, a.org, a.team, a.on);
    case "orgScope": {
      const o = s.orgs?.find((x) => x.id === a.org);
      if (o) {
        o.scope = a.scope;
        applyOrg(s, o);
      }
      return "";
    }
    case "orgDirector": {
      const o = s.orgs?.find((x) => x.id === a.org);
      if (o) o.director = a.who || undefined;
      return "";
    }
    case "orgBalance": {
      const o = s.orgs?.find((x) => x.id === a.org);
      return o ? (applyOrg(s, o), "") : "";
    }
    case "autoOrgs":
      return autoOrgs(s);
    case "deleteOrg":
      s.orgs = (s.orgs ?? []).filter((x) => x.id !== a.org);
      return "";
    case "prodFocus": {
      const p = s.products.find((x) => x.id === a.id);
      if (!p) return "";
      p.focus = { ...(p.focus ?? {}), [a.duty]: a.v };
      for (const o of s.orgs ?? []) applyOrg(s, o);
      return "";
    }
    case "splitTeam":
      return splitTeam(s, a.id);
    case "newDutyTeam":
      return newDutyTeam(s, a.name, a.duties, a.pid);
    case "advicePlay":
      return advicePlay(s, a.key, () => act(s, a.act));
    case "okrMark":
      return markStep(s, a.okr, a.step, a.v);
    case "mergeSub":
      return mergeSub(s, a.id);
    case "trimSub": // [#81]
      return trimSub(s, a.id, a.n);
    case "spinOut": // [#266]
      return spinOutSub(s, a.team, a.name, a.place);
    case "moveTeamToSub":
      return moveTeamIntoSub(s, a.team, a.sub);
    case "armSet":
      return setOutsourcing(s, a.id, a);
    case "armSign":
      return signRequest(s, a.id, a.req, a.people);
    case "armDecline":
      return declineRequest(s, a.id, a.req);
    case "armSeat":
      return setSeat(s, a.id, a.deal, a.person, a.on);
    case "armEnd":
      return endAgreement(s, a.id, a.deal);
    case "dissolveSub":
      return dissolveOutsourcingSub(s, a.id);
    case "returnTeam":
      return returnTeamToParent(s, a.team);
    case "outSubAuto":
      return setOutsourcingAuto(s, a.id, a.v);
    case "keepAcquired": {
      const p = person(s, a.id);
      if (p) p.acqKept = true;
      return "";
    }
    case "mySeat": {
      if (a.d === "cso") return tr("A strategic advisor has to be someone else: nobody sees their own blind spots.");
      if (a.d === "exec" && ceoOf(s)) return tr("You've hired a CEO: you can't hold that seat too.");
      s.meSeat = a.d;
      setFounderSeat(founderTitle(s));
      return "";
    }
    case "dropPerk": {
      if (!s.perks.includes(a.id)) return "";
      s.perks = s.perks.filter((x) => x !== a.id);
      for (const p of s.people) p.morale = Math.max(0, p.morale - 2);
      return tr("Perk dropped.");
    }
    case "execDelegate": {
      if (!s.exec) return tr("No executive team yet.");
      s.exec.delegate = a.v;
      if (a.v && !s.exec.held && s.exec.props.length && ceoOf(s)) ceoRuns(s, recommended(s, s.exec.props));
      return "";
    }
    case "buyCompany":
      return buyCompany(s, a.id, a.merge);
    case "dueDiligence":
      return dueDiligence(s, a.id);
    case "layoff": // [#355]
      return announceLayoff(s, a.ids, a.care);
    case "layoffCancel":
      return cancelLayoff(s);
    case "sellSub":
      return sellSub(s, a.id);
    case "leaseOffice":
    case "buyOffice": {
      // [M125] the agent's fee when you close
      const l = s.officeMarket.find((x) => x.id === a.id),
        r = a.t === "leaseOffice" ? leaseOffice(s, a.id, a.desks) : buyOffice(s, a.id, a.down, a.years);
      if (l && !s.officeMarket.includes(l))
        return (
          r +
          agentDeal(
            s,
            "office",
            l,
            a.t === "buyOffice" ? "buy" : "rent",
            a.t === "buyOffice" ? l.price : l.kind === "cowork" ? l.rent * (a.desks ?? l.desks) : l.rent,
          )
        );
      return r;
    }
    case "leaveOffice":
      return leaveOffice(s, a.id);
    case "setDesks":
      return setDesks(s, a.id, a.n);
    case "askExtension":
      return askExtension(s, a.id, a.days);
    case "renovate":
      return renovate(s, a.id, a.k);
    case "sublet":
      return sublet(s, a.office, a.who, a.desks, a.rent, a.months, a.kind, a.flex);
    case "assignOffice": {
      const p = person(s, a.person),
        was = p?.office,
        r = assignOffice(s, a.person, a.office),
        o = s.offices.find((x) => x.id === a.office);
      if (p && o && p.office === o.id && was !== o.id) logCareer(s, p, "office", `Moved to ${officeName(o)}, ${cityById(o.city).l}`);
      return r;
    }
    case "makeHQ": {
      const o = s.offices.find((x) => x.id === a.id);
      if (!o) return "";
      if (o.sublet?.whole) return tr("{{name}} is let to {{who}}.", { name: officeName(o), who: o.sublet.who }); // people without a set office sat at the old HQ: they stay there (moving the title doesn't move desks)
      for (const p of s.people) if (!p.office && s.hq && s.offices.some((x) => x.id === s.hq)) p.office = s.hq;
      s.hq = a.id;
      o.letting = undefined;
      syncLayout(s);
      return tr("Headquarters moved.");
    }
    case "endSublet":
      return endSublet(s, a.id);
    case "listForRent": {
      // [M120] relist: a desk tenant is ended first so the whole office goes on the market
      const o = s.offices.find((x) => x.id === a.id),
        pre = (a as { relist?: boolean }).relist && o?.sublet && !o.sublet.whole && !o.sublet.flex ? `${endSublet(s, a.id)} ` : "";
      return pre + listForRent(s, a.id, a.ask);
    }
    case "letOffice":
      return letOffice(s, a.id, a.who, a.rent, a.years, a.kind);
    case "speed":
      s.speed = a.v;
      return "";
    case "sched":
      Object.assign(s.sched, Object.fromEntries(Object.entries(a).filter(([k, v]) => k !== "t" && v !== undefined)));
      return "";
    case "applyBuyPermit":
      return applyBuyPermit(s, a.cc);
    case "applyResidence":
      return applyResidence(s, a.cc, a.route);
    case "register":
      if (a.form !== "sole" && minorBlock(s, "director", a.cc ?? hqCountry(s))) return minorBlock(s, "director", a.cc ?? hqCountry(s));
      return startIncorp(s, a.name, a.form, a.cc);
    case "applyEres":
      return applyEres(s); // [M145] a process with the country's real steps
    case "cancelRegister":
      return cancelIncorp(s);
    case "pickBank":
      return pickBank(s, a.who, a.id);
    case "pickGestor":
      return pickGestor(s, a.id);
    case "bankAuto":
      s.bfin = true;
      return tr("Finance runs the business banking again.");
    case "bank":
      if (!s.company) return tr("Register a business first.");
      if (s.bank) return tr("The business already has a bank account."); // [Run4] opening it again changed nothing but said it did
      s.bank = true;
      return tr("Business bank account opened. You can now take work from larger clients and hire people.");
    case "cowork": {
      if (!s.bank) return tr("Open a bank account first.");
      const l = makeListing(s, hq(s)?.city ?? s.home.city ?? "bcn", "cowork");
      l.desks = Math.max(l.desks, 6, s.people.length);
      s.officeMarket.push(l);
      return leaseOffice(s, l.id, Math.max(2, s.people.length + 1));
    }
    case "office": {
      if (s.people.length < 3) return tr("A real office makes sense from 3 people.");
      const l = makeListing(s, hq(s)?.city ?? s.home.city ?? "bcn", "office");
      s.officeMarket.push(l);
      const old = s.offices.filter((o) => o.kind === "cowork").map((o) => o.id);
      const msg = leaseOffice(s, l.id);
      if (s.offices.some((o) => o.name === l.name)) {
        const n = s.offices.find((o) => o.name === l.name)!,
          hq0 = s.hq;
        // [M120] only the coworking people move (the others keep their offices), and only as many as it has desks for
        const movers = s.people
          .filter((p) => old.includes(p.office ?? hq0))
          .sort((a, b) => (b.founder ? 1 : 0) - (a.founder ? 1 : 0) || deskNeed(b.mode) - deskNeed(a.mode));
        s.hq = n.id;
        const left: string[] = [];
        for (const p of movers) {
          const free = officeCap(s, n) - desksUsed(s, n);
          p.office = n.id;
          if (!p.founder && free < deskNeed(p.mode) - 1e-9) {
            p.mode = "remote";
            logCareer(s, p, "mode", "Now works remote (no desk for them yet)");
            left.push(p.name);
          }
        }
        for (const p of s.people) if (!p.office) p.office = hq0 && s.offices.some((o) => o.id === hq0) && !old.includes(hq0) ? hq0 : n.id;
        for (const id of old) leaveOffice(s, id);
        syncLayout(s);
        if (left.length)
          feed(
            s,
            "",
            feedMsg("{{length}} {{v1}} remote for now", {
              length: left.length,
              v1: left.length === 1 ? feedMsg("person works") : feedMsg("people work"),
            }),
            feedMsg("{{name}} has {{v1}} desks. {{v2}}{{v3}} work from home until there's room.", {
              name: n.name,
              v1: officeCap(s, n),
              v2: left.slice(0, 6).join(", "),
              v3: left.length > 6 ? feedMsg(" and {{v0}} more", { v0: left.length - 6 }) : "",
            }),
          );
      }
      return msg;
    }
    case "dismissExit":
      markReplaced(s, a.id);
      return "";
    case "autoClients": {
      s.autoClients = { on: false, minDay: Math.round((dayRate(year(s)) * priceLevel(s)) / 10) * 10, maxJobs: 2, ...s.autoClients, ...a.v };
      if (s.clientPolicy) {
        if (a.v.minDay != null) s.clientPolicy.minDay = s.autoClients.minDay;
        if (a.v.maxJobs != null) s.clientPolicy.maxJobs = s.autoClients.maxJobs;
        if (a.v.neg) s.clientPolicy.neg = { ...s.clientPolicy.neg, ...s.autoClients.neg };
      }
      return s.autoClients.on
        ? tr("Sales autopilot on: your salesperson takes client work that fits the rules.")
        : tr("Sales autopilot off.");
    }
    case "clientPolicy":
      return setClientPolicy(s, a.v);
    case "takeOffer":
      if (noComputer(s)) return tr("You need a computer to do the work: {{path}} (second-hand is fine).", { path: equipmentPath(s) });
      return takeOffer(s, a.id, a.team, a.share) || tr("Contract signed. The team is on it.");
    case "buyUsed":
      return buyUsed(s, a.who ?? "", a.id);
    case "negotiate":
      return negotiate(s, a.id, a.kind);
    case "prospect":
      return prospect(s);
    case "court":
      return courtClient(s, a.name);
    case "acceptJob":
      return acceptJob(s);
    case "counterJob":
      return counterJob(s);
    case "declineJob":
      if (s.jobOffer) {
        feed(
          s,
          "",
          feedMsg("You turned down {{client}}", { client: s.jobOffer.client }),
          feedMsg("Freedom has a price. So does a salary."),
        );
        s.jobOffer = null;
      }
      return "";
    case "quitJob":
      quitJob(s);
      return "";
    case "resign":
      return resign(s); // [#95] with the country's notice
    case "withdrawNotice":
      return withdrawNotice(s);
    case "leaveNow":
      return leaveNow(s);
    case "sideShare":
      if (s.employment) s.employment.sideShare = Math.max(0, Math.min(0.5, a.v));
      return "";
    case "industry": {
      const p = s.products.find((x) => x.id === a.id);
      if (!p) return "";
      if (!CATS[p.cat].b2b) return tr("Only business products are built for one industry.");
      if (!a.industry) delete p.industry;
      else {
        p.industry = a.industry;
        ensureCompliance(s, p);
      }
      return "";
    }
    case "newProduct": {
      if (noComputer(s)) return tr("You need a computer to build anything: {{path}} (second-hand is fine).", { path: equipmentPath(s) });
      if (!a.name.trim()) return tr("Give the product a name.");
      if (s.products.some((p) => p.name.toLowerCase() === a.name.trim().toLowerCase()))
        return tr("You already have a product with that name.");
      if (!a.features.length) return tr("Pick at least one MVP feature.");
      const p = createProduct(s, { ...a, name: a.name.trim() });
      const t = s.teams.find((x) => x.id === a.team);
      if (t && t.alloc.filter((x) => x.target.kind === "product").length < maxProducts(t))
        addAlloc(t, { kind: "product", id: p.id }, t.alloc.length ? 0.3 : 1);
      feed(
        s,
        "",
        feedMsg("{{name}} is in development", { name: p.name }),
        t ? feedMsg("{{name}} is building it.", { name: teamMsg(t) }) : feedMsg("No team is on it yet: assign one on the Teams screen."),
      );
      return tr("{{name}} is in development.", { name: p.name });
    }
    case "launch": {
      const p = s.products.find((x) => x.id === a.id);
      if (p) launch(s, p);
      return "";
    }
    case "priorities": {
      const p = s.products.find((x) => x.id === a.id);
      if (p)
        Object.assign(
          p.priorities,
          Object.fromEntries(
            Object.entries(a).filter(([k, v]) => ["features", "bugs", "debt", "mig", "ops"].includes(k) && v !== undefined),
          ),
        );
      return "";
    }
    case "pickFeature": {
      const p = s.products.find((x) => x.id === a.id),
        f = p?.features.find((x) => x.id === a.feature);
      if (p && f && f.status === "todo") {
        startFeature(s, p, f);
        return tr("Next up: {{name}}. Work on the previous feature is parked.", { name: f.name });
      }
      return "";
    }
    case "autoPick": {
      const p = s.products.find((x) => x.id === a.id);
      if (p) p.autoPick = a.v;
      return "";
    }
    case "salesNegotiate": {
      const n = salesNegotiate(s, a.id, a.team);
      return n.length ? tr("Negotiated: {{v0}}.", { v0: n.join("; ") }) : tr("Nothing left to negotiate.");
    }
    case "askBack":
      return askBack(s, a.id);
    case "ebPolicy": {
      const p = s.products.find((x) => x.id === a.id);
      if (!p) return "";
      p.ebPolicy = a.on;
      if (!a.on) delete p.ebHalt;
      return "";
    }
    case "slo": {
      const p = s.products.find((x) => x.id === a.id);
      if (p) p.slo = a.v;
      return p
        ? a.v
          ? tr("{{name}} now promises {{v1}}% uptime.", { name: p.name, v1: +(a.v * 100).toFixed(2) })
          : tr("{{name}} promises no uptime.", { name: p.name })
        : "";
    }
    case "price": {
      // [#77] finite and capped; customers whose budget the new price passes cancel at once
      const p = s.products.find((x) => x.id === a.id);
      if (!p || !Number.isFinite(a.price)) return "";
      const before = canPay(p);
      p.price = clamp(a.price, 0.1, maxPrice(p));
      if (before > 0) p.paying *= Math.min(1, canPay(p) / before);
      return "";
    }
    case "newTeam": {
      const id = uid(s, "tm"),
        name = a.name.trim() || "New team";
      s.teams.push({ id, name, color: COLORS[s.teams.length % COLORS.length], members: [], alloc: [] });
      const ds = dutiesFromName(name);
      if (ds.length && !(ds.length === 1 && ds[0] === "build")) {
        setTeamDuties(s, id, ds);
        return tr("{{name}} is responsible for {{v1}}. Change it on the team's card.", {
          name,
          v1: ds.map((d) => tr(DUTIES.find((x) => x.id === d)!.l).toLowerCase()).join(", "),
        });
      }
      return "";
    }
    case "setClauses":
      return setClauses(s, a);
    case "updateClauses":
      return updateClauses(s, a.id);
    case "ipClaim":
      return ipClaim(s, a.name, a.amt, a.fight);
    case "nameOffice":
      return nameOffice(s, a.id, a.name);
    case "renameTeam": {
      const t = s.teams.find((x) => x.id === a.id);
      if (t && a.name.trim()) {
        t.name = a.name.trim().slice(0, 30);
        t.userNamed = true;
      }
      return "";
    }
    case "deleteTeam": {
      const t = s.teams.find((x) => x.id === a.id);
      if (!t) return "";
      if (t.sub) {
        const sub = (s.subs ?? []).find((x) => x.id === t.sub);
        if (sub && s.teams.filter((x) => x.sub === t.sub).length <= 1)
          return tr("{{name}} needs at least one team: close the subsidiary instead.", { name: sub.name });
      }
      // People stay employed with no team: Team → Teams lists them with one-click assignment.
      s.teams = s.teams.filter((x) => x !== t);
      // open roles for that team go to the first team left; with no teams they wait unassigned
      for (const j of s.jobs) if (j.team === t.id) j.team = s.teams[0]?.id ?? "";
      for (const o of s.orgs ?? []) o.teams = o.teams.filter((id) => id !== t.id);
      if (s.clientPolicy?.teams) s.clientPolicy.teams = s.clientPolicy.teams.filter((id) => id !== t.id);
      return "";
    }
    case "moveMember": {
      {
        const q = person(s, a.person);
        if (q && a.team && isCLevel(q))
          return tr("{{name}} is a C-level: they lead a department from the leadership team, not from inside a team.", { name: q.name });
      }
      const was = s.teams.find((x) => x.members.includes(a.person));
      const t = s.teams.find((x) => x.id === a.team);
      if (t?.sub && person(s, a.person)?.founder) return tr("You stay in the parent company.");
      for (const tm of s.teams) tm.members = tm.members.filter((m) => m !== a.person);
      if (t) t.members.push(a.person);
      const p = person(s, a.person);
      if (p && t && t !== was) logCareer(s, p, "team", `Moved to ${t.name}${was ? ` from ${was.name}` : ""}`);
      return "";
    }
    case "teamJobShare": {
      // [#220] a client team's share for client work as a whole: running jobs rescale together, other work keeps the rest
      const t = s.teams.find((x) => x.id === a.team);
      if (!t) return "";
      const v = Math.max(0.05, Math.min(1, a.v)),
        jobs = t.alloc.filter((x) => x.target.kind === "contract"),
        other = t.alloc.filter((x) => x.target.kind !== "contract"),
        jt = jobs.reduce((x, y) => x + y.share, 0),
        ot = other.reduce((x, y) => x + y.share, 0);
      t.jobShare = v;
      if (jobs.length) {
        // [#348] with no other work every running job keeps 100%: there is nothing to reserve for
        for (const x of jobs)
          x.share = other.length ? (jt > 0 ? (x.share / jt) * v : v / jobs.length) : jt > 0 ? x.share / jt : 1 / jobs.length;
        if (other.length) for (const x of other) x.share = ot > 0 ? (x.share / ot) * (1 - v) : (1 - v) / other.length;
      }
      return "";
    }
    case "setAlloc": {
      const t = s.teams.find((x) => x.id === a.team);
      if (!t) return "";
      {
        const tm = s.teams.find((x) => x.id === a.team);
        const mx = tm ? maxProducts(tm) : MAX_PRODUCTS_PER_TEAM,
          now = tm ? tm.alloc.filter((x) => x.target.kind === "product").length : 0,
          nw = a.alloc.filter((x) => x.target.kind === "product").length;
        if (nw > mx && nw > now)
          return tr("{{v0}} can look after at most {{mx}} products: 2 per person. Hire more people into it to take more.", {
            v0: tm?.name ?? tr("This team"),
            mx,
          });
      }
      t.alloc = a.alloc.filter((x) => x.share > 0.001 || !t.manual);
      if (t.manual) rememberJobShare(t);
      if (!t.manual) workloadShares(s, t);
      return "";
    }
    case "briefJob": {
      const j = s.jobs.find((x) => x.id === a.id);
      if (!j) return "";
      if (a.minSk == null) {
        j.brief = undefined;
        return tr("You'll review this job's applicants yourself.");
      }
      const hr = deptCap(s, "people");
      if (!hr.cap) return tr("You need a recruiter to hand jobs over.");
      const modes = (a.modes ?? []).filter((m) => m === "onsite" || m === "hybrid" || m === "remote");
      if (a.office && s.offices.some((o) => o.id === a.office && !o.sublet?.whole)) j.office = a.office;
      j.brief = {
        minSk: Math.max(0, Math.min(100, Math.round(a.minSk))),
        maxSal: Math.max(j.sal, Math.round(a.maxSal ?? j.sal)),
        day: s.day,
        modes: modes.length ? modes : [j.remote],
      };
      return tr("{{v0}} will interview applicants weekly and hire the best with skill {{minSk}}+ for up to {{v2}}/month, {{v3}}.", {
        v0: hr.who.split(" ")[0],
        minSk: j.brief.minSk,
        v2: fmt$(j.brief.maxSal),
        v3: j.brief.modes!.join(" or "),
      });
    }
    case "promoRounds": {
      const m = [...new Set(a.months.filter((x) => Number.isInteger(x) && x >= 0 && x < 12))].sort((x, y) => x - y);
      s.promoRounds = m;
      return m.length
        ? tr("Promotions are decided in {{v0}}. People wait for the round.", {
            v0: m
              .map(
                (x) =>
                  [
                    "January",
                    "February",
                    "March",
                    "April",
                    "May",
                    "June",
                    "July",
                    "August",
                    "September",
                    "October",
                    "November",
                    "December",
                  ][x],
              )
              .join(" and "),
          })
        : tr("People can ask for a promotion any time they're ready.");
    }
    case "founderLead": {
      const me = s.people.find((p) => p.founder);
      if (!me) return "";
      if (a.v && !s.teams.some((t) => t.members.includes(me.id) && t.members.length >= 3))
        return tr("Lead a team of at least 3: with fewer, there is nothing to lead.");
      me.leads = a.v;
      return a.v
        ? tr("You lead your team now: 30% of your time goes to leading, 70% stays hands-on.")
        : tr("You're back to full-time hands-on work.");
    }
    case "readMail":
      for (const f of s.feed) if ((f.mail || (!f.choices?.length && !f.quiet)) && (a.all || f.id === a.id)) f.read = true;
      return "";
    case "moveEveryone":
      return moveEveryone(s, a.from, a.to);
    case "agentSearch":
      return agentSearch(s, a.cc, a.city, a.kind);
    case "homeBrief":
    case "officeBrief": {
      const { t, ...b } = a;
      return placeBrief(s, { ...b, kind: t === "homeBrief" ? "home" : "office" });
    }
    case "cancelBrief":
      return cancelBrief(s, a.id);
    case "setBudget":
      return setBudget(s, a.lines, a.by);
    case "budgetLine":
      return setBudgetLine(s, a.k, a.v);
    case "holdEvent":
      return holdEvent(s, a.k, a.team);
    case "postAsks": {
      // [M120] post what the teams ask for, at the market salary, hybrid (remote when no desk)
      const asks = teamAsks(s).filter((x) => (!a.team || x.team.id === a.team) && (!a.role || x.role === a.role));
      const errs: string[] = [];
      let n = 0;
      for (const x of asks) {
        const err = postJob(s, {
          role: x.role,
          lvl: 1,
          sal: jobMarket(s, { lvl: 1, remote: "hybrid", role: x.role }),
          remote: "hybrid",
          lang: "",
          chan: "board",
          team: x.team.id,
          count: x.n,
          auto: true,
        } as never);
        if (err) errs.push(`${roleOf(x.role).l}: ${err}`);
        else {
          n += x.n;
          if (s.jobs[0]) s.jobs[0].src = feedMsg("{{team}} asked: {{why}}", { team: x.team.name, why: x.why });
        }
      }
      return errs.length ? errs.join(" ") : n ? "" : tr("Nothing to post.");
    }
    case "postJob": {
      const [auto, pid, cl] = a.team.split(":");
      const j = auto === "auto" ? { ...a, auto: true, team: teamForRole(s, a.role, pid || undefined, cl === "1") } : a;
      if (auto === "auto") ensureWorksOn(s, j.team, pid || undefined);
      const err = postJob(s, j);
      if (!err && a.replaces) markReplaced(s, a.replaces);
      return err || tr("Job posted. Applicants arrive over the next days.");
    }
    case "interview": {
      const a2 = s.jobs.find((j) => j.id === a.job)?.apps.find((x) => x.id === a.app);
      if (a2) {
        interviewRead(s, a2); // [#140]
        spend(s, "Recruiting|Interviews", 50, `Interview: ${a2.name}`);
      }
      return "";
    }
    case "research":
      return setResearch(s, a.id);
    case "rdQueue":
      return rdQueue(s, a.id, a.op);
    case "rdSettings":
      return rdSettings(s, a.auto, a.time);
    case "setRd":
      return setRd(s, a.id, a.on);
    case "hire":
      return makeOfferTo(s, a.job, a.app, a.salary, a.mode, a.eng, a.provider);
    case "openEntity":
      return openEntity(s, a.cc);
    case "closeEntity":
      return closeEntity(s, a.cc);
    case "eorPlan":
      return eorPlan(s, a.id, a.plan);
    case "setEng":
      return setEng(s, a.id, a.eng, a.provider);
    case "setCman":
      return setCman(s, a.id, a.provider);
    case "renewFreelance":
      return renewFreelance(s, a.id);
    case "pass": {
      const j = s.jobs.find((x) => x.id === a.job);
      if (j) j.apps = j.apps.filter((x) => x.id !== a.app);
      return "";
    }
    case "closeJob":
      s.jobs = s.jobs.filter((j) => j.id !== a.id);
      return tr("Position closed.");
    case "workMode": {
      const p = person(s, a.id),
        was = p?.mode ?? "onsite",
        r = setWorkMode(s, a.id, a.mode);
      if (p && (p.mode ?? "onsite") !== was) logCareer(s, p, "mode", `Now works ${(p.mode ?? "onsite") === "onsite" ? "on-site" : p.mode}`);
      return r;
    }
    case "sellProduct":
      return sellProduct(s, a.id);
    case "shutDown":
      return shutDown(s, a.id);
    case "freeze": {
      const p = s.products.find((x) => x.id === a.id);
      if (!p) return tr("No such product");
      if (a.on === (p.frozen != null)) return "";
      if (a.on) {
        p.frozen = s.day;
        const rel = releaseFrozen(s, p);
        feed(
          s,
          "",
          feedMsg("{{name}}: development frozen", { name: p.name }),
          feedMsg("No more engineering or design time goes into it; {{v0}}. The team's builders move to their other work.{{rel}}", {
            v0:
              p.stage === "dev"
                ? feedMsg("the build pauses where it is")
                : feedMsg("it stays live, with ops, support, sales and marketing as before"),
            rel,
          }),
        );
      } else {
        const d = s.day - p.frozen!;
        p.frozen = undefined;
        const back = thawFrozen(s, p);
        feed(
          s,
          "",
          feedMsg("{{name}}: development resumed", { name: p.name }),
          feedMsg("Frozen for {{d}} days.{{v1}}", { d, v1: back || feedMsg(" Point a team at it in Team → Teams.") }),
        );
      }
      return "";
    }
    case "acceptSale":
      return acceptSale(s, a.id, a.price);
    case "suit":
      return answerSuit(s, a.id, a.a);
    case "exploreSale":
      return exploreSale(s);
    case "endGame":
      return endGame(s, a.k);
    case "joinDiia":
      return joinDiia(s);
    case "accreditIT":
      return accreditIT(s);
    case "family":
      return familyAct(s, a.a);
    case "mentor":
      return setMentor(s, a.id, a.mentor);
    case "train":
      return train(s, a.id, a.kind, a.sk, a.tech);
    case "letGo": {
      const p = person(s, a.id);
      if (!p || p.founder) return "";
      if (p.service != null)
        return tr("{{v0}} is serving in the armed forces: by law he can't be dismissed.", { v0: p.name.split(" ")[0] });
      const sev = severanceOf(s, p),
        prob = onProbation(s, p);
      if (sev) spend(s, "Salaries|Severance", sev, `Severance for ${p.name}`);
      const st = prob ? probationStats(s, p) : null; // [M120] keep the evidence
      recordExit(s, p, prob ? "probation" : "let go", { pay: p.salary / Math.max(1, localMarket(s, p)) });
      if (st) recordReview(s, p.id, { ...st, by: "You", why: tr("your decision") });
      s.people = s.people.filter((x) => x !== p);
      expireDecisions(s);
      const mates = s.teams.find((t) => t.members.includes(p.id))?.members.slice() ?? []; // before they leave the team
      dropRefs(s, p); // mentees lose their mentor; the teams drop them
      leaverShock(s, p, prob ? 1 : 5, mates);
      departureNews(
        s,
        p,
        p.internUntil != null && s.day >= p.internUntil
          ? internAcceptsOffer(p)
            ? feedMsg("Their internship ended and they weren't offered a permanent job.")
            : feedMsg("Their internship ended and they moved on.")
          : prob
            ? feedMsg("Let go during probation. No severance.")
            : feedMsg("They were let go. Severance paid: {{pay}}.", { pay: fmt$(sev) }),
        prob ? "" : "bad",
      );
      return tr("{{v0}} has left.", { v0: p.name.split(" ")[0] });
    }
    case "promote":
      return promote(s, a.id, a.track, a.salary);
    case "raise": {
      const p = giveRaise(s, a.id, a.pct);
      return p ? tr("New salary for {{name}}: {{v0}}/month", { name: p.name, v0: fmt$(p.salary) }) : "";
    }
    case "applyLoan":
      if (minorBlock(s, "loan")) return minorBlock(s, "loan");
      return applyLoan(s, a.lid, a.amt, a.term) || tr("Application sent. You'll hear back in the news feed.");
    case "repayLoan":
      return repayLoan(s, a.id) || tr("Loan repaid.");
    case "interviewInbound":
      interviewInbound(s, a.id);
      return "";
    case "hireInbound":
      return hireInbound(s, a.id, a.team, a.salary, a.mode, a.eng, a.provider);
    case "hiringPref": {
      if (!/^[A-Z]{2}$/.test(a.cc)) return "";
      const p = (s.hiringPrefs ??= {});
      p.prefer = (p.prefer ?? []).filter((x) => x !== a.cc);
      p.avoid = (p.avoid ?? []).filter((x) => x !== a.cc);
      if (a.pref === "prefer") p.prefer.push(a.cc);
      else if (a.pref === "avoid") p.avoid.push(a.cc);
      if (!p.prefer.length && !p.avoid.length) s.hiringPrefs = undefined;
      return tr("Hiring preferences updated.");
    }
    case "dismissInbound":
      s.inbound = s.inbound.filter((x) => x.id !== a.id);
      return "";
    case "keepIntern":
      keepIntern(s, a.id, a.salary);
      return "";
    case "vacation":
      return answerVacation(s, a.id, a.choice);
    case "myVacation":
      return founderVacation(s, a.days);
    case "closure":
      return companyClosure(s, a.from, a.days);
    case "poach":
      return answerPoach(s, a.id, a.sal);
    case "applyRaises":
      return applyRaises(s, a.rows, a.budget, (id, pct) => {
        run(s, { t: "raise", id, pct });
      });
    case "teamKeep": {
      const t = s.teams.find((x) => x.id === a.team);
      if (!t) return "";
      t.keep = Math.max(0, Math.min(0.7, a.keep)) || undefined;
      if (!t.manual) workloadShares(s, t);
      return t.keep
        ? tr("{{name}} keeps at least {{v1}}% for products, even with client deadlines.", { name: t.name, v1: Math.round(t.keep * 100) })
        : "";
    }
    case "payReview":
      return applyPayReview(s, a.budget, (id, pct) => {
        run(s, { t: "raise", id, pct });
      });
    case "delegate": {
      s.delegate[a.key] = a.v;
      // [M120] hiring: leads take their posts now (not at the next weekly round); off: their posts come back to you
      if (a.key === "headcount" && a.v) {
        const n = delegatedAsks(s).length;
        if (n) return tr("Your leads opened {{n}} post{{v1}} for what their teams asked.", { n, v1: n === 1 ? "" : "s" });
      }
      if (a.key === "hiring") {
        if (a.v) {
          delegateBriefs(s);
          const n = s.jobs.filter((j) => j.brief?.by).length,
            mine = s.jobs.length - n;
          return tr("Team leads now run {{n}} post{{v1}}{{v2}}. They interview weekly.", {
            n,
            v1: n === 1 ? "" : "s",
            v2: mine ? tr("; {{mine}} stay with you (no team lead)", { mine }) : "",
          });
        }
        for (const j of s.jobs) if (j.brief?.by) j.brief = undefined;
        return tr("Hiring is back with you.");
      }
      return a.v ? tr("Delegated to your managers.") : tr("You decide again.");
    }
    case "assignSpare":
      return manageSpare(s, a.id, a.who);
    case "sellSpare":
      return manageSpare(s, a.id, null);
    case "buyGear":
      return buyGear(s, a.who, a.id, a.n ?? 1);
    case "setKit":
      s.kit[a.cat] = a.id;
      if (a.cat === "mon") s.kit.monN = a.n ?? 1;
      return tr("New hires get this from now on.");
    case "buyPerk":
      return buyPerk(s, a.id);
    case "ack":
      s.ack[a.key] = { day: s.day, level: a.level };
      return "";
    case "moveHome":
    case "buyToLet": {
      if (a.t === "buyToLet" || a.id !== "parents") {
        const m = minorBlock(s, "lease"); // [#30]
        if (m) return m;
      }
      const l = (s.homeMarket ?? []).find((x) => x.id === a.lid),
        r =
          a.t === "moveHome"
            ? moveHome(s, a.id, a.buy, a.years, a.down, a.keep, a.lid, a.empty)
            : buyToLet(s, a.type, a.years, a.down, a.lid, a.use ?? "let");
      if (l && !(s.homeMarket ?? []).includes(l))
        return r + agentDeal(s, "home", l, l.sale ? "buy" : "rent", l.sale ? priceOf(s, l.type) * l.f : rentOf(s, l.type) * l.fr);
      return r;
    }
    case "lookHomes":
      return lookHomes(s, a.city);
    case "browseListings":
      return browseListings(s, a.cc, a.city, a.kind);
    case "myName": {
      const me = s.people.find((p) => p.founder);
      const v = a.v.trim().slice(0, 40);
      if (!me || !v) return "";
      me.name = v;
      return `You're ${v}.`;
    }
    case "payOfficeLoan":
      return payOfficeLoan(s, a.office, a.amt, a.mode);
    case "remindInvoice":
      return remindInvoice(s, a.id);
    case "collectionsPolicy":
      return setCollectionsPolicy(s, a.v);
    case "teamFocus":
      return setTeamFocus(s, a.team, a.clients);
    case "teamDuties":
      return setTeamDuties(s, a.team, a.duties, a.scope);
    case "relocate":
      return relocate(s, a.id, a.office, a.salary);
    case "relocHold":
      return resolveRelocHold(s, a.id, a.op, a.office);
    case "relocReview":
      return relocReviewAction(s, a.op, a.id, a.office);
    case "footprintReview": {
      if (a.op === "apply" && a.key) {
        const opt = footprintReview(s)?.options.find((o) => o.key === a.key);
        if (!opt?.action) return "";
        const before = footprintBefore(s, opt);
        const res = run(s, opt.action);
        recordFootprintOutcome(s, opt, footprintStatus(s, opt, before));
        return res;
      }
      return footprintReviewAction(s, a.op === "dismiss" ? "dismiss" : "skip", a.key);
    }
    case "teamMobileOnly": {
      const t = s.teams.find((x) => x.id === a.team);
      if (t) {
        t.mobileOnly = a.on || undefined;
        t.assign = undefined;
        if (!t.manual) workloadShares(s, t);
      }
      return "";
    }
    case "teamMode": {
      const t = s.teams.find((x) => x.id === a.team);
      if (t) {
        t.manual = a.manual || undefined;
        if (!a.manual) workloadShares(s, t);
      }
      return "";
    }
    case "pitch":
      return pitch(s);
    case "termSheet":
      return termSheet(s, a.a);
    case "migrate":
      return startMigration(s, a.id, a.g, a.to);
    case "cancelMigration":
      return cancelMigration(s, a.id);
    case "sunsetLegacy":
      return sunsetLegacy(s, a.id);
    case "chase":
      return chase(s, a.id, a.stage);
    case "clause":
      return askClause(s, a.id, a.kind);
    case "letProp":
      return letProp(s, a.id);
    case "stopLetting":
      return stopLetting(s, a.id);
    case "endLeaseEarly":
      return endLeaseEarly(s, a.id);
    case "openAcct": // [#118]
      return openAcct(s, a.bank, a.cc);
    case "closeAcct":
      return closeAcct(s, a.id);
    case "transfer":
      return transfer(s, a.from, a.to, a.amt);
    case "setRoute":
      return setRoute(s, a.what, a.id);
    case "payPropLoan":
      return payPropLoan(s, a.id, a.amt, a.mode);
    case "moveIntoProp":
      return moveIntoProp(s, a.id);
    case "sellLet":
      return sellLet(s, a.id);
    case "payMortgage":
      return payOffMortgage(s, a.amt, a.mode);
    case "buyCar":
      return minorBlock(s, "car") || buyCar(s, a.id);
    case "sellCar":
      return sellCar(s);
    case "mySalary": {
      const f = s.people.find((x) => x.founder)!;
      f.salary = Math.max(0, Math.round(a.v / 50) * 50);
      return tr("You now pay yourself {{v0}} a month.", { v0: fmt$(f.salary) });
    }
    case "invest": {
      if (!s.company) return tr("No business yet: your money is all in your personal account.");
      const v = Math.min(Math.round(a.amt), Math.floor(s.savings));
      if (v <= 0) return tr("No savings to put in.");
      personal(s, -v, s.company ? `Capital into ${s.company.name}` : "To your work account");
      financing(s, "Financing|Founder capital", v, s.company ? "You put your own savings into the company" : "From your personal account");
      return tr("{{v0}} moved to the {{v1}} account.", { v0: fmt$(v), v1: s.company ? "company" : "work" });
    }
    case "withdraw": {
      if (!s.company) return tr("No business yet: your money is all in your personal account.");
      if (s.company) return tr("The company's money isn't yours any more: pay yourself a salary instead.");
      const v = Math.min(Math.round(a.amt), Math.floor(s.cash));
      if (v <= 0) return tr("Nothing to move.");
      financing(s, "Financing|Owner's drawings", -v, "To your personal account");
      personal(s, v, "From your work account");
      return tr("{{v0}} moved to your personal account.", { v0: fmt$(v) });
    }
    case "applyJob":
      return applyJob(s, a.id);
    case "sellShares":
      return sellMyShares(s, a.pct);
    case "buyback":
      return buyback(s, a.amt);
    case "offering":
      return offering(s, a.amt);
    case "dividend":
      return setDividend(s, a.v);
    case "investIndex":
      return investIndex(s, a.ex as ExId, a.amt);
    case "ipoEx":
      if (s.stock) return tr("You're already listed.");
      s.ipoEx = exById(a.ex).id;
      return tr("You'll list on the {{name}}.", { name: exById(a.ex).name });
    case "askPromotion":
      return askPromotion(s);
    case "assignContract": {
      const c = s.contracts.find((x) => x.id === a.id),
        t = s.teams.find((x) => x.id === a.team);
      if (!c || !t) return "";
      c.sub = t.sub;
      for (const x of s.teams) x.alloc = x.alloc.filter((y) => !(y.target.kind === "contract" && y.target.id === c.id));
      const me = s.people.find((p) => p.founder)!;
      if (!t.members.length && !s.teams.some((x) => x.members.includes(me.id))) t.members.push(me.id); // you, if you're on no team
      if (!t.members.length) return tr("{{name}} has nobody in it. Move people there first.", { name: t.name });
      addAlloc(t, { kind: "contract", id: c.id }, Math.max(0.05, Math.min(1, a.share)));
      return tr("{{name}} is on {{title}}.", { name: t.name, title: c.title });
    }
    case "toManagement":
      return moveToManagement(s, a.id);
    case "refusePromo":
      return refusePromo(s, a.id);
    case "retain":
      return retain(s, a.id, a.pct);
    case "acceptResignation":
      return depart(s, a.id, "resigned");
    case "replaceNotice": {
      const p = person(s, a.id);
      if (!p || p.founder) return tr("They are no longer on the team.");
      const team = s.teams.find((t) => t.id === a.team)?.id ?? s.teams.find((t) => t.members.includes(p.id))?.id ?? s.teams[0]?.id;
      if (!team) return tr("You have no team to hire into.");
      const mgr = p.track === "mgr" && p.level >= 3 && p.level < TOP_MGR,
        lvl = p.track === "mgr" ? Math.max(1, Math.min(TOP_MGR - 1, p.level || 1)) : Math.max(1, Math.min(TOP_IC, p.level || 1)),
        lang = p.techs.find((t) => TECH[t] && TECH[t].y <= year(s)) ?? "",
        mode = p.mode ?? "hybrid",
        office = p.office && s.offices.some((o) => o.id === p.office) ? p.office : s.hq || s.offices[0]?.id,
        key = `${p.id}@${p.notice}`;
      const err = postJob(s, {
        role: p.role,
        lvl,
        mgr,
        sal: 0,
        remote: mode,
        lang,
        chan: "board",
        team,
        office,
        auto: true,
      });
      if (err) return err;
      markReplaced(s, key);
      return tr("Job posted. Applicants arrive over the next days.");
    }
    case "approveHeadcount":
      return approveHeadcount(s, a.role, a.team, a.lvl);
    case "createTeamFor":
      return createTeamFor(s, a.name, a.people, a.from, a.duty);
    case "resolve": {
      const f = s.feed.find((x) => x.id === a.feed);
      if (!f || f.done || !f.choices?.[a.choice]) return tr("That decision is no longer available.");
      const action = f.choices[a.choice].action;
      const stale = actionInvalidReason(s, action) || decisionInvalidReason(s, f);
      if (stale) {
        f.done = true;
        f.expired = true;
        f.read = true;
        return tr("That decision is no longer available: {{reason}}", { reason: stale });
      }
      if (action.t === "holdEvent") {
        const why = eventBlock(s, action.k, action.team);
        if (why) return why;
      }
      f.answerIndex = a.choice;
      f.done = true;
      f.read = true;
      return act(s, structuredClone(action)); // the question keeps what was answered, whatever the game does with it
    }
  }
}

export { addAlloc, repairAlloc } from "./work";
export { hireBlock, dateStr, rng };
