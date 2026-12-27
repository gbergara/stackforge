// [#321] Stage 3 prototype: bridge an existing GameState JSON save into chunked storage. Hot workforce columns live
// in Workforce chunks; the remaining state (teams, contracts, history, non-hot person fields) stays exact in side
// chunks. Restoring rebuilds the exact GameState for the existing JSON/deserializer path. Not wired into store saves.
import { deserialize } from "./state";
import type { GameState, Person } from "./types";
import { workforceFromGame } from "./workforceAdapter";
import { workforceChunkSnapshot, workforceFromChunkSnapshot } from "./workforceSnapshot";
import type { ChunkSnapshot } from "./chunkSave";

const enc = new TextEncoder();
const dec = new TextDecoder();
export const GAME_CORE_CHUNK = "game/core";
export const GAME_PEOPLE_SIDE_CHUNK = "game/people-side";
export const GAME_CODEBOOKS_CHUNK = "game/codebooks";

interface GameCodebooks {
  roles: string[];
  teams: string[];
  offices: string[];
  entities: string[];
}

export function gameStateToChunkSnapshot(s: GameState, header: { meta?: ChunkSnapshot["meta"] } = {}): ChunkSnapshot {
  const mapping = workforceFromGame(s, undefined, "float64"),
    w = mapping.workforce,
    side: (Omit<Person, "id" | "salary" | "role" | "sk"> | null)[] = new Array(w.capacityUsed).fill(null);
  for (const p of s.people) {
    const row = mapping.rowById.get(p.id);
    if (row === undefined) throw new Error(`Person ${p.id} missing from workforce mapping`);
    // Keep every non-hot field exact in the side record; skills/office stay there until their engine paths migrate.
    const { id: _id, salary: _salary, role: _role, sk: _sk, ...rest } = p;
    void _id;
    void _salary;
    void _role;
    void _sk;
    side[row] = rest;
  }
  for (let i = 0; i < side.length; i++) if (!side[i]) throw new Error(`Legacy GameState has a departed slot at row ${i}`);
  const core: GameState = { ...s, people: [] },
    wSnap = workforceChunkSnapshot(w, { gameId: s.gameId, day: s.day, meta: header.meta ?? {} }),
    codebooks: GameCodebooks = {
      roles: mapping.roles.namesList(),
      teams: mapping.teams.namesList(),
      offices: mapping.offices.namesList(),
      entities: mapping.entities.namesList(),
    };
  return {
    gameId: s.gameId,
    day: s.day,
    meta: header.meta ?? {},
    chunks: {
      ...wSnap.chunks,
      [GAME_CORE_CHUNK]: enc.encode(JSON.stringify(core)),
      [GAME_PEOPLE_SIDE_CHUNK]: enc.encode(JSON.stringify(side)),
      [GAME_CODEBOOKS_CHUNK]: enc.encode(JSON.stringify(codebooks)),
    },
  };
}

export function gameStateFromChunkSnapshot(snapshot: Pick<ChunkSnapshot, "chunks">): GameState {
  const need = (key: string) => {
    const bytes = snapshot.chunks[key];
    if (!bytes) throw new Error(`Game snapshot is missing chunk ${key}`);
    return bytes;
  };
  let core: GameState, side: (Omit<Person, "id" | "salary" | "role" | "sk"> | null)[], codebooks: GameCodebooks;
  try {
    core = JSON.parse(dec.decode(need(GAME_CORE_CHUNK))) as GameState;
    side = JSON.parse(dec.decode(need(GAME_PEOPLE_SIDE_CHUNK))) as (Omit<Person, "id" | "salary" | "role" | "sk"> | null)[];
    codebooks = JSON.parse(dec.decode(need(GAME_CODEBOOKS_CHUNK))) as GameCodebooks;
  } catch (e) {
    throw new Error(`Invalid game side chunks: ${String((e as Error)?.message ?? e)}`);
  }
  if (!Array.isArray(side) || !codebooks || !Array.isArray(codebooks.roles)) throw new Error("Invalid game side chunks");
  const w = workforceFromChunkSnapshot(snapshot),
    people: Person[] = [];
  for (let row = 0; row < w.capacityUsed; row++) {
    const snap = w.rowSnapshot(row);
    if (!snap) continue;
    const record = side[row];
    if (!record) throw new Error(`Missing person side record for row ${row}`);
    const role = codebooks.roles[snap.role];
    if (role === undefined) throw new Error(`Unknown role code ${snap.role} for row ${row}`);
    if (!snap.externalId) throw new Error(`Missing external id for row ${row}`);
    people.push({
      ...record,
      id: snap.externalId,
      salary: snap.salary,
      role: role as Person["role"],
      sk: [...snap.familySkills] as Person["sk"],
    });
  }
  return { ...core, people };
}

/** Import an old JSON save (through the existing upgrader) into a chunked snapshot. */
export function legacyGameJsonToChunkSnapshot(json: string, meta?: ChunkSnapshot["meta"]): ChunkSnapshot {
  return gameStateToChunkSnapshot(deserialize(json), meta ? { meta } : {});
}
