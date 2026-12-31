// Health report over bot-dumped states: systemic problems the invariants don't catch. Bug hunting only.
import { tick } from "../src/testPlay";
import { readFileSync } from "node:fs";
import { deserialize } from "../src/engine/state";
import { personCard } from "../src/engine/people";

const src = readFileSync(process.argv[2] ?? "shots/states.js", "utf8");
const states: string[] = JSON.parse(src.slice(src.indexOf("["), src.lastIndexOf("]") + 1));
for (const j of states) {
  const s = deserialize(j);
  for (let d = 0; d < 120; d++) tick(s); // let it run a little after the bot stops
  const staff = s.people.filter((p) => !p.founder);
  if (!staff.length) continue;
  const parts: Record<string, number[]> = {};
  for (const p of staff) for (const x of personCard(s, p.id).morale.parts) (parts[x.k] ??= []).push(x.v);
  const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
  const mor = avg(staff.map((p) => p.morale));
  const ex = (s.exits ?? []).filter((x) => x.d > s.day - 365);
  const kinds: Record<string, number> = {};
  for (const x of ex) kinds[x.kind] = (kinds[x.kind] ?? 0) + 1;
  const stale = s.jobs.filter((jb) => s.day - jb.posted > 120).length;
  console.log(
    `day ${s.day} · ${staff.length} staff · morale ${mor.toFixed(0)} · exits/yr ${ex.length} ${JSON.stringify(kinds)} · jobs ${s.jobs.length} (stale ${stale}) · cash ${Math.round(s.cash)}`,
  );
  console.log(
    "  morale parts (avg, share affected):",
    Object.entries(parts)
      .map(([k, v]) => `${k} ${avg(v).toFixed(1)} (${Math.round((v.length / staff.length) * 100)}%)`)
      .join(" | "),
  );
}
