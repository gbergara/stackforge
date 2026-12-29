// [#32] What the office scene contains, as plain data: floors, desks, windows, furniture and where people may stroll.
// No drawing here (see officeScene.ts), so it can be tested without a browser. Coordinates are floor tiles: +x runs
// right-down on screen, +y left-down; sprite names are the ones rendered by art/atlas.py.
import type { GameState, Office } from "../engine";
import { officeSceneShape } from "../engine/livingOffice";

export type V = [number, number];
export interface Desk {
  x: number;
  y: number;
  /** sublet to another company, or used by the other members of a coworking space */
  by?: "tenant" | "coworker";
}
export interface Prop {
  n: string;
  x: number;
  y: number;
  /** height above the floor, in tiles */
  z?: number;
  /** footprint, for the draw order and for keeping strollers off it */
  w: number;
  d: number;
  flip?: boolean;
}
type Floor = "wood" | "carpet" | "tile" | "concrete";
/** Decor by office size and period; decoration only, no effect on the game. */
export interface Look {
  floor: Floor;
  tint: number;
  /** upper wall, lower wall, rail and skirting */
  wall: string;
  dado: string;
  rail: string;
  /** colour of the rug under the meeting table */
  rug: number;
}
const PERIODS: { until: number; wall: string; rail: string; dado: string[]; floors: [Floor, number][] }[] = [
  // each list runs small office, medium (10+ desks), large (40+)
  {
    until: 2004,
    wall: "#f1e9da",
    rail: "#efe7d7",
    dado: ["#74afac", "#8aa3c4", "#a9b48a"],
    floors: [
      ["wood", 0xffffff],
      ["carpet", 0x8ea4b4],
      ["carpet", 0x9aa898],
    ],
  },
  {
    until: 2013,
    wall: "#f3f2ee",
    rail: "#ffffff",
    dado: ["#e0a35c", "#6fa0cf", "#cf7f6a"],
    floors: [
      ["wood", 0xffe9cf],
      ["carpet", 0x6f7d8c],
      ["carpet", 0x858b95],
    ],
  },
  {
    until: Infinity,
    wall: "#f6f5f0",
    rail: "#d8d3c6",
    dado: ["#7fa58c", "#4f7f78", "#5b6f9a"],
    floors: [
      ["wood", 0xfff4e2],
      ["concrete", 0xffffff],
      ["concrete", 0xd9dee4],
    ],
  },
];
const HOME: Look = { floor: "wood", tint: 0xffffff, wall: "#f1e9da", dado: "#74afac", rail: "#efe7d7", rug: 0x8fc4bd };
export function lookOf(off: Pick<Office, "kind" | "desks">, year: number): Look {
  if (off.kind === "cowork") return { ...HOME, floor: "carpet", tint: 0x9db9c9 };
  const p = PERIODS.find((x) => year < x.until)!,
    size = off.desks >= 40 ? 2 : off.desks >= 10 ? 1 : 0;
  return {
    floor: p.floors[size][0],
    tint: p.floors[size][1],
    wall: p.wall,
    dado: p.dado[size],
    rail: p.rail,
    rug: parseInt(p.dado[size].slice(1), 16),
  };
}
export interface Lay {
  key: string;
  look: Look;
  gw: number;
  gh: number;
  zones: { x: number; y: number; w: number; d: number; floor: Floor; tint: number }[];
  desks: Desk[];
  door: V;
  /** left edge of each two-tile window on the back wall (x) and on the left wall (y) */
  winX: number[];
  winY: number[];
  props: Prop[];
  wall: Prop[];
  wander: V[];
  sign?: { x: number; w: number };
  steam: [number, number, number][];
}

const COFFEE = ["drip", "nespresso", "marzocco"],
  GAMES = ["foosball", "ps2", "wii", "ps5"];
export const WIN = 2;
/** where someone sits at a desk */
export const seatOf = (d: Desk): V => [d.x + 0.8, d.y + 1.02];

function homeLayout(perks: string[]): Lay {
  const coffee = COFFEE.some((c) => perks.includes(c)),
    big = perks.includes("marzocco");
  const props: Prop[] = [
    { n: "rug", x: 1.9, y: 2.5, w: 0, d: 0 },
    { n: "bed", x: 3.95, y: 0.12, w: 1.9, d: 2.2 },
    { n: "shelf_y", x: 0.05, y: 2.75, w: 0.36, d: 1.7 },
    { n: "lamp", x: 3.55, y: 0.45, w: 0.3, d: 0.3 },
    { n: "boxes", x: 5.25, y: 3.0, w: 0.5, d: 0.42 },
    { n: "stool", x: 2.4, y: 4.35, w: 0.3, d: 0.3 },
  ];
  if (perks.includes("plants"))
    props.push({ n: "plant0", x: 5.5, y: 4.4, w: 0.4, d: 0.4 }, { n: "plant1", x: 0.35, y: 0.4, w: 0.3, d: 0.3 });
  if (coffee) props.push({ n: "coffee1", x: 0.12, y: 3.0, z: 1.75, w: 0.3, d: 0.3 });
  return {
    key: `home:${coffee ? (big ? 2 : 1) : 0}`,
    gw: 6,
    gh: 5,
    look: HOME,
    zones: [],
    desks: [{ x: 0.7, y: 0.75 }],
    door: [5.3, 4.6],
    winX: [0.6],
    winY: [],
    props,
    wall: [],
    wander: [
      [3.0, 3.6],
      [4.4, 3.9],
      [1.4, 3.4],
    ],
    steam: [],
  };
}

/** A generated floor: the desk block on the left, an amenities strip on the right and a lounge along the front. */
function floorLayout(off: Pick<Office, "kind" | "m2" | "desks"> & { sublet?: Office["sublet"] }, perks: string[], look: Look): Lay {
  const cowork = off.kind === "cowork",
    others = cowork ? 3 : 0,
    shape = officeSceneShape({ ...off, desks: Math.max(1, off.desks || 1) + others }),
    { gh, cols, rows, desks } = shape,
    // a very big lease for a few people would be mostly bare floor: past this width it adds nothing to look at
    gw = Math.min(shape.gw, Math.ceil(cols * 2.7 + 7)),
    own = shape.ownDesks - (shape.tenant ? 0 : others),
    has = (...ids: string[]) => ids.some((i) => perks.includes(i));
  const x0 = 0.7,
    pitch = 2.7,
    top = 1.5,
    // the last desk ends 1.1 before this column line; 0.8 of that is the aisle people use to change rows
    right = Math.max(x0 + cols * pitch - 0.3, gw - 3.7),
    // spread the rows over the floor, but keep a lounge strip at the front
    step = rows > 1 ? Math.min(3.9, Math.max(3, (gh - 3.6 - top) / (rows - 1))) : 3;
  const seats: Desk[] = [];
  for (let i = 0; i < desks; i++) seats.push({ x: x0 + (i % cols) * pitch, y: top + Math.floor(i / cols) * step });
  for (let i = Math.max(0, own); i < desks; i++) seats[i].by = cowork && !shape.tenant ? "coworker" : "tenant";

  const props: Prop[] = [],
    wall: Prop[] = [],
    wander: V[] = [],
    zones: Lay["zones"] = [],
    steam: Lay["steam"] = [];
  const add = (n: string, x: number, y: number, w: number, d: number, z?: number) => props.push({ n, x, y, w, d, z });
  // --- right strip, from the back wall forwards
  let y = 0.35;
  const room = (d: number) => y + d < gh - 2.7;
  if (off.desks >= 10 && !cowork) {
    const n = Math.min(3, 1 + Math.floor(off.desks / 20));
    for (let i = 0; i < n; i++) add("rack", right + 0.25 + i * 0.86, y, 0.7, 0.7);
    y += 1.7;
  }
  if (has("library")) {
    add("shelf_x", right + 0.3, 0.05 + (y > 1 ? y - 0.35 : 0), 2.2, 0.36);
    y += 1.1;
  }
  if (off.desks >= 8 && room(4)) {
    zones.push({ x: right, y: y + 0.1, w: gw - right, d: 3.9, floor: "carpet", tint: look.rug });
    add("meeting", right + 0.45, y + 0.75, 2.4, 2.6);
    for (const yy of [1.2, 2.1, 3.0]) {
      add("stool", right + 0.2, y + yy, 0.3, 0.3);
      add("stool", right + 3.02, y + yy, 0.3, 0.3);
    }
    y += 4.3;
  }
  if (has("booths") && room(1.3)) {
    add("booth", right + 1.6, y, 1.15, 0.9);
    y += 1.5;
  }
  // --- kitchen corner at the front right: always a counter, the machine you bought on top
  const ky = gh - 2.15;
  zones.push({ x: right, y: gh - 2.6, w: gw - right, d: 2.6, floor: "tile", tint: 0xffffff });
  add("counter", gw - 2.35, ky, 1.9, 0.7);
  if (has(...COFFEE)) {
    const big = has("marzocco");
    add(big ? "coffee2" : "coffee1", gw - 2.1, ky + 0.12, 0.6, 0.4, 0.8);
    steam.push([gw - (big ? 1.7 : 1.95), ky + 0.3, big ? 1.35 : 1.25]);
  }
  add("cooler", gw - 0.62, ky - 0.75, 0.4, 0.4);
  wander.push([gw - 1.9, gh - 0.85], [gw - 1.0, gh - 0.8], [right + 0.2, gh - 1.2]);
  // --- lounge along the front
  const lounge = top + (rows - 1) * step + 1.9;
  let x = 0.7;
  const fy = gh - 1.35;
  if (fy >= lounge - 0.2) {
    if (has(...GAMES)) {
      if (has("foosball")) {
        add("foosball", x, fy, 1.8, 1);
        x += 2.9;
      }
      if (has("ps2", "wii", "ps5") && x + 2 < right) {
        add("games", x, fy - 0.1, 1.8, 1.1);
        x += 2.9;
      }
    }
    if (x + 2 < right - 0.6 && gw > 13) add("sofa", x, fy, 2, 0.8);
  }
  // --- walls
  const winX: number[] = [],
    winY: number[] = [];
  for (let wx = 1.2; wx + WIN < Math.min(right - 0.2, gw - 0.6); wx += 3.6) winX.push(wx);
  for (let wy = 1.6; wy + WIN < gh - 1; wy += 4) winY.push(wy);
  const sign = winX.length > 1 ? { x: winX[winX.length - 1] - 0.05, w: WIN + 0.1 } : undefined;
  if (sign) winX.pop();
  if (!cowork && off.desks >= 8 && gw - right > 3.05 && !has("library")) wall.push({ n: "whiteboard", x: right + 0.1, y: 0, w: 3, d: 0 });
  if (has("ac")) wall.push({ n: "ac", x: winX.length ? winX[0] + 2.2 : 0.4, y: 0, w: 1.4, d: 0 });
  if (has("plants")) {
    add("plant0", 0.4, gh - 0.45, 0.4, 0.4);
    add("plant2", 0.42, 0.45, 0.4, 0.4);
    add("plant1", right - 0.25, 0.4, 0.3, 0.3);
    add("plant0", gw - 0.4, gh - 0.4, 0.4, 0.4);
    if (gw > 18) add("plant2", right - 0.3, gh - 0.5, 0.4, 0.4);
  }
  wander.push([x0 + 0.4, lounge], [Math.min(right - 0.6, x0 + pitch * 1.6), lounge], [right - 0.45, top + 1.7]);
  return {
    key: "",
    gw,
    gh,
    look,
    zones,
    desks: seats,
    door: [Math.min(right - 0.4, gw * 0.5), gh - 0.4],
    winX,
    winY,
    props,
    wall,
    wander,
    sign,
    steam,
  };
}

/** The room to draw: one office, or the founder's room when there's none. */
export function layoutOf(s: Pick<GameState, "perks">, off: Office | undefined, year = 1996): Lay {
  if (!off) return homeLayout(s.perks);
  const look = lookOf(off, year),
    L = floorLayout(off, s.perks, look);
  L.key = `${off.id}:${off.kind}:${Math.round(off.m2)}:${off.desks}:${off.sublet?.desks ?? 0}:${off.sublet?.whole ? 1 : 0}:${s.perks.join()}:${look.dado}`;
  return L;
}

/** Walk along the aisles: out of the desk row, along the side aisle, across, and in. Never through a desk. */
export function walk(L: Lay, from: V, to: V): V[] {
  const pts: V[] = [];
  const aisle = (p: V): V => [p[0], Math.min(L.gh - 0.3, p[1] + 0.72)];
  const atDesk = (p: V) => L.desks.some((d) => Math.abs(seatOf(d)[0] - p[0]) < 0.05 && Math.abs(seatOf(d)[1] - p[1]) < 0.05);
  const a = atDesk(from) ? aisle(from) : from,
    b = atDesk(to) ? aisle(to) : to;
  if (a !== from) pts.push(a);
  if (a[1] !== b[1]) {
    // change rows in the aisle right of the last desk column: it is kept clear of furniture
    const side = Math.max(...L.desks.map((d) => d.x)) + 2.05;
    pts.push([side, a[1]], [side, b[1]]);
  }
  pts.push(b);
  if (b !== to) pts.push(to);
  return pts;
}
