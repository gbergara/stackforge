// [#321] The rules of the game run on the Dzygar kernel (Rust, compiled to WebAssembly); the screens read a copy of the
// game in TypeScript, and after every action and every day only what changed is copied over. A browser that can't run
// it (WebAssembly SIMD: Chrome 91, Firefox 89, Safari 16.4) plays with the TypeScript rules, which give the same game.
import { loadDzygar, packed } from "virtual:dzygar";
import { type Action, act, type GameState, serialize, tick } from "../engine";
import { touchPeople } from "../engine/core";
import { syncTitles } from "../engine/exec";
import { renderMessage } from "../i18n/messages";
import { columnsOf, inColumns, leaveColumns, place } from "./columns";

type Kernel = Awaited<ReturnType<typeof loadDzygar>>;
/** the whole day, among the steps the kernel can run (`STEPS` in dzygar/game/src/host.rs) */
const DAY = 78;
const text = new TextDecoder(),
  bytes = new TextEncoder();

let kernel: Kernel | null = null,
  /** the copy the kernel's game matches: another game has to be loaded first */
  known: GameState | null = null;

/** Unpacks and starts the kernel. Without it the TypeScript rules carry on. */
export async function startRules(off = false): Promise<void> {
  if (off || kernel || !packed) return;
  try {
    const zipped = Uint8Array.from(atob(packed), (c) => c.charCodeAt(0));
    const wasm = new Blob([zipped]).stream().pipeThrough(new DecompressionStream("gzip"));
    kernel = await loadDzygar(await new Response(wasm).arrayBuffer());
  } catch (e) {
    console.warn("Dzygar didn't start; playing with the TypeScript rules", e);
  }
}
/** what runs the rules now */
export const rulesOn = (): "Dzygar" | "TypeScript" => (kernel ? "Dzygar" : "TypeScript");

function send(k: Kernel, what: Uint8Array) {
  const command = new Uint8Array(8 + what.length);
  new DataView(command.buffer).setBigUint64(0, BigInt(k.tick()), true);
  command.set(what, 8);
  k.command(command);
  k.advance();
}
/** what is new in something, and the fields it no longer has (dzygar/game/src/shown.rs) */
type News = { set: object; gone?: string[] };
/** a list's rows: where each was before (-1: a new one), if that changed, and what is new in them */
type Rows = { was?: number[]; now: [number, News][] };

function update(it: object, { set, gone }: News) {
  Object.assign(it, set);
  for (const field of gone ?? []) delete it[field as never];
}
/** Brings the screens' copy up to date. Games, people and the rest stay the same objects, as when TypeScript plays. */
function copy(k: Kernel, s: GameState) {
  // the screens keep the time of day, and the version that saves the game
  const [changes, day] = inColumns(s) ? columnsOf(k.query(4)) : [text.decode(k.query(3))],
    people = s.people;
  const { game, lists } = JSON.parse(changes) as { game: News; lists: Record<string, Rows> };
  const { acc, app } = s;
  update(s, game);
  s.acc = acc;
  if (app !== undefined) s.app = app;
  for (const [name, { was, now }] of Object.entries(lists)) {
    const all = s as unknown as Record<string, object[]>,
      before = all[name];
    if (was) all[name] = was.map((i) => (i < 0 ? {} : before[i]));
    for (const [i, news] of now) update(all[name][i], news);
  }
  if (day) place(s, people, day);
  syncTitles(s);
  touchPeople(s); // nothing worked out from the people before is reused
}
/** The kernel, playing this game. */
function playing(s: GameState): Kernel | null {
  if (kernel && known !== s) {
    kernel.start(bytes.encode(serialize(s)));
    kernel.query(inColumns(s) ? 4 : 3); // all of it: the screens have it already
    known = s;
  }
  return kernel;
}
/** What failed is not the end of the game: the TypeScript rules go on from the screens' copy, which is untouched. */
function giveUp(e: unknown) {
  console.error("Dzygar stopped; playing with the TypeScript rules", e);
  if (known) leaveColumns(known);
  kernel = known = null;
}

/** Somebody may have changed the screens' copy: the kernel takes the game from it next time. */
export const changedByHand = () => {
  known = null;
};

/** Does something in the game, and says how it went. */
export function play(s: GameState, a: Action): string {
  try {
    const k = playing(s);
    if (k) {
      send(k, new Uint8Array([255, ...bytes.encode(JSON.stringify(a))]));
      const said = JSON.parse(text.decode(k.query(2)));
      copy(k, s);
      return said ? renderMessage(said) : "";
    }
  } catch (e) {
    giveUp(e);
  }
  return act(s, a);
}
/** Lets days go by. */
export function pass(s: GameState, days: number): void {
  try {
    const k = playing(s);
    if (k) {
      for (let i = 0; i < days; i++) send(k, new Uint8Array([DAY]));
      copy(k, s);
      return;
    }
  } catch (e) {
    giveUp(e);
  }
  for (let i = 0; i < days; i++) tick(s);
}
