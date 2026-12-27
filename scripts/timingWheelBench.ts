// [#321] Stage 3 due-date timing wheel benchmark: schedule, cancellation generations and a year of drains.
// Usage: npx vite-node scripts/timingWheelBench.ts [events=1000000] [days=365] [size=1024]
import { TimingWheel } from "../src/engine/timingWheel";

const events = Number(process.argv[2] ?? 1_000_000);
const days = Number(process.argv[3] ?? 365);
const size = Number(process.argv[4] ?? 1024);
const wheel = new TimingWheel<number>({ size });
const t0 = performance.now();
for (let i = 0; i < events; i++) wheel.schedule(i, 1 + ((i * 7919) % days), i);
const scheduleMs = performance.now() - t0;
const t1 = performance.now();
for (let i = 0; i < events; i += 10) wheel.invalidate(i);
const invalidateMs = performance.now() - t1;
let delivered = 0,
  sum = 0,
  lastDue = 0,
  lastSeq = -1;
const t2 = performance.now();
wheel.forEachDue(days, (e) => {
  if (e.due < lastDue || (e.due === lastDue && e.seq <= lastSeq)) throw new Error("delivery order broke");
  lastDue = e.due;
  lastSeq = e.seq;
  delivered++;
  sum += e.payload;
});
const drainMs = performance.now() - t2;
const expected = events - Math.ceil(events / 10);
console.log(
  JSON.stringify({
    events,
    days,
    size,
    scheduleMs: +scheduleMs.toFixed(1),
    invalidateMs: +invalidateMs.toFixed(3),
    drainMs: +drainMs.toFixed(1),
    delivered,
    expected,
    remaining: wheel.pending,
    checksum: +sum.toFixed(0),
  }),
);
if (delivered !== expected || wheel.pending !== 0) process.exitCode = 1;
