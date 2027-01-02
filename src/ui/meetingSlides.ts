// [#415] What's on the big screen of an all-hands: the quarter's real numbers, the medals and the questions.
import { tr } from "../i18n";
import { fmtK, fmtN, type GameState } from "../engine";
import type { QReport } from "../engine/allhands";
import type { StaffMeeting } from "../engine/types";
import { slideText } from "./launchSlides";
import { ease, type Screen } from "./stageScene";

const INK = "#2a2030",
  HOT = "#b8430f",
  GREY = "#6b6475";
/** The news you'd rather not tell, in two lines. */
export const newsText = (n: NonNullable<StaffMeeting["news"]>): [string, string] =>
  n.k === "cuts"
    ? [tr("{{n}} colleagues", { n: fmtN(n.v) }), tr("lost their jobs")]
    : n.k === "quits"
      ? [tr("{{n}} colleagues", { n: fmtN(n.v) }), tr("have left us")]
      : n.k === "loss"
        ? [fmtK(n.v), tr("lost in the quarter")]
        : [`−${fmtN(n.v)}%`, tr("in sales")];

export function meetingSlides(s: GameState, m: StaffMeeting, now: QReport, prev: QReport | null) {
  const text = slideText("'Helvetica Neue', Arial, sans-serif"),
    company = s.company?.name ?? tr("Your company");
  const back = (c: CanvasRenderingContext2D, w: number, h: number) => {
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, "#ffffff");
    g.addColorStop(1, "#ecdfc8");
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
    c.fillStyle = "#e2622b";
    c.fillRect(0, h - 16, w, 16);
  };
  const on = (draw: Screen["draw"]): Screen => ({
    draw: (c, w, h, t) => {
      back(c, w, h);
      draw(c, w, h, t);
    },
  });
  const bars: [string, number, number, (v: number) => string][] = [
    [tr("Sales"), prev?.rev ?? 0, now.rev, fmtK],
    [tr("People"), prev?.headsEnd ?? now.headsStart, now.headsEnd || m.n, fmtN],
    [tr("Users"), prev?.users ?? now.usersStart, now.users, fmtN],
  ];
  // nothing to compare before the first sale or the first user
  const shown = bars.filter(([, a, b]) => a > 0 || b > 0);
  const numbers = (c: CanvasRenderingContext2D, h: number, t: number, wide: number) => {
    const small = wide < 700,
      gw = wide / Math.max(2, shown.length),
      left = 50 + (wide - gw * shown.length) / 2,
      base = h - 92,
      most = h - 235;
    text(c, tr("How {{q}} went", { q: m.q }), 50 + wide / 2, 56, 42, INK, wide);
    for (const [i, [l, a, b, f]] of shown.entries()) {
      const top = Math.max(a, b, 1),
        x = left + i * gw + gw * 0.12,
        bw = gw * 0.34,
        e = small ? 1 : ease(t * 1.3 - i * 0.35);
      c.fillStyle = "#b9b0bd";
      c.fillRect(x, base - (a / top) * most * e, bw, (a / top) * most * e);
      c.fillStyle = b >= a ? "#2f8a55" : "#c24a17";
      c.fillRect(x + bw + 8, base - (b / top) * most * e, bw, (b / top) * most * e);
      if (e > 0.9) {
        text(c, f(a), x + bw / 2, base - (a / top) * most - 22, small ? 24 : 30, GREY, bw + 20);
        text(c, f(b), x + bw * 1.5 + 8, base - (b / top) * most - 22, small ? 26 : 34, INK, bw + 20);
      }
      text(c, l, x + bw + 4, base + 36, small ? 26 : 32, INK, gw - 10);
    }
  };
  const all: Record<string, Screen> = {
    title: on((c, w, h) => {
      text(c, company, w / 2, h / 2 - 110, 48, HOT);
      text(c, tr("All hands"), w / 2, h / 2, 116, INK);
      text(c, m.q, w / 2, h / 2 + 100, 44, GREY);
    }),
    numbers: on((c, w, h, t) => numbers(c, h, t, w - 100)),
    news: on((c, w, h, t) => {
      numbers(c, h, t, 540);
      const a = ease(t * 1.8);
      c.globalAlpha = a;
      c.fillStyle = INK;
      c.fillRect(w - 400 * a, 0, 400, h);
      if (!m.news) return;
      const [big, small] = newsText(m.news);
      text(c, big, w - 200, h / 2 - 30, 60, "#fff", 350);
      text(c, small, w - 200, h / 2 + 38, 36, "#ffb38a", 350);
    }),
    medals: on((c, w, h, t) => {
      text(c, tr("Thank you"), w / 2, 70, 60, INK);
      for (const [i, x] of m.winners.entries()) {
        const y = 185 + (i * (h - 215)) / 3;
        c.globalAlpha = ease(t * 1.6 - i * 0.7);
        c.fillStyle = m.medals === "quiet" ? "#efb73e" : ["#efb73e", "#aab2be", "#c98a55"][i];
        c.beginPath();
        c.arc(190, y, 40, 0, 7);
        c.fill();
        text(c, m.medals === "quiet" ? "★" : String(i + 1), 190, y + 2, 42, INK);
        text(c, x.name, 260, y, 56, INK, 640, "left");
      }
    }),
    ask: on((c, w, h) => {
      text(c, "?", w / 2, h / 2 - 30, h * 0.62, HOT);
      text(c, m.asks === "paper" ? tr("From the question box") : tr("Your questions"), w / 2, h - 60, 40, INK);
    }),
    change: on((c, w, h, t) => {
      text(c, tr("What would you change?"), w / 2, 64, 50, INK);
      const notes = [tr("Fewer meetings"), tr("Better chairs"), tr("Ask us first"), tr("One priority")];
      for (let i = 0; i < 8; i++) {
        c.save();
        c.globalAlpha = ease(t * 1.5 - i * 0.28);
        c.translate(150 + (i % 4) * 242, h * 0.4 + Math.floor(i / 4) * h * 0.3);
        c.rotate((((i * 37) % 10) - 5) / 60);
        c.fillStyle = ["#ffe08a", "#ffc2a3", "#bfe3c8", "#bcd9f2"][(i + Math.floor(i / 4)) % 4];
        c.fillRect(-108, -66, 216, 132);
        if (i % 2 === Math.floor(i / 4)) text(c, notes[i >> 1], 0, 0, 30, INK, 190);
        else {
          c.fillStyle = "#6b647588";
          for (let k = 0; k < 4; k++) c.fillRect(-80, -38 + k * 24, 90 + ((i * 29 + k * 41) % 70), 6);
        }
        c.restore();
      }
    }),
    dinner: on((c, w, h) => {
      text(c, tr("Dinner tonight"), w / 2, h / 2 - 50, 110, INK);
      text(c, tr("It's on the company"), w / 2, h / 2 + 60, 50, HOT);
    }),
    thanks: on((c, w, h) => {
      text(c, tr("Thank you, everyone"), w / 2, h / 2 - 20, 90, INK);
      text(c, company, w / 2, h / 2 + 76, 44, HOT);
    }),
  };
  return all;
}
