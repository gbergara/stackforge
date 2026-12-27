// [#321] Pure message handler behind the simulation worker (and synchronous fallback tests). It owns the single
// authoritative GameState; no full-state copy is sent in replies except an explicit serialized checkpoint.
import { act, type Action } from "./actions";
import { tick } from "./tick";
import { deserialize, newGame, serialize } from "./state";
import { year } from "./core";
import { registerLocale, setLang, type LocaleFile } from "../i18n/core";
import { buildProjection } from "./projection";
import type { GameState } from "./types";
import type { CheckpointMeta, WorkerReply, WorkerRequest } from "./workerProtocol";

function applyLang(lang?: string, data?: LocaleFile) {
  if (lang && data) registerLocale(lang, data);
  if (lang) setLang(lang);
}

export interface WorkerEngine {
  handle(msg: WorkerRequest): void;
  state(): GameState;
  revision(): number;
  epoch(): number;
}

/** `post` is usually `self.postMessage`; tests pass a direct callback. */
export function createWorkerEngine(post: (msg: WorkerReply) => void): WorkerEngine {
  let S: GameState = deserialize(serialize(newGame(1))),
    revision = 0,
    epoch = 0;

  const reply = (m: WorkerReply) => post(m);
  const meta = (): CheckpointMeta => ({
    gameId: S.gameId,
    day: S.day,
    name: S.company?.name ?? "Freelancer",
    who: S.people.find((p) => p.founder)?.name,
    yr: year(S),
  });

  return {
    handle(raw) {
      if (!raw || typeof raw !== "object" || !("kind" in raw)) return;
      const msg = raw as WorkerRequest;
      if (!("epoch" in msg) || !("requestId" in msg)) return;
      if (msg.kind === "init") {
        epoch = msg.epoch;
        revision = 0;
        try {
          applyLang(msg.lang, msg.localeData);
          S = msg.game ? deserialize(msg.game) : newGame(msg.seed, msg.city, msg.name);
          if (msg.app) S.app = msg.app;
          reply({
            kind: "ready",
            requestId: msg.requestId,
            epoch,
            revision,
            gameId: S.gameId,
            day: S.day,
            checkpoint: serialize(S),
            meta: meta(),
          });
        } catch (e) {
          reply({ kind: "error", requestId: msg.requestId, epoch, revision, message: String((e as Error)?.message ?? e) });
        }
        return;
      }
      if (msg.epoch !== epoch) {
        reply({ kind: "stale", requestId: msg.requestId, epoch, revision, reason: "epoch" });
        return;
      }
      try {
        switch (msg.kind) {
          case "command": {
            if (msg.revision !== revision) {
              reply({ kind: "stale", requestId: msg.requestId, epoch, revision, reason: "revision" });
              return;
            }
            const outcome = act(S, msg.action as Action);
            revision++;
            reply({
              kind: "command",
              requestId: msg.requestId,
              epoch,
              revision,
              outcome,
              projection: msg.project ? buildProjection(S, msg.project) : undefined,
            });
            return;
          }
          case "tick": {
            if (msg.revision !== revision) {
              reply({ kind: "stale", requestId: msg.requestId, epoch, revision, reason: "revision" });
              return;
            }
            const days = Math.max(0, Math.min(100000, Math.floor(msg.days)));
            for (let i = 0; i < days; i++) tick(S);
            revision++;
            reply({
              kind: "tick",
              requestId: msg.requestId,
              epoch,
              revision,
              day: S.day,
              checkpoint: msg.snapshot ? serialize(S) : undefined,
              meta: msg.snapshot ? meta() : undefined,
              projection: msg.project ? buildProjection(S, msg.project) : undefined,
            });
            return;
          }
          case "project": {
            if (msg.revision != null && msg.revision !== revision) {
              reply({ kind: "stale", requestId: msg.requestId, epoch, revision, reason: "revision" });
              return;
            }
            reply({
              kind: "projection",
              requestId: msg.requestId,
              epoch,
              revision,
              projection: buildProjection(S, msg.request),
            });
            return;
          }
          case "lang": {
            applyLang(msg.lang, msg.localeData);
            reply({ kind: "lang", requestId: msg.requestId, epoch, revision });
            return;
          }
          case "snapshot": {
            if (msg.revision !== revision) {
              reply({ kind: "stale", requestId: msg.requestId, epoch, revision, reason: "revision" });
              return;
            }
            reply({ kind: "checkpoint", requestId: msg.requestId, epoch, revision, data: serialize(S), meta: meta(), reason: msg.reason });
            return;
          }
        }
      } catch (e) {
        reply({ kind: "error", requestId: msg.requestId, epoch, revision, message: String((e as Error)?.message ?? e) });
      }
    },
    state: () => S,
    revision: () => revision,
    epoch: () => epoch,
  };
}
