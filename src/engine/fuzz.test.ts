// [#150] Model-based testing with fast-check: random sequences of player actions, with days passing between them, must
// keep every invariant the bots check (scripts/invariants.ts). On a failure fast-check shrinks the sequence to the
// fewest actions that still break it, and prints them with the seed to replay.
import { act, tick } from "../testPlay";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { checks } from "../../scripts/invariants";
import { newGame, type GameState } from "./index";
import { registerNow } from "./incorporation";
import { veteran } from "./state";

const ROLES = ["backend", "frontend", "fullstack", "support", "sales", "designer"];
type Step = { k: number; i: number; j: number; x: number; days: number };
function start(): GameState {
  const s = veteran(newGame(3, "mad"));
  s.savings += 3000;
  registerNow(s, "Fuzz", "llc");
  s.cash = 300_000;
  act(s, { t: "bank" });
  act(s, { t: "cowork" });
  return s;
}
/** Step k picks the action; i, j pick among what exists now (people, teams, jobs, products); x is an amount. */
function apply(s: GameState, { k, i, j, x }: Step) {
  const at = <T>(a: T[], n: number) => (a.length ? a[n % a.length] : undefined);
  const p = at(
      s.people.filter((q) => !q.founder),
      i,
    ),
    t = at(s.teams, j),
    job = at(s.jobs, i),
    pr = at(s.products, j);
  const A: (() => unknown)[] = [
    () => act(s, { t: "newTeam", name: `T${i}` }),
    () => t && s.teams.length > 1 && act(s, { t: "deleteTeam", id: t.id }),
    () => p && t && act(s, { t: "moveMember", person: p.id, team: t.id }),
    () =>
      t &&
      act(s, {
        t: "postJob",
        role: ROLES[i % ROLES.length],
        lvl: j % 4,
        sal: 1000 + x * 40,
        remote: (["onsite", "hybrid", "remote"] as const)[j % 3],
        lang: "en",
        chan: "board",
        team: t.id,
      } as never),
    () => {
      const a = job && at(job.apps, j);
      if (job && a) act(s, { t: "hire", job: job.id, app: a.id, salary: a.ask } as never);
    },
    () => p && act(s, { t: "letGo", id: p.id }),
    () =>
      act(s, {
        t: "newProduct",
        name: `P${i}`,
        cat: (["saas", "shop", "community", "website"] as const)[j % 4],
        model: "sub",
        stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
        features: ["Invoicing"],
        team: s.teams[0].id,
      } as never),
    () => pr && pr.stage === "beta" && act(s, { t: "launch", id: pr.id }),
    () => pr && act(s, { t: "price", id: pr.id, price: 1 + x }),
    () => pr && act(s, { t: "sellProduct", id: pr.id }),
    () => pr && act(s, { t: "shutDown", id: pr.id }),
    () => p && act(s, { t: "raise", id: p.id, pct: x % 20 } as never),
    () => p && act(s, { t: "workMode", id: p.id, mode: (["onsite", "hybrid", "remote"] as const)[j % 3] } as never),
    () => t && act(s, { t: "createTeamFor", people: s.people.slice(0, 1 + (i % 3)).map((q) => q.id), name: `C${j}`, from: t.id } as never),
    // [#348] strategy advisor, executive seats, organizations, policies and team shares
    () => act(s, { t: "advisorAdopt" } as never),
    () => act(s, { t: "execMeet" } as never),
    () => act(s, { t: "execPick", ids: (s.exec?.props ?? []).slice(0, (i % 5) + 1).map((o) => o.id) } as never),
    () => act(s, { t: "execDelegate", v: i % 2 === 0 } as never),
    () => act(s, { t: "execReplan" } as never),
    () =>
      act(s, {
        t: "mySeat",
        d: (["exec", "eng", "marketing", "sales", "finance", "people", "legal", "product", "coo", "security"] as const)[i % 10],
      } as never),
    () => act(s, { t: "autoOrgs" } as never),
    () =>
      act(s, {
        t: "newOrg",
        duty: (["build", "product", "support", "growth", "ops", "security", "sre", "clients", "finance", "people", "legal"] as const)[
          i % 11
        ],
      } as never),
    () => t && act(s, { t: "orgTeam", org: s.orgs?.[0]?.id ?? "", team: t.id, on: j % 2 === 0 } as never),
    () => pr && act(s, { t: "prodFocus", id: pr.id, duty: (["build", "support", "marketing", "sales"] as const)[j % 4], v: 1 } as never),
    () => act(s, { t: "teamJobShare", team: s.teams[0].id, v: 0.2 + (x % 7) * 0.1 } as never),
    () => act(s, { t: "teamFocus", team: s.teams[0].id, clients: j % 2 === 0 } as never),
    () => act(s, { t: "teamMode", team: s.teams[0].id, manual: i % 2 === 0 } as never),
    () => act(s, { t: "setClauses", nc: x % 12, ip: i % 2 === 0, conf: j % 2 === 0 } as never),
    () => act(s, { t: "updateClauses" } as never),
    () =>
      act(s, {
        t: "clientPolicy",
        v: { maxJobs: x % 5, maxShare: 0.3 + (j % 7) * 0.1, risk: (["strict", "balanced", "bold"] as const)[i % 3] },
      } as never),
    () => act(s, { t: "collectionsPolicy", v: { enabled: i % 2 === 0, remindAfter: x % 30, demandAfter: j % 30 } } as never),
    () => pr && act(s, { t: "freeze", id: pr.id, on: j % 2 === 0 } as never),
  ];
  A[k % A.length]();
}

describe("[#150] model-based testing (fast-check)", () => {
  it("random action sequences keep every invariant", async () => {
    const step = fc.record({
      k: fc.nat(100),
      i: fc.nat(100),
      j: fc.nat(100),
      x: fc.nat(100),
      days: fc.integer({ min: 0, max: 20 }),
    });
    await fc.assert(
      fc.property(fc.array(step, { maxLength: 40 }), (steps: Step[]) => {
        const s = start(),
          base = new Set(checks(s));
        for (const st of steps) {
          apply(s, st);
          for (let d = 0; d < st.days; d++) tick(s);
          const now = checks(s).filter((c) => !base.has(c));
          expect(now, `after ${JSON.stringify(st)}`).toEqual([]);
        }
      }),
      { numRuns: 100, seed: 42 },
    );
  }, 180_000);
});
