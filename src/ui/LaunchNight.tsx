// [#414] Launch night: plan it, go on stage, choose what to say, and see what it left. The rules play it
// (dzygar/game/src/showtime.rs); this is the show around them.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { tr } from "../i18n";
import { say, type FeedMessage } from "../i18n/messages";
import { tx } from "../i18n/core";
import { fmt$, fmt$2, fmtN, year, type GameState, type Product } from "../engine";
import { nightPlan, type Night, type Venue } from "../engine/showtime";
import { peopleOn } from "../engine/work";
import { Bar } from "./kit";
import { launchSlides } from "./launchSlides";
import type { Hall, StageScene } from "./stageScene";
import { StageSound } from "./stageSound";
import { dispatch, game } from "./store";

const MUTE = "sf.stageMute";
const places = (): Record<Venue, string> => ({
  club: tr("Computer club"),
  theatre: tr("Theatre"),
  arena: tr("Arena"),
});
const feeling = (v: number) =>
  v < 20 ? tr("Restless") : v < 40 ? tr("Polite") : v < 58 ? tr("Interested") : v < 76 ? tr("Excited") : tr("Going wild");
const readMute = () => {
  try {
    return localStorage.getItem(MUTE) === "1";
  } catch {
    return false;
  }
};
interface Line {
  text: string;
  small?: string;
}
interface Choice {
  k: string;
  l: string;
  d: string;
}
const isStill = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The choices on stage at each point of the night. */
export function nightChoices(at: Night["at"], n: Pick<Night, "rival">, again: number, alone: boolean): Choice[] {
  if (at === "open")
    return [
      { k: "story", l: tr("Tell a story"), d: tr("Why you built it, one Sunday night") },
      { k: "numbers", l: tr("Show the numbers"), d: tr("What the beta proved. Safe, and a bit dry") },
      ...(n.rival
        ? [{ k: "rival", l: tr("Make fun of {{rival}}", { rival: n.rival }), d: tr("A big laugh. They may answer with their prices") }]
        : []),
    ];
  if (at === "crash")
    return [
      {
        k: "joke",
        l: tr("Joke and restart it"),
        d: tr("It comes back {{n}} times out of 100, to a huge cheer", { n: Math.round(again * 100) }),
      },
      { k: "tape", l: tr("Switch to the recording"), d: tr("Safe. The moment is lost") },
      { k: "blame", l: tr("Blame the computer"), d: tr("“It worked this afternoon.”") },
    ];
  if (at === "close")
    return [
      { k: "more", l: tr("One more thing…"), d: tr("Promise what's next. Ship two new features in three months, or ratings suffer") },
      ...(alone ? [] : [{ k: "team", l: tr("Thank your team"), d: tr("They'll remember it on Monday") }]),
      { k: "buy", l: tr("“You can have it tonight”"), d: tr("More people sign up before they leave") },
    ];
  return [];
}

export function LaunchNight({ s, p, close }: { s: GameState; p: Product; close: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  // the game waits while you are on stage
  const speed = useRef(s.speed);
  useEffect(() => {
    const was = speed.current,
      back = document.activeElement as HTMLElement | null;
    if (was) dispatch({ t: "speed", v: 0 });
    return () => {
      if (was) dispatch({ t: "speed", v: was });
      back?.focus?.();
    };
  }, []);
  // a night left halfway goes on where it was
  const [stage, setStage] = useState<"plan" | "show" | "after">(p.night && p.night.at !== "done" ? "show" : "plan");
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (e.key === "Tab") {
        // the focus stays in the dialog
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
      if (e.key === "Escape" && stage !== "show") {
        e.preventDefault();
        close();
      }
      const typing = e.target instanceof HTMLInputElement && e.target.type !== "radio";
      if (stage === "show" && /^[1-3]$/.test(e.key)) box.current?.querySelectorAll<HTMLElement>(".live-picks button")[+e.key - 1]?.click();
      if (stage === "show" && e.key === " " && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        box.current?.querySelector<HTMLElement>(".live-next")?.click();
      }
      // the game's own shortcuts (speed, commands) wait
      if (!typing) e.stopPropagation();
    };
    document.addEventListener("keydown", keys, true);
    return () => document.removeEventListener("keydown", keys, true);
  }, [stage, close]);
  // from the form to the stage, the focus stays in the dialog
  useEffect(() => {
    if (stage === "show") box.current?.focus({ preventScroll: true });
  }, [stage]);
  return createPortal(
    <div
      className="overlay onstage"
      tabIndex={-1}
      ref={box}
      role="dialog"
      aria-modal="true"
      aria-label={tr("Launch night of {{name}}", { name: tx(p.name) })}
    >
      {stage === "plan" && <Planner s={s} p={p} close={close} go={() => setStage("show")} />}
      {stage !== "plan" && <Show s={s} p={p} over={stage === "after"} done={() => setStage("after")} close={close} />}
    </div>,
    document.body,
  );
}

function Pick<T extends string>({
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
function Planner({ s, p, close, go }: { s: GameState; p: Product; close: () => void; go: () => void }) {
  const plan = nightPlan(s, p),
    head = useRef<HTMLHeadingElement>(null);
  useEffect(() => head.current?.focus(), []);
  // the largest hall they would fill, if there's money for it
  const best = [...(plan?.places ?? [])].reverse().find((x) => !x.why && x.comes >= x.seats * 0.8 && x.cost < s.cash * 0.1);
  const [venue, setVenue] = useState<Venue>(best?.k ?? "club");
  const [feature, setFeature] = useState(plan?.headlines[0]?.name ?? "");
  const [demo, setDemo] = useState<Night["demo"]>("live");
  const [price, setPrice] = useState("now");
  const [why, setWhy] = useState("");
  if (!plan) return null;
  const usual = plan.usual,
    round = (x: number) => (x >= 20 ? Math.round(x) : Math.round(x * 20) / 20),
    prices: Record<string, number> = usual ? { now: p.price, low: round(usual * 0.7), market: round(usual), high: round(usual * 1.4) } : {},
    place = plan.places.find((x) => x.k === venue)!,
    block = plan.why ?? place.why;
  const start = () => {
    const to = price === "now" ? undefined : prices[price],
      no = dispatch({ t: "night", id: p.id, venue, feature, demo, ...(to ? { price: to } : {}) });
    if (no) setWhy(no);
    else go();
  };
  return (
    <div className="live-card">
      <h2 ref={head} tabIndex={-1}>
        {tr("Launch night of {{name}}", { name: tx(p.name) })}
      </h2>
      <p>{tr("Present it on stage in front of everybody. A great night speeds up a good product, but can't save a bad one.")}</p>
      <div className="live-plan">
        <Pick
          name="venue"
          title={tr("Where")}
          v={venue}
          set={setVenue}
          rows={plan.places.map((x) => ({
            v: x.k,
            l: places()[x.k],
            d: x.why
              ? say(x.why)
              : tr("{{comes}} would come, {{seats}} seats, {{cost}}", { comes: fmtN(x.comes), seats: fmtN(x.seats), cost: fmt$(x.cost) }),
            off: !!x.why,
          }))}
        />
        <Pick
          name="demo"
          title={tr("The demo")}
          v={demo}
          set={setDemo}
          rows={[
            {
              v: "live",
              l: tr("Live, on stage"),
              d: tr("With today's bugs and a team this tired, it works {{n}} times out of 100", { n: Math.round(plan.odds * 100) }),
            },
            { v: "video", l: tr("Recorded"), d: tr("Safe, and everybody can tell") },
            { v: "none", l: tr("No demo"), d: tr("Slides only. They'll be disappointed") },
          ]}
        />
        <Pick
          name="feature"
          title={tr("The headline")}
          v={feature}
          set={setFeature}
          rows={plan.headlines.map((f) => ({ v: f.name, l: tx(f.name), d: tr("{{n}} votes from users", { n: fmtN(f.votes) }) }))}
        />
        {usual != null && (
          <Pick
            name="price"
            title={tr("The price")}
            v={price}
            set={setPrice}
            rows={[
              { v: "now", l: fmt$2(prices.now), d: tr("Today's price") },
              { v: "low", l: fmt$2(prices.low), d: tr("Well below the market: a roar") },
              { v: "market", l: fmt$2(prices.market), d: tr("The market's price: nods") },
              { v: "high", l: fmt$2(prices.high), d: tr("Well above the market: a murmur") },
            ]}
          />
        )}
      </div>
      <div className="live-go">
        <p role="status">{why || (block ? say(block as FeedMessage) : "")}</p>
        <button type="button" className="btn" onClick={close}>
          {tr("Not now")}
        </button>
        <button type="button" className="btn primary" disabled={!!block || !feature} onClick={start}>
          {tr("Go on stage")}
        </button>
      </div>
    </div>
  );
}

class Stopped extends Error {}
function Show({ s, p, over, done, close }: { s: GameState; p: Product; over: boolean; done: () => void; close: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null),
    frame = useRef<HTMLDivElement>(null),
    wake = useRef<((k: string) => void) | null>(null),
    skip = useRef<() => void>(() => {});
  const [line, setLine] = useState<Line>({ text: "" }),
    [choices, setChoices] = useState<Choice[]>([]),
    [next, setNext] = useState(false),
    [mood, setMood] = useState({ v: 38, peak: 38 }),
    [muted, setMuted] = useState(readMute);
  const sound = useRef<StageSound | null>(null);
  sound.current ??= new StageSound(muted);
  const end = useRef(done);
  end.current = done;
  // biome-ignore lint/correctness/useExhaustiveDependencies: one show from start to end; it reads the game as it goes
  useEffect(() => {
    const noise = sound.current!,
      still = isStill(),
      Y = year(s),
      n0 = p.night!,
      me = s.people.find((x) => x.founder),
      hall: Hall = n0.venue === "arena" ? "arena" : Y < 2004 ? "club" : "modern",
      crew = peopleOn(s, { kind: "product", id: p.id }).map((x) => x.p.name.split(" ")[0]);
    if (!crew.length && me) crew.push(me.name.split(" ")[0]);
    let S: StageScene | null = null,
      dead = false,
      raf = 0,
      last = performance.now(),
      timer: ReturnType<typeof setTimeout> | undefined;
    const product = () => game().products.find((x) => x.id === p.id)!,
      night = () => product().night!,
      on = (slide: string) => S?.show(launchSlides(game(), product(), Y, crew)[slide]),
      cam = (x: number, y: number, z: number) => {
        if (S) S.cam = [x, y, z];
      },
      pose = (v: StageScene["pose"]) => {
        if (S) S.pose = v;
      },
      to = (x: number) => {
        if (S) S.x = x;
      },
      lights = (house: number, beams: number) => {
        if (S) [S.house, S.beams] = [house, beams];
      },
      dim = n0.venue === "arena" ? 0.22 : 0.26;
    let peak = 38;
    /** the audience after something happened, as the rules felt it; `cheer` is how loud they are */
    const felt = (k: string, cheer = 0) => {
      const m = night().marks.find((x) => x.k === k);
      if (!m) return;
      peak = Math.max(peak, m.v);
      setMood({ v: m.v, peak });
      if (!cheer) return;
      if (S) S.excite = cheer;
      noise.clap(cheer * (n0.venue === "club" ? 0.5 : 0.9), 1 + cheer * 2);
    };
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
    const talk = async (text: string, small?: string, ms = 2600) => {
      setLine({ text, small });
      setNext(true);
      if (S) S.talking = true;
      await pause(ms + (text.length + (small?.length ?? 0)) * 32);
      setNext(false);
      if (S) S.talking = false;
    };
    const choose = async (text: string, small?: string) => {
      setLine({ text, small });
      setChoices(nightChoices(night().at, night(), nightPlan(game(), product())?.again ?? 0.5, game().people.length < 2));
      const k = await pause(0);
      setChoices([]);
      dispatch({ t: "nightStep", id: p.id, k });
      return k;
    };
    const walkOn = async () => {
      lights(0.64, 0.12);
      on("lights");
      cam(960, 560, 1.05);
      noise.tone(90, 2.2, "sine", 0.2, 45);
      setLine({ text: tr("The lights go down.") });
      await pause(2600);
      if (S) S.lit = true;
      lights(dim, 0.34);
      pose("talk");
      to(S?.spot ?? 0);
      felt("walk", 0.7);
      S?.cameras(14);
      cam(820, 660, 1.1);
      await pause(2700);
      on("title");
      await talk(
        n0.came < n0.seats * 0.6
          ? tr("Good evening! Come closer, there's plenty of room.")
          : n0.venue === "club"
            ? tr("Good evening! Thank you all for coming.")
            : tr("Good evening! What a view. Welcome, everyone."),
      );
    };
    const opening = async () => {
      const k = await choose(tr("How do you open?"));
      cam(S?.middle ?? 960, 560, 1.16);
      pose("point");
      if (k === "story") {
        on("story");
        await talk(tr("One Sunday night I was still doing this by hand. There had to be a better way."));
        felt(k, 0.3);
      } else if (k === "numbers") {
        on("numbers");
        await talk(tr("We didn't want to tell you it works. We wanted to count it."));
        felt(k, 0.25);
      } else {
        on("rival");
        await talk(tr("This is their manual. This is ours."));
        felt(k, 0.6);
        S?.cameras(6);
      }
      await pause(1200);
      pose("talk");
      on("feature");
      noise.chord();
      if (S) S.shake = 0.5;
      cam(960, 600, 1.02);
      felt("feature", 0.55);
      S?.cameras(16);
      await talk(tr("{{feature}}. That's what we built.", { feature: tx(n0.feature) }));
      if (n0.demo === "none") {
        felt("nodemo");
        return talk(tr("You'll have to take my word for it."), tr("No demo. A few people look at their watches."));
      }
      if (n0.demo === "video") {
        pose("point");
        on("demo");
        cam(S?.middle ?? 960, 540, 1.2);
        await talk(tr("Let's see it on this recording."), undefined, 3600);
        felt("video", 0.25);
        return talk(tr("There it is."), tr("Polite applause. Someone whispers: “Why not live?”"));
      }
      to(S?.desk ?? 0);
      cam(1040, 640, 1.2);
      await talk(tr("No slides now. This is the real thing, live."));
      pose("point");
      on("demo");
      await pause(n0.works ? 3800 : 1500);
      if (!n0.works) return;
      felt("works", 1);
      S?.cameras(24);
      noise.chord();
      await talk(tr("And that's it. Done."), tr("It works, and the hall knows it was live."));
    };
    const crash = async () => {
      on("frozen");
      pose("oops");
      to(S?.desk ?? 0);
      lights(dim + 0.16, 0.08);
      noise.tone(140, 0.7, "sawtooth", 0.12, 70);
      felt("crash");
      cam(1000, 560, 1.32);
      const k = await choose(tr("It froze. Everyone is looking at you."));
      lights(dim, 0.34);
      if (k === "joke") {
        pose("talk");
        felt("joke", 0.45);
        on("black");
        await talk(tr("Even the computer is nervous tonight."), tr("Laughter."));
        on("demo");
        pose("point");
        await pause(2600);
        if (n0.again) {
          felt("saved", 1);
          S?.cameras(26);
          noise.chord();
          await talk(tr("And… there it is!"), tr("The hall is on its feet."));
        } else {
          on("frozen");
          pose("oops");
          felt("again");
          noise.tone(140, 0.7, "sawtooth", 0.12, 70);
          await talk(tr("We'll show you at the stand outside."), tr("It froze again. Some people clap to be kind."));
        }
      } else if (k === "tape") {
        on("demo");
        pose("point");
        felt(k, 0.2);
        await talk(tr("Here's how it looks on a good day."));
      } else {
        pose("talk");
        on("title");
        felt("blame");
        await talk(tr("It worked this afternoon."), tr("Nobody laughs. Somebody writes it down."));
      }
    };
    const price = async () => {
      const marks = night().marks,
        i = marks.findIndex((m) => m.k === "price"),
        up = i > 0 ? marks[i].v - marks[i - 1].v : 0,
        now = product();
      pose("stand");
      to(S?.spot ?? 0);
      if (now.model !== "ads") {
        on("drums");
        lights(dim + 0.2, 0.1);
        cam(S?.middle ?? 960, 520, 1.3);
        setLine({ text: tr("So, how much?") });
        noise.drums();
        await pause(2100);
      }
      lights(dim, 0.42);
      pose("cheer");
      on("price");
      if (S) S.shake = 1;
      noise.chord();
      const roar = up > 5;
      felt("price", roar ? 1 : up > 0 ? 0.6 : 0.1);
      S?.cameras(up > 0 ? 20 : 4);
      if (roar) S?.confetti();
      cam(960, 580, 1.06);
      await talk(
        now.model === "ads" ? tr("And it's free.") : tr("{{price}}.", { price: fmt$2(now.price) }),
        roar
          ? tr("Gasps, then a roar.")
          : up > 0
            ? tr("Nods all over the hall. It's a fair price.")
            : tr("A murmur. That's more than they expected."),
      );
    };
    const closing = async () => {
      pose("talk");
      const k = await choose(tr("How do you finish?"), tr("People remember the best moment and the last one."));
      if (k === "more") {
        on("more");
        lights(dim + 0.25, 0.2);
        await pause(1700);
        lights(dim, 0.45);
        on("future");
        felt(k, 1);
        S?.cameras(24);
        await talk(tr("And this is where we're going next."));
      } else if (k === "team") {
        on("team");
        felt(k, 0.75);
        await talk(tr("None of this is mine alone. Stand up, please!"));
      } else felt("buy", 0.45);
      const score = night().score ?? 50;
      pose("cheer");
      on("orders");
      lights(dim, 0.5);
      cam(960, 600, 1);
      if (score >= 62) S?.confetti();
      S?.cameras(score / 3);
      noise.clap(score / 110, 4);
      if (S) S.excite = Math.max(S.excite, clampCheer(score));
      setLine({ text: tr("Good night, everybody!") });
      await pause(4600);
    };
    const play = async () => {
      let at = night().at;
      if (at === "open") {
        await walkOn();
        await opening();
        at = night().at;
      } else {
        for (const m of night().marks) peak = Math.max(peak, m.v);
        setMood({ v: night().mood, peak });
        if (S) S.lit = true;
        to(S?.spot ?? 0);
      }
      if (at === "crash") await crash();
      if (night().at === "close") {
        await price();
        await closing();
      }
      end.current();
    };
    skip.current = () => {
      if (night().at !== "done") dispatch({ t: "nightStep", id: p.id, k: "skip" });
      dead = true;
      wake.current?.("");
      on("orders");
      end.current();
    };
    const size = () =>
      S?.resize(frame.current?.clientWidth ?? 1, frame.current?.clientHeight ?? 1, Math.min(2, window.devicePixelRatio || 1));
    const watch = new ResizeObserver(size);
    const loop = (t: number) => {
      raf = requestAnimationFrame(loop);
      S?.frame(Math.min(0.05, (t - last) / 1000));
      last = t;
    };
    let gone = false;
    void import("./stageScene")
      .then((m) => m.StageScene.create(canvas.current!, hall, still))
      .then(
        (x) => {
          if (gone) return x.destroy();
          S = x;
          S.presenter(me?.name ?? "");
          S.audience(n0.venue === "club" ? "few" : n0.venue === "arena" ? "crowd" : "many", n0.came / n0.seats);
          size();
          watch.observe(frame.current!);
          raf = requestAnimationFrame(loop);
        },
        () => {}, // no graphics here: the words and the choices are enough
      )
      .then(() => {
        if (gone) return;
        noise.start();
        return play();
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
      S?.destroy();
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
            <b>{tr("Launch night of {{name}}", { name: tx(p.name) })}</b>
            <small>
              {tr("{{place}} · {{came}} of {{seats}} seats", {
                place: places()[p.night!.venue],
                came: fmtN(p.night!.came),
                seats: fmtN(p.night!.seats),
              })}
            </small>
          </div>
          <div className="live-mood">
            <span>
              <b>{tr("Audience")}</b>
              <span>{feeling(mood.v)}</span>
            </span>
            <Bar v={mood.v} />
          </div>
        </div>
        <div className="live-tools">
          <button type="button" className="btn sm" aria-pressed={!muted} onClick={mute}>
            {tr("Sound")}: {muted ? tr("off") : tr("on")}
          </button>
          {!over && (
            <button type="button" className="btn sm" onClick={() => skip.current()}>
              {tr("Skip to the results")}
            </button>
          )}
        </div>
        {over && <After p={p} close={close} />}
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
const clampCheer = (score: number) => Math.max(0.3, Math.min(1.15, score / 75));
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

/** What the night left. */
export function After({ p, close }: { p: Product; close: () => void }) {
  const n = p.night!,
    head = useRef<HTMLHeadingElement>(null),
    saved = n.crash === "joke" && n.again,
    score = n.score ?? 0,
    talk = Math.round((n.boost ?? 0) * 100);
  useEffect(() => head.current?.focus({ preventScroll: true }), []);
  const title = saved
    ? tr("It crashed. Then it brought the house down")
    : n.crash != null
      ? tr("The night the demo died")
      : score >= 75
        ? tr("{{name}} steals the show", { name: tx(p.name) })
        : score >= 62
          ? tr("A solid evening for {{name}}", { name: tx(p.name) })
          : tr("{{name}} plays it safe", { name: tx(p.name) });
  return (
    <div className="live-sheet">
      <div className="live-card">
        <h2 ref={head} tabIndex={-1}>
          {title}
        </h2>
        <div className="live-results">
          <div>
            <b>{fmtN(score)}</b>
            <small>{tr("what people remember, out of 100: their best moment and the last one")}</small>
          </div>
          <div>
            <b>{fmtN(n.signups ?? 0)}</b>
            <small>{tr("signed up on the night")}</small>
          </div>
          <div>
            <b>{`${talk < 0 ? "−" : "+"}${Math.abs(talk)}%`}</b>
            <small>{tr("people hearing of it, fading over a month")}</small>
          </div>
          <div>
            <b>{fmt$(n.cost)}</b>
            <small>{tr("paid for the hall")}</small>
          </div>
        </div>
        {p.press && (
          <p>
            <b>{tr("{{outlet}}: {{score}} out of 10", { outlet: tx(p.press.outlet), score: p.press.score })}</b> “{tx(p.press.quote)}”
          </p>
        )}
        <ul>
          {n.close === "more" && <li>{tr("You promised more: ship two new features within three months, or ratings will suffer.")}</li>}
          {n.close === "team" && <li>{tr("Your team is proud: morale is up.")}</li>}
          {n.crash != null && !saved && <li>{tr("The people who built it took the crash badly.")}</li>}
          {n.open === "rival" && n.rival && <li>{tr("{{rival}} didn't laugh. They may answer with their prices.", { rival: n.rival })}</li>}
        </ul>
        <div className="live-go">
          <p>{tr("{{name}} 1.0 is live.", { name: tx(p.name) })}</p>
          <button type="button" className="btn primary" onClick={close}>
            {tr("Back to work")}
          </button>
        </div>
      </div>
    </div>
  );
}
