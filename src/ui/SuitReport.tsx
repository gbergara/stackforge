// [#252] A rival lawsuit report: the decision, dates and every euro it cost.
import { suitBreakdown, type Suit } from "../engine/founders";
import { fmt$, shortDate, year, type GameState } from "../engine";
import { tr } from "../i18n";
import { Pill } from "./kit";
import { dispatch } from "./store";

const statusOf = (x: Suit): [string, string] => {
  if (x.outcome === "settled") return [tr("Settled"), ""];
  if (x.outcome === "won") return [tr("Won"), "good"];
  if (x.outcome === "lost") return [tr("Lost"), "bad"];
  if (x.outcome === "default") return [tr("Lost by default"), "bad"];
  if (x.ends != null) return [tr("In court"), "warn"];
  return [tr("Awaiting your answer"), "warn"];
};

const dateOf = (s: GameState, d: number) => `${shortDate(s, d)} ${year(s, d)}`;

/** Full lawsuit record, reused on the Legal page, the product Market tab and Finance. */
export function SuitReport({ s, x }: { s: GameState; x: Suit }) {
  const b = suitBreakdown(s, x),
    [status, tone] = statusOf(x),
    totalLabel = x.outcome === "won" ? tr("Net cost") : x.done == null ? tr("Paid so far") : tr("Total cost");
  const detail =
    x.outcome === "settled"
      ? tr("Settled on {{date}} for {{amount}}.", { date: dateOf(s, x.done ?? x.filed), amount: fmt$(x.demand) })
      : x.outcome === "won"
        ? tr("Won on {{date}}: the court dismissed the claim.", { date: dateOf(s, x.done ?? x.filed) })
        : x.outcome === "lost"
          ? tr("Lost on {{date}}: {{damages}} in damages and {{costs}} in costs.", {
              date: dateOf(s, x.done ?? x.filed),
              damages: fmt$(b.damages),
              costs: fmt$(b.costs),
            })
          : x.outcome === "default"
            ? tr("Lost by default on {{date}}: nobody answered within 30 days.", { date: dateOf(s, x.done ?? x.filed) })
            : x.ends != null
              ? tr("Defended; verdict expected by {{date}}.", { date: dateOf(s, x.ends) })
              : tr("Answer by {{date}} or the court rules by default.", { date: dateOf(s, x.due) });
  const rows: [string, string][] = [
    [tr("Claimed"), fmt$(x.claim)],
    [tr("Settlement asked"), fmt$(x.demand)],
    ...(b.fees ? [[tr("Legal fees paid"), fmt$(b.fees)] as [string, string]] : []),
    ...(b.settlement ? [[tr("Settlement paid"), fmt$(b.settlement)] as [string, string]] : []),
    ...(b.damages ? [[tr("Damages"), fmt$(b.damages)] as [string, string]] : []),
    ...(b.costs ? [[tr("Opponent's costs"), fmt$(b.costs)] as [string, string]] : []),
    ...(b.awarded ? [[tr("Costs recovered"), fmt$(b.awarded)] as [string, string]] : []),
  ];
  return (
    <div className="stack" style={{ gap: 5 }}>
      <div className="row between small" style={{ gap: 8, alignItems: "flex-start", flexWrap: "wrap" }}>
        <div style={{ minWidth: 0 }}>
          <b>{x.rival}</b> <span className="mute">({x.founder})</span>
          <div className="tiny mute">{tr("{{product}} · filed {{date}}", { product: x.prod, date: dateOf(s, x.filed) })}</div>
        </div>
        <Pill k={tone}>{status}</Pill>
      </div>
      <p className="small" style={{ margin: 0 }}>
        {detail}
      </p>
      <div className="stack" style={{ gap: 2 }}>
        {rows.map(([k, v]) => (
          <div key={k} className="row between small">
            <span className="mute">{k}</span>
            <span className="num">{v}</span>
          </div>
        ))}
      </div>
      <div className="row between small" style={{ borderTop: "1px solid var(--line)", paddingTop: 4 }}>
        <b>{totalLabel}</b>
        <b className={"num " + (x.outcome === "won" ? "good" : "bad")}>{fmt$(b.total)}</b>
      </div>
    </div>
  );
}

/** Settle or defend an unanswered rival claim. */
export function SuitActions({ x }: { x: Suit }) {
  if (x.done != null || x.ends != null) return null;
  return (
    <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
      <button type="button" className="btn sm" onClick={() => dispatch({ t: "suit", id: x.id, a: "settle" })}>
        {tr("Settle · {{v0}}", { v0: fmt$(x.demand) })}
      </button>
      <button type="button" className="btn sm" onClick={() => dispatch({ t: "suit", id: x.id, a: "fight" })}>
        {tr("Defend · {{v0}}", { v0: fmt$(x.fees) })}
      </button>
    </div>
  );
}
