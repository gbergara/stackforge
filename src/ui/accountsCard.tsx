// [#118] Your accounts: the main one and up to three more, transfers between them, and what each one pays.
import { useState } from "react";
import type { GameState } from "../engine/types";
import { fmt$, shortDate } from "../engine";
import { tr, tx } from "../i18n/core";
import { bankFee } from "../engine/banks";
import { CNAME, flag } from "../engine/data/people";
import { lets, label as propLabel } from "../engine/property";
import { MAX_ACCTS, acctBank, acctOf, openable, transferCost } from "../engine/accounts";
import { dispatch } from "./store";
import { BankMark, lineText } from "./bankAccount";

const sg = (v: number) => (Math.abs(v) < 0.5 ? fmt$(0) : (v >= 0 ? "+" : "−") + fmt$(Math.abs(v)));

export function AccountsCard({ s }: { s: GameState }) {
  const extra = s.paccts ?? [],
    main = acctOf(s, "main")!,
    all = [
      { id: "main", name: tr("{{n}} (main)", { n: main.bank.n }), cc: main.cc },
      ...extra.map((a) => ({ id: a.id, name: acctBank(s, a).n, cc: a.cc })),
    ],
    nameOf = (id: string) => all.find((x) => x.id === id) ?? all[0];
  const choices = openable(s),
    [pick, setPick] = useState(""),
    [from, setFrom] = useState("main"),
    [to, setTo] = useState(extra[0]?.id ?? "main"),
    [amt, setAmt] = useState(1000);
  const fa = acctOf(s, from),
    ta = acctOf(s, to),
    cost = fa && ta && from !== to && amt > 0 ? transferCost(s, fa, ta, amt) : null;
  const uses: { what: string; l: string }[] = [
    { what: "pay", l: s.company ? tr("Your pay from the company") : tr("Your salary") },
    { what: "living", l: tr("Living costs and the home you live in") },
    ...lets(s).map((p) => ({ what: p.id, l: tr("Rent and bills · {{home}}", { home: propLabel(p) }) })),
  ];
  const routeOf = (what: string) => (what === "pay" || what === "living" ? s.route?.[what] : s.route?.props?.[what]) ?? "main";
  return (
    <section className="card stack" style={{ gap: 8 }} aria-label={tr("Your accounts")}>
      <div className="cardh">
        <h3>{tr("Your accounts")}</h3>
      </div>
      <div className="stack" style={{ gap: 4 }}>
        <div className="row between small">
          <span className="row" style={{ gap: 6 }}>
            <BankMark b={main.bank} />
            <span>
              {flag(main.cc)} {tr("{{n}} (main)", { n: main.bank.n })}
            </span>
          </span>
          <b className="num">{fmt$(s.savings)}</b>
        </div>
        {extra.map((a) => {
          const b = acctBank(s, a);
          return (
            <details key={a.id} className="stack">
              <summary className="row between small">
                <span className="row" style={{ gap: 6 }}>
                  <BankMark b={b} />
                  <span>
                    {flag(a.cc)} {tx(b.n)} <span className="tiny mute">{tr("{{fee}} a month", { fee: fmt$(bankFee(s, b, false)) })}</span>
                  </span>
                </span>
                <b className="num">{fmt$(a.bal)}</b>
              </summary>
              <table className="tbl small" aria-label={tr("Statement · {{bank}}", { bank: b.n })}>
                <tbody>
                  {a.tx.length === 0 && (
                    <tr>
                      <td className="mute">{tr("No movements yet.")}</td>
                    </tr>
                  )}
                  {a.tx
                    .slice(-12)
                    .reverse()
                    .map((e, i) => (
                      <tr key={i}>
                        <td className="num">{shortDate(s, e.day)}</td>
                        <td>{lineText(s, e)}</td>
                        <td className="num r">{sg(e.amt)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
              <button className="btn sm ghost" onClick={() => dispatch({ t: "closeAcct", id: a.id })}>
                {tr("Close this account · the balance goes to your main account")}
              </button>
            </details>
          );
        })}
      </div>

      {extra.length > 0 && (
        <div className="stack" style={{ gap: 4 }}>
          <b className="small">{tr("Transfer")}</b>
          <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
            <select aria-label={tr("From")} value={from} onChange={(e) => setFrom(e.target.value)}>
              {all.map((x) => (
                <option key={x.id} value={x.id}>
                  {tr("From: {{n}}", { n: `${flag(x.cc)} ${tx(x.name)}` })}
                </option>
              ))}
            </select>
            <select aria-label={tr("To")} value={to} onChange={(e) => setTo(e.target.value)}>
              {all.map((x) => (
                <option key={x.id} value={x.id}>
                  {tr("To: {{n}}", { n: `${flag(x.cc)} ${tx(x.name)}` })}
                </option>
              ))}
            </select>
            <input
              type="number"
              min={1}
              step={100}
              aria-label={tr("Amount (€)")}
              value={amt}
              onChange={(e) => setAmt(Number(e.target.value))}
              style={{ width: 110 }}
            />
            <button
              className="btn sm primary"
              disabled={!cost || (fa?.bal ?? 0) < amt + (cost?.total ?? 0)}
              onClick={() => dispatch({ t: "transfer", from, to, amt })}
            >
              {tr("Send")}
            </button>
          </div>
          {cost && (
            <span className="tiny mute">
              {cost.total
                ? tr("Costs {{v}}: conversion {{fx}}, cross-border charge {{wire}}.", {
                    v: fmt$(cost.total),
                    fx: fmt$(cost.fx),
                    wire: fmt$(cost.wire),
                  })
                : tr("Free: same currency and no cross-border charge.")}
            </span>
          )}
        </div>
      )}

      {extra.length > 0 && (
        <div className="stack" style={{ gap: 4 }}>
          <b className="small">{tr("What each account pays")}</b>
          {uses.map((u) => (
            <label key={u.what} className="row between small" style={{ gap: 8 }}>
              <span>{tx(u.l)}</span>
              <select value={routeOf(u.what)} onChange={(e) => dispatch({ t: "setRoute", what: u.what, id: e.target.value })}>
                {all.map((x) => (
                  <option key={x.id} value={x.id}>
                    {flag(x.cc)} {nameOf(x.id).name}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <span className="tiny mute">{tr("A direct debit the chosen account can't cover is taken from your main account.")}</span>
        </div>
      )}

      {extra.length < MAX_ACCTS && (
        <div className="stack" style={{ gap: 4 }}>
          <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
            <select aria-label={tr("Bank for a new account")} value={pick} onChange={(e) => setPick(e.target.value)}>
              <option value="">{tr("Open another account at…")}</option>
              {choices.map((c) => (
                <optgroup key={c.cc} label={`${flag(c.cc)} ${tr(CNAME[c.cc] ?? c.cc)}`}>
                  {c.banks.map((b) => (
                    <option key={c.cc + b.id} value={`${c.cc}|${b.id}`}>
                      {tr("{{n}} · {{fee}} a month", { n: b.n, fee: fmt$(bankFee(s, b, false)) })}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <button
              className="btn sm"
              disabled={!pick}
              onClick={() => {
                const [cc, bank] = pick.split("|");
                dispatch({ t: "openAcct", bank, cc });
                setPick("");
              }}
            >
              {tr("Open account")}
            </button>
          </div>
          <span className="tiny mute">
            {tr(
              "Banks open accounts where you live, where you own a home, and in your own country. Keep one at home and one where you live, and choose what each pays.",
            )}
          </span>
        </div>
      )}
    </section>
  );
}
