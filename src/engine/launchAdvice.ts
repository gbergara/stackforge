import { tr } from "../i18n/core";
import { feedMsg } from "../i18n/messages";
import type { Action } from "./actions";
import { feed } from "./core";
import { leaderSkill, seatHolder } from "./exec";
import { missingRules } from "./industry";
import { deliveredValue, expectedFeatures, launchEligible, pressScore, ratingParts, SOLID_REVIEW } from "./products";
import type { GameState, Product } from "./types";

type LaunchPlay = { l: string } & ({ act: Action } | { tab: "backlog" | "rating" | "quality" | "reliability" | "sales" });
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
