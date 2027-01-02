// [#414] A live event on stage, drawn with PixiJS: a hall rendered in Blender (art/stage.py), whoever presents, the
// audience, the big screen, lights, flashes and confetti. It only draws: what happens is told to it.
import { Container, Graphics, Rectangle, Sprite, Texture, WebGLRenderer } from "pixi.js";
import { fnv } from "../engine/rng";
import arenaUrl from "./art/stage-arena.webp";
import atriumUrl from "./art/stage-atrium.webp";
import clubUrl from "./art/stage-club.webp";
import kitchenUrl from "./art/stage-kitchen.webp";
import modernUrl from "./art/stage-modern.webp";
import crewAtlas from "./art/crew.json";
import crewUrl from "./art/crew.webp";
import stages from "./art/stages.json";
import { looks } from "./face";

const HALLS = { club: clubUrl, modern: modernUrl, arena: arenaUrl, kitchen: kitchenUrl, atrium: atriumUrl };
export type Hall = keyof typeof HALLS;
interface Plan {
  /** the big screen, and the presenter's way from the side to their spot, in scene pixels */
  screen: number[];
  walk: number[][];
  /** pixels per unit of height where they stand */
  k: number;
  /** where the demo is */
  desk: number;
  lamps?: number[][];
  /** a large room */
  big?: number;
  /** where colleagues stand when they come up, and their size there */
  podium?: number[][];
  pk?: number;
}
export type Pose = "stand" | "talk" | "point" | "cheer" | "oops" | "walk";
/** rows of the audience: how low, how large, how many seats */
const ROWS = {
  table: [
    [1111, 1.02, 6],
    [1267, 1.3, 7],
  ],
  few: [
    [1080, 0.84, 11],
    [1158, 1.02, 10],
    [1255, 1.24, 8],
  ],
  many: [
    [1040, 0.6, 18],
    [1090, 0.74, 15],
    [1155, 0.9, 12],
    [1245, 1.1, 10],
  ],
  crowd: [
    [1027, 0.42, 27],
    [1073, 0.52, 23],
    [1126, 0.64, 19],
    [1194, 0.8, 15],
    [1275, 1, 12],
  ],
} as const;
export type Seating = keyof typeof ROWS;
const W = 1920,
  H = 1200,
  /** pixels per unit of the audience in the front row */
  CROWD = 238;
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x)),
  lerp = (a: number, b: number, t: number) => a + (b - a) * t,
  num = (c: string) => Number.parseInt(c.slice(1), 16);
export const ease = (t: number) => {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
};
const canvas = (w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) => {
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  draw(cv.getContext("2d")!);
  return cv;
};
const glow = () =>
  canvas(256, 256, (c) => {
    const g = c.createRadialGradient(128, 128, 0, 128, 128, 128);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.35, "rgba(255,255,255,.42)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    c.fillStyle = g;
    c.fillRect(0, 0, 256, 256);
  });
const beam = () =>
  canvas(256, 512, (c) => {
    const g = c.createLinearGradient(0, 0, 0, 512);
    g.addColorStop(0, "rgba(255,255,255,.95)");
    g.addColorStop(0.5, "rgba(255,255,255,.3)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    c.filter = "blur(7px)";
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(122, 0);
    c.lineTo(134, 0);
    c.lineTo(226, 512);
    c.lineTo(30, 512);
    c.fill();
  });
async function load(url: string) {
  const img = new Image();
  img.src = url;
  await img.decode();
  return Texture.from(img);
}

type Layer = "pants" | "shirt" | "skin" | "face" | "beard" | "hair" | "glasses";
const LAYERS: Layer[] = ["pants", "shirt", "skin", "face", "beard", "hair", "glasses"];
const PANTS = [0x2f3b52, 0x4a4038, 0x5a6b7c, 0x3b3f3a];
const times = (c: number, m: number) =>
  (Math.round(((c >> 16) & 255) * (((m >> 16) & 255) / 255)) << 16) |
  (Math.round(((c >> 8) & 255) * (((m >> 8) & 255) / 255)) << 8) |
  Math.round((c & 255) * ((m & 255) / 255));

/** Someone made of tinted layers, seen from the front ("f") or from behind ("b"). */
class Figure {
  c = new Container();
  private parts: [Layer, Sprite, number][] = [];
  private lit = -1;
  private pose = "";
  private hair: number;
  constructor(
    private frames: Map<string, { t: Texture; ax: number; ay: number }>,
    private side: "f" | "b",
    name: string,
    light = 0xffffff,
    shirt?: string,
  ) {
    const k = looks(name);
    this.hair = k.style;
    const tint: Record<Layer, number> = {
      pants: PANTS[fnv(name + "p") % PANTS.length],
      shirt: num(shirt && /^#[\da-f]{6}$/i.test(shirt) ? shirt : k.shirt),
      skin: num(k.skin),
      face: 0xffffff,
      beard: num(k.hair),
      hair: num(k.hair),
      glasses: 0xffffff,
    };
    for (const l of LAYERS) {
      if ((l === "beard" && !k.beard) || (l === "glasses" && !k.glasses) || (l === "hair" && k.style === 4)) continue;
      if (side === "b" && l !== "shirt" && l !== "skin" && l !== "hair") continue;
      const s = new Sprite();
      this.parts.push([l, s, tint[l]]);
      this.c.addChild(s);
    }
    this.light(light);
  }
  light(c: number) {
    if (c === this.lit) return;
    this.lit = c;
    for (const [, s, own] of this.parts) s.tint = times(own, c);
  }
  set(pose: string, flip = false) {
    const key = pose + flip;
    if (key === this.pose) return;
    this.pose = key;
    for (const [l, s] of this.parts) {
      const own = l === "hair" || l === "beard" || l === "glasses",
        f = this.frames.get(own ? `${this.side}_${l === "hair" ? "hair" + this.hair : l}` : `${this.side}_${l}_${pose}`);
      s.visible = !!f;
      if (!f) continue;
      s.texture = f.t;
      s.pivot.set(f.ax, f.ay);
      // the head rises a little in the middle of a step
      s.y = own && pose === "walk" ? -0.018 * crewAtlas.scale : 0;
      s.scale.x = flip ? -1 : 1;
    }
  }
}
interface Guest {
  name: string;
  hand: boolean;
  /** how far up from the seat (0 to 1), and the light there */
  rise: number;
  light: number;
  f: Figure;
  y: number;
  k: number;
  nerve: number;
  phase: number;
}
/** A colleague called up on stage. */
interface Colleague {
  f: Figure;
  c: Container;
  medal: Sprite;
  to: number;
  cheer: boolean;
}
/** What somebody in the audience thinks, over their head. */
interface Thought {
  at: number;
  g: Guest;
  t: Texture;
  s?: Sprite;
  life: number;
}
interface Bit {
  s: Sprite;
  sy: number;
  vx: number;
  vy: number;
  spin: number;
  life: number;
}
interface Flash {
  at: number;
  g: Guest;
  s?: Sprite;
  life: number;
}
/** what's on the big screen: draws it `t` seconds after it came up */
export type Slide = (c: CanvasRenderingContext2D, w: number, h: number, t: number) => void;
/** a picture of the big screen with no light of its own: the hall goes dark */
export interface Screen {
  draw: Slide;
  dark?: boolean;
  alarm?: boolean;
}

const THOUGHTS = { "♥": "#e0455e", "!": "#d8642a", "?": "#3f6fb5", "…": "#6b6475", "✓": "#2f8a55" };

export class StageScene {
  // where things go; the scene moves there little by little
  house = 0.5;
  beams = 0.1;
  cam: [x: number, y: number, zoom: number] = [960, 600, 1];
  x = 0;
  pose: Pose = "stand";
  talking = false;
  lit = false;
  excite = 0;
  shake = 0;
  private now = 0;
  private at = { house: 0.5, beams: 0.1, cam: [960, 600, 1], x: 0 };
  private screen: Screen = { draw: () => {} };
  private since = 0;
  private plan: Plan = stages.club;
  private world = new Container();
  private bg = new Sprite();
  private floor = new Sprite();
  private shade = new Graphics().rect(-200, -200, 2320, 1700).fill(0x000008);
  /** a tall window shows no more hall than this */
  private under = new Graphics().rect(-200, H + 60, 2320, 3000).fill(0x07070c);
  private slide = canvas(1024, 576, () => {});
  private slideT = Texture.from(this.slide);
  private board = new Sprite(this.slideT);
  private mirror = new Sprite(this.slideT);
  private halo: Sprite;
  private pool: Sprite;
  private shadow: Sprite;
  private rays = new Container();
  private stage = new Container();
  private seats = new Container();
  private fx = new Container();
  private me?: Figure;
  private guests: Guest[] = [];
  private cast: Colleague[] = [];
  private thoughts: Thought[] = [];
  private marks = new Map<string, Texture>();
  private bits: Bit[] = [];
  private flashes: Flash[] = [];
  private frames = new Map<string, { t: Texture; ax: number; ay: number }>();
  private glowT = Texture.from(glow());
  private beamT = Texture.from(beam());
  private size: [number, number] = [1, 1];
  private arena = false;

  private constructor(
    private r: WebGLRenderer,
    private still: boolean,
  ) {
    const light = (alpha: number) => {
      const s = new Sprite(this.glowT);
      s.anchor.set(0.5);
      s.blendMode = "add";
      s.alpha = alpha;
      return s;
    };
    this.halo = light(0.17);
    this.pool = light(0);
    this.shadow = new Sprite(this.glowT);
    this.shadow.anchor.set(0.5);
    this.shadow.tint = 0;
    this.shadow.alpha = 0.5;
    this.mirror.blendMode = "add";
    this.mirror.alpha = 0.1;
    this.world.addChild(
      this.floor,
      this.bg,
      this.shade,
      this.board,
      this.mirror,
      this.halo,
      this.pool,
      this.rays,
      this.shadow,
      this.stage,
      this.seats,
      this.under,
      this.fx,
    );
  }
  static async create(cv: HTMLCanvasElement, hall: Hall, still: boolean) {
    const r = new WebGLRenderer();
    await r.init({ canvas: cv, background: 0x07070c, antialias: true, width: 2, height: 2 });
    const S = new StageScene(r, still),
      [bg, crew] = await Promise.all([load(HALLS[hall]), load(crewUrl)]);
    for (const [name, [x, y, w, h, ax, ay]] of Object.entries(crewAtlas.f))
      S.frames.set(name, { t: new Texture({ source: crew.source, frame: new Rectangle(x, y, w, h) }), ax, ay });
    S.build(hall, bg);
    return S;
  }
  private build(hall: Hall, bg: Texture) {
    const plan: Plan = stages[hall],
      [x0, y0, x1, y1] = plan.screen;
    this.plan = plan;
    this.arena = !!plan.lamps;
    this.bg.texture = this.floor.texture = bg;
    this.bg.setSize(W, 1080);
    // the floor goes on under the audience
    this.floor.setSize(W, 1080);
    this.floor.scale.y *= -1;
    this.floor.y = 2159;
    this.slide.height = Math.round((1024 * (y1 - y0)) / (x1 - x0));
    this.slideT.source.resize(1024, this.slide.height);
    this.board.position.set(x0, y0);
    this.board.setSize(x1 - x0, y1 - y0);
    this.mirror.visible = this.arena;
    this.mirror.position.set(x0, 930);
    this.mirror.width = x1 - x0;
    this.mirror.scale.y = -0.2;
    this.halo.position.set((x0 + x1) / 2, (y0 + y1) / 2);
    this.halo.setSize((x1 - x0) * 2, (y1 - y0) * 2.3);
    this.halo.tint = this.arena ? 0x7a8cff : 0xffc27a;
    this.pool.tint = this.arena ? 0xbcd0ff : 0xffd39a;
    for (const [x, y] of plan.lamps ?? []) {
      const b = new Sprite(this.beamT);
      b.anchor.set(0.5, 0);
      b.position.set(x, y);
      b.blendMode = "add";
      b.scale.set(1.15, 2.1);
      this.rays.addChild(b);
    }
    this.x = this.at.x = plan.walk[0][0] - 420;
  }
  /** whoever presents */
  presenter(name: string, shirt?: string) {
    this.me = new Figure(this.frames, "f", name, 0xffffff, shirt);
    this.stage.addChild(this.me.c);
  }
  /** the audience: how the seats are, and how many of them are taken (0 to 1) */
  audience(seating: Seating, full: number) {
    this.sit(seating, (r, i, _n, dice) => (dice > Math.max(0.1, full) ? null : `Guest ${r * 31 + i * 7}`));
  }
  /** the same with people you know: the first ones in front, towards the middle */
  staff(seating: Seating, names: string[]) {
    const seats = ROWS[seating].flatMap(([, , n], r) => Array.from({ length: n }, (_, i) => ({ r, i, off: Math.abs(i + 0.5 - n / 2) })));
    seats.sort((a, b) => b.r - a.r || a.off - b.off);
    const taken = new Map(seats.slice(0, Math.max(names.length, 1)).map((x, at) => [`${x.r}:${x.i}`, names[at]]));
    this.sit(seating, (r, i) => taken.get(`${r}:${i}`) ?? null);
  }
  private sit(seating: Seating, who: (r: number, i: number, n: number, dice: number) => string | null) {
    for (const [r, [y, k, n]] of ROWS[seating].entries())
      for (let i = 0; i < n; i++) {
        const dice = (what: string) => (fnv(`${what}${r}:${i}`) % 1000) / 1000,
          name = who(r, i, n, dice("seat"));
        if (!name) continue;
        const v = Math.round(255 * ((this.arena ? 0.62 : 0.85) - r * (this.arena ? 0.06 : 0.1))),
          light = this.arena
            ? (Math.round(v * 0.82) << 16) | (Math.round(v * 0.85) << 8) | Math.min(255, Math.round(v * 1.2))
            : (v << 16) | (Math.round(v * 0.86) << 8) | Math.round(v * 0.74),
          f = new Figure(this.frames, "b", name, light),
          size = k * (0.95 + dice("size") * 0.1),
          w = W / n,
          g: Guest = {
            name,
            hand: false,
            rise: 0,
            light,
            f,
            y: y + dice("y") * 10 + 0.55 * CROWD * size,
            k: size,
            nerve: dice("nerve"),
            phase: dice("phase") * 7,
          };
        f.c.scale.set((CROWD * size) / crewAtlas.scale);
        f.c.position.set((i + 0.5 + (r % 2 ? 0.25 : -0.25)) * w + (dice("x") - 0.5) * w * 0.25, g.y);
        f.set("sit");
        this.seats.addChild(f.c);
        this.guests.push(g);
      }
  }
  /** whose hand is up */
  raise(names: string[]) {
    for (const g of this.guests) g.hand = names.includes(g.name);
  }
  /** where someone sits, for the camera */
  seat(name: string) {
    return this.guests.find((g) => g.name === name)?.f.c.x ?? 960;
  }
  /** colleagues come up, each with a medal: a place, or a star */
  enter(names: string[], stars: boolean) {
    const plan = this.plan,
      at = plan.podium ?? [1280, 1455, 1630].map((x) => [x, 905]),
      k = plan.pk ?? plan.k;
    for (const [i, name] of [...names.entries()].reverse()) {
      const c = new Container(),
        f = new Figure(this.frames, "f", name),
        shadow = new Sprite(this.glowT),
        medal = new Sprite(this.medal(i, stars));
      shadow.anchor.set(0.5);
      shadow.tint = 0;
      shadow.alpha = 0.4;
      shadow.setSize(210, 40);
      medal.anchor.set(0.5, 0);
      medal.position.set(0, -0.73 * k);
      medal.scale.set(0.34 * (k / 165));
      medal.visible = false;
      f.c.scale.set(k / crewAtlas.scale);
      c.addChild(shadow, f.c, medal);
      c.position.set(this.still ? at[i][0] : 2080 + i * 130, at[i][1] + 4);
      this.stage.addChild(c);
      this.cast.push({ f, c, medal, to: at[i][0], cheer: false });
    }
  }
  award() {
    for (const c of this.cast) c.medal.visible = c.cheer = true;
  }
  leave() {
    for (const c of this.cast) {
      c.to = 2300;
      c.cheer = false;
    }
  }
  private medal(i: number, star: boolean) {
    return this.mark(`medal${star ? "*" : i}`, 96, 130, (x) => {
      const poly = (...p: number[]) => {
        x.beginPath();
        for (let n = 0; n < p.length; n += 2) x.lineTo(p[n], p[n + 1]);
        x.fill();
      };
      x.fillStyle = "#c33a4a";
      poly(18, 0, 48, 62, 78, 0);
      x.fillStyle = star ? "#ffc93c" : ["#ffc93c", "#d5dae2", "#d9925a"][i];
      x.beginPath();
      x.arc(48, 84, 38, 0, 7);
      x.fill();
      x.strokeStyle = "rgba(0,0,0,.3)";
      x.lineWidth = 5;
      x.stroke();
      x.fillStyle = "#3a2410";
      x.font = "800 46px Helvetica, Arial, sans-serif";
      x.textAlign = "center";
      x.textBaseline = "middle";
      x.fillText(star ? "★" : String(i + 1), 48, 86);
    });
  }
  private mark(key: string, w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
    const t = this.marks.get(key) ?? Texture.from(canvas(w, h, draw));
    this.marks.set(key, t);
    return t;
  }
  /** what some of them think */
  think(what: keyof typeof THOUGHTS, n: number) {
    if (!this.guests.length) return;
    const t = this.mark(what, 96, 104, (x) => {
      x.fillStyle = "#fffaf0";
      x.beginPath();
      x.roundRect(6, 4, 84, 74, 30);
      x.fill();
      x.beginPath();
      x.moveTo(36, 74);
      x.lineTo(48, 100);
      x.lineTo(60, 74);
      x.fill();
      x.fillStyle = THOUGHTS[what];
      x.font = "800 54px Helvetica, Arial, sans-serif";
      x.textAlign = "center";
      x.textBaseline = "middle";
      x.fillText(what, 48, 43);
    });
    for (let i = 0; i < n; i++)
      this.thoughts.push({
        at: this.now + Math.random() * 1.4,
        g: this.guests[Math.floor(Math.random() * this.guests.length)],
        t,
        life: 2.3,
      });
  }
  show(s: Screen) {
    this.screen = s;
    this.since = this.now;
  }
  get spot() {
    return this.plan.walk[1][0];
  }
  get desk() {
    return this.plan.desk;
  }
  get middle() {
    return (this.plan.screen[0] + this.plan.screen[2]) / 2;
  }
  private burst(n: number, x: number, y: number, wide: number) {
    const colors = [0xff7a45, 0xffd166, 0x5fd3e6, 0xc4488a, 0xffffff, 0x7bd88f],
      up = wide < 500;
    for (let i = 0; i < n && this.bits.length < 420; i++) {
      const s = new Sprite(Texture.WHITE),
        k = 7 + Math.random() * 9;
      s.anchor.set(0.5);
      s.tint = colors[i % colors.length];
      s.setSize(k, k * 1.7);
      s.position.set(x + (Math.random() - 0.5) * wide, y - (up ? 0 : Math.random() * 700));
      this.fx.addChild(s);
      this.bits.push({
        s,
        sy: s.scale.y,
        vx: (Math.random() - 0.5) * 420 + (up ? (x < 960 ? 190 : -190) : 0),
        vy: up ? -620 - Math.random() * 560 : Math.random() * 120,
        spin: Math.random() * 9 - 4.5,
        life: 6,
      });
    }
  }
  confetti() {
    if (this.still) return;
    const big = !!this.plan.big,
      n = big ? 130 : 60;
    this.burst(n, big ? 100 : 480, 840, 100);
    this.burst(n, big ? 1820 : 1430, 840, 100);
    if (big) this.burst(120, 960, 90, 1700);
  }
  cameras(n: number) {
    if (this.still || !this.guests.length) return;
    for (let i = 0; i < n; i++)
      this.flashes.push({
        at: this.now + Math.random() * 1.8,
        g: this.guests[Math.floor(Math.random() * this.guests.length)],
        life: 0.28,
      });
  }
  resize(w: number, h: number, ratio: number) {
    this.size = [Math.max(1, w), Math.max(1, h)];
    this.r.resize(this.size[0], this.size[1], ratio);
    this.r.canvas.style.width = `${w}px`;
    this.r.canvas.style.height = `${h}px`;
  }
  frame(dt: number) {
    this.now += dt;
    const t = this.now,
      still = this.still,
      near = (a: number, b: number, rate: number) => (still ? b : a + (b - a) * (1 - Math.exp(-dt * rate)));
    this.at.house = near(this.at.house, this.house, 2);
    this.at.beams = near(this.at.beams, this.beams, 2);
    for (const i of [0, 1, 2]) this.at.cam[i] = near(this.at.cam[i], this.cam[i], 1.5);
    this.excite = Math.max(0, this.excite - dt * 0.32);
    this.shake = Math.max(0, this.shake - dt * 2);
    this.shade.alpha = this.at.house;
    this.camera(t);
    this.person(t, dt);
    this.slides(t);
    for (const [i, b] of this.rays.children.entries()) {
      b.rotation = (still ? 0 : Math.sin(t * 0.55 + i * 0.75) * 0.36) + (6 - i) * 0.05;
      b.alpha = this.at.beams * (still ? 1 : 0.7 + 0.3 * Math.sin(t * 1.1 + i));
      b.tint = [0xff8a4a, 0xc86ae0, 0x6a8cff][i % 3];
    }
    for (const g of this.guests) {
      const up = Math.min(1, this.excite) > 0.25 + g.nerve * 0.7;
      g.f.set(g.hand ? "hand" : up ? "up" : "sit");
      // whoever asks stands up, into the light
      g.rise = near(g.rise, g.hand ? 1 : 0, 5);
      g.f.light(g.hand ? 0xffffff : g.light);
      g.f.c.y =
        g.y -
        g.rise * 0.42 * CROWD * g.k -
        (still ? 0 : up ? Math.abs(Math.sin(t * 7 + g.phase)) * 24 * g.k : Math.sin(t * 1.1 + g.phase) * 2.5);
    }
    this.colleagues(t, dt);
    this.sparks(t, dt);
    this.r.render(this.world);
  }
  private camera(t: number) {
    const [w, h] = this.size,
      contain = Math.min(w / W, h / H),
      k = Math.min(Math.max(w / W, h / H), contain * 1.22) * this.at.cam[2],
      hw = w / 2 / k,
      hh = h / 2 / k,
      x = hw * 2 >= W ? W / 2 : clamp(this.at.cam[0], hw, W - hw),
      y = hh * 2 >= H ? H / 2 : clamp(this.at.cam[1], hh, H - hh),
      shake = this.still ? 0 : Math.sin(t * 60) * 3 * this.shake;
    this.world.scale.set(k);
    this.world.position.set(w / 2 - x * k + shake, h / 2 - y * k);
  }
  private person(t: number, dt: number) {
    const { walk, k } = this.plan,
      go = this.x - this.at.x,
      moving = Math.abs(go) > 4;
    if (moving) this.at.x += this.still ? go : Math.sign(go) * Math.min(Math.abs(go), 330 * dt);
    const x = this.at.x,
      y = lerp(walk[0][1], walk[1][1], clamp((x - walk[0][0]) / (walk[1][0] - walk[0][0]), 0, 1));
    const f = this.me;
    if (f) {
      const beat = Math.floor(t / 0.7) % 4;
      if (moving) f.set(Math.floor(t * 9) % 2 ? "walk" : "stand", Math.floor(t * 4.5) % 2 === 1);
      else if (this.pose === "talk" && (!this.talking || this.still)) f.set("stand");
      else if (this.pose === "talk") f.set(beat % 2 ? "stand" : "talk", beat === 2);
      else f.set(this.pose);
      f.c.visible = x > -100;
      f.c.scale.set(k / crewAtlas.scale);
      f.c.position.set(x, y + 5);
    }
    this.shadow.position.set(x, y);
    this.shadow.setSize(210, 44);
    this.pool.position.set(x, y - 6);
    this.pool.setSize(this.arena ? 640 : 560, 150);
    this.pool.alpha = this.lit ? 0.42 : 0;
  }
  private slides(t: number) {
    const c = this.slide.getContext("2d")!;
    c.save();
    this.screen.draw(c, 1024, this.slide.height, this.still ? 9 : t - this.since);
    c.restore();
    this.slideT.source.update();
    this.halo.tint = this.screen.alarm ? 0xff5a4a : this.arena ? 0x7a8cff : 0xffc27a;
    this.halo.alpha = this.screen.dark ? 0.03 : 0.17;
  }
  private colleagues(t: number, dt: number) {
    for (const [i, x] of this.cast.entries()) {
      const go = x.to - x.c.x,
        moving = Math.abs(go) > 5;
      if (moving) x.c.x += this.still ? go : Math.sign(go) * Math.min(Math.abs(go), 430 * dt);
      x.f.set(
        moving ? (Math.floor(t * 7 + i) % 2 ? "walk" : "stand") : x.cheer ? "cheer" : "stand",
        moving && Math.floor(t * 3.5 + i) % 2 === 1,
      );
      x.f.c.y = x.cheer && !moving && !this.still ? -Math.abs(Math.sin(t * 6 + i)) * 12 : 0;
    }
    for (const b of this.thoughts) {
      if (!b.s && t >= b.at) {
        b.s = new Sprite(b.t);
        b.s.anchor.set(0.5, 1);
        this.fx.addChild(b.s);
      } else if (b.s) {
        b.life -= dt;
        const age = 2.3 - b.life;
        b.s.position.set(b.g.f.c.x, b.g.y - 1.35 * CROWD * b.g.k - (this.still ? 0 : age * 20));
        b.s.scale.set((0.5 + b.g.k * 0.35) * (this.still ? 1 : ease(age * 5)));
        b.s.alpha = clamp(b.life * 2, 0, 1);
        if (b.life <= 0) b.s.destroy();
      }
    }
    this.thoughts = this.thoughts.filter((b) => b.life > 0);
  }
  private sparks(t: number, dt: number) {
    for (const f of this.flashes) {
      if (!f.s && t >= f.at) {
        f.s = new Sprite(this.glowT);
        f.s.anchor.set(0.5);
        f.s.blendMode = "add";
        f.s.position.set(f.g.f.c.x + 30 * f.g.k, f.g.y - 1.5 * CROWD * f.g.k);
        f.s.scale.set(this.arena ? 0.45 + f.g.k * 0.4 : 0.55);
        this.fx.addChild(f.s);
      } else if (f.s) {
        f.life -= dt;
        f.s.alpha = clamp(f.life / 0.28, 0, 1);
        if (f.life <= 0) f.s.destroy();
      }
    }
    this.flashes = this.flashes.filter((f) => f.life > 0);
    for (const b of this.bits) {
      b.vy = Math.min(b.vy + 620 * dt, 210);
      b.vx *= 1 - dt * 0.8;
      b.s.x += (b.vx + Math.sin(t * 3 + b.spin * 5) * 50) * dt;
      b.s.y += b.vy * dt;
      b.s.rotation += b.spin * dt;
      b.s.scale.y = b.sy * Math.cos(t * 8 + b.spin);
      b.life -= dt;
      if (b.life <= 0 || b.s.y > 1260) {
        b.life = 0;
        b.s.destroy();
      }
    }
    this.bits = this.bits.filter((b) => b.life > 0);
  }
  destroy() {
    this.world.destroy({ children: true });
    for (const f of this.frames.values()) f.t.destroy();
    for (const t of this.marks.values()) t.destroy(true);
    for (const t of [this.slideT, this.glowT, this.beamT, this.bg.texture]) t?.destroy(true);
    this.r.destroy();
  }
}
