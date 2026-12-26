// [#181] When someone hands in their notice, list what depends on them (sole client jobs, products where they are the
// only builder, on-call rotas) with the deadlines at risk and one-click ways to cover them.
import type { Action } from "./actions";
import { feedMsg, type FeedMessage } from "../i18n/messages";
import { TOP_MGR, roleOf } from "./data/people";
import type { Contract, GameState, Person, Product, Team } from "./types";

export interface NoticeRisk {
  c: Contract;
  team: Team;
  pct: number;
  /** days until the deadline (negative when already past) */
  left: number;
}

export interface NoticeCandidate {
  p: Person;
  from: Team | null;
  fit: number;
}

export interface NoticeImpact {
  targetTeam: Team | null;
  contracts: NoticeRisk[];
  products: Product[];
  onCall: { p: Product; others: number }[];
  candidate: NoticeCandidate | null;
}

const isExec = (p: Person) => p.role === "ceo" || p.role === "coo" || (p.track === "mgr" && p.level >= TOP_MGR);
/** People who can build or keep a product running. */
const isBuilder = (p: Person) => p.founder || ["eng", "qa", "design", "ops", "security"].includes(roleOf(p.role).d);

/** What depends on this person right now, plus the best internal person to move into their team. */
export function noticeImpact(s: GameState, p: Person): NoticeImpact {
  const people = new Map(s.people.map((x) => [x.id, x]));
  const pTeam = s.teams.find((t) => t.members.includes(p.id)) ?? null;
  const contracts: NoticeRisk[] = [];
  for (const c of s.contracts ?? []) {
    const team = s.teams.find((t) => t.alloc.some((a) => a.target.kind === "contract" && a.target.id === c.id && (a.share ?? 0) > 0));
    if (!team?.members.includes(p.id)) continue;
    if (team.members.some((id) => id !== p.id && people.has(id))) continue;
    const total = c.tasks.reduce((a, t) => a + t.total, 0),
      done = c.tasks.reduce((a, t) => a + Math.min(t.total, t.done), 0);
    contracts.push({ c, team, pct: total ? (done / total) * 100 : 0, left: c.dl - (s.day - c.start) });
  }
  contracts.sort((a, b) => a.left - b.left);
  const products: Product[] = [];
  if (isBuilder(p))
    for (const pr of s.products ?? []) {
      const teams = s.teams.filter((t) => t.alloc.some((a) => a.target.kind === "product" && a.target.id === pr.id && (a.share ?? 0) > 0));
      if (!teams.some((t) => t.members.includes(p.id))) continue;
      const others = new Set<string>();
      for (const t of teams)
        for (const id of t.members) {
          if (id === p.id) continue;
          const x = people.get(id);
          if (x && isBuilder(x) && !x.notice) others.add(id);
        }
      if (!others.size) products.push(pr);
    }
  const onCall: { p: Product; others: number }[] = [];
  for (const pr of s.products ?? []) {
    const on = s.people.filter((x) =>
      (x.activities ?? []).some(
        (a) => a.target?.kind === "product" && a.target.id === pr.id && (a.task === "Run" || a.detail?.kind === "ops"),
      ),
    );
    if (on.some((x) => x.id === p.id)) onCall.push({ p: pr, others: Math.max(0, on.length - 1) });
  }
  const targetTeam = pTeam ?? contracts[0]?.team ?? null;
  let candidate: NoticeCandidate | null = null;
  if (targetTeam) {
    const w = roleOf(p.role).w,
      tot = w.reduce((a, x) => a + x, 0) || 1,
      fit = (x: Person) => {
        const base = w.reduce((a, wi, i) => a + wi * x.sk[i], 0) / tot;
        return p.track === "mgr" ? base * 0.6 + x.lead * 0.4 : base;
      },
      pool = s.people.filter((x) => x.id !== p.id && !x.founder && !x.notice && !isExec(x) && !targetTeam.members.includes(x.id));
    pool.sort(
      (a, b) => fit(b) - fit(a) || (roleOf(b.role).d === roleOf(p.role).d ? 1 : 0) - (roleOf(a.role).d === roleOf(p.role).d ? 1 : 0),
    );
    const pick = pool[0];
    if (pick)
      candidate = {
        p: pick,
        from: s.teams.find((t) => t.members.includes(pick.id)) ?? null,
        fit: fit(pick),
      };
  }
  return { targetTeam, contracts, products, onCall, candidate };
}

/** The "what depends on them" paragraph, kept as a translatable message. */
export function noticeImpactMsg(imp: NoticeImpact): FeedMessage {
  const bullets: FeedMessage[] = [];
  for (const r of imp.contracts)
    bullets.push(
      feedMsg("{{title}} for {{client}} ({{pct}}% done): {{deadline}}. No one else is on it.", {
        title: r.c.title,
        client: r.c.client,
        pct: Math.round(r.pct),
        deadline: r.left >= 0 ? feedMsg("due in {{n}} days", { n: r.left }) : feedMsg("{{n}} days past due", { n: -r.left }),
      }),
    );
  for (const pr of imp.products)
    bullets.push(feedMsg("{{name}}: they are the only builder, so its work stops when they leave.", { name: pr.name }));
  for (const o of imp.onCall)
    bullets.push(
      feedMsg("On call for {{name}}{{detail}}.", {
        name: o.p.name,
        detail:
          o.others === 0
            ? feedMsg(" (nobody else is on the rota)")
            : feedMsg(" ({{n}} other{{v1}} on the rota)", { n: o.others, v1: o.others === 1 ? "" : "s" }),
      }),
    );
  if (!bullets.length) return feedMsg(" Nothing else depends on them right now.");
  const list = bullets.map((b) => feedMsg("• {{v0}}", { v0: b })).reduce((a, b) => feedMsg("{{v0}}\n{{v1}}", { v0: a, v1: b }));
  return feedMsg("\n\nWhat depends on them:\n{{v0}}", { v0: list });
}

/** One-click options to cover the dependencies while they serve their notice. */
export function noticeExtraChoices(p: Person, imp: NoticeImpact): { label: FeedMessage; action: Action }[] {
  const out: { label: FeedMessage; action: Action }[] = [];
  if (imp.candidate && imp.targetTeam)
    out.push({
      label: feedMsg("Move {{name}} into {{team}}{{from}}", {
        name: imp.candidate.p.name.split(" ")[0],
        team: imp.targetTeam.name,
        from: imp.candidate.from ? feedMsg(" from {{team}}", { team: imp.candidate.from.name }) : "",
      }),
      action: { t: "moveMember", person: imp.candidate.p.id, team: imp.targetTeam.id },
    });
  if (imp.targetTeam)
    out.push({
      label: feedMsg("Post a job to replace {{name}}", { name: p.name.split(" ")[0] }),
      action: { t: "replaceNotice", id: p.id, team: imp.targetTeam.id },
    });
  let asks = 0;
  for (const r of imp.contracts) {
    if (asks >= 2) break;
    if ((r.c.asks ?? 0) >= 2) continue;
    out.push({
      label: feedMsg("Ask {{client}} for more time", { client: r.c.client }),
      action: { t: "askExtension", id: r.c.id, days: 7 },
    });
    asks++;
  }
  return out;
}
