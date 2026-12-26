// [#280] Periodic relocation review from a C-level (CFO, else COO, else Head of People): high-salary staff the
// company could move to a cheaper country where it already has an office. Reuses the existing relocation model
// (Sjaastad 1962; Mincer 1978; DaVanzo 1983; Dustmann 2003): fair moving salary keeps the same position against
// the local market, acceptance follows relocP, costs are relocCost plus permit fees. Ranking is expected three-year
// net saving, discounted by the advisor's estimate of acceptance (noisy when the advisor's skill is low).
import type { GameState, Person, RoleId } from "./types";
import { cityById } from "./data/offices";
import { isManagement, roleOf } from "./data/people";
import { firmLang } from "./data/localFirms";
import { feed, firstName, fmt$ } from "./core";
import { fmtRev } from "./ranking";
import { feedMsg } from "../i18n/messages";
import { tr } from "../i18n/core";
import { clamp } from "./models";
import { hashGauss, leaderSkill, seatHolder } from "./exec";
import { marketRole } from "./wages";
import { localMarket, quitHazard } from "./people";
import { deskNeed, officeCap, desksUsed, officeMonthly, roomIn } from "./offices";
import { fairOffer, homeTie, livesIn, needsMove, relocCost, relocP, roots } from "./relocation";
import { moveNeed, permitFor } from "./permits";
import { engOf, hasEntity } from "./ledger";
import { FEATURES } from "./features";

export const RELOC_REVIEW_DAYS = 91;
export const RELOC_REVIEW_SKIP_DAYS = 182;
export const RELOC_DISMISS_DAYS = 365;
export const RELOC_REFUSAL_DAYS = 365;
export const RELOC_MAX_CANDIDATES = 4;
export const RELOC_MAX_PAYBACK = 36;

export interface RelocReviewState {
  /** day the last periodic review ran */
  last?: number;
  /** "hide all" until this day */
  hiddenUntil?: number;
  /** `${pid}|${officeId}` → day dismissed */
  dismissed?: Record<string, number>;
}
export type RelocConfidence = "confident" | "fairly sure" | "a hunch";
export type RelocRisk = "low" | "medium" | "high";
export type RelocFlag =
  | "strongRoots"
  | "leavingHome"
  | "goingHome"
  | "language"
  | "localRole"
  | "clientWork"
  | "lowMorale"
  | "lastDesk"
  | "underusedOrigin"
  | "contractor"
  | "permit"
  | "highOdds"
  | "lowOdds"
  | "flightRisk"
  | "leaseSoon";

export interface RelocPermitInfo {
  route: string;
  days: number;
  fee: number;
  refuse: number;
}

export interface RelocCandidate {
  pid: string;
  officeId: string;
  /** source office the person sits in (undefined for remote staff) */
  fromOfficeId?: string;
  name: string;
  role: RoleId;
  fromCity: string | null;
  fromCc: string;
  destCity: string;
  destCc: string;
  salary: number;
  marketNow: number;
  marketThere: number;
  offer: number;
  savingMonth: number;
  savingYear: number;
  relocCost: number;
  permit?: RelocPermitInfo;
  oneTime: number;
  paybackMonths: number;
  /** true acceptance probability from the relocation model */
  acceptP: number;
  /** the advisor's estimate (noisy when their skill is low) */
  estAccept: number;
  risk: RelocRisk;
  roots: number;
  homeTie: number;
  flags: RelocFlag[];
  score: number;
  deskNeeded: number;
  freeDesks: number;
  deskCost: number;
  leaseTo?: number;
}

export interface RelocReview {
  advisor: Person;
  seatKey: "finance" | "coo" | "people";
  seat: string;
  skill: number;
  confidence: RelocConfidence;
  day: number;
  candidates: RelocCandidate[];
  totalSavingYear: number;
  totalOneTime: number;
  totalPaybackMonths: number;
}

const LOCAL_ROLE = new Set(["sales", "support", "marketing", "people", "legal", "finance"]);
const reviewKey = (pid: string, officeId: string) => `${pid}|${officeId}`;
const confidenceOf = (skill: number): RelocConfidence => (skill >= 75 ? "confident" : skill >= 50 ? "fairly sure" : "a hunch");

/** CFO first, then COO, then Head of People: whoever holds one of those seats advises on moves. */
export function relocAdvisor(s: GameState): { p: Person; seatKey: "finance" | "coo" | "people"; seat: string } | null {
  if (!s.company) return null;
  for (const [seatKey, seat] of [
    ["finance", "CFO"],
    ["coo", "COO"],
    ["people", "Head of People"],
  ] as const) {
    const h = seatHolder(s, seatKey);
    if (h.who) return { p: h.who, seatKey, seat };
  }
  return null;
}

/** All worthwhile cross-border moves from a C-level's view, before choosing the top few and applying desk capacity. */
export function relocationCandidates(s: GameState, skill: number, advisorId: string): RelocCandidate[] {
  if (!FEATURES.cfoRelocationAdvice) return [];
  const dismissed = s.relocReview?.dismissed ?? {},
    raw: RelocCandidate[] = [];
  for (const p of s.people) {
    if (p.founder || p.notice || p.id === advisorId) continue;
    if (permitFor(s, p.id) || s.relocHolds?.some((h) => h.pid === p.id)) continue;
    if (p.relocNo != null && s.day - p.relocNo < RELOC_REFUSAL_DAYS) continue; // don't re-ask someone who refused
    if (p.relocAsk != null && s.day - p.relocAsk < 30) continue;
    const fromCity = livesIn(s, p),
      fromCc = fromCity ? cityById(fromCity).cc : p.cc,
      marketNow = localMarket(s, p),
      need = deskNeed(p.mode === "remote" ? "onsite" : p.mode);
    for (const o of s.offices) {
      const destCc = cityById(o.city).cc;
      if (destCc === fromCc || o.sublet?.whole) continue; // another country, not let to a tenant
      if (!needsMove(s, p, o.id) || roomIn(s, o) < need - 1e-9) continue;
      const key = reviewKey(p.id, o.id);
      if (dismissed[key] != null && s.day - dismissed[key] < RELOC_DISMISS_DAYS) continue;
      if (engOf(s, p) === "employee" && !hasEntity(s, destCc, false)) continue;
      const offer = fairOffer(s, p, o.id);
      if (!(offer > 0)) continue;
      const savingMonth = p.salary - offer;
      if (savingMonth < 50) continue;
      const move = moveNeed(s, p, destCc, offer),
        permit = move ? { route: move.route.name, days: move.days, fee: move.fee, refuse: move.refuse } : undefined,
        cost = relocCost(s, p, o.id, offer),
        oneTime = cost + (permit?.fee ?? 0);
      const paybackMonths = Math.ceil(oneTime / savingMonth);
      if (paybackMonths > RELOC_MAX_PAYBACK) continue;
      const acceptP = relocP(s, p, o.id, offer),
        noise = hashGauss(`${Math.floor(s.day / RELOC_REVIEW_DAYS)}:${key}:relocReview`),
        estAccept = clamp(acceptP * Math.exp(0.35 * (1 - skill / 100) * noise), 0.01, 0.99),
        savingYear = savingMonth * 12,
        score = savingYear * estAccept * 3 - oneTime;
      if (score <= 0) continue;
      const rts = roots(s, p),
        tie = homeTie(s, p, o.city),
        flags: RelocFlag[] = [];
      if (rts >= 0.55) flags.push("strongRoots");
      if (tie < 0) flags.push("leavingHome");
      if (tie > 0) flags.push("goingHome");
      if (firmLang(destCc) !== firmLang(p.cc)) flags.push("language");
      if (LOCAL_ROLE.has(roleOf(p.role).d)) flags.push("localRole");
      const team = s.teams.find((t) => t.members.includes(p.id));
      if (team?.focus === "clients" || team?.duties?.includes("clients")) flags.push("clientWork");
      if (p.morale < 50) flags.push("lowMorale");
      if (roomIn(s, o) - need < 0.5) flags.push("lastDesk");
      if (engOf(s, p) !== "employee") flags.push("contractor");
      if (permit) flags.push("permit");
      if (acceptP >= 0.7) flags.push("highOdds");
      else if (acceptP < 0.4) flags.push("lowOdds");
      const src = s.offices.find((x) => x.id === (p.office ?? s.hq));
      if (src && s.offices.length > 1) {
        const cap = officeCap(s, src);
        if (cap > 0 && desksUsed(s, src) / cap < 0.4) flags.push("underusedOrigin");
      }
      const quit12 = 1 - Math.pow(1 - quitHazard(s, p), 12);
      if (quit12 >= 0.25) flags.push("flightRisk");
      if (o.leaseTo != null && o.leaseTo - s.day < 180) flags.push("leaseSoon");
      const risky = flags.some((f) =>
        ["strongRoots", "leavingHome", "language", "localRole", "clientWork", "lowMorale", "lowOdds", "flightRisk", "leaseSoon"].includes(
          f,
        ),
      );
      const risk: RelocRisk =
        estAccept < 0.4 || (flags.includes("strongRoots") && flags.includes("leavingHome"))
          ? "high"
          : estAccept < 0.65 || risky
            ? "medium"
            : "low";
      raw.push({
        pid: p.id,
        officeId: o.id,
        fromOfficeId: p.mode === "remote" ? undefined : (p.office ?? s.hq),
        name: p.name,
        role: p.role,
        fromCity,
        fromCc,
        destCity: o.city,
        destCc,
        salary: p.salary,
        marketNow,
        marketThere: marketRole(s, { city: o.city }, p.role, p.level, s.day, false, isManagement(p.track, p.level)),
        offer,
        savingMonth,
        savingYear,
        relocCost: cost,
        permit,
        oneTime,
        paybackMonths,
        acceptP,
        estAccept,
        risk,
        roots: rts,
        homeTie: tie,
        flags,
        score,
        deskNeeded: need,
        freeDesks: roomIn(s, o),
        deskCost: Math.round(officeMonthly(s, o) / Math.max(1, o.desks)),
        leaseTo: o.leaseTo,
      });
    }
  }
  raw.sort((a, b) => b.score - a.score || b.savingMonth - a.savingMonth || a.name.localeCompare(b.name));
  return raw;
}

/** The current relocation review, from the company's numbers today. Null until the first review or while hidden. */
export function relocationReview(s: GameState): RelocReview | null {
  if (!FEATURES.cfoRelocationAdvice) return null;
  const st = s.relocReview;
  if (!st || st.last == null) return null;
  if (st.hiddenUntil != null && s.day < st.hiddenUntil) return null;
  const adv = relocAdvisor(s);
  if (!adv) return null;
  const skill = leaderSkill(adv.p);
  const raw = relocationCandidates(s, skill, adv.p.id);
  raw.sort((a, b) => b.score - a.score || b.savingMonth - a.savingMonth || a.name.localeCompare(b.name));
  const used = new Map<string, number>(),
    seen = new Set<string>(),
    candidates: RelocCandidate[] = [];
  for (const c of raw) {
    if (candidates.length >= RELOC_MAX_CANDIDATES) break;
    if (seen.has(c.pid)) continue;
    const o = s.offices.find((x) => x.id === c.officeId);
    if (!o) continue;
    const already = used.get(c.officeId) ?? 0;
    if (roomIn(s, o) - already < c.deskNeeded - 1e-9) continue;
    used.set(c.officeId, already + c.deskNeeded);
    seen.add(c.pid);
    candidates.push(c);
  }
  if (!candidates.length) return null;
  const totalSavingYear = candidates.reduce((a, c) => a + c.savingYear, 0),
    totalOneTime = candidates.reduce((a, c) => a + c.oneTime, 0),
    totalSavingMonth = candidates.reduce((a, c) => a + c.savingMonth, 0);
  return {
    advisor: adv.p,
    seatKey: adv.seatKey,
    seat: adv.seat,
    skill,
    confidence: confidenceOf(skill),
    day: st.last,
    candidates,
    totalSavingYear,
    totalOneTime,
    totalPaybackMonths: totalSavingMonth > 0 ? Math.ceil(totalOneTime / totalSavingMonth) : 0,
  };
}

/** Quarterly: a C-level reviews relocations and, if there is a worthwhile move, sends one mail (not a daily nag). */
export function relocReviewTick(s: GameState) {
  if (!FEATURES.cfoRelocationAdvice) return;
  if (!s.company) return;
  const st = (s.relocReview ??= {});
  if (st.hiddenUntil != null && s.day < st.hiddenUntil) return;
  if (st.last != null && s.day - st.last < RELOC_REVIEW_DAYS) return;
  if (!relocAdvisor(s)) return;
  st.last = s.day;
  const review = relocationReview(s);
  if (!review) return;
  const top = review.candidates[0],
    who = `${firstName(review.advisor)} (${review.seat})`;
  feed(
    s,
    "",
    feedMsg("{{name}}'s relocation review", { name: firstName(review.advisor) }),
    feedMsg(
      "{{who}} suggests {{n}} move{{v1}}: starting with {{person}} to {{city}}, saving ≈{{v2}} a month, payback ≈{{v3}} months. Annual saving if all accepted: {{v4}}; one-time cost {{v5}}. Open Company → Leadership to ask them, dismiss or skip.",
      {
        who,
        n: review.candidates.length,
        v1: review.candidates.length === 1 ? "" : "s",
        person: top.name.split(" ")[0],
        city: tr(cityById(top.destCity).l),
        v2: fmt$(top.savingMonth),
        v3: top.paybackMonths,
        v4: fmtRev(review.totalSavingYear),
        v5: fmt$(review.totalOneTime),
      },
    ),
    undefined,
    feedMsg("{{name}} ({{seat}})", { name: review.advisor.name, seat: review.seat }),
  );
}

/** Dismiss a single suggestion or hide the whole review for six months. */
export function relocReviewAction(s: GameState, op: "skip" | "dismiss", id?: string, office?: string): string {
  if (!FEATURES.cfoRelocationAdvice || !s.company) return "";
  const st = (s.relocReview ??= {});
  if (op === "skip") {
    st.hiddenUntil = s.day + RELOC_REVIEW_SKIP_DAYS;
    st.last = s.day;
    return tr("Relocation reviews hidden for six months.");
  }
  if (id && office) {
    if (!relocationReview(s)?.candidates.some((c) => c.pid === id && c.officeId === office)) return "";
    st.dismissed ??= {};
    st.dismissed[reviewKey(id, office)] = s.day;
    for (const [k, d] of Object.entries(st.dismissed)) if (s.day - d > RELOC_DISMISS_DAYS) delete st.dismissed[k];
    return tr("Suggestion dismissed.");
  }
  return "";
}
