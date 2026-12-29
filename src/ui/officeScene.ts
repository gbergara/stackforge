// [#32] The office scene, drawn with PixiJS from sprites modelled and rendered in Blender (art/). It reads the live game
// and never changes it. Lighting: the room is multiplied by a light map (ambient colour by hour plus a pool of light per
// lamp and lit screen), then screens and lamps glow on top.
import { Container, Graphics, Matrix, Rectangle, RenderTexture, Sprite, Texture, TilingSprite, WebGLRenderer } from "pixi.js";
import type { Office as OfficeRec, Person } from "../engine";
import { gearById } from "../engine/data/gear";
import { fnv } from "../engine/rng";
import atlas from "./art/office.json";
import atlasUrl from "./art/office.webp";
import { looks } from "./face";
import { layoutOf, seatOf, walk, WIN, type Desk, type Lay, type V } from "./officeLayout";

const TX = 26,
  TY = 13,
  TZ = 31.84, // pixels per tile of height in a 30° dimetric view
  WALL = 2.55;
const P = (x: number, y: number, z = 0): V => [(x - y) * TX, (x + y) * TY - z * TZ];

/** what the scene needs to know about someone right now */
export interface Actor {
  p: Person;
  here: boolean;
  mood: string;
  shirt?: string;
}
export interface SceneInput {
  perks: string[];
  office?: OfficeRec;
  sign: string;
  crew: Actor[];
  hour: number;
  working: boolean;
  /** decides the decor */
  year: number;
  /** the interface theme, for the backdrop behind the room */
  light: boolean;
  /** no motion: people stay put and nothing flickers */
  still: boolean;
}
export const MOOD: Record<string, [string, string]> = {
  Flow: ["", "#5ad49a"],
  Stuck: ["?", "#ffb547"],
  "Burnout risk": ["!", "#ff6b6b"],
  "Interviewing elsewhere": ["✉", "#ff6b6b"],
  "Wants promotion": ["↑", "#ffb547"],
  Onboarding: ["✦", "#5fd3e6"],
};
const num = (c: string) => Number.parseInt(c.slice(1), 16);
const PANTS = [0x2f3b52, 0x4a4038, 0x5a6b7c, 0x3b3f3a, 0x7a6a55];

// ---------- textures ----------
const cached = new Map<string, HTMLCanvasElement>();
function paint(key: string, w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  let cv = cached.get(key);
  if (!cv) {
    cv = document.createElement("canvas");
    cv.width = w;
    cv.height = h;
    draw(cv.getContext("2d")!);
    cached.set(key, cv);
  }
  return cv;
}
const rnd = (k: string) => (fnv(k) % 1000) / 1000;
/** Seamless floor tiles, 2 × 2 floor units each, seen from straight above (the scene skews them). */
const FLOORS: Record<string, (c: CanvasRenderingContext2D) => void> = {
  wood(c) {
    for (let r = 0; r < 8; r++) {
      const off = Math.floor(rnd("o" + r) * 256);
      for (let k = -1; k < 2; k++) {
        const l = 256,
          x = off + k * l,
          t = rnd(`t${r}`) * 0.6 + rnd(`u${r}`) * 0.4;
        c.fillStyle = `hsl(${29 + t * 5} ${44 + t * 8}% ${55 + t * 9}%)`;
        c.fillRect(x, r * 32, l, 32);
        for (let g = 0; g < 9; g++) {
          c.fillStyle = `rgba(92,52,22,${0.03 + rnd(`g${r}${g}`) * 0.07})`;
          c.fillRect(x, r * 32 + 2 + rnd(`y${r}${g}`) * 28, l, 1 + rnd(`h${r}${g}`) * 1.5);
        }
        c.fillStyle = "rgba(70,38,16,.45)";
        c.fillRect(x, r * 32, 1.6, 32);
      }
      c.fillStyle = "rgba(70,38,16,.4)";
      c.fillRect(0, r * 32, 256, 1.6);
      c.fillStyle = "rgba(255,235,205,.16)";
      c.fillRect(0, r * 32 + 1.6, 256, 1.4);
    }
  },
  carpet(c) {
    c.fillStyle = "#dfe3e6";
    c.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2600; i++) {
      c.fillStyle = i % 2 ? "rgba(20,30,45,.07)" : "rgba(255,255,255,.22)";
      c.fillRect(rnd("a" + i) * 256, rnd("b" + i) * 256, 2, 2);
    }
    c.strokeStyle = "rgba(20,30,45,.12)";
    c.strokeRect(0.5, 0.5, 128, 128);
    c.strokeRect(128.5, 128.5, 128, 128);
    c.strokeRect(0.5, 128.5, 128, 128);
    c.strokeRect(128.5, 0.5, 128, 128);
  },
  concrete(c) {
    c.fillStyle = "#c9cac6";
    c.fillRect(0, 0, 256, 256);
    // soft blotches, drawn on both sides of each edge so the tile repeats without seams
    for (let i = 0; i < 26; i++) {
      const x = rnd("cx" + i) * 256,
        y = rnd("cy" + i) * 256,
        r = 18 + rnd("cr" + i) * 40;
      for (const dx of [-256, 0, 256])
        for (const dy of [-256, 0, 256]) {
          const g = c.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
          g.addColorStop(0, i % 2 ? "rgba(255,255,255,.08)" : "rgba(70,76,80,.04)");
          g.addColorStop(1, i % 2 ? "rgba(255,255,255,0)" : "rgba(70,76,80,0)");
          c.fillStyle = g;
          c.fillRect(0, 0, 256, 256);
        }
    }
    c.strokeStyle = "rgba(60,66,70,.28)";
    c.lineWidth = 2;
    c.strokeRect(0, 0, 256, 256);
  },
  tile(c) {
    for (let y = 0; y < 4; y++)
      for (let x = 0; x < 4; x++) {
        c.fillStyle = (x + y) % 2 ? "#e9e2d2" : "#b9cfcb";
        c.fillRect(x * 64, y * 64, 64, 64);
        c.strokeStyle = "rgba(60,70,70,.22)";
        c.lineWidth = 2;
        c.strokeRect(x * 64, y * 64, 64, 64);
      }
  },
};
/** a hex colour, darkened (k < 1) */
const shade = (hex: string, k: number) => `rgb(${[1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * k)).join()})`;
function wallCanvas(side: "x" | "y", look: Lay["look"]) {
  const k = side === "x" ? 0.88 : 1; // the back wall faces away from the light
  return paint(`wall${side}${look.wall}${look.dado}`, 64, 256, (c) => {
    const g = c.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, shade(look.wall, k));
    g.addColorStop(1, shade(look.wall, k * 0.93));
    c.fillStyle = g;
    c.fillRect(0, 0, 64, 256);
    // painted lower half with a rail, and a skirting board
    c.fillStyle = shade(look.dado, k);
    c.fillRect(0, 184, 64, 72);
    c.fillStyle = shade(look.rail, k);
    c.fillRect(0, 180, 64, 5);
    c.fillStyle = shade(look.rail, k * 0.95);
    c.fillRect(0, 243, 64, 13);
  });
}
const SKY = (h: number) =>
  h < 5.5 || h >= 21
    ? ["#0b1636", "#23386a"]
    : h < 7.5
      ? ["#44659f", "#f4b27a"]
      : h < 17.5
        ? ["#5b9bdc", "#cfe9fb"]
        : h < 19.5
          ? ["#4c5f9e", "#f59a62"]
          : ["#1f2c5c", "#8a5a86"];
/** The view from a window: sky for the hour and a skyline whose windows light up after dark. */
function skyCanvas(h: number, seed: number) {
  const s = SKY(h),
    night = h < 6.5 || h >= 19;
  return paint(`sky${s[0]}${night}${seed % 4}`, 128, 96, (c) => {
    const g = c.createLinearGradient(0, 0, 0, 96);
    g.addColorStop(0, s[0]);
    g.addColorStop(1, s[1]);
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 96);
    if (night && s[0] === "#0b1636")
      for (let i = 0; i < 14; i++) {
        c.fillStyle = `rgba(255,255,255,${0.3 + rnd(`st${seed}${i}`) * 0.6})`;
        c.fillRect(rnd(`sx${seed}${i}`) * 128, rnd(`sy${seed}${i}`) * 50, 1.4, 1.4);
      }
    else if (!night) {
      c.fillStyle = "rgba(255,255,255,.75)";
      const cx = 20 + (seed % 4) * 24;
      for (const [dx, dy, r] of [
        [0, 0, 8],
        [10, -4, 10],
        [21, 0, 8],
      ]) {
        c.beginPath();
        c.arc(cx + dx, 26 + dy, r, 0, 7);
        c.fill();
      }
    }
    for (let x = 0, i = 0; x < 128; i++) {
      const w = 12 + rnd(`w${seed}${i}`) * 14,
        t = 18 + rnd(`h${seed}${i}`) * 34;
      c.fillStyle = night ? "#121c3a" : i % 2 ? "#8fb0c9" : "#a4c1d4";
      c.fillRect(x, 96 - t, w, t);
      for (let wy = 96 - t + 4; wy < 92; wy += 6)
        for (let wx = x + 3; wx < x + w - 3; wx += 5) {
          const on = rnd(`l${seed}${i}${wx}${wy}`) < 0.4;
          c.fillStyle = night ? (on ? "#ffd27a" : "#1c294e") : "rgba(255,255,255,.35)";
          c.fillRect(wx, wy, 2.4, 3);
        }
      x += w;
    }
  });
}
const backCanvas = (light: boolean) =>
  paint(`back${light}`, 256, 256, (c) => {
    const g = c.createRadialGradient(128, 118, 10, 128, 118, 180);
    for (const [o, col] of light
      ? ([
          [0, "#e9f2f0"],
          [1, "#aac5c2"],
        ] as const)
      : ([
          [0, "#26545c"],
          [1, "#0b1c21"],
        ] as const))
      g.addColorStop(o, col);
    c.fillStyle = g;
    c.fillRect(0, 0, 256, 256);
  });
const glowCanvas = () =>
  paint("glow", 128, 128, (c) => {
    const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    for (const [o, a] of [
      [0, 1],
      [0.25, 0.62],
      [0.5, 0.26],
      [0.75, 0.07],
      [1, 0],
    ])
      g.addColorStop(o, `rgba(255,255,255,${a})`);
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
  });
const bubbleCanvas = (sym: string, color: string) =>
  paint(`b${sym}${color}`, 72, 84, (c) => {
    c.shadowColor = "rgba(0,0,0,.35)";
    c.shadowBlur = 6;
    c.shadowOffsetY = 2;
    c.fillStyle = "#fff";
    c.beginPath();
    c.arc(36, 34, 25, 0, 7);
    c.moveTo(20, 50);
    c.lineTo(16, 74);
    c.lineTo(40, 57);
    c.fill();
    c.shadowColor = "transparent";
    c.fillStyle = color;
    c.beginPath();
    c.arc(36, 34, 20, 0, 7);
    c.fill();
    c.fillStyle = "#14161f";
    c.font = "700 28px 'Chakra Petch', sans-serif";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(sym, 36, 36);
  });

let atlasImg: Promise<HTMLImageElement> | null = null;
const loadAtlas = () => {
  atlasImg ??= (async () => {
    const img = new Image();
    img.src = atlasUrl;
    await img.decode();
    return img;
  })();
  return atlasImg;
};

// ---------- people ----------
const LAYERS = ["pants", "shirt", "skin", "face", "beard", "hair", "glasses"] as const;
interface Body {
  id: string;
  c: Container;
  shadow: Sprite;
  parts: Partial<Record<(typeof LAYERS)[number], Sprite>>;
  bubble: Sprite;
  frame: string;
  hair: number;
}
interface Walker extends Body {
  a: Actor;
  desk: Desk;
  deskI: number;
  x: number;
  y: number;
  path: V[];
  dist: number;
  dir: string;
  rest: number;
}

export interface Hover {
  id: string;
  x: number;
  y: number;
}

/** One mounted scene: create it once per canvas, call `frame` with the current state, `destroy` when it goes away. */
export class OfficeScene {
  private r!: WebGLRenderer;
  private tex: Record<string, Texture> = {};
  private own: Texture[] = [];
  private stage = new Container();
  private world = new Container();
  private floor = new Container();
  private things = new Container({ sortableChildren: true });
  private glow = new Container();
  private tags = new Container();
  private lights = new Container();
  private ambient = new Graphics();
  private lamps = new Container();
  private map!: RenderTexture;
  private mapSprite = new Sprite();
  private back = new Sprite();
  private L: Lay | null = null;
  private skies: { s: Sprite; seed: number }[] = [];
  private beams = new Graphics();
  private sky = "";
  private screens: { on: Sprite; glow: Sprite; light: Sprite; mon: Sprite; chair: Sprite; back: Sprite; desk: Sprite; key: string }[] = [];
  private leds: Sprite[] = [];
  private steam: Sprite[] = [];
  private people = new Map<string, Walker>();
  private guests: Body[] = [];
  private w = 0;
  private h = 0;
  private base = 1;
  private t = 0;
  zoom = 1;
  private pan: V = [0, 0];
  private dead = false;

  static async create(canvas: HTMLCanvasElement) {
    const o = new OfficeScene();
    const img = await loadAtlas();
    const r = new WebGLRenderer();
    await r.init({
      canvas,
      width: 16,
      height: 16,
      antialias: true,
      backgroundAlpha: 0,
      // a page screenshot or a print must show the picture, not an empty canvas
      preserveDrawingBuffer: true,
    });
    o.r = r;
    const base = Texture.from(img, true);
    base.source.autoGenerateMipmaps = true;
    base.source.scaleMode = "linear";
    base.source.updateMipmaps();
    o.own.push(base);
    for (const [n, [x, y, w, h]] of Object.entries(atlas.f as Record<string, number[]>))
      o.tex[n] = new Texture({ source: base.source, frame: new Rectangle(x, y, w, h) });
    o.stage.addChild(o.back, o.world, o.mapSprite, o.glow, o.tags);
    o.world.addChild(o.floor, o.things);
    o.lights.addChild(o.ambient, o.lamps);
    o.mapSprite.blendMode = "multiply";
    return o;
  }

  private canvasTex(cv: HTMLCanvasElement) {
    const t = Texture.from(cv);
    if (!this.own.includes(t)) this.own.push(t);
    return t;
  }
  private spr(n: string, x = 0, y = 0, z = 0) {
    const s = new Sprite(this.tex[n]);
    this.setFrame(s, n);
    const [sx, sy] = P(x, y, z);
    s.position.set(sx, sy);
    s.scale.set(1 / atlas.scale);
    return s;
  }
  private setFrame(s: Sprite, n: string) {
    const f = (atlas.f as Record<string, number[]>)[n];
    s.visible = !!f;
    if (!f) return;
    s.texture = this.tex[n];
    s.anchor.set(f[4] / f[2], f[5] / f[3]);
  }
  /** a flat picture laid on a wall or the floor: u and v are its edges on screen */
  private flat(s: Sprite, w: number, h: number, o: V, u: V, v: V) {
    s.setFromMatrix(new Matrix(u[0] / w, u[1] / w, v[0] / h, v[1] / h, o[0], o[1]));
    return s;
  }
  private light(x: number, y: number, z: number, r: number, color: number, a: number) {
    const s = new Sprite(this.canvasTex(glowCanvas()));
    s.anchor.set(0.5);
    const [sx, sy] = P(x, y, z);
    s.position.set(sx, sy);
    s.width = r * 2 * TX * 1.42;
    s.height = r * 2 * TY * 1.6;
    s.tint = color;
    s.alpha = a;
    s.blendMode = "add";
    return s;
  }

  // ---------- the room ----------
  private build(L: Lay, sign: string) {
    for (const c of [this.floor, this.things, this.glow, this.tags, this.lamps])
      for (const x of c.removeChildren()) x.destroy({ children: true });
    this.skies = [];
    this.screens = [];
    this.leds = [];
    this.steam = [];
    this.people.clear();
    this.guests = [];
    this.sky = "";
    this.L = L;
    const g = new Graphics();
    const poly = (pts: V[], c: number, a = 1) => g.poly(pts.flat()).fill({ color: c, alpha: a });
    const { gw, gh } = L,
      T = 0.22,
      D = 0.42;
    // a soft shadow under the model, then the slab it stands on
    const sh = new Sprite(this.canvasTex(glowCanvas()));
    sh.anchor.set(0.5);
    const mid = P(gw / 2, gh / 2, -0.9);
    sh.position.set(mid[0], mid[1]);
    sh.width = (gw + gh) * TX * 1.5;
    sh.height = (gw + gh) * TY * 1.7;
    sh.tint = 0x05080c;
    sh.alpha = 0.55;
    this.floor.addChild(sh, g);
    poly([P(-T, gh, 0), P(gw, gh, 0), P(gw, gh, -D), P(-T, gh, -D)], 0xb0884f);
    poly([P(gw, -T, 0), P(gw, gh, 0), P(gw, gh, -D), P(gw, -T, -D)], 0x86643a);
    poly([P(-T, gh, 0), P(gw, gh, 0), P(gw, gh, -0.06), P(-T, gh, -0.06)], 0xd9b47c);
    poly([P(gw, -T, 0), P(gw, gh, 0), P(gw, gh, -0.06), P(gw, -T, -0.06)], 0xa9834f);
    // walls: ends, faces, caps
    poly([P(-T, gh, 0), P(0, gh, 0), P(0, gh, WALL), P(-T, gh, WALL)], 0xcbbfa8);
    poly([P(gw, -T, 0), P(gw, 0, 0), P(gw, 0, WALL), P(gw, -T, WALL)], 0xa99d86);
    const wx = this.flat(new Sprite(this.canvasTex(wallCanvas("x", L.look))), 64, 256, P(0, 0, WALL), [gw * TX, gw * TY], [0, WALL * TZ]),
      wy = this.flat(new Sprite(this.canvasTex(wallCanvas("y", L.look))), 64, 256, P(0, 0, WALL), [-gh * TX, gh * TY], [0, WALL * TZ]);
    this.floor.addChild(wx, wy);
    const cap = new Graphics();
    cap.poly([P(-T, -T, WALL), P(gw, -T, WALL), P(gw, 0, WALL), P(0, 0, WALL), P(0, gh, WALL), P(-T, gh, WALL)].flat()).fill(0xfbf6ea);
    this.floor.addChild(cap);
    const tiles = (x: number, y: number, w: number, d: number, kind: string, tint: number) => {
      const src = this.canvasTex(paint("floor" + kind, 256, 256, FLOORS[kind]));
      src.source.addressMode = "repeat";
      src.source.autoGenerateMipmaps = true;
      const s = new TilingSprite({ texture: src, width: w * 128, height: d * 128 });
      s.tint = tint;
      const [ox, oy] = P(x, y);
      s.setFromMatrix(new Matrix(TX / 128, TY / 128, -TX / 128, TY / 128, ox, oy));
      this.floor.addChild(s);
    };
    tiles(0, 0, gw, gh, L.look.floor, L.look.tint);
    for (const z of L.zones) tiles(z.x, z.y, z.w, z.d, z.floor, z.tint);
    // contact shade where the walls meet the floor
    const ao = new Graphics();
    for (let i = 0; i < 4; i++) {
      const k = 0.1 + i * 0.13;
      ao.poly([P(0, 0), P(gw, 0), P(gw, k), P(k, k), P(k, gh), P(0, gh)].flat()).fill({ color: 0x2a1c10, alpha: 0.07 });
    }
    this.beams = new Graphics();
    this.beams.blendMode = "add";
    this.floor.addChild(ao, this.beams);
    // windows: the view first, the frame over it
    const Z0 = 0.86,
      Z1 = 2.1;
    L.winX.forEach((x, i) => {
      const s = this.flat(new Sprite(this.canvasTex(skyCanvas(12, i))), 128, 96, P(x, 0, Z1), [WIN * TX, WIN * TY], [0, (Z1 - Z0) * TZ]);
      this.skies.push({ s, seed: i });
      this.floor.addChild(s, this.spr("window_x", x, 0));
    });
    L.winY.forEach((y, i) => {
      const s = this.flat(
        new Sprite(this.canvasTex(skyCanvas(12, i + 2))),
        128,
        96,
        P(0, y + WIN, Z1),
        [WIN * TX, -WIN * TY],
        [0, (Z1 - Z0) * TZ],
      );
      this.skies.push({ s, seed: i + 2 });
      this.floor.addChild(s, this.spr("window_y", 0, y));
    });
    if (L.sign && sign) {
      const W = 512,
        H = Math.round((W * 0.62 * TZ) / (L.sign.w * Math.hypot(TX, TY)));
      const cv = paint(`sign${sign}${H}`, W, H, (c) => {
        c.fillStyle = "#17343a";
        c.beginPath();
        c.roundRect(4, 4, W - 8, H - 8, 18);
        c.fill();
        c.strokeStyle = "#ffb547";
        c.lineWidth = 6;
        c.stroke();
        c.fillStyle = "#ffe9c4";
        c.textAlign = "center";
        c.textBaseline = "middle";
        let px = 92;
        do c.font = `700 ${px}px 'Chakra Petch', sans-serif`;
        while (c.measureText(sign).width > W - 60 && --px > 18);
        c.fillText(sign, W / 2, H / 2 + 4);
      });
      this.floor.addChild(
        this.flat(new Sprite(this.canvasTex(cv)), W, H, P(L.sign.x, 0, 1.95), [L.sign.w * TX, L.sign.w * TY], [0, 0.62 * TZ]),
      );
    }
    for (const q of L.wall) this.floor.addChild(this.spr(q.n, q.x, q.y));
    // furniture
    for (const q of L.props) {
      if (q.n === "rug") {
        this.floor.addChild(this.spr(q.n, q.x, q.y));
        continue;
      }
      const s = this.spr(
        q.n,
        q.x + (/^plant|^stool|^lamp/.test(q.n) ? q.w / 2 : 0),
        q.y + (/^plant|^stool|^lamp/.test(q.n) ? q.d / 2 : 0),
        q.z ?? 0,
      );
      s.zIndex = q.x + q.w / 2 + q.y + q.d / 2 + (q.z ? 0.6 : 0);
      this.things.addChild(s);
      if (q.n === "rack")
        for (let i = 0; i < 12; i++)
          for (let k = 0; k < 2; k++) {
            const [lx, ly] = P(q.x + 0.14 + k * 0.1, q.y + 0.73, 0.165 + i * 0.16),
              led = new Sprite(Texture.WHITE);
            led.setSize(1.7, 1.7);
            led.position.set(lx, ly);
            led.zIndex = s.zIndex + 0.01;
            this.leds.push(led);
            this.things.addChild(led);
          }
      if (q.n === "lamp") {
        this.lamps.addChild(this.light(q.x + 0.15, q.y + 0.15, 0.3, 3.4, 0xffc98a, 0.95));
        this.glow.addChild(this.light(q.x + 0.15, q.y + 0.15, 1.4, 0.9, 0xffc070, 0.5));
      }
      if (q.n === "rack") this.lamps.addChild(this.light(q.x + 0.35, q.y + 0.9, 0.6, 1.3, 0x6fd6c8, 0.5));
    }
    for (const [x, y, z] of L.steam)
      for (let i = 0; i < 4; i++) {
        const s = new Sprite(this.canvasTex(glowCanvas()));
        s.anchor.set(0.5);
        s.position.set(...P(x, y, z));
        this.steam.push(s);
        this.tags.addChild(s);
      }
    // ceiling lamps: a pool of light every few tiles (their strength is set per frame)
    for (let x = 2.4; x < gw; x += 4.6)
      for (let y = 2.2; y < gh; y += 4.2) {
        const s = this.light(x, y, 0, 3.6, 0xffdfb0, 1);
        s.label = "ceiling";
        this.lamps.addChild(s);
      }
    L.desks.forEach((d) => {
      const [sx, sy] = seatOf(d),
        z = d.x + d.y + 1.2;
      const desk = this.spr("desk", d.x, d.y),
        mon = this.spr("mon_flat", d.x, d.y, 0.6),
        on = this.spr("mon_flat_on", d.x, d.y, 0.6),
        chair = this.spr("chair_task", sx, sy),
        back = this.spr("chairback_task", sx, sy);
      desk.zIndex = z;
      mon.zIndex = z + 0.01;
      on.zIndex = z + 0.02;
      chair.zIndex = sx + sy - 0.02;
      back.zIndex = sx + sy + 0.02;
      const gl = this.light(d.x + 0.8, d.y + 0.3, 1.0, 0.95, 0xffffff, 0),
        li = this.light(d.x + 0.8, d.y + 0.9, 0.5, 1.7, 0xffffff, 0);
      this.things.addChild(desk, mon, on, chair, back);
      this.glow.addChild(gl);
      this.lamps.addChild(li);
      this.screens.push({ on, glow: gl, light: li, mon, chair, back, desk, key: "" });
    });
    this.fit();
  }

  private body(name: string, shirt: string | undefined, id: string): Body {
    const k = looks(name),
      c = new Container(),
      shadow = new Sprite(this.canvasTex(glowCanvas()));
    shadow.anchor.set(0.5);
    shadow.setSize(30, 15);
    shadow.tint = 0x000000;
    shadow.alpha = 0.55;
    c.addChild(shadow);
    const parts: Body["parts"] = {};
    for (const l of LAYERS) {
      if ((l === "beard" && !k.beard) || (l === "glasses" && !k.glasses) || (l === "hair" && k.style === 4)) continue;
      const s = new Sprite();
      s.scale.set(1 / atlas.scale);
      s.tint =
        l === "skin"
          ? num(k.skin)
          : l === "shirt"
            ? num(/^#[\da-f]{6}$/i.test(shirt ?? "") ? shirt! : k.shirt)
            : l === "pants"
              ? PANTS[fnv(name + "p") % PANTS.length]
              : l === "hair" || l === "beard"
                ? num(k.hair)
                : 0xffffff;
      parts[l] = s;
      c.addChild(s);
    }
    const bubble = new Sprite();
    bubble.anchor.set(0.25, 0.95);
    bubble.scale.set(0.25);
    this.things.addChild(c);
    this.tags.addChild(bubble);
    return { id, c, shadow, parts, bubble, frame: "", hair: k.style };
  }
  private pose(b: Body, f: string) {
    if (b.frame === f) return;
    b.frame = f;
    for (const l of LAYERS) {
      const s = b.parts[l];
      if (s) this.setFrame(s, `p_${l === "hair" ? "hair" + b.hair : l}_${f}`);
    }
  }
  private place(b: Body, x: number, y: number, mood: string, still: boolean) {
    const [sx, sy] = P(x, y),
      e = MOOD[mood];
    b.c.position.set(sx, sy);
    b.c.zIndex = x + y;
    b.c.visible = true;
    b.bubble.visible = !!e?.[0];
    if (e?.[0]) {
      b.bubble.texture = this.canvasTex(bubbleCanvas(e[0], e[1]));
      b.bubble.position.set(sx + 7, sy - 40 + (still ? 0 : Math.sin(this.t * 2 + x) * 1.2));
    }
  }

  // ---------- every frame ----------
  resize(w: number, h: number, dpr: number) {
    if (this.dead || !w || !h) return;
    this.w = w;
    this.h = h;
    this.r.resize(w, h, dpr);
    this.map?.destroy(true);
    this.map = RenderTexture.create({ width: Math.ceil(w / 2), height: Math.ceil(h / 2) });
    this.mapSprite.texture = this.map;
    this.mapSprite.setSize(w, h);
    this.backdrop(this.isLight);
    this.fit();
  }
  private isLight = false;
  /** Opaque, so the light map has something to multiply around the room. */
  private backdrop(light: boolean) {
    this.isLight = light;
    this.back.texture = this.canvasTex(backCanvas(light));
    this.back.setSize(this.w, this.h);
  }
  private fit() {
    if (!this.L || !this.w) return;
    const { gw, gh } = this.L,
      W = (gw + gh) * TX + 24,
      H = (gw + gh) * TY + WALL * TZ + 34;
    this.base = Math.min(2.4, this.w / W, this.h / H);
    const k = this.base * this.zoom,
      // clamp the pan so the room can't be dragged out of sight
      mx = Math.max(0, (W * k - this.w) / 2 + 40),
      my = Math.max(0, (H * k - this.h) / 2 + 40);
    this.pan = this.zoom <= 1 ? [0, 0] : [Math.max(-mx, Math.min(mx, this.pan[0])), Math.max(-my, Math.min(my, this.pan[1]))];
    const x = this.w / 2 - ((gw - gh) / 2) * TX * k + this.pan[0],
      y = this.h / 2 - (((gw + gh) * TY - WALL * TZ) / 2 + 5) * k + this.pan[1];
    for (const c of [this.world, this.glow, this.tags]) {
      c.position.set(x, y);
      c.scale.set(k);
    }
    this.lights.position.set(x / 2, y / 2);
    this.lights.scale.set(k / 2);
  }
  setZoom(z: number) {
    this.zoom = Math.max(1, Math.min(5, z));
    this.fit();
  }
  panBy(dx: number, dy: number) {
    this.pan = [this.pan[0] + dx, this.pan[1] + dy];
    this.fit();
  }

  frame(s: SceneInput, dt: number) {
    if (this.dead || !this.w) return;
    this.t += s.still ? 0 : dt;
    const L = layoutOf({ perks: s.perks }, s.office, s.year);
    if (!this.L || this.L.key !== L.key) this.build(L, s.sign);
    if (s.light !== this.isLight) this.backdrop(s.light);
    this.sync(s, dt);
    this.lightUp(s);
    this.r.render({ container: this.lights, target: this.map, clear: true, clearColor: [1, 1, 1, 1] });
    this.r.render({ container: this.stage });
  }

  private sync(s: SceneInput, dt: number) {
    const L = this.L!,
      own = L.desks.map((d, i) => [d, i] as const).filter(([d]) => !d.by),
      seen = new Set<string>();
    const seated = new Map<number, Walker>();
    s.crew.slice(0, own.length).forEach((a, i) => {
      seen.add(a.p.id);
      const [desk, deskI] = own[i];
      let w = this.people.get(a.p.id);
      if (w && w.a.shirt !== a.shirt) {
        w.c.destroy({ children: true });
        w.bubble.destroy();
        this.people.delete(a.p.id);
        w = undefined;
      }
      const st = seatOf(desk);
      if (!w) {
        w = {
          ...this.body(a.p.name, a.shirt, a.p.id),
          a,
          desk,
          deskI,
          x: st[0],
          y: st[1],
          path: [],
          dist: 0,
          dir: "py",
          rest: 4 + rnd(a.p.id) * 40,
        };
        this.people.set(a.p.id, w);
      }
      w.a = a;
      if (w.deskI !== deskI) {
        w.desk = desk;
        w.deskI = deskI;
        w.x = st[0];
        w.y = st[1];
        w.path = [];
      }
      if (!a.here) {
        w.c.visible = w.bubble.visible = false;
        w.x = st[0];
        w.y = st[1];
        w.path = [];
        return;
      }
      const atSeat = () => Math.hypot(w!.x - st[0], w!.y - st[1]) < 0.02;
      if (s.still) {
        w.x = st[0];
        w.y = st[1];
        w.path = [];
      } else if (w.path.length) {
        let left = 1.15 * dt;
        while (left > 0 && w.path.length) {
          const [tx, ty] = w.path[0],
            dx = tx - w.x,
            dy = ty - w.y,
            d = Math.hypot(dx, dy);
          if (d > 1e-3) w.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "px" : "nx") : dy > 0 ? "py" : "ny";
          const st2 = Math.min(left, d);
          w.x += d ? (dx / d) * st2 : 0;
          w.y += d ? (dy / d) * st2 : 0;
          w.dist += st2;
          left -= st2;
          if (d <= st2 + 1e-6) {
            w.x = tx;
            w.y = ty;
            w.path.shift();
          }
        }
        if (!w.path.length) w.rest = atSeat() ? 14 + Math.random() * 45 : 3 + Math.random() * 5;
      } else {
        w.rest -= dt;
        if (w.rest <= 0) {
          const to: V = atSeat() ? L.wander[Math.floor(Math.random() * L.wander.length)] : st;
          w.path = walk(L, [w.x, w.y], [...to]);
        }
      }
      if (w.path.length) this.pose(w, `walk_${w.dir}_${Math.floor(w.dist * 7) % 6}`);
      else if (atSeat()) {
        const busy = a.mood !== "Stuck" && a.mood !== "Burnout risk" && !s.still;
        this.pose(w, `sit_ny_${busy ? Math.floor(this.t * 6 + rnd(a.p.id) * 4) % 4 : 0}`);
        seated.set(deskI, w);
      } else this.pose(w, fnv(a.p.id) % 2 ? "stand_py_0" : "stand_px_0");
      this.place(w, w.x, w.y, a.mood, s.still);
    });
    for (const [id, w] of this.people)
      if (!seen.has(id)) {
        w.c.destroy({ children: true });
        w.bubble.destroy();
        this.people.delete(id);
      }
    // the other members of a coworking space
    const others = L.desks.map((d, i) => [d, i] as const).filter(([d]) => d.by === "coworker"),
      guestAt = new Map<number, boolean>();
    others.forEach(([d, i], k) => {
      const names = ["Ana Prieto", "Ben Okafor", "Chidi Laurent"];
      const b = (this.guests[k] ??= this.body(names[k % 3], undefined, "guest" + k));
      const on = s.working && k < 2 + (fnv(L.key) % 2);
      guestAt.set(i, on);
      b.c.visible = on;
      b.bubble.visible = false;
      if (on) {
        this.pose(b, `sit_ny_${s.still ? 0 : Math.floor(this.t * 5 + k * 1.7) % 4}`);
        this.place(b, seatOf(d)[0], seatOf(d)[1], "", s.still);
      }
    });
    // desks: the owner's real equipment, and what the screen shows
    const owner = new Map(own.map(([, i], k) => [i, s.crew[k]?.p] as const));
    L.desks.forEach((d, i) => {
      const q = this.screens[i],
        p = owner.get(i),
        g = p?.gear,
        pc = gearById(g?.pc),
        m = gearById(g?.mon),
        dk = g ? gearById(g.desk) : null,
        ergo = g ? (gearById(g.chair).ergo ?? 0) : 1;
      const mon = d.by
        ? (["laptop", "crt", "laptopw"] as const)[i % 3]
        : !p || !g || g.pc === "nopc"
          ? ""
          : g.monN >= 2
            ? "dual"
            : (m.inch ?? 15) >= 32 || m.id === "lg34"
              ? "ultra"
              : pc.form === "laptop"
                ? pc.brand === "Apple"
                  ? "laptopw"
                  : "laptop"
                : m.panel === "CRT"
                  ? "crt"
                  : pc.brand === "Apple"
                    ? "flatw"
                    : "flat";
      const desk = dk?.stand ? "desk_stand" : g?.desk === "kitchen" ? "desk_kitchen" : "desk",
        chair = ergo >= 2 ? "ergo" : ergo === 1 ? "task" : "wood",
        key = `${mon}|${desk}|${chair}`;
      if (q.key !== key) {
        q.key = key;
        const z = dk?.stand ? 0.69 : 0.6;
        this.setFrame(q.desk, desk);
        this.setFrame(q.mon, "mon_" + (mon || "none"));
        this.setFrame(q.on, `mon_${mon || "none"}_on`);
        q.mon.position.set(...P(d.x, d.y, z));
        q.on.position.set(...P(d.x, d.y, z));
        this.setFrame(q.chair, "chair_" + chair);
        this.setFrame(q.back, "chairback_" + chair);
      }
      const w = seated.get(i),
        lit = !!mon && (!!w || !!guestAt.get(i)),
        c = w ? num(MOOD[w.a.mood]?.[1] ?? "#5fd3e6") : 0x8fb4dc;
      q.back.visible = !!w || !!guestAt.get(i);
      q.on.tint = lit ? c : 0x1b2430;
      const flick = s.still ? 1 : 0.92 + 0.08 * Math.sin(this.t * 3 + i * 1.9);
      q.glow.tint = q.light.tint = c;
      q.glow.alpha = lit ? 0.3 * flick : 0;
      q.light.alpha = lit ? 0.75 * flick : 0;
    });
  }

  private lightUp(s: SceneInput) {
    const L = this.L!,
      h = s.hour,
      { gw, gh } = L;
    // 0 in full daylight … 1 at night, with two hours of dawn and dusk
    const dark = h < 5.5 || h >= 20.5 ? 1 : h < 8 ? (8 - h) / 2.5 : h >= 17.5 ? (h - 17.5) / 3 : 0,
      warm = Math.max(0, 1 - Math.abs(h - 6.8) / 1.6, 1 - Math.abs(h - 18.6) / 1.7);
    const lamps = s.working || !s.office;
    const mix = (a: number, b: number, t: number) => a + (b - a) * t;
    const rgb = [mix(1, 0.34, dark) + warm * 0.12, mix(1, 0.4, dark) - warm * 0.02, mix(1, 0.6, dark) - warm * 0.1].map((v) =>
      Math.round(255 * Math.max(0, Math.min(1, v))),
    );
    this.ambient
      .clear()
      .poly(
        // a hair larger than the room, so the half-resolution map leaves no bright rim
        [
          P(-0.25, gh + 0.03, WALL),
          P(-0.25, -0.25, WALL + 0.03),
          P(gw + 0.03, -0.25, WALL),
          P(gw + 0.03, -0.25, -0.44),
          P(gw + 0.03, gh + 0.03, -0.44),
          P(-0.25, gh + 0.03, -0.44),
        ].flat(),
      )
      .fill((rgb[0] << 16) | (rgb[1] << 8) | rgb[2]);
    for (const c of this.lamps.children) if (c.label === "ceiling") c.alpha = lamps && s.office ? 0.42 * dark : 0;
    this.lamps.visible = dark > 0.02;
    this.glow.alpha = 0.35 + 0.65 * dark;
    this.mapSprite.visible = dark > 0.02 || warm > 0.02;
    // the view and the sunlight on the floor
    const key = SKY(h)[0] + (h < 6.5 || h >= 19);
    if (this.sky !== key) {
      this.sky = key;
      for (const q of this.skies) q.s.texture = this.canvasTex(skyCanvas(h, q.seed));
    }
    this.beams.clear();
    const sun = Math.max(0, 1 - dark * 1.6);
    if (sun > 0) {
      const slant = (h - 12.5) * 0.28,
        len = 2.6 + Math.abs(h - 12.5) * 0.25;
      for (const x of L.winX)
        for (let i = 0; i < 2; i++) {
          const a = x + 0.12 + i * 0.94,
            b = a + 0.8,
            y1 = Math.min(gh, 0.5 + len),
            cl = (v: number) => Math.max(0, Math.min(gw, v));
          this.beams
            .poly([P(a, 0.45), P(b, 0.45), P(cl(b - slant), y1), P(cl(a - slant), y1)].flat())
            .fill({ color: warm > 0.3 ? 0xff9a4a : 0xffe2a8, alpha: 0.2 * sun });
        }
    }
    this.leds.forEach((l, i) => {
      const v = (Math.sin(this.t * (2 + (i % 5)) + i * 2.4) + 1) / 2;
      l.tint = i % 9 === 4 ? 0xffb547 : 0x5ad49a;
      l.alpha = 0.25 + 0.75 * (v > 0.45 ? 1 : 0);
    });
    this.steam.forEach((q, i) => {
      const k = (this.t * 0.35 + (i % 4) / 4) % 1,
        [x, y, z] = L.steam[Math.floor(i / 4)],
        [sx, sy] = P(x, y, z + k * 0.7);
      q.position.set(sx + Math.sin(k * 6 + i) * 1.6, sy);
      q.setSize(5 + k * 9);
      q.alpha = s.still ? 0 : 0.45 * Math.sin(k * Math.PI);
    });
  }

  /** who is under the pointer, and where their head is (CSS pixels) */
  at(x: number, y: number): Hover | null {
    let best: Hover | null = null,
      bd = 1e9;
    const k = this.world.scale.x;
    for (const w of this.people.values()) {
      if (!w.c.visible) continue;
      const hx = this.world.x + w.c.x * k,
        hy = this.world.y + (w.c.y - 22) * k,
        d = Math.hypot((x - hx) / 13, (y - hy) / 24) / k;
      if (d < 1 && d < bd) {
        bd = d;
        best = { id: w.id, x: hx, y: this.world.y + (w.c.y - 46) * k };
      }
    }
    return best;
  }
  /** centre of the sublet desks on the canvas, for their label */
  tenantAt(): V | null {
    const t = this.L?.desks.filter((d) => d.by === "tenant") ?? [];
    if (!t.length) return null;
    const [x, y] = P(t.reduce((a, d) => a + d.x, 0) / t.length + 0.8, t.reduce((a, d) => a + d.y, 0) / t.length, 1.3),
      k = this.world.scale.x;
    return [this.world.x + x * k, this.world.y + y * k];
  }
  destroy() {
    this.dead = true;
    this.stage.destroy({ children: true });
    this.lights.destroy({ children: true });
    this.map?.destroy(true);
    for (const t of Object.values(this.tex)) t.destroy(false);
    for (const t of this.own) t.destroy(true);
    this.r.destroy();
  }
}
