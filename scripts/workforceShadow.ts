// [#321] Stage 3 Phase 1 shadow fixture check: fixture → days of ticks, comparing Workforce mapping every day.
// Usage: npx vite-node scripts/workforceShadow.ts [people=1000] [days=365]
import { tick } from "../src/testPlay";
import { fixture } from "./perfFixture";

import { shadowWorkforceCheck } from "../src/engine/workforceShadow";

const people = Number(process.argv[2] ?? 1000);
const days = Number(process.argv[3] ?? 365);
const s = fixture(people);
let checked = 0,
  maxPeople = s.people.length;
let errors: string[] = [];
const t0 = performance.now();
while (checked < days) {
  tick(s);
  checked++;
  maxPeople = Math.max(maxPeople, s.people.length);
  errors = shadowWorkforceCheck(s, "float64");
  if (errors.length) break;
}
console.log(
  JSON.stringify({
    people,
    days,
    checked,
    maxPeople,
    ms: +(performance.now() - t0).toFixed(1),
    ok: errors.length === 0,
    errors: errors.slice(0, 5),
  }),
);
if (errors.length) process.exitCode = 1;
