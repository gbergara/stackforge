// [#29] World → Your legacy: the score, the ways to end the story, and the company's timeline.
import { tr } from "../i18n";
import { fmt$, type GameState } from "../engine";
import { shortDate } from "../engine";
import { year } from "../engine/core";
import { endingsOpen, endingLabels, legacy, myPct, companyValue, story, type EndingKind } from "../engine/ending";
import { dispatch } from "./store";
import { Kpi, Pill } from "./kit";

const WHY = (): Record<EndingKind, string> => ({
  ipo: tr("Your company is listed: hand it to the market and step down."),
  top: tr("A year as the world's biggest software company: leave on top."),
  sale: tr("A buyer's offer for the whole company is on the table."),
  retire: tr("Stop here and keep what you have built."),
});

export function Legacy({ s }: { s: GameState }) {
  const L = legacy(s),
    open = endingsOpen(s),
    E = endingLabels(),
    W = WHY(),
    items = story(s);
  return (
    <div className="grid g2" style={{ alignItems: "start" }}>
      <div className="stack" style={{ gap: 14 }}>
        <div className="card stack" style={{ gap: 8 }}>
          <div className="cardh">
            <h3>{tr("Your legacy")}</h3>
            {s.ended && <Pill k="good">{tr("The end: {{v0}}", { v0: E[s.ended.k] })}</Pill>}
          </div>
          <div className="kpis">
            <Kpi l={tr("Legacy score")} v={fmt$(s.ended?.score ?? L.score)} sub={tr("in {{y}} euros", { y: L.from })} />
            <Kpi l={tr("Personal net worth")} v={fmt$(s.ended?.worth ?? L.worth)} />
            <Kpi l={tr("Your stake")} v={fmt$(s.ended?.stake ?? L.stake)} sub={s.company ? `${Math.round(myPct(s) * 100)}%` : undefined} />
          </div>
          <p className="dim tiny">
            {tr(
              "Score = your net worth + your share of the company, turned into the euros of the year you started (prices rise 2.5% a year), so careers from different decades compare.",
            )}
          </p>
        </div>
        {!s.ended && (
          <div className="card stack" style={{ gap: 8 }}>
            <h3>{tr("End your story")}</h3>
            {open.map((k) => (
              <div key={k} className="row between small" style={{ gap: 8 }}>
                <span>
                  <b>{E[k]}</b> <span className="mute">{W[k]}</span>
                </span>
                <button type="button" className="btn sm" onClick={() => dispatch({ t: "endGame", k })}>
                  {k === "sale" && s.saleCo ? tr("Accept {{v0}}", { v0: fmt$(s.saleCo.price) }) : E[k]}
                </button>
              </div>
            ))}
            {s.company && !s.saleCo && (
              <div className="row between small" style={{ gap: 8 }}>
                <span className="mute">
                  {s.saleCoAt
                    ? tr("A banker is looking for buyers.")
                    : tr("Worth about {{v0}} today. A banker can look for a buyer for all of it.", { v0: fmt$(companyValue(s)) })}
                </span>
                {!s.saleCoAt && (
                  <button type="button" className="btn sm" onClick={() => dispatch({ t: "exploreSale" })}>
                    {tr("Look for a buyer")}
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
      <div className="card stack" style={{ gap: 4 }}>
        <h3>{tr("The story so far")}</h3>
        {items.length ? (
          <ol className="stack small" style={{ gap: 2, margin: 0, paddingLeft: 18 }}>
            {items.map((x, i) => (
              <li key={`${x.d}-${i}`}>
                <span className="dim">
                  {shortDate(s, x.d)} {year(s, x.d)}
                </span>{" "}
                {x.t}
              </li>
            ))}
          </ol>
        ) : (
          <p className="mute small">{tr("Nothing yet: your story starts with your first product or company.")}</p>
        )}
      </div>
    </div>
  );
}
