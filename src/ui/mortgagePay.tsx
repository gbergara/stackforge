// [#111] Repay part or all of a mortgage early: lower the payment (same end date) or shorten the term (same payment),
// with the early-repayment fee where the home is. Used on home cards and in Bank account.
import { useState } from "react";
import { tr, tx } from "../i18n/core";
import { fmtK } from "../engine/core";
import type { GameState } from "../engine/types";
import { repayAction, type MyMortgage } from "../engine/life";
import { dispatch } from "./store";

export function MortgagePay({ s, m }: { s: GameState; m: MyMortgage }) {
  const [amt, setAmt] = useState("1000"),
    [mode, setMode] = useState<"pay" | "term">("term");
  const L = m.loan,
    part = Math.min(+amt || 0, L.bal);
  return (
    <div className="stack" style={{ gap: 4 }}>
      <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
        <label className="field" style={{ width: 120 }}>
          <span className="lbl">{tr("Repay early (€)")}</span>
          <input type="number" min={0} step={1000} value={amt} onChange={(x) => setAmt(x.target.value)} />
        </label>
        <div className="seg" role="group" aria-label={tr("What to reduce")} style={{ alignSelf: "flex-end" }}>
          <button aria-pressed={mode === "pay"} onClick={() => setMode("pay")}>
            {tr("Lower payment")}
          </button>
          <button aria-pressed={mode === "term"} onClick={() => setMode("term")}>
            {tr("Shorter term")}
          </button>
        </div>
        <button
          className="btn sm"
          style={{ alignSelf: "flex-end" }}
          disabled={!(part > 0) || s.savings < part * (1 + m.fee)}
          onClick={() => dispatch(repayAction(m, part, mode))}
        >
          {tr("Pay {{v0}}", { v0: fmtK(part) })}
        </button>
        <button
          className="btn sm primary"
          style={{ alignSelf: "flex-end" }}
          disabled={s.savings < L.bal * (1 + m.fee)}
          onClick={() => dispatch(repayAction(m))}
        >
          {tr("All of it · {{v0}}", { v0: fmtK(L.bal * (1 + m.fee)) })}
        </button>
      </div>
      <span className="dim tiny">
        {m.fee > 0
          ? tr(
              "Early repayment fee {{v0}}% at {{bank}}. Lower payment keeps the end date; shorter term keeps the payment and saves more interest.",
              {
                v0: (m.fee * 100).toFixed(2),
                bank: tx(m.bank.n),
              },
            )
          : tr(
              "No early repayment fee at {{bank}}. Lower payment keeps the end date; shorter term keeps the payment and saves more interest.",
              {
                bank: tx(m.bank.n),
              },
            )}
      </span>
    </div>
  );
}
