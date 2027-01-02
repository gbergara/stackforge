// [#414] How the bots hold a launch night: the largest hall that fills and costs under a tenth of the cash, the most
// wanted feature, a live demo when it's likely to work, and choices picked by `pick` (at random, or always the first).
import type { GameState, Product } from "../src/engine";
import { nightPlan } from "../src/engine/showtime";

type Act = (s: GameState, a: never) => unknown;
const CHOICES = {
  open: ["story", "numbers", "rival"],
  crash: ["joke", "tape", "blame"],
  close: ["more", "team", "buy"],
} as const;
export function launchNight(s: GameState, p: Product, act: Act, pick: <T>(a: readonly T[]) => T = (a) => a[0]) {
  const plan = nightPlan(s, p);
  if (!plan || plan.why || !plan.headlines.length) return false;
  const place = [...plan.places].reverse().find((x) => !x.why && x.comes >= x.seats * 0.8 && x.cost < s.cash * 0.1);
  if (!place) return false;
  const demo = plan.odds > 0.6 ? "live" : "video";
  act(s, { t: "night", id: p.id, venue: place.k, feature: plan.headlines[0].name, demo } as never);
  const now = () => s.products.find((x) => x.id === p.id)?.night;
  for (let i = 0; i < 4; i++) {
    const at = now()?.at;
    if (!at || at === "done") break;
    act(s, { t: "nightStep", id: p.id, k: pick<string>(CHOICES[at]) } as never);
  }
  return now()?.at === "done";
}
