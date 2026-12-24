// [#33] Industries: who buys business software, how many of them there are, what they can pay, and the rules to sell
// there, as a reference before you pick a market.
import type { GameState } from "../../engine";
import { year } from "../../engine/core";
import { tr } from "../../i18n/core";
import { INDUSTRIES } from "../../engine/data/industries";
import { Bar } from "../kit";

export function Industries({ s }: { s: GameState }) {
  const y = year(s),
    maxShare = Math.max(...INDUSTRIES.map((i) => i.share)),
    maxVal = Math.max(...INDUSTRIES.map((i) => i.value));
  return (
    <>
      <div className="head slim">
        <div>
          <div className="eyebrow">{tr("Who buys business software")}</div>
          <h1>{tr("Industries")}</h1>
          <p className="mute small">
            {tr(
              "Share of companies and what they can spend (value added per company, against the average), EU-27 2022 (Eurostat): a reference for choosing who to build for.",
            )}
          </p>
        </div>
      </div>
      <div className="card">
        <table className="tbl">
          <thead>
            <tr>
              <th scope="col">{tr("Industry")}</th>
              <th scope="col">{tr("Share of companies")}</th>
              <th scope="col">{tr("Spending power")}</th>
              <th scope="col">{tr("Rules to sell there in {{y}}", { y })}</th>
            </tr>
          </thead>
          <tbody>
            {INDUSTRIES.map((i) => {
              const now = i.rules.filter((r) => r.from <= y);
              return (
                <tr key={i.id}>
                  <th scope="row">{tr(i.l)}</th>
                  <td style={{ minWidth: 140 }}>
                    <div className="row" style={{ gap: 6, alignItems: "center" }}>
                      <span className="num" style={{ minWidth: 44 }}>{`${(i.share * 100).toFixed(1)}%`}</span>
                      <Bar v={(100 * i.share) / maxShare} />
                    </div>
                  </td>
                  <td style={{ minWidth: 140 }}>
                    <div className="row" style={{ gap: 6, alignItems: "center" }}>
                      <span className="num" style={{ minWidth: 44 }}>{`${i.value.toFixed(2)}×`}</span>
                      <Bar v={(100 * i.value) / maxVal} />
                    </div>
                  </td>
                  <td className="small">
                    {now.length ? now.map((r) => <div key={r.l}>{tr(r.l)}</div>) : <span className="mute">{tr("None special")}</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
