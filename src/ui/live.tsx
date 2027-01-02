// [#414] [#415] A live event: the dialog, the stage with its captions and choices, and who directs it. A launch night and
// an all-hands each bring their own script.
import { type ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { tr } from "../i18n";
import { Bar } from "./kit";
import type { Hall, Screen, StageScene } from "./stageScene";
import { StageSound } from "./stageSound";
import { dispatch, game } from "./store";

const MUTE = "sf.stageMute";
const readMute = () => {
  try {
    return localStorage.getItem(MUTE) === "1";
  } catch {
    return false;
  }
};
const isStill = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export type Act = "plan" | "show" | "after";
/** The whole window, for as long as it lasts: the game waits, the focus stays inside and its shortcuts are the show's. */
export function LiveDialog({ label, act, close, children }: { label: string; act: Act; close: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const was = game().speed,
      back = document.activeElement as HTMLElement | null;
    if (was) dispatch({ t: "speed", v: 0 });
    return () => {
      if (was) dispatch({ t: "speed", v: was });
      back?.focus?.();
    };
  }, []);
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (e.key === "Tab") {
        const all = [...(box.current?.querySelectorAll<HTMLElement>("button:not([disabled]), input:not([disabled])") ?? [])],
          [first, last] = [all[0], all[all.length - 1]];
        if (!first) return;
        const out = !box.current?.contains(document.activeElement) || document.activeElement === box.current;
        if (e.shiftKey ? out || document.activeElement === first : out || document.activeElement === last) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        }
        return;
      }
      if (e.key === "Escape" && act !== "show") {
        e.preventDefault();
        close();
      }
      if (act === "show" && /^[1-3]$/.test(e.key)) box.current?.querySelectorAll<HTMLElement>(".live-picks button")[+e.key - 1]?.click();
      if (act === "show" && e.key === " " && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        box.current?.querySelector<HTMLElement>(".live-next")?.click();
      }
      // the game's own shortcuts (speed, commands) wait
      e.stopPropagation();
    };
    document.addEventListener("keydown", keys, true);
    return () => document.removeEventListener("keydown", keys, true);
  }, [act, close]);
  // from the form to the stage, the focus stays in the dialog
  useEffect(() => {
    if (act === "show") box.current?.focus({ preventScroll: true });
  }, [act]);
  return createPortal(
    <div className="overlay onstage" tabIndex={-1} ref={box} role="dialog" aria-modal="true" aria-label={label}>
      {children}
    </div>,
    document.body,
  );
}

/** A heading that takes the focus when its card comes up. */
export function LiveTitle({ children }: { children: ReactNode }) {
  const me = useRef<HTMLHeadingElement>(null);
  useEffect(() => me.current?.focus({ preventScroll: true }), []);
  return (
    <h2 ref={me} tabIndex={-1}>
      {children}
    </h2>
  );
}
export function Pick<T extends string>({
  name,
  title,
  rows,
  v,
  set,
}: {
  name: string;
  title: string;
  rows: { v: T; l: string; d: string; off?: boolean }[];
  v: T;
  set: (v: T) => void;
}) {
  return (
    <fieldset>
      <legend>{title}</legend>
      {rows.map((r) => (
        <label key={r.v} className={r.off ? "faded" : undefined}>
          <input type="radio" name={name} checked={v === r.v} disabled={r.off} onChange={() => set(r.v)} />
          <span>
            {r.l}
            <small>{r.d}</small>
          </span>
        </label>
      ))}
    </fieldset>
  );
}
export interface Choice {
  k: string;
  l: string;
  d: string;
}
function Option({ c, first, pick }: { c: Choice; first: boolean; pick: () => void }) {
  const me = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (first) me.current?.focus({ preventScroll: true });
  }, [first]);
  return (
    <button type="button" ref={me} onClick={pick}>
      <b>{c.l}</b>
      <small>{c.d}</small>
    </button>
  );
}

class Stopped extends Error {}
/** What a script can do. Without graphics the stage is null, and the words and the choices are enough. */
export interface Director {
  stage: StageScene | null;
  noise: StageSound;
  /** the audience's feelings now, and how loud they are about it */
  feel: (v: number, cheer?: number) => void;
  line: (text: string, small?: string) => void;
  /** somebody speaks; it goes on by itself, or with Next */
  talk: (text: string, small?: string, ms?: number) => Promise<void>;
  pause: (ms: number) => Promise<unknown>;
  choose: (text: string, choices: Choice[], small?: string) => Promise<string>;
  /** a card next to the stage, like whoever is asking */
  card: (x: ReactNode) => void;
  screen: (x: Screen) => void;
  cam: (x: number, y: number, zoom: number) => void;
  pose: (v: StageScene["pose"]) => void;
  to: (x: number) => void;
  /** how dark the hall is, and how strong the beams are */
  lights: (house: number, beams: number) => void;
}
export function LiveShow({
  title,
  place,
  meter,
  feeling,
  start,
  hall,
  small,
  set,
  script,
  skip,
  over,
  done,
  after,
}: {
  title: string;
  place: string;
  /** what the bar measures, and its value in words */
  meter: string;
  feeling: (v: number) => string;
  /** how they feel as it starts */
  start: number;
  hall: Hall;
  /** a small room claps quietly */
  small: boolean;
  /** who is there */
  set: (stage: StageScene) => void;
  script: (d: Director) => Promise<void>;
  skip: () => void;
  over: boolean;
  done: () => void;
  after: ReactNode;
}) {
  const canvas = useRef<HTMLCanvasElement>(null),
    frame = useRef<HTMLDivElement>(null),
    wake = useRef<((k: string) => void) | null>(null),
    cut = useRef<() => void>(() => {});
  const [line, setLine] = useState<{ text: string; small?: string }>({ text: "" }),
    [choices, setChoices] = useState<Choice[]>([]),
    [next, setNext] = useState(false),
    [card, setCard] = useState<ReactNode>(null),
    [mood, setMood] = useState(start),
    [muted, setMuted] = useState(readMute);
  const sound = useRef<StageSound | null>(null);
  sound.current ??= new StageSound(muted);
  const end = useRef(done);
  end.current = done;
  // biome-ignore lint/correctness/useExhaustiveDependencies: one show from start to end; it reads the game as it goes
  useEffect(() => {
    const noise = sound.current!;
    let dead = false,
      gone = false,
      raf = 0,
      last = performance.now(),
      timer: ReturnType<typeof setTimeout> | undefined;
    const pause = (ms: number) =>
      new Promise<string>((ok, no) => {
        if (dead) return no(new Stopped());
        const go = (k: string) => {
          clearTimeout(timer);
          wake.current = null;
          if (dead) no(new Stopped());
          else ok(k);
        };
        wake.current = go;
        if (ms) timer = setTimeout(() => go(""), ms);
      });
    const d: Director = {
      stage: null,
      noise,
      pause,
      feel(v, cheer = 0) {
        setMood(v);
        if (!cheer) return;
        if (d.stage) d.stage.excite = cheer;
        noise.clap(cheer * (small ? 0.5 : 0.9), 1 + cheer * 2);
      },
      line: (text, more) => setLine({ text, small: more }),
      async talk(text, more, ms = 2600) {
        setLine({ text, small: more });
        setNext(true);
        if (d.stage) d.stage.talking = true;
        await pause(ms + (text.length + (more?.length ?? 0)) * 32);
        setNext(false);
        if (d.stage) d.stage.talking = false;
      },
      async choose(text, all, more) {
        setLine({ text, small: more });
        setChoices(all);
        const k = await pause(0);
        setChoices([]);
        return k;
      },
      card: setCard,
      screen: (x) => d.stage?.show(x),
      cam: (x, y, zoom) => {
        if (d.stage) d.stage.cam = [x, y, zoom];
      },
      pose: (v) => {
        if (d.stage) d.stage.pose = v;
      },
      to: (x) => {
        if (d.stage) d.stage.x = x;
      },
      lights: (house, beams) => {
        if (d.stage) [d.stage.house, d.stage.beams] = [house, beams];
      },
    };
    cut.current = () => {
      skip();
      dead = true;
      wake.current?.("");
      setCard(null);
      end.current();
    };
    const size = () =>
      d.stage?.resize(frame.current?.clientWidth ?? 1, frame.current?.clientHeight ?? 1, Math.min(2, window.devicePixelRatio || 1));
    const watch = new ResizeObserver(size);
    const loop = (t: number) => {
      raf = requestAnimationFrame(loop);
      d.stage?.frame(Math.min(0.05, (t - last) / 1000));
      last = t;
    };
    void import("./stageScene")
      .then((m) => m.StageScene.create(canvas.current!, hall, isStill()))
      .then(
        (x) => {
          if (gone) return x.destroy();
          d.stage = x;
          set(x);
          size();
          watch.observe(frame.current!);
          raf = requestAnimationFrame(loop);
        },
        () => {}, // no graphics here
      )
      .then(async () => {
        if (gone || dead) return;
        noise.start();
        await script(d);
        setCard(null);
        end.current();
      })
      .catch((e) => {
        if (!(e instanceof Stopped)) throw e;
      });
    return () => {
      gone = dead = true;
      clearTimeout(timer);
      wake.current?.("");
      cancelAnimationFrame(raf);
      watch.disconnect();
      noise.stop();
      sound.current = null;
      d.stage?.destroy();
    };
  }, []);
  const mute = () => {
    sound.current?.mute(!muted);
    setMuted(!muted);
    try {
      localStorage.setItem(MUTE, muted ? "0" : "1");
    } catch {
      // private browsing: it's remembered until the page closes
    }
  };
  return (
    <>
      <div className="live-stage" ref={frame}>
        <canvas ref={canvas} role="img" aria-label={tr("The stage, seen from the audience. What happens is told below.")} />
        <div className="live-hud">
          <div>
            <b>{title}</b>
            <small>{place}</small>
          </div>
          <div className="live-mood">
            <span>
              <b>{meter}</b>
              <span>{feeling(mood)}</span>
            </span>
            <Bar v={mood} />
          </div>
        </div>
        {!over && card && <div className="live-asker">{card}</div>}
        <div className="live-tools">
          <button type="button" className="btn sm" aria-pressed={!muted} onClick={mute}>
            {tr("Sound")}: {muted ? tr("off") : tr("on")}
          </button>
          {!over && (
            <button type="button" className="btn sm" onClick={() => cut.current()}>
              {tr("Skip to the results")}
            </button>
          )}
        </div>
        {over && <div className="live-sheet">{after}</div>}
      </div>
      <div className="live-dock">
        <p role="status">
          {!over && line.text}
          {!over && line.small && <small>{line.small}</small>}
        </p>
        <div className="live-picks">
          {!over && choices.map((c, i) => <Option key={c.k} c={c} first={i === 0} pick={() => wake.current?.(c.k)} />)}
        </div>
        {!over && next && (
          <button type="button" className="btn live-next" onClick={() => wake.current?.("")}>
            {tr("Next")}
          </button>
        )}
      </div>
    </>
  );
}
