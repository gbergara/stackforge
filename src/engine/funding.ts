import { runway } from "./runway";
import { ownPct } from "./core";
import { feedMsg, type FeedMessage, say } from "../i18n/messages";
import { boardAfterRound, vote } from "./board";
import { investorInterest } from "./eras";
import { tr, kept } from "../i18n/core";
import { fmtK } from "./core";
/** [M70] Venture funding: rounds, term sheets, valuation and dilution, in the investor climate of each year.
 *  - Valuation: ARR × the revenue multiple investors paid that year (bubble 1999–2000, crash 2001–02, 2008–09,
 *    the 2021 peak), never below the round's floor scaled by the climate (Damodaran's revenue multiples;
 *    SaaS EV/Revenue indices). Offers are noisy around fair value (× N(1, 0.12), 0.7–1.4).
 *  - Climate: relative VC activity by year (Crunchbase/PitchBook global deal value; Spain: ASCRI annual reports).
 *    It sets the chance a pitch ends in a term sheet and the round sizes.
 *  - Dilution: post = pre + investment; every holder keeps pre/post of their stake; the new investor gets inv/post.
 *  - Counter at +33% pre-money: they agree ≈30% of the time; walking away blocks pitching for 30 days.
 *  Limited companies (an SL in Spain, OÜ in Estonia, GmbH…) can raise equity; listing on an exchange needs a public company (SA, AS, AG…). */
import type { GameState, Person } from "./types";
import { feed, fmt$, rng, year } from "./core";
import { financing, mrr, preTax } from "./ledger";
import { clamp, logistic } from "./models";
import { listCompany } from "./market";
import { hqCountry } from "./ledger";

export interface RoundDef {
  k: string;
  l: string;
  inv: number;
  floor: number;
}
export const ROUNDS: RoundDef[] = [
  { k: "angel", l: "Angel round", inv: 150_000, floor: 600_000 },
  { k: "seed", l: "Seed", inv: 600_000, floor: 2_500_000 },
  { k: "A", l: "Series A", inv: 4_000_000, floor: 12_000_000 },
  { k: "B", l: "Series B", inv: 15_000_000, floor: 50_000_000 },
  { k: "C", l: "Series C", inv: 40_000_000, floor: 150_000_000 },
  { k: "ipo", l: "IPO", inv: 150_000_000, floor: 800_000_000 },
];
export const CLIMATE: Record<number, [number, string]> = {
  1998: [0.5, kept("Venture capital is scarce outside the US, but the internet is the talk of the town.")],
  1999: [1.1, kept("Dot-com fever: investors fund anything with .com in the name.")],
  2000: [1.3, kept("The bubble's peak. Money is everywhere, until it isn't.")],
  2001: [0.3, kept("The dot-com crash: funds have frozen and want profits.")],
  2002: [0.25, kept("Nuclear winter for startups. Very few deals.")],
  2003: [0.4, kept("Slowly thawing. Investors want revenue.")],
  2004: [0.5, kept("Web 2.0 is stirring.")],
  2005: [0.6, kept("Web 2.0: investors are back, carefully.")],
  2006: [0.7, kept("Social networks are hot.")],
  2007: [0.8, kept("A good year to raise.")],
  2008: [0.5, kept("The financial crisis: rounds are pulled at the last minute.")],
  2009: [0.3, kept("Europe's debt crisis bites. Little money around.")],
  2010: [0.4, kept("Apps and the cloud are attracting money again.")],
  2011: [0.45, kept("European startups look to the US for funding.")],
  2012: [0.4, kept("Southern Europe's credit crunch: angels are cautious.")],
  2013: [0.55, kept("European startup scenes are picking up.")],
  2014: [0.7, kept("Unicorn hunting begins.")],
  2015: [0.85, kept("Plenty of money for growth.")],
  2016: [0.85, kept("Investors want a path to profit.")],
  2017: [0.95, kept("Large funds, large rounds.")],
  2018: [1.0, kept("Record funding.")],
  2019: [1.05, kept("Mega-rounds everywhere.")],
  2020: [1.0, kept("The pandemic: software is booming.")],
  2021: [1.5, kept("Peak frenzy: the easiest year ever to raise.")],
  2022: [0.9, kept("Rates are rising: valuations are falling.")],
  2023: [0.6, kept("Funding winter: profit over growth.")],
  2024: [0.65, kept("AI attracts the money, others struggle.")],
  2025: [0.7, kept("A selective market.")],
};
export const MULT: Record<number, number> = {
  1998: 8,
  1999: 15,
  2000: 20,
  2001: 3,
  2002: 2,
  2003: 3,
  2004: 4,
  2005: 5,
  2006: 5,
  2007: 6,
  2008: 4,
  2009: 3,
  2010: 4,
  2011: 5,
  2012: 4,
  2013: 5,
  2014: 7,
  2015: 8,
  2016: 6,
  2017: 7,
  2018: 8,
  2019: 9,
  2020: 12,
  2021: 18,
  2022: 7,
  2023: 6,
  2024: 6,
  2025: 6,
};
const yr = (s: GameState) => clamp(year(s), 1998, 2025);
export function climate(s: GameState): [number, string] {
  const [base, mood] = CLIMATE[yr(s)];
  return [base * investorInterest(s), mood];
}
export const multiple = (s: GameState) => MULT[yr(s)];
export const arr = (s: GameState) => mrr(s) * 12;
/** What investors would say the company is worth today. */
export const valuation = (s: GameState) => Math.round(Math.max(arr(s) * multiple(s), s.lastPost ?? 0) / 1e4) * 1e4;
export const nextRound = (s: GameState) => ROUNDS.find((r) => !(s.rounds ?? []).some((x) => x.k === r.k)) ?? null;

const hasCFO = (s: GameState) => s.people.some((p) => p.role === "accountant" && p.track === "mgr" && p.level >= 4);
/** Last three closed quarters all in profit. */
export function profitQuarters(s: GameState) {
  const m = s.monthly.slice(-9);
  if (m.length < 9) return 0;
  let n = 0;
  for (let q = 2; q >= 0; q--) {
    const sl = m.slice(q * 3, q * 3 + 3);
    if (sl.reduce((a, x) => a + preTax(x), 0) > 0) n++;
    else break;
  }
  return n;
}
/** What investors want before they take a meeting. */
export function needs(s: GameState, k: string): [FeedMessage, boolean][] {
  const team = s.people.length,
    m = mrr(s),
    form = s.company?.form;
  switch (k) {
    case "angel":
      return [
        [feedMsg("A limited company or a corporation: investors buy shares"), form === "llc" || form === "corp"],
        [feedMsg("A product in development or launched"), s.products.length > 0],
      ];
    // [M120] each test shows where you are now
    case "seed":
      return [
        [feedMsg("{{goal}} MRR (now {{now}})", { goal: "€5k", now: fmtK(m) }), m >= 5000],
        [feedMsg("{{n}} or more people (now {{now}})", { n: 3, now: team }), team >= 3],
      ];
    case "A":
      return [
        [feedMsg("{{goal}} MRR (now {{now}})", { goal: "€50k", now: fmtK(m) }), m >= 50_000],
        [feedMsg("{{n}} or more people (now {{now}})", { n: 8, now: team }), team >= 8],
      ];
    case "B":
      return [
        [feedMsg("{{goal}} ARR (now {{now}})", { goal: "€2M", now: fmtK(m * 12) }), m * 12 >= 2e6],
        [feedMsg("{{n}} or more people (now {{now}})", { n: 25, now: team }), team >= 25],
      ];
    case "C":
      return [[feedMsg("{{goal}} ARR (now {{now}})", { goal: "€10M", now: fmtK(m * 12) }), m * 12 >= 1e7]];
    case "ipo":
      return [
        [feedMsg("{{goal}} ARR (now {{now}})", { goal: "€50M", now: fmtK(m * 12) }), m * 12 >= 5e7],
        [feedMsg("3 profitable quarters in a row"), profitQuarters(s) >= 3],
        [feedMsg("A CFO (Finance Manager or above)"), hasCFO(s)],
        [feedMsg("A corporation (SA): only an SA can list"), form === "corp"],
      ];
  }
  return [];
}
const PICK: Record<string, string[]> = {
  angel: ["Two local angels", "A former telecom executive", "A business angels network"],
  seed: ["Northgate Seed", "Sprout Capital", "Lighthouse Seed", "Faro Ventures"],
  later: ["Ironwood Ventures", "Bluefin Partners", "Cedar Street VC", "Halcyon Fund", "Meseta Capital"],
};

// Each observed signal doubles the odds (game calibration, see Engine → Angel pitches).
// Score one product at a time so an unrelated prototype cannot supply the founder's experience.
function angelPitch(s: GameState, cl: number) {
  const founder = s.people.find((p) => p.founder);
  const repeat = Object.values(s.clients).some((c) => c.gigs >= 2);
  const candidates = s.products.map((product) => {
    const demo = product.stage === "beta" || product.stage === "live";
    const live = product.stage === "live";
    const knows = Object.values(product.tech).some((tech) => tech && founder?.techs.includes(tech));
    return { product, demo, live, knows, score: [demo, live, knows, repeat].filter(Boolean).length };
  });
  const best = candidates.sort((a, b) => b.score - a.score)[0];
  const score = best?.score ?? 0;
  const p = clamp(logistic(Math.log(0.45 / 0.55) + Math.log(cl) + score * Math.log(2)), 0.05, 0.95);
  const hint = !best
    ? tr("Start a product to show investors.")
    : !best.demo
      ? tr("Finish the first version of {{product}} to show a beta demo.", { product: best.product.name })
      : !best.live
        ? tr("Launch {{product}} so investors can see it in use.", { product: best.product.name })
        : !repeat
          ? tr("Complete two contracts for the same client to show repeat business.")
          : !best.knows
            ? tr("Have the founder learn a technology used by {{product}}.", { product: best.product.name })
            : tr("You meet all four criteria. Even a strong pitch can be turned down.");
  const why = tr("{{product}} · {{score}}/4 angel criteria · market ×{{climate}}", {
    product: best?.product.name ?? tr("No product"),
    score,
    climate: cl.toFixed(2),
  });
  return { p, cl, fit: score / 4, bar: 0, why, hint };
}

/** [M120] The chance a pitch ends in a term sheet today, and what sets it. */
export function pitchOdds(s: GameState): { p: number; cl: number; fit: number; bar: number; why: string; hint?: string } | null {
  const r = nextRound(s);
  if (!r) return null;
  const [cl] = climate(s);
  if (r.k === "angel") return angelPitch(s, cl);
  const bar = { seed: 5000, A: 50_000, B: 2e6 / 12, C: 1e7 / 12, ipo: 5e7 / 12 }[r.k as "seed"] || 1;
  const fit = clamp(mrr(s) / bar - 1, 0, 1);
  const p = r.k === "ipo" ? clamp(cl, 0.2, 0.95) : clamp(cl * (0.45 + 0.5 * fit), 0.05, 0.95);
  const why =
    r.k === "ipo"
      ? tr("the market's mood ({{v0}})", { v0: cl })
      : tr("investor climate {{v0}} × (0.45 + 0.5 × traction {{v1}}){{v2}}", {
          v0: cl,
          v1: fit.toFixed(2),
          v2: fit < 1 ? tr(": traction maxes out at MRR {{v0}} (2× the bar)", { v0: fmt$(bar * 2) }) : tr(": traction is maxed"),
        });
  return { p, cl, fit, bar, why };
}
export function pitch(s: GameState): string {
  const r = nextRound(s);
  if (!s.company) return tr("Register a company first.");
  if (!r) return tr("You're already public.");
  if (s.termSheet) return tr("You already have a term sheet on the table.");
  const miss = needs(s, r.k).filter((x) => !x[1]);
  if (miss.length) return tr("Investors want: {{v0}}.", { v0: miss.map((x) => say(x[0])).join(", ") });
  if ((s.pitchAfter ?? 0) > s.day)
    return tr("Investors remember your last pitch. Try again in {{v0}} days.", { v0: s.pitchAfter! - s.day });
  const g = rng(s),
    [cl, mood] = climate(s),
    od = pitchOdds(s)!,
    p = od.p;
  // [M120] every pitch is logged with its odds, so a run of bad luck can be told from a bug
  s.pitches = [...(s.pitches ?? []), { day: s.day, round: r.k, p: Math.round(p * 100) / 100, ok: false }].slice(-30);
  if (!g.chance(p)) {
    s.pitchAfter = s.day + 30;
    if (od.hint)
      return tr("Angels passed ({{chance}}% chance). {{hint}} Try again in 30 days.", { chance: Math.round(p * 100), hint: od.hint });
    return tr("No term sheet this time (the odds were {{v0}}%: {{why}}). {{mood}} Try again in 30 days.", {
      v0: Math.round(p * 100),
      why: od.why,
      mood,
    });
  }
  s.pitches[s.pitches.length - 1].ok = true;
  const by = r.k === "ipo" ? "The stock exchange" : g.pick(PICK[r.k === "angel" ? "angel" : r.k === "seed" ? "seed" : "later"]);
  const inv = Math.round((r.inv * clamp(0.6 + 0.4 * cl, 0.6, 1.4) * g.range(0.85, 1.15)) / 1e4) * 1e4;
  const pre = Math.round((Math.max(r.floor * clamp(cl, 0.4, 1.5), arr(s) * multiple(s)) * clamp(g.gauss(1, 0.12), 0.7, 1.4)) / 1e4) * 1e4;
  s.termSheet = { k: r.k, l: r.l, by, inv, pre, expires: s.day + 14, countered: false };
  feed(
    s,
    "decision",
    feedMsg("{{by}} sent a term sheet", { by }),
    feedMsg("{{l}}: {{v1}} at {{v2}} pre-money, for {{v3}}% of the company. It expires in 14 days: Finance → Investors.", {
      l: r.l,
      v1: fmt$(inv),
      v2: fmt$(pre),
      v3: Math.round((100 * inv) / (pre + inv)),
    }),
  );
  return tr("{{by}} sent a term sheet.", { by });
}
const COLORS = ["#a98bff", "#5ad49a", "#ff8f6b", "#f2c94c", "#ff6b9e", "#8fb3ff", "#5fd3e6"];
export function termSheet(s: GameState, a: "accept" | "counter" | "walk"): string {
  const o = s.termSheet;
  if (!o) return "";
  if (a === "walk") {
    s.termSheet = undefined;
    s.pitchAfter = s.day + 30;
    return tr("You walked away. {{by}} may fund a rival instead.", { by: o.by });
  }
  if (a === "counter") {
    if (o.countered) return "";
    o.countered = true;
    if (rng(s).chance(0.3)) {
      o.pre = Math.round((o.pre * 4) / 3 / 1e4) * 1e4;
      return tr("{{by}} agreed to {{v1}} pre-money.", { by: o.by, v1: fmt$(o.pre) });
    }
    return tr("{{by}} declined. The original offer stands.", { by: o.by });
  }
  // [#27] listing needs the board's approval
  if (o.k === "ipo" && s.board) {
    const v = vote(s, s.board.conf / 100);
    if (!v.pass) {
      s.termSheet = undefined;
      s.pitchAfter = s.day + 90;
      return tr("The board voted {{v0}}–{{v1}} against listing now. Raise their confidence and try again in 90 days.", {
        v0: v.no,
        v1: v.yes,
      });
    }
  }
  const post = o.pre + o.inv,
    f = o.pre / post;
  s.cap = (s.cap ?? [{ n: "You", pct: 100, color: COLORS[0] }]).map((x) => ({ ...x, pct: +(x.pct * f).toFixed(2) }));
  s.cap.push({
    n: o.k === "ipo" ? "Public shareholders" : o.by,
    pct: +((100 * o.inv) / post).toFixed(2),
    color: COLORS[s.cap.length % COLORS.length],
  });
  (s.rounds ??= []).push({ k: o.k, l: o.l, day: s.day, inv: o.inv, pre: o.pre, by: o.by });
  s.lastPost = post;
  boardAfterRound(s, o.k, o.by);
  financing(s, `Financing|${o.l}`, o.inv, `${o.by}: ${fmt$(o.inv)} at ${fmt$(o.pre)} pre-money`);
  s.termSheet = undefined;
  if (o.k === "ipo") listCompany(s, post, hqCountry(s));
  feed(
    s,
    "good",
    feedMsg("{{l}} closed", { l: feedMsg(o.l) }),
    feedMsg("+{{v0}} from {{by}}. They now own {{v2}}% of the company; you keep {{v3}}%.", {
      v0: fmt$(o.inv),
      by: o.by,
      v2: ownPct((100 * o.inv) / post),
      v3: ownPct(s.cap[0].pct),
    }),
  );
  return tr("{{l}} closed: +{{v1}}.", { l: o.l, v1: fmt$(o.inv) });
}
/** Term sheets expire. */
export function fundingTick(s: GameState) {
  if (s.termSheet && s.day >= s.termSheet.expires) {
    feed(s, "bad", feedMsg("{{by}}'s term sheet expired", { by: s.termSheet.by }), feedMsg("You can pitch again in 30 days."));
    s.termSheet = undefined;
    s.pitchAfter = s.day + 30;
  }
}

/** [M120] Months until MRR reaches a target at the recent growth rate (compound, from the last 6 closed months). */
export function monthsTo(s: GameState, targetMrr: number): number | null {
  const m = mrr(s);
  if (m >= targetMrr) return 0;
  const h = s.monthly
    .slice(-7)
    .map((x) => x.mrr ?? 0)
    .filter((x) => x > 0);
  if (h.length < 3 || m <= 0) return null;
  const g = Math.pow(h[h.length - 1] / h[0], 1 / (h.length - 1)) - 1;
  return g > 0.002 ? Math.ceil(Math.log(targetMrr / m) / Math.log(1 + g)) : null;
}
/** [M120] Your CFO's (or CEO's) recommendation on the next round. They read the funding climate and your runway
 * through noise that shrinks with skill (σ = 0.25·(1 − skill/100) on the climate), so a weak adviser can misjudge it.
 * Raise when you qualify and the climate is fair (≥ 0.6) or money is short (< 12 months); else wait for a better
 * climate unless runway forces it. Not qualified yet: what's missing and when growth gets you there. */
export function fundingAdvice(
  s: GameState,
): { who: Person; title: FeedMessage; text: FeedMessage; raise: boolean; level: "good" | "warn" | "tip" } | null {
  const r = nextRound(s);
  if (!r || !s.company) return null;
  const cfo = s.people.find((p) => !p.founder && p.role === "accountant" && p.track === "mgr" && p.level >= 4);
  const ceo = s.people.find((p) => p.role === "ceo" && !p.founder);
  const who = cfo ?? ceo;
  if (!who) return null;
  const skill = who === ceo ? 0.5 * who.sk[3] + 0.5 * who.sk[2] : 0.5 * who.sk[3] + 0.5 * (who.lead ?? 0);
  const [cl] = climate(s),
    seen = cl * Math.exp(0.25 * (1 - skill / 100) * hashG(`${s.day >> 5}:${who.id}:fund`));
  const run = Math.min(99, runway(s)),
    ok = needs(s, r.k).every((x) => x[1]);
  const name = `${who.name.split(" ")[0]} (${who === ceo ? "CEO" : "CFO"})`;
  if (ok) {
    const rich = run >= 24 && s.cash > r.inv; // [#352] two years of money and more than the round brings: nothing to raise for
    const raise = !rich && (seen >= 0.6 || run < 12);
    return {
      who,
      raise,
      level: raise ? "good" : "tip",
      title: raise
        ? feedMsg("{{name}} recommends raising the {{l}} now", { name, l: r.l })
        : feedMsg("{{name}} suggests waiting before the {{l}}", { name, l: r.l }),
      text: raise
        ? feedMsg(
            "You qualify. {{v0}} Roughly {{v1}} at a valuation near {{v2}}. About {{v3}}% of pitches get a term sheet: expect to try more than once. Pitch in Finance → Investors.",
            {
              v0:
                run < 12
                  ? feedMsg("With {{v0}} months of runway, money first.", { v0: run.toFixed(1) })
                  : feedMsg("Investors are {{v0}} this year.", { v0: seen >= 1 ? "keen" : "open" }),
              v1: fmtK(r.inv),
              v2: fmtK(Math.max(r.floor * Math.min(1.5, Math.max(0.4, cl)), valuation(s))),
              v3: Math.round((pitchOdds(s)?.p ?? 0) * 100),
            },
          )
        : rich
          ? feedMsg("You qualify, but the company has more money than this round would bring. Raising now only gives shares away.")
          : feedMsg(
              "You qualify, but the market for funding looks cold this year and you have {{v0}}. A better climate means a better price and less of the company given away.",
              { v0: run >= 99 ? feedMsg("no money worries") : feedMsg("{{v0}} months of runway", { v0: run.toFixed(0) }) },
            ),
    };
  }
  const miss = needs(s, r.k)
    .filter((x) => !x[1])
    .map((x) => x[0]);
  const arrNeed =
    r.k === "B" ? 2e6 / 12 : r.k === "C" ? 1e7 / 12 : r.k === "ipo" ? 5e7 / 12 : r.k === "A" ? 50_000 : r.k === "seed" ? 5000 : 0;
  const t = arrNeed ? monthsTo(s, arrNeed) : null;
  return {
    who,
    raise: false,
    level: "tip",
    title: feedMsg("{{name}} on the {{l}}: not yet", { name, l: r.l }),
    text: feedMsg("Still missing: {{v0}}.{{v1}}", {
      v0: miss.reduce((a, b) => feedMsg("{{a}}; {{b}}", { a, b })),
      v1:
        t != null && t > 0
          ? feedMsg(" At the recent growth, revenue gets there in about {{t}} month{{v1}}.", { t, v1: t === 1 ? "" : "s" })
          : arrNeed
            ? feedMsg(" Recurring revenue isn't growing fast enough to get there on its own: grow it first.")
            : "",
    }),
  };
}
const hashG = (k: string) => {
  let h = 2166136261;
  for (const c of k) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const u = (((h >>> 0) % 1e6) + 0.5) / 1e6,
    v = (((Math.imul(h, 2654435761) >>> 0) % 1e6) + 0.5) / 1e6;
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
};

/** [M120] The next round's tests as progress: label, now, target, unit ("€" or ""). */
export function roundProgress(s: GameState, k: string): { l: string; now: number; need: number; money: boolean }[] {
  const m = mrr(s),
    n = s.people.length;
  switch (k) {
    case "seed":
      return [
        { l: "MRR", now: m, need: 5000, money: true },
        { l: "People", now: n, need: 3, money: false },
      ];
    case "A":
      return [
        { l: "MRR", now: m, need: 50_000, money: true },
        { l: "People", now: n, need: 8, money: false },
      ];
    case "B":
      return [
        { l: "ARR (MRR × 12)", now: m * 12, need: 2e6, money: true },
        { l: "People", now: n, need: 25, money: false },
      ];
    case "C":
      return [{ l: "ARR (MRR × 12)", now: m * 12, need: 1e7, money: true }];
    case "ipo":
      return [{ l: "ARR (MRR × 12)", now: m * 12, need: 5e7, money: true }];
  }
  return [];
}
