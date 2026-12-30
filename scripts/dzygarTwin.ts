// [#321] A second game on Dzygar that does everything a TypeScript game does: the bots use it to compare both engines
// while they play (DZYGAR=1 npx vite-node scripts/monkey.ts 1,2 4). Every answer is compared, and the whole game each day.
// After a difference both go on from the TypeScript game, so one mistake doesn't hide the next.
import { mkdirSync, writeFileSync } from "node:fs";
import { act, type Action, deserialize, type GameState, serialize, tick } from "../src/engine";
import { rng } from "../src/engine/core";
import { displayFeed } from "../src/engine/feedText";
import type { FeedItem } from "../src/engine/types";
import { lang } from "../src/i18n/core";
import { syncSkills } from "../src/engine/data/skills";
import { renderMessage } from "../src/i18n/messages";
import { differ, game, plain } from "./dzygarGame";

const text = new TextDecoder(),
  bytes = new TextEncoder();
/** an action, or the end of the day */
type Move = Action | null;

function send(move: Move) {
  const what = move ? new Uint8Array([255, ...bytes.encode(JSON.stringify(move))]) : new Uint8Array([78]);
  const command = new Uint8Array(8 + what.length);
  new DataView(command.buffer).setBigUint64(0, BigInt(game.tick()), true);
  command.set(what, 8);
  try {
    game.command(command);
  } catch (e) {
    throw new Error(`Dzygar doesn't know ${JSON.stringify(move)}`, { cause: e });
  }
  game.advance();
  const said = move && JSON.parse(text.decode(game.query(2)));
  return said ? renderMessage(said) : "";
}
/** the game as it is now: TypeScript only writes down how many random numbers it drew when a day ends */
const save = (s: GameState) => {
  s.draws = rng(s).draws;
  return serialize(s);
};
const load = (saved: string) => game.start(bytes.encode(saved));
const play = (s: GameState, move: Move) => (move ? act(s, structuredClone(move)) : (tick(s), ""));
const shown = ({ titleMsg, textMsg, fromMsg, en, fromEn, ...f }: FeedItem) => {
  for (const c of f.choices ?? []) delete c.labelMsg;
  return f as FeedItem;
};
/** How the two games differ now. Some skills are copies of older numbers, brought in step when somebody reads them, and
 *  the engines don't always read them on the same day: both are in step for the comparison. Catching up in one go or
 *  day by day differs by a few parts in a thousand million, which is let through. */
const compare = (s: GameState) => {
  const both = [save(s), text.decode(game.query(0))].map((x) => plain(x) as GameState);
  for (const g of both) g.people.forEach(syncSkills);
  // in another language, news is what the player reads: Dzygar keeps it in English and it's translated when shown
  if (lang() !== "en") for (const g of both) g.feed = g.feed.map((f) => shown(displayFeed(f)));
  return differ(both[0], both[1], "s", 1e-7);
};

export const twin = {
  days: 0,
  actions: 0,
  /** times the bot changed the game by itself, so the twin had to start again from it */
  restarts: 0,
  different: 0,
};
let last = "",
  dawn = "",
  moves: Move[] = [];

/** the first move of the day that comes out different, from the game as it was in the morning */
function blame(diff: string): string {
  const s = deserialize(dawn);
  load(save(s));
  for (const m of moves) {
    const before = save(s),
      said = play(s, m),
      answer = send(m),
      other = said === answer ? compare(s) : `answered "${answer}", not "${said}"`;
    if (!other) continue;
    const dir = process.env.TWIN_DUMP;
    if (dir) {
      mkdirSync(dir, { recursive: true });
      for (const [k, v] of Object.entries({ before, ts: save(s), dzygar: text.decode(game.query(0)) }))
        writeFileSync(`${dir}/${k}.json`, v);
    }
    return `${JSON.stringify(m)?.slice(0, 200) ?? "the day"}: ${other.slice(0, 400)}`;
  }
  // the same from the morning's save: which of the two had something that isn't in it?
  const [whole, again] = [last, save(s)].map((x) => plain(x) as GameState);
  for (const g of [whole, again]) g.people.forEach(syncSkills);
  const ts = differ(whole, again, "s", 1e-7);
  return `only over the whole day (${ts ? "TypeScript" : "Dzygar"} plays it differently after loading): ${diff.slice(0, 400)}`;
}
/** plays a move of the bot in both games */
export function both(s: GameState, asked: Move, run: () => string): string {
  const move = structuredClone(asked); // the game may keep or change what it's given
  const now = save(s);
  if (now !== last) {
    twin.restarts++;
    load(now);
    [dawn, moves] = [now, []];
  }
  const said = run(),
    answer = send(move);
  moves.push(move);
  if (move) twin.actions++;
  else twin.days++;
  const diff = said === answer ? (move ? null : compare(s)) : `answered "${answer}", not "${said}"`;
  last = save(s);
  if (diff) {
    twin.different++;
    if (twin.different <= +(process.env.TWIN_SHOW ?? 12)) console.log(`  day ${s.day}: ${blame(diff)}`);
    load(last);
  }
  if (diff || !move) [dawn, moves] = [last, []];
  return said;
}
