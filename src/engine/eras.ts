import { tr } from "../i18n/core";
import { dateOf, yearFrac } from "./core";
import { CATS } from "./data/categories";
import { demand } from "./macro";
import type { GameState, Product } from "./types";

// Generalized Bass external influence. The dates gate existing category hype
// pulses, whose heights are game assumptions, not measured adoption premiums.
export function industryEra(s: GameState, stack: Product["stack"]) {
  const d = dateOf(s),
    y = d.getFullYear(),
    date = y * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
  const web = stack.client === "none" || !stack.client;
  const cycle = (web && y >= 1999 && y <= 2002) || y === 2008 || y === 2009 ? demand(s) : 1;
  let platform = 1,
    label = tr("Industry demand");
  function consider(cat: "saas" | "mobile" | "ai", name: string) {
    const [amplitude, peak, width] = CATS[cat].hype;
    const pulse = 1 + (amplitude / 100) * Math.exp(-Math.pow(yearFrac(s) - peak, 2) / (2 * width * width));
    if (pulse > platform) {
      platform = pulse;
      label = name;
    }
  }
  if (date >= 20060824 && (stack.host === "cloud" || stack.host === "serverless")) consider("saas", tr("Cloud"));
  // Before the App Store, the iPhone supported web apps, but not Flash.
  const mobileWeb = date >= 20070629 && date < 20080710 && web && ["ssr", "jquery"].includes(stack.frontend ?? "");
  const native = date >= 20080710 && ["ios", "android", "rn", "flutter"].includes(stack.client ?? "");
  if (mobileWeb || native) consider("mobile", tr("Mobile"));
  if (date >= 20221130 && stack.backend === "fastapi") consider("ai", tr("AI"));
  return { label, platform, adoption: cycle * platform };
}

// Investors already price the economic cycle in the yearly climate table.
// Use only the strongest launched platform signal, regardless of product count.
export function investorInterest(s: GameState) {
  let best = 1;
  for (const p of s.products) if (p.stage === "live") best = Math.max(best, industryEra(s, p.stack).platform);
  return best;
}

export function eraReadout(s: GameState, stack: Product["stack"]) {
  const era = industryEra(s, stack);
  return tr("{{label}} · adoption ×{{rate}} · investor interest after launch ×{{interest}}", {
    label: era.label,
    rate: era.adoption.toFixed(2),
    interest: era.platform.toFixed(2),
  });
}
