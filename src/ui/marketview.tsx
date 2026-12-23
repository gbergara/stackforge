import { tr, perLang } from "../i18n";
// [M122] Ways to look at any market of listings (offices, homes, investments).
export type MarketView = "all" | "hot" | "value" | "yield" | "cheap" | "big" | "new" | "ends";
const VIEWS: [MarketView, string, string][] = perLang(() => [
  ["all", tr("All"), tr("Everything here")],
  ["hot", tr("🔥 Hot deals"), tr("Motivated sellers and off-market finds, well under market; they go fast")],
  ["value", tr("Best value"), tr("Cheapest against the going rate of their own city")],
  ["yield", tr("Best yield"), tr("Highest rent for the price, if you let it out")],
  ["cheap", tr("Cheapest"), tr("Lowest price or rent")],
  ["big", tr("Biggest"), tr("Most space")],
  ["new", tr("Newest"), tr("Just listed")],
  ["ends", tr("Ending soon"), tr("Gone in a few days")],
]);
export function MarketViews({ cur, set, hot, only }: { cur: MarketView; set: (v: MarketView) => void; hot?: number; only?: MarketView[] }) {
  return (
    <div className="seg" role="group" aria-label={tr("Market view")} style={{ flexWrap: "wrap" }}>
      {VIEWS.filter(([k]) => !only || only.includes(k)).map(([k, l, t]) => (
        <button key={k} title={t} aria-pressed={cur === k} onClick={() => set(k)}>
          {l}
          {k === "hot" && hot ? ` (${hot})` : ""}
        </button>
      ))}
    </div>
  );
}
/** Filter and sort a list for a view; the accessors say how to read each listing. */
export function sortView<T>(
  xs: T[],
  v: MarketView,
  a: {
    hot: (x: T) => number;
    value: (x: T) => number;
    price: (x: T) => number;
    size: (x: T) => number;
    yld?: (x: T) => number;
    since: (x: T) => number;
    ends: (x: T) => number;
  },
): T[] {
  const ys = v === "hot" ? xs.filter((x) => a.hot(x) > 0) : [...xs];
  const by: Record<MarketView, (p: T, q: T) => number> = {
    all: (p, q) => a.hot(q) - a.hot(p) || a.ends(p) - a.ends(q),
    hot: (p, q) => a.hot(q) - a.hot(p),
    value: (p, q) => a.value(p) - a.value(q),
    yield: (p, q) => (a.yld?.(q) ?? 0) - (a.yld?.(p) ?? 0),
    cheap: (p, q) => a.price(p) - a.price(q),
    big: (p, q) => a.size(q) - a.size(p),
    new: (p, q) => a.since(q) - a.since(p),
    ends: (p, q) => a.ends(p) - a.ends(q),
  };
  return ys.sort(by[v]);
}
