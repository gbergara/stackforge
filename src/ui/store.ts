import { dateLoc } from "../engine/core";
import { tr, tx, perLang, setLang, translatedKeys } from "../i18n";
import { jobTitles } from "../engine/people";
// The UI store: holds the game, runs the clock, saves, and lets React re-render on change.
import { dbDelete, dbGet, dbMetaAll, dbOk, dbPut, onDbReady, persist, usage, type DbSave, type DbMeta } from "./idb";
import { useSyncExternalStore } from "react";
import { deserialize, year, serialize, type Action, type GameState } from "../engine";
import { changedByHand, newGame, pass, play, rulesOn, startRules } from "./rules";
import { dow } from "../engine/core";
import { SCHED_DAYS } from "../engine/people";
import { downloadFile, desktop, fileAutosave, fileLatest, filesOn } from "./savefile";
import { isNewerVersion, setStoredChannel, switchChannelUrl } from "./versions";
import { createIdbChunkBackend } from "./chunkIdb";
import { exportChunkArchive, importChunkArchive, readChunkSnapshot, writeChunkSnapshot } from "../engine/chunkSave";

const AUTO = "stackforge.v2.autosave",
  SAVE = "stackforge.v2.save";
const DAY_MS = 14400; // one game day at 1× = 14.4 s (0.6 s per game hour)

declare global {
  interface Window {
    claude?: {
      hot?: {
        snapshot?: (f: () => unknown) => void;
        ready?: (f: (d: Record<string, unknown>) => void) => void;
        data?: Record<string, unknown>;
      };
    };
  }
}

let S: GameState = null as unknown as GameState;
let version = 0;
let toastMsg: { text: string; id: number } | null = null;
const subs = new Set<() => void>();
const emit = () => {
  version++;
  subs.forEach((f) => f());
};
export const subscribe = (f: () => void) => {
  subs.add(f);
  return () => subs.delete(f);
};
export function useGame(): GameState {
  useSyncExternalStore(subscribe, () => version);
  return S;
}
/** [#187] the newer-version save prompt, or null. */
export function useNewerSave(): NewerSaveInfo | null {
  useSyncExternalStore(subscribe, () => version);
  return newerSave;
}
export const newerSaveBlocked = () => newerSave !== null;
function noticeNewer(info: NewerSaveInfo) {
  newerSave = info;
  emit();
}
function blockedByNewer(t: string, g: GameState, source: string): boolean {
  if (g.app && isNewerVersion(g.app, __APP_VERSION__)) {
    noticeNewer({ app: g.app, data: t, source, originalId: g.gameId });
    return true;
  }
  return false;
}
export function dismissNewerSave() {
  if (!newerSave) return;
  newerSave = null;
  emit();
}
/** [#187] Switch to the latest build (the modal's primary action when hosted). */
export function switchToLatestBuild(): boolean {
  const url = switchChannelUrl("latest");
  if (!url) return false;
  setStoredChannel("latest");
  location.assign(url);
  return true;
}
/** [#187] Open the blocked newer save as a copy with a new game id: the original stays untouched in its slot. */
export function loadNewerCopy(): boolean {
  const cur = newerSave;
  if (!cur) return false;
  try {
    const g = deserialize(cur.data);
    g.gameId = `${g.gameId || "game"}-copy-${Date.now().toString(36)}`;
    g.app = __APP_VERSION__;
    newerSave = null;
    autoEpoch++;
    S = g;
    forceGame(g.gameId);
    hadSave = true;
    landingFor = null;
    try {
      sessionStorage.setItem(IN_GAME, g.gameId);
    } catch {}
    save(AUTO);
    toast(tr("Loaded a copy as a new game. The original save was left untouched."));
    emit();
    return true;
  } catch (e) {
    toast(tr("That newer save didn't load: {{v0}}", { v0: String((e as Error)?.message ?? e).slice(0, 80) }));
    return false;
  }
}
// The clock ticks every animation frame while time runs, but the whole app only re-renders when a day closes or an
// action changes the game; the header clock and living offices subscribe to this lighter counter instead.
let clockV = 0;
const clockSubs = new Set<() => void>();
const emitClock = () => {
  clockV++;
  clockSubs.forEach((f) => f());
};
const subscribeClock = (f: () => void) => {
  clockSubs.add(f);
  return () => clockSubs.delete(f);
};
export function useClock(): number {
  return useSyncExternalStore(
    subscribeClock,
    () => clockV,
    () => clockV,
  );
}
export const game = () => S;
export function useToast() {
  useSyncExternalStore(subscribe, () => version);
  return toastMsg;
}
export function toast(text: string) {
  if (!text) return;
  toastMsg = { text, id: Date.now() };
  emit();
  setTimeout(() => {
    if (toastMsg && Date.now() - toastMsg.id >= 3400) {
      toastMsg = null;
      emit();
    }
  }, 3500);
}

export function dispatch(a: Action): string {
  const msg = play(S, a);
  if (msg) toast(msg);
  emit();
  queueSave();
  return msg;
}

function hourOf(s: GameState) {
  return s.acc * 24;
}
export const clockHour = () => hourOf(S);
export function workWindow(h: number): [number, number] {
  return h >= 12 ? [8, 21] : h >= 10 ? [9, 20] : h >= 8 ? [9, 18] : [9, 15];
}
export function inWorkHours(s: GameState) {
  const wd = (SCHED_DAYS[s.sched.days].d as readonly number[]).includes(dow(s));
  const [a, b] = workWindow(s.sched.hours),
    h = hourOf(s);
  return wd && h >= a && h < b;
}

let last = performance.now(),
  lastClock = 0;
function loop(now: number) {
  const dt = Math.min(1000, now - last);
  last = now;
  if (S && S.speed > 0 && !onLanding()) {
    const ff = S.sched.ffw && !inWorkHours(S) ? 4 : 1;
    S.acc += (dt * S.speed * ff) / DAY_MS;
    let n = 0;
    while (S.acc >= 1 && n < 30) {
      S.acc -= 1;
      n++;
    }
    if (S.acc > 1) S.acc = 0.99;
    if (n && !pass(S, n)) {
      S.speed = S.acc = 0; // the same day would fail again and again
      toast(
        tr(
          "This day couldn't be played, so the game is paused. Nothing is lost. If it happens again, export your save (Game menu) and report it.",
        ),
      );
      emit();
    } else if (n) {
      if (S.day % 30 === 0) save(AUTO);
      emit(); // a full day changed the game state
    } else if (now - lastClock >= 150) {
      lastClock = now;
      emitClock(); // only the header clock (and living offices) follow the time of day
    }
  }
  requestAnimationFrame(loop);
}

/** [M120] Saves. Rules, after a save was lost:
 *  1. nothing is ever deleted to make room;
 *  2. a save that doesn't load is set aside (KEEP), never written over, and you're told why;
 *  3. a different game never overwrites one that got further: that one moves to KEEP first.
 * Small games are stored as they are (written at once, so closing the tab saves them); past RAW_MAX characters the game
 * is gzip-compressed first (CompressionStream, RFC 1952: JSON shrinks ~10×). META keeps, per slot, which game is in it. */
const RAW_MAX = 1_500_000,
  GZ = "gz1:",
  KEEP = "stackforge.v2.keep",
  META = "stackforge.v2.meta";
export const SLOTS: [string, string][] = perLang(() => [
  [AUTO, tr("Autosave")],
  [SAVE, tr("Saved by you")],
  [KEEP, tr("Set aside")],
]);
type Meta = { gameId?: string; day?: number; name?: string; at?: number; broken?: string; who?: string; yr?: number; app?: string };
export type SaveMeta = { gameId: string; day: number; name: string; who?: string; yr: number; app?: string };
/** [#187] A save written by a newer app version: blocked until the player switches or loads a copy. */
export interface NewerSaveInfo {
  app: string;
  data: string;
  source: string;
  /** the blocked save's game id, so a copy made in an older build can be found on the next boot */
  originalId?: string;
}
let newerSave: NewerSaveInfo | null = null;
/** [#187] what the saves list shows: company, player, game year */
const metaOf = (g: GameState): SaveMeta => ({
  gameId: g.gameId,
  day: g.day,
  name: g.company?.name ?? "Freelancer",
  who: g.people.find((p) => p.founder)?.name,
  yr: year(g),
  app: g.app,
});
const activeGameId = () => S.gameId;
const metas = (): Record<string, Meta> => {
  try {
    return JSON.parse(localStorage.getItem(META) ?? "{}");
  } catch {
    return {};
  }
};
const setMeta = (key: string, m: Meta | null) => {
  try {
    const all = metas();
    if (m) all[key] = m;
    else delete all[key];
    localStorage.setItem(META, JSON.stringify(all));
  } catch {
    /* tiny: ignore */
  }
};
/** which game a stored slot holds: from META, else read off the start of an uncompressed save */
export function slotInfo(key: string): Meta | null {
  const raw = localStorage.getItem(key);
  if (!raw) return null;
  const m = metas()[key];
  if (m?.gameId) return m;
  if (raw.startsWith(GZ)) return m ?? {};
  const h = raw.slice(0, 4000),
    g = /"gameId":"([^"]+)"/.exec(h),
    d = /"start":"[^"]*","day":(\d+)/.exec(h);
  return { ...(m ?? {}), gameId: g?.[1], day: d ? +d[1] : undefined };
}
let warned = "",
  saveSeq = 0,
  forceSeq = 0,
  autoEpoch = 0;
const saveSeqByKey = new Map<string, number>(),
  saveSeqByGame = new Map<string, number>(),
  pendingForce = new Map<string, number>(),
  dbQueues = new Map<string, Promise<void>>();
const forceGame = (gameId: string) => pendingForce.set(gameId, ++forceSeq);
/** [#322] One ordered DB writer per game: a queued snapshot checks rollback permission only when its turn starts. */
function enqueueDb(gameId: string, job: () => Promise<void>): void {
  const prev = dbQueues.get(gameId) ?? Promise.resolve();
  const next = prev.then(job, job).catch(() => {});
  dbQueues.set(gameId, next);
  void next.finally(() => {
    if (dbQueues.get(gameId) === next) dbQueues.delete(gameId);
  });
}
const warn = (t: string) => {
  if (warned !== t) {
    warned = t;
    toast(t);
  }
};
/** Move what's in a slot to KEEP, unless KEEP already holds a game that got further or the slot was written by a
 *  newer version (#187: never touch a newer save). */
function setAside(key: string): boolean {
  const raw = localStorage.getItem(key);
  if (!raw) return true;
  const m = slotInfo(key) ?? {},
    k = slotInfo(KEEP);
  if (m.app && isNewerVersion(m.app, __APP_VERSION__)) return false;
  if (k && (k.day ?? 0) >= (m.day ?? 0) && k.gameId !== m.gameId) return false; // KEEP is taken by something more valuable
  try {
    localStorage.setItem(KEEP, raw);
    setMeta(KEEP, m);
    return true;
  } catch {
    return false;
  }
}
function put(key: string, v: string, meta = metaOf(S)): boolean {
  const cur = slotInfo(key);
  // [#187] never overwrite a save written by a newer version
  if (cur?.app && isNewerVersion(cur.app, __APP_VERSION__)) {
    warn(
      tr("Not saved: this browser's save was written by v{{v0}}, a newer version than this build. It was left untouched.", { v0: cur.app }),
    );
    return false;
  }
  if (cur && (cur.broken || (cur.gameId && meta.gameId && cur.gameId !== meta.gameId && (cur.day ?? 0) > meta.day))) {
    if (!setAside(key)) {
      warn(
        tr(
          "Not saved: the {{v0}} slot holds {{v1}} (day {{v2}}), and there's no room to set it aside. Game menu → Saves in this browser.",
          { v0: key === AUTO ? "autosave" : "saved", v1: cur.name ?? "another game", v2: cur.day ?? "?" },
        ),
      );
      return false;
    }
  }
  try {
    localStorage.setItem(key, v);
    setMeta(key, { ...meta, at: Date.now() });
    return true;
  } catch {
    return false;
  }
}
async function gzip(t: string): Promise<string> {
  const buf = new Uint8Array(await new Response(new Blob([t]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer());
  let bin = "";
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return GZ + btoa(bin);
}
async function gunzip(t: string): Promise<string> {
  const bin = atob(t.slice(GZ.length)),
    buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  return await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
}
/** [M127] the browser database copy (one record per game; see idb.ts). After you load or start a game on purpose, the
 *  next write may go back in time for that game; otherwise it never does. */
let dbUp = false;
void dbOk().then((v) => {
  dbUp = v;
});
onDbReady(() => {
  dbUp = true;
});
/** Write a serialised game snapshot through the existing save protections: a late compression result can never overwrite a newer save of another game. */
export function saveBytes(key: string, data: string, metaIn: SaveMeta): boolean {
  if (newerSave) return false; // [#187] no writes until the newer-save prompt is resolved
  const meta: SaveMeta = { ...metaIn, app: __APP_VERSION__ };
  // [#322] Snapshot the save's metadata and force flag with its bytes. Late compression must never write game A's
  // bytes under the ID of a game B that became current while gzip was running, nor let an older snapshot overwrite
  // a newer save of the same game. Rollback intent survives replacement snapshots until a commit succeeds.
  const seq = ++saveSeq,
    autoGen = autoEpoch,
    forceToken = pendingForce.get(meta.gameId);
  saveSeqByKey.set(key, seq);
  saveSeqByGame.set(meta.gameId, seq);
  if (landingFor === null)
    try {
      sessionStorage.setItem("sf.inGame", meta.gameId); // [#107] a reload comes back to this game
    } catch {}
  toFiles(data, meta);
  const tooBig = (n: number) =>
    warn(
      tr("Your game ({{v0}} MB) doesn't fit in this browser's storage, so it isn't being saved. Game menu → Copy save keeps a copy.", {
        v0: (n / 1e6).toFixed(1),
      }),
    );
  const switched = () => key === AUTO && activeGameId() !== meta.gameId,
    // Explicit load/rollback invalidates older autosaves, while an independently requested manual save still lands.
    rolledBack = () => key === AUTO && autoEpoch !== autoGen,
    staleLocal = () => saveSeqByKey.get(key) !== seq || switched() || rolledBack(),
    staleDb = () => saveSeqByGame.get(meta.gameId) !== seq || switched() || rolledBack();
  const inDb = (n: number, v: string) => {
    if (staleDb()) return;
    enqueueDb(meta.gameId, async () => {
      // Once queued, an older snapshot still commits before newer work so a rollback token is consumed in order;
      // only an explicit load/rollback or switching away from the autosaved game cancels it.
      if (switched() || rolledBack()) return;
      // Check rollback permission when this queued write starts, after any earlier commit consumed its token.
      const canForce = forceToken !== undefined && pendingForce.get(meta.gameId) === forceToken;
      const ok = await dbPut({ ...meta, at: Date.now(), data: v }, canForce);
      if (ok) {
        if (canForce && pendingForce.get(meta.gameId) === forceToken) pendingForce.delete(meta.gameId);
      } else if (!switched() && !rolledBack()) tooBig(n);
    }); // localStorage full: the database copy is the safety net
  };
  if (data.length <= RAW_MAX || typeof CompressionStream === "undefined") {
    const ok = staleLocal() ? false : put(key, data, meta);
    inDb(data.length, data);
    return ok || dbUp;
  }
  gzip(data).then(
    (z) => {
      if (!staleLocal()) put(key, z, meta); /* a newer snapshot of this slot was superseded; DB ordering is per game */
      inDb(z.length, z);
    },
    () => {
      if (!staleLocal()) put(key, data, meta);
      inDb(data.length, data);
    },
  );
  return true;
}
function stamp() {
  // [#187] record the version that writes this save; older builds check it before loading or overwriting
  if (S) S.app = __APP_VERSION__;
  return S;
}
export function save(key = SAVE): boolean {
  stamp();
  return saveBytes(key, serialize(S), metaOf(S));
}
let q: ReturnType<typeof setTimeout> | undefined;
function queueSave() {
  clearTimeout(q);
  q = setTimeout(() => save(AUTO), 500);
}

/** The text of a slot (uncompressed JSON), or null. */
export async function slotText(key: string): Promise<string | null> {
  const t = localStorage.getItem(key);
  return t == null ? null : t.startsWith(GZ) ? await gunzip(t) : t;
}
async function read(key: string): Promise<GameState | null> {
  let t: string | null = null;
  try {
    t = await slotText(key);
    if (t == null) return null;
    const g = deserialize(t),
      stored = g.app ?? slotInfo(key)?.app;
    if (stored && isNewerVersion(stored, __APP_VERSION__)) {
      noticeNewer({ app: stored, data: t, source: "slot:" + key, originalId: g.gameId }); // [#187] keep it untouched
      return null;
    }
    return g;
  } catch (e) {
    unread = String((e as Error)?.message ?? e).slice(0, 80);
    // keep it: mark it so nothing writes over it, and say why
    if (localStorage.getItem(key) != null)
      setMeta(key, { ...(slotInfo(key) ?? {}), broken: String((e as Error)?.message ?? e).slice(0, 200) });
    warn(
      tr("A saved game in this browser didn't load ({{v0}}). It's kept, not overwritten: Game menu → Saves in this browser.", {
        v0: String((e as Error)?.message ?? e).slice(0, 80),
      }),
    );
    return null;
  }
}
export async function loadSlot(key: string): Promise<boolean> {
  unread = "";
  const g = await read(key);
  if (!g) return false;
  autoEpoch++;
  S = g;
  forceGame(g.gameId);
  setMeta(key, { ...metaOf(g), at: Date.now() });
  toast(tr("Loaded {{v0}}, {{v1}}.", { v0: g.company?.name ?? "your game", v1: dateLabel(g) }));
  emit();
  return true;
}
const dateLabel = (g: GameState) =>
  new Date(new Date(g.start).getTime() + g.day * 864e5).toLocaleDateString(dateLoc(), { month: "short", year: "numeric" });
export async function latestSave(): Promise<GameState | null> {
  // [#187] a save written by a newer version is never auto-loaded or overwritten. If an older build made a copy
  // in the database (loadNewerCopy), that loadable copy wins over the blocked original.
  const before = newerSave;
  const a = await read(SAVE),
    b = await read(AUTO);
  const blockedLocal = newerSave !== before ? newerSave : null;
  const ls = blockedLocal
    ? null
    : a && b
      ? a.gameId === b.gameId
        ? a.day >= b.day
          ? a
          : b
        : a.day > b.day
          ? a
          : b
      : a || b || (await read(KEEP));
  // [M127] the database copy wins if it's the same game further along, or if this browser's small storage lost it
  try {
    const all = await dbMetaAll();
    if (all) {
      if (ls) {
        const m = all.find((x) => x.gameId === ls.gameId && x.day > ls.day),
          d = m ? await dbGet(m.gameId) : null,
          g = d ? await fromDb(d) : null;
        // [#322] the body can change between the metadata read and dbGet: only accept the decoded game if it still
        // matches that game and, when a local copy exists, is genuinely ahead of it.
        if (g && m && g.gameId === m.gameId && g.day === m.day && g.gameId === ls.gameId && g.day > ls.day) return g;
        if (newerSave !== before) return null; // a newer DB copy exists: prompt instead of loading the old local one
      } else {
        const candidates = blockedLocal
          ? all.filter((m) => blockedLocal.originalId && m.gameId.startsWith(`${blockedLocal.originalId}-copy-`))
          : all;
        for (const m of candidates) {
          const d = await dbGet(m.gameId);
          if (!d) continue;
          const g = await fromDb(d);
          if (g && g.gameId === m.gameId && g.day === m.day) {
            if (newerSave !== before) {
              newerSave = before; // loadable copy wins; clear the prompt set by a blocked slot
              emit();
            }
            return g;
          }
        }
      }
    }
  } catch {
    /* the database is optional */
  }
  if (blockedLocal) return null;
  if (newerSave !== before) return null;
  return ls;
}
async function fromDb(d: DbSave): Promise<GameState | null> {
  try {
    const t = d.data.startsWith(GZ) ? await gunzip(d.data) : d.data,
      g = deserialize(t),
      stored = g.app ?? d.app;
    if (stored && isNewerVersion(stored, __APP_VERSION__)) {
      noticeNewer({ app: stored, data: t, source: "db:" + d.gameId, originalId: g.gameId }); // [#187] keep it untouched
      return null;
    }
    return g;
  } catch (e) {
    unread = String((e as Error)?.message ?? e).slice(0, 80);
    return null;
  }
}
/** why the last game picked from the list didn't load */
let unread = "";
/** What to tell the player about it. */
export const loadProblem = () =>
  unread ? tr("That game didn't load ({{v0}}). It's kept as it was.", { v0: unread }) : tr("That game didn't load.");
/** [M127] Games kept in the browser database, newest first. */
export const dbGames = dbMetaAll;
export async function loadDb(id: string): Promise<boolean> {
  unread = "";
  const d = await dbGet(id),
    g = d && (await fromDb(d));
  if (!g || !d || d.gameId !== id || g.gameId !== d.gameId || g.day !== d.day) {
    if (!newerSave) toast(loadProblem());
    return false;
  }
  setAside(AUTO);
  autoEpoch++;
  S = g;
  forceGame(g.gameId);
  save(AUTO);
  toast(tr("Loaded {{v0}}, {{v1}}.", { v0: g.company?.name ?? "your game", v1: dateLabel(g) }));
  emit();
  return true;
}
export { usage as storageUsage, persist as askPersist };
/** [M120] In the desktop app, every save also goes to files (at most every 20 s). */
let lastFile = 0,
  fileTimer: ReturnType<typeof setTimeout> | undefined;
export const gameFileName = (g: { name?: string; company?: { name?: string } | null; gameId: string }) =>
  `${(g.name ?? g.company?.name ?? "Freelancer").replace(/[^A-Za-z0-9 _-]+/g, "").trim() || "Game"} (${g.gameId.slice(-6)})`;
function toFiles(data: string, meta: SaveMeta) {
  if (!filesReady) return;
  const go = () => {
    lastFile = Date.now();
    void fileAutosave(gameFileName(meta), meta.yr, data).then((f) => {
      if (f) {
        try {
          localStorage.setItem(FILEK, JSON.stringify({ gameId: meta.gameId, day: meta.day, auto: true }));
        } catch {
          /* */
        }
      }
      emit();
    });
  };
  clearTimeout(fileTimer);
  const wait = 20000 - (Date.now() - lastFile);
  if (wait <= 0) go();
  else fileTimer = setTimeout(go, wait);
}
let filesReady = false,
  fresh = false;
/** [M137] The landing page shows each time the game opens (not after an update reloads it) until you continue,
 *  start or load a game: any other gameId hides it, and the clock doesn't run behind it. */
let landingFor: string | null = null,
  hadSave = false;
export const onLanding = () => landingFor !== null && S?.gameId === landingFor;
export const landingHasSave = () => hadSave;
/** [#107] this tab is in a game: a reload (a new version, say) goes straight back to it */
const IN_GAME = "sf.inGame";
/** Back to the title screen (saves first): the clock stops behind it, and Continue comes back to this game. */
export function toLanding() {
  save();
  landingFor = S.gameId;
  hadSave = true;
  try {
    sessionStorage.removeItem(IN_GAME);
  } catch {}
  emit();
}
/** The game being played now (the saves list marks it and doesn't offer to delete it). */
export const currentGameId = () => activeGameId();
export function leaveLanding() {
  landingFor = null;
  try {
    sessionStorage.setItem(IN_GAME, S.gameId);
  } catch {}
  emit();
}
/** The games you can go back to: one per game in the browser database, else whatever the slots hold. */
/** [M142] older saves didn't record the player's name or year: read them from the saved game itself */
const peek = async (data?: string | null): Promise<{ who?: string; yr?: number }> => {
  try {
    const text = data == null ? null : data.startsWith(GZ) ? await gunzip(data) : data;
    const g = text ? deserialize(text) : null;
    return g ? { who: g.people.find((p) => p.founder)?.name, yr: year(g) } : {};
  } catch {
    return {};
  }
};
export async function savedGames(): Promise<
  { id: string; name: string; day: number; at: number; when: string; who?: string; yr?: number }[]
> {
  const all: DbMeta[] = (await dbMetaAll()) ?? [];
  const rows = await Promise.all(
    all.map(async (d) => {
      let who = d.who,
        yr = d.yr;
      if (!who || yr == null) {
        const full = await dbGet(d.gameId),
          p = await peek(full?.data);
        who = who ?? p.who;
        yr = yr ?? p.yr;
      }
      return { id: d.gameId, name: d.name, day: d.day, at: d.at, when: "", ...(who ? { who, yr } : {}) };
    }),
  );
  for (const [k] of SLOTS) {
    const m = slotInfo(k);
    if (m?.gameId && !rows.some((r) => r.id === m.gameId))
      rows.push({
        id: "slot:" + k,
        name: m.name ?? "A game",
        day: m.day ?? 0,
        at: m.at ?? 0,
        when: "",
        ...(m.who ? { who: m.who, yr: m.yr } : await peek(localStorage.getItem(k))),
      });
  }
  return rows.sort((a, b) => b.at - a.at);
}
export async function openSaved(id: string): Promise<boolean> {
  const ok = id.startsWith("slot:") ? await loadSlot(id.slice(5)) : await loadDb(id);
  if (ok) leaveLanding();
  return ok;
}
/** [#165] Delete one save slot (autosave, saved by you, set aside) at the player's request: only that slot, never
 *  the database copy or another slot, and never the slot of the game being played. */
export function deleteSlot(key: string): boolean {
  if (!SLOTS.some(([k]) => k === key)) return false;
  const m = slotInfo(key);
  if (!m || (m.gameId && m.gameId === S?.gameId)) return false;
  try {
    localStorage.removeItem(key);
  } catch {
    return false;
  }
  setMeta(key, null);
  return true;
}
/** Delete a game everywhere in this browser, at the player's request. If it's the game in memory, a blank one replaces
 *  it so the next autosave can't bring it back. */
export async function deleteSaved(id: string) {
  if (!(await startRules())) return toast(tr("Something went wrong and nothing was done. Your game is as it was: try again.")); // a new game may replace it
  const gid = id.startsWith("slot:") ? slotInfo(id.slice(5))?.gameId : id;
  if (!id.startsWith("slot:")) await dbDelete(id);
  for (const [k] of SLOTS) {
    const m = slotInfo(k);
    if ((id.startsWith("slot:") && k === id.slice(5)) || (gid && m?.gameId === gid)) {
      localStorage.removeItem(k);
      setMeta(k, null);
    }
  }
  if (gid && S.gameId === gid) {
    S = newGame();
    landingFor = S.gameId;
  }
  hadSave = (await savedGames()).length > 0;
  toast(tr("Game deleted."));
  emit();
}
/** Turn on file saves (from a click: the desktop app asks the player once). */
export async function enableFiles(): Promise<string> {
  const d = await desktop();
  if (!d?.fs) return tr("Automatic file saves need the desktop app.");
  filesReady = true;
  stamp();
  const y = new Date(new Date(S.start).getTime() + S.day * 864e5).getFullYear();
  const f = await fileAutosave(gameFileName(S), y, serialize(S));
  emit();
  if (!f) {
    filesReady = false;
    return tr("The app wasn't allowed to save files.");
  }
  return tr("Saving automatically to {{f}}", { f });
}
export { filesOn };
/** [M120] Save files: the safest copy, on the player's own computer. Reminded once a game year. */
const FILEK = "stackforge.v2.file";
const fileInfo = (): { gameId?: string; day?: number; snooze?: number } => {
  try {
    return JSON.parse(localStorage.getItem(FILEK) ?? "{}");
  } catch {
    return {};
  }
};
export function fileBackupDue(): boolean {
  if (!S || S.day < 60 || filesOn()) return false;
  const f = fileInfo();
  if (f.gameId === S.gameId && f.snooze != null && S.day < f.snooze) return false;
  return f.gameId !== S.gameId || S.day - (f.day ?? 0) >= 365 || !!warned;
}
export function lastFileDay(): number | null {
  const f = fileInfo();
  return f.gameId === S.gameId && f.day != null ? f.day : null;
}
export function snoozeFile() {
  try {
    localStorage.setItem(
      FILEK,
      JSON.stringify({
        ...fileInfo(),
        gameId: S.gameId,
        snooze: S.day + 90,
        day: fileInfo().gameId === S.gameId ? fileInfo().day : undefined,
      }),
    );
  } catch {
    /* */
  }
  emit();
}
export async function saveToFile(): Promise<void> {
  const d = new Date(new Date(S.start).getTime() + S.day * 864e5),
    name = `stackforge-${(S.company?.name ?? "freelancer").replace(/[^A-Za-z0-9]+/g, "-").toLowerCase()}-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}.json`;
  stamp();
  const msg = await downloadFile(name, serialize(S));
  if (/^Saved/.test(msg)) {
    try {
      localStorage.setItem(FILEK, JSON.stringify({ gameId: S.gameId, day: S.day }));
    } catch {
      /* */
    }
    warned = "";
  }
  toast(msg);
  emit();
}
/** Load a game from a save file's text (plain or compressed). */
export async function importText(text: string): Promise<boolean> {
  try {
    const t = text.trim(),
      raw = t.startsWith(GZ) ? await gunzip(t) : t,
      g = deserialize(raw);
    if (blockedByNewer(raw, g, "file")) return false; // [#187] newer save: warn, keep it untouched
    autoEpoch++;
    S = g;
    forceGame(S.gameId);
    save(AUTO);
    emit();
    toast(tr("Loaded {{v0}} from the file.", { v0: S.company?.name ?? "your game" }));
    return true;
  } catch (e) {
    toast(tr("That file didn't load ({{v0}}).", { v0: String((e as Error)?.message ?? e).slice(0, 80) }));
    return false;
  }
}
export async function loadLatest() {
  const g = await latestSave();
  if (!g) {
    if (!newerSave) toast(tr("No saved game in this browser yet."));
    return;
  }
  autoEpoch++;
  S = g;
  toast(tr("Loaded your game: {{v0}}, day {{v1}}.", { v0: g.company?.name ?? "freelancer", v1: g.day }));
  emit();
}
export async function startNew(city?: string, name?: string) {
  if (!(await startRules())) return toast(tr("Something went wrong and nothing was done. Your game is as it was: try again."));
  const g = newGame(city, name);
  setAside(AUTO);
  autoEpoch++;
  S = g;
  forceGame(S.gameId);
  save(AUTO);
  toast(tr("New game: January {{v0}}. Good luck.", { v0: year(S) }));
  emit();
}
export function exportSave() {
  stamp();
  return serialize(S);
}
export function importSave(json: string): boolean {
  try {
    const raw = json.trim(),
      g = deserialize(raw);
    if (blockedByNewer(raw, g, "file")) return false; // [#187] newer save: warn, keep it untouched
    autoEpoch++;
    S = g;
    forceGame(S.gameId);
    save(AUTO);
    emit();
    toast(tr("Save imported."));
    return true;
  } catch {
    toast(tr("That doesn't look like a Stackforge save."));
    return false;
  }
}

/** Loads the last game and starts the clock. `onReady` says whether this browser can play: if it can't, the game is
 *  only there to be downloaded, and nothing is written. */
export function boot(onReady: (canPlay: boolean) => void) {
  const start = async (data: Record<string, unknown> = {}) => {
    const canPlay = await startRules();
    let g: GameState | null = null;
    if (typeof data.game === "string")
      try {
        const parsed = deserialize(data.game);
        g = blockedByNewer(data.game, parsed, "hot") ? null : parsed;
      } catch {
        g = null;
      }
    if (!g && !/[?&]fresh/.test(location.search)) g = await latestSave();
    fresh = !g;
    hadSave = !fresh;
    if (g) S = g;
    if (!canPlay) return onReady(false);
    if (!g) S = newGame();
    // after an update reloads the page (hot snapshot), go straight back into the game
    let back = false;
    try {
      back = !fresh && sessionStorage.getItem(IN_GAME) === S.gameId;
    } catch {}
    if (typeof data.game !== "string" && !/[?&]debug/.test(location.search) && !back) landingFor = S.gameId;
    addEventListener("visibilitychange", () => {
      if (!document.hidden) return;
      save(AUTO);
    });
    void persist(); // [M127] ask the browser to keep this site's storage
    addEventListener("pagehide", () => save(AUTO));
    window.claude?.hot?.snapshot?.(() => ({ game: serialize(stamp()) }));
    if (/[?&]debug/.test(location.search))
      Object.assign(window, {
        __sf: {
          S: () => {
            changedByHand(); // the tests may
            return S;
          },
          days: (n: number) => {
            pass(S, n);
            emit();
          },
          act: dispatch,
          load: (json: string) => {
            S = deserialize(json);
            emit();
          },
          save: () => save(AUTO),
          latest: latestSave,
          raw: () => localStorage.getItem(AUTO),
          lang: setLang,
          translatedKeys,
          tx,
          jobTitles,
          rules: rulesOn,
          chunks: {
            open: (name?: string) => createIdbChunkBackend(name),
            write: writeChunkSnapshot,
            read: readChunkSnapshot,
            export: exportChunkArchive,
            import: importChunkArchive,
          },
        },
      });
    if (/[?&]debug/.test(location.search)) dispatchEvent(new Event("sf")); // the browser tests wait for it
    requestAnimationFrame(loop);
    onReady(true);
    if (!/[?&]fresh/.test(location.search))
      void (async () => {
        // [M120] the desktop app: files on, and the newest file wins
        const d = await desktop();
        if (!d?.fs) return;
        const st = await d.permissions?.state("full-access").catch(() => "prompt");
        if (st !== "granted") return; // asks only from a click (Game menu)
        filesReady = true;
        const t = await fileLatest();
        if (!t) {
          save(AUTO);
          return;
        }
        try {
          const g = deserialize(t);
          if (blockedByNewer(t, g, "file")) return; // [#187] newer file: warn, keep it untouched
          if ((g.gameId === S.gameId && g.day > S.day) || (fresh && g.day > S.day)) {
            S = g;
            emit();
            toast(tr("Loaded {{v0}} from your save files.", { v0: g.company?.name ?? "your game" }));
          }
        } catch {
          /* a broken file: keep playing what loaded */
        }
        save(AUTO);
      })();
  };
  if (window.claude?.hot?.ready)
    window.claude.hot.ready((d) => {
      void start(d);
    });
  else void start(window.claude?.hot?.data ?? {});
}
