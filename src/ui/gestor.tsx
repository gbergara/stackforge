import { SortableTable } from "./SortableTable";
// [M147] Choose who files your tax returns: an outside accountant per job, or you.
import { tr, tx } from "../i18n";
import type { GameState } from "../engine";
import { fmt$ } from "../engine";
import { accountants } from "../engine/gestoria";
import { filingOf } from "../engine/data/gestorias";
import { dispatch } from "./store";

export function GestorPicker({ s }: { s: GameState }) {
  const { cc, days, yearlyDays, wrong, finance: fin, firms } = accountants(s),
    f = filingOf(cc),
    cur = firms.find((g) => g.id === s.gestor);
  return (
    <div className="card stack" style={{ gap: 8 }}>
      <div className="cardh">
        <h3>{tr("Who files your tax returns")}</h3>
        <span className="small mute">{fin ? tr("Your Finance team does it") : cur ? tx(cur.name) : tr("You do")}</span>
      </div>
      <p className="small mute">
        {tr(
          "{{ret}}: {{n}} a year to {{office}}, plus a yearly return. Doing it yourself takes about {{d}} working days each time ({{y}} for the yearly one).",
          { n: f.per.length, ret: tx(f.ret), office: tx(f.office), d: days, y: yearlyDays },
        )}
      </p>
      <div className="card pad0 scroll">
        <SortableTable className="table">
          <caption className="sr-only">{tr("Accountants you can hire")}</caption>
          <thead>
            <tr>
              <th>{tr("Accountant")}</th>
              <th className="r">{tr("Each return")}</th>
              <th className="r">{tr("Yearly return")}</th>
              <th className="r">{tr("Mistakes")}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            <tr aria-current={!cur ? "true" : undefined}>
              <td>
                <b>{tr("Do it yourself")}</b>
                <br />
                <span className="tiny mute">
                  {tr("Free, but each return takes your working days: you can't build or do client work on them. Mistakes are likelier.")}
                </span>
              </td>
              <td className="r num">{fmt$(0)}</td>
              <td className="r num">{fmt$(0)}</td>
              <td className="r num">
                {Math.round(wrong * 100)}%<br />
                <span className="tiny mute">{tr("your finance skill")}</span>
              </td>
              <td className="r">
                {!cur ? (
                  <span className="small">✓ {tr("Yours")}</span>
                ) : (
                  <button className="btn sm" onClick={() => dispatch({ t: "pickGestor", id: "" })}>
                    {tr("Do it myself")}
                  </button>
                )}
              </td>
            </tr>
            {firms.map((g) => (
              <tr key={g.id} aria-current={cur?.id === g.id ? "true" : undefined}>
                <td>
                  <b>{tx(g.name)}</b>
                  <br />
                  <span className="tiny mute">{tx(g.note)}</span>
                </td>
                <td className="r num">{fmt$(g.fee)}</td>
                <td className="r num">{fmt$(g.yearly)}</td>
                <td className="r num">{Math.round(g.err * 100)}%</td>
                <td className="r">
                  {cur?.id === g.id ? (
                    <span className="small">✓ {tr("Yours")}</span>
                  ) : (
                    <button
                      className="btn sm"
                      onClick={() => dispatch({ t: "pickGestor", id: g.id })}
                      aria-label={tr("Hire {{n}}", { n: g.name })}
                    >
                      {tr("Hire")}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </SortableTable>
      </div>
      {!s.company && <p className="tiny mute">{tr("An accountant can also register your company for you: faster, for a fee.")}</p>}
    </div>
  );
}
