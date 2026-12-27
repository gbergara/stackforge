// [#321] Worker boundary: command IDs/revisions, stale-reply rejection, compact projections, checkpoints and parity.
import { describe, expect, it } from "vitest";
import { deserialize } from "./state";
import { createWorkerEngine } from "./workerEngine";
import { createCheckpointJournal, createSyncClient, createWorkerClient, type EngineTransport } from "./workerClient";
import type { InitMessage, WorkerReply, WorkerRequest } from "./workerProtocol";
import { locale, localeBundle, setLang, t } from "../i18n/core";
import { projectDashboard, projectJobs, projectPeople } from "./projection";
import { newGame } from "./index";

function wire() {
  const subs = new Set<(m: WorkerReply) => void>();
  let engine!: ReturnType<typeof createWorkerEngine>;
  const transport: EngineTransport = {
    send: (msg: WorkerRequest) => engine.handle(msg),
    subscribe: (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
  };
  engine = createWorkerEngine((m) => {
    for (const f of [...subs]) f(m);
  });
  return { engine, client: createWorkerClient(transport), transport };
}

function numericState(json: string) {
  const s = deserialize(json);
  return {
    gameId: s.gameId,
    day: s.day,
    cash: Math.round(s.cash),
    savings: Math.round(s.savings),
    people: s.people.map((p) => [p.id, p.name, p.level, p.salary, Math.round(p.morale)]),
    jobs: s.jobs.map((j) => [j.id, j.role, j.lvl, j.sal, j.apps.length]),
  };
}

describe("[#321] simulation worker boundary", () => {
  it("parity: the worker and synchronous fallback produce identical state and projections", async () => {
    const w = wire(),
      sync = createSyncClient(),
      init = { seed: 921, city: "mad", name: "WorkerCo", lang: "en" };
    const base = createSyncClient(),
      initial = await base.init(init);
    await w.client.init({ game: initial.checkpoint, lang: "en" });
    await sync.init({ game: initial.checkpoint, lang: "en" });
    const steps = [
      (c: typeof sync) => c.command({ t: "register", name: "WorkerCo", form: "llc" } as never),
      (c: typeof sync) => c.command({ t: "bank" } as never),
      (c: typeof sync) => c.command({ t: "cowork" } as never),
      (c: typeof sync) =>
        c.command({ t: "postJob", role: "backend", lvl: 1, sal: 2500, remote: "hybrid", lang: "", chan: "board", team: "t0" } as never),
    ];
    for (const step of steps) expect((await step(w.client)).outcome).toBe((await step(sync)).outcome);
    expect((await w.client.tick(12, true)).day).toBe((await sync.tick(12, true)).day);
    const a = await w.client.project({ screen: "people", query: { q: "you", page: 1, pageSize: 5 } });
    const b = await sync.project({ screen: "people", query: { q: "you", page: 1, pageSize: 5 } });
    expect(a.projection).toEqual(b.projection);
    expect((await w.client.project({ screen: "dashboard" })).projection).toEqual((await sync.project({ screen: "dashboard" })).projection);
    const ws = await w.client.snapshot("manual"),
      ss = await sync.snapshot("manual");
    expect(ws.data).toBe(ss.data);
    // language changes do not alter numbers or deterministic replay
    await w.client.lang("es");
    await sync.lang("es");
    await w.client.tick(4, true);
    await sync.tick(4, true);
    const esW = await w.client.snapshot("manual"),
      esS = await sync.snapshot("manual");
    expect(numericState(esW.data)).toEqual(numericState(esS.data));
    const en = createSyncClient();
    await en.init({ game: initial.checkpoint, lang: "en" });
    for (const step of steps) await step(en);
    await en.tick(16, true);
    expect(numericState(esW.data)).toEqual(numericState((await en.snapshot("manual")).data));
  });

  it("[#345] sends and registers the locale table with init/lang instead of bundling locales in the worker", () => {
    try {
      const localeData = {
        _lang: { name: "Test", flag: "T", locale: "zz-ZZ" },
        Advance: "Avanzar",
      };
      const seen: WorkerReply[] = [],
        raw = createWorkerEngine((m) => seen.push(m));
      raw.handle({ kind: "init", requestId: 1, epoch: 1, seed: 5, city: "mad", name: "R", lang: "zz", localeData });
      expect(t("Advance")).toBe("Avanzar");
      expect(locale()).toBe("zz-ZZ");
      raw.handle({
        kind: "lang",
        requestId: 2,
        epoch: 1,
        lang: "yy",
        localeData: { _lang: { name: "Other", flag: "Y", locale: "yy-YY" }, Advance: "Avanzar dos" },
      });
      expect(t("Advance")).toBe("Avanzar dos");
      expect(locale()).toBe("yy-YY");

      const sent: WorkerRequest[] = [];
      const client = createWorkerClient({ send: (m) => sent.push(m), subscribe: () => () => {} });
      void client.init({ seed: 1, city: "mad", name: "Locale", lang: "es" });
      expect((sent[0] as InitMessage).localeData).toBe(localeBundle("es"));
    } finally {
      setLang("en");
    }
  });

  it("[#187] worker checkpoints record the app version sent with init", () => {
    const seen: WorkerReply[] = [],
      raw = createWorkerEngine((m) => seen.push(m));
    raw.handle({ kind: "init", requestId: 1, epoch: 1, seed: 5, city: "mad", name: "Ver", lang: "en", app: "9.9.9" });
    const ready = seen.find((m) => m.kind === "ready") as { checkpoint: string } | undefined;
    expect(ready && JSON.parse(ready.checkpoint).app).toBe("9.9.9");
    raw.handle({ kind: "snapshot", requestId: 2, epoch: 1, revision: 0, reason: "manual" });
    const cp = seen.find((m) => m.kind === "checkpoint") as { data: string } | undefined;
    expect(cp && JSON.parse(cp.data).app).toBe("9.9.9");
  });

  it("rejects stale command revisions and ignores replies from a previous game epoch", async () => {
    // direct worker protocol: a second command with the same revision is stale
    const seen: WorkerReply[] = [],
      raw = createWorkerEngine((m) => seen.push(m));
    raw.handle({ kind: "init", requestId: 1, epoch: 1, seed: 5, city: "mad", name: "R", lang: "en" });
    raw.handle({ kind: "command", requestId: 2, epoch: 1, revision: 0, action: { t: "bank" } as never });
    raw.handle({ kind: "command", requestId: 3, epoch: 1, revision: 0, action: { t: "bank" } as never });
    expect(seen.some((m) => m.kind === "stale" && m.reason === "revision")).toBe(true);
    expect(seen.some((m) => m.kind === "command" && m.requestId === 2)).toBe(true);

    // a reply from the previous game epoch is ignored after starting a new game
    const subs = new Set<(m: WorkerReply) => void>(),
      sent: WorkerRequest[] = [],
      client = createWorkerClient({
        send: (m) => sent.push(m),
        subscribe: (f) => {
          subs.add(f);
          return () => subs.delete(f);
        },
      }),
      reply = (m: WorkerReply) => subs.forEach((f) => f(m));
    const slow = client.init({ seed: 3, city: "mad", name: "Slow", lang: "en" }).catch((e) => String(e));
    const fast = client.init({ seed: 4, city: "mad", name: "Fast", lang: "en" });
    expect(sent).toHaveLength(2);
    reply({
      kind: "ready",
      requestId: sent[0].requestId,
      epoch: sent[0].epoch,
      revision: 99,
      gameId: "old",
      day: 99,
      checkpoint: "{}",
      meta: { gameId: "old", day: 99, name: "Old", yr: 1996 },
    });
    expect(client.revision()).toBe(0);
    reply({
      kind: "ready",
      requestId: sent[1].requestId,
      epoch: sent[1].epoch,
      revision: 0,
      gameId: "fast",
      day: 0,
      checkpoint: "{}",
      meta: { gameId: "fast", day: 0, name: "Fast", yr: 1996 },
    });
    expect((await fast).gameId).toBe("fast");
    expect(String(await slow)).toMatch(/superseded/);
    expect(client.revision()).toBe(0);
  });

  it("projects only visible rows and pages/search indexes compactly", () => {
    const s = newGame(77, "mad", "ProjCo");
    s.people = [
      ...s.people,
      ...Array.from({ length: 25 }, (_, i) => ({
        ...s.people[0],
        id: "p" + i,
        name: `Worker ${String(i).padStart(2, "0")}`,
        founder: false,
        level: 1,
        salary: 2000 + i * 10,
        morale: 75,
      })),
    ];
    const first = projectPeople(s, { page: 1, pageSize: 7 });
    expect(first.total).toBe(26);
    expect(first.rows).toHaveLength(7);
    expect(first.pages).toBe(4);
    expect(JSON.stringify(first)).not.toContain("ledger");
    expect(JSON.stringify(first)).not.toContain("feed");
    const second = projectPeople(s, { page: 2, pageSize: 7 });
    expect(second.rows[0].id).not.toBe(first.rows[0].id);
    const found = projectPeople(s, { q: "worker 1", pageSize: 50 });
    expect(found.matched).toBe(10);
    expect(found.rows.every((r) => r.name.includes("Worker 1"))).toBe(true);
    const dash = projectDashboard(s);
    expect(dash).toMatchObject({ gameId: s.gameId, people: 26, day: s.day, speed: s.speed, mrr: 0, liveProducts: 0 });
    expect(Array.isArray(dash.products)).toBe(true);
    expect(Array.isArray(dash.decisions)).toBe(true);
    expect(JSON.stringify(dash)).not.toContain("ledger");
    expect(JSON.stringify(dash)).not.toContain("world");
    expect(projectJobs(s).openJobs).toBe(0);
  });

  it("checkpoints are serialized by the worker, ordered by revision, and restore after a crash", async () => {
    const w = wire(),
      journal = createCheckpointJournal();
    await w.client.init({ seed: 7, city: "mad", name: "Checkpoint", lang: "en" });
    await w.client.command({ t: "register", name: "Checkpoint", form: "llc" } as never);
    const cp = await w.client.snapshot("autosave");
    expect(journal.accept(w.client.epoch(), cp.revision, cp.data, "autosave")).toBe(true);
    expect(journal.accept(w.client.epoch(), cp.revision, cp.data, "autosave")).toBe(false);
    expect(journal.accept(w.client.epoch(), Math.max(0, cp.revision - 1), '{"old":1}', "autosave")).toBe(false);
    expect(journal.accept(w.client.epoch() + 1, cp.revision + 5, "{}", "manual")).toBe(true);
    const fresh = wire(),
      restored = await fresh.client.init({ game: cp.data, lang: "en" });
    expect(restored.checkpoint).toBe(cp.data);
    expect(cp.meta).toMatchObject({ gameId: deserialize(cp.data).gameId, day: deserialize(cp.data).day, yr: 1996 });
    const tick = await fresh.client.tick(1, true, { screen: "dashboard" });
    expect(tick.meta?.day).toBe(tick.day);
    expect(tick.projection?.screen).toBe("dashboard");
    const d = (await fresh.client.project({ screen: "dashboard" })).projection.projection as { gameId?: string };
    expect(d.gameId).toBe(deserialize(cp.data).gameId);
  });

  it("returns checkpoint metadata and tick projections without sending the full state", async () => {
    const w = wire();
    const ready = await w.client.init({ seed: 921, city: "mad", name: "MetaCo", lang: "en" });
    expect(ready.meta).toMatchObject({ gameId: ready.gameId, day: 0, name: "Freelancer", yr: 1996 });
    const tick = await w.client.tick(2, true, { screen: "dashboard" });
    expect(tick.day).toBe(2);
    expect(tick.meta?.day).toBe(2);
    expect(tick.projection?.screen).toBe("dashboard");
    expect(JSON.stringify(tick.projection)).not.toContain('"world"');
    const snap = await w.client.snapshot("manual");
    expect(snap.meta).toMatchObject({ gameId: ready.gameId, day: 2, name: "Freelancer" });
  });

  it("rejects pending worker requests when the worker transport fails", async () => {
    let fail: ((message: string) => void) | undefined;
    const client = createWorkerClient({
      send: () => {},
      subscribe: () => () => {},
      subscribeError: (handler) => {
        fail = handler;
        return () => {};
      },
    });
    const pending = client.init({ seed: 8, city: "mad", name: "Crash", lang: "en" }).catch((e) => String(e));
    fail?.("worker crashed");
    expect(String(await pending)).toMatch(/worker crashed/);
  });
});
