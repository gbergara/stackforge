import { runway } from "./runway";
import { dropRefs, localMarket } from "./people";
import { departureNews, recordExit } from "./exits";
// [#27] A board of directors after a priced round.
//  - seats: the founders keep up to two common seats; the lead investor of each priced round (seed onwards) takes one;
//    an independent director joins from Series B and a second from Series C. That is the usual shape: a 3-person board
//    after the first priced round, 5 after Series B, 7 later, with control drifting to investors as rounds add up
//    (Feld & Mendelson 2011, Venture Deals; Kaplan & Strömberg 2003, "Financial Contracting Theory Meets the Real World").
//  - targets: each quarter the board sets an MRR target from the growth investors expect of a venture-backed software
//    company: ×3 a year in the first two years after the first priced round, then ×2 ("T2D3", Agrawal 2015), a quarter
//    being the fourth root.
//  - confidence: exponential smoothing of results against target (Brown 1956): c ← 0.6·c + 0.4·score, score = 100 ×
//    min(1, MRR ÷ target), halved when the runway is under 6 months.
//  - votes: founders vote with you; an investor or independent director votes for you with probability confidence/100
//    (for a sale, plus the premium over the broker's value); a majority wins, a tie goes to the chair (you).
//  - budget: a yearly budget that leaves less than 12 months of runway needs the board's vote (12–18 months of runway
//    is the usual minimum before raising again).
//  - the CEO: when confidence falls below 35 and investors and independents hold most seats, the board votes on
//    bringing in an outside CEO; a warning comes at the meeting before, below 45 (Wasserman 2003, "Founder-CEO
//    succession and the paradox of entrepreneurial success"). The search firm charges a third of the first year's
//    salary (retained executive search).
//  - a sale of a product worth a quarter or more of the company, or of the only live product, and an IPO need the
//    board's approval (sale of essential assets: Spain's Ley de Sociedades de Capital art. 160(f); Delaware §271).
import type { GameState, JobPost } from "./types";
import { dateOf, expireDecisions, feed, fmt$, rng, year } from "./core";
import { feedMsg } from "../i18n/messages";
import { tr } from "../i18n/core";
import { burn, mrr, spend, hqCountry } from "./ledger";
import { NAMES, TOP_MGR, fullName } from "./data/people";
import { valuation } from "./funding";
import { ceoOf } from "./exec";
import { genApp, makePerson, admitDirect } from "./hiring";
import { marketRole } from "./wages";

export type SeatKind = "founder" | "investor" | "independent";
export interface Seat {
  n: string;
  k: SeatKind;
  /** the fund an investor director represents */
  firm?: string;
}
export interface Board {
  seats: Seat[];
  /** 0–100 */
  conf: number;
  /** the target set at the last meeting */
  target?: { from: number; mrr0: number; mrr: number };
  hist: { d: number; mrr: number; target: number; conf: number }[];
  /** the day of the first priced round */
  since: number;
  warned?: number;
  /** the year whose budget the board has approved */
  budgetOk?: number;
}

const PRICED = ["seed", "A", "B", "C"];
export const kindLabels = (): Record<SeatKind, string> => ({
  founder: tr("Founder"),
  investor: tr("Investor"),
  independent: tr("Independent"),
});

function personName(s: GameState) {
  const r = rng(s),
    cc = s.company ? hqCountry(s) : "ES",
    [first, last] = NAMES[cc] ?? NAMES.ES;
  return fullName(NAMES[cc] ? cc : "ES", r.pick(first), r.pick(last));
}

/** After a round closes: the lead investor takes a seat; independents join from Series B and C. */
export function boardAfterRound(s: GameState, k: string, by: string) {
  if (!PRICED.includes(k)) return;
  if (!s.board) {
    const founders = s.people.filter((p) => p.founder).slice(0, 2);
    s.board = {
      seats: founders.map((p) => ({ n: p.name, k: "founder" as const })),
      conf: 70,
      hist: [],
      since: s.day,
    };
    if (!s.board.seats.length) s.board.seats.push({ n: tr("You"), k: "founder" });
  }
  const b = s.board;
  b.seats.push({ n: personName(s), k: "investor", firm: by });
  if (k === "B" || k === "C") b.seats.push({ n: personName(s), k: "independent" });
  feed(
    s,
    "",
    feedMsg("{{by}} joins your board", { by }),
    feedMsg(
      "Your board now has {{n}} seats: {{v0}} founder, {{v1}} investor and {{v2}} independent. It meets every quarter, sets a revenue target and votes on budgets, the CEO and any sale or IPO: Finance → Investors.",
      { n: b.seats.length, ...counts(b) },
    ),
  );
}
/** [#155] A listed company is run by a board (Spain: Ley de Sociedades de Capital, art. 529 bis), at least half of it
 * independent directors (CNMV Good Governance Code, recommendation 17): a founder who listed without priced rounds gets
 * one, with two independents, so the shareholders' directors hold the majority and can vote on the CEO. */
export function boardAtListing(s: GameState) {
  if (!s.board) {
    const founders = s.people.filter((p) => p.founder).slice(0, 2);
    s.board = { seats: founders.map((p) => ({ n: p.name, k: "founder" as const })), conf: 70, hist: [], since: s.day };
    if (!s.board.seats.length) s.board.seats.push({ n: tr("You"), k: "founder" });
  }
  const b = s.board;
  let added = 0;
  while (b.seats.filter((x) => x.k === "independent").length * 2 < b.seats.length || !outsideControl(b)) {
    b.seats.push({ n: personName(s), k: "independent" });
    added++;
  }
  if (added)
    feed(
      s,
      "",
      feedMsg("Independent directors join your board"),
      feedMsg(
        "A listed company answers to its shareholders: your board now has {{n}} seats, {{v2}} of them independent. It meets every quarter, sets a revenue target and votes on budgets, the CEO and any sale: Finance → Investors.",
        { n: b.seats.length, ...counts(b) },
      ),
    );
}
const counts = (b: Board) => ({
  v0: b.seats.filter((x) => x.k === "founder").length,
  v1: b.seats.filter((x) => x.k === "investor").length,
  v2: b.seats.filter((x) => x.k === "independent").length,
});
/** Investors and independents hold most seats. */
export const outsideControl = (b: Board) => b.seats.filter((x) => x.k !== "founder").length > b.seats.length / 2;

/** A board vote: founders for, the others for with probability p. Ties go to the chair. */
export function vote(s: GameState, p: number): { yes: number; no: number; pass: boolean } {
  const b = s.board!;
  const r = rng(s);
  let yes = 0;
  for (const x of b.seats) if (x.k === "founder" || r.chance(Math.min(0.97, Math.max(0.03, p)))) yes++;
  const no = b.seats.length - yes;
  return { yes, no, pass: yes >= no };
}

/** Saves from before #27 that raised a priced round get the board those rounds would have formed. */
function rebuild(s: GameState) {
  const priced = (s.rounds ?? []).filter((r) => PRICED.includes(r.k));
  if (!priced.length) return;
  s.board = {
    seats: s.people
      .filter((p) => p.founder)
      .slice(0, 2)
      .map((p) => ({ n: p.name, k: "founder" as const })),
    conf: 70,
    hist: [],
    since: priced[0].day,
  };
  for (const r of priced) {
    s.board.seats.push({ n: personName(s), k: "investor", firm: r.by });
    if (r.k === "B" || r.k === "C") s.board.seats.push({ n: personName(s), k: "independent" });
  }
}

/** The yearly growth investors expect, by years since the first priced round (T2D3). */
export const expectedGrowth = (years: number) => (years < 2 ? 3 : 2);
/** Months of money if running costs were `monthly` (today's by default). */
export const runwayMonths = (s: GameState, monthly = burn(s)) => Math.min(99, runway(s, monthly - burn(s)));

/** Monthly, after the books close: a board meeting when a quarter has ended. */
export function boardMonth(s: GameState) {
  if (!s.board) rebuild(s);
  const b = s.board;
  if (!b || dateOf(s).getMonth() % 3 !== 0) return;
  const now = mrr(s),
    t = b.target;
  if (t) {
    const score = Math.min(1, now / Math.max(1, t.mrr)) * 100 * (runwayMonths(s) < 6 ? 0.5 : 1);
    b.conf = Math.round(0.6 * b.conf + 0.4 * score);
    b.hist = [...b.hist, { d: s.day, mrr: Math.round(now), target: Math.round(t.mrr), conf: b.conf }].slice(-12);
  }
  const yrs = (s.day - b.since) / 365,
    q = Math.pow(expectedGrowth(yrs), 1 / 4),
    next = Math.round(Math.max(now, 1000) * q);
  b.target = { from: s.day, mrr0: Math.round(now), mrr: next };
  const met = t ? now >= t.mrr : null;
  feed(
    s,
    met === false ? "bad" : "",
    feedMsg("Board meeting: confidence {{v0}}/100", { v0: b.conf }),
    met == null
      ? feedMsg("The board's first target: MRR {{v0}} by next quarter.", { v0: fmt$(next) })
      : feedMsg("MRR {{v0}} against a target of {{v1}} ({{v2}}). Next quarter's target: {{v3}}.", {
          v0: fmt$(now),
          v1: fmt$(t!.mrr),
          v2: feedMsg(met ? "met" : "missed"),
          v3: fmt$(next),
        }),
  );
  budgetVote(s);
  ceoVote(s);
}

function budgetVote(s: GameState) {
  const b = s.board!,
    y = year(s),
    bud = s.budget && s.budget.y === y ? s.budget : null;
  if (!bud || b.budgetOk === y) return;
  const monthly = Object.values(bud.lines).reduce((a, v) => a + v, 0),
    rw = runwayMonths(s, monthly);
  if (rw >= 12) {
    b.budgetOk = y;
    return;
  }
  const v = vote(s, b.conf / 100);
  if (v.pass) {
    b.budgetOk = y;
    feed(
      s,
      "",
      feedMsg("The board approved your budget, {{v0}}–{{v1}}", { v0: v.yes, v1: v.no }),
      feedMsg("It leaves {{v0}} months of runway.", { v0: Math.round(rw) }),
    );
  } else {
    b.conf = Math.max(0, b.conf - 5);
    feed(
      s,
      "bad",
      feedMsg("The board rejected your budget, {{v0}}–{{v1}}", { v0: v.yes, v1: v.no }),
      feedMsg(
        "At {{v0}} a month it leaves only {{v1}} months of runway; they want at least 12. Cut it (Finance → Budget) or raise money, and they'll vote again next quarter.",
        { v0: fmt$(monthly), v1: Math.round(rw) },
      ),
    );
  }
}

function ceoVote(s: GameState) {
  const b = s.board!;
  if (!outsideControl(b) || b.conf >= 45) return;
  if (b.conf >= 35 || b.warned == null) {
    b.warned = s.day;
    feed(
      s,
      "bad",
      feedMsg("The board is losing patience"),
      feedMsg("Confidence is {{v0}}/100. Below 35, and with investors holding most seats, they can vote to bring in an outside CEO.", {
        v0: b.conf,
      }),
    );
    return;
  }
  const v = vote(s, b.conf / 100);
  if (v.pass) return;
  replaceCeo(s, v);
}

/** The board appoints an outside CEO through a search firm; a hired CEO they replace is let go. */
export function replaceCeo(s: GameState, v: { yes: number; no: number }) {
  const b = s.board!;
  const old = ceoOf(s);
  if (old) {
    recordExit(s, old, "let go", { pay: old.salary / Math.max(1, localMarket(s, old)) });
    s.people = s.people.filter((p) => p !== old);
    expireDecisions(s);
    dropRefs(s, old); // [#212]
    departureNews(s, old, feedMsg("The board replaced them as CEO."));
  }
  const team = s.teams[0]?.id ?? "";
  const job = {
    id: "board",
    role: "ceo",
    lvl: TOP_MGR,
    sal: 0,
    remote: "onsite",
    lang: "",
    chan: "recruiter",
    team,
    mgr: true,
    posted: s.day,
    apps: [],
  } as unknown as JobPost;
  const a = genApp(s, job),
    sal = Math.max(a.ask, marketRole(s, { cc: hqCountry(s) }, "ceo", TOP_MGR, s.day, false, true));
  const p = makePerson(s, a, "ceo", sal);
  admitDirect(s, p, TOP_MGR);
  spend(s, "Recruiting|Recruiter fees", Math.round((sal * 12) / 3), `Executive search for a CEO (${p.name})`);
  b.conf = 60;
  b.warned = undefined;
  feed(
    s,
    "bad",
    feedMsg("The board voted {{v0}}–{{v1}} to bring in a new CEO", { v0: v.no, v1: v.yes }),
    old
      ? feedMsg("{{name}} is your new CEO, replacing {{old}}. You stay on as a founder in your own role. The search firm charged {{v2}}.", {
          name: p.name,
          old: old.name,
          v2: fmt$(Math.round((sal * 12) / 3)),
        })
      : feedMsg("{{name}} is your new CEO. You stay on as a founder in your own role. The search firm charged {{v2}}.", {
          name: p.name,
          v2: fmt$(Math.round((sal * 12) / 3)),
        }),
  );
}

/** A product sale the board must approve: a quarter or more of the company's value, or the only live product. */
export function saleNeedsBoard(s: GameState, productId: string, price: number) {
  if (!s.board) return false;
  const live = s.products.filter((p) => p.stage !== "dev" && !p.closing);
  return price >= 0.25 * valuation(s) || (live.length === 1 && live[0].id === productId);
}
/** The board's vote on a sale; the premium over the broker's value sways investors. */
export function saleVote(s: GameState, price: number, fair: number) {
  return vote(s, s.board!.conf / 100 + (price / Math.max(1, fair) - 1));
}
