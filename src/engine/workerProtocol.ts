// [#321] Message contract between the UI/main thread and the simulation worker. Commands carry an id and the
// revision they expect; replies carry the game epoch and committed revision so stale replies are discarded.
import type { Action } from "./actions";
import type { LocaleFile } from "../i18n/core";
import type { ProjectionEnvelope, ProjectionRequest } from "./projection";

export interface InitMessage {
  kind: "init";
  requestId: number;
  epoch: number;
  game?: string;
  seed?: number;
  city?: string;
  name?: string;
  lang: string;
  /** [#345] the language's translation table, so the worker does not bundle every locale */
  localeData?: LocaleFile;
  /** [#187] app version that writes this worker's checkpoints */
  app?: string;
}
export interface CommandMessage {
  kind: "command";
  requestId: number;
  epoch: number;
  revision: number;
  action: Action;
  project?: ProjectionRequest;
}
export interface TickMessage {
  kind: "tick";
  requestId: number;
  epoch: number;
  revision: number;
  days: number;
  snapshot?: boolean;
  project?: ProjectionRequest;
}
export interface ProjectMessage {
  kind: "project";
  requestId: number;
  epoch: number;
  revision?: number;
  request: ProjectionRequest;
}
export interface LangMessage {
  kind: "lang";
  requestId: number;
  epoch: number;
  lang: string;
  /** [#345] the language's translation table */
  localeData?: LocaleFile;
}
export interface SnapshotMessage {
  kind: "snapshot";
  requestId: number;
  epoch: number;
  revision: number;
  reason: "autosave" | "manual" | "exit";
}
export type WorkerRequest = InitMessage | CommandMessage | TickMessage | ProjectMessage | LangMessage | SnapshotMessage;

export interface CheckpointMeta {
  gameId: string;
  day: number;
  name: string;
  who?: string;
  yr: number;
}
export interface ReadyReply {
  kind: "ready";
  requestId: number;
  epoch: number;
  revision: number;
  gameId: string;
  day: number;
  checkpoint: string;
  meta: CheckpointMeta;
}
export interface CommandReply {
  kind: "command";
  requestId: number;
  epoch: number;
  revision: number;
  outcome: string;
  projection?: ProjectionEnvelope;
}
export interface TickReply {
  kind: "tick";
  requestId: number;
  epoch: number;
  revision: number;
  day: number;
  checkpoint?: string;
  meta?: CheckpointMeta;
  projection?: ProjectionEnvelope;
}
export interface ProjectionReply {
  kind: "projection";
  requestId: number;
  epoch: number;
  revision: number;
  projection: ProjectionEnvelope;
}
export interface LangReply {
  kind: "lang";
  requestId: number;
  epoch: number;
  revision: number;
}
export interface CheckpointReply {
  kind: "checkpoint";
  requestId: number;
  epoch: number;
  revision: number;
  data: string;
  meta: CheckpointMeta;
  reason: "autosave" | "manual" | "exit";
}
export interface StaleReply {
  kind: "stale";
  requestId: number;
  epoch: number;
  revision: number;
  reason: "epoch" | "revision";
}
export interface ErrorReply {
  kind: "error";
  requestId: number;
  epoch: number;
  revision: number;
  message: string;
}
export type WorkerReply = ReadyReply | CommandReply | TickReply | ProjectionReply | LangReply | CheckpointReply | StaleReply | ErrorReply;
