// [#104] Your own permit applications (residence, buying property): an email when the office receives it, with the date to
// expect an answer, and an email with the decision. Each decision is kept, so Countries can show what you applied for,
// when, and how it went.
import { feedMsg } from "../i18n/messages";
import type { GameState, Permit } from "./types";
import { feed, shortDate } from "./core";
import { CNAME } from "./data/people";

export interface PermitLog {
  kind: "stay" | "prop";
  dest: string;
  routeName: string;
  start: number;
  ready: number;
  ok: boolean;
  decided: number;
}
/** who answers: the immigration office for residence, the government office that grants buying permits */
export const permitOffice = (pm: Pick<Permit, "kind">) =>
  pm.kind === "stay" ? feedMsg("Immigration office") : feedMsg("Government office");
export function permitReceived(s: GameState, pm: Permit) {
  feed(
    s,
    "",
    feedMsg("We've received your application: {{route}}", { route: { key: pm.routeName } }),
    feedMsg("Your application for {{country}} is being processed. Expect a decision around {{date}}.", {
      country: CNAME[pm.dest] ?? pm.dest,
      date: shortDate(s, pm.ready),
    }),
    undefined,
    permitOffice(pm),
  );
}
export function logPermit(s: GameState, pm: Permit, ok: boolean) {
  if (pm.kind !== "stay" && pm.kind !== "prop") return;
  (s.permitLog ??= []).push({
    kind: pm.kind,
    dest: pm.dest,
    routeName: pm.routeName,
    start: pm.start,
    ready: pm.ready,
    ok,
    decided: s.day,
  });
  if (s.permitLog.length > 30) s.permitLog.shift();
}
