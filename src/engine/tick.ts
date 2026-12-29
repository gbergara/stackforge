import { oneTopSeat } from "./people";
import { layoffTick } from "./layoffs";
import { uniqueTeamNames } from "./teamNames";
import { syncSkills } from "./data/skills";
import { stallMonth } from "./migration";
import { reputationDay } from "./reputation";
import { feedMsg } from "../i18n/messages";
import { familyTick } from "./family";
import { discoveryTick } from "./discovery";
import { workCountry } from "./ledger";
import { warMonth, warRussia } from "./war";
import { privacyMonth } from "./privacy";
import { endingTick } from "./ending";
import { boardMonth } from "./board";
import { marketDay } from "./market";
import { agentsDay } from "./agents";
import { CNAME } from "./data/people";
import { founderRoleTick } from "./exec";
import { insolvencyMonth, insolvencyDay } from "./insolvency";
import { employmentMonth, freelanceNotices } from "./employment";
import { allHandsTick } from "./allhands";
import { orgsTick } from "./orgs";
import { subsMonth, dealsMonth } from "./acquisitions";
import { execQuarter, execMonth, execWeek, latchSteps } from "./exec";
import { worldMonth } from "./ranking";
import { boomerangMonth } from "./boomerang";
import { rivalsMonth } from "./rivals";
import { foundersMonth, suitsTick } from "./founders";
import { propHistTick } from "./prophist";
import { expireDecisions } from "./core";
import { budgetTick } from "./budget";
import { poachTick } from "./poach";
import { payReviewTick } from "./payreview";
import { sunsetTick } from "./sunset";
import { wageTick } from "./wages";
import { founderSeat, relocTick } from "./relocation";
import { relocReviewTick } from "./relocationReview";
import { footprintReviewTick } from "./footprintReview";
// One simulated day. The order matters: people's hours → work → markets → money → news.
import { fundingTick } from "./funding";
import type { GameState } from "./types";
import { rng, dateOf } from "./core";
import { bookMonth, stmtBegin, stmtEnd } from "./statement";
import { noticeTick } from "./jobContract";
import { fatigueTick, learnTick, moraleAndCareers, depart } from "./people";
import { allocateDay } from "./work";
import { productDay } from "./products";
import { launchReadinessTick } from "./launchAdvice";
import { peopleOpsTick } from "./hr";
import { pulseTick } from "./pulse";
import { contractsTick, employmentTick, offerMarket, autoClientsTick, receivablesTick } from "./contracts";
import { autoOutsourcingTick } from "./outsourcing";
import { staffingTick } from "./staffing";
import { jobsTick, inboundTick, internTick } from "./hiring";
import { leadershipTick } from "./leadership";
import { vacationTick } from "./vacation";
import { careerTick } from "./career";
import { incorpTick } from "./incorporation";
import { bankTick } from "./banks";
import { gestoriaTick } from "./gestoria";
import { eresTick } from "./eresidency";
import { permitTick } from "./permitTick";
import { macroTick } from "./macro";
import { personalTick } from "./people";
import { loanPayments, loanTick } from "./finance";
import { accrueDay, closeMonth, mrr } from "./ledger";
import { feed } from "./core";
import { officeTick, officeMonthEnd } from "./offices";
import { officeAdviceTick } from "./officeAdvice";
import { foldWork } from "./life";
import { taxTick } from "./tax";

/** [#98] a day, watched by the statement: last month's small flows are booked on the 1st, and every change to your
 * account during the day is explained by a line or a bucket */
export function tick(s: GameState) {
  oneTopSeat(s); // one CTO, one CFO…, whatever path made a second
  uniqueTeamNames(s); // [Run4] payroll lines are booked by team name: no two teams share one
  for (const p of s.people) syncSkills(p); // [#183] whatever changed an older skill value yesterday moves the thirteen
  s.day++;
  if (dateOf(s).getDate() === 1) bookMonth(s);
  stmtBegin(s);
  try {
    return tickDay(s);
  } finally {
    stmtEnd(s);
  }
}
/** [M123] companies in other countries whose papers are ready today */
export function entitiesReady(s: GameState) {
  for (const e of s.entities ?? [])
    if (e.kind === "sub" && e.ready === s.day)
      feed(
        s,
        "good",
        feedMsg("Your {{v0}} subsidiary is ready", { v0: CNAME[e.cc] ?? e.cc }),
        feedMsg(
          "You can now employ people there directly, with local contracts. Company → Employment: move EOR staff or contractors there to save fees and risk.",
        ),
      );
}
/** a warning the day the money runs out, and today's point on the charts */
export function dayEnd(s: GameState) {
  if (s.cash < 0 && s.hist.cash[s.hist.cash.length - 1] >= 0)
    feed(
      s,
      "bad",
      feedMsg("You're out of money"),
      s.company ? feedMsg("Cut costs, take client work, or borrow to stay alive.") : feedMsg("Take a freelance gig fast."),
    );
  s.hist.cash.push(Math.round(s.cash));
  s.hist.mrr.push(mrr(s));
  s.hist.users.push(Math.round(s.products.reduce((a, p) => a + p.users, 0)));
  for (const k of ["cash", "mrr", "users"] as const) if (s.hist[k].length > 180) s.hist[k].shift();
}
function tickDay(s: GameState) {
  const r = rng(s);
  fatigueTick(s, r);
  allocateDay(s);
  for (const p of s.products) {
    productDay(s, p);
    launchReadinessTick(s, p);
  }
  reputationDay(s); // [#137]
  sunsetTick(s);
  suitsTick(s);
  endingTick(s);
  familyTick(s);
  discoveryTick(s);
  warRussia(s, (p) => workCountry(s, p) === "RU");
  wageTick(s);
  payReviewTick(s);
  poachTick(s);
  founderSeat(s);
  contractsTick(s);
  freelanceNotices(s); // [#221]
  offerMarket(s);
  autoClientsTick(s);
  autoOutsourcingTick(s);
  staffingTick(s); // [#266] staffing agreements
  boomerangMonth(s);
  receivablesTick(s);
  fundingTick(s);
  marketDay(s);
  employmentTick(s);
  noticeTick(s); // [#95] your last day after handing in your notice
  jobsTick(s);
  inboundTick(s);
  internTick(s);
  loanTick(s);
  learnTick(s);
  moraleAndCareers(s);
  layoffTick(s); // [#355]
  leadershipTick(s);
  orgsTick(s);
  vacationTick(s);
  careerTick(s);
  incorpTick(s); // [M145] registration steps
  bankTick(s); // [M146] bank fees, mergers, Finance's choice
  gestoriaTick(s); // [M147] tax returns: Finance, your accountant, or you
  eresTick(s); // [M148] e-Residency card, the yearly legal address
  permitTick(s); // [#18] work permits decided today, EU accessions
  peopleOpsTick(s); // [#257] monthly People Ops retention warning
  pulseTick(s); // [#248] monthly company pulse summary
  relocTick(s); // [#18] held relocations: free desks, new local offices or expiry
  relocReviewTick(s); // [#280] quarterly C-level relocation review
  footprintReviewTick(s); // [#279] CFO footprint / integration review
  macroTick(s);
  personalTick(s);
  taxTick(s);
  officeTick(s);
  officeAdviceTick(s); // [#315] office-space shortage advice by People + CFO
  propHistTick(s);
  accrueDay(s);
  const closed = closeMonth(s);
  latchSteps(s);
  execWeek(s); // [#357]
  if (closed) {
    loanPayments(s);
    officeMonthEnd(s);
    rivalsMonth(s);
    foundersMonth(s);
    warMonth(s, (p) => workCountry(s, p) === "UA");
    privacyMonth(s);
    stallMonth(s);
    subsMonth(s);
    worldMonth(s);
    dealsMonth(s);
    execQuarter(s);
    boardMonth(s);
    execMonth(s);
    allHandsTick(s);
    insolvencyMonth(s);
    employmentMonth(s, (p, why) => depart(s, p.id, why));
  }
  insolvencyDay(s);
  agentsDay(s); // [M125]
  entitiesReady(s); // [M123]
  founderRoleTick(s);
  budgetTick(s, closed);
  expireDecisions(s); // close decisions whose target changed/gone (also weekly age/expiry logic inside)
  foldWork(s);
  dayEnd(s);
  s.draws = r.draws;
  void dateOf;
}
