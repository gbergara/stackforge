import { SortableTable } from "../SortableTable";
import { tr } from "../../i18n";
import { useState } from "react";
import { fmtK, year, type GameState } from "../../engine";
import { sumO } from "../../engine/ledger";

type Y = {
  y: number;
  rev: Record<string, number>;
  exp: Record<string, number>;
  capex: number;
  fin: number;
  cash?: number;
  heads?: number;
  months: number;
  open?: boolean;
};
/** Group closed months (and this month so far) by calendar year. */
function years(s: GameState): Y[] {
  const out = new Map<number, Y>();
  const add = (y: number, b: GameState["books"], m?: { cash?: number; heads?: number }, open = false) => {
    const e = out.get(y) ?? { y, rev: {}, exp: {}, capex: 0, fin: 0, months: 0 };
    for (const [k, v] of Object.entries(b.rev)) e.rev[k] = (e.rev[k] ?? 0) + v;
    for (const [k, v] of Object.entries(b.exp)) e.exp[k] = (e.exp[k] ?? 0) + v;
    e.capex += b.capex ?? 0;
    e.fin += b.fin ?? 0;
    e.months++;
    if (m?.cash != null) e.cash = m.cash;
    if (m?.heads != null) e.heads = m.heads;
    if (open) e.open = true;
    out.set(y, e);
  };
  for (const m of s.monthly) add(+m.label.slice(-4), m.books, m);
  add(year(s), s.books, { cash: Math.round(s.cash), heads: s.people.filter((p) => !p.founder).length }, true);
  return [...out.values()].sort((a, b) => a.y - b.y);
}
const top = (k: string) => k.split("|")[0];
const group = (o: Record<string, number>) => {
  const g: Record<string, number> = {};
  for (const [k, v] of Object.entries(o)) g[top(k)] = (g[top(k)] ?? 0) + v;
  return g;
};

/** Finance → Profit & loss: the year-by-year table. */
export function Years({ s }: { s: GameState }) {
  const ys = years(s).filter((y) => sumO(y.rev) || sumO(y.exp) || y.capex);
  const [view, setView] = useState<"sum" | "in" | "out">("sum");
  if (!ys.length) return null;
  const head = (
    <tr>
      <th>{tr("Line")}</th>{" "}
      {ys.map((y) => (
        <th key={y.y} className="r">
          {y.y}
          {y.open ? <span className="dim tiny"> {tr("so far")}</span> : ""}
        </th>
      ))}
    </tr>
  );
  const row = (l: string, f: (y: Y) => number | undefined, cls = "", b = false, tip?: string) => (
    <tr data-fixed={l === "Total in" || l === "Total out"} title={tip}>
      <td className={b ? "" : "mute"}>{b ? <b>{l}</b> : l}</td>
      {ys.map((y) => {
        const v0 = f(y),
          v = v0 == null ? v0 : Math.abs(v0) < 0.5 ? 0 : v0;
        return (
          <td
            data-sort={v}
            key={y.y}
            className={"r num " + (typeof cls === "string" && cls === "pl" ? ((v ?? 0) >= 0 ? "good" : "bad") : cls)}
          >
            {v == null ? "—" : b ? <b>{fmtK(v)}</b> : fmtK(v)}
          </td>
        );
      })}
    </tr>
  );
  const cats = (side: "rev" | "exp") =>
    [...new Set(ys.flatMap((y) => Object.keys(group(y[side]))))].sort(
      (a, b) => ys.reduce((t, y) => t + (group(y[side])[b] ?? 0), 0) - ys.reduce((t, y) => t + (group(y[side])[a] ?? 0), 0),
    );
  return (
    <div className="card pad0 scroll">
      <div className="row between" style={{ padding: "12px 14px 0" }}>
        <h3>{tr("Year by year")}</h3>
        <div className="seg" role="group" aria-label={tr("View")}>
          {(
            [
              ["sum", tr("Summary")],
              ["in", tr("What came in")],
              ["out", tr("What went out")],
            ] as const
          ).map(([k, l]) => (
            <button key={k} aria-pressed={view === k} onClick={() => setView(k)}>
              {l}
            </button>
          ))}
        </div>
      </div>
      <SortableTable className="table">
        <thead>{head}</thead>
        <tbody>
          {view === "sum" && (
            <>
              {row(tr("Revenue"), (y) => sumO(y.rev), "good", true)}
              {row(tr("Costs"), (y) => -sumO(y.exp), "", true, tr("Everything booked as a cost, including corporate tax and depreciation"))}
              {row(tr("Profit"), (y) => sumO(y.rev) - sumO(y.exp), "pl", true)}
              <tr>
                <td className="mute">{tr("Margin")}</td>
                {ys.map((y) => {
                  const r = sumO(y.rev),
                    p = r - sumO(y.exp);
                  return (
                    <td key={y.y} className={"r num " + (p >= 0 ? "good" : "bad")}>
                      {r ? `${Math.round((p / r) * 100)}%` : "—"}
                    </td>
                  );
                })}
              </tr>
              {row(tr("Corporate tax paid"), (y) => -(y.exp["Taxes|Corporate tax"] ?? 0))}
              {row(tr("Depreciation (not cash)"), (y) => -(y.exp["Office|Depreciation (non-cash)"] ?? 0))}
              {row(
                tr("Investments (equipment, renovations, property)"),
                (y) => -y.capex,
                "",
                false,
                tr("Spent on things that last: not a cost in the year, depreciated over time"),
              )}
              {row(tr("Loans and investors (net)"), (y) => y.fin, "", false, tr("Money borrowed or raised, minus repayments"))}
              {row(tr("Cash at year end"), (y) => y.cash)}
              <tr>
                <td className="mute">{tr("Employees at year end")}</td>
                {ys.map((y) => (
                  <td key={y.y} className="r num">
                    {y.heads ?? "—"}
                  </td>
                ))}
              </tr>
            </>
          )}
          {view === "in" && (
            <>
              {cats("rev").map((c) => row(c, (y) => group(y.rev)[c] ?? 0))}
              {row(tr("Total in"), (y) => sumO(y.rev), "good", true)}
            </>
          )}
          {view === "out" && (
            <>
              {cats("exp").map((c) => row(c, (y) => -(group(y.exp)[c] ?? 0)))}
              {row(tr("Total out"), (y) => -sumO(y.exp), "", true)}
            </>
          )}
        </tbody>
      </SortableTable>
      <p className="dim tiny" style={{ padding: "0 14px 10px", margin: 0 }}>
        {tr(
          "{{v0}}Profit = revenue − costs (accounting, before you pay yourself dividends). Investments and loans move cash but aren't profit or loss.{{v1}}",
          {
            v0: ys.some((y) => y.open)
              ? tr("{{v0}} so far: {{months}} month{{v2}} including this one. ", {
                  v0: year(s),
                  months: ys[ys.length - 1].months,
                  v2: ys[ys.length - 1].months === 1 ? "" : "s",
                })
              : "",
            v1: view !== "sum" ? tr(" Click Summary for the totals.") : "",
          },
        )}
      </p>
    </div>
  );
}
