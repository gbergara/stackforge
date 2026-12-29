import { feedMsg } from "../i18n/messages";
import { tr } from "../i18n/core";
// [M107] Boomerang employees: former staff who come back. About 15% of leavers return to a former employer
// (Workplace Trends & Kronos 2015 boomerang survey); they're known quantities, productive sooner, and ask for more than
// they used to earn (Swider, Liu, Harris & Gardner 2017, "Employees on the rebound", J. Applied Psychology).
// Monthly hazard of them reaching out ≈ 0.6% (≈ 13% within two years), higher if they left on good terms.
import type { GameState, Inbound, Sk } from "./types";
import type { ExitRec } from "./exits";
import { feed, fmt$, rng, uid, dateOf } from "./core";
import { roleOf, LV, TOP_IC, TOP_MGR, marketPay } from "./data/people";
import { clamp } from "./models";
import { year } from "./core";

const key = (e: ExitRec) => `${e.id}@${e.d}`;
/** Could they come back at all? Those let go on probation, or already back, no. */
export const canReturn = (s: GameState, e: ExitRec) =>
  !!e.snap && e.kind !== "probation" && !e.back && !s.people.some((p) => p.id === e.id) && !s.inbound.some((a) => a.back === key(e));
/** Chance they say yes when you ask: good terms, recent, not fired. */
export function askBackP(s: GameState, e: ExitRec) {
  const months = (s.day - e.d) / 30,
    terms = clamp(e.morale / 70, 0.3, 1.3),
    fired = e.kind === "let go" ? 0.3 : 1;
  const settling = months < 3 ? 0.4 : 1; // just started somewhere new
  return clamp(0.45 * terms * fired * settling * Math.exp(-months / 48), 0.02, 0.8);
}
/** What they bring back: their skills on the last day plus what they learned elsewhere, and what they'd ask. */
function asApplicant(s: GameState, e: ExitRec, note: string): Inbound {
  const p = e.snap!,
    r = rng(s),
    months = (s.day - e.d) / 30;
  const grow = Math.min(10, months * 0.35);
  const sk = p.sk.map((v, i) =>
    Math.round(clamp(v + (v === Math.max(...p.sk) || i === p.sk.indexOf(Math.max(...p.sk)) ? grow : grow * 0.3), 1, 100)),
  ) as Sk;
  const promoted = months > 14 && r.chance(0.35);
  const lvl = Math.min(p.track === "mgr" ? TOP_MGR : TOP_IC, p.level + (promoted ? 1 : 0));
  const market = marketPay(lvl, year(s)),
    payReason = (e.reasons ?? []).some((x) => /pay|salary|money/i.test(x.k) && x.v >= 25);
  const ask = Math.round(Math.max(market, p.salary * (1.08 + (payReason ? 0.1 : 0) + (promoted ? 0.12 : 0))) / 50) * 50;
  return {
    id: uid(s, "a"),
    name: p.name,
    cc: p.cc,
    sk,
    techs: p.techs.slice(),
    tp: { ...p.tp },
    ask,
    trait: p.trait,
    iv: true,
    potential: p.potential,
    signal: p.potential,
    lead: p.lead,
    cmp: 1.02,
    pref: p.mode ?? "onsite",
    role: p.role,
    intern: false,
    exp: s.day + 30,
    arr: s.day,
    note,
    back: key(e),
    lvl,
  };
}
const away = (s: GameState, e: ExitRec) => {
  const m = Math.round((s.day - e.d) / 30);
  return m >= 18 ? `${(m / 12).toFixed(1)} years` : `${m} months`;
};
function arrive(s: GameState, e: ExitRec, how: "asked" | "own") {
  const a = asApplicant(
    s,
    e,
    how === "own"
      ? `Used to work here (${e.role}); left ${away(s, e)} ago${e.to ? ` for ${e.to}` : ""}. Would like to come back.`
      : `Said yes to coming back. ${e.role}, away ${away(s, e)}${e.to ? ` at ${e.to}` : ""}.`,
  );
  s.inbound.push(a);
  feed(
    s,
    "good",
    how === "own"
      ? feedMsg("{{name}} would like to come back", { name: e.name })
      : feedMsg("{{name}} is open to coming back", { name: e.name }),
    feedMsg(
      "{{v0}} {{v1}} {{v2}} ago. {{v3}} {{l}}, asks {{v5}}/month (was {{v6}}). You know their work: no interview needed. See Team → Hiring.",
      {
        v0: e.name.split(" ")[0],
        v1:
          e.kind === "poached"
            ? feedMsg("left for {{v0}}", { v0: e.to ?? feedMsg("a rival") })
            : e.kind === "let go"
              ? feedMsg("was let go")
              : e.kind === "contract ended"
                ? feedMsg("left when their contract ended")
                : feedMsg("resigned"),
        v2: away(s, e),
        v3: LV[a.lvl ?? 1] ?? "",
        l: roleOf(a.role).l,
        v5: fmt$(a.ask),
        v6: fmt$(e.snap!.salary),
      },
    ),
  );
}
/** You ask a former employee back. Once every six months per person. */
export function askBack(s: GameState, id: string): string {
  const e = (s.exits ?? []).filter((x) => x.id === id).pop();
  if (!e || !canReturn(s, e)) return tr("They can't come back.");
  if (e.asked != null && s.day - e.asked < 180)
    return tr("You asked {{v0}} months ago. Give it time.", { v0: Math.round((s.day - e.asked) / 30) });
  e.asked = s.day;
  if (!rng(s).chance(askBackP(s, e))) {
    feed(
      s,
      "",
      feedMsg("{{name}} said not now", { name: e.name }),
      e.to
        ? feedMsg("Happy where they are, at {{company}}. You can ask again in six months.", { company: e.to })
        : feedMsg("Happy where they are. You can ask again in six months."),
    );
    return tr("{{v0}} said not now.", { v0: e.name.split(" ")[0] });
  }
  arrive(s, e, "asked");
  return tr("{{v0}} is open to it: their application is in Team → Hiring.", { v0: e.name.split(" ")[0] });
}
/** Monthly: some former employees reach out on their own. */
export function boomerangMonth(s: GameState) {
  if (!s.company || dateOf(s).getDate() !== 1) return;
  const r = rng(s);
  for (const e of s.exits ?? []) {
    if (!canReturn(s, e) || e.kind === "let go" || s.day - e.d < 120 || s.day - e.d > 365 * 4 || s.inbound.length >= 8) continue;
    if (r.chance(0.006 * clamp(e.morale / 60, 0.4, 1.5))) arrive(s, e, "own");
  }
}
/** When a returner is hired: link the records and continue their career log. */
export function welcomeBack(s: GameState, a: Inbound, p: import("./types").Person) {
  const e = (s.exits ?? []).find((x) => key(x) === a.back);
  if (!e?.snap) return;
  e.back = s.day;
  p.id = e.id; // same person: their face, history and record
  p.log = [
    ...(e.snap.log ?? []),
    { d: s.day, k: "stay", t: `Came back after ${away(s, e)}${e.to ? ` at ${e.to}` : ""}`, sal: p.salary, was: e.snap.salary },
  ];
  p.paid = e.snap.paid;
  p.potential = e.snap.potential;
  if (a.lvl != null) p.level = a.lvl;
  p.morale = 88;
}
