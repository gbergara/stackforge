import { act, tick } from "../src/testPlay";
import { registerNow } from "../src/engine/incorporation";
// Builds a 2021 company with staff in several countries, for screenshots of Company → Employment.
import { writeFileSync } from "node:fs";
import { newGame, serialize } from "../src/engine/index";
import { makePerson, genApp } from "../src/engine/hiring";
import { veteran } from "../src/engine/state";
const s = veteran(newGame(5, "bcn", "Ane Etxeberria"));
s.savings += 2000;
registerNow(s, "Halfbyte Labs", "llc");
s.cash = 640000;
act(s, { t: "bank" });
act(s, { t: "cowork" });
act(s, { t: "setDesks", id: s.offices[0].id, n: 12 });
s.day = 365 * 23 + 140;
const P: [string, string, string, "employee" | "eor" | "contractor" | "freelance", string?, number?][] = [
  ["Laura Gómez", "ES", "backend", "employee"],
  ["Marc Puig", "ES", "designer", "employee"],
  ["Nerea Uribe", "ES", "recruiter", "employee"],
  ["Jonas Weber", "DE", "backend", "eor", "globehire"],
  ["Lena Fischer", "DE", "frontend", "eor", "globehire"],
  ["Piotr Nowak", "PL", "ops", "eor", "anywhere"],
  ["Camille Martin", "FR", "fullstack", "contractor", undefined, 4],
  ["Andrei Popescu", "RO", "backend", "contractor"],
  ["Sofia Costa", "PT", "marketer", "freelance"],
  ["Olena Shevchenko", "UA", "qa", "contractor", undefined, 2],
  ["Carmen Ruiz", "ES", "lawyer", "employee"],
];
for (const [name, cc, role, eng, pv, yrs] of P) {
  const p = makePerson(
    s,
    { name, cc, sk: [62, 45, 50, 60], techs: ["PHP", "MySQL", "JavaScript", "Linux"], trait: "Calm" },
    role as never,
    cc === "ES" ? 3400 : 4200,
  );
  p.hired = s.day - 365 * (yrs ?? 1);
  p.eng = eng;
  if (cc !== "ES") p.mode = "remote";
  if (eng === "eor") {
    p.eor = pv;
    s.eorAcc ??= {};
    s.eorAcc[pv!] ??= { since: s.day - 200, plan: "monthly" };
  }
  if (eng === "freelance") p.until = s.day + 24;
  if (eng === "contractor" && yrs === 4) p.mode = "hybrid";
  s.people.push(p);
  s.teams[0].members.push(p.id);
}
s.people.find((p) => p.name === "Camille Martin")!.mode = "remote";
act(s, { t: "openEntity", cc: "DE" });
for (let i = 0; i < 3; i++) tick(s);
act(s, { t: "postJob", role: "backend", lvl: 2, sal: 4200, remote: "remote", lang: "", chan: "board", team: "t0" });
{
  const j = s.jobs[s.jobs.length - 1];
  j.apps = [];
  const want = new Set(["DE", "IT", "ES", "PL", "FR", "NL"]);
  for (let i = 0; i < 3000 && j.apps.length < 3; i++) {
    const a = genApp(s, j);
    if (want.has(a.cc) && !j.apps.some((x) => x.cc === a.cc)) {
      a.ask = Math.max(a.ask, 3900);
      j.apps.push(a);
    }
  }
}
s.savings = 90000;
act(s, {
  t: "homeBrief",
  ag: "cardinal",
  deal: "rent",
  cc: "ES",
  city: "bcn",
  max: 2600,
  minSize: 70,
  minCond: 60,
  w: { price: 1, morale: 3, cond: 2, size: 1 },
});
for (const b of s.briefs ?? []) b.due = s.day + 1;
for (let i = 0; i < 2; i++) tick(s);
act(s, { t: "officeBrief", ag: "atlas", deal: "rent", cc: "DE", minSize: 8, w: { price: 2, morale: 1, cond: 1, size: 2 } });
writeFileSync("shots/emp-state.json", serialize(s));
console.log(
  "ok",
  s.people.length,
  (s.entities ?? []).map((e) => e.cc + ":" + e.kind),
);
