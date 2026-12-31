// [#321] Repeatable public fixtures and engine timings for current-player performance. No real player saves are read.
// Usage: npx vite-node scripts/perf.ts [sizes e.g. 100,300,500,1000] [days]
import { tick } from "../src/testPlay";
import { deserialize, serialize } from "../src/engine";
import { insights } from "../src/engine/insights";
import { deptBoost } from "../src/engine/exec";
import { teamNeeds, teamNeedsContext } from "../src/engine/leadership";
import { peopleCare } from "../src/engine/hr";
import { fixture } from "./perfFixture";

const sizes = (process.argv[2] ?? "100,300,500,1000").split(",").map(Number);
const days = Number(process.argv[3] ?? 30);

const pct = (a: number[], p: number) => {
  const b = [...a].sort((x, y) => x - y);
  return b[Math.min(b.length - 1, Math.ceil((p / 100) * b.length) - 1)];
};
const ms = (fn: () => unknown, n = 5) => {
  const t = performance.now();
  for (let i = 0; i < n; i++) fn();
  return (performance.now() - t) / n;
};
console.log(JSON.stringify({ node: process.version, days, fixtureVersion: 1 }));
for (const people of sizes) {
  const s = fixture(people);
  const raw = serialize(s);
  const tickTimes: number[] = [];
  for (let d = 0; d < days; d++) {
    const t = performance.now();
    tick(s);
    tickTimes.push(performance.now() - t);
  }
  const sorted = [...tickTimes].sort((a, b) => a - b);
  const charToBytes = (c: number) => (c < 128 ? 1 : c < 2048 ? 2 : 3);
  let jsonBytes = 0;
  for (let i = 0; i < raw.length; i++) jsonBytes += charToBytes(raw.charCodeAt(i));
  console.log(
    JSON.stringify({
      people,
      stateKB: Math.round(jsonBytes / 1024),
      serializeMs: +ms(() => serialize(s), 3).toFixed(2),
      deserializeMs: +ms(() => deserialize(raw), 2).toFixed(2),
      insightsMs: +ms(() => insights(s), 3).toFixed(2),
      tickMeanMs: +(tickTimes.reduce((a, x) => a + x, 0) / tickTimes.length).toFixed(2),
      tickP95Ms: +pct(sorted, 95).toFixed(2),
      tickMaxMs: +Math.max(...tickTimes).toFixed(2),
      deptBoostAllMs: +ms(() => s.people.map((p) => deptBoost(s, p)), 3).toFixed(2),
      teamNeedsFreshMs: +ms(() => s.teams.map((t) => teamNeeds(s, t)), 3).toFixed(2),
      teamNeedsSharedMs: +ms(() => {
        const ctx = teamNeedsContext();
        s.teams.map((t) => teamNeeds(s, t, ctx));
      }, 3).toFixed(2),
      peopleCareMs: +ms(() => peopleCare(s), 3).toFixed(2),
    }),
  );
}
