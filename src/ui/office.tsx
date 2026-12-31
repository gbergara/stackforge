// [#32] The office scene: people at their desks with their real computer, screens and chair, the perks you bought, the
// sky and the hour. This is the React shell (state in, labels, zoom); officeScene.ts draws it with PixiJS.
import { useEffect, useRef, useState } from "react";
import type { GameState, Person } from "../engine";
import { teamsByPerson } from "../engine/core";
import { dow, WD, year } from "../engine";
import { placedMap } from "../engine/placements";
import { homeCityOf, cityById } from "../engine/data/offices";
import { isRemotePerson, livingStatus, officeLocalTime, officeTenant } from "../engine/livingOffice";
import { staffRow, titleOf, workday } from "../engine/people";
import { tr } from "../i18n";
import { Icon } from "./kit";
import type { OfficeScene, SceneInput } from "./officeScene";
import { clockHour, game, inWorkHours, workWindow } from "./store";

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
  if (p.readySince != null && staffRow(s, p.id).eligible) return "Wants promotion";
  if (!p.founder && s.day - p.hired < 15) return "Onboarding";
  return p.morale >= 70 ? "Flow" : "";
}
/** The office a scene shows: the one asked for, or the HQ; none means the founder's room. */
const officeOf = (s: GameState, id: string | undefined, home: boolean) => (home ? undefined : s.offices.find((o) => o.id === (id ?? s.hq)));

/** What the scene draws right now. `local` follows the clock of that office's city; the HQ view uses the game clock. */
export function sceneInput(s: GameState, officeId: string | undefined, home: boolean, still: boolean, sub?: string) {
  // [#350] an outsourcing company's own office: its people who are not working at a client, under its own sign
  const arm = sub ? s.subs?.find((x) => x.id === sub) : undefined,
    away = arm ? placedMap(s) : null,
    ours = arm ? new Set(s.teams.filter((t) => t.sub === arm.id).flatMap((t) => t.members)) : null;
  const off = officeOf(s, officeId, home),
    living = officeId !== undefined || home,
    local = living ? officeLocalTime(s, off?.city ?? homeCityOf(s), clockHour()) : null,
    // the founder's room has no opening hours: you work when you want
    working = !off || (local ? local.working : inWorkHours(s)),
    crew = off
      ? s.people.filter((p) => (p.office ?? s.hq) === off.id && !isRemotePerson(s, p) && (!ours || (ours.has(p.id) && !away!.has(p.id))))
      : s.people.filter((p) => p.founder);
  const teams = teamsByPerson(s);
  const input: SceneInput = {
    perks: s.perks,
    office: off,
    sign: !off
      ? ""
      : arm
        ? arm.name.toUpperCase()
        : off.kind === "cowork"
          ? "THE HIVE"
          : (living ? cityById(off.city).l : (s.company?.name ?? "")).toUpperCase(),
    crew: crew.map((p) => ({
      p,
      here: livingStatus(s, p, working).atDesk,
      mood: moodOf(s, p),
      shirt: teams.get(p.id)?.color,
    })),
    hour: local ? local.hour : clockHour(),
    working,
    year: year(s),
    light: typeof document !== "undefined" && document.documentElement.dataset.theme === "light",
    still,
  };
  return { input, local, off };
}

/** Why the office is empty, if it is. */
function closedText(s: GameState, local: ReturnType<typeof officeLocalTime> | null) {
  const [opens] = local?.hours ?? workWindow(s.sched.hours),
    hour = local ? local.hour : clockHour();
  return (local ? local.workday : workday(s))
    ? hour < opens
      ? tr("Nobody in yet · work starts at {{h}}:00", { h: opens })
      : tr("Everyone has gone home.")
    : tr("{{day}}: the office is closed.", { day: WD[local ? local.weekday : dow(s)] });
}

export function Office({
  onPerson,
  officeId,
  home = false,
  paused = false,
  label,
  sub,
}: {
  onPerson?: (id: string) => void;
  /** [#267] draw one office's crew; the labels and the sky follow that city's clock */
  officeId?: string;
  /** [#267] draw the founder's room when there are no offices */
  home?: boolean;
  /** [#267] stop the animation */
  paused?: boolean;
  /** accessible label for the scene, e.g. with office name and local time */
  label?: string;
  /** [#350] only this outsourcing company's people */
  sub?: string;
}) {
  const host = useRef<HTMLDivElement>(null),
    canvas = useRef<HTMLCanvasElement>(null),
    tip = useRef<HTMLDivElement>(null),
    tenant = useRef<HTMLDivElement>(null),
    closed = useRef<HTMLDivElement>(null),
    scene = useRef<OfficeScene | null>(null);
  // the running loop reads these, so a new prop never restarts the scene
  const now = useRef({ onPerson, officeId, home, paused, sub });
  now.current = { onPerson, officeId, home, paused, sub };
  const [failed, setFailed] = useState(false),
    [zoom, setZoom] = useState(1);
  useEffect(() => {
    const cv = canvas.current!,
      box = host.current!;
    let dead = false,
      raf = 0,
      last = performance.now(),
      drawn = 0,
      hover: string | null = null,
      drag: [number, number] | null = null,
      moved = false,
      visible = true;
    const motion = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
    const say = (el: HTMLElement | null, text: string, at?: [number, number] | null) => {
      if (!el) return;
      el.hidden = !text;
      if (el.textContent !== text) el.textContent = text;
      if (text && at) {
        const half = el.offsetWidth / 2 + 6;
        el.style.left = `${Math.max(half, Math.min(box.clientWidth - half, at[0]))}px`;
        el.style.top = `${Math.max(30, at[1])}px`;
      }
    };
    const loop = (t: number) => {
      if (dead) return;
      raf = requestAnimationFrame(loop);
      const still = now.current.paused || !!motion?.matches,
        S = scene.current;
      // nothing moves when paused: two pictures a second follow the clock and the hour's light
      if (!S || !visible || t - drawn < (still ? 500 : 15)) return;
      const dt = Math.min(0.1, (t - last) / 1000);
      last = drawn = t;
      const s = game(),
        { input, local, off } = sceneInput(s, now.current.officeId, now.current.home, still, now.current.sub);
      S.frame(input, dt);
      say(closed.current, input.working ? "" : closedText(s, local));
      const ten = off ? officeTenant(off) : null;
      say(
        tenant.current,
        ten
          ? ten.whole
            ? tr("Let to {{who}} · {{desks}} desks", { who: ten.who, desks: ten.desks })
            : tr("{{desks}} desks sublet to {{who}}", { desks: ten.desks, who: ten.who })
          : "",
        ten ? S.tenantAt() : null,
      );
      const p = hover ? s.people.find((q) => q.id === hover) : undefined;
      if (!p) say(tip.current, "");
    };
    const size = () => scene.current?.resize(box.clientWidth, box.clientHeight, Math.min(2, window.devicePixelRatio || 1));
    void import("./officeScene")
      .then((m) => m.OfficeScene.create(cv))
      .then(
        (S) => {
          if (dead) return S.destroy();
          scene.current = S;
          size();
          raf = requestAnimationFrame(loop);
        },
        () => !dead && setFailed(true),
      );
    const ro = new ResizeObserver(size),
      io = new IntersectionObserver(([e]) => (visible = e.isIntersecting));
    ro.observe(box);
    io.observe(box);
    const point = (e: PointerEvent): [number, number] => {
      const r = cv.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    };
    const move = (e: PointerEvent) => {
      const S = scene.current;
      if (!S) return;
      if (drag) {
        if (Math.hypot(e.clientX - drag[0], e.clientY - drag[1]) > 3) moved = true;
        S.panBy(e.clientX - drag[0], e.clientY - drag[1]);
        drag = [e.clientX, e.clientY];
      }
      const h = S.at(...point(e)),
        s = game(),
        p = h && s.people.find((q) => q.id === h.id);
      hover = p ? p.id : null;
      cv.style.cursor = p ? "pointer" : S.zoom > 1 ? "grab" : "default";
      if (h && p) {
        const mood = moodOf(s, p);
        say(tip.current, `${p.founder ? tr("You") : p.name} · ${titleOf(p)}${mood ? " · " + tr(mood) : ""}`, [h.x, h.y]);
      }
    };
    const down = (e: PointerEvent) => {
      moved = false;
      if ((scene.current?.zoom ?? 1) > 1) {
        drag = [e.clientX, e.clientY];
        cv.setPointerCapture(e.pointerId);
      }
      move(e); // a tap has no hover before it
    };
    const up = () => (drag = null);
    const leave = () => (hover = null);
    const click = () => {
      if (hover && !moved) now.current.onPerson?.(hover);
    };
    cv.addEventListener("pointermove", move);
    cv.addEventListener("pointerdown", down);
    cv.addEventListener("pointerup", up);
    cv.addEventListener("pointercancel", up);
    cv.addEventListener("pointerleave", leave);
    cv.addEventListener("click", click);
    return () => {
      dead = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      scene.current?.destroy();
      scene.current = null;
    };
  }, []);
  const zoomTo = (z: number) => {
    scene.current?.setZoom(z);
    setZoom(scene.current?.zoom ?? 1);
  };
  return (
    <div className="office" ref={host}>
      <canvas
        ref={canvas}
        role="img"
        aria-label={
          label ??
          tr(
            "Isometric view of your workplace: people at their desks with their equipment. Screens glow green in flow, amber when stuck, red when burning out. Hover a person to see who it is.",
          )
        }
      />
      {failed && <p className="officemsg">{tr("This browser can't draw the office: turn on hardware acceleration (WebGL).")}</p>}
      <div className="officetip" ref={tip} hidden />
      <div className="officetip tenant" ref={tenant} hidden />
      <div className="officemsg" ref={closed} hidden />
      <div className="officezoom" role="group" aria-label={tr("Zoom")}>
        <button type="button" onClick={() => zoomTo(zoom * 1.4)} disabled={zoom >= 5} aria-label={tr("Zoom in")}>
          <Icon name="plus" size={15} />
        </button>
        <button type="button" onClick={() => zoomTo(zoom / 1.4)} disabled={zoom <= 1} aria-label={tr("Zoom out")}>
          <Icon name="minus" size={15} />
        </button>
      </div>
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
