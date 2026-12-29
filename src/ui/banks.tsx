import { SortableTable } from "./SortableTable";
// [M146] Choose a bank: for your personal account, or for the business account (Finance runs it once you have one).
import { tr, tx } from "../i18n";
import type { GameState } from "../engine";
import { fmt$ } from "../engine";
import { banksNow, bankFee, bizBank, financeRuns, knownBy, myBank } from "../engine/banks";
import { hqCountry } from "../engine/ledger";
import { cityById, homeCityOf } from "../engine/data/offices";
import { dispatch } from "./store";

const KIND = () => ({ bank: tr("Bank"), savings: tr("Savings bank"), online: tr("Online bank"), neo: tr("Mobile bank") });
/** [#366] what each kind of bank is good and bad for, when you need to borrow */
const LOANS = () => ({
  bank: tr("Lends companies up to €250,000 after a year of accounts"),
  savings: tr("Lends companies up to €60,000 after six months, slowly"),
  online: tr("Quick personal loans without an arrangement fee; nothing for companies"),
  neo: tr("Small personal loans in a day; nothing for companies"),
});
export function BankPicker({ s, who }: { s: GameState; who: "me" | "biz" }) {
  const biz = who === "biz",
    cc = biz ? hqCountry(s) : (cityById(homeCityOf(s))?.cc ?? "ES"),
    cur = biz ? bizBank(s) : myBank(s),
    K = KIND();
  const runs = biz && financeRuns(s) && s.bfin !== false;
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="row between">
        <span className="small">
          {tr("Your bank: {{n}}", { n: cur.n })} · <span className="mute">{tx(cur.note)}</span>
        </span>
        {biz &&
          financeRuns(s) &&
          (runs ? (
            <span className="small mute">{tr("Finance runs the business banking")}</span>
          ) : (
            <button className="btn sm ghost" onClick={() => dispatch({ t: "bankAuto" })}>
              {tr("Let Finance choose")}
            </button>
          ))}
      </div>
      <div className="card pad0 scroll">
        <SortableTable className="table">
          <caption className="sr-only">{biz ? tr("Banks for the business account") : tr("Banks for your personal account")}</caption>
          <thead>
            <tr>
              <th>{tr("Bank")}</th>
              <th>{tr("Kind")}</th>
              <th className="r">{tr("Fee a month")}</th>
              {!biz && <th className="r">{tr("Overdraft")}</th>}
              {biz && <th className="r">{tr("Opening")}</th>}
              <th className="r">{tr("Online since")}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {banksNow(s, cc).map((b) => (
              <tr key={b.id} aria-current={b.id === cur.id ? "true" : undefined}>
                <td>
                  <b>{tx(b.n)}</b>
                </td>
                <td className="small" title={LOANS()[b.kind]}>
                  {K[b.kind]}
                </td>
                <td className="r num">{fmt$(bankFee(s, b, biz))}</td>
                {!biz && <td className="r num">{Math.round(b.od * 100)}%</td>}
                {biz && <td className="r num">{tr("{{d}} days", { d: b.open })}</td>}
                <td data-sort={b.web ?? 0} className="r num">
                  {b.web ?? "—"}
                </td>
                <td className="r">
                  {b.id === cur.id ? (
                    <span className="small">✓ {tr("Yours")}</span>
                  ) : (
                    <button
                      className="btn sm"
                      disabled={runs}
                      title={runs ? tr("Finance runs the business banking") : undefined}
                      onClick={() => dispatch({ t: "pickBank", who, id: b.id })}
                      aria-label={tr("Move here: {{n}}", { n: b.n })}
                    >
                      {tr("Move here")}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </SortableTable>
      </div>
      <ul className="small mute" style={{ margin: 0, paddingLeft: 18 }}>
        {[...new Set(banksNow(s, cc).map((b) => b.kind))].map((k) => (
          <li key={k}>
            <b>{K[k]}</b>: {LOANS()[k]}
          </li>
        ))}
      </ul>
      <p className="small" style={{ margin: 0 }}>
        {knownBy(s, cur.id)
          ? tr("{{n}} knows you: it asks for less history when you want a loan. Moving your account starts that again.", { n: tx(cur.n) })
          : tr("Keep your account at one bank for six months and it gets to know you: loans need less history and are answered sooner.")}
      </p>
      <p className="tiny mute">
        {tr(
          "Fees and rates are typical for each kind of bank in its time, not the bank's exact tariff. Mergers move your account by themselves.",
        )}
      </p>
    </div>
  );
}
