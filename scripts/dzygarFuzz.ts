// Every action the player and the leaders can take, and whole days, on companies in unusual states: the rules must
// answer, and leave a game that can be saved, loaded and played on, with no broken numbers. Every text they give, answers
// and news alike, must be one the language files translate.
// Usage: npx vite-node scripts/dzygarFuzz.ts [days=20] [people=12,60,150] [--only=text]
import { readFileSync } from "node:fs";
import { answer, tick } from "../src/testPlay";
import { registerLocale, setLang, tx } from "../src/i18n/core";
import { renderMessage } from "../src/i18n/messages";
import { deserialize, serialize, type Action, type GameState } from "../src/engine";
import { syncSkills } from "../src/engine/data/skills";
import { Rng } from "../src/engine/rng";
import * as odd from "./dzygarScramble";
import { ACTIONS } from "./dzygarActions";
import { fixture } from "./perfFixture";

const args = process.argv.slice(2).filter((a) => !a.startsWith("--")),
  days = +(args[0] ?? 20),
  sizes = (args[1] ?? "12,60,150").split(",").map(Number),
  only = process.argv.find((a) => a.startsWith("--only="))?.slice(7);
const n = 66; // how unusual: every part of a company is touched
const nonFinite = (o: unknown, path = "s"): string | null => {
  if (typeof o === "number") return Number.isFinite(o) ? null : path;
  if (o && typeof o === "object")
    for (const [k, v] of Object.entries(o)) {
      const at = nonFinite(v, `${path}.${k}`);
      if (at) return at;
    }
  return null;
};
const known = JSON.parse(readFileSync("src/i18n/locales/es.json", "utf8")) as Record<string, string>;
registerLocale("es", known as never);
const untranslated = new Set<string>();
/** every sentence inside a message: its own, and those among its values (a short one may be a name) */
const texts = (o: unknown): void => {
  if (!o || typeof o !== "object") return;
  const key = (o as { key?: unknown }).key;
  if (typeof key === "string" && /\{\{|[.!?”]$/.test(key) && /[a-z]/i.test(key.replace(/\{\{.*?\}\}/g, "")) && !(key in known)) {
    setLang("es"); // sentences kept with their values are translated by pattern
    if (tx(key) === key) untranslated.add(key);
    setLang("en");
  }
  for (const v of Object.values(o)) texts(v);
};
let tried = 0;
const answers = new Map<string, Set<string>>();
const bad: string[] = [];
for (const people of sizes) {
  const s = fixture(people, 77 + people);
  for (let d = 0; d < days; d++) {
    tick(s);
    const saved = serialize(s);
    for (const [k, [name, make]] of Object.entries(ACTIONS).entries()) {
      if (only && !name.includes(only)) continue;
      const x = deserialize(saved),
        seed = s.people.length * 1000 + d * 7 + k;
      odd.scramble(x, seed);
      odd.scrambleProducts(x, seed);
      odd.scrambleRest(x, seed);
      odd.scrambleCareers(x, seed);
      odd.scrambleStaff(x, seed, n);
      odd.scrambleClients(x, seed, n);
      odd.scrambleMonth(x, seed, n);
      odd.scrambleOwned(x, seed, n);
      odd.scrambleMoney(x, seed, n);
      odd.scrambleWorld(x, seed, n);
      x.people.forEach(syncSkills);
      let a: Action = { t: "noop" };
      try {
        a = make(x, new Rng(seed * 86_028_121 + 17));
        const told = answer(x, structuredClone(a)),
          said = told ? renderMessage(told) : "";
        texts(told);
        answers.set(name, (answers.get(name) ?? new Set()).add(said.replace(/[\d.,]+/g, "#").slice(0, 60)));
        for (let i = 0; i < 2; i++) tick(x);
        for (const f of x.feed) texts([f.titleMsg, f.textMsg, f.fromMsg, f.choices]);
        const again: GameState = deserialize(serialize(x)),
          at = nonFinite(again);
        if (at) throw new Error(`${at} isn't a number`);
        tick(again);
      } catch (e) {
        bad.push(`${people} people, day ${s.day}, ${JSON.stringify(a).slice(0, 200)}: ${e instanceof Error ? e.message : e}`);
      }
      tried++;
    }
  }
}
const silent = [...answers].filter(([, x]) => x.size === 1 && x.has("")).map(([t]) => t);
console.log(JSON.stringify({ tried, actions: answers.size, bad: bad.length }));
if (process.argv.includes("--show")) console.log("never said anything:", silent.join(" "));
for (const b of bad.slice(0, 20)) console.log(b);
for (const k of untranslated) console.log("not translated:", k);
process.exit(bad.length || untranslated.size ? 1 : 0);
