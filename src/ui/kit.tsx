import { tr, tx } from "../i18n";
import { linkOf } from "./links";
import { peopleIn } from "../engine/core";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { GameState, Person } from "../engine";
import { Face, openPerson } from "./face";
import { fnv } from "../engine/rng";

const P = (d: string) => <path d={d} />;
export const ICONS: Record<string, ReactNode> = {
  overview: <>{P("M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z")}</>,
  work: <>{P("M4 8h16v11a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1zM9 8V5h6v3M4 13h16")}</>,
  research: <>{P("M9 3h6M10 3v6L5 19a1.5 1.5 0 0 0 1.3 2h11.4A1.5 1.5 0 0 0 19 19l-5-10V3M7.5 14h9")}</>,
  products: <>{P("M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5")}</>,
  team: <>{P("M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21c0-4 3-6 7-6s7 2 7 6M17 11a3 3 0 1 0 0-6M22 20c0-3-2-5-5-5")}</>,
  company: <>{P("M4 21V7l8-4 8 4v14M9 21v-5h6v5M8 10h.01M12 10h.01M16 10h.01M8 13h.01M16 13h.01")}</>,
  finance: <>{P("M4 20V10M10 20V4M16 20v-7M22 20H2")}</>,
  engine: (
    <>
      {P(
        "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
      )}
    </>
  ),
  inbox: <>{P("M4 4h16v12H15l-3 3-3-3H4z")}</>,
  mail: <>{P("M3 6h18v12H3zM3 7l9 6 9-6")}</>,
  menu: <>{P("M4 7h16M4 12h16M4 17h16")}</>,
  countries: (
    <>{P("M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z")}</>
  ),
  world: <>{P("M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3")}</>,
  life: <>{P("M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z")}</>,
  search: <>{P("M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM21 21l-4.3-4.3")}</>,
  pause: <>{P("M8 5v14M16 5v14")}</>,
  plus: <>{P("M12 5v14M5 12h14")}</>,
  minus: <>{P("M5 12h14")}</>,
  more: (
    <g fill="currentColor" stroke="none">
      <circle cx="5" cy="12" r="2" />
      <circle cx="12" cy="12" r="2" />
      <circle cx="19" cy="12" r="2" />
    </g>
  ),
  industries: <>{P("M3 21V10l6 4v-4l6 4V4h5v17zM8 17h.01M12 17h.01M16 17h.01")}</>,
};
// [#390] the Career screen reuses the work briefcase
ICONS.career = ICONS.work;
export function Icon({ name, size = 18 }: { name: string; size?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {ICONS[name]}
    </svg>
  );
}

const AVC = ["#ffb547", "#a78bfa", "#3fb6e8", "#ff8f6b", "#2fcf7f", "#f2c94c", "#ff6b9e", "#8fb3ff"];
/** `plain`: a picture only, for use inside another button or link (no nested controls, WCAG 4.1.2). */
/** Black or white text on a background colour (#rrggbb), whichever has the higher WCAG 2 contrast ratio. */
export function inkOn(bg: string) {
  const ch = (i: number) => {
    const c = parseInt(bg.slice(1 + 2 * i, 3 + 2 * i), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const L = 0.2126 * ch(0) + 0.7152 * ch(1) + 0.0722 * ch(2);
  return (L + 0.05) / 0.05 >= 1.05 / (L + 0.05) ? "#000" : "#fff";
}
export function Av({
  p,
  lg,
  xl,
  shirt,
  plain,
  className = "",
}: {
  p: Pick<Person, "name" | "founder"> & { id?: string; morale?: number };
  lg?: boolean;
  xl?: boolean;
  shirt?: string;
  plain?: boolean;
  className?: string;
}) {
  const bg = p.founder ? "var(--acc)" : AVC[fnv(p.name) % AVC.length];
  const cls = ("av face" + (lg ? " lg" : "") + (xl ? " xl" : "") + (p.id ? " click" : "") + (className ? " " + className : "")).trim();
  const inner = <Face name={p.name} morale={p.morale} shirt={shirt} />;
  return p.id && p.morale != null && !plain ? (
    <button
      type="button"
      className={cls}
      style={{ background: bg }}
      title={tr("{{v0}}: open card", { v0: p.founder ? tr("You") : p.name })}
      onClick={(e) => {
        e.stopPropagation();
        openPerson(p.id!);
      }}
    >
      {inner}
    </button>
  ) : (
    <span className={cls} style={{ background: bg }} title={plain ? undefined : p.name} aria-hidden={plain || undefined}>
      {inner}
    </span>
  );
}

export const Pill = ({ k = "", children, title }: { k?: string; children: ReactNode; title?: string }) => (
  <span className={"pill " + k} title={title}>
    {children}
  </span>
);
/** [#88] A dialog's backdrop: a click outside the dialog closes it, and Escape closes it from the keyboard. */
export function Backdrop({ close, style, children }: { close: () => void; style?: CSSProperties; children: ReactNode }) {
  // [Run4] Escape closes the dialog wherever focus is (a dialog the game opens itself doesn't hold focus);
  // with dialogs stacked, only the top one closes
  const me = useRef<HTMLDivElement>(null),
    shut = useRef(close);
  shut.current = close;
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const all = document.querySelectorAll(".overlay");
      if (all[all.length - 1] !== me.current) return;
      e.preventDefault();
      shut.current();
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a mouse shortcut on the backdrop; the dialog inside has its own close button and Escape
    // biome-ignore lint/a11y/useKeyWithClickEvents: the keyboard way is Escape, handled on the window above
    <div ref={me} className="overlay" style={style} onClick={(e) => e.target === e.currentTarget && close()}>
      {children}
    </div>
  );
}
/** Helper text with several separate points: one bullet each, not a line joined by dots. */
export const Hints = ({ items, className = "dim tiny" }: { items: string[]; className?: string }) => (
  <ul className={`hints ${className}`}>
    {items.map((x) => (
      <li key={x}>{x}</li>
    ))}
  </ul>
);
export const Bar = ({ v, c, title }: { v: number; c?: string; title?: string }) => (
  <div className="bar" title={title}>
    <i style={{ width: `${Math.max(0, Math.min(100, v))}%`, background: c }} />
  </div>
);
export const Kpi = ({ l, v, sub, c, onClick }: { l: string; v: ReactNode; sub?: ReactNode; c?: string; onClick?: () => void }) => (
  // biome-ignore lint/a11y/noStaticElementInteractions: when clickable it's a button (role, tabIndex, Enter and Space); otherwise plain text
  <div
    className={"kpi" + (onClick ? " click" : "")}
    onClick={onClick}
    onKeyDown={onClick ? (e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onClick()) : undefined}
    role={onClick ? "button" : undefined}
    tabIndex={onClick ? 0 : undefined}
    title={onClick ? tr("See what moves it") : undefined}
  >
    <span>{l}</span>
    <b style={{ color: c }}>{v}</b>
    {sub != null && (
      <small>
        {sub}
        {onClick ? " ›" : ""}
      </small>
    )}
  </div>
);
export function SkillBars({ sk }: { sk: number[] }) {
  const c = ["var(--info)", "var(--violet)", "var(--good)", "var(--warn)"];
  return (
    <span
      className="mbars"
      title={tr("Code {{v0}} · Design {{v1}} · Ops {{v2}} · Sales {{v3}}", {
        v0: sk[0].toFixed(0),
        v1: sk[1].toFixed(0),
        v2: sk[2].toFixed(0),
        v3: sk[3].toFixed(0),
      })}
    >
      {sk.map((v, i) => (
        <i key={i} style={{ ["--w" as string]: `${v}%`, ["--c" as string]: c[i] }} />
      ))}
    </span>
  );
}
export function Stars({ r }: { r: number }) {
  if (!r) return <span className="dim">{tr("no ratings")}</span>;
  return (
    <span title={tr("{{v0}} out of 5", { v0: r.toFixed(2) })}>
      <span className="stars">
        {"★".repeat(Math.round(r))}
        <span className="dim">{"★".repeat(5 - Math.round(r))}</span>
      </span>{" "}
      <span className="num">{r.toFixed(1)}</span>
    </span>
  );
}

export function Tabs<T extends string>({
  tabs,
  cur,
  set,
  disabled,
  groups,
}: {
  tabs: [T, ReactNode][];
  /** captions over runs of tabs, for screens with many: [caption, how many tabs it covers] */
  groups?: [string, number][];
  cur: T;
  set: (t: T) => void;
  /** reason a tab is off (focusable, aria-disabled, click ignored); keep it visible so the player knows it exists */
  disabled?: Partial<Record<T, ReactNode>>;
}) {
  const list = useRef<HTMLDivElement>(null);
  // on a phone the row scrolls sideways: bring the open tab into view without moving the page
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the open tab changes
  useEffect(() => {
    const el = list.current,
      on = el?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (el && on && el.scrollWidth > el.clientWidth) el.scrollLeft = on.offsetLeft - (el.clientWidth - on.offsetWidth) / 2;
  }, [cur]);
  const btn = ([k, l]: [T, ReactNode]) => {
    const why = disabled?.[k];
    return (
      <button
        key={k}
        role="tab"
        aria-selected={cur === k}
        aria-disabled={why ? "true" : undefined}
        title={why ? String(why) : undefined}
        onClick={() => {
          if (!why) set(k);
        }}
      >
        {l}
        {why && <span className="sr-only"> — {why}</span>}
      </button>
    );
  };
  let at = 0;
  return (
    <div className={"tabs" + (groups ? " grouped" : "")} role="tablist" ref={list}>
      {groups
        ? groups.map(([label, n]) => (
            <div key={label} className="tabgroup" role="presentation">
              <small>{label}</small>
              <div role="presentation">{tabs.slice(at, (at += n)).map(btn)}</div>
            </div>
          ))
        : tabs.map(btn)}
    </div>
  );
}
export function Seg<T extends string | number>({
  opts,
  cur,
  set,
  label,
}: {
  opts: [T, ReactNode][];
  cur: T;
  set: (v: T) => void;
  label: string;
}) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {opts.map(([v, l]) => (
        <button key={String(v)} aria-pressed={cur === v} onClick={() => set(v)}>
          {l}
        </button>
      ))}
    </div>
  );
}

/** Responsive line/area chart drawn at its own width. */
export function Chart({
  label,
  series,
  h = 160,
  fmt = (v: number) => String(Math.round(v)),
  labels,
  band,
  zero,
  lo,
  hi,
  xl,
}: {
  label?: string;
  series: { v: number[]; c: string; name: string; area?: boolean; dash?: boolean }[];
  h?: number;
  fmt?: (v: number) => string;
  labels?: [string, string];
  band?: { lo: number[]; hi: number[]; c: string };
  zero?: boolean;
  lo?: number;
  hi?: number;
  xl?: (i: number) => string;
}) {
  const [hov, setHov] = useState<number | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(600);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const all = [...series.flatMap((s) => s.v), ...(band ? [...band.lo, ...band.hi] : [])];
  const n = Math.max(2, ...series.map((s) => s.v.length));
  const max = hi ?? Math.max(1, ...all),
    min = lo ?? Math.min(0, ...all);
  // axis ticks: no two with the same label (a count from 0 to 1 would show "1" twice)
  const ticks = [min, (min + max) / 2, max].filter((t, i, a) => a.findIndex((u) => fmt(u) === fmt(t)) === i);
  // left margin fits the widest tick label (11px monospace ≈ 6.7px a character), so "702,237" keeps its digits
  const L = Math.max(48, Math.ceil(Math.max(...ticks.map((t) => String(fmt(t)).length)) * 6.7) + 10),
    B = labels ? 18 : 6,
    T = 8;
  const x = (i: number) => L + ((w - L - 6) * i) / (n - 1);
  const y = (v: number) => T + (h - T - B) * (1 - (v - min) / (max - min || 1));
  return (
    <div ref={ref}>
      <svg
        className="chart"
        width={w}
        height={h}
        viewBox={`0 0 ${w} ${h}`}
        role="img"
        aria-label={
          label ??
          tr("Chart: {{series}}", {
            series: series
              .filter((x) => x.v.length)
              .map((x) => tr("{{name}}, latest {{value}}", { name: x.name, value: fmt(x.v[x.v.length - 1]) }))
              .join("; "),
          })
        }
        onMouseLeave={() => setHov(null)}
        onMouseMove={(e) => {
          if (!xl) return;
          const r = e.currentTarget.getBoundingClientRect(),
            i = Math.round(((e.clientX - r.left - L) / Math.max(1, w - L - 6)) * (n - 1));
          setHov(i >= 0 && i < n ? i : null);
        }}
      >
        {ticks.map((t, i) => (
          <g key={i}>
            <line x1={L} x2={w - 6} y1={y(t)} y2={y(t)} stroke="var(--line)" />
            <text x={L - 6} y={y(t) + 4} textAnchor="end" fontSize="11" fill="var(--dim)" fontFamily="var(--fm)">
              {fmt(t)}
            </text>
          </g>
        ))}
        {band && band.lo.length > 1 && (
          <path
            d={
              band.hi.map((v, i) => `${i ? "L" : "M"}${x(i + n - band.hi.length).toFixed(1)} ${y(v).toFixed(1)}`).join(" ") +
              " " +
              band.lo
                .map((v, i) => [i, v] as const)
                .reverse()
                .map(([i, v]) => `L${x(i + n - band.lo.length).toFixed(1)} ${y(v).toFixed(1)}`)
                .join(" ") +
              " Z"
            }
            fill={band.c}
            opacity={0.14}
          />
        )}
        {zero && min < 0 && <line x1={L} x2={w - 6} y1={y(0)} y2={y(0)} stroke="var(--bad)" strokeDasharray="3 3" />}
        {series.map((s, k) => {
          if (s.v.length < 2) return null;
          const d = s.v.map((v, i) => `${i ? "L" : "M"}${x(i + n - s.v.length).toFixed(1)} ${y(v).toFixed(1)}`).join(" ");
          return (
            <g key={k}>
              {s.area && <path d={`${d} L${x(n - 1)} ${y(min)} L${x(n - s.v.length)} ${y(min)} Z`} fill={s.c} opacity={0.12} />}
              <path d={d} fill="none" stroke={s.c} strokeWidth={2} strokeDasharray={s.dash ? "5 4" : undefined} />
            </g>
          );
        })}
        {hov != null &&
          xl &&
          (() => {
            const X = x(hov),
              vals = series.map((q) => ({ q, v: q.v[hov - (n - q.v.length)] })).filter((o) => o.v != null),
              bw = 150,
              bx = X + bw + 12 > w ? X - bw - 8 : X + 8;
            return (
              <g pointerEvents="none">
                <line x1={X} x2={X} y1={T} y2={h - B} stroke="var(--dim)" strokeDasharray="2 3" />
                {vals.map((o) => (
                  <circle key={o.q.name} cx={X} cy={y(o.v)} r={3.5} fill={o.q.c} />
                ))}
                <rect x={bx} y={T} width={bw} height={18 + vals.length * 16} rx={6} fill="var(--panel2)" stroke="var(--line)" />
                <text x={bx + 8} y={T + 14} fontSize="11" fill="var(--dim)">
                  {xl(hov)}
                </text>
                {vals.map((o, k) => (
                  <text key={o.q.name} x={bx + 8} y={T + 30 + k * 16} fontSize="11" fill={o.q.c} fontFamily="var(--fm)">
                    {tx(o.q.name)}: {fmt(o.v)}
                  </text>
                ))}
              </g>
            );
          })()}
        {labels && (
          <>
            <text x={L} y={h - 3} fontSize="11" fill="var(--dim)">
              {labels[0]}
            </text>
            <text x={w - 6} y={h - 3} fontSize="11" fill="var(--dim)" textAnchor="end">
              {labels[1]}
            </text>
          </>
        )}
      </svg>
      {series.length > 1 && (
        <div className="legend">
          {series.map((s) => (
            <span key={s.name}>
              <i style={{ background: s.c }} />
              {tx(s.name)}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/** +x / −x, and no sign when it rounds to zero (never "−€0"). */
export const signed = (n: number, f: (n: number) => string) => {
  const t = f(Math.abs(n)).replace(/^−/, "");
  return (t === f(0).replace(/^−/, "") ? "" : n >= 0 ? "+" : "−") + t;
};
export const pct = (x: number) => `${Math.round(x * 100)}%`;
export type Go = (screen: string) => void;
export type Props = { s: GameState; go: Go };

/** A card opened from a list row, over the page. Esc or a click outside closes it. */
export function CardModal({ title, close, children, wide }: { title: string; close: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [close]);
  return (
    <Backdrop close={close} style={{ paddingTop: "6vh" }}>
      <div
        className="modal"
        role="dialog"
        aria-label={title}
        style={{ width: wide ? "min(1120px, 96vw)" : "min(760px, 96vw)", maxHeight: "88vh" }}
      >
        <div className="row between">
          <span className="dim tiny">{title}</span>
          <button className="btn sm ghost" aria-label={tr("Close")} onClick={close}>
            ✕
          </button>
        </div>
        {children}
      </div>
    </Backdrop>
  );
}

/** Links to the cards of the people a message is about. */
export function WhoLinks({ s, f }: { s: GameState; f: import("../engine").FeedItem }) {
  const ps = peopleIn(s, f);
  if (!ps.length) return null;
  return (
    <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
      {ps.map((p) => (
        <button
          key={p.id}
          className="btn sm ghost"
          style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
          onClick={() => dispatchEvent(new CustomEvent("sf:person", { detail: p.id }))}
          title={tr("Open {{name}}'s card", { name: p.name })}
        >
          <Av p={p} plain /> {tr("{{name}} · card ›", { name: p.name })}
        </button>
      ))}
    </div>
  );
}

/** Linkable tabs: the address keeps the screen and its open tabs (#team?tab=roles, #products?prod=p1&prodtab=security),
 * so a reload or a shared link opens the same place. replaceState: switching tabs doesn't fill the history. */
const noPage = typeof location === "undefined"; // rendered outside a browser (tests)
export const hashScreen = () => (noPage ? "" : location.hash.slice(1).split("?")[0]);
export const hashParam = (key: string) => (noPage ? null : new URLSearchParams(location.hash.split("?")[1] ?? "").get(key));
export function setHashParam(key: string, v: string | null) {
  if (noPage) return;
  const [sc, q] = location.hash.slice(1).split("?");
  const p = new URLSearchParams(q ?? "");
  if (v == null) p.delete(key);
  else p.set(key, v);
  const qs = p.toString();
  history.replaceState(history.state, "", `#${sc}${qs ? `?${qs}` : ""}`);
}
/** Deep links: a link stores the tabs it wants (sf.deep.<key>) and announces it; screens that use useDeepTab switch to it. */
const takeDeep = (key: string) => {
  const v = sessionStorage.getItem("sf.deep." + key);
  if (v) sessionStorage.removeItem("sf.deep." + key);
  return v;
};
export function useDeepTab<T extends string>(key: string, def: T): [T, (v: T) => void] {
  const [tab, setTab0] = useState<T>(() => (takeDeep(key) as T | null) ?? (hashParam(key) as T | null) ?? def);
  const setTab = (v: T) => {
    setTab0(v);
    setHashParam(key, v === def ? null : v);
  };
  useEffect(() => {
    const f = () => {
      const v = takeDeep(key);
      if (!v) return;
      setTab0(v as T);
      setHashParam(key, v === def ? null : v);
    };
    addEventListener("sf:deep", f);
    return () => removeEventListener("sf:deep", f);
  }, [key, def]);
  return [tab, setTab];
}
export function openDeep(go: string, tabs: Record<string, string> = {}, prod?: string) {
  for (const [k, v] of Object.entries(tabs)) sessionStorage.setItem("sf.deep." + k, v);
  if (prod) sessionStorage.setItem("sf.prod", prod);
  if (hashScreen() !== go) location.hash = go;
  setTimeout(() => dispatchEvent(new Event("sf:deep")), 0);
}
/** The button that takes you from a message to the place it's about. */
export function GoLink({ s, f }: { s: GameState; f: import("../engine").FeedItem }) {
  const l = linkOf(s, f);
  if (!l) return null;
  return (
    <button className="btn sm" onClick={() => openDeep(l.go, l.tabs, l.prod)}>
      {tx(l.l)} ›
    </button>
  );
}
