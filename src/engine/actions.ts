// What the player and the leaders can do. The rules answer each one in `dzygar/game/src/actions.rs`.
import type { IndustryId } from "./data/industries";
import type { Stance } from "./placements";
import type { CollectionsPolicy } from "./collectionsPolicy";
import type { Allocation, ClientPolicy, GameState, JobPost, Product, RoleId, Duty } from "./types";
import type { CategoryId, Model } from "./data/categories";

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
  | { t: "orgManual"; org: string; manual: boolean }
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
  | { t: "night"; id: string; venue: string; feature: string; demo: string; price?: number }
  | { t: "nightStep"; id: string; k: string }
  | { t: "meeting"; asks: string; medals: string; food: number }
  | { t: "meetingStep"; k: string }
  | { t: "priorities"; id: string; features?: number; bugs?: number; debt?: number; mig?: number; ops?: number }
  | { t: "pickFeature"; id: string; feature: string }
  | { t: "autoPick"; id: string; v: boolean }
  | { t: "price"; id: string; price: number; keep?: boolean }
  | { t: "prices"; to: [id: string, price: number][]; keep?: boolean }
  | { t: "endKept"; id: string }
  | { t: "priceAuto"; v: boolean }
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
