// [#321] Main-thread client for the simulation worker, plus the synchronous EngineClient implementation used as
// fallback and as the parity oracle in tests. Stale replies (old game epoch/request id) are dropped.
import { act, type Action } from "./actions";
import { tick } from "./tick";
import { deserialize, newGame, serialize } from "./state";
import { localeBundle, setLang } from "../i18n/core";
import { year } from "./core";
import { buildProjection, type ProjectionEnvelope, type ProjectionRequest } from "./projection";
import type { GameState } from "./types";
import type { CheckpointMeta, WorkerReply, WorkerRequest } from "./workerProtocol";

export interface EngineClient {
  init(o: {
    game?: string;
    seed?: number;
    city?: string;
    name?: string;
    lang?: string;
    app?: string;
  }): Promise<{ revision: number; gameId: string; checkpoint: string; meta: CheckpointMeta }>;
  command(action: Action, project?: ProjectionRequest): Promise<{ outcome: string; revision: number; projection?: ProjectionEnvelope }>;
  tick(
    days: number,
    snapshot?: boolean,
    project?: ProjectionRequest,
  ): Promise<{ revision: number; day: number; checkpoint?: string; meta?: CheckpointMeta; projection?: ProjectionEnvelope }>;
  project(request: ProjectionRequest, revision?: number): Promise<{ revision: number; projection: ProjectionEnvelope }>;
  lang(lang: string): Promise<number>;
  snapshot(reason?: "autosave" | "manual" | "exit"): Promise<{ revision: number; data: string; meta: CheckpointMeta; reason: string }>;
  recover(checkpoint: string): Promise<{ revision: number; gameId: string; meta: CheckpointMeta }>;
  revision(): number;
  epoch(): number;
  dispose?(): void;
}

const DEFAULT_LANG = () => (typeof document !== "undefined" ? document.documentElement.lang || "en" : "en");

export function createSyncClient(): EngineClient {
  let S: GameState = newGame(1),
    revision = 0,
    epoch = 0,
    lang = "en";
  return {
    async init(o) {
      epoch++;
      revision = 0;
      lang = o.lang ?? DEFAULT_LANG();
      setLang(lang);
      S = o.game ? deserialize(o.game) : newGame(o.seed, o.city, o.name);
      if (o.app) S.app = o.app;
      return {
        revision,
        gameId: S.gameId,
        checkpoint: serialize(S),
        meta: {
          gameId: S.gameId,
          day: S.day,
          name: S.company?.name ?? "Freelancer",
          who: S.people.find((p) => p.founder)?.name,
          yr: year(S),
        },
      };
    },
    async command(action, project) {
      const outcome = act(S, action);
      revision++;
      return { outcome, revision, projection: project ? buildProjection(S, project) : undefined };
    },
    async tick(days, snapshot, project) {
      for (let i = 0; i < Math.max(0, days); i++) tick(S);
      revision++;
      return {
        revision,
        day: S.day,
        checkpoint: snapshot ? serialize(S) : undefined,
        meta: snapshot
          ? { gameId: S.gameId, day: S.day, name: S.company?.name ?? "Freelancer", who: S.people.find((p) => p.founder)?.name, yr: year(S) }
          : undefined,
        projection: project ? buildProjection(S, project) : undefined,
      };
    },
    async project(request) {
      return { revision, projection: buildProjection(S, request) };
    },
    async lang(next) {
      lang = next;
      setLang(lang);
      return revision;
    },
    async snapshot(reason = "manual") {
      return {
        revision,
        data: serialize(S),
        meta: {
          gameId: S.gameId,
          day: S.day,
          name: S.company?.name ?? "Freelancer",
          who: S.people.find((p) => p.founder)?.name,
          yr: year(S),
        },
        reason,
      };
    },
    async recover(checkpoint) {
      epoch++;
      revision = 0;
      S = deserialize(checkpoint);
      if (lang) setLang(lang);
      return {
        revision,
        gameId: S.gameId,
        meta: {
          gameId: S.gameId,
          day: S.day,
          name: S.company?.name ?? "Freelancer",
          who: S.people.find((p) => p.founder)?.name,
          yr: year(S),
        },
      };
    },
    revision: () => revision,
    epoch: () => epoch,
  };
}

export interface EngineTransport {
  send(msg: WorkerRequest): void;
  subscribe(handler: (msg: WorkerReply) => void): () => void;
  subscribeError?(handler: (message: string) => void): () => void;
}

/** Worker client. Every request has a monotonic id; replies from an older game epoch are ignored. */
export function createWorkerClient(transport: EngineTransport): EngineClient {
  let epoch = 0,
    nextId = 1,
    revision = 0,
    lastLang: string | undefined,
    lastApp: string | undefined;
  let latestCheckpoint: { epoch: number; revision: number; data: string } | null = null;
  type Pending = {
    id: number;
    epoch: number;
    resolve: (m: WorkerReply) => void;
    reject: (e: Error) => void;
  };
  const pending = new Map<number, Pending>();
  const cancelOld = (keepEpoch: number) => {
    for (const [id, p] of pending)
      if (p.epoch !== keepEpoch) {
        pending.delete(id);
        p.reject(new Error("superseded by a new game"));
      }
  };

  transport.subscribe((msg) => {
    if (msg.epoch !== epoch) return; // late reply from a previous game
    const p = pending.get(msg.requestId);
    if (!p || p.epoch !== epoch) return;
    pending.delete(msg.requestId);
    if (msg.kind === "error") p.reject(new Error(msg.message));
    else p.resolve(msg);
  });
  transport.subscribeError?.((message) => {
    for (const [, p] of pending) p.reject(new Error(message));
    pending.clear();
  });

  const request = (make: (requestId: number, epoch: number) => WorkerRequest) =>
    new Promise<WorkerReply>((resolve, reject) => {
      const requestId = nextId++;
      pending.set(requestId, { id: requestId, epoch, resolve, reject });
      transport.send(make(requestId, epoch));
    });
  const accept = (msg: WorkerReply, expected: number) => {
    if (msg.kind === "stale") throw new Error(`stale ${msg.reason} reply (server revision ${msg.revision}, expected ${expected})`);
    void expected;
    revision = msg.revision;
    if (msg.kind === "checkpoint" || (msg.kind === "ready" && msg.checkpoint) || (msg.kind === "tick" && msg.checkpoint)) {
      const data = msg.kind === "checkpoint" ? msg.data : msg.checkpoint!;
      if (
        !latestCheckpoint ||
        msg.epoch > latestCheckpoint.epoch ||
        (msg.epoch === latestCheckpoint.epoch && msg.revision >= latestCheckpoint.revision)
      )
        latestCheckpoint = { epoch: msg.epoch, revision: msg.revision, data };
    }
    return msg;
  };

  return {
    async init(o) {
      epoch++;
      cancelOld(epoch);
      revision = 0;
      lastLang = o.lang ?? DEFAULT_LANG();
      lastApp = o.app;
      const r = await request((requestId, e) => ({
        kind: "init",
        requestId,
        epoch: e,
        ...o,
        lang: lastLang!,
        localeData: localeBundle(lastLang!),
        app: lastApp,
      }));
      const msg = accept(r, 0);
      if (msg.kind !== "ready") throw new Error("unexpected init reply");
      return { revision, gameId: msg.gameId, checkpoint: msg.checkpoint, meta: msg.meta };
    },
    async command(action, project) {
      const r = await request((requestId, e) => ({
        kind: "command",
        requestId,
        epoch: e,
        revision,
        action,
        project,
      }));
      const msg = accept(r, revision);
      if (msg.kind !== "command") throw new Error("unexpected command reply");
      return { outcome: msg.outcome, revision, projection: msg.projection };
    },
    async tick(days, snapshot, project) {
      const r = await request((requestId, e) => ({
        kind: "tick",
        requestId,
        epoch: e,
        revision,
        days,
        snapshot,
        project,
      }));
      const msg = accept(r, revision);
      if (msg.kind !== "tick") throw new Error("unexpected tick reply");
      return { revision, day: msg.day, checkpoint: msg.checkpoint, meta: msg.meta, projection: msg.projection };
    },
    async project(req, rev) {
      const r = await request((requestId, e) => ({
        kind: "project",
        requestId,
        epoch: e,
        revision: rev ?? revision,
        request: req,
      }));
      const msg = accept(r, rev ?? revision);
      if (msg.kind !== "projection") throw new Error("unexpected projection reply");
      return { revision, projection: msg.projection };
    },
    async lang(next) {
      lastLang = next;
      const r = await request((requestId, e) => ({ kind: "lang", requestId, epoch: e, lang: next, localeData: localeBundle(next) }));
      const msg = accept(r, revision);
      if (msg.kind !== "lang") throw new Error("unexpected lang reply");
      return revision;
    },
    async snapshot(reason = "manual") {
      const r = await request((requestId, e) => ({ kind: "snapshot", requestId, epoch: e, revision, reason }));
      const msg = accept(r, revision);
      if (msg.kind !== "checkpoint") throw new Error("unexpected snapshot reply");
      return { revision, data: msg.data, meta: msg.meta, reason: msg.reason };
    },
    async recover(checkpoint) {
      epoch++;
      cancelOld(epoch);
      revision = 0;
      lastLang ??= DEFAULT_LANG();
      const r = await request((requestId, e) => ({
        kind: "init",
        requestId,
        epoch: e,
        game: checkpoint,
        lang: lastLang!,
        localeData: localeBundle(lastLang!),
        app: lastApp,
      }));
      const msg = accept(r, 0);
      if (msg.kind !== "ready") throw new Error("unexpected recover reply");
      return { revision, gameId: msg.gameId, meta: msg.meta };
    },
    revision: () => revision,
    epoch: () => epoch,
  };
}

/** Latest acknowledged checkpoint journal: commits arrive in revision order even if async writes finish out of order. */
export interface CheckpointJournal {
  accept(epoch: number, revision: number, data: string, reason: string): boolean;
  latest(): { epoch: number; revision: number; data: string; reason: string } | null;
}
export function createCheckpointJournal(): CheckpointJournal {
  let latest: { epoch: number; revision: number; data: string; reason: string } | null = null;
  return {
    accept(epoch, revision, data, reason) {
      if (latest && (epoch < latest.epoch || (epoch === latest.epoch && revision <= latest.revision))) return false;
      latest = { epoch, revision, data, reason };
      return true;
    },
    latest: () => latest,
  };
}

/** Minimal Worker-like handle (browser Worker or a test double). */
export interface WorkerLike {
  postMessage(msg: unknown): void;
  addEventListener(type: "message", cb: (ev: { data: unknown }) => void): void;
  removeEventListener(type: "message", cb: (ev: { data: unknown }) => void): void;
}
export function transportFromWorker(worker: WorkerLike): EngineTransport {
  const subs = new Set<(msg: WorkerReply) => void>(),
    listener = (ev: { data: unknown }) => {
      for (const f of subs) f(ev.data as WorkerReply);
    };
  worker.addEventListener("message", listener);
  return {
    send: (msg) => worker.postMessage(msg),
    subscribe: (handler) => {
      subs.add(handler);
      return () => {
        subs.delete(handler);
        if (!subs.size) worker.removeEventListener("message", listener);
      };
    },
  };
}
/** Pick the worker when a Worker handle is given, otherwise the synchronous main-thread fallback. */
export function createEngineClient(worker?: WorkerLike): EngineClient {
  return worker ? createWorkerClient(transportFromWorker(worker)) : createSyncClient();
}
