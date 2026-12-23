// [M59] Asking a client for more time. Binary logit (McFadden), like job offers: the client says yes when
// their goodwill and flexibility outweigh the inconvenience of the delay.
import type { Client, Contract, GameState } from "./types";
import { feed, rng, repAdd } from "./core";
import { fnv } from "./rng";
import { BIG_TYPES } from "./data/gigs";
import { contractPct } from "./contracts";

/** Typical flexibility by kind of client: small owners bend, institutions don't. */
export const typeFlex = (type: string, big: boolean) => (big || BIG_TYPES.has(type) ? 0.3 : /council|bank|ministry|newspaper|law/.test(type) ? 0.35 : 0.62);
/** A client's own flexibility: the type's norm ± a personal streak (stable, from their name). */
export function flexOf(c: Client): number {
  if (c.flex == null) c.flex = Math.max(0.05, Math.min(0.95, typeFlex(c.type, c.big) + ((fnv(c.name) % 1000) / 1000 - 0.5) * 0.4));
  return c.flex;
}
export const flexLabel = (f: number) => (f >= 0.65 ? "Very flexible" : f >= 0.45 ? "Fairly flexible" : f >= 0.28 ? "Strict" : "Very strict");
/** What you know: their real flexibility once you've worked with them, otherwise the norm for their kind. */
export function flexKnown(c: Client) { return c.flexKnown || c.gigs > 0 ? { f: flexOf(c), known: true } : { f: typeFlex(c.type, c.big), known: false }; }

/** P(yes) = logistic(β0 + β1·flex + β2·goodwill + β3·progress − β4·delay share − late − repeat asks) */
export function extensionP(s: GameState, k: Contract, days: number): number {
  const c = s.clients[k.client];
  if (!c) return 0;
  const left = k.dl - (s.day - k.start), share = days / Math.max(5, k.dl);
  const z = -1.2 + 4 * flexOf(c) + 2 * (c.sat - 60) / 40 + 1.5 * (contractPct(k) / 100) - 3 * share - (left < 0 ? 1.2 : 0) - 0.9 * (k.asks ?? 0);
  return 1 / (1 + Math.exp(-z));
}
export function askExtension(s: GameState, id: string, days: number): string {
  const k = s.contracts.find((x) => x.id === id);
  if (!k) return "";
  const c = s.clients[k.client];
  if (!c) return "";
  if ((k.asks ?? 0) >= 2) return `You've already asked ${k.client} twice. Ask again and they'll start looking for someone else.`;
  const p = extensionP(s, k, days), r = rng(s), late = s.day - k.start > k.dl;
  k.asks = (k.asks ?? 0) + 1;
  c.flexKnown = true;
  const roll = r.next();
  if (roll < p) {
    k.dl += days; k.ext = (k.ext ?? 0) + days; c.sat = Math.max(0, c.sat - (late ? 4 : 2));
    feed(s, "good", `${k.client} gave you ${days} more days`, `${k.title}: new deadline in ${k.dl - (s.day - k.start)} days.`);
    return `Granted: +${days} days.`;
  }
  if (roll < p + (1 - p) * 0.4 && days >= 4) {
    const half = Math.round(days / 2);
    k.dl += half; k.ext = (k.ext ?? 0) + half; c.sat = Math.max(0, c.sat - (late ? 6 : 4));
    feed(s, "", `${k.client} met you halfway`, `${half} more days for ${k.title}, not ${days}.`);
    return `They offer ${half} days instead of ${days}.`;
  }
  c.sat = Math.max(0, c.sat - (late ? 12 : 7));
  if (late) repAdd(s, -0.5, `${k.client} refused more time`);
  feed(s, "bad", `${k.client} said no`, `${k.title} stays due ${late ? "now" : `in ${k.dl - (s.day - k.start)} days`}. They're a little less happy with you.`);
  return "They said no.";
}
