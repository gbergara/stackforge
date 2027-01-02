// [#414] What's on the big screen of a launch night, drawn with the product's own name, colour, features and numbers.
import { tr } from "../i18n";
import { fmt$, fmt$2, fmtN, type GameState, type Product } from "../engine";
import { tx } from "../i18n/core";
import { MODELS } from "../engine/data/categories";
import { ease, type Screen } from "./stageScene";

type C = CanvasRenderingContext2D;
const HOT = "#ff8a4a",
  SOFT = "#ffd9a0",
  DARK = "#020208";

/** Writes bold text on a slide, smaller when it doesn't fit. */
export const slideText =
  (face: string) =>
  (c: C, v: string, x: number, y: number, size: number, color = "#fff", max = 960, align: CanvasTextAlign = "center") => {
    c.font = `700 ${size}px ${face}`;
    const w = c.measureText(v).width;
    if (w > max) c.font = `700 ${(size * max) / w}px ${face}`;
    c.fillStyle = color;
    c.textAlign = align;
    c.textBaseline = "middle";
    c.fillText(v, x, y);
  };

export function launchSlides(s: GameState, p: Product, year: number, crew: string[]) {
  const old = year < 2001,
    face = old ? "Georgia, 'Times New Roman', serif" : "'Helvetica Neue', Arial, sans-serif",
    name = tx(p.name),
    night = p.night;
  const text = slideText(face);
  const back = (c: C, w: number, h: number) => {
    const g = c.createLinearGradient(0, 0, old ? 0 : w, h);
    for (const [at, color] of old
      ? ([
          [0, "#0b2a8a"],
          [1, "#04103d"],
        ] as const)
      : ([
          [0, "#171a3a"],
          [0.55, "#46307a"],
          [1, "#c65a5a"],
        ] as const))
      g.addColorStop(at, color);
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
  };
  const black = (c: C, w: number, h: number) => {
    c.fillStyle = DARK;
    c.fillRect(0, 0, w, h);
  };
  const logo = (c: C, x: number, y: number, r: number) => {
    c.fillStyle = p.color;
    c.beginPath();
    c.roundRect(x - r, y - r, r * 2, r * 2, r * 0.4);
    c.fill();
    text(c, name[0] ?? "", x, y + r * 0.06, r * 1.3, "#fff");
  };
  const features = p.features.filter((f) => f.status === "done").slice(0, 6);
  /** the program itself: its finished features, coming up one by one */
  const app = (c: C, w: number, h: number, t: number, frozen = false) => {
    const ui = old ? "Geneva, Verdana, sans-serif" : face,
      write = (v: string, x: number, y: number, size: number, color: string, max: number, align: CanvasTextAlign = "left") => {
        c.font = `600 ${size}px ${ui}`;
        const wide = c.measureText(v).width;
        if (wide > max) c.font = `600 ${(size * max) / wide}px ${ui}`;
        c.fillStyle = color;
        c.textAlign = align;
        c.textBaseline = "middle";
        c.fillText(v, x, y);
      };
    c.fillStyle = old ? "#00807f" : "#dfe5f2";
    c.fillRect(0, 0, w, h);
    const x = 70,
      y = 34,
      ww = w - 140,
      hh = h - 68;
    c.fillStyle = old ? "#c3c3c3" : "#fff";
    c.beginPath();
    c.roundRect(x, y, ww, hh, old ? 0 : 16);
    c.fill();
    c.fillStyle = old ? "#00007b" : "#46307a";
    c.beginPath();
    c.roundRect(x + (old ? 6 : 0), y + (old ? 6 : 0), ww - (old ? 12 : 0), old ? 36 : 48, old ? 0 : [16, 16, 0, 0]);
    c.fill();
    write(name, x + 20, y + 25, 22, "#fff", ww - 40);
    const rows = Math.max(1, features.length),
      top = y + 74,
      rh = Math.min(64, (hh - 100) / rows),
      seen = frozen ? 1.4 : t / 0.55;
    for (const [i, f] of features.entries()) {
      const a = Math.max(0, Math.min(1, seen - i));
      if (!a) continue;
      c.fillStyle = i % 2 ? (old ? "#e9e9e9" : "#f3f5fb") : "#fff";
      c.fillRect(x + 20, top + i * rh, 540 * a, rh - 4);
      if (a > 0.6) write(`✓ ${tx(f.name)}`, x + 36, top + (i + 0.5) * rh, 24, "#222", 500);
    }
    for (let i = 0; i < 6; i++) {
      const bh = (0.25 + 0.15 * i) * (hh - 130) * ease(seen / 2 - i * 0.35);
      c.fillStyle = i === 5 ? p.color : old ? "#00007b" : "#8d84c9";
      c.fillRect(x + 592 + i * 46, y + hh - 26 - bh, 36, bh);
    }
    if (!frozen) return;
    c.fillStyle = "rgba(255,255,255,.55)";
    c.fillRect(x, y + 48, ww, hh - 48);
    c.fillStyle = old ? "#c3c3c3" : "#fff";
    c.fillRect(w / 2 - 260, h / 2 - 85, 520, 170);
    c.strokeStyle = old ? "#222" : "#c33";
    c.lineWidth = 4;
    c.strokeRect(w / 2 - 260, h / 2 - 85, 520, 170);
    write(tr("{{name}} has stopped", { name }), w / 2, h / 2 - 24, 32, "#a80f0f", 480, "center");
    write(tr("The program is not responding."), w / 2, h / 2 + 30, 22, "#222", 480, "center");
  };
  const next = p.features.filter((f) => f.status !== "done").sort((a, b) => b.votes - a.votes)[0];
  const all: Record<string, Screen> = {
    title: {
      draw: (c, w, h) => {
        back(c, w, h);
        logo(c, w / 2, h / 2 - 80, 62);
        text(c, name, w / 2, h / 2 + 62, 84);
      },
    },
    lights: {
      dark: true,
      draw: (c, w, h, t) => {
        black(c, w, h);
        c.globalAlpha = ease(t / 1.2);
        logo(c, w / 2, h / 2 - 60, 80);
        text(c, name, w / 2, h / 2 + 90, 70);
      },
    },
    story: {
      draw: (c, w, h, t) => {
        back(c, w, h);
        text(c, tr("Sunday night, still doing it by hand"), w / 2, 80, 44);
        for (let i = 0; i < 16; i++) {
          c.save();
          c.translate(250 + ((i * 197) % 520), -80 + (290 + ((i * 83) % (h - 330))) * ease(t * 1.4 - i * 0.12));
          c.rotate(((i * 37) % 60) / 60 - 0.5);
          c.fillStyle = "#fffaf0";
          c.fillRect(-42, -60, 84, 120);
          c.fillStyle = "#99889a";
          for (let k = 0; k < 5; k++) c.fillRect(-30, -42 + k * 18, 30 + (((i + k) * 13) % 30), 5);
          c.restore();
        }
      },
    },
    numbers: {
      draw: (c, w, h, t) => {
        back(c, w, h);
        const facts: [string, string][] = [
          [fmtN(Math.round(p.users)), tr("people in the beta")],
          [fmtN(features.length), tr("features finished")],
          [fmtN(Math.max(1, Math.round((s.day - p.created) / 30))), tr("months of work")],
        ];
        for (const [i, [v, l]] of facts.entries()) {
          c.globalAlpha = ease(t * 1.3 - i * 0.5);
          text(c, v, (w * (i * 2 + 1)) / 6, h / 2 - 20, 110, i === 0 ? HOT : "#fff", w / 3 - 30);
          text(c, l, (w * (i * 2 + 1)) / 6, h / 2 + 70, 30, SOFT, w / 3 - 30);
        }
      },
    },
    rival: {
      draw: (c, w, h, t) => {
        back(c, w, h);
        text(c, tr("{{rival}}: the manual", { rival: night?.rival ?? "" }), w / 2, 76, 44);
        for (let i = 0; i < 14; i++) {
          const a = ease(t * 2 - i * 0.14);
          c.globalAlpha = a;
          c.fillStyle = i % 2 ? "#d8cfc0" : "#f4ecdc";
          c.fillRect(230, h - 60 - i * 24 - (1 - a) * 50, 250, 22);
        }
        c.globalAlpha = 1;
        c.fillStyle = HOT;
        c.fillRect(600, h - 70, 200, 14);
        text(c, tr("Ours"), 700, h - 105, 40);
      },
    },
    feature: {
      draw: (c, w, h, t) => {
        back(c, w, h);
        const a = ease(t * 1.3);
        c.save();
        c.globalAlpha = a;
        c.translate(w / 2, h / 2);
        c.scale(1.3 - 0.3 * a, 1.3 - 0.3 * a);
        text(c, tx(night?.feature ?? ""), 0, 0, 92, "#fff", 900);
        c.restore();
        c.fillStyle = HOT;
        c.fillRect(w / 2 - 220 * a, h / 2 + 74, 440 * a, 8);
      },
    },
    demo: { draw: (c, w, h, t) => app(c, w, h, t) },
    frozen: { alarm: true, draw: (c, w, h, t) => app(c, w, h, t, true) },
    black: { dark: true, draw: black },
    drums: {
      dark: true,
      draw: (c, w, h, t) => {
        black(c, w, h);
        text(c, "€??", w / 2, h / 2, 190 + Math.sin(t * 9) * 6, HOT);
      },
    },
    price: {
      draw: (c, w, h, t) => {
        back(c, w, h);
        const a = ease(t * 2.4);
        c.save();
        c.globalAlpha = a;
        c.translate(w / 2, h / 2 - 16);
        c.scale(2 - a, 2 - a);
        text(c, p.model === "ads" ? tr("Free") : p.price % 1 ? fmt$2(p.price) : fmt$(p.price), 0, 0, 210);
        c.restore();
        if (a > 0.98) text(c, tr(MODELS[p.model].l), w / 2, h / 2 + 128, 38, SOFT);
      },
    },
    more: {
      dark: true,
      draw: (c, w, h) => {
        black(c, w, h);
        text(c, tr("One more thing…"), w / 2, h / 2, 84);
      },
    },
    future: {
      draw: (c, w, h) => {
        back(c, w, h);
        text(c, next ? tx(next.name) : tr("{{name}} 2.0", { name }), w / 2, h / 2 - 20, 76);
        text(c, tr("Coming next"), w / 2, h / 2 + 70, 40, SOFT);
      },
    },
    team: {
      draw: (c, w, h, t) => {
        back(c, w, h);
        text(c, tr("Made by"), w / 2, 74, 46, SOFT);
        for (const [i, n] of crew.slice(0, 6).entries()) {
          c.globalAlpha = ease(t * 2 - i * 0.25);
          text(c, n, 232 + (i % 3) * 280, h / 2 - 20 + Math.floor(i / 3) * 130, 64, "#fff", 260);
        }
      },
    },
    orders: {
      draw: (c, w, h, t) => {
        back(c, w, h);
        text(c, tr("Signed up tonight"), w / 2, 78, 46, SOFT);
        text(c, fmtN(Math.round((night?.signups ?? 0) * ease(t / 3.5))), w / 2, h / 2 - 20, 190);
        c.fillStyle = HOT;
        for (let i = 0; i < 32; i++) {
          const bh = 90 * ease(t * 1.1 - i * 0.1) * (0.35 + 0.65 * Math.abs(Math.sin(i * 1.7))) * (0.3 + i / 40);
          c.fillRect(114 + i * 25, h - 24 - bh, 18, bh);
        }
      },
    },
  };
  return all;
}
