// Card grids (.gear and the other auto-filling grids in SEL) are laid out with balanced rows: with room for 5 a row, 6 cards make 3 + 3, not 5 + 1.
// A greedy wrap leaves a lonely last row; the fix is the classic balanced-partition rule used by text layout
// ("minimum raggedness", Knuth & Plass 1981) in its simplest form for equal items: rows = ⌈n / max⌉, columns = ⌈n / rows⌉.
const MIN = 220,
  GAP = 10;
export function balancedCols(n: number, width: number, min = MIN, gap = GAP) {
  const max = Math.max(1, Math.floor((width + gap) / (min + gap)));
  if (n <= 0) return max;
  // a single row keeps normal-width cards; only wrapped rows are evened out
  const rows = Math.ceil(n / max);
  return rows === 1 ? max : Math.ceil(n / rows);
}
/** Every grid that wraps cards; each sets its smallest card width in --min (styles.css). */
export const SEL = ".gear,.gauto,.rec,.techs,.ptiles,.ahstars,.ahnotes,.lfgrid,.agrid,.bal"; // .kpis rows stretch to fill (auto-fit), so they stay as they are
function apply(el: HTMLElement) {
  const n = el.children.length,
    w = el.clientWidth;
  if (!w) return;
  const cs = getComputedStyle(el),
    min = parseFloat(cs.getPropertyValue("--min")) || MIN,
    gap = parseFloat(cs.columnGap) || 0;
  const c = balancedCols(n, w, min, gap),
    v = `repeat(${c}, minmax(0, 1fr))`;
  if (el.style.gridTemplateColumns !== v) el.style.gridTemplateColumns = v;
}
/** Watches the page and keeps every card grid balanced as cards come and go or the window resizes. */
export function balanceGrids(root: HTMLElement = document.body) {
  let raf = 0;
  const ro = new ResizeObserver((es) => es.forEach((e) => apply(e.target as HTMLElement)));
  const seen = new WeakSet<Element>();
  const scan = () => {
    raf = 0;
    root.querySelectorAll<HTMLElement>(SEL).forEach((el) => {
      if (!seen.has(el)) {
        seen.add(el);
        ro.observe(el);
      }
      apply(el);
    });
  };
  new MutationObserver(() => {
    if (!raf) raf = requestAnimationFrame(scan);
  }).observe(root, { childList: true, subtree: true });
  scan();
}
