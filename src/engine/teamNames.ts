// [#12] Team names the game makes up are stored in English (the engine compares them); show them in the player's language.
// Teams the player named keep their name as typed.
import { feedMsg, renderMessage, type FeedMessage } from "../i18n/messages";
import { tr } from "../i18n/core";

/** Default names: the first team, empty teams, and duty teams (leadership.ts DUTY_TEAM, orgs.ts). */
const EXACT = [
  "Just me",
  "Founding team",
  "New team",
  "Client delivery",
  "Product",
  "Support",
  "Growth",
  "Platform",
  "Client work",
  "Finance",
  "People",
  "Legal",
  "Security",
  "SRE",
];
/** "<products> squad", "<product> support"…: what an org's director calls its teams (orgs.ts nameTeams). */
const SUF = ["squad", "support", "growth", "platform", "security", "SRE", "client delivery", "finance", "people", "legal", "reserve"];
const SUF_RE = new RegExp(`^(.+) (${SUF.join("|")})(?: (\\d+))?$`);

/** The team's name as a message (translated when shown, also inside feed items), or as typed. */
export function teamMsg(t: { name: string; userNamed?: boolean }): FeedMessage | string {
  if (t.userNamed) return t.name;
  const num = (m: FeedMessage, n?: string) => (n ? feedMsg("{{name}} {{n}}", { name: m, n: +n }) : m);
  const sq = t.name.match(SUF_RE);
  if (sq) return num(feedMsg(`{{base}} ${sq[2]}`, { base: sq[1] }), sq[3]);
  const ex = t.name.match(/^(.+?)(?: (\d+))?$/);
  if (ex && EXACT.includes(ex[1])) return num(feedMsg(ex[1]), ex[2]);
  return t.name;
}
/** The team's name in the player's language. */
export const teamLabel = (t: { name: string; userNamed?: boolean }) => {
  const m = teamMsg(t);
  return typeof m === "string" ? m : renderMessage(m);
};
/** for the language files */
export const teamNameLabels = () => [
  tr("Just me"),
  tr("Founding team"),
  tr("New team"),
  tr("Client delivery"),
  tr("Product"),
  tr("Support"),
  tr("Growth"),
  tr("Platform"),
  tr("Client work"),
  tr("Finance"),
  tr("People"),
  tr("Legal"),
  tr("Security"),
  tr("SRE"),
  tr("{{name}} {{n}}"),
  tr("{{base}} squad"),
  tr("{{base}} support"),
  tr("{{base}} growth"),
  tr("{{base}} platform"),
  tr("{{base}} security"),
  tr("{{base}} SRE"),
  tr("{{base}} client delivery"),
  tr("{{base}} finance"),
  tr("{{base}} people"),
  tr("{{base}} legal"),
  tr("{{base}} reserve"),
];
