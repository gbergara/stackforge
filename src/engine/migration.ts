import { startLegacy } from "./oldVersion";
import { SKILL_DEF, type SkillId, sv, TASK_SK } from "./data/skills";
import { feedMsg } from "../i18n/messages";
import { tr } from "../i18n/core";
import { migrationF } from "./research";
/** [M66] Moving a live product to new technology, one layer at a time: the strangler fig pattern (Fowler 2004),
 *  not a big-bang rewrite (Spolsky 2000, "Things You Should Never Do"). The layer is rebuilt behind the running
 *  product: effort grows with the features already shipped; feature work keeps going alongside, slower.
 *  When it switches over, code quality follows the new stack, rewritten code sheds part of the debt, and some
 *  regressions slip in (bugs not found yet), more without QA. Hosting cost follows the new stack from then on. */
import type { GameState, Product, Task } from "./types";
import type { StackGroup } from "./data/tech";
import { feed, uid, year } from "./core";
import { STACKS } from "./data/tech";
import { stackOpt, stackQuality } from "./products";

const W: Record<StackGroup, number> = { backend: 1, frontend: 0.8, client: 1, db: 0.6, host: 0.4 };
const KIND: Record<StackGroup, Task["kind"]> = { backend: "Backend", frontend: "Frontend", client: "Mobile", db: "Backend", host: "Ops" };

export const shipped = (p: Product) => p.features.filter((f) => f.status === "done").length;
/** Person-day points to move one layer. */
export function migrationSize(p: Product, g: StackGroup) {
  // [#102] hosting is a rehost ("lift and shift", the cheapest of the migration strategies): copy the files and the
  // database, point the domain, then a smoke test. It grows a little with the product, not like a rewrite
  if (g === "host") {
    // a small site is an evening or two (a person-day is 8 hours): half a day, plus a little per shipped feature
    const main = Math.round((0.5 + 0.05 * shipped(p)) * 4) / 4;
    return { main, qa: Math.max(0.25, Math.round(main * 0.3 * 4) / 4) };
  }
  const main = Math.round((4 + 1.6 * shipped(p)) * W[g] * 2) / 2;
  return { main, qa: Math.max(1.5, Math.round(main * 0.3 * 2) / 2) };
}
/** [#102] a hosting move started before the rehost sizing: shrink it to today's size, keeping its progress */
export function resizeHostMove(p: Product) {
  const m = p.mig;
  if (m?.g !== "host" || (m.resized ?? 0) >= 2) return;
  const z = migrationSize(p, "host");
  for (const t of m.tasks) {
    const want = t.kind === "QA" ? z.qa : z.main;
    if (t.total > want) {
      t.done = Math.min(want, (t.done / t.total) * want);
      t.total = want;
    }
  }
  m.resized = 2;
}
export function migrationOptions(s: GameState, p: Product, g: StackGroup) {
  const y = year(s),
    cur = p.stack[g];
  return STACKS[g].filter((o) => o.yr <= y && o.v !== cur && o.v !== "none" && !(cur === "none" || cur == null));
}
/** What the product's code quality would be with one layer swapped. */
export function qualityWith(p: Product, g: StackGroup, v: string) {
  return stackQuality({ ...p.stack, [g]: v });
}

export function startMigration(s: GameState, id: string, g: StackGroup, v: string): string {
  const p = s.products.find((x) => x.id === id);
  if (!p) return "";
  if (p.mig)
    return tr("{{name}} is already moving its {{g}} to {{short}}.", {
      name: p.name,
      g: p.mig.g,
      short: stackOpt(p.mig.g, p.mig.to)?.short,
    });
  const o = stackOpt(g, v);
  if (!o || !migrationOptions(s, p, g).some((x) => x.v === v)) return tr("That technology isn't available.");
  const z0 = migrationSize(p, g),
    mf = migrationF(s, g, v),
    z = { main: z0.main * mf, qa: z0.qa * mf },
    tech = o.skill; // [M121] researched target: a quarter less
  p.mig = {
    g,
    to: v,
    start: s.day,
    tasks: [
      { id: uid(s, "t"), kind: KIND[g], tech, total: z.main, done: 0, who: [], ...(g === "db" ? { db: true } : {}) },
      { id: uid(s, "t"), kind: "QA", tech: null, total: z.qa, done: 0, who: [] },
    ],
  };
  const pd = Math.max(1, Math.round(z.main + z.qa));
  return pd === 1
    ? tr("{{name}}: moving the {{g}} to {{l}}. About a person-day, alongside feature work.", { name: p.name, g, l: o.l })
    : tr("{{name}}: moving the {{g}} to {{l}}. About {{v3}} person-days, alongside feature work.", { name: p.name, g, l: o.l, v3: pd });
}
export function cancelMigration(s: GameState, id: string): string {
  const p = s.products.find((x) => x.id === id);
  if (!p?.mig) return "";
  const o = stackOpt(p.mig.g, p.mig.to);
  p.mig = undefined;
  return tr("Move to {{short}} abandoned. The work done is lost.", { short: o?.short });
}
/** Called after a day of work: switch over when the rebuilt layer is done. */
export function migrationTick(s: GameState, p: Product) {
  const m = p.mig;
  if (!m) return;
  if (m.tasks.some((t) => t.done < t.total)) return;
  const o = stackOpt(m.g, m.to)!,
    before = p.stackQuality,
    n = shipped(p),
    from = p.stack[m.g];
  p.stack = { ...p.stack, [m.g]: m.to };
  if (m.g === "client") startLegacy(s, p, from); // [#125]
  p.tech = { ...p.tech, [m.g]: o.skill };
  p.stackQuality = stackQuality(p.stack);
  if (m.g !== "host") p.debt = Math.round(p.debt * (m.g === "db" ? 0.85 : 0.55));
  const qaDone = m.tasks.find((t) => t.kind === "QA")!;
  p.latent += n * 0.5 * W[m.g] * (qaDone.total >= 1.5 ? 1 : 2);
  p.mig = undefined;
  feed(
    s,
    "good",
    feedMsg("{{name}} now runs on {{l}}", { name: p.name, l: o.l }),
    feedMsg("Code quality {{before}} → {{stackQuality}}.{{v2}} Expect a few regressions over the next weeks.", {
      before,
      stackQuality: p.stackQuality,
      v2: m.g !== "host" ? feedMsg(" The rewritten code shed much of the debt.") : "",
    }),
  );
}

/** [#171, #175] Monthly: a migration that hasn't moved in three weeks, or a product in development nobody is building,
 *  is flagged (at most every three months), with what is missing. */
/** [#183] below this, a skill barely moves the work (a beginner's level) */
export const MIN_SKILL = 15;
export function stallMonth(s: GameState) {
  for (const p of s.products) {
    const m = p.mig;
    if (m && s.day - (m.moved ?? m.start) >= 21 && s.day - (m.warned ?? -1e9) >= 90) {
      m.warned = s.day;
      const left = m.tasks.find((t) => t.done < t.total);
      feed(
        s,
        "bad",
        feedMsg("{{name}}'s move to {{l}} has stalled", { name: p.name, l: stackOpt(m.g, m.to)?.l ?? m.to }),
        feedMsg(
          "Nothing has moved on it for {{d}} days: nobody working on {{name}} can do the {{kind}} work left. Put someone who can on its team, or cancel the move in the product's Technology section.",
          { name: p.name, d: s.day - (m.moved ?? m.start), kind: feedMsg(left?.kind ?? "QA") },
        ),
      );
    }
    if (p.closing || s.day - (p.created ?? s.day) < 30 || s.day - (p.idleWarn ?? -1e9) < 90) continue;
    const on = s.teams.filter((t) => t.alloc.some((a) => a.target.kind === "product" && a.target.id === p.id) && t.members.length);
    if (!on.length && p.stage === "live") {
      // [#180] a live product whose team emptied (someone left): bugs and tickets pile up with nobody on them
      p.idleWarn = s.day;
      feed(
        s,
        "bad",
        feedMsg("Nobody looks after {{name}}", { name: p.name }),
        feedMsg(
          "No team with people in it works on {{name}}: bugs and support tickets wait. Give it a team on Team → Teams, or sell or shut it down.",
          { name: p.name },
        ),
      );
    } else if (!on.length && p.stage === "dev") {
      p.idleWarn = s.day;
      feed(
        s,
        "bad",
        feedMsg("Nobody is building {{name}}", { name: p.name }),
        feedMsg(
          "{{name}} is still in development, but no team with people in it works on it. Give it a team on Team → Teams, or shelve it.",
          { name: p.name },
        ),
      );
    } else if (on.length) {
      // [#183] its team is there, but nobody on it has the skill the work left needs (by name)
      const open = (p.tasks ?? []).filter((t) => t.done < t.total);
      const ppl = on.flatMap((t) => t.members.map((id) => s.people.find((x) => x.id === id)).filter((x) => !!x));
      for (const t of open) {
        const need = (Object.entries(TASK_SK[t.kind]) as [SkillId, number][]).sort((a, b) => b[1] - a[1])[0][0],
          best = Math.max(0, ...ppl.map((x) => sv(x, need)));
        if (best >= MIN_SKILL) continue;
        p.idleWarn = s.day;
        feed(
          s,
          "bad",
          feedMsg("Nobody on {{name}} is good at {{skill}}", { name: p.name, skill: feedMsg(SKILL_DEF[need].l) }),
          feedMsg(
            "The {{kind}} work on {{name}} needs {{skill}}, and the best at it on its teams has {{v}}. It will go very slowly: hire someone with it, or send someone on a course.",
            { name: p.name, kind: feedMsg(t.kind), skill: feedMsg(SKILL_DEF[need].l), v: Math.round(best) },
          ),
        );
        break;
      }
    }
  }
}
