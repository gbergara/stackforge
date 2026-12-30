// [#321] Plays the same game for years in both engines, each from its own result of the day before, and compares the
// whole state: npx vite-node scripts/dzygarReplay.ts <days> [people,people…] [compare every n days] [saved games…]
// After a difference both go on from the TypeScript game, so one mistake doesn't hide the next.
import { readFileSync } from "node:fs";
import { deserialize, serialize, tick } from "../src/engine";
import { differ, game, plain } from "./dzygarGame";
import { fixture } from "./perfFixture";

const [days = "730", sizes = "12,100", every = "1", ...files] = process.argv.slice(2);
const next = new Uint8Array(9);
next[8] = 78;
const text = new TextDecoder();
const games: [string, () => ReturnType<typeof fixture>][] = files.length
  ? files.map((f, i) => [`game ${i + 1}`, () => deserialize(readFileSync(f, "utf8"))])
  : sizes.split(",").map((n) => [`${n} people`, () => fixture(+n, 77 + +n)]);
let bad = 0;
for (const [name, make] of games) {
  let s = deserialize(serialize(make()));
  const begin = () => game.start(new TextEncoder().encode(serialize(s)));
  begin();
  const from = s.day;
  let ts = 0,
    dzygar = 0,
    wrong = 0;
  for (let d = 1; d <= +days; d++) {
    let t = performance.now();
    tick(s);
    ts += performance.now() - t;
    new DataView(next.buffer).setBigUint64(0, BigInt(game.tick()), true);
    t = performance.now();
    game.command(next);
    game.advance();
    dzygar += performance.now() - t;
    if (d % +every && d < +days) continue;
    const diff = differ(plain(serialize(s)), plain(text.decode(game.query(0))));
    if (!diff) continue;
    wrong++;
    if (wrong <= 12) console.log(`${name}, day ${s.day}: ${diff.slice(0, 400)}`);
    s = deserialize(serialize(s));
    begin();
  }
  bad += wrong;
  console.log(
    JSON.stringify({
      game: name,
      days: s.day - from,
      different: wrong,
      people: s.people.length,
      tsMs: Math.round(ts),
      dzygarMs: Math.round(dzygar),
    }),
  );
}
process.exit(bad ? 1 : 0);
