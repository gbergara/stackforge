import { tr } from "../i18n";
// Isometric office view, ported from the prototype. It reads the live game every frame and draws
// people at their desks with their real computer, screens and chair, the office perks, the sky and night.
import { useEffect, useRef } from "react";
import type { GameState, Office as OfficeRec, Person } from "../engine";
import { fnv } from "../engine/rng";
import { dow, WD } from "../engine";
import { gearById } from "../engine/data/gear";
import { eligible, titleOf, workday } from "../engine/people";
import { onVacation } from "../engine/vacation";
import { livingStatus, officeLocalTime, officeSceneShape, isRemotePerson } from "../engine/livingOffice";
import { cityById, homeCityOf } from "../engine/data/offices";
import { clockHour, game, inWorkHours, workWindow } from "./store";
import { looks } from "./face";

type V = [number, number];
type Desk = { x: number; y: number; tenant?: boolean };
const EMOTE: Record<string, string> = {
  Flow: "⚡",
  Stuck: "?",
  "Burnout risk": "!",
  "Interviewing elsewhere": "✉",
  "Wants promotion": "↑",
  Onboarding: "✦",
};
const stateColor = (st: string) =>
  st === "Burnout risk" || st === "Interviewing elsewhere"
    ? "#ff6b6b"
    : st === "Stuck" || st === "Wants promotion"
      ? "#ffb547"
      : st === "Flow"
        ? "#5ad49a"
        : "#5fd3e6";
/** the mood is a key (colours and emotes); show it with tr() */
export const moodLabels = () => [
  tr("Interviewing elsewhere"),
  tr("Burnout risk"),
  tr("Stuck"),
  tr("Wants promotion"),
  tr("Onboarding"),
  tr("Flow"),
];
export function moodOf(s: GameState, p: Person): string {
  if (p.notice) return "Interviewing elsewhere";
  if (p.fatigue > 70) return "Burnout risk";
  if (p.activities.length && p.activities.every((a) => !a.target)) return "Stuck";
  if (p.readySince != null && eligible(p)) return "Wants promotion";
  if (!p.founder && s.day - p.hired < 15) return "Onboarding";
  return p.morale >= 70 ? "Flow" : "";
}
/** Desk setup tier from real gear: 0 laptop only, 1 CRT, 2 flat screen, 3 two screens, 4 ultrawide/large. */
const tierOf = (p: Person) => {
  const m = gearById(p.gear.mon),
    c = gearById(p.gear.pc);
  if (p.gear.monN >= 2) return 3;
  if ((m.inch ?? 15) >= 32 || m.id === "lg34") return 4;
  if (m.panel === "CRT") return c.form === "laptop" ? 0 : 1;
  return 2;
};

interface Q {
  p: Person;
  d: Desk;
  lay: string;
  x: number;
  y: number;
  tx: number;
  ty: number;
  t: number;
  hx?: number;
  hy?: number;
  front?: boolean;
}

export function Office({
  onPerson,
  officeId,
  home = false,
  paused = false,
  label,
}: {
  onPerson?: (id: string) => void;
  /** [#267] draw one office's crew when provided; labels and local sky follow that city */
  officeId?: string;
  /** [#267] draw the home office (founder only) when there are no offices */
  home?: boolean;
  /** [#267] pause animation (reduced motion or explicit control) */
  paused?: boolean;
  /** accessible label for the scene, e.g. with office name and local time */
  label?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const living = officeId !== undefined || home;
    const cv = ref.current!,
      cx = cv.getContext("2d")!;
    const DPR = Math.min(2, window.devicePixelRatio || 1);
    cv.width = 960 * DPR;
    cv.height = 540 * DPR;
    const TW = 52,
      TH = 26,
      WH = 82;
    let LG = { gw: 20, gh: 14 },
      VIEW = { k: 1, tx: 0, ty: 0 },
      frame = 0,
      hover: Q | null = null,
      raf = 0;
    let S = game(),
      local: ReturnType<typeof officeLocalTime> | null = null;
    const P = (x: number, y: number, z = 0): V => [((x - y) * TW) / 2 + (LG.gh * TW) / 2, ((x + y) * TH) / 2 + WH - z];
    const shade = (hex: string, f: number) => {
      const n = parseInt(hex.slice(1), 16);
      const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(v * f))));
      return `rgb(${c})`;
    };
    const poly = (pts: V[], fill: string | CanvasGradient, stroke?: string) => {
      cx.beginPath();
      pts.forEach((p, i) => (i ? cx.lineTo(p[0], p[1]) : cx.moveTo(p[0], p[1])));
      cx.closePath();
      cx.fillStyle = fill;
      cx.fill();
      if (stroke) {
        cx.strokeStyle = stroke;
        cx.lineWidth = 1;
        cx.stroke();
      }
    };
    const box = (x: number, y: number, w: number, d: number, h: number, col: string, z = 0) => {
      poly([P(x, y + d, z), P(x + w, y + d, z), P(x + w, y + d, z + h), P(x, y + d, z + h)], shade(col, 0.8));
      poly([P(x + w, y, z), P(x + w, y + d, z), P(x + w, y + d, z + h), P(x + w, y, z + h)], shade(col, 0.64));
      poly([P(x, y, z + h), P(x + w, y, z + h), P(x + w, y + d, z + h), P(x, y + d, z + h)], col);
    };
    const rrect = (x: number, y: number, w: number, h: number, r: number) => {
      cx.beginPath();
      cx.moveTo(x + r, y);
      cx.arcTo(x + w, y, x + w, y + h, r);
      cx.arcTo(x + w, y + h, x, y + h, r);
      cx.arcTo(x, y + h, x, y, r);
      cx.arcTo(x, y, x + w, y, r);
      cx.closePath();
    };
    const steam = (x: number, y: number, z: number) => {
      const [sx, sy] = P(x, y, z);
      cx.strokeStyle = "rgba(255,255,255,.5)";
      cx.lineWidth = 1.5;
      for (let k = 0; k < 2; k++) {
        cx.beginPath();
        for (let t = 0; t < 14; t++) {
          const yy = sy - t * 1.4,
            xx = sx - 3 + k * 6 + Math.sin(t / 2 + frame / 10 + k) * 2;
          t ? cx.lineTo(xx, yy) : cx.moveTo(xx, yy);
        }
        cx.stroke();
      }
    };
    const drawPlant = (x: number, y: number) => {
      box(x, y, 0.5, 0.5, 11, "#c0703f");
      const [px, py] = P(x + 0.25, y + 0.25, 11);
      (
        [
          ["#3d9a5b", 0, -9, 8],
          ["#4caf6a", -6, -5, 6],
          ["#56c178", 6, -6, 6],
          ["#4caf6a", 0, -16, 6],
        ] as [string, number, number, number][]
      ).forEach(([c, dx, dy, r]) => {
        cx.fillStyle = c;
        cx.beginPath();
        cx.arc(px + dx, py + dy, r, 0, 7);
        cx.fill();
      });
    };
    const drawRack = (i: number) => {
      const x = 16.4 + i * 0.88,
        y = 7.4;
      box(x, y, 0.7, 0.7, 72, "#2a3245");
      for (let j = 0; j < 7; j++) {
        const [lx, ly] = P(x + 0.2, y + 0.7, 10 + j * 9);
        cx.fillStyle = (frame / 6 + i * 3 + j * 7) % 11 < 1 ? "#ff6b6b" : (frame / 4 + i + j) % 3 < 1.5 ? "#5ad49a" : "#1a2233";
        cx.fillRect(lx - 2, ly - 2, 4, 3);
      }
    };
    const shelfBooks = (x0: number, y0: number, w: number, rows: number, zs: number) => {
      for (let s = 0; s < rows; s++)
        for (let b = 0; b < Math.floor(w / 0.22); b++) {
          const [bx, by] = P(x0 + b * 0.22, y0, zs + s * 16);
          cx.fillStyle = ["#e05a5a", "#3b82c4", "#3aa66b", "#f2c94c", "#a98bff"][(b * 3 + s) % 5];
          cx.fillRect(bx - 1, by - 12, 4, 12);
        }
    };
    const has = (g: string) =>
      S.perks.some(
        (id) =>
          (
            ({
              drip: "coffee",
              nespresso: "coffee",
              marzocco: "coffee",
              plants: "plants",
              foosball: "games",
              ps2: "games",
              wii: "games",
              ps5: "games",
              library: "library",
              ac: "ac",
              booths: "booths",
            }) as Record<string, string>
          )[id] === g,
      );
    const coffeeLvl = () => (S.perks.includes("marzocco") ? 2 : has("coffee") ? 1 : 0);
    const toDesks = (a: number[][]) => a.map(([x, y]) => ({ x, y }));
    type Lay = {
      gw: number;
      gh: number;
      zones: { x: number; y: number; w: number; d: number; c: string; n: string; plank?: number }[];
      desks: Desk[];
      door: V;
      wins: [number, number, number][];
      wander: [number, number, number][];
      tenant?: { who: string; desks: number; whole: boolean; x: number; y: number };
      sign?: string;
      whiteboard?: boolean;
      deco?: () => void;
      wall?: () => void;
      props: (D: [number, () => void][]) => void;
    };
    const LAYOUTS: Record<string, Lay> = {
      home: {
        gw: 6,
        gh: 5,
        zones: [{ x: 0, y: 0, w: 6, d: 5, c: "#b8895b", n: "", plank: 1 }],
        desks: toDesks([[0.6, 1.1]]),
        door: [5.3, 4.6],
        wins: [
          [2.2, 4.4, 0],
          [1.4, 3.4, 1],
        ],
        wander: [[3.2, 4.4, 3.7]],
        deco() {
          const [rx, ry] = P(3.2, 3.3);
          cx.fillStyle = "rgba(255,255,255,.16)";
          cx.beginPath();
          cx.ellipse(rx, ry, 46, 22, 0, 0, 7);
          cx.fill();
        },
        props(D) {
          D.push([
            5.6 + 1.2,
            () => {
              box(4, 0.2, 1.9, 2.1, 10, "#6f7fc7");
              box(4, 0.2, 1.9, 0.55, 17, "#eceaff");
              box(4.15, 0.85, 1.6, 1.4, 13, "#8494dc");
            },
          ]);
          D.push([
            0.6 + 3.9,
            () => {
              box(0.08, 2.7, 0.45, 1.7, 54, "#8a6b4e");
              shelfBooks(0.55, 2.85, 1.5, 3, 8);
            },
          ]);
          if (has("plants")) D.push([5.2 + 4.2, () => drawPlant(5.2, 4.2)]);
          if (has("coffee"))
            D.push([
              2.6 + 0.6,
              () => {
                box(2.4, 0.15, 1.2, 0.6, 26, "#d9d0bf");
                box(3.1, 0.2, 0.35, 0.35, 14, "#30343f", 26);
                steam(3.27, 0.37, 40);
              },
            ]);
        },
      },
      cowork: {
        gw: 11,
        gh: 8,
        zones: [
          { x: 0, y: 0, w: 11, d: 8, c: "#6f8fa8", n: "THE HIVE · COWORKING" },
          { x: 8.5, y: 4, w: 2.5, d: 4, c: "#dcc6a0", n: "KITCHEN" },
        ],
        desks: toDesks([
          [1, 1.5],
          [3.7, 1.5],
          [6.4, 1.5],
          [1, 4.6],
          [3.7, 4.6],
          [6.4, 4.6],
        ]),
        door: [5, 7.8],
        wins: [
          [1.5, 4, 0],
          [6, 8.5, 0],
          [2, 5, 1],
        ],
        wander: [[8.9, 10.6, 6.4]],
        sign: "THE HIVE",
        props(D) {
          D.push([
            8.9 + 6.9 + 1.2,
            () => {
              box(8.9, 6.9, 1.9, 0.8, 26, "#8a6b4e");
              box(10, 7, 0.5, 0.45, 18, "#d0d4dc", 26);
              steam(10.25, 7.2, 44);
            },
          ]);
          D.push([10.4 + 0.6, () => drawPlant(10.4, 0.3)]);
          D.push([0.3 + 7.5, () => drawPlant(0.3, 7.3)]);
        },
      },
      office: {
        gw: 20,
        gh: 14,
        zones: [
          { x: 0, y: 0, w: 12, d: 8, c: "#b8895b", n: "DEV PIT", plank: 1 },
          { x: 12, y: 0, w: 8, d: 7, c: "#8f7ec6", n: "DESIGN STUDIO" },
          { x: 0, y: 8, w: 12, d: 6, c: "#5f87b7", n: "SALES & OPS" },
          { x: 12, y: 7, w: 4, d: 7, c: "#78a689", n: "MEETING" },
          { x: 16, y: 7, w: 4, d: 3, c: "#4d5669", n: "SERVERS" },
          { x: 16, y: 10, w: 4, d: 4, c: "#dcc6a0", n: "COFFEE" },
        ],
        desks: toDesks([
          [1, 1.5],
          [3.7, 1.5],
          [6.4, 1.5],
          [9.1, 1.5],
          [1, 4.6],
          [3.7, 4.6],
          [6.4, 4.6],
          [9.1, 4.6],
          [13, 1.5],
          [16.2, 1.5],
          [1, 9.6],
          [3.7, 9.6],
          [6.4, 9.6],
          [13, 4.3],
          [16.2, 4.3],
          [9.1, 9.6],
          [1, 12],
          [3.7, 12],
          [6.4, 12],
        ]),
        door: [10, 13.8],
        wins: [
          [1.5, 4, 0],
          [6, 8.5, 0],
          [2, 4.5, 1],
          [9, 11.5, 1],
        ],
        wander: [
          [16.8, 19.4, 13.75],
          [12.9, 15.1, 8.3],
          [12.9, 15.1, 12.4],
        ],
        sign: "COMPANY",
        whiteboard: true,
        deco() {
          const [rx, ry] = P(14, 10.5);
          cx.fillStyle = "rgba(255,255,255,.12)";
          cx.beginPath();
          cx.ellipse(rx, ry, 84, 40, 0, 0, 7);
          cx.fill();
        },
        wall() {
          if (has("ac")) {
            poly([P(0, 6, 62), P(0, 7.6, 62), P(0, 7.6, 74), P(0, 6, 74)], "#f4f6f8", "#9aa3b5");
          }
          if (has("plants")) {
            poly([P(9, 0, 8), P(11.6, 0, 8), P(11.6, 0, 72), P(9, 0, 72)], "#3f8f5a");
            for (let i = 0; i < 40; i++) {
              const [px, py] = P(9.1 + (fnv("g" + i) % 25) / 10, 0, 12 + (fnv("h" + i) % 58));
              cx.fillStyle = i % 3 ? "#56c178" : "#2f7a4a";
              cx.beginPath();
              cx.arc(px, py, 3, 0, 7);
              cx.fill();
            }
          }
        },
        props(D) {
          for (let i = 0; i < 4; i++) D.push([16.75 + i * 0.88 + 7.75, () => drawRack(i)]);
          D.push([12.8 + 9.2 + 2.5, () => box(12.8, 9.2, 2.4, 2.6, 15, "#efe2c6")]);
          [
            [12.35, 9.6],
            [12.35, 10.8],
            [15.35, 9.6],
            [15.35, 10.8],
            [13.3, 8.75],
            [14.5, 8.75],
            [13.3, 11.95],
            [14.5, 11.95],
          ].forEach(([x, y]) => D.push([x + y + 0.3, () => box(x, y, 0.45, 0.45, 9, "#3d4a66")]));
          D.push([
            16.3 + 12.6 + 1.5,
            () => {
              box(16.3, 12.6, 3.4, 0.9, 26, "#8a6b4e");
              const c = coffeeLvl();
              if (c) {
                const big = c >= 2;
                box(18.4, 12.7, big ? 0.9 : 0.6, 0.5, big ? 26 : 20, big ? "#c9ced8" : "#d0d4dc", 26);
                steam(18.75, 12.95, big ? 52 : 46);
              }
            },
          ]);
          if (has("games"))
            D.push([
              16.4 + 10.3 + 1,
              () => {
                box(16.4, 10.3, 1.8, 1, 12, S.perks.includes("foosball") ? "#2f7d55" : "#3a4fb0");
              },
            ]);
          if (has("library"))
            D.push([
              16.3 + 0.4,
              () => {
                box(16.3, 0.05, 2.6, 0.35, 58, "#8a6b4e");
                shelfBooks(16.35, 0.4, 2.5, 3, 8);
              },
            ]);
          if (has("booths"))
            D.push([
              13.1 + 5.6 + 0.6,
              () => {
                cx.globalAlpha = 0.55;
                box(13.1, 5.6, 1.2, 0.9, 40, "#9fd8e6");
                cx.globalAlpha = 1;
              },
            ]);
          if (has("plants"))
            [
              [11.2, 0.3],
              [19.3, 0.3],
              [0.3, 13.2],
              [15.4, 13.3],
              [19.3, 10.2],
            ].forEach(([x, y]) => D.push([x + y + 0.5, () => drawPlant(x, y)]));
        },
      },
    };
    const makeOfficeLayout = (off: OfficeRec): Lay => {
      const { gw, gh, cols, rows, desks, m2, ownDesks, tenant } = officeSceneShape(off);
      const positions: Desk[] = [];
      const rowH = 3,
        spanY = (rows - 1) * rowH,
        y0 = Math.max(1.8, (gh - 2.2 - spanY) / 2);
      let left = desks;
      for (let r = 0; r < rows; r++) {
        const n = Math.min(cols, left),
          rowW = (n - 1) * 2.7 + 1.6,
          x0 = Math.max(0.8, (gw - rowW) / 2),
          y = y0 + r * rowH;
        for (let c = 0; c < n; c++) positions.push({ x: x0 + c * 2.7, y });
        left -= n;
      }
      for (let i = ownDesks; i < positions.length; i++) positions[i].tenant = true;
      const tenantDesks = positions.filter((p) => p.tenant);
      const tenantSpot =
        tenant && tenantDesks.length
          ? {
              ...tenant,
              x: tenantDesks.reduce((a, d) => a + d.x, 0) / tenantDesks.length,
              y: tenantDesks.reduce((a, d) => a + d.y, 0) / tenantDesks.length,
            }
          : undefined;
      const cowork = off.kind === "cowork",
        floorColor = cowork ? "#6f8fa8" : "#b8895b",
        winBands = gw > 26 ? 4 : gw > 16 ? 3 : 2,
        wins: [number, number, number][] = [];
      for (let i = 0; i < winBands; i++) {
        const w = Math.min(3.4, Math.max(1.2, gw * 0.16)),
          step = gw / winBands,
          a = i * step + (step - w) / 2;
        wins.push([a, a + w, 0]);
      }
      if (gh > 10) wins.push([gh * 0.28, Math.min(gh * 0.55, gh * 0.28 + 2.8), 1]);
      return {
        gw,
        gh,
        zones: [
          {
            x: 0,
            y: 0,
            w: gw,
            d: gh,
            c: floorColor,
            n: `${m2} M² · ${desks} DESKS`,
            plank: cowork ? undefined : 1,
          },
        ],
        desks: positions,
        tenant: tenantSpot,
        door: [gw * 0.5, gh - 0.4],
        wins,
        wander: [
          [gw * 0.5 - 1.6, gw * 0.5 + 1.6, gh - 1.3],
          [gw * 0.35, gw * 0.65, 1.1],
        ],
        sign: cowork ? "COWORKING" : "COMPANY",
        whiteboard: false,
        wall() {
          if (has("ac")) {
            const ax = Math.max(0.8, Math.min(gw - 6, gw * 0.25));
            poly([P(ax, 0, 62), P(ax + 1.6, 0, 62), P(ax + 1.6, 0, 74), P(ax, 0, 74)], "#f4f6f8", "#9aa3b5");
          }
          if (has("plants") && gh >= 10) {
            poly([P(gw * 0.55, 0, 8), P(gw * 0.72, 0, 8), P(gw * 0.72, 0, 72), P(gw * 0.55, 0, 72)], "#3f8f5a");
          }
        },
        props(D) {
          const corner = 0.5;
          if (has("library"))
            D.push([
              corner + corner,
              () => {
                box(corner, 0.18, 2.2, 0.36, 56, "#8a6b4e");
                shelfBooks(corner + 0.05, 0.55, 2.1, 3, 8);
              },
            ]);
          if (has("games"))
            D.push([
              gw - 2.4 + corner + 0.5,
              () => {
                box(gw - 2.4, corner, 1.8, 0.95, 12, S.perks.includes("foosball") ? "#2f7d55" : "#3a4fb0");
              },
            ]);
          if (has("booths"))
            D.push([
              gw - 2 + gh - 2.4,
              () => {
                cx.globalAlpha = 0.55;
                box(gw - 1.9, gh - 2.4, 1.15, 0.9, 40, "#9fd8e6");
                cx.globalAlpha = 1;
              },
            ]);
          if (has("coffee"))
            D.push([
              gw - 2.2 + gh - 1,
              () => {
                box(gw - 2.5, gh - 1.2, 1.5, 0.6, 26, "#8a6b4e");
                const c = coffeeLvl();
                if (c) {
                  const big = c >= 2;
                  box(gw - 2.2, gh - 1.1, big ? 0.85 : 0.6, 0.45, big ? 26 : 20, big ? "#c9ced8" : "#d0d4dc", 26);
                  steam(gw - 1.85, gh - 0.85, big ? 52 : 46);
                }
              },
            ]);
          if (has("plants"))
            [
              [0.35, gh - 1.15],
              [gw - 0.95, 0.45],
              [gw - 0.95, gh - 1.2],
            ].forEach(([x, y]) => D.push([x + y + 0.5, () => drawPlant(x, y)]));
        },
      };
    };
    const generated = new Map<string, Lay>();
    const seat = (d: Desk): V => [d.x + 0.8, d.y + 1.15];
    let people: Q[] = [];
    const sync = (crew: Person[], layout: string, L: Lay) => {
      const own = L.desks.filter((d) => !d.tenant);
      if (!own.length) {
        people = [];
        return;
      }
      people = crew.map((p, i) => {
        const d = own[i % own.length],
          st = seat(d),
          old = people.find((q) => q.p.id === p.id);
        if (old) {
          old.p = p;
          old.d = d;
          if (old.lay !== layout) {
            old.x = st[0];
            old.y = st[1];
            old.lay = layout;
          }
          old.tx = st[0];
          old.ty = st[1];
          return old;
        }
        return {
          p,
          d,
          lay: layout,
          x: living ? st[0] : L.door[0],
          y: living ? st[1] : L.door[1],
          tx: st[0],
          ty: st[1],
          t: Math.floor(Math.random() * 400),
        };
      });
    };
    const crewAndLayout = (s: GameState): { crew: Person[]; L: Lay; key: string; off?: OfficeRec } => {
      if (officeId !== undefined) {
        const off = s.offices.find((o) => o.id === officeId);
        if (!off) return { crew: [], L: LAYOUTS.office, key: "office" };
        const key = `office:${off.kind}:${Math.round(off.m2)}:${off.desks}:${off.sublet?.who ?? ""}:${off.sublet?.desks ?? 0}:${off.sublet?.whole ? 1 : 0}`;
        let L = generated.get(key);
        if (!L) {
          L = makeOfficeLayout(off);
          generated.set(key, L);
        }
        const ownDesks = L.desks.filter((d) => !d.tenant).length;
        return {
          crew: s.people.filter((p) => (p.office ?? s.hq) === off.id && !isRemotePerson(s, p)).slice(0, ownDesks),
          L,
          key,
          off,
        };
      }
      if (home) return { crew: s.people.filter((p) => p.founder), L: LAYOUTS.home, key: "home" };
      const key = LAYOUTS[s.layout] ? s.layout : "office";
      return { crew: s.people, L: LAYOUTS[key], key };
    };
    const teamColor = (p: Person) => S.teams.find((t) => t.members.includes(p.id))?.color;
    const STARS = Array.from({ length: 40 }, (_, i) => [fnv("s" + i) % 960, fnv("t" + i) % 120, (fnv("u" + i) % 3) / 2 + 0.5]);
    const NPC = ["Coworker Ana", "Coworker Ben", "Coworker Chidi"];
    function drawPerson(q: Q, sx: number, sy: number, seated: boolean, front: boolean, walking: boolean, mood: string) {
      const L = looks(q.p.name),
        shirt = teamColor(q.p) || L.shirt,
        m = q.p.morale,
        busy = seated && !/Stuck|Burnout/.test(mood);
      const bob = busy ? Math.sin(frame / 5 + q.t) * 0.9 : 0,
        step = walking ? Math.sin(frame / 4 + q.t) : 0;
      cx.fillStyle = "rgba(0,0,0,.25)";
      cx.beginPath();
      cx.ellipse(sx, sy, 11, 4.5, 0, 0, 7);
      cx.fill();
      if (!seated) {
        cx.fillStyle = "#2d3446";
        rrect(sx - 6 + step * 2, sy - 13, 5, 13, 2);
        cx.fill();
        rrect(sx + 1 - step * 2, sy - 13, 5, 13, 2);
        cx.fill();
      }
      const by = sy - (seated ? 26 : 27) + bob;
      cx.fillStyle = shirt;
      rrect(sx - 9, by, 18, 15, 7);
      cx.fill();
      cx.fillStyle = shade(shirt.length === 7 ? shirt : "#4a5568", 0.8);
      rrect(sx - 11 + (walking ? step * 2 : 0), by + 3, 5, 10, 2.5);
      cx.fill();
      rrect(sx + 6 - (walking ? step * 2 : 0), by + 3, 5, 10, 2.5);
      cx.fill();
      const hy = by - 7;
      cx.fillStyle = L.skin;
      cx.beginPath();
      cx.arc(sx, hy, 9, 0, 7);
      cx.fill();
      cx.fillStyle = L.hair;
      if (front) {
        if (L.beard) {
          cx.beginPath();
          cx.moveTo(sx - 8.5, hy + 2.5);
          cx.quadraticCurveTo(sx - 6, hy + 11, sx, hy + 11);
          cx.quadraticCurveTo(sx + 6, hy + 11, sx + 8.5, hy + 2.5);
          cx.quadraticCurveTo(sx + 5, hy + 7.5, sx, hy + 7.5);
          cx.quadraticCurveTo(sx - 5, hy + 7.5, sx - 8.5, hy + 2.5);
          cx.closePath();
          cx.fill();
        }
        if (L.style !== 4) {
          if (L.style === 3) {
            (
              [
                [-6, -5],
                [-2, -8],
                [3, -8],
                [7, -4],
              ] as const
            ).forEach(([dx, dy]) => {
              cx.beginPath();
              cx.arc(sx + dx, hy + dy, 3.5, 0, 7);
              cx.fill();
            });
          } else {
            cx.beginPath();
            cx.arc(sx, hy - 1, 9.4, Math.PI * 1.02, Math.PI * 1.98);
            cx.fill();
          }
          if (L.style === 1) {
            rrect(sx - 10, hy - 3, 4, 11, 2);
            cx.fill();
            rrect(sx + 6, hy - 3, 4, 11, 2);
            cx.fill();
          }
          if (L.style === 2) {
            cx.beginPath();
            cx.arc(sx, hy - 11, 3.5, 0, 7);
            cx.fill();
          }
          if (L.style === 5) {
            for (let k = 0; k < 5; k++) {
              const dx = -7 + k * 3.5;
              cx.beginPath();
              cx.moveTo(sx + dx, hy - 5);
              cx.lineTo(sx + dx + 1.8, hy - 11 - (k % 2));
              cx.lineTo(sx + dx + 3.2, hy - 5);
              cx.closePath();
              cx.fill();
            }
          }
        }
        cx.fillStyle = "#1b1b24";
        cx.beginPath();
        cx.ellipse(sx - 3.2, hy + 0.5, 1.2, m < 45 ? 0.9 : 1.5, 0, 0, 7);
        cx.ellipse(sx + 3.2, hy + 0.5, 1.2, m < 45 ? 0.9 : 1.5, 0, 0, 7);
        cx.fill();
        cx.strokeStyle = "#1b1b24";
        cx.lineWidth = 1.2;
        cx.lineCap = "round";
        cx.beginPath();
        if (m >= 68) cx.arc(sx, hy + 3, 2.6, 0.2 * Math.PI, 0.8 * Math.PI);
        else if (m >= 45) {
          cx.moveTo(sx - 2, hy + 4.5);
          cx.lineTo(sx + 2, hy + 4.5);
        } else cx.arc(sx, hy + 6.5, 2.6, 1.2 * Math.PI, 1.8 * Math.PI);
        cx.stroke();
        if (L.glasses) {
          cx.beginPath();
          cx.lineWidth = 1;
          cx.arc(sx - 3.2, hy + 0.5, 3.1, 0, 7);
          cx.arc(sx + 3.2, hy + 0.5, 3.1, 0, 7);
          cx.moveTo(sx - 0.1, hy + 0.5);
          cx.lineTo(sx + 0.1, hy + 0.5);
          cx.stroke();
        }
      } else if (L.style !== 4) {
        cx.beginPath();
        cx.arc(sx, hy - 0.5, 9.3, 0, 7);
        cx.fill();
      }
      if (seated) {
        const ergo = gearById(q.p.gear.chair).ergo ?? 0;
        if (ergo >= 2) {
          cx.fillStyle = "#22283a";
          rrect(sx - 11, sy - 25, 22, 17, 5);
          cx.fill();
          cx.fillStyle = "#2f3650";
          rrect(sx - 7, sy - 30, 14, 6, 3);
          cx.fill();
        } else {
          cx.fillStyle = ergo ? "#3a4258" : "#9a7650";
          rrect(sx - 10, sy - 18, 20, 10, 3);
          cx.fill();
        }
        cx.fillStyle = "#1d2333";
        cx.fillRect(sx - 1.5, sy - 8, 3, 7);
      }
      const e = EMOTE[mood];
      if (e) {
        const bx = sx + 12,
          byy = hy - 15 + Math.sin(frame / 15 + q.t) * 1.5,
          c = stateColor(mood);
        cx.fillStyle = "#fff";
        cx.beginPath();
        cx.arc(bx, byy, 8, 0, 7);
        cx.fill();
        cx.beginPath();
        cx.moveTo(bx - 6, byy + 4);
        cx.lineTo(bx - 10, byy + 10);
        cx.lineTo(bx - 2, byy + 6);
        cx.fill();
        cx.fillStyle = c;
        cx.font = "700 11px Chakra Petch, sans-serif";
        cx.textAlign = "center";
        cx.textBaseline = "middle";
        cx.fillText(e, bx, byy + 0.5);
        cx.textBaseline = "alphabetic";
        cx.textAlign = "left";
      }
      q.hx = sx;
      q.hy = hy;
    }
    const screen = (mx: number, my: number, w: number, h: number, c: string, lit: boolean) => {
      cx.save();
      if (lit) {
        cx.shadowColor = c;
        cx.shadowBlur = 12;
      }
      cx.fillStyle = c;
      cx.globalAlpha = lit ? 0.92 : 1;
      rrect(mx - w / 2, my - h, w, h, 2);
      cx.fill();
      cx.restore();
    };
    function drawDesk(d: Desk, i: number, occ: { q?: Q; npc?: boolean; mood: string } | null) {
      if (d.tenant) {
        box(d.x, d.y, 1.6, 0.8, 19, "#6f89a8");
        const [mx, my] = P(d.x + 0.8, d.y + 0.28, 19);
        cx.fillStyle = "#2a3448";
        rrect(mx - 10, my - 8, 20, 7, 1.5);
        cx.fill();
        cx.fillStyle = "#d9e2ef";
        rrect(mx - 10, my - 8, 20, 2.5, 1);
        cx.fill();
        const [kx, ky] = P(d.x + 0.8, d.y + 0.62, 19);
        cx.fillStyle = "#e9e4da";
        cx.beginPath();
        cx.ellipse(kx, ky, 8, 2.6, 0, 0, 7);
        cx.fill();
        return;
      }
      const owner = people.find((q) => q.d === d)?.p;
      const stand = owner && gearById(owner.gear.desk).stand;
      box(d.x, d.y, 1.6, 0.8, stand ? 22 : 19, owner && owner.gear.desk === "kitchen" ? "#a0784c" : "#c99c68");
      const [mx, my] = P(d.x + 0.8, d.y + 0.28, stand ? 22 : 19),
        tier = owner ? tierOf(owner) : 2,
        c = occ ? (occ.npc ? "#7f9cc0" : stateColor(occ.mood)) : "#24304a",
        lit = !!occ;
      const white = owner && gearById(owner.gear.pc).brand === "Apple";
      if (tier === 0) {
        cx.fillStyle = white ? "#d7dbe2" : "#3a3f4c";
        rrect(mx - 11, my - 3, 22, 4, 1.5);
        cx.fill();
        cx.fillStyle = white ? "#c3c8d1" : "#2a2f3a";
        rrect(mx - 10, my - 17, 20, 14, 2);
        cx.fill();
        screen(mx, my - 4, 16, 11, c, lit);
      } else if (tier === 1) {
        cx.fillStyle = "#d8cfb6";
        rrect(mx - 14, my - 27, 28, 24, 3);
        cx.fill();
        cx.fillStyle = "#c4bba2";
        cx.fillRect(mx - 5, my - 4, 10, 4);
        screen(mx, my - 7, 20, 16, c, lit);
      } else if (tier === 2) {
        cx.fillStyle = white ? "#c9ced8" : "#1b2133";
        cx.fillRect(mx - 2, my - 6, 4, 6);
        rrect(mx - 15, my - 26, 30, 20, 3);
        cx.fill();
        screen(mx, my - 8, 26, 16, c, lit);
      } else if (tier === 3) {
        cx.fillStyle = "#1b2133";
        [-14, 14].forEach((o) => {
          cx.fillRect(mx + o - 2, my - 6, 4, 6);
          rrect(mx + o - 13, my - 25, 26, 19, 3);
          cx.fill();
        });
        screen(mx - 14, my - 8, 22, 15, c, lit);
        screen(mx + 14, my - 8, 22, 15, c, lit);
      } else {
        cx.fillStyle = "#1b2133";
        cx.fillRect(mx - 2, my - 6, 4, 6);
        rrect(mx - 24, my - 30, 48, 24, 3);
        cx.fill();
        screen(mx, my - 8, 44, 20, c, lit);
      }
      if (occ && !occ.npc && occ.mood !== "Stuck" && tier >= 1) {
        cx.fillStyle = "rgba(10,15,27,.6)";
        for (let k = 0; k < 3; k++)
          cx.fillRect(mx - 9, my - (tier === 1 ? 20 : 21) + k * 4, 5 + ((i * 7 + k * 5 + (frame >> 3)) % 12), 1.6);
      }
      const [kx, ky] = P(d.x + 0.8, d.y + 0.62, stand ? 22 : 19);
      cx.fillStyle = "#e9e4da";
      cx.beginPath();
      cx.ellipse(kx, ky, 8, 2.6, 0, 0, 7);
      cx.fill();
    }
    const hour = () => (local ? local.hour : clockHour());
    const skyCols = () => {
      const h = hour();
      return h < 6 || h >= 21
        ? ["#0a1330", "#1c2a52"]
        : h < 8
          ? ["#3a5a9a", "#f2a65a"]
          : h < 17
            ? ["#4f86cf", "#bfe0ff"]
            : h < 19
              ? ["#3a5a9a", "#f2a65a"]
              : ["#1c2a5a", "#7a4f7a"];
    };
    const darkness = () => {
      const h = hour();
      return h < 6 || h >= 21 ? 0.42 : h < 8 ? (0.42 * (8 - h)) / 2 : h >= 18 ? 0.42 * Math.min(1, (h - 18) / 3) : 0;
    };
    const win = (a: number, b: number, wallX: number) => {
      const q = wallX ? [P(0, a, 26), P(0, b, 26), P(0, b, 68), P(0, a, 68)] : [P(a, 0, 26), P(b, 0, 26), P(b, 0, 68), P(a, 0, 68)];
      const sg = cx.createLinearGradient(0, q[3][1], 0, q[0][1]),
        sky = skyCols();
      sg.addColorStop(0, sky[0]);
      sg.addColorStop(1, sky[1]);
      poly(q, sg, "#8c7b66");
      cx.strokeStyle = "#8c7b66";
      cx.lineWidth = 2;
      const m1 = wallX ? P(0, (a + b) / 2, 26) : P((a + b) / 2, 0, 26),
        m2 = wallX ? P(0, (a + b) / 2, 68) : P((a + b) / 2, 0, 68);
      cx.beginPath();
      cx.moveTo(...m1);
      cx.lineTo(...m2);
      cx.stroke();
    };
    function draw() {
      frame++;
      S = game();
      const { crew, L, key, off } = crewAndLayout(S);
      const layout = key;
      LG = L;
      if (people.length !== crew.length || people.some((q, i) => q.p.id !== crew[i]?.id) || people[0]?.lay !== layout)
        sync(crew, layout, L);
      else people.forEach((q, i) => (q.p = crew[i]));
      const city = officeId !== undefined ? off?.city : home ? homeCityOf(S) : undefined;
      local = living && city ? officeLocalTime(S, city, clockHour()) : null;
      cx.setTransform(DPR, 0, 0, DPR, 0, 0);
      const day = document.documentElement.dataset.theme === "light"; // [M136] day mode: a pale backdrop, no stars
      const g = cx.createLinearGradient(0, 0, 0, 540);
      g.addColorStop(0, day ? "#e8edf5" : "#0b1224");
      g.addColorStop(1, day ? "#d5dde9" : "#141c33");
      cx.fillStyle = g;
      cx.fillRect(0, 0, 960, 540);
      if (!day)
        STARS.forEach(([x, y, r], i) => {
          cx.fillStyle = `rgba(255,255,255,${0.3 + 0.3 * Math.sin(frame / 40 + i)})`;
          cx.fillRect(x, y, r, r);
        });
      const n = L.gw + L.gh,
        wW = (n * TW) / 2,
        wH = (n * TH) / 2 + WH + 12,
        k = Math.min(1.7, 920 / wW, 520 / wH);
      VIEW = { k, tx: (960 - wW * k) / 2, ty: (540 - wH * k) / 2 + 8 };
      cx.setTransform(DPR * k, 0, 0, DPR * k, DPR * VIEW.tx, DPR * VIEW.ty);
      poly([P(0, 0, 0), P(0, L.gh, 0), P(0, L.gh, WH), P(0, 0, WH)], "#e6dccb");
      poly([P(0, 0, 0), P(L.gw, 0, 0), P(L.gw, 0, WH), P(0, 0, WH)], "#d6cab5");
      poly([P(0, 0, WH), P(L.gw, 0, WH), P(L.gw, 0, WH + 6), P(0, 0, WH + 6)], "#8c7b66");
      poly([P(0, 0, WH), P(0, L.gh, WH), P(0, L.gh, WH + 6), P(0, 0, WH + 6)], "#9c8a73");
      L.wins.forEach(([a, b, w]) => win(a, b, w));
      if (L.whiteboard) poly([P(12.6, 0, 28), P(15.6, 0, 28), P(15.6, 0, 66), P(12.6, 0, 66)], "#fbfbf8", "#9aa3b5");
      if (L.sign) {
        cx.save();
        const lp = P(L.gw * 0.3, 0, 40);
        cx.translate(lp[0], lp[1]);
        cx.transform(1, 0.5, 0, 1, 0, 0);
        cx.fillStyle = "#8c7b66";
        cx.font = "700 15px Chakra Petch, sans-serif";
        const signRaw = L.sign === "COMPANY" ? (living && off ? cityById(off.city).l : (S.company?.name ?? "")) : L.sign;
        cx.fillText((signRaw.length > 22 ? `${signRaw.slice(0, 21)}…` : signRaw).toUpperCase(), 0, 0);
        cx.restore();
      }
      L.wall?.();
      L.zones.forEach((z) => {
        poly([P(z.x, z.y), P(z.x + z.w, z.y), P(z.x + z.w, z.y + z.d), P(z.x, z.y + z.d)], z.c, shade(z.c, 0.75));
        cx.strokeStyle = shade(z.c, z.plank ? 0.88 : 0.93);
        cx.lineWidth = 1;
        cx.beginPath();
        if (z.plank)
          for (let k2 = 1; k2 < z.d * 2; k2++) {
            const a = P(z.x, z.y + k2 / 2),
              b = P(z.x + z.w, z.y + k2 / 2);
            cx.moveTo(...a);
            cx.lineTo(...b);
          }
        else
          for (let k2 = 1; k2 < z.w; k2++) {
            const a = P(z.x + k2, z.y),
              b = P(z.x + k2, z.y + z.d);
            cx.moveTo(...a);
            cx.lineTo(...b);
          }
        cx.stroke();
        if (z.n) {
          const [lx, ly] = P(z.x + z.w * 0.5, z.y + z.d - 0.3);
          cx.fillStyle = "rgba(255,255,255,.6)";
          cx.font = "700 10px JetBrains Mono, monospace";
          cx.textAlign = "center";
          cx.fillText(z.n, lx, ly);
          cx.textAlign = "left";
        }
      });
      L.deco?.();
      const working = living ? (home ? (local ? local.working : true) : !!local?.working) : S.layout === "home" || inWorkHours(S);
      const D: [number, () => void][] = [];
      const here = (q: Q) => (living ? livingStatus(S, q.p, working).atDesk : !(q.p.sick > 0) && !onVacation(S, q.p) && working);
      const npcs = !living && layout === "cowork" && working ? NPC.slice(0, Math.max(0, Math.min(3, L.desks.length - crew.length))) : [];
      L.desks.forEach((d, i) =>
        D.push([
          d.x + d.y + 1.2,
          () => {
            const q = people.find((x) => here(x) && x.d === d && Math.hypot(x.x - seat(d)[0], x.y - seat(d)[1]) < 0.3);
            const ni = i - crew.length;
            drawDesk(d, i, q ? { q, mood: moodOf(S, q.p) } : ni >= 0 && ni < npcs.length ? { npc: true, mood: "" } : null);
          },
        ]),
      );
      L.props(D);
      npcs.forEach((nm, i) => {
        const d = L.desks[crew.length + i];
        if (!d) return;
        const st = seat(d);
        D.push([
          st[0] + st[1],
          () => {
            const [sx, sy] = P(st[0], st[1]);
            const proto = crew[0] ?? S.people[0];
            drawPerson(
              {
                p: { ...proto, name: nm, founder: false, morale: 72, gear: proto.gear },
                d,
                lay: "",
                x: 0,
                y: 0,
                tx: 0,
                ty: 0,
                t: i * 50,
              },
              sx,
              sy,
              true,
              false,
              false,
              "",
            );
          },
        ]);
      });
      for (const q of people) {
        if (!here(q)) {
          q.x = seat(q.d)[0];
          q.y = seat(q.d)[1];
          continue;
        }
        if (layout === "home" && !working) {
          q.tx = 3.4;
          q.ty = 3.6;
        } else if (layout === "home" && q.tx === 3.4) {
          q.tx = seat(q.d)[0];
          q.ty = seat(q.d)[1];
        }
        q.t++;
        if (q.t % 480 === 0) {
          const st = seat(q.d);
          if (Math.random() < 0.27 && L.wander.length) {
            const w = L.wander[Math.floor(Math.random() * L.wander.length)];
            q.tx = w[0] + Math.random() * (w[1] - w[0]);
            q.ty = w[2];
          } else {
            q.tx = st[0];
            q.ty = st[1];
          }
        }
        const dx = q.tx - q.x,
          dy = q.ty - q.y,
          dist = Math.hypot(dx, dy),
          sp = 0.035;
        if (dist > sp) {
          q.x += (dx / dist) * sp;
          q.y += (dy / dist) * sp;
        } else {
          q.x = q.tx;
          q.y = q.ty;
        }
        const walking = dist > sp,
          st = seat(q.d),
          seated = !walking && Math.hypot(q.x - st[0], q.y - st[1]) < 0.05;
        q.front = walking ? dx + dy > 0 : !seated;
        const mood = moodOf(S, q.p);
        D.push([
          q.x + q.y,
          () => {
            const [sx, sy] = P(q.x, q.y);
            drawPerson(q, sx, sy, seated, !!q.front, walking, mood);
          },
        ]);
      }
      D.sort((a, b) => a[0] - b[0]).forEach((d) => d[1]());
      const dk = darkness();
      if (dk > 0) {
        cx.save();
        cx.setTransform(DPR, 0, 0, DPR, 0, 0);
        cx.fillStyle = `rgba(8,12,34,${dk})`;
        cx.fillRect(0, 0, 960, 540);
        cx.restore();
      }
      if (!working) {
        cx.save();
        cx.setTransform(DPR, 0, 0, DPR, 0, 0);
        cx.fillStyle = "rgba(230,233,242,.85)";
        cx.font = "600 14px IBM Plex Sans, sans-serif";
        cx.textAlign = "center";
        const [a] = local?.hours ?? workWindow(S.sched.hours);
        const isWorkday = local ? local.workday : workday(S);
        const wd = local ? local.weekday : dow(S);
        cx.fillText(
          isWorkday
            ? hour() < a
              ? tr("Nobody in yet · work starts at {{h}}:00", { h: a })
              : tr("Everyone has gone home.")
            : tr("{{day}}: the office is closed.", { day: WD[wd] }),
          480,
          520,
        );
        cx.restore();
      }
      if (L.tenant) {
        const [wx, wy] = P(L.tenant.x + 0.8, L.tenant.y + 0.4, 34);
        const label = L.tenant.whole
          ? tr("Let to {{who}} · {{desks}} desks", { who: L.tenant.who, desks: L.tenant.desks })
          : tr("{{desks}} desks sublet to {{who}}", { desks: L.tenant.desks, who: L.tenant.who });
        cx.save();
        cx.setTransform(DPR, 0, 0, DPR, 0, 0);
        cx.font = "700 13px IBM Plex Sans, sans-serif";
        const w = cx.measureText(label).width + 20,
          bx = Math.max(w / 2 + 10, Math.min(950 - w / 2, wx * VIEW.k + VIEW.tx)),
          by = Math.max(22, Math.min(518, wy * VIEW.k + VIEW.ty));
        cx.fillStyle = "rgba(13,18,32,.92)";
        rrect(bx - w / 2, by - 12, w, 24, 12);
        cx.fill();
        cx.strokeStyle = "#8fb8d8";
        cx.lineWidth = 1;
        cx.stroke();
        cx.fillStyle = "#e6e9f2";
        cx.textAlign = "center";
        cx.textBaseline = "middle";
        cx.fillText(label, bx, by + 0.5);
        cx.textAlign = "left";
        cx.textBaseline = "alphabetic";
        cx.restore();
      }
      if (hover && people.includes(hover) && hover.hx != null) {
        const q = hover,
          label = `${q.p.founder ? tr("You") : q.p.name} · ${titleOf(q.p)}${moodOf(S, q.p) ? " · " + tr(moodOf(S, q.p)) : ""}`;
        cx.font = "600 12px IBM Plex Sans, sans-serif";
        const w = cx.measureText(label).width + 16;
        cx.fillStyle = "rgba(13,18,32,.92)";
        rrect(q.hx! - w / 2, q.hy! - 46, w, 22, 11);
        cx.fill();
        cx.strokeStyle = stateColor(moodOf(S, q.p));
        cx.lineWidth = 1;
        cx.stroke();
        cx.fillStyle = "#e6e9f2";
        cx.textAlign = "center";
        cx.fillText(label, q.hx!, q.hy! - 31);
        cx.textAlign = "left";
      }
    }
    const mm = (e: MouseEvent) => {
      const r = cv.getBoundingClientRect(),
        x = (((e.clientX - r.left) * 960) / r.width - VIEW.tx) / VIEW.k,
        y = (((e.clientY - r.top) * 540) / r.height - VIEW.ty) / VIEW.k;
      hover = people.find((q) => q.hx != null && Math.hypot(q.hx - x, q.hy! + 4 - y) < 16 / VIEW.k + 4) || null;
      cv.style.cursor = hover ? "pointer" : "default";
    };
    const ml = () => (hover = null);
    const cl = () => {
      if (hover) onPerson?.(hover.p.id);
    };
    cv.addEventListener("mousemove", mm);
    cv.addEventListener("mouseleave", ml);
    cv.addEventListener("click", cl);
    const loop = () => {
      try {
        draw();
      } catch (e) {
        cv.dataset.err = String((e as Error).stack ?? e);
      }
      if (!paused) raf = requestAnimationFrame(loop);
    };
    loop();
    return () => {
      cancelAnimationFrame(raf);
      cv.removeEventListener("mousemove", mm);
      cv.removeEventListener("mouseleave", ml);
      cv.removeEventListener("click", cl);
    };
  }, [onPerson, officeId, home, paused]);
  return (
    <div className="office">
      <canvas
        ref={ref}
        aria-label={
          label ??
          tr(
            "Isometric view of your workplace: people at their desks with their equipment. Screens glow green in flow, amber when stuck, red when burning out. Hover a person to see who it is.",
          )
        }
      />
      <div className="legend2">
        <span>
          <i style={{ background: "#5ad49a" }} />
          {tr("in flow")}
        </span>
        <span>
          <i style={{ background: "#ffb547" }} />
          {tr("stuck or waiting")}
        </span>
        <span>
          <i style={{ background: "#ff6b6b" }} />
          {tr("burning out or leaving")}
        </span>
      </div>
    </div>
  );
}
