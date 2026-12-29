import { expect, it } from "vitest";
import { PERKS } from "../engine/data/gear";
import atlas from "./art/office.json";
import { layoutOf, lookOf, seatOf, walk, WIN } from "./officeLayout";

const office = (o: object) => ({ id: "o", kind: "office", m2: 200, desks: 12, city: "bcn", ...o }) as never;
const perks = PERKS.map((p) => p.id);
const CASES = [
  undefined,
  office({ kind: "cowork", desks: 1, m2: 10 }),
  office({ kind: "cowork", desks: 6, m2: 60 }),
  ...[1, 4, 8, 12, 19, 24, 60, 300].flatMap((desks) => [office({ desks, m2: desks * 9 }), office({ desks, m2: desks * 30 })]),
];

it("draws every desk inside the room, and only with sprites that were rendered", () => {
  const frames = atlas.f as Record<string, number[]>;
  for (const off of CASES)
    for (const pk of [[], perks]) {
      const L = layoutOf({ perks: pk }, off);
      if (off) expect(L.desks.filter((d) => !d.by).length).toBe((off as { desks: number }).desks);
      for (const d of L.desks) {
        expect(d.x >= 0 && d.x + 1.6 <= L.gw, `${L.key} desk x ${d.x}`).toBe(true);
        expect(d.y >= 0 && seatOf(d)[1] + 0.3 <= L.gh, `${L.key} desk y ${d.y}`).toBe(true);
      }
      for (const p of [...L.props, ...L.wall]) {
        expect(frames[p.n], p.n).toBeDefined();
        expect(p.x >= 0 && p.y >= 0 && p.x + p.w <= L.gw + 0.05 && p.y + p.d <= L.gh + 0.05, `${L.key} ${p.n} ${p.x},${p.y}`).toBe(true);
      }
      for (const [x, y] of L.wander) expect(x > 0 && y > 0 && x < L.gw && y < L.gh).toBe(true);
      for (const w of L.winX) expect(w + WIN).toBeLessThanOrEqual(L.gw);
    }
});

it("keeps furniture off the desks and their chairs", () => {
  for (const off of CASES) {
    const L = layoutOf({ perks }, off);
    for (const p of L.props.filter((q) => q.w > 0 && !q.z))
      for (const d of L.desks) {
        const apart = p.x >= d.x + 1.6 || p.x + p.w <= d.x || p.y >= d.y + 1.3 || p.y + p.d <= d.y;
        expect(apart, `${L.key} ${p.n} at ${p.x.toFixed(1)},${p.y.toFixed(1)} on desk ${d.x.toFixed(1)},${d.y.toFixed(1)}`).toBe(true);
      }
  }
});

it("reserves sublet desks for the tenant and three coworking desks for the other members", () => {
  const let4 = layoutOf({ perks: [] }, office({ desks: 12, sublet: { who: "Acme", desks: 4, rent: 1, until: 9, since: 0 } }));
  expect(let4.desks.filter((d) => d.by === "tenant").length).toBe(4);
  const hive = layoutOf({ perks: [] }, office({ kind: "cowork", desks: 6 }));
  expect(hive.desks.filter((d) => d.by === "coworker").length).toBe(3);
});

it("walks along the aisles, never through a desk", () => {
  const bad = new Set<string>(); // one expect at the end: an expect per step takes seconds
  for (const off of CASES.slice(1)) {
    const L = layoutOf({ perks }, off);
    for (const d of L.desks.slice(0, 40))
      for (const w of L.wander)
        for (const [from, to] of [
          [seatOf(d), w],
          [w, seatOf(d)],
        ] as const) {
          let at = from;
          for (const p of walk(L, from, to)) {
            if (at[0] !== p[0] && at[1] !== p[1]) bad.add(`${L.key} ${from} → ${to} cuts a corner`);
            for (let k = 0; k <= 20; k++) {
              const x = at[0] + ((p[0] - at[0]) * k) / 20,
                y = at[1] + ((p[1] - at[1]) * k) / 20;
              if (L.desks.some((q) => x > q.x && x < q.x + 1.6 && y > q.y && y < q.y + 0.8))
                bad.add(`${L.key} ${from} → ${to} crosses a desk`);
            }
            at = p;
          }
          if (at[0] !== to[0] || at[1] !== to[1]) bad.add(`${L.key} ${from} → ${to} stops short`);
        }
  }
  expect([...bad]).toEqual([]);
});

it("gives each office size and period its own look, and redraws the room when it changes", () => {
  const look = (desks: number, year: number) => lookOf(office({ desks }), year);
  const all = [4, 12, 60].flatMap((d) => [1996, 2004, 2013].map((y) => look(d, y)));
  expect(new Set(all.map((l) => `${l.floor}${l.tint}${l.wall}${l.dado}`)).size).toBe(9);
  expect(look(12, 2003)).toEqual(look(12, 1996));
  const key = (y: number) => layoutOf({ perks: [] }, office({ desks: 12 }), y).key;
  expect(key(2003)).toBe(key(1996));
  expect(key(2004)).not.toBe(key(2003));
});
