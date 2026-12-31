import { say } from "../../i18n/messages";
import { cashPace } from "../../engine/runway";
import { dateLoc, dateOf, ownPct } from "../../engine/core";
import { investorInterest } from "../../engine/eras";
import { CompanyHistory } from "./CompanyHistory";
import { SortableTable } from "../SortableTable";
import { tr, tx } from "../../i18n";
import { Years } from "./Years";
import { useDeepTab } from "../kit";
import { kindLabels, outsideControl } from "../../engine/board";
import { BackOfficeCard, BudgetView } from "./Budget";
import { marketAt } from "../../engine/wages";
import { useState } from "react";
import { fmt$, fmtK, shortDate, year, type GameState } from "../../engine";
import { PendingLine } from "../bankAccount";
import { owedTotal } from "../../engine/contracts";
import { businessAssets, funds, pendingCash, sumO, profitStreak, bookLabel, ssLabel } from "../../engine/ledger";
import { credit, debt, debtService, isGuaranteed, lendersNow, loanLender, loanOffer, loanQuote, maxLoan, reqs } from "../../engine/finance";
import { baseRate, type Lender } from "../../engine/data/finance";
import { advice, financeTier, monthEnd, projection, unitEconomics } from "../../engine/forecast";
import { knownBy } from "../../engine/banks";
import { perksMonthly } from "../../engine/gear";
import { cuota } from "../../engine/tax";
import { subletIncome } from "../../engine/offices";
import { burn, citEstimate, employerSS, hostingNow, isContractor, mrr, payroll, rentNow, workCountry } from "../../engine/ledger";
import { countryOf } from "../../engine/data/countries";
import { CITIES } from "../../engine/data/offices";
import { Flag } from "../face";
import { titleOf } from "../../engine/people";
import { Av, CardModal, Chart, Kpi, Pill, Tabs, openDeep, type Props } from "../kit";
import { suitForTx } from "../../engine/founders";
import { SuitReport } from "../SuitReport";
import { Markets } from "./Markets";
import { expectPay } from "../../engine/forecast";
import { myRevenue, operatingRevenue } from "../../engine/ranking";
import { funding } from "../../engine/funding";
import { canChase, courtCost, courtName } from "../../engine/collections";
import { CollectionHistoryByCustomer, CollectionTimeline, CollectionsOverviewCard, CollectionsPolicyCard } from "../CollectionHistory";
import { collectionsPolicy } from "../../engine/collectionsPolicy";
import { dispatch } from "../store";

/** [#406] what's coming in and out of the company's account when the month is booked, by category */
function PendingCash({ s }: { s: GameState }) {
  const rows = Object.entries(s.cashAcc ?? {}).filter(([, v]) => Math.abs(v) >= 0.5);
  if (!rows.length) return null;
  return (
    <details style={{ padding: "10px 14px" }}>
      <summary>
        <b>{tr("Pending this month (booked on the 1st)")}</b> <span className="num">{fmt$(pendingCash(s))}</span>
      </summary>
      {rows.map(([k, v]) => (
        <div key={k} className="row between small stmtrow">
          <span className="mute">{tx(k.replace("|", " · "))}</span>
          <span className={"num " + (v >= 0 ? "good" : "")}>
            {v >= 0 ? "+" : ""}
            {fmt$(v)}
          </span>
        </div>
      ))}
    </details>
  );
}
function Books({ s }: { s: GameState }) {
  const periods = [
    { label: tr("This month so far ({{v0}} days)", { v0: Math.round(s.books.days) }), books: s.books },
    ...s.monthly
      .slice(-2)
      .reverse()
      .map((m) => ({
        label: m.day == null ? m.label : dateOf(s, m.day - 1).toLocaleDateString(dateLoc(), { month: "short", year: "numeric" }),
        books: m.books,
      })),
  ];
  const cells = (values: number[]) =>
    values.map((v, i) => (
      <td key={periods[i].label} className="r num" data-sort={v}>
        {fmt$(v)}
      </td>
    ));
  const section = (kind: "rev" | "exp", label: string) => {
    const lines = periods.map((p) => p.books[kind]);
    const groups = new Map<string, Set<string>>();
    for (const line of lines)
      for (const key of Object.keys(line)) {
        const group = key.split("|")[0];
        if (!groups.has(group)) groups.set(group, new Set());
        groups.get(group)?.add(key);
      }
    return (
      <>
        <tbody>
          <tr data-fixed>
            <td>
              <h3>{label}</h3>
            </td>
            {cells(lines.map(sumO))}
          </tr>
        </tbody>
        {[...groups].map(([group, keys]) => (
          <tbody key={group}>
            <tr data-fixed>
              <td>
                <b>{tx(group)}</b>
              </td>
              {cells(lines.map((line) => [...keys].reduce((sum, k) => sum + (line[k] ?? 0), 0)))}
            </tr>
            {[...keys].map((key) => (
              <tr key={key}>
                <td className="mute" style={{ paddingLeft: 22 }}>
                  {bookLabel(s, key.slice(group.length + 1) || group)}
                </td>
                {cells(lines.map((line) => line[key] ?? 0))}
              </tr>
            ))}
          </tbody>
        ))}
      </>
    );
  };
  return (
    <div className="card pad0 scroll">
      <SortableTable className="table" data-ledger="" aria-label={tr("Profit & loss")}>
        <thead>
          <tr>
            <th>{tr("Line")}</th>
            {periods.map((p) => (
              <th key={p.label} className="r" style={{ whiteSpace: "normal" }}>
                {p.label}
              </th>
            ))}
          </tr>
        </thead>
        {section("rev", tr("Revenue"))}
        {section("exp", tr("Expenses"))}
        <tbody>
          <tr data-fixed>
            <td>
              <b>{tr("Profit or loss")}</b>
            </td>
            {cells(periods.map(({ books }) => sumO(books.rev) - sumO(books.exp)))}
          </tr>
        </tbody>
      </SortableTable>
      {periods.length === 1 && <div className="empty">{tr("No month has closed yet")}</div>}
    </div>
  );
}
/** [#366] Compare what every lender would give you, then open one to apply. */
function LoanMarket({ s }: { s: GameState }) {
  const kinds = [
    ["biz", tr("For the company")],
    ["pers", tr("For you")],
    ["card", tr("Credit cards")],
    ["other", tr("Other lenders")],
  ] as const;
  const [prod, setProd] = useState<string>(s.company && s.company.form !== "sole" ? "biz" : "pers");
  const [pick, setPick] = useState("");
  const list = lendersNow(s)
    .filter((L) => L.prod === prod)
    .map((L) => ({ L, o: loanOffer(s, L), known: !!L.bank && knownBy(s, L.bank) }))
    .sort((a, b) => Number(b.o.ok) - Number(a.o.ok) || Number(b.known) - Number(a.known) || a.o.eff - b.o.eff);
  const sel = list.find((x) => x.L.id === pick) ?? list[0];
  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="row" role="group" aria-label={tr("Kind of loan")} style={{ gap: 6, flexWrap: "wrap" }}>
        {kinds.map(([k, l]) => (
          <button
            type="button"
            key={k}
            className={"btn sm" + (prod === k ? " primary" : "")}
            aria-pressed={prod === k}
            onClick={() => setProd(k)}
          >
            {l}
          </button>
        ))}
      </div>
      <p className="small mute" style={{ margin: 0 }}>
        {prod === "biz"
          ? tr(
              "Big banks lend the most and look hardest at the accounts. Savings and cooperative banks lend less, but to younger companies.",
            )
          : prod === "pers"
            ? tr("You answer for a personal loan yourself, company or no company. Online banks are quick and charge no arrangement fee.")
            : prod === "card"
              ? tr("Quick and easy to get, and the dearest money there is.")
              : tr("Not banks: a public lender for new companies with a product, and online lenders that look only at your sales.")}{" "}
        {prod !== "other" && tr("A bank that has held your account for six months knows you: it asks for less history and answers sooner.")}
      </p>
      {!list.length && <div className="empty">{tr("Nobody offers this here yet.")}</div>}
      {sel && (
        <div className="grid g2" style={{ alignItems: "start" }}>
          <div className="card pad0 scroll" style={{ maxHeight: 460 }}>
            <SortableTable className="table">
              <caption className="sr-only">{tr("Lenders")}</caption>
              <thead>
                <tr>
                  <th>{tr("Lender")}</th>
                  <th className="r">{tr("Up to")}</th>
                  <th className="r">{tr("Effective rate")}</th>
                  <th className="r">{tr("Answer in")}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {list.map(({ L, o, known }) => (
                  <tr key={L.id} aria-current={L.id === sel.L.id ? "true" : undefined}>
                    <td>
                      <b>{tx(L.n)}</b>
                      {known && (
                        <>
                          {" "}
                          <Pill k="info">{tr("Knows you")}</Pill>
                        </>
                      )}
                      <div className="tiny mute">{o.ok ? tr("Eligible to apply") : tr("Not yet")}</div>
                    </td>
                    <td data-sort={o.ok ? o.cap : 0} className="r num">
                      {o.ok ? fmt$(o.cap) : "—"}
                    </td>
                    <td data-sort={o.eff} className="r num">
                      {o.eff.toFixed(1)}%
                    </td>
                    <td data-sort={known ? L.days[0] : L.days[1]} className="r num">
                      {tr("{{d}} days", { d: known ? L.days[0] : L.days[1] })}
                    </td>
                    <td className="r">
                      <button
                        type="button"
                        className="btn sm"
                        aria-pressed={L.id === sel.L.id}
                        aria-label={tr("See the loan from {{n}}", { n: tx(L.n) })}
                        onClick={() => setPick(L.id)}
                      >
                        {tr("See")}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </SortableTable>
          </div>
          <LenderCard key={sel.L.id} s={s} L={sel.L} />
        </div>
      )}
    </div>
  );
}
/** One lender. The form keeps its own state, so the Apply click is never lost to a re-render (the prototype's bug). */
export function LenderCard({ s, L }: { s: GameState; L: Lender }) {
  const c = credit(s);
  const [term, setTerm] = useState(L.terms[0]);
  const cap = Math.min(L.max, maxLoan(s, L, c, term));
  const [amt, setAmt] = useState(L.min);
  const q = loanQuote(s, L, c, Math.max(L.min, amt), term);
  const rq = reqs(s, L),
    banned = s.creditBan > s.day,
    ok = !banned && rq.every((x) => x.ok) && cap >= L.min,
    valid = amt >= L.min && amt <= cap,
    odds = q.p > 0 && q.p < 0.005 ? tr("Below 1%") : tr("{{percent}}%", { percent: Math.round(q.p * 100) });
  const pending = s.loanApps.find((a) => a.lid === L.id);
  return (
    <div className="card stack">
      <div className="row between">
        <div>
          <b>{tx(L.n)}</b>
          <div className="mute small">{tx(L.kind)}</div>
        </div>
        <Pill k={pending ? "info" : ok ? "good" : ""}>
          {pending ? tr("Pending · answer by {{v0}}", { v0: shortDate(s, pending.decide) }) : ok ? tr("Eligible to apply") : tr("Not yet")}
        </Pill>
      </div>
      <div className="reqs">
        {rq.map((r) => (
          <Pill key={r.label} k={r.ok ? "good" : "bad"}>
            {r.ok ? "✓" : "✗"} {tx(r.label)}
          </Pill>
        ))}
        {L.dscr && (
          <Pill k={cap >= L.min ? "good" : "bad"}>{tr("Income covers payments 1.25× (up to {{v0}})", { v0: fmt$(Math.max(0, cap)) })}</Pill>
        )}
      </div>
      {banned && (
        <span className="warn small">{tr("Applications blocked after default until {{date}}.", { date: shortDate(s, s.creditBan) })}</span>
      )}
      {cap < L.min && (
        <span className="warn small">{tr("Available credit is below the minimum of {{amount}}.", { amount: fmt$(L.min) })}</span>
      )}
      <div className="grid g2">
        <div className="field">
          <label htmlFor={`amt-${L.id}`}>{tr("Amount ({{v0}}–{{v1}})", { v0: fmt$(L.min), v1: fmt$(Math.max(L.min, cap)) })}</label>
          <input
            id={`amt-${L.id}`}
            type="number"
            step={500}
            min={L.min}
            max={Math.max(L.min, cap)}
            value={amt}
            onChange={(e) => setAmt(+e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor={`term-${L.id}`}>{tr("Term")}</label>
          <select id={`term-${L.id}`} value={term} onChange={(e) => setTerm(+e.target.value)}>
            {L.terms.map((t) => (
              <option key={t} value={t}>
                {tr("{{n}} months", { n: t })}
                {L.grace ? tr(" ({{grace}} interest-only)", { grace: L.grace }) : ""}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="row small" style={{ gap: 16 }}>
        <span>
          <span className="mute">{tr("Rate")}</span> <b className="num">{q.apr.toFixed(2)}%</b>
        </span>
        <span>
          <span className="mute">{tr("Effective")}</span> <b className="num">{q.eff.toFixed(2)}%</b>
        </span>
        <span>
          <span className="mute">{tr("Monthly")}</span> <b className="num">{fmt$(q.later)}</b>
        </span>
        <span>
          <span className="mute">{tr("Total cost")}</span> <b className="num">{fmt$(q.totalCost)}</b>
        </span>
        <span>
          <span className="mute">{tr("Estimated approval chance")}</span> <b className="num">{ok && valid ? odds : "—"}</b>
        </span>
      </div>
      <div className="stack small" style={{ gap: 4 }}>
        <b>
          {L.guar === "Personal guarantee" || L.guar === "Personal guarantee from you"
            ? tr("You personally guarantee this business loan.")
            : L.guar === "You are personally liable"
              ? tr("You are personally liable for this debt.")
              : L.guar === "None (subordinated to banks)"
                ? tr("No personal guarantee. Banks are repaid first.")
                : tr("No personal guarantee required.")}
        </b>
        {!!L.grace && (
          <span>{tr("First {{months}} months: {{payment}} per month, interest only.", { months: L.grace, payment: fmt$(q.first) })}</span>
        )}
        {L.fee > 0 && <span>{tr("Upfront fee included in total cost: {{amount}}", { amount: fmt$(Math.max(amt, L.min) * L.fee) })}</span>}
        {ok && valid && (
          <span className="dim">{tr("Meeting the requirements lets you apply. The lender reassesses your credit when it decides.")}</span>
        )}
      </div>
      <div className="row between">
        <span className="dim small">
          {L.days[1] === 0 ? tr("Immediate decision") : tr("Decision in {{min}}–{{max}} days", { min: L.days[0], max: L.days[1] })}
        </span>
        <button
          className="btn primary"
          disabled={!!pending || !ok || !valid}
          onClick={() => dispatch({ t: "applyLoan", lid: L.id, amt: Math.round(amt), term })}
        >
          {pending ? tr("Waiting for an answer") : tr("Apply")}
        </button>
      </div>
    </div>
  );
}

const sg = (n: number) => (Math.round(n) === 0 ? "±" : n > 0 ? "+" : "−") + fmt$(Math.abs(Math.round(n))).replace("−", "");

function Forecast({ s }: { s: GameState }) {
  const tier = financeTier(s),
    me = monthEnd(s),
    pj = projection(s),
    adv = advice(s);
  const last = pj.rows[pj.rows.length - 1];
  const ue = tier >= 2 ? unitEconomics(s) : [];
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="grid g2">
        <div className="card stack">
          <div className="row between">
            <h3>{tr("{{label}}: expected result", { label: me.label })}</h3>
            <span className="mute small">{tr("{{left}} days left", { left: me.left })}</span>
          </div>
          <div className="cashbig" style={{ color: me.net >= 0 ? "var(--good)" : "var(--bad)" }}>
            {sg(me.net)}
          </div>
          <div className="row between small">
            <span className="mute">{tr("Revenue so far + expected")}</span>
            <span className="num">{fmt$(me.rev)}</span>
          </div>
          <div className="row between small">
            <span className="mute">{tr("Costs so far + expected")}</span>
            <span className="num">{fmt$(me.exp)}</span>
          </div>
          {me.invoices > 0 && (
            <div className="row between small">
              <span className="mute">{tr("…including invoices expected to be paid")}</span>
              <span className="num">{fmt$(me.invoices)}</span>
            </div>
          )}
          {(() => {
            const one = Object.entries(s.books.exp)
              .filter(
                ([k, v]) =>
                  v > 0 &&
                  !k.includes("(non-cash)") &&
                  !/^(Salaries\||Living costs\|)/.test(k) &&
                  !["Office|Rent", "Infrastructure|Hosting", "Taxes|Social security (RETA)"].includes(k),
              )
              .sort((x, y) => y[1] - x[1]);
            if (!one.length) return null;
            const tot = one.reduce((x, [, v]) => x + v, 0);
            return (
              <div className="stack" style={{ gap: 4, borderTop: "1px solid var(--line)", paddingTop: 8 }}>
                <div className="row between small">
                  <b>{tr("One-off costs this month")}</b>
                  <span className="num bad">−{fmt$(tot)}</span>
                </div>
                {one.slice(0, 5).map(([k, v]) => (
                  <div key={k} className="row between small">
                    <span className="mute">{tx(k.replace("|", " · "))}</span>
                    <span className="num">−{fmt$(v)}</span>
                  </div>
                ))}
                <span className="dim tiny">
                  {tr("These don't repeat: without them this month would be {{v0}}.", { v0: sg(me.net + tot) })}
                </span>
              </div>
            );
          })()}
        </div>
        <div className="card stack">
          <h3>{tr("Every month from now on")}</h3>
          {(
            [
              [tr("Recurring revenue"), mrr(s)],
              [tr("Salaries and employer tax"), -payroll(s)],
              [tr("Rent"), -rentNow(s)],
              [tr("Hosting"), -hostingNow(s)],
              [tr("Perks"), -perksMonthly(s)],
              [tr("Your own social security"), -cuota(s)],
              [tr("Sublet income"), subletIncome(s)],
              [tr("Loan payments"), -s.loans.reduce((a, l) => a + l.pmt, 0)],
            ] as [string, number][]
          )
            .filter((x) => Math.round(x[1]))
            .map(([l, v]) => (
              <div key={l} className="row between small">
                <span className="mute">
                  {l}
                  {l === tr("Recurring revenue") && s.hist.mrr.length > 30
                    ? (() => {
                        const d = mrr(s) - s.hist.mrr[s.hist.mrr.length - 31];
                        return Math.abs(d) >= 1 ? (
                          <span className={d >= 0 ? "good" : "bad"}>
                            {" "}
                            {tr("· {{v0}}{{v1}} in 30 days", { v0: d >= 0 ? "+" : "−", v1: fmt$(Math.abs(d)) })}
                          </span>
                        ) : null;
                      })()
                    : null}
                </span>
                <span className="num">{sg(v)}</span>
              </div>
            ))}
          <div className="row between" style={{ borderTop: "1px solid var(--line)", paddingTop: 8 }}>
            <b>{tr("Recurring result")}</b>
            <b className={"num " + (mrr(s) - burn(s) >= 0 ? "good" : "bad")}>
              {sg(mrr(s) - burn(s) - s.loans.reduce((a, l) => a + l.pmt, 0))}
            </b>
          </div>
          <p className="mute small">
            {pj.outDate ? (
              <span className="bad">{tr("Without new client work, cash runs out in {{outDate}}.", { outDate: pj.outDate })}</span>
            ) : (
              tr("In 12 months: about {{v0}} on committed income{{v1}}.", {
                v0: fmt$(last.committed),
                v1: tier ? tr(", {{v0}} with usual client work", { v0: fmt$(last.expected) }) : "",
              })
            )}
          </p>
        </div>
      </div>
      <div className="card">
        <div className="cardh">
          <h3>{tr("Cash, next 12 months")}</h3>
          <span className="mute small">{tr("subscriptions trend {{v0}}/month (Holt smoothing)", { v0: sg(pj.trend) })}</span>
        </div>
        <Chart
          h={200}
          zero
          fmt={fmtK}
          labels={["now", pj.rows[pj.rows.length - 1].label]}
          series={[
            { v: [funds(s), ...pj.rows.map((r) => r.committed)], c: "var(--acc)", name: "Committed: recurring, invoices, contracts" },
            ...(tier
              ? [
                  {
                    v: [funds(s), ...pj.rows.map((r) => r.expected)],
                    c: "var(--info)",
                    name: tr("Expected, with usual client work"),
                    dash: true,
                  },
                ]
              : []),
          ]}
          band={
            tier
              ? { lo: [funds(s), ...pj.rows.map((r) => r.lo)], hi: [funds(s), ...pj.rows.map((r) => r.hi)], c: "var(--info)" }
              : undefined
          }
        />
        {!tier && (
          <div className="locked" style={{ marginTop: 10 }}>
            {tr(
              "An accountant adds the likely range (80% band), expected client work, a month-by-month table, invoice chasing and advice.",
            )}{" "}
            <button
              className="btn sm"
              onClick={() => {
                sessionStorage.setItem("sf.jobpos", "accountant");
                openDeep("team", { team: "hiring" });
              }}
            >
              {tr("Hire an accountant")}
            </button>
          </div>
        )}
      </div>
      {tier > 0 &&
        (() => {
          const own = s.offices.filter((o) => o.own),
            mort = own.reduce((a, o) => a + (o.loan?.pay ?? 0), 0),
            upkeep = own.reduce((a, o) => a + Math.round((o.value * 0.006) / 12), 0),
            rent = rentNow(s) - mort - upkeep;
          return (
            <p className="mute small" style={{ margin: 0 }}>
              {tr(
                "Out each month: people {{v0}} · rent {{v1}}{{v2}} · hosting {{v3}} · perks {{v4}}{{v5}}{{v6}}{{v7}}. This is the company account: homes and rentals you own personally go through your own account (Life).",
                {
                  v0: fmt$(payroll(s)),
                  v1: fmt$(rent),
                  v2: own.length
                    ? tr(" · owned offices {{v0}} (mortgage {{v1}}, upkeep {{v2}})", {
                        v0: fmt$(mort + upkeep),
                        v1: fmt$(mort),
                        v2: fmt$(upkeep),
                      })
                    : "",
                  v3: fmt$(hostingNow(s)),
                  v4: fmt$(perksMonthly(s)),
                  v5: cuota(s) ? tr(" · {{v1}} {{v0}}", { v1: ssLabel(s), v0: fmt$(cuota(s)) }) : "",
                  v6: subletIncome(s) ? tr(" − tenants {{v0}}", { v0: fmt$(subletIncome(s)) }) : "",
                  v7: s.loans.length ? tr(" · loans {{v0}}", { v0: fmt$(s.loans.reduce((a, l) => a + l.pmt, 0)) }) : "",
                },
              )}
            </p>
          );
        })()}
      {tier > 0 && (
        <div className="grid g2">
          <div className="card">
            <h3>{tier >= 2 ? tr("Your CFO says") : tr("Your accountant says")}</h3>
            <div className="stack" style={{ gap: 8, marginTop: 8 }}>
              {adv.map((a, i) => (
                <div key={i} className={"alert " + (a.level === "good" ? "tip" : a.level)}>
                  <div>
                    <p style={{ margin: 0 }}>{tx(a.text)}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="card pad0 scroll">
            <SortableTable className="table">
              <thead>
                <tr>
                  <th>{tr("Month")}</th>
                  <th className="r">{tr("In")}</th>
                  <th className="r">{tr("Out")}</th>
                  <th className="r">{tr("Cash (likely range)")}</th>
                </tr>
              </thead>
              <tbody>
                {pj.rows.map((r, index) => (
                  <tr key={r.label}>
                    <td data-sort={index}>{tx(r.label)}</td>
                    <td data-sort={r.rev} className="r num good">
                      {fmtK(r.rev)}
                    </td>
                    <td
                      className="r num"
                      title={r.tax ? tr("Includes corporate tax on last year's profit: {{v0}}", { v0: fmt$(r.tax) }) : undefined}
                    >
                      {fmtK(r.cost)}
                      {r.tax ? <div className="dim tiny">{tr("incl. tax {{v0}}", { v0: fmtK(r.tax) })}</div> : null}
                    </td>
                    <td data-sort={r.expected} className={"r num " + (r.expected < 0 ? "bad" : "")}>
                      {fmtK(r.expected)}{" "}
                      <span className="dim tiny">
                        {fmtK(r.lo)}…{fmtK(r.hi)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </SortableTable>
          </div>
        </div>
      )}
      {tier >= 2
        ? ue.length > 0 && (
            <div className="card pad0 scroll">
              <div style={{ padding: "12px 14px 0" }}>
                <h3>{tr("Unit economics")}</h3>
              </div>
              <SortableTable className="table">
                <thead>
                  <tr>
                    <th>{tr("Product")}</th>
                    <th className="r">{tr("ARPU")}</th>
                    <th className="r">{tr("Churn")}</th>
                    <th className="r">{tr("Margin")}</th>
                    <th className="r">{tr("LTV")}</th>
                    <th className="r">{tr("CAC")}</th>
                    <th className="r">{tr("LTV/CAC")}</th>
                    <th className="r">{tr("Payback")}</th>
                  </tr>
                </thead>
                <tbody>
                  {ue.map((u) => (
                    <tr key={u.p.id}>
                      <td>{tx(u.p.name)}</td>
                      <td data-sort={u.arpu} className="r num">
                        {fmt$(u.arpu)}
                      </td>
                      <td className="r num">{(u.churn * 100).toFixed(1)}%</td>
                      <td className="r num">{Math.round(u.margin * 100)}%</td>
                      <td data-sort={u.ltv} className="r num">
                        {fmt$(u.ltv)}
                      </td>
                      <td className="r num">{u.gtmCost ? fmt$(u.cac) : "—"}</td>
                      <td className={"r num " + (u.ratio && u.ratio < 1 ? "bad" : u.ratio >= 3 ? "good" : "")}>
                        {u.gtmCost ? u.ratio.toFixed(1) + "×" : "—"}
                      </td>
                      <td className="r num">{Number.isFinite(u.payback) && u.gtmCost ? `${u.payback.toFixed(1)} mo` : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </SortableTable>
            </div>
          )
        : tier === 1 && (
            <div className="locked">
              {tr(
                "A CFO (promote your accountant to Finance Manager) adds unit economics per product: lifetime value, acquisition cost, payback, and pricing advice.",
              )}
            </div>
          )}
    </div>
  );
}

export function Finance(props: Props) {
  const { s, go } = props;
  if (!s.company) {
    const inc = s.ptx.filter((t) => t.day > s.day - 365 && t.amt > 0 && !/^(From your work|Savings from)/.test(t.note));
    return (
      <>
        <div className="head slim">
          <div>
            <div className="eyebrow">{tr("No business yet")}</div>
            <h1>{tr("Finance")}</h1>
          </div>
        </div>
        <CompanyHistory s={s} />
        <div className="card stack" style={{ maxWidth: 720 }}>
          <h3>{tr("Nothing to account for yet")}</h3>
          <p className="mute">
            {tr(
              "Until you register a business, money is just yours: clients and employers pay into your personal account, and work costs come out of it. Forecasts, P&L, loans and books start the day you register.",
            )}
          </p>
          <div className="row" style={{ gap: 24 }}>
            <div className="tstat">
              <span>{tr("Personal account")}</span>
              <b>{fmt$(s.savings)}</b>
            </div>
            <div className="tstat">
              <span>{tr("Earned, last 12 months")}</span>
              <b>{fmt$(inc.reduce((a, t) => a + t.amt, 0))}</b>
            </div>
          </div>
          <div className="row">
            <button className="btn primary" onClick={() => go("life")}>
              {tr("Your bank account")}
            </button>
            <button className="btn" onClick={() => go("company")}>
              {tr("Register a business")}
            </button>
          </div>
        </div>
        {/* [#158] a freelancer's clients can be late too: remind, send a formal demand, claim in court or use an agency */}
        {s.receivables.length > 0 && <Invoices s={s} />}
      </>
    );
  }
  return <FinanceBody {...props} />;
}
function FinanceBody({ s, go }: Props) {
  type FinanceTab = "fc" | "pnl" | "tx" | "bal" | "bud" | "inv" | "pay" | "eq" | "loans" | "mkt";
  const FIN_TABS: FinanceTab[] = ["fc", "pnl", "tx", "bud", "bal", "inv", "pay", "eq", "loans", "mkt"];
  const [rawTab, setTab] = useDeepTab<FinanceTab | "books" | "funding">("finance", "fc");
  // Old deep links that pointed at the former grouped wrappers still land on a useful view.
  const tab: FinanceTab = rawTab === "books" ? "pnl" : rawTab === "funding" ? "eq" : FIN_TABS.includes(rawTab) ? rawTab : "fc";
  const [caseId, setCaseId] = useState("");
  const selectedCase = caseId ? (s.suits ?? []).find((x) => x.id === caseId) : undefined;
  const c = credit(s);
  const last = s.monthly[s.monthly.length - 1];
  return (
    <>
      <div className="head slim">
        <div>
          <div className="eyebrow">{tr("Books close on the 1st of each month")}</div>
          <h1>{tr("Finance")}</h1>
        </div>
        <div className="row" style={{ gap: 18 }}>
          <div
            className="tstat"
            title={s.bank ? tr("Your business bank account") : tr("No business bank account yet: open one on Company → Paperwork")}
          >
            <span>{s.bank ? tr("Business account") : tr("Company cash")}</span>
            <b style={{ color: s.cash < 0 ? "var(--bad)" : undefined }}>{fmt$(s.cash)}</b>
          </div>
          <button className="tstat linkbtn" onClick={() => setTab("inv")} title={tr("Who owes you")}>
            <span>{tr("Owed to you")}</span>
            {/* [#184] everything still owed, as Client work shows it: whether a client will pay isn't known in advance */}
            <b>{fmt$(owedTotal(s))}</b>
          </button>
          <div className="tstat">
            <span>{tr("Loans")}</span>
            <b>{fmt$(s.loans.reduce((x, l) => x + l.bal, 0))}</b>
          </div>
          <div className="tstat" title={tr("Revenue minus costs booked so far this month")}>
            <span>{tr("This month")}</span>
            <b className={sumO(s.books.rev) - sumO(s.books.exp) >= 0 ? "good" : "bad"}>{fmt$(sumO(s.books.rev) - sumO(s.books.exp))}</b>
          </div>
          <button className="btn sm" onClick={() => go("life")} title={tr("Move money between you and the company")}>
            {tr("Move money")}
          </button>
        </div>
      </div>
      {s.company && <PendingLine v={pendingCash(s)} bal={s.cash} />}
      <Tabs
        tabs={[
          ["fc", tr("Overview")],
          ["pnl", tr("Ledger")],
          ["tx", tr("Transactions")],
          ["bud", tr("Budget")],
          ["bal", tr("Balance & history")],
          ["inv", tr("Invoices{{v0}}", { v0: s.receivables.length ? ` (${s.receivables.length})` : "" })],
          ["pay", tr("Payroll & taxes")],
          ["eq", s.termSheet ? tr("Investors · term sheet!") : tr("Investors")],
          [
            "loans",
            tr("Loans & credit{{v0}}", { v0: s.loanApps.length ? tr(" ({{length}} pending)", { length: s.loanApps.length }) : "" }),
          ],
          ["mkt", s.stock ? tr("Markets · {{ticker}}", { ticker: s.stock.ticker }) : tr("Markets")],
        ]}
        cur={tab}
        set={(v) => setTab(v)}
      />
      {tab === "fc" && (
        <div className="stack" style={{ gap: 14 }}>
          <CollectionsOverviewCard s={s} openInvoices={() => setTab("inv")} />
          <Forecast s={s} />
          {s.company && <BackOfficeCard s={s} d="finance" />}
        </div>
      )}
      {tab === "pnl" && (
        <div className="stack" style={{ gap: 14 }}>
          <div className="row" style={{ flexWrap: "wrap" }}>
            <h3>{tr("Profit & loss")}</h3>
            <button type="button" className="alink" onClick={() => setTab("tx")}>
              {tr("View transactions")}
            </button>
          </div>
          <div className="mute small">
            {tr("Month to date alongside the last two closed months. A zero means no amount was booked on that line.")}
          </div>
          <Books s={s} />
          <Years s={s} />
          {s.monthly.length > 1 && (
            <div className="card">
              <h3>{tr("Revenue and costs by month")}</h3>
              <Chart
                series={[
                  { v: s.monthly.map((m) => m.rev), c: "var(--good)", name: tr("Revenue") },
                  { v: s.monthly.map((m) => m.cost), c: "var(--bad)", name: tr("Costs") },
                ]}
                fmt={fmtK}
                labels={[s.monthly[0].label, last.label]}
              />
            </div>
          )}
        </div>
      )}
      {tab === "inv" && <Invoices s={s} />}
      {tab === "mkt" && <Markets s={s} />}
      {tab === "eq" && <Investors s={s} />}
      {tab === "tx" && (
        <div className="card pad0 scroll">
          <PendingCash s={s} />
          {!!s.pastCos?.length && (
            <p className="mute small">{tr("Recent transactions span your career and can include closed companies.")}</p>
          )}
          <SortableTable className="table">
            <thead>
              <tr>
                <th>{tr("Date")}</th>
                <th>{tr("Category")}</th>
                <th>{tr("Note")}</th>
                <th className="r">{tr("Amount")}</th>
              </tr>
            </thead>
            <tbody>
              {s.ledger
                .slice()
                .reverse()
                .slice(0, 150)
                .map((t, i) => {
                  const suit = suitForTx(s, t);
                  return (
                    <tr key={i}>
                      <td data-sort={t.day} className="num dim">
                        {shortDate(s, t.day)}
                      </td>
                      <td>{tx(t.cat.replace("|", " · "))}</td>
                      <td className="mute small">
                        {tx(t.note)}
                        {suit && (
                          <>
                            {" "}
                            <button
                              type="button"
                              className="btn sm ghost"
                              aria-label={tr("View case: {{rival}} over {{product}}", { rival: suit.rival, product: suit.prod })}
                              onClick={() => setCaseId(suit.id)}
                            >
                              {tr("View case")}
                            </button>
                          </>
                        )}
                      </td>
                      <td data-sort={t.amt} className={"r num " + (t.amt >= 0 ? "good" : "")}>
                        {t.amt >= 0 ? "+" : ""}
                        {fmt$(t.amt)}
                      </td>
                    </tr>
                  );
                })}
              {!s.ledger.length && (
                <tr>
                  <td colSpan={4} className="mute">
                    {tr("No transactions yet.")}
                  </td>
                </tr>
              )}
            </tbody>
          </SortableTable>
        </div>
      )}
      {tab === "pay" && <Payroll s={s} />}
      {tab === "bud" && <BudgetView s={s} />}
      {tab === "bal" && (
        <>
          <Balance s={s} />
          <CompanyHistory s={s} />
        </>
      )}
      {tab === "loans" && (
        <div className="stack" style={{ gap: 14 }}>
          <div className="kpis">
            <Kpi
              l={tr("Credit score (Altman Z'')")}
              v={c.z.toFixed(2)}
              sub={tx(c.zone)}
              c={c.z > 2.6 ? "var(--good)" : c.z > 1.1 ? "var(--warn)" : "var(--bad)"}
            />
            <Kpi l={tr("Base rate")} v={`${baseRate(year(s)).toFixed(2)}%`} sub={tr("central bank, {{v0}}", { v0: year(s) })} />
            <Kpi l={tr("Debt")} v={fmt$(debt(s))} sub={tr("{{cost}}/month", { cost: fmt$(debtService(s)) })} />
            <Kpi l={tr("Operating income")} v={fmt$(c.noi)} sub={tr("per month, last 12 months")} />
          </div>
          {s.loans.length > 0 && (
            <div className="card pad0 scroll">
              <SortableTable className="table">
                <thead>
                  <tr>
                    <th>{tr("Lender")}</th>
                    <th className="r">{tr("Borrowed")}</th>
                    <th className="r">{tr("Owed")}</th>
                    <th className="r">{tr("APR")}</th>
                    <th className="r">{tr("Monthly")}</th>
                    <th className="r">{tr("Months left")}</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {s.loans.map((l) => (
                    <tr key={l.id}>
                      <td>
                        <b>{loanLender(s, l)}</b>
                        <div className="dim tiny">
                          {tx(l.kind)}
                          {s.company && isGuaranteed(s, l) && ` · ${tr("you answer for it yourself")}`}
                        </div>
                      </td>
                      <td data-sort={l.P} className="r num">
                        {fmt$(l.P)}
                      </td>
                      <td data-sort={l.bal} className="r num">
                        {fmt$(l.bal)}
                      </td>
                      <td className="r num">{l.apr.toFixed(2)}%</td>
                      <td data-sort={l.pmt} className="r num">
                        {fmt$(l.pmt)}
                      </td>
                      <td className="r num">{l.left}</td>
                      <td className="r">
                        <button className="btn sm" onClick={() => dispatch({ t: "repayLoan", id: l.id })}>
                          {tr("Repay early")}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </SortableTable>
            </div>
          )}
          <LoanMarket s={s} />
        </div>
      )}
      {selectedCase && (
        <CardModal
          title={tr("Lawsuit: {{rival}} over {{product}}", { rival: selectedCase.rival, product: selectedCase.prod })}
          close={() => setCaseId("")}
        >
          <div className="stack" style={{ gap: 10 }}>
            <SuitReport s={s} x={selectedCase} />
            <div className="row" style={{ gap: 6 }}>
              <button type="button" className="btn sm" onClick={() => openDeep("company", { company: "legal" })}>
                {tr("Open Legal")}
              </button>
            </div>
          </div>
        </CardModal>
      )}
    </>
  );
}

export function Invoices({ s }: { s: GameState }) {
  const list = s.receivables.slice().sort((a, b) => a.due - b.due);
  const late = list.filter((i) => s.day > i.due);
  return (
    <div className="stack" style={{ gap: 10 }}>
      {s.company && <CollectionsPolicyCard s={s} />}
      <div className="row small" style={{ gap: 18 }}>
        <span className="mute">
          {tr("{{length}} unpaid · {{v1}}", { length: list.length, v1: fmt$(list.reduce((a, i) => a + i.amt, 0)) })}
        </span>
        {late.length > 0 && (
          <span className="bad">
            {tr("{{length}} overdue · {{v1}}", { length: late.length, v1: fmt$(late.reduce((a, i) => a + i.amt, 0)) })}
          </span>
        )}
      </div>
      <div className="card pad0 scroll">
        <SortableTable className="table">
          <thead>
            <tr>
              <th>{tr("Client")}</th>
              <th>{tr("For")}</th>
              <th className="r">{tr("Amount")}</th>
              <th className="r">{tr("Sent")}</th>
              <th className="r">{tr("Due")}</th>
              <th className="r">{tr("Expect it")}</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {list.map((i) => {
              const c = s.clients[i.client],
                over = s.day - i.due,
                exp = Math.round(expectPay(s, i));
              return (
                <tr key={i.id}>
                  <td>
                    <b>{i.client}</b>
                    <div className="dim tiny">
                      {c
                        ? tr("{{gigs}} job{{v1}} · paid late {{latePay}}×", {
                            gigs: c.gigs,
                            v1: c.gigs === 1 ? "" : "s",
                            latePay: c.latePay,
                          })
                        : ""}
                    </div>
                  </td>
                  <td className="small">{tx(i.title)}</td>
                  <td data-sort={i.amt} className="r num">
                    {fmt$(i.amt)}
                  </td>
                  <td data-sort={i.issued} className="r num dim">
                    {shortDate(s, i.issued)}
                  </td>
                  <td data-sort={i.due} className={"r num " + (over > 0 ? "bad" : "")}>
                    {over > 0 ? tr("{{over}}d late", { over }) : over === 0 ? "today" : shortDate(s, i.due)}
                  </td>
                  <td data-sort={i.resolve ?? exp} className="r small">
                    {i.stage && i.resolve != null ? (
                      <span className="info">
                        {i.stage === "letter"
                          ? tr("Burofax sent: reply by ")
                          : i.stage === "court"
                            ? tr("In court: ruling ≈ ")
                            : tr("Agency on it: ≈ ")}
                        {shortDate(s, i.resolve)}
                      </span>
                    ) : i.bad ? (
                      <span className="bad">{tr("At risk: may never pay")}</span>
                    ) : exp <= s.day ? (
                      tr("any day")
                    ) : (
                      `≈ ${shortDate(s, exp)}`
                    )}
                    {(i.cl?.late || i.cl?.keep) && (
                      <div className="dim tiny">
                        {[i.cl.late && tr("late fees agreed"), i.cl.keep && tr("code held until paid")].filter(Boolean).join(" · ")}
                      </div>
                    )}
                  </td>
                  <td className="r">
                    <Chase s={s} i={i} />
                    {(() => {
                      const ev = (s.clients[i.client]?.dunning ?? []).filter((e) => e.invId === i.id);
                      return ev.length ? (
                        <details className="tiny" style={{ marginTop: 4, textAlign: "left" }}>
                          <summary>{tr("History ({{n}})", { n: ev.length })}</summary>
                          <CollectionTimeline s={s} events={ev} limit={8} />
                        </details>
                      ) : null;
                    })()}
                  </td>
                </tr>
              );
            })}
            {!list.length && (
              <tr>
                <td colSpan={7} className="mute">
                  {tr("Nobody owes you money.")}
                </td>
              </tr>
            )}
          </tbody>
        </SortableTable>
      </div>
      <CollectionHistoryByCustomer s={s} />
      <p className="dim tiny">
        {tr(
          "Escalate step by step: reminder, then a formal demand by burofax ({{v0}}), then after 30 days a {{v1}} or a collections agency (keeps 20%). Going to court or an agency ends the relationship. {{v2}} At-risk invoices are written off {{v3}} days after the due date (0 = never).",
          {
            v0: fmt$(25),
            v1: courtName(s).toLowerCase(),
            v2: s.company
              ? "As a business you can add late-payment interest" + (year(s) >= 2013 ? " and €40 per invoice" : "") + " to the claim."
              : tr("Registered businesses can also claim late-payment interest."),
            v3: collectionsPolicy(s).writeOffAfter,
          },
        )}
      </p>
    </div>
  );
}

function Chase({ s, i }: { s: GameState; i: GameState["receivables"][number] }) {
  const over = s.day - i.due,
    rem = i.reminded != null && s.day - i.reminded < 14;
  if (over <= 0) return <span className="dim tiny">{tr("not due")}</span>;
  if (i.stage === "court" || i.stage === "agency" || (i.stage === "letter" && i.resolve != null))
    return <span className="dim tiny">{tr("waiting")}</span>;
  const steps: [string, string, Parameters<typeof canChase>[2] | null, string][] = [
    [
      tr("Remind"),
      rem ? tr("You reminded them recently") : tr("A polite reminder: often works with late payers; costs a little goodwill"),
      null,
      "",
    ],
    [
      tr("Burofax"),
      canChase(s, i, "letter") || tr("Formal demand with proof of delivery (€25). Works far better than a reminder; costs goodwill."),
      "letter",
      "letter",
    ],
    [
      tr("Court"),
      canChase(s, i, "court") ||
        tr("{{v0}}: {{v1}}. Takes months; you'll never work with them again.", {
          v0: courtName(s),
          v1: courtCost(s, i) ? fmt$(courtCost(s, i)) : tr("no fees below €2,000"),
        }),
      "court",
      "court",
    ],
    [
      tr("Agency"),
      canChase(s, i, "agency") || tr("A collections agency works on success, keeping 20%. You'll never work with them again."),
      "agency",
      "agency",
    ],
  ];
  return (
    <div className="row" style={{ gap: 4, justifyContent: "flex-end" }}>
      {steps.map(([l, tip, st]) => {
        const dis = st ? !!canChase(s, i, st) : rem || i.stage === "letter";
        if (st && st !== "letter" && over < 30 && !i.stage) return null;
        if (st === "letter" && i.stage === "letter") return null;
        return (
          <button
            key={l}
            className="btn sm"
            disabled={dis}
            title={tip}
            onClick={() => dispatch(st ? { t: "chase", id: i.id, stage: st } : { t: "remindInvoice", id: i.id })}
          >
            {!st && rem ? tr("Reminded") : l}
          </button>
        );
      })}
    </div>
  );
}

function Investors({ s }: { s: GameState }) {
  const { next: r, climate: cl, mood, multiple, worth, advice: fa } = funding(s),
    ready = r?.needs.every((x) => x.ok),
    o = s.termSheet,
    cap = s.cap ?? [{ n: tr("You"), pct: 100, color: "#a98bff" }];
  const wait = (s.pitchAfter ?? 0) - s.day;
  return (
    <div className="grid g2" style={{ alignItems: "start" }}>
      <div className="stack" style={{ gap: 14 }}>
        {o ? (
          <div className="card stack" style={{ gap: 8 }}>
            <div className="cardh">
              <h3>{tr("Term sheet: {{l}}", { l: o.l })}</h3>
              <Pill k="warn">{tr("Expires in {{v0}} days", { v0: Math.max(0, o.expires - s.day) })}</Pill>
            </div>
            <p className="small">
              {o.by} {o.k === "ipo" ? tr("is ready for your listing") : tr("offers to lead your {{v0}}", { v0: o.l.toLowerCase() })}.
            </p>
            {(
              [
                [tr("Investment"), fmt$(o.inv)],
                [tr("Pre-money valuation"), fmt$(o.pre)],
                [tr("Post-money valuation"), fmt$(o.pre + o.inv)],
                [tr("You give away"), `${((100 * o.inv) / (o.pre + o.inv)).toFixed(1)}%`],
                [tr("You'd keep"), `${((cap[0].pct * o.pre) / (o.pre + o.inv)).toFixed(1)}%`],
              ] as [string, string][]
            ).map(([k, v]) => (
              <div key={k} className="row between small">
                <span className="mute">{k}</span>
                <b className="num">{v}</b>
              </div>
            ))}
            <div className="row" style={{ gap: 6 }}>
              <button className="btn primary sm" onClick={() => dispatch({ t: "termSheet", a: "accept" })}>
                {tr("Accept")}
              </button>
              {!o.countered && (
                <button
                  className="btn sm"
                  title={tr("They agree about 30% of the time")}
                  onClick={() => dispatch({ t: "termSheet", a: "counter" })}
                >
                  {tr("Counter at {{v0}} pre", { v0: fmtK((o.pre * 4) / 3) })}
                </button>
              )}
              <button className="btn sm ghost" onClick={() => dispatch({ t: "termSheet", a: "walk" })}>
                {tr("Walk away")}
              </button>
            </div>
          </div>
        ) : r ? (
          <div className="card stack" style={{ gap: 8 }}>
            {fa ? (
              <div className={`alert ${fa.raise ? "good" : "tip"}`}>
                <div>
                  <b>{say(fa.title)}</b>
                  <p className="small" style={{ margin: "2px 0 0" }}>
                    {say(fa.text)}
                  </p>
                </div>
              </div>
            ) : (
              <p className="tiny dim" style={{ margin: 0 }}>
                {tr("Hire a CFO (Finance Manager or above) or a CEO to get advice on when to raise.")}
              </p>
            )}
            <div className="cardh">
              <h3>{tr("Next round: {{l}}", { l: r.l })}</h3>
              <Pill k={ready ? "good" : "info"}>{ready ? tr("Ready to pitch") : tr("Not ready yet")}</Pill>
            </div>
            {(() => {
              const pr = r.progress;
              return pr.length ? (
                <div className="stack" style={{ gap: 6 }}>
                  {pr.map((x) => {
                    const f = Math.min(1, x.now / x.need),
                      v = (n: number) => (x.money ? fmtK(n) : String(n));
                    return (
                      <div key={x.l}>
                        <div className="row between small">
                          <b>{tx(x.l)}</b>
                          <span className="num">
                            {v(x.now)} / {v(x.need)}{" "}
                            {f >= 1 ? <span className="good">✓</span> : <span className="mute">({Math.round(f * 100)}%)</span>}
                          </span>
                        </div>
                        <div style={{ height: 8, background: "var(--line)", borderRadius: 4 }}>
                          <div
                            style={{ width: `${f * 100}%`, height: 8, borderRadius: 4, background: f >= 1 ? "var(--good)" : "var(--warn)" }}
                          />
                        </div>
                      </div>
                    );
                  })}
                  {pr.some((x) => x.now < x.need) && (
                    <p className="small warn" style={{ margin: 0 }}>
                      {tr("Why you can't pitch the {{l}} yet:", { l: r.l })}{" "}
                      {pr
                        .filter((x) => x.now < x.need)
                        .map((x) => `${tx(x.l)} ${x.money ? fmtK(x.now) : x.now}/${x.money ? fmtK(x.need) : x.need}`)
                        .join(", ")}
                      .
                    </p>
                  )}
                </div>
              ) : null;
            })()}
            <p className="small mute">
              {tr("A typical {{v0}} raises about {{v1}}. Before taking a meeting, investors want:", {
                v0: r.l.toLowerCase(),
                v1: fmtK(r.brings),
              })}
            </p>
            {r.needs.map(({ text: l, ok }) => (
              <div key={l.key} className="row small" style={{ gap: 6 }}>
                <span className={ok ? "good" : "mute"}>{ok ? "✓" : "○"}</span>
                <span className={ok ? "" : "mute"}>{say(l)}</span>
              </div>
            ))}
            <button className="btn primary sm" disabled={!ready || wait > 0} onClick={() => dispatch({ t: "pitch" })}>
              {wait > 0 ? tr("Pitch again in {{wait}} days", { wait }) : tr("Pitch investors")}
            </button>
            {ready &&
              (() => {
                const od = r.odds;
                const tries = (s.pitches ?? []).filter((x) => x.round === r.k),
                  miss = tries.filter((x) => !x.ok).length;
                const luck = miss ? tries.filter((x) => !x.ok).reduce((a, x) => a * (1 - x.p), 1) : 1;
                return (
                  <div className="small" style={{ display: "grid", gap: 2 }}>
                    <span>
                      <span className="mute">{tr("Chance of a term sheet per pitch:")}</span>{" "}
                      <b className="num">{Math.round(od.p * 100)}%</b> <span className="dim tiny">({say(od.why)})</span>
                    </span>
                    {od.hint && <span>{say(od.hint)}</span>}
                    {od.hint && miss > 0 && <span className="mute tiny">{tr("Angel rejections so far: {{miss}}", { miss })}</span>}
                    {!od.hint && miss > 0 && (
                      <span className="mute tiny">
                        {tr(
                          "{{miss}} pitch{{v1}} for this round turned down so far: {{v2}} Better odds: more MRR above the bar, or a warmer year.",
                          {
                            miss,
                            v1: miss === 1 ? "" : "es",
                            v2:
                              miss >= 3
                                ? tr("about a {{v0}}% run of bad luck, but each pitch is a fresh draw.", {
                                    v0: Math.max(1, Math.round(luck * 100)),
                                  })
                                : tr("normal at these odds."),
                          },
                        )}
                      </span>
                    )}
                  </div>
                );
              })()}
            <p className="dim tiny">
              {tr("You can also never raise. Bootstrapping keeps 100% of the company, but you grow only as fast as revenue allows.")}
            </p>
          </div>
        ) : (
          <div className="card">
            <h3>{tr("Public company")}</h3>
            <p className="small mute">{tr("New money now comes from the stock market.")}</p>
          </div>
        )}
        <div className="card stack" style={{ gap: 6 }}>
          <h3>{tr("Investor climate, {{v0}}", { v0: year(s) })}</h3>
          <div className="row between small">
            <span className="mute">{tr("Mood")}</span>
            <b className={cl >= 1 ? "good" : cl < 0.5 ? "bad" : "warn"}>
              {cl >= 1.2 ? tr("Euphoric") : cl >= 0.9 ? tr("Hot") : cl >= 0.6 ? tr("Normal") : cl >= 0.4 ? tr("Cautious") : tr("Frozen")}
            </b>
          </div>
          <p className="small">{tx(mood)}</p>
          <p className="small">
            {tr("Strongest live platform · investor interest ×{{factor}}", { factor: investorInterest(s).toFixed(2) })}
          </p>
          <div className="row between small">
            <span className="mute">{tr("Valuation multiple")}</span>
            <span className="num">{tr("{{v0}}× ARR", { v0: multiple })}</span>
          </div>
          <div className="row between small">
            <span className="mute">{tr("Your company, roughly")}</span>
            <b className="num">{fmt$(worth)}</b>
          </div>
        </div>
      </div>
      <div className="stack" style={{ gap: 14 }}>
        <div className="card stack" style={{ gap: 8 }}>
          <h3>{tr("Who owns the company")}</h3>
          <div style={{ display: "flex", height: 14, borderRadius: 7, overflow: "hidden" }}>
            {cap.map((c) => (
              <div key={c.n} title={`${tx(c.n)}: ${ownPct(c.pct)}%`} style={{ width: `${c.pct}%`, background: c.color }} />
            ))}
          </div>
          {cap.map((c) => (
            <div key={c.n} className="row between small">
              <span>
                <span style={{ display: "inline-block", width: 10, height: 10, borderRadius: 3, background: c.color, marginRight: 6 }} />
                {tx(c.n)}
              </span>
              <span className="num">
                {ownPct(c.pct)}%{worth ? <span className="dim"> · {fmtK((worth * c.pct) / 100)}</span> : null}
              </span>
            </div>
          ))}
        </div>
        <div className="card stack" style={{ gap: 6 }}>
          <h3>{tr("Rounds")}</h3>
          {(s.rounds ?? []).length ? (
            s.rounds!.map((x) => (
              <div key={x.k} className="row between small">
                <span>
                  <b>{tx(x.l)}</b>{" "}
                  <span className="dim">
                    {shortDate(s, x.day)} {year(s, x.day)} · {x.by}
                  </span>
                </span>
                <span className="num">{tr("{{inv}} at {{pre}}", { inv: fmtK(x.inv), pre: fmtK(x.pre) })}</span>
              </div>
            ))
          ) : (
            <span className="mute small">{tr("None yet: you own it all.")}</span>
          )}
        </div>
        <BoardCard s={s} />
      </div>
    </div>
  );
}

/** Payroll and taxes by country. More detail with an accountant (each person) and a CFO (tax estimate, where to hire). */
function Payroll({ s }: { s: GameState }) {
  const tier = financeTier(s);
  const staff = s.people.filter((p) => !(p.founder && !s.company));
  const rows = staff.map((p) => {
    const con = isContractor(s, p),
      cc = con ? p.cc : workCountry(s, p),
      ss = p.founder ? 0 : employerSS(s, p);
    return { p, con, cc, ss, ssEur: p.salary * ss, tot: p.salary * (1 + ss) };
  });
  const by = new Map<string, { n: number; gross: number; ss: number; rate: number }>();
  for (const r of rows) {
    const k = r.con ? "contractors" : r.cc;
    const e = by.get(k) ?? { n: 0, gross: 0, ss: 0, rate: r.con ? 0 : r.p.founder ? employerSS(s, { office: r.p.office }) : r.ss };
    e.n++;
    e.gross += r.p.salary;
    e.ss += r.ssEur;
    by.set(k, e);
  }
  const gross = rows.reduce((a, r) => a + r.p.salary, 0),
    ssT = rows.reduce((a, r) => a + r.ssEur, 0);
  const founderNote =
    s.people.some((p) => p.founder) && s.company
      ? tr("Your own salary pays no employer social security: founders pay their own (RETA in Spain).")
      : "";
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="grid g4">
        <Kpi l={tr("Gross salaries")} v={fmt$(gross)} sub={tr("a month")} />
        <Kpi
          l={tr("Employer social security")}
          v={fmt$(ssT)}
          sub={tr("{{v0}}% on top of salaries", { v0: gross ? Math.round((ssT / gross) * 100) : 0 })}
        />
        <Kpi l={tr("People cost")} v={fmt$(gross + ssT)} sub={tr("{{v0}} a year", { v0: fmt$((gross + ssT) * 12) })} />
        <Kpi l={tr("Contractors abroad")} v={String(rows.filter((r) => r.con).length)} sub={tr("remote, invoicing you: no employer tax")} />
      </div>
      <div className="card">
        <div className="cardh">
          <h3>{tr("By country")}</h3>
          <span className="mute small">
            {tr("Employer social security follows where each person works: their office's country. Remote people abroad are contractors.")}
          </span>
        </div>
        <SortableTable className="table">
          <thead>
            <tr>
              <th>{tr("Where")}</th>
              <th className="r">{tr("People")}</th>
              <th className="r">{tr("Salaries")}</th>
              <th className="r">{tr("Employer tax rate")}</th>
              <th className="r">{tr("Employer tax")}</th>
              <th className="r">{tr("Total")}</th>
            </tr>
          </thead>
          <tbody>
            {[...by.entries()]
              .sort((a, b) => b[1].gross - a[1].gross)
              .map(([k, e]) => (
                <tr key={k}>
                  <td>
                    {k === "contractors" ? (
                      tr("Contractors abroad (remote)")
                    ) : (
                      <>
                        <Flag cc={k} /> {tx(countryOf(k).l)}
                      </>
                    )}
                  </td>
                  <td className="r num">{e.n}</td>
                  <td data-sort={e.gross} className="r num">
                    {fmt$(e.gross)}
                  </td>
                  <td className="r num">{k === "contractors" ? "—" : `${Math.round(e.rate * 1000) / 10}%`}</td>
                  <td data-sort={e.ss} className="r num">
                    {fmt$(e.ss)}
                  </td>
                  <td className="r num">
                    <b>{fmt$(e.gross + e.ss)}</b>
                  </td>
                </tr>
              ))}
          </tbody>
        </SortableTable>
        {founderNote && (
          <p className="dim tiny" style={{ marginBottom: 0 }}>
            {founderNote}
          </p>
        )}
      </div>
      {tier === 0 ? (
        <div className="alert tip">
          <div>
            <b>{tr("More detail with an accountant")}</b>
            <p>
              {tr(
                "An accountant shows what each person costs and why. A CFO (an accountant promoted to Finance Manager, or hired as one) adds this year's corporate tax estimate and where your next hire is cheapest.",
              )}
            </p>
          </div>
        </div>
      ) : (
        <div className="card">
          <div className="cardh">
            <h3>{tr("Each person")}</h3>
            <span className="mute small">{tr("Prepared by your accountant")}</span>
          </div>
          <SortableTable className="table small">
            <thead>
              <tr>
                <th>{tr("Person")}</th>
                <th>{tr("Works")}</th>
                <th>{tr("Employed in")}</th>
                <th className="r">{tr("Salary")}</th>
                <th className="r">{tr("Employer tax")}</th>
                <th className="r">{tr("Cost to you")}</th>
              </tr>
            </thead>
            <tbody>
              {rows
                .sort((a, b) => b.tot - a.tot)
                .map((r) => (
                  <tr key={r.p.id}>
                    <td>
                      {r.p.founder ? tr("You") : r.p.name}
                      <div className="dim tiny">{titleOf(r.p)}</div>
                    </td>
                    <td>{{ onsite: "On-site", hybrid: "Hybrid", remote: "Remote" }[r.p.mode ?? "onsite"]}</td>
                    <td>
                      <Flag cc={r.cc} /> {r.con ? tr("contractor in {{l}}", { l: countryOf(r.cc).l }) : countryOf(r.cc).l}
                    </td>
                    <td data-sort={r.p.salary} className="r num">
                      {fmt$(r.p.salary)}
                    </td>
                    <td className="r num">{r.p.founder ? "own" : r.con ? "—" : `${fmt$(r.ssEur)} · ${Math.round(r.ss * 100)}%`}</td>
                    <td data-sort={r.tot} className="r num">
                      <b>{fmt$(r.tot)}</b>
                    </td>
                  </tr>
                ))}
            </tbody>
          </SortableTable>
        </div>
      )}
      {tier === 2 &&
        (() => {
          const c = citEstimate(s),
            offs = [...new Set(s.offices.map((o) => o.city))];
          const opts = offs
            .map((city) => {
              const ci = CITIES.find((x) => x.id === city)!;
              const pay = marketAt(s, { city }, 1),
                ss = employerSS(s, { office: s.offices.find((o) => o.city === city)!.id });
              return { ci, pay, ss, tot: pay * (1 + ss) };
            })
            .sort((a, b) => a.tot - b.tot);
          return (
            <div className="grid g2">
              <div className="card stack">
                <div className="cardh">
                  <h3>{tr("Corporate tax {{yr}}, so far", { yr: c.yr })}</h3>
                  <Pill k="info">{tr("CFO")}</Pill>
                </div>
                <div className="row between small">
                  <span className="mute">{tr("Profit this year")}</span>
                  <span className="num">{fmt$(c.profit + c.loss)}</span>
                </div>
                {c.loss > 0 && (
                  <div className="row between small">
                    <span className="mute">{tr("Losses carried from past years")}</span>
                    <span className="num">−{fmt$(c.loss)}</span>
                  </div>
                )}
                <div className="row between small">
                  <span className="mute">{tr("Rate in {{country}}", { country: c.country })}</span>
                  <span className="num">{c.kept ? tr("0% while profits stay in the company") : `${Math.round(c.rate * 100)}%`}</span>
                </div>
                <div className="row between">
                  <b>{tr("Due next January if the year ended today")}</b>
                  <b className="num">{fmt$(c.tax)}</b>
                </div>
                <p className="dim tiny" style={{ margin: 0 }}>
                  {tr("Keep this much aside. Paid on 1 January on the whole year's profit.")}
                </p>
              </div>
              <div className="card stack">
                <div className="cardh">
                  <h3>{tr("Where your next hire is cheapest")}</h3>
                  <Pill k="info">{tr("CFO")}</Pill>
                </div>
                {opts.map((o) => (
                  <div key={o.ci.id} className="row between small">
                    <span>
                      <Flag cc={o.ci.cc} /> {tx(o.ci.l)}
                    </span>
                    <span className="num">
                      {fmt$(o.pay)} + {Math.round(o.ss * 100)}% = <b>{fmt$(o.tot)}</b>
                    </span>
                  </div>
                ))}
                <p className="dim tiny" style={{ margin: 0 }}>
                  {tr(
                    "A Regular developer on-site in each of your office cities. Remote people abroad cost their local rate with no employer tax. Compare more countries in Company → Countries.",
                  )}
                </p>
              </div>
            </div>
          );
        })()}
    </div>
  );
}

/** Balance sheet today and how money moved over time. */
function Balance({ s }: { s: GameState }) {
  const [range, setRange] = useState<"d" | "all">("all");
  const M = s.monthly,
    yr = year(s);
  const { recv, owned, gear, total: A } = businessAssets(s);
  const loans = s.loans.reduce((a, l) => a + l.bal, 0),
    morts = s.offices.reduce((a, o) => a + (o.loan?.bal ?? 0), 0),
    tax = s.company ? citEstimate(s).tax : 0;
  const L = loans + morts + tax,
    E = A - L;
  const line = (l: string, v: number, hint?: string) => (
    <div className="row between small">
      <span className="mute">
        {l}
        {hint && <span className="dim"> · {hint}</span>}
      </span>
      <span className="num">{fmt$(v)}</span>
    </div>
  );
  const monthsWithBal = M.filter((m) => m.cash != null);
  const daily = range === "d" || monthsWithBal.length < 2;
  const cashV = daily ? s.hist.cash : [...monthsWithBal.map((m) => m.cash!), Math.round(s.cash)];
  const cashL: [string, string] = daily
    ? [tr("Last {{months}} months", { months: Math.round(s.hist.cash.length / 30) }), tr("today")]
    : [monthsWithBal[0].label, tr("now")];
  const cashX = (i: number) =>
    daily
      ? `${shortDate(s, s.day - (s.hist.cash.length - 1 - i))} ${year(s, s.day - (s.hist.cash.length - 1 - i))}`
      : i < monthsWithBal.length
        ? tr("End of {{label}}", { label: monthsWithBal[i].label })
        : tr("Today");
  const mx = (i: number) => M[i]?.label ?? "";
  const first = M.length ? M[0].label : "",
    lastL = M.length ? M[M.length - 1].label : "";
  const profitY =
    M.filter((m) => m.label.endsWith(" " + yr)).reduce((a, m) => a + m.rev - m.cost, 0) + sumO(s.books.rev) - sumO(s.books.exp);
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="grid g4">
        <Kpi
          l={tr("Business cash")}
          v={fmt$(s.cash)}
          sub={
            s.hist.cash.length > 30
              ? tr("{{v0}}{{v1}} in 30 days", {
                  v0: s.cash - s.hist.cash[s.hist.cash.length - 31] >= 0 ? "+" : "−",
                  v1: fmt$(Math.abs(s.cash - s.hist.cash[s.hist.cash.length - 31])),
                })
              : ""
          }
        />
        <Kpi
          l={tr("Profit {{yr}} so far", { yr })}
          v={(profitY >= 0 ? "+" : "−") + fmt$(Math.abs(profitY))}
          c={profitY >= 0 ? "var(--good)" : "var(--bad)"}
          sub={tr("before corporate tax")}
        />
        <Kpi
          l={tr("Net worth of the business")}
          v={fmt$(E)}
          sub={tr("what it owns minus what it owes")}
          c={E >= 0 ? undefined : "var(--bad)"}
        />
        <Kpi l={tr("Your savings")} v={fmt$(s.savings)} sub={tr("personal account")} />
      </div>
      {/* [M118] the numbers the leadership goals are measured on */}
      {(() => {
        const m = mrr(s),
          pace = cashPace(s),
          byP = s.products.filter((p) => p.mrr > 0).sort((a, b) => b.mrr - a.mrr),
          ttm = myRevenue(s).ttm,
          op = operatingRevenue(s),
          prof = profitStreak(s);
        return (
          <div className="grid g4">
            <Kpi
              l={tr("Recurring revenue (MRR)")}
              v={fmt$(m)}
              sub={
                byP.length
                  ? byP
                      .slice(0, 3)
                      .map((p) => `${tx(p.name)} ${fmtK(p.mrr)}`)
                      .join(" · ")
                  : tr("no paying users yet")
              }
            />
            <Kpi
              l={tr("Revenue, last 12 months")}
              v={fmt$(ttm)}
              sub={
                <>
                  {tr("all income in the last 12 closed months; the ranking uses this")}
                  {ttm - op > 1 && (
                    <div>{tr("Operating revenue (last 12 months, excluding one-off asset sales): {{v0}}", { v0: fmt$(op) })}</div>
                  )}
                </>
              }
            />
            <Kpi
              l={tr("Runway")}
              v={pace.months === Infinity ? "∞" : tr("{{n}} mo", { n: pace.months.toFixed(1) })}
              sub={
                pace.net >= 0
                  ? tr("income beats costs by {{v1}} a month, client work included", { v1: fmt$(Math.round(pace.net)) })
                  : tr("costs beat income by {{v1}} a month, client work included", { v1: fmt$(Math.round(-pace.net)) })
              }
              c={pace.net >= 0 ? "var(--good)" : undefined}
            />
            <Kpi
              l={tr("Profitable months in a row")}
              v={tr("{{a}} of {{b}}", { a: prof, b: 3 })}
              sub={tr("closed months in a row in profit (before the yearly corporate tax)")}
            />
          </div>
        );
      })()}
      <div className="grid g2">
        <div className="card stack" style={{ gap: 6 }}>
          <h3>{tr("Balance sheet today")}</h3>
          <b className="small">{tr("What the business owns")}</b>
          {line(tr("Cash in the bank"), s.cash)}
          {Math.abs(pendingCash(s)) >= 0.5 && line(tr("Pending this month"), pendingCash(s), tr("booked on the 1st"))}
          {recv > 0 && line(tr("Invoices owed to you"), recv)}
          {owned > 0 && line(tr("Offices you own"), owned, tr("market value"))}
          {gear > 0 && line(tr("Equipment"), gear, tr("after depreciation"))}
          <div className="row between small" style={{ borderTop: "1px solid var(--line)", paddingTop: 6 }}>
            <b>{tr("Total")}</b>
            <b className="num">{fmt$(A)}</b>
          </div>
          <b className="small" style={{ marginTop: 6 }}>
            {tr("What it owes")}
          </b>
          {loans > 0 && line(tr("Loans"), loans)}
          {morts > 0 && line(tr("Office mortgages"), morts)}
          {tax > 0 && line(tr("Corporate tax so far this year"), tax, tr("due in January"))}
          {L === 0 && <span className="mute small">{tr("Nothing.")}</span>}
          <div className="row between small" style={{ borderTop: "1px solid var(--line)", paddingTop: 6 }}>
            <b>{tr("Total")}</b>
            <b className="num">{fmt$(L)}</b>
          </div>
          <div className="row between" style={{ marginTop: 6 }}>
            <b>{tr("Net worth (equity)")}</b>
            <b className={"num " + (E >= 0 ? "good" : "bad")}>{fmt$(E)}</b>
          </div>
        </div>
        <div className="card">
          <div className="row between">
            <h3>{tr("Business cash")}</h3>
            <div className="seg" role="group" aria-label={tr("Cash range")}>
              <button aria-pressed={range === "d"} onClick={() => setRange("d")}>
                {tr("Daily, 6 months")}
              </button>
              <button aria-pressed={range === "all"} onClick={() => setRange("all")} disabled={monthsWithBal.length < 2}>
                {tr("Monthly, all")}
              </button>
            </div>
          </div>
          <Chart
            h={220}
            xl={cashX}
            labels={cashL}
            zero
            series={[{ v: cashV, c: "var(--info)", name: tr("Cash"), area: true }]}
            fmt={(v) => fmtK(v)}
          />
          {monthsWithBal.length < 2 && (
            <p className="dim tiny" style={{ margin: 0 }}>
              {tr("Month-end balances are kept from now on; the monthly view fills in as months close.")}
            </p>
          )}
        </div>
      </div>
      {M.length >= 2 ? (
        <>
          <div className="card">
            <h3>{tr("Revenue, costs and profit by month")}</h3>
            <Chart
              h={200}
              xl={mx}
              labels={[first, lastL]}
              zero
              series={[
                { v: M.map((m) => m.rev), c: "var(--good)", name: tr("Revenue") },
                { v: M.map((m) => m.cost), c: "var(--bad)", name: tr("Costs") },
                { v: M.map((m) => m.rev - m.cost), c: "var(--warn)", name: tr("Profit"), dash: true },
              ]}
              fmt={(v) => fmtK(v)}
            />
          </div>
          <div className="grid g2">
            <div className="card">
              <h3>{tr("Where revenue came from")}</h3>
              <Chart
                xl={mx}
                labels={[first, lastL]}
                series={(() => {
                  const keys = [...new Set(M.flatMap((m) => Object.keys(m.books.rev).map((k) => k.split("|")[0])))];
                  const C = ["var(--good)", "var(--info)", "var(--warn)", "var(--purple, #a78bfa)", "var(--cyan, #67e8f9)"];
                  return keys.slice(0, 5).map((k, i) => ({
                    v: M.map((m) =>
                      Object.entries(m.books.rev)
                        .filter(([x]) => x.split("|")[0] === k)
                        .reduce((a, [, v]) => a + v, 0),
                    ),
                    c: C[i],
                    name: tx(k),
                  }));
                })()}
                fmt={(v) => fmtK(v)}
              />
            </div>
            <div className="card">
              <h3>{tr("Where money went")}</h3>
              <Chart
                xl={mx}
                labels={[first, lastL]}
                series={(() => {
                  const tot = new Map<string, number>();
                  for (const m of M)
                    for (const [k, v] of Object.entries(m.books.exp))
                      if (!k.includes("(non-cash)")) tot.set(k.split("|")[0], (tot.get(k.split("|")[0]) ?? 0) + v);
                  const keys = [...tot.entries()]
                    .sort((a, b) => b[1] - a[1])
                    .slice(0, 5)
                    .map(([k]) => k);
                  const C = ["var(--bad)", "var(--warn)", "var(--info)", "var(--purple, #a78bfa)", "var(--cyan, #67e8f9)"];
                  return keys.map((k, i) => ({
                    v: M.map((m) =>
                      Object.entries(m.books.exp)
                        .filter(([x]) => x.split("|")[0] === k && !x.includes("(non-cash)"))
                        .reduce((a, [, v]) => a + v, 0),
                    ),
                    c: C[i],
                    name: tx(k),
                  }));
                })()}
                fmt={(v) => fmtK(v)}
              />
            </div>
          </div>
          {monthsWithBal.length >= 2 && (
            <div className="grid g2">
              <div className="card">
                <h3>{tr("MRR and debt")}</h3>
                <Chart
                  xl={(i) => monthsWithBal[i]?.label ?? ""}
                  labels={[monthsWithBal[0].label, monthsWithBal[monthsWithBal.length - 1].label]}
                  series={[
                    { v: monthsWithBal.map((m) => m.mrr ?? 0), c: "var(--good)", name: "MRR" },
                    { v: monthsWithBal.map((m) => m.debt ?? 0), c: "var(--bad)", name: "Owed (loans, mortgages)", dash: true },
                  ]}
                  fmt={(v) => fmtK(v)}
                />
              </div>
              <div className="card">
                <h3>{tr("Your savings")}</h3>
                <Chart
                  xl={(i) => monthsWithBal[i]?.label ?? ""}
                  labels={[monthsWithBal[0].label, monthsWithBal[monthsWithBal.length - 1].label]}
                  series={[{ v: monthsWithBal.map((m) => m.savings ?? 0), c: "var(--info)", name: tr("Savings"), area: true }]}
                  fmt={(v) => fmtK(v)}
                />
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="empty">{tr("Monthly charts appear after the first month closes (books close on the 1st).")}</div>
      )}
    </div>
  );
}

/** [#27] The board of directors: who sits on it, its confidence, this quarter's target and its meetings. */
export function BoardCard({ s }: { s: GameState }) {
  const b = s.board;
  if (!b) return null;
  const K = kindLabels(),
    now = mrr(s);
  return (
    <div className="card stack" style={{ gap: 6 }}>
      <div className="cardh">
        <h3>{tr("Board of directors")}</h3>
        <Pill k={b.conf >= 60 ? "good" : b.conf >= 40 ? "warn" : "bad"}>{tr("Confidence {{v0}}/100", { v0: b.conf })}</Pill>
      </div>
      {b.seats.map((x, i) => (
        <div key={`${tx(x.n)}-${i}`} className="row between small" style={{ gap: 8 }}>
          <span className="row" style={{ gap: 8, minWidth: 0 }}>
            <Av p={{ name: tx(x.n), founder: false }} plain />
            <span>{tx(x.n)}</span>
          </span>
          <span className="mute">{x.firm ? `${K[x.k]} · ${x.firm}` : K[x.k]}</span>
        </div>
      ))}
      {b.target && (
        <p className="small">
          {tr("This quarter's target: MRR {{v0}} (now {{v1}}).", { v0: fmt$(b.target.mrr), v1: fmt$(Math.round(now)) })}
        </p>
      )}
      {outsideControl(b) && (
        <p className="small warn">{tr("Investors and independents hold most seats: below 35 confidence they can replace the CEO.")}</p>
      )}
      {b.hist.length > 0 && (
        <div className="stack" style={{ gap: 2 }}>
          {b.hist
            .slice(-4)
            .reverse()
            .map((h) => (
              <div key={h.d} className="row between tiny">
                <span className="dim">{shortDate(s, h.d)}</span>
                <span className="num">
                  {tr("MRR {{v0}} / target {{v1}} · {{st}}", {
                    v0: fmt$(h.mrr),
                    v1: fmt$(h.target),
                    st: h.mrr >= h.target ? tr("met") : tr("missed"),
                  })}
                </span>
              </div>
            ))}
        </div>
      )}
      <p className="dim tiny">
        {tr(
          "It meets every quarter, sets an MRR target from the growth investors expect (×3 a year for two years, then ×2) and votes on budgets that leave under 12 months of runway, on the CEO, and on any big sale or IPO.",
        )}
      </p>
    </div>
  );
}
