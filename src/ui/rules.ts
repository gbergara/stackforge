// [#321] The rules of the game run on the Dzygar kernel (Rust, compiled to WebAssembly). The screens read a copy of the
// game, and after every action and every day only what changed is copied over. It needs WebAssembly SIMD and
// DecompressionStream: Chrome 91, Firefox 113, Safari 16.4.
import { loadDzygar, packed } from "virtual:dzygar";
import { type Action, type GameState, serialize } from "../engine";
import { answerWith } from "../engine/ask";
import { touchPeople } from "../engine/core";
import { syncTitles } from "../engine/exec";
import { HOME_CITY } from "../engine/data/offices";
import { START_YEAR, upgrade } from "../engine/state";
import { tr } from "../i18n/core";
import { renderMessage } from "../i18n/messages";
import { columnsOf, inColumns, place } from "./columns";

type Kernel = Awaited<ReturnType<typeof loadDzygar>>;
/** the whole day, among the steps the kernel can run (`STEPS` in dzygar/game/src/host.rs) */
const DAY = 78;
const text = new TextDecoder(),
  bytes = new TextEncoder();

let kernel: Kernel | null = null,
  /** the kernel's program, unpacked: a new one starts from it when one stops */
  program: ArrayBuffer | null = null,
  /** the copy the kernel's game matches: another game has to be loaded first */
  known: GameState | null = null;

/** Unpacks and starts the kernel. Says whether the game can be played: an old browser can't run it. */
export async function startRules(): Promise<boolean> {
  if (kernel) return true;
  if (starting) return starting;
  try {
    if (!program) {
      const zipped = Uint8Array.from(atob(packed), (c) => c.charCodeAt(0));
      const wasm = new Blob([zipped]).stream().pipeThrough(new DecompressionStream("gzip"));
      program = await new Response(wasm).arrayBuffer();
    }
    kernel = await loadDzygar(program);
    answerWith(answer);
    return true;
  } catch (e) {
    console.error("Dzygar didn't start", e);
    return false;
  }
}
/** whether the rules are running: not for a moment after they stop */
export const rulesOn = () => kernel !== null;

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
/** Brings the screens' copy up to date. Games, people and the rest stay the same objects. */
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
  answers.clear();
}
/** The kernel, playing this game. */
function playing(s: GameState): Kernel {
  if (!kernel) throw new Error("the rules are starting again");
  if (known !== s) {
    kernel.start(bytes.encode(serialize(s)));
    kernel.query(inColumns(s) ? 4 : 3); // all of it: the screens have it already
    known = s;
  }
  return kernel;
}
/** What failed changed nothing in the screens' copy: a new kernel takes the game from there. */
function restart(e: unknown) {
  console.error("Dzygar stopped", e);
  if (!kernel) return; // it is starting already
  kernel = known = null;
  starting = startRules().finally(() => {
    starting = null;
  });
}

/** A new game, just out of school in this city. */
export function newGame(city: string = HOME_CITY, name = "", year = START_YEAR): GameState {
  if (!kernel) throw new Error("the rules are starting again");
  const seed = (Math.random() * 2 ** 31) >>> 0,
    id = `g${Date.now().toString(36)}${seed.toString(36)}`;
  kernel.start(new Uint8Array([0, ...bytes.encode(JSON.stringify({ seed, city, name, year, id }))]));
  known = null; // it is loaded like any other game, by the first thing done in it
  answers.clear();
  return upgrade(JSON.parse(text.decode(kernel.query(0))));
}

/** Somebody may have changed the screens' copy: the kernel takes the game from it next time. */
export const changedByHand = () => {
  known = null;
  answers.clear();
};

/** What the screens have asked since the game last changed (src/engine/ask.ts). */
const answers = new Map<string, unknown>();
let starting: Promise<boolean> | null = null;
function answer(s: GameState, question: string): unknown {
  if (known !== s)
    answers.clear(); // another game
  else if (answers.has(question)) return answers.get(question);
  // it's back in a moment: React waits for it and draws the screen again (`Suspense` in main.tsx)
  if (!kernel && starting) throw starting;
  try {
    const said = JSON.parse(text.decode(playing(s).query(5, bytes.encode(question))));
    answers.set(question, said);
    return said;
  } catch (e) {
    restart(e);
    throw e;
  }
}

/** Does something in the game, and says how it went. */
export function play(s: GameState, a: Action): string {
  try {
    const k = playing(s);
    send(k, new Uint8Array([255, ...bytes.encode(JSON.stringify(a))]));
    const said = JSON.parse(text.decode(k.query(2)));
    copy(k, s);
    return said ? renderMessage(said) : "";
  } catch (e) {
    restart(e);
    return tr("Something went wrong and nothing was done. Your game is as it was: try again.");
  }
}
/** Lets days go by. Says whether they did: if one can't be played, the game stays as it was before all of them. */
export function pass(s: GameState, days: number): boolean {
  try {
    const k = playing(s);
    for (let i = 0; i < days; i++) send(k, new Uint8Array([DAY]));
    copy(k, s);
    return true;
  } catch (e) {
    restart(e);
    return false;
  }
}
