// [#98] Your personal account, as a bank shows it: the bank's colours and mark, your account number, the balance,
// your products at the bank (account, mortgage, loans, overdraft), and a statement with running balance.
import { useMemo, useState } from "react";
import type { GameState } from "../engine";
import { fmt$, shortDate } from "../engine";
import { dateLoc, dateOf } from "../engine/core";
import { tr, tx } from "../i18n/core";
import { banking } from "../engine/banks";
import { BANK_COLOR } from "../engine/data/banks";
import { accountNumber } from "../engine/bankAccount";
import { homeCc } from "../engine/data/offices";
import { pending, type Ptx } from "../engine/statement";
import { inkOn, Pill } from "./kit";
import { life, type MyMortgage } from "../engine/life";
import { say } from "../i18n/messages";
import { MortgagePay } from "./mortgagePay";

const PAGE = 6;
/** what a bank adds to the exchange rate, in percent (`ABROAD` in dzygar/game/src/banks.rs) */
const FX_MARKUP = 2;
const sg = (v: number) => (Math.abs(v) < 0.5 ? fmt$(0) : (v >= 0 ? "+" : "−") + fmt$(Math.abs(v)));
const initials = (n: string) => (n.match(/\p{Lu}|\b\p{Ll}/gu) ?? [n[0]]).slice(0, 2).join("").toUpperCase();
/** the colour a bank uses: its brand colour, or a steady one from its name */
export function bankColor(b: { id: string; n: string }) {
  if (BANK_COLOR[b.id]) return BANK_COLOR[b.id];
  let h = 0;
  for (const c of b.n) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `hsl(${h % 360} 45% 38%)`;
}
export function BankMark({ b, big }: { b: { id: string; n: string }; big?: boolean }) {
  const c = bankColor(b);
  return (
    <span className={"bankmark" + (big ? " big" : "")} style={{ background: c, color: inkOn(c) }} aria-hidden="true">
      {initials(b.n)}
    </span>
  );
}
/** the account header: bank, holder, number, balance */
export function BankHead({ s }: { s: GameState }) {
  const b = banking(s).mine,
    me = s.people.find((p) => p.founder)!,
    no = accountNumber(s, homeCc(s), b);
  return (
    <div className="bankhead" style={{ borderTopColor: bankColor(b) }}>
      <div className="row" style={{ gap: 10 }}>
        <BankMark b={b} big />
        <div className="stack" style={{ gap: 0 }}>
          <b>{tx(b.n)}</b>
          <span className="tiny mute">
            {tx(me.name)} · {no.label === "IBAN" ? "IBAN" : tr("Account")} <span className="num">{no.value}</span>
          </span>
        </div>
      </div>
    </div>
  );
}

/** what's coming in or out when the month is booked, and what the balance will be then */
export const PendingNote = ({ s }: { s: GameState }) => <PendingLine v={pending(s).reduce((a, [, x]) => a + x, 0)} bal={s.savings} />;
export function PendingLine({ v, bal }: { v: number; bal: number }) {
  if (Math.abs(v) < 0.5) return null;
  return (
    <p className="small mute" style={{ margin: 0 }}>
      {tr("Pending this month: {{v}} · balance after it: {{b}}", { v: sg(v), b: fmt$(bal + v) })}
    </p>
  );
}

/** your products at the bank: the account, home and property loans, a repayment plan, the overdraft */
export function BankProducts({ s }: { s: GameState }) {
  const B = banking(s),
    b = B.mine,
    mine = life(s).mortgages.filter((m) => m.bank.id === b.id),
    rows: { l: string; sub: string; v: string; bad?: boolean }[] = [];
  rows.push({
    l: tr("Current account"),
    // [Run 0.72.2] the arranged overdraft's limit, not only its rate: how far below zero you can go
    sub: tr("{{fee}} a month · overdraft up to {{limit}} at {{r}}% a year", {
      fee: fmt$(b.fee),
      limit: fmt$(B.limit),
      r: (b.od * 100).toFixed(1),
    }),
    v: fmt$(s.savings),
    bad: s.savings < 0,
  });
  const plan = s.pdebt?.plan;
  if (plan)
    rows.push({
      l: tr("Debt repayment plan"),
      sub: tr("{{pay}} a month · {{left}} months left", { pay: fmt$(plan.monthly), left: plan.months }),
      v: "−" + fmt$(plan.left),
      bad: true,
    });
  return (
    <section className="card stack" style={{ gap: 6 }} aria-label={tr("Your products at {{bank}}", { bank: b.n })}>
      <div className="cardh">
        <h3>{tr("Your products at {{bank}}", { bank: b.n })}</h3>
      </div>
      {rows.map((r) => (
        <div key={r.l} className="row between small">
          <span className="stack" style={{ gap: 0 }}>
            <b>{tx(r.l)}</b>
            <span className="tiny mute">{r.sub}</span>
          </span>
          <span className={"num" + (r.bad ? " bad" : "")}>{r.v}</span>
        </div>
      ))}
      {mine.map((m) => (
        <MortgageRow key={m.id} s={s} m={m} />
      ))}
    </section>
  );
}
/** [#111] a mortgage at its lender: what's left, and early repayment */
function MortgageRow({ s, m }: { s: GameState; m: MyMortgage }) {
  const L = m.loan;
  return (
    <div className="stack" style={{ gap: 4 }}>
      <div className="row between small">
        <span className="stack" style={{ gap: 0 }}>
          <b>{m.let ? tr("Buy-to-let mortgage · {{home}}", { home: say(m.home) }) : tr("Mortgage · {{home}}", { home: say(m.home) })}</b>
          <span className="tiny mute">
            {tr("{{pay}} a month at {{r}}% · {{left}} months left of {{all}}", {
              pay: fmt$(L.pay),
              r: (L.rate * 100).toFixed(2),
              left: L.left,
              all: L.months,
            })}
          </span>
        </span>
        <span className="num">−{fmt$(L.bal)}</span>
      </div>
      <details>
        <summary className="small">{tr("Repay early")}</summary>
        <MortgagePay s={s} m={m} />
      </details>
    </div>
  );
}
/** [#111] mortgages at banks other than yours: one card per lender */
export function OtherLenders({ s }: { s: GameState }) {
  const mine = banking(s).mine.id,
    by = new Map<string, MyMortgage[]>();
  for (const m of life(s).mortgages) if (m.bank.id !== mine) by.set(m.bank.id, [...(by.get(m.bank.id) ?? []), m]);
  return (
    <>
      {[...by.values()].map((ms) => (
        <section
          key={ms[0].bank.id}
          className="card stack"
          style={{ gap: 6 }}
          aria-label={tr("Your products at {{bank}}", { bank: tx(ms[0].bank.n) })}
        >
          <div className="cardh row" style={{ gap: 8 }}>
            <BankMark b={ms[0].bank} />
            <h3>{tr("Your products at {{bank}}", { bank: tx(ms[0].bank.n) })}</h3>
          </div>
          <div className="row between small">
            <span className="stack" style={{ gap: 0 }}>
              <b>{tr("Current account · for the repayments")}</b>
              <span className="tiny mute">{tr("{{fee}} a month", { fee: fmt$(ms[0].bank.fee) })}</span>
            </span>
          </div>
          {ms.map((m) => (
            <MortgageRow key={m.id} s={s} m={m} />
          ))}
        </section>
      ))}
      <AbroadCard s={s} />
    </>
  );
}
/** [#106] what living or owning abroad costs you at the bank each month */
function AbroadCard({ s }: { s: GameState }) {
  const c = banking(s);
  if (!c.living && !c.repay) return null;
  return (
    <section className="card stack" style={{ gap: 6 }} aria-label={tr("Across borders")}>
      <div className="cardh">
        <h3>{tr("Across borders")}</h3>
      </div>
      {c.living > 0 && (
        <div className="row between small">
          <span className="mute">{tr("Card payments in another currency ({{p}}% markup)", { p: FX_MARKUP })}</span>
          <span className="num">−{fmt$(c.living)}</span>
        </div>
      )}
      {c.repay > 0 && (
        <div className="row between small">
          <span className="mute">{tr("Mortgage repayments in another currency ({{p}}% markup)", { p: FX_MARKUP })}</span>
          <span className="num">−{fmt$(c.repay)}</span>
        </div>
      )}
      <span className="tiny mute">
        {tr(
          "Banks convert at their own rate. A local account where you live, or a neobank that converts at the interbank rate, avoids it (Change bank).",
        )}
      </span>
    </section>
  );
}

/** what a statement line says */
export function lineText(s: GameState, e: Pick<Ptx, "note" | "dd" | "k">): string {
  if (e.k === "rent") return tr("Rent from your tenant · {{home}}", { home: e.note });
  if (e.k === "pcost") return tr("Direct debit: fees, property tax, upkeep · {{home}}", { home: e.note });
  if (e.k === "pmort") return tr("Direct debit: mortgage · {{home}}", { home: e.note });
  if (e.k === "ptax") return tr("Tax on the rent · {{home}}", { home: e.note });
  if (e.k === "xto") return tr("Transfer to {{n}}", { n: e.note }); // [#118]
  if (e.k === "xfrom") return tr("Transfer from {{n}}", { n: e.note });
  if (e.k === "xfee") return tr("{{n}}: transfer fee", { n: e.note });
  if (!e.dd) return tx(e.note);
  const [k, name] = e.note.split("|");
  const own = s.home.own;
  switch (k) {
    case "living":
      return tr("Card payments: food, phone, going out");
    case "utilities":
      return tr("Direct debit: electricity, water, gas");
    case "housing":
      return own ? tr("Direct debit: mortgage, property tax and upkeep") : tr("Direct debit: rent");
    case "car":
      return s.car ? tr("Car: fuel, insurance, upkeep") : tr("Public transport pass");
    case "kids":
      return tr("Your children: food, clothes, school, childcare");
    case "partner":
      return tr("Transfer from your partner: half the home");
    case "pay":
      return tr("Transfer from {{company}}: your pay", { company: s.company?.name ?? "" });
    case "od":
      return tr("Overdraft interest");
    case "ads":
      return tr("{{name}}: ad revenue", { name });
    case "sub":
      return tr("{{name}}: subscriptions", { name });
    case "host":
      return tr("{{name}}: hosting", { name });
    default:
      return tr("Other movements");
  }
}
const monthKey = (s: GameState, day: number) => {
  const d = dateOf(s, day);
  return d.getFullYear() * 12 + d.getMonth();
};
const monthName = (s: GameState, day: number) => dateOf(s, day).toLocaleDateString(dateLoc(), { month: "long", year: "numeric" });

/** the statement: pending this month, then booked lines newest first, by month, with the running balance */
export function Statement({ s }: { s: GameState }) {
  const [dir, setDir] = useState<"all" | "in" | "out">("all"),
    [q, setQ] = useState(""),
    [month, setMonth] = useState<number | "all">("all"),
    [pages, setPages] = useState(1);
  const pend = pending(s);
  // running balance, newest first: today's balance, then step back line by line
  // biome-ignore lint/correctness/useExhaustiveDependencies: the game state is one object changed in place (store.ts), so the memo is keyed on fields that change; a new line, a day or a balance change
  const rows = useMemo(() => {
    let bal = s.savings;
    const from = s.stmtFrom ?? Infinity;
    const out: { e: Ptx; bal: number | null; m: number; text: string }[] = [];
    for (let i = s.ptx.length - 1; i >= 0; i--) {
      const e = s.ptx[i];
      out.push({ e, bal: e.day >= from ? bal : null, m: monthKey(s, e.day), text: lineText(s, e) });
      bal -= e.amt;
    }
    return out;
  }, [s.ptx.length, s.day, s.savings]);
  const months = [...new Set(rows.map((r) => r.m))];
  const shown = rows.filter(
    (r) =>
      (dir === "all" || (dir === "in" ? r.e.amt > 0 : r.e.amt < 0)) &&
      (month === "all" || r.m === month) &&
      (!q || r.text.toLowerCase().includes(q.toLowerCase())),
  );
  const byMonth = months.map((m) => ({ m, rows: shown.filter((r) => r.m === m) })).filter((g) => g.rows.length);
  // like a banking app: newest month open, six months at a time, older ones on request
  const filtering = !!q || dir !== "all" || month !== "all",
    visible = filtering ? byMonth : byMonth.slice(0, pages * PAGE);
  const csv = () => {
    const lines = [["Date", "Description", "Amount", "Balance"].join(",")].concat(
      shown.map((r) =>
        [shortDate(s, r.e.day), `"${r.text.replace(/"/g, '""')}"`, r.e.amt.toFixed(2), r.bal == null ? "" : r.bal.toFixed(2)].join(","),
      ),
    );
    return "data:text/csv;charset=utf-8," + encodeURIComponent(lines.join("\n"));
  };
  return (
    <section className="card stack" style={{ gap: 8 }} aria-label={tr("Statement")}>
      <div className="cardh">
        <h3>{tr("Statement")}</h3>
        <a className="btn sm ghost" href={csv()} download="statement.csv">
          {tr("Download CSV")}
        </a>
      </div>
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        <div className="seg" role="group" aria-label={tr("Money in or out")}>
          {(
            [
              ["all", tr("All")],
              ["in", tr("Money in")],
              ["out", tr("Money out")],
            ] as const
          ).map(([k, l]) => (
            <button key={k} aria-pressed={dir === k} onClick={() => setDir(k)}>
              {l}
            </button>
          ))}
        </div>
        <select
          aria-label={tr("Month")}
          value={String(month)}
          onChange={(e) => setMonth(e.target.value === "all" ? "all" : +e.target.value)}
        >
          <option value="all">{tr("All months")}</option>
          {months.map((m) => (
            <option key={m} value={m}>
              {monthName(s, rows.find((r) => r.m === m)!.e.day)}
            </option>
          ))}
        </select>
        <input
          type="search"
          placeholder={tr("Search")}
          aria-label={tr("Search the statement")}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>
      {pend.length > 0 && month === "all" && (
        <div className="stack" style={{ gap: 2 }}>
          <div className="eyebrow">{tr("Pending this month (booked on the last day)")}</div>
          {pend.map(([k, v]) => (
            <div key={k} className="row between small stmtrow">
              <span className="mute">{lineText(s, { note: k, dd: 1 })}</span>
              <span className={"num " + (v >= 0 ? "good" : "")}>{sg(v)}</span>
            </div>
          ))}
        </div>
      )}
      {visible.map((g, k) => {
        const tin = g.rows.filter((r) => r.e.amt > 0).reduce((a, r) => a + r.e.amt, 0),
          tout = g.rows.filter((r) => r.e.amt < 0).reduce((a, r) => a + r.e.amt, 0),
          close = g.rows[0].bal,
          name = monthName(s, g.rows[0].e.day);
        return (
          <details key={g.m} className="stmtmonth" open={k === 0 || filtering}>
            <summary>
              <b>{name}</b>
              <span className="tiny mute">
                {tr("in {{a}} · out {{b}}", { a: fmt$(tin), b: fmt$(-tout) })}
                {close != null && <> · {tr("balance {{v}}", { v: fmt$(Math.abs(close) < 0.5 ? 0 : close) })}</>}
              </span>
            </summary>
            <div className="scroll">
              <table className="table stmt">
                <caption className="sr-only">{tr("Statement: {{month}}", { month: name })}</caption>
                <thead>
                  <tr>
                    <th>{tr("Date")}</th>
                    <th>{tr("Description")}</th>
                    <th className="r">{tr("Amount")}</th>
                    <th className="r">{tr("Balance")}</th>
                  </tr>
                </thead>
                <tbody>
                  {g.rows.map((r, i) => (
                    <tr key={i}>
                      <td className="num tiny">{shortDate(s, r.e.day)}</td>
                      <td>
                        {tx(r.text)} {r.e.dd ? <Pill>{tr("monthly")}</Pill> : null}
                      </td>
                      <td className={"r num " + (r.e.amt >= 0 ? "good" : "")}>{sg(r.e.amt)}</td>
                      <td className={"r num" + (r.bal != null && r.bal <= -0.5 ? " bad" : "")}>
                        {r.bal == null ? "" : fmt$(Math.abs(r.bal) < 0.5 ? 0 : r.bal)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        );
      })}
      {visible.length < byMonth.length && (
        <button className="btn sm ghost" onClick={() => setPages(pages + 1)}>
          {tr("Show older months ({{n}} more)", { n: byMonth.length - visible.length })}
        </button>
      )}
      {!shown.length && <p className="small mute">{tr("No movements match.")}</p>}
      {s.stmtFrom != null && s.ptx.some((e) => e.day < s.stmtFrom!) && (
        <p className="tiny mute">
          {tr(
            "Before {{date}} the game only kept one-off payments: daily costs, and a product's income and hosting, are listed from then on, so earlier lines have no balance.",
            { date: shortDate(s, s.stmtFrom) },
          )}
        </p>
      )}
    </section>
  );
}
