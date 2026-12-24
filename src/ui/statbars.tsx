import { tx } from "../i18n/core";
// Spec sheets as bars: one row per stat, the bar's length is the value against the best/worst on offer,
// and its colour says whether that's good for you (green) or costs you (red), so a card reads at a glance.
export interface Stat {
  l: string;
  /** 0..1: how full the bar is */
  v: number;
  /** the number shown on the right */
  txt: string;
  /** true: more is better for you; false: more costs you; undefined: neutral */
  good?: boolean;
  tip?: string;
}
const col = (s: Stat) => {
  if (s.good === undefined) return "var(--acc)";
  const g = s.good ? s.v : 1 - s.v; // how good it is for you
  return g >= 0.66 ? "var(--good)" : g >= 0.33 ? "var(--warn)" : "var(--bad)";
};
export function StatBars({ stats, compact }: { stats: Stat[]; compact?: boolean }) {
  return (
    <div className={"sbars" + (compact ? " compact" : "")}>
      {stats.map((s) => (
        <div key={s.l} className="sbar" title={s.tip ?? `${tx(s.l)}: ${s.txt}`}>
          <span className="sbl">{tx(s.l)}</span>
          <span className="sbt">
            <i style={{ width: `${Math.max(3, Math.min(1, s.v) * 100)}%`, background: col(s) }} />
          </span>
          <span className="sbv num">{tx(s.txt)}</span>
        </div>
      ))}
    </div>
  );
}
/** Scale x between lo and hi to 0..1. */
export const scale = (x: number, lo: number, hi: number) => (hi === lo ? 0.5 : Math.max(0, Math.min(1, (x - lo) / (hi - lo))));
