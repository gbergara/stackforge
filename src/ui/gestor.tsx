import { SortableTable } from "./SortableTable";
// [M147] Choose who files your tax returns: an outside accountant per job, or you.
import { tr, tx } from "../i18n";
import type { GameState } from "../engine";
import { fmt$ } from "../engine";
import { diyDays, diyErr, firmsNow, gestFee, myGestor } from "../engine/gestoria";
import { financeRuns } from "../engine/banks";
import { filingOf } from "../engine/data/gestorias";
import { hqCountry } from "../engine/ledger";
import { dispatch } from "./store";

export function GestorPicker({ s }: { s: GameState }) {
  const f = filingOf(s.company?.cc ?? hqCountry(s)),
    cur = myGestor(s),
    fin = financeRuns(s);
  return (
    <div className="card stack" style={{ gap: 8 }}>
      <div className="cardh">
        <h3>{tr("Who files your tax returns")}</h3>
        <span className="small mute">{fin ? tr("Your Finance team does it") : cur ? tx(cur.n) : tr("You do")}</span>
      </div>
      <p className="small mute">
        {tr(
          "{{ret}}: {{n}} a year to {{office}}, plus a yearly return. Doing it yourself takes about {{d}} working days each time ({{y}} for the yearly one).",
          { n: f.per.length, ret: tx(f.ret), office: tx(f.office), d: diyDays(s, "p"), y: diyDays(s, "y") },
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
                {Math.round(diyErr(s) * 100)}%<br />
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
            {firmsNow(s).map((g) => (
              <tr key={g.key} aria-current={cur?.key === g.key ? "true" : undefined}>
                <td>
                  <b>{tx(g.n)}</b>
                  <br />
                  <span className="tiny mute">{tx(g.note)}</span>
                </td>
                <td className="r num">{fmt$(gestFee(s, g, "p"))}</td>
                <td className="r num">{fmt$(gestFee(s, g, "y"))}</td>
                <td className="r num">{Math.round(g.err * 100)}%</td>
                <td className="r">
                  {cur?.key === g.key ? (
                    <span className="small">✓ {tr("Yours")}</span>
                  ) : (
                    <button
                      className="btn sm"
                      onClick={() => dispatch({ t: "pickGestor", id: g.key })}
                      aria-label={tr("Hire {{n}}", { n: g.n })}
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
