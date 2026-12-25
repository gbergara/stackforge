import { tr } from "../i18n/core";
// [M118] Market advice you can act on. Your marketing lead reads why users come and go (the churn decomposition the
// market keeps) and recommends moves, each with a button. The reading is only as good as the reader: each cause is
// seen through multiplicative noise, σ = 0.8·(1 − skill/100), and the numbers they suggest (a price, an ad rate) are
// off by σ = 0.3·(1 − skill/100). Judgement under noise, as in signal detection theory (Green & Swets 1966): a weak
// analyst more often blames the wrong cause. The draw is fixed per product and month (same advice all month).
import type { GameState, Person, Product, RoleId } from "./types";
import { newTeamNeed } from "./leadership";
import type { Action } from "./actions";
import { CATS } from "./data/categories";
import { refPrice, bestAdRate } from "./products";
import { shares, opportunities, rivalsIn } from "./rivals";
import { hashGauss, leaderSkill, mySeat } from "./exec";
import { jobMarket } from "./hiring";
import { roleOf } from "./data/people";
import { adbudg } from "./models";
import { fmt$, dateOf, dateStr } from "./core";

export interface Play {
  l: string;
  act?: Action;
  go?: [string, Record<string, string>?] /** stable id, for "done" */;
  k?: string;
}
/** Days after which advice you acted on is looked at again. */
export const ADVICE_DAYS = 30;
export const playKey = (p: Product, x: Play) => `${p.id}:${x.k ?? (x.act as { t?: string } | undefined)?.t ?? x.l}`;
/** The day you acted on this advice, while it still counts (null once it is due for a fresh look). */
export const playDone = (s: GameState, p: Product, x: Play): number | null => {
  const d = s.adviceDone?.[playKey(p, x)];
  return d != null && s.day - d < ADVICE_DAYS ? d : null;
};
export function advicePlay(s: GameState, key: string, run: () => string): string {
  // some actions answer with a message on success too ("Job posted…"): it counts as done if the game changed
  const snap = () => JSON.stringify({ ...s, feed: undefined, adviceDone: undefined });
  const ids = new Set(s.jobs.map((j) => j.id)),
    before = snap(),
    r = run();
  if (snap() === before) return r || tr("Nothing changed.");
  for (const j of s.jobs)
    if (!ids.has(j.id)) j.src = `Market advice on ${s.products.find((q) => q.id === key.split(":")[0])?.name ?? "a product"}`;
  s.adviceDone ??= {};
  s.adviceDone[key] = s.day;
  for (const [k, d] of Object.entries(s.adviceDone)) if (s.day - d > 120) delete s.adviceDone[k];
  return r;
}
export interface Advice {
  text: string;
  plays: Play[];
}

/** Who advises: the best marketing manager/CMO, or you if you hold the CMO seat. */
export function advisor(s: GameState): { p: Person; skill: number } | null {
  const m = s.people
    .filter((p) => roleOf(p.role).d === "marketing" && p.track === "mgr" && p.level >= 4)
    .sort((a, b) => leaderSkill(b) - leaderSkill(a))[0];
  if (m) return { p: m, skill: leaderSkill(m) };
  const me = s.people.find((p) => p.founder);
  return me && mySeat(s) === "marketing" ? { p: me, skill: leaderSkill(me) } : null;
}
export const confidence = (k: number) => (k >= 75 ? "confident" : k >= 50 ? "fairly sure" : "a hunch");
/** [#226] the confidence words, for the language files (shown with tr(confidence(k))) */
export const confidenceLabels = () => [tr("confident"), tr("fairly sure"), tr("a hunch")];

export function advise(s: GameState, p: Product): { who: Person; skill: number; items: Advice[] } | null {
  const ad = advisor(s),
    w = p.fx.why;
  if (!ad || !w) return null;
  const k = ad.skill,
    mo = `${dateOf(s).getFullYear()}-${dateOf(s).getMonth()}`;
  const see = (key: string, v: number) => v * Math.exp(0.8 * (1 - k / 100) * hashGauss(`${mo}:${p.id}:${key}`));
  const num = (key: string, v: number) => v * Math.exp(0.3 * (1 - k / 100) * hashGauss(`${mo}:${p.id}:n:${key}`));
  const sup = see("support", w.support),
    ads = see("ads", w.ads),
    rat = see("rating", Math.max(0, w.rating)),
    riv = see("rivals", w.rivals),
    base = w.base;
  const leave = base + sup + ads + rat + riv,
    net = w.gain - (w.base + w.support + w.ads + w.rating + w.rivals),
    full = p.users / Math.max(1, w.M);
  const job = (role: string): Action =>
    ({
      t: "postJob",
      role,
      lvl: 2,
      sal: jobMarket(s, { lvl: 2, remote: "hybrid", role: role as never }),
      remote: "hybrid",
      lang: "",
      chan: "board",
      team: `auto:${p.id}:0`,
    }) as never;
  // a hire with no fitting team: offer to create the team first
  const withTeam = (plays: Play[]): Play[] =>
    plays.flatMap((x) => {
      const a = x.act as { t?: string; role?: RoleId } | undefined;
      const nt = a?.t === "postJob" && a.role ? newTeamNeed(s, a.role, p.id) : null;
      return nt && !s.teams.some((t) => t.name === nt.name)
        ? [
            {
              k: `team-${nt.name}`,
              l: `Create a ${nt.name} team`,
              act: { t: "newDutyTeam", name: nt.name, duties: nt.duties, pid: nt.pid } as never,
            },
            x,
          ]
        : [x];
    });
  const sh = shares(s, p.cat),
    me = sh.find((x) => x.id === p.id),
    top = sh.filter((x) => !x.mine).sort((a, b) => b.share - a.share)[0];
  // [M120] tune the product's company priorities (Products → Now): only when it isn't already High
  const fz = p.frozen != null,
    hi = (d: "build" | "support" | "marketing" | "sales", l: string): Play[] =>
      (fz && d === "build") || (p.focus?.[d] ?? 1) >= 2
        ? []
        : [{ k: `focus-${d}`, l: `${l} priority High on ${p.name}`, act: { t: "prodFocus", id: p.id, duty: d, v: 2 } as never }];
  const items: Advice[] = [],
    pc = (v: number) => Math.round((v / Math.max(1e-9, leave)) * 100);
  if (net < 0 && full > 0.6) {
    const op = opportunities(s).find((o) => !s.products.some((q) => q.cat === o.cat));
    items.push({
      text: tr(
        "The market is nearly full: {{v0}}% of the people who'd use a product like this, at your share, already do. Growth now means a new product or buying one.",
        { v0: Math.round(full * 100) },
      ),
      plays: [
        ...(op ? [{ l: `Start a ${CATS[op.cat].l.toLowerCase()}`, go: ["products", {}] } as Play] : []),
        { l: "Companies for sale", go: ["world", { world: "buy" }] },
      ],
    });
  }
  if (w.hype < 0.9)
    items.push({
      text: tr("Interest in {{v0}}s is past its peak ({{v1}}% of normal). Milk it: keep it running, stop investing in features.", {
        v0: CATS[p.cat].l.toLowerCase(),
        v1: Math.round(w.hype * 100),
      }),
      plays: [{ k: "freeze", l: `Freeze development on ${p.name}`, act: { t: "freeze", id: p.id, on: true } as never }],
    });
  if (sup > leave * 0.2)
    items.push({
      text: tr("Slow support drives about {{v0}}% of the people who leave. Another support person is the cheapest growth you can buy.", {
        v0: pc(sup),
      }),
      plays: [
        ...hi("support", "Support"),
        { l: "Post a support job", act: job("support"), k: "job-support" },
        { l: "Give a team the support duty", go: ["team", { team: "teams" }] },
      ],
    });
  if (ads > leave * 0.2 && p.model === "ads") {
    const r = Math.max(0.01, Math.round(num("ad", bestAdRate(p)) * 100) / 100);
    items.push({
      text: tr("The ad load drives about {{v0}}% of leavers. Each user is worth most over their stay at about {{v1}} a month.", {
        v0: pc(ads),
        v1: fmt$(r),
      }),
      plays: [{ k: "adrate", l: `Set the ad rate to ${fmt$(r)}`, act: { t: "price", id: p.id, price: r } as never }],
    });
  }
  if (riv > leave * 0.2 && top) {
    const rv = rivalsIn(s, p.cat).find((x) => x.id === top.id),
      match = Math.round(num("match", Math.min(p.price, (rv?.price ?? 1) * refPrice(p))) * 100) / 100;
    items.push({
      text: tr(
        "{{name}} is pulling your users away ({{v1}}% of the market vs your {{v2}}%). Match their price, or ship what makes yours better.",
        { name: top.name, v1: Math.round(top.share * 100), v2: Math.round((me?.share ?? 0) * 100) },
      ),
      plays: [
        ...(match < p.price * 0.97
          ? [{ k: "match", l: `Price ${p.name} at ${fmt$(match)}`, act: { t: "price", id: p.id, price: match } as never } as Play]
          : []),
        ...(fz
          ? []
          : [
              {
                k: "features",
                l: "Features first (70%)",
                act: { t: "priorities", id: p.id, features: 0.7, bugs: 0.2, debt: 0.1 } as never,
              } as Play,
            ]),
        ...hi("build", "Development"),
        ...hi("sales", "Sales"),
      ],
    });
  }
  if (rat > leave * 0.2)
    items.push({
      text: tr("The rating ({{v0}}★) drives about {{v1}}% of leavers. {{v2}}", {
        v0: (p.rating || 3).toFixed(1),
        v1: pc(rat),
        v2: fz
          ? tr(" Development is frozen, so bugs stay: faster support softens it, or resume development.")
          : tr(" Fix what annoys people before adding more."),
      }),
      plays: fz
        ? [
            ...hi("support", "Support"),
            { k: "unfreeze", l: `Resume development on ${p.name}`, act: { t: "freeze", id: p.id, on: false } as never },
          ]
        : [
            { k: "bugs", l: "Bugs first (50%)", act: { t: "priorities", id: p.id, bugs: 0.5, features: 0.4, debt: 0.1 } as never },
            ...hi("build", "Development"),
            { k: "job-qa", l: "Post a QA job", act: job("qa") },
          ],
    });
  const m = p.gtmAvg?.marketing ?? 0,
    r1 = 1 + adbudg(m, 0, 4, 1.4, 0.6),
    r2 = 1 + adbudg(m + 0.8, 0, 4, 1.4, 0.6);
  if (r2 / r1 > 1.08 && full < 0.6)
    items.push({
      text: tr("Marketing multiplies how many people hear of {{name}} by ×{{v1}}; one more marketer would take it to ≈×{{v2}}.", {
        name: p.name,
        v1: r1.toFixed(1),
        v2: r2.toFixed(1),
      }),
      plays: [...hi("marketing", "Marketing"), { k: "job-marketer", l: "Post a marketer job", act: job("marketer") }],
    });
  const ref = refPrice(p);
  if (p.model !== "ads" && p.price < ref * 0.75) {
    const to = Math.round(num("raise", ref * 0.9));
    items.push({
      text: tr("At {{v0}} you charge well under the market (≈{{v1}}).", { v0: fmt$(p.price), v1: fmt$(Math.round(ref)) }),
      plays: [{ k: "raise", l: `Price at ${fmt$(to)}`, act: { t: "price", id: p.id, price: to } as never }],
    });
  }
  if (!items.length)
    items.push({
      text:
        net >= 0
          ? tr("Healthy: about {{v0}} people join a month and {{v1}} leave. Keep the rating up and the market grows with you.", {
              v0: Math.round(w.gain),
              v1: Math.round(w.base + w.support + w.ads + w.rating + w.rivals),
            })
          : tr("Normal churn: even happy users drift away. Nothing to fix right now."),
      plays: [],
    });
  for (const it of items) it.plays = withTeam(it.plays);
  return { who: ad.p, skill: k, items };
}

/** [M118] Is this play already covered by what's true in the game now, whoever did it (you, a leader, an earlier click)?
 * Returns what covers it, or null if it's still to do. */
export function playCovered(s: GameState, p: Product, x: Play): { text: string; go?: [string, Record<string, string>?] } | null {
  const a = x.act as { t?: string; role?: string; price?: number; bugs?: number; features?: number } | undefined;
  if (!a) return null;
  if (a.t === "prodFocus") {
    const d = x.act as unknown as { duty: "build" | "support" | "marketing" | "sales"; v: number };
    if ((p.focus?.[d.duty] ?? 1) >= d.v)
      return { text: tr("{{name}}: {{v1}} priority is already High", { name: p.name, v1: d.duty === "build" ? "development" : d.duty }) };
  }
  if (a.t === "freeze" && (x.act as unknown as { on: boolean }).on && p.frozen != null)
    return { text: tr("Development on {{name}} is frozen since {{v1}}", { name: p.name, v1: dateStr(s, p.frozen) }) };
  if (a.t === "price" && a.price != null && Math.abs(p.price - a.price) <= Math.max(0.01, a.price * 0.03))
    return { text: tr("{{name}} is already at {{v1}}", { name: p.name, v1: fmt$(p.price) }) };
  if (
    a.t === "priorities" &&
    a.bugs != null &&
    Math.abs(p.priorities.bugs - a.bugs) < 0.05 &&
    Math.abs(p.priorities.features - (a.features ?? 0)) < 0.05
  )
    return { text: tr("Those priorities are already set") };
  if (a.t === "postJob" && a.role) {
    const role = roleOf(a.role as RoleId).l.toLowerCase();
    const open = (s.jobs ?? []).filter((j) => j.role === a.role);
    if (open.length) {
      const n = open.reduce((q, j) => q + j.apps.length, 0);
      return {
        text: tr("{{v0}} {{role}} post{{v2}} open ({{n}} applicant{{v4}}); hire from it", {
          v0: open.length === 1 ? "A" : open.length,
          role,
          v2: open.length === 1 ? " is" : tr("s are"),
          n,
          v4: n === 1 ? "" : "s",
        }),
        go: ["team", { team: "hiring" }],
      };
    }
    const fresh = s.people.filter((q) => q.role === a.role && s.day - q.hired < 60).sort((q, r) => r.hired - q.hired)[0];
    if (fresh)
      return {
        text: tr("{{name}} joined as {{role}} {{v2}} days ago; the numbers catch up as they settle in", {
          name: fresh.name,
          role,
          v2: s.day - fresh.hired,
        }),
        go: ["team", { team: "people" }],
      };
  }
  return null;
}
