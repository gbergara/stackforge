import { tr } from "../i18n/core";
import { feedMsg } from "../i18n/messages";
import type { Action } from "./actions";
import { feed } from "./core";
import { confidence } from "./advice";
import { leaderSkill, seatHolder } from "./exec";
import { missingRules } from "./industry";
import { deliveredValue, expectedFeatures, launchEligible, pressScore, ratingParts, SOLID_REVIEW } from "./products";
import type { GameState, Person, Product } from "./types";
import { mrr, burn } from "./ledger";
import { refPrice, ticketRate } from "./products";
import { fmt$ } from "./core";

type LaunchPlay = { l: string } & ({ act: Action } | { tab: "now" | "backlog" | "rating" | "quality" | "reliability" | "sales" });
interface LaunchAssessment {
  next: "launch" | "develop" | "features" | "quality";
  why: string;
  play: LaunchPlay;
}

function assessLaunch(s: GameState, p: Product): LaunchAssessment | null {
  if (p.stage === "live" || p.frozen != null || p.closing != null) return null;
  const backlog = { l: tr("Open the backlog"), tab: "backlog" as const };
  if (p.stage === "dev") {
    const mvp = p.features.filter((f) => f.origin === "mvp");
    return {
      next: "develop",
      why: tr("Keep developing: {{done}} of {{total}} MVP features are complete. Finish them to enter beta.", {
        done: mvp.filter((f) => f.status === "done").length,
        total: mvp.length,
      }),
      play: backlog,
    };
  }
  const rules = missingRules(s, p);
  if (rules.length)
    return {
      next: "develop",
      why: tr("Keep developing: the product still needs {{feature}} before it can win customers in its industry.", {
        feature: tr(rules[0].f!),
      }),
      play: backlog,
    };
  if (p.outageDays > 0)
    return {
      next: "quality",
      why: tr("Fix reliability first: an outage is still affecting the beta."),
      play: { l: tr("Review reliability"), tab: "reliability" },
    };

  const score = pressScore(s, p),
    expected = expectedFeatures(s, p),
    value = deliveredValue(s, p);
  const market = { value: value.toFixed(1), expected: expected.toFixed(1) };
  if (value >= expected && score >= SOLID_REVIEW)
    return {
      next: "launch",
      why: tr(
        "Launch now: shipped feature value meets market expectations ({{value}} vs {{expected}}), and today's projected press score is {{score}}/10.",
        {
          ...market,
          score: score.toFixed(1),
        },
      ),
      play: { l: tr("Launch 1.0"), act: { t: "launch", id: p.id } },
    };

  const { parts } = ratingParts(s, p);
  const weakness = parts.reduce((worst, part) => (part.stars < worst.stars ? part : worst)).k;
  if (value < expected && (score >= SOLID_REVIEW || weakness === "features"))
    return {
      next: "features",
      why: tr(
        "Improve market appeal before launch: shipped feature value is {{value}} against {{expected}} expected in this market.",
        market,
      ),
      play: backlog,
    };
  const review = { score: score.toFixed(1), target: SOLID_REVIEW.toFixed(1) };
  if (weakness === "support")
    return {
      next: "quality",
      why: tr(
        "Improve support before launch: the ticket queue is holding reviews back. The projected press score is {{score}}/10; aim for {{target}}.",
        review,
      ),
      play: { l: tr("Review support"), tab: "sales" },
    };
  if (weakness === "bugs")
    return {
      next: "quality",
      why: tr("Fix bugs before launch: {{bugs}} are open, and the projected press score is {{score}}/10; aim for {{target}}.", {
        ...review,
        bugs: Math.round(p.bugs),
      }),
      play:
        p.priorities.bugs < 1
          ? { l: tr("Raise bug-fix priority"), act: { t: "priorities", id: p.id, bugs: 1 } }
          : { l: tr("Review the rating"), tab: "rating" },
    };
  return {
    next: "quality",
    why: tr(
      "Improve technical quality first: with {{debt}}% technical debt, the projected press score is {{score}}/10; aim for {{target}}.",
      {
        ...review,
        debt: Math.round(p.debt),
      },
    ),
    play: { l: tr("Review the tech stack"), tab: "quality" },
  };
}

export function launchAdvice(s: GameState, p: Product) {
  const assessment = assessLaunch(s, p);
  if (!assessment) return null;
  const domains = assessment.next === "quality" ? ["eng", "product", "marketing"] : ["product", "marketing", "eng"];
  const adviser = [...domains, "coo", "exec"].map((domain) => seatHolder(s, domain)).find((seat) => seat.who && !seat.you);
  return {
    ...assessment,
    by: adviser?.who ?? null,
    skill: adviser?.who ? leaderSkill(adviser.who) : null,
  };
}

export function launchReadinessTick(s: GameState, p: Product) {
  if (p.launchReadyNotice || !launchEligible(p) || assessLaunch(s, p)?.next !== "launch") return;
  p.launchReadyNotice = feed(
    s,
    "good",
    feedMsg("{{name}} is ready to launch", { name: p.name }),
    feedMsg(
      "The beta meets market expectations and is on track for a solid press review. Open the product to decide whether to launch 1.0.",
    ),
    undefined,
    feedMsg("Product team"),
  ).id;
}

// [#265] Cross-functional launch council: each seat reads the beta from its own numbers, says which path it
// recommends with confidence from its leader skill, and the CEO breaks ties. Existing launchAdvice remains the
// single-verdict readiness check.
export type LaunchPath = "polish" | "launch" | "develop" | "quality" | "gtm";
export interface CouncilVoice {
  domain: string;
  seat: string;
  who: Person | null;
  you: boolean;
  skill: number | null;
  confidence: "confident" | "fairly sure" | "a hunch" | "missing";
  path: LaunchPath;
  why: string;
}
export interface LaunchChoice {
  path: LaunchPath;
  label: string;
  tradeoff: string;
  play: LaunchPlay;
}
export interface LaunchCouncil {
  path: LaunchPath;
  agree: number;
  total: number;
  conflict: boolean;
  voices: CouncilVoice[];
  missing: string[];
  choices: LaunchChoice[];
  ceoNote: string;
}

const PATH_LABEL: Record<LaunchPath, () => string> = {
  polish: () => tr("Polish first"),
  launch: () => tr("Launch now"),
  develop: () => tr("Keep developing features"),
  quality: () => tr("Fix quality and reliability"),
  gtm: () => tr("Prepare go-to-market"),
};
export const launchPathLabel = (p: LaunchPath) => PATH_LABEL[p]();
function voice(s: GameState, domain: string, seat: string, path: LaunchPath, why: string): CouncilVoice | null {
  const h = seatHolder(s, domain);
  if (!h.who) return null;
  const skill = h.who ? leaderSkill(h.who) : 0;
  return {
    domain,
    seat,
    who: h.who,
    you: h.you,
    skill,
    confidence: confidence(skill),
    path,
    why,
  };
}
export function launchCouncil(s: GameState, p: Product): LaunchCouncil | null {
  if (p.stage !== "beta" || p.frozen != null || p.closing != null) return null;
  const score = pressScore(s, p),
    expected = expectedFeatures(s, p),
    value = deliveredValue(s, p),
    { parts } = ratingParts(s, p),
    weakest = parts.reduce((worst, part) => (part.stars < worst.stars ? part : worst)).k,
    wait = p.fx.backlog / Math.max(0.1, ticketRate(p)),
    net = mrr(s) - burn(s),
    run = net >= 0 ? 99 : s.cash / -net,
    ref = refPrice(p),
    missing: string[] = [],
    voices: CouncilVoice[] = [];
  const add = (v: CouncilVoice | null, seat: string) => (v ? voices.push(v) : missing.push(seat));
  // Product / CPO: feature completeness, MVP and market expectations.
  add(
    voice(
      s,
      "product",
      "CPO",
      p.features.filter((f) => f.origin === "mvp" && f.status === "done").length < p.features.filter((f) => f.origin === "mvp").length
        ? "develop"
        : value < expected
          ? "develop"
          : score >= SOLID_REVIEW
            ? "launch"
            : "polish",
      tr("Shipped feature value {{value}} vs {{expected}} expected; {{done}}/{{total}} MVP features done.", {
        value: value.toFixed(1),
        expected: expected.toFixed(1),
        done: p.features.filter((f) => f.origin === "mvp" && f.status === "done").length,
        total: p.features.filter((f) => f.origin === "mvp").length,
      }),
    ),
    "CPO",
  );
  // CMO: market appeal, positioning and press readiness.
  add(
    voice(
      s,
      "marketing",
      "CMO",
      value < expected || score < SOLID_REVIEW ? "gtm" : "launch",
      tr("Projected press score {{score}}/10 (solid from {{target}}); rating {{rating}}★.", {
        score: score.toFixed(1),
        target: SOLID_REVIEW.toFixed(1),
        rating: p.rating.toFixed(1),
      }),
    ),
    "CMO",
  );
  // VP of Sales: price against the market reference and commercial readiness.
  add(
    voice(
      s,
      "sales",
      "VP of Sales",
      p.price < ref * 0.8 || p.price > ref * 1.25 ? "gtm" : score < SOLID_REVIEW ? "polish" : "launch",
      tr("Price {{price}} vs market reference {{ref}} ({{pct}}%).", {
        price: fmt$(p.price),
        ref: fmt$(Math.round(ref)),
        pct: Math.round((p.price / Math.max(1, ref) - 1) * 100),
      }),
    ),
    "VP of Sales",
  );
  // CTO: bugs, debt, outages and technical readiness.
  add(
    voice(
      s,
      "eng",
      "CTO",
      p.outageDays > 0 || p.bugs > 8 || p.debt > 35 || weakest === "bugs" || weakest === "quality" || weakest === "outages"
        ? "quality"
        : "launch",
      tr("{{bugs}} open bugs, {{debt}}% technical debt{{v1}}.", {
        bugs: Math.round(p.bugs),
        debt: Math.round(p.debt),
        v1: p.outageDays > 0 ? tr(", outage affecting the beta") : "",
      }),
    ),
    "CTO",
  );
  // CFO: launch economics and runway (when material or a finance seat exists).
  if (net < 0 || s.people.some((x) => x.role === "accountant")) {
    const fin = seatHolder(s, "finance");
    if (fin.who) {
      voices.push({
        domain: "finance",
        seat: "CFO",
        who: fin.who,
        you: fin.you,
        skill: leaderSkill(fin.who),
        confidence: confidence(leaderSkill(fin.who)),
        path: run < 6 ? "polish" : score < SOLID_REVIEW ? "polish" : "launch",
        why:
          run < 99
            ? tr("Runway {{run}} months at today's burn; a launch must not outrun cash.", { run: run.toFixed(1) })
            : tr("Cash is positive ({{v0}}); the launch can be funded from operations.", { v0: fmt$(s.cash) }),
      });
    } else if (run < 6) missing.push("CFO");
  }
  // COO: operational and support/execution readiness.
  const coo = seatHolder(s, "coo");
  if (coo.who)
    voices.push({
      domain: "coo",
      seat: "COO",
      who: coo.who,
      you: coo.you,
      skill: leaderSkill(coo.who),
      confidence: confidence(leaderSkill(coo.who)),
      path: wait > 2 || p.bugs > 12 ? "quality" : score < SOLID_REVIEW ? "gtm" : "launch",
      why: tr("Support queue wait ≈{{wait}} days; {{bugs}} bugs across the product.", {
        wait: wait.toFixed(1),
        bugs: Math.round(p.bugs),
      }),
    });
  // Support lead / support staff: expected ticket load.
  const sup = s.people.filter((x) => x.role === "support" && !x.founder).sort((a, b) => b.sk[3] + b.lead - (a.sk[3] + a.lead))[0];
  if (sup) {
    const sk = Math.min(100, 0.5 * sup.sk[3] + 0.5 * sup.lead);
    voices.push({
      domain: "support",
      seat: "Support",
      who: sup,
      you: false,
      skill: sk,
      confidence: confidence(sk),
      path: wait > 2 || p.fx.backlog > 20 ? "polish" : "launch",
      why: tr("Expected ticket load ≈{{rate}}/day; backlog {{n}} and ≈{{wait}} days' wait.", {
        rate: ticketRate(p).toFixed(1),
        n: Math.round(p.fx.backlog),
        wait: wait.toFixed(1),
      }),
    });
  } else missing.push("Support");

  // CEO breaks ties and makes the final call.
  const ceoSeat = seatHolder(s, "exec");
  const counts = new Map<LaunchPath, number>();
  for (const v of voices) counts.set(v.path, (counts.get(v.path) ?? 0) + 1);
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  const top = ranked[0]?.[0] ?? "polish",
    tie = ranked.length > 1 && ranked[0][1] === ranked[1][1],
    final: LaunchPath = tie
      ? launchEligible(p) && score >= SOLID_REVIEW
        ? "launch"
        : weakest === "bugs" || weakest === "outages" || p.outageDays > 0
          ? "quality"
          : value < expected
            ? "develop"
            : "polish"
      : top;
  const agree = voices.filter((v) => v.path === final).length,
    ceoNote = tie
      ? tr("Tie: the council split {{a}}–{{b}}; the CEO calls {{path}}.", {
          a: ranked[0][1],
          b: ranked[1][1],
          path: launchPathLabel(final),
        })
      : agree === voices.length
        ? tr("All {{n}} advisers agree: {{path}}.", { n: voices.length, path: launchPathLabel(final) })
        : tr("{{a}} of {{n}} advisers agree with the CEO's call: {{path}}.", {
            a: agree,
            n: voices.length,
            path: launchPathLabel(final),
          });
  if (ceoSeat.who)
    voices.push({
      domain: "exec",
      seat: "CEO",
      who: ceoSeat.who,
      you: ceoSeat.you,
      skill: leaderSkill(ceoSeat.who),
      confidence: confidence(leaderSkill(ceoSeat.who)),
      path: final,
      why: ceoNote,
    });
  const launch = launchEligible(p);
  const choices: LaunchChoice[] = [
    {
      path: "polish",
      label: tr("Polish first"),
      tradeoff: tr("Improve rating and positioning before spending on launch; slower to charge."),
      play: { l: tr("Review rating & positioning"), tab: "rating" },
    },
    {
      path: "launch",
      label: tr("Launch now"),
      tradeoff: tr("Start charging now; press and bugs risk an uneven first review."),
      play: launch ? { l: tr("Launch 1.0"), act: { t: "launch", id: p.id } } : { l: tr("Open launch requirements"), tab: "now" },
    },
    {
      path: "develop",
      label: tr("Keep developing features"),
      tradeoff: tr("Raise delivered value while the market waits; no revenue yet."),
      play: { l: tr("Open the backlog"), tab: "backlog" },
    },
    {
      path: "quality",
      label: tr("Fix quality and reliability"),
      tradeoff: tr("Fewer bugs and outages before launch; delays release."),
      play: { l: tr("Review quality & reliability"), tab: "quality" },
    },
    {
      path: "gtm",
      label: tr("Prepare go-to-market"),
      tradeoff: tr("Positioning, pricing and press before launch; launch slips."),
      play: { l: tr("Review sales & marketing"), tab: "sales" },
    },
  ];
  return {
    path: final,
    agree,
    total: voices.filter((v) => v.domain !== "exec").length,
    conflict: voices.some((v) => v.domain !== "exec" && v.path !== final),
    voices,
    missing,
    choices,
    ceoNote,
  };
}
