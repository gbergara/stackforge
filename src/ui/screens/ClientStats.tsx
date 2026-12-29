import { CompanyHistory } from "./CompanyHistory";
import { SortableTable } from "../SortableTable";
import { tr, tx } from "../../i18n";
// Client work → Stats: what client work has earned, how many jobs, how reliably, for whom, by year and month.
import { useState } from "react";
import { fmt$, fmtK, year, type GameState } from "../../engine";
import { MONTHS, dateOf, dateLoc } from "../../engine/core";
import { Chart, Kpi } from "../kit";

const cw = (rev: Record<string, number>) =>
  Object.entries(rev)
    .filter(([k]) => k.startsWith("Client work"))
    .reduce((a, [, v]) => a + v, 0);
const mkey = (s: GameState, d: number) => {
  const x = dateOf(s, d);
  return `${MONTHS[x.getMonth()]} ${x.getFullYear()}`;
};
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "—");

export function ClientStats({ s }: { s: GameState }) {
  const [sort, setSort] = useState<"paid" | "gigs" | "sat">("paid");
  const months = [
    ...s.monthly.map((m) => ({ l: m.label, rev: cw(m.books.rev), bad: m.books.exp["Client work|Bad debts"] ?? 0 })),
    { l: mkey(s, s.day), rev: cw(s.books.rev), bad: s.books.exp["Client work|Bad debts"] ?? 0 },
  ];
  const firstI = months.findIndex((m) => m.rev > 0),
    ms = firstI < 0 ? [] : months.slice(firstI);
  const earned = ms.reduce((a, m) => a + m.rev, 0),
    bad = ms.reduce((a, m) => a + m.bad, 0);
  const H = s.gigHist,
    cl = Object.values(s.clients),
    onT = cl.reduce((a, c) => a + c.onTime, 0),
    late = cl.reduce((a, c) => a + c.late, 0),
    cancelled = cl.reduce((a, c) => a + (c.cancelled ?? 0), 0);
  const withPd = H.filter((h) => h.pd),
    perDay = withPd.length ? withPd.reduce((a, h) => a + h.pay, 0) / withPd.reduce((a, h) => a + h.pd!, 0) : 0;
  const repeat = cl.filter((c) => c.gigs >= 2).length,
    done = cl.filter((c) => c.gigs > 0);
  const penalties = H.filter((h) => h.late && h.penalty != null);
  const lateHistory = H.filter((h) => h.late).length;
  if (!s.gigsDone && !earned && !cancelled)
    return (
      <>
        {" "}
        <CompanyHistory s={s} />
        <div className="empty">
          <b>{tr("No client work delivered yet")}</b>
          {tr("Take an offer: stats appear here once jobs are done and paid.")}
        </div>
      </>
    );
  // jobs per month, aligned with the revenue months
  const jobsBy = new Map<string, number>();
  for (const h of H) jobsBy.set(mkey(s, h.day), (jobsBy.get(mkey(s, h.day)) ?? 0) + 1);
  const ma = ms.map((_, i) => {
    const w = ms.slice(Math.max(0, i - 11), i + 1);
    return w.reduce((a, m) => a + m.rev, 0) / w.length;
  });
  // by year
  const yrs = new Map<number, { rev: number; jobs: number; late: number; pay: number; pd: number; pdPay: number; auto: number }>();
  for (const m of ms) {
    const y = +m.l.slice(-4),
      e = yrs.get(y) ?? { rev: 0, jobs: 0, late: 0, pay: 0, pd: 0, pdPay: 0, auto: 0 };
    e.rev += m.rev;
    yrs.set(y, e);
  }
  for (const h of H) {
    const y = year(s, h.day),
      e = yrs.get(y) ?? { rev: 0, jobs: 0, late: 0, pay: 0, pd: 0, pdPay: 0, auto: 0 };
    e.jobs++;
    e.pay += h.pay;
    if (h.late) e.late++;
    if (h.pd) {
      e.pd += h.pd;
      e.pdPay += h.pay;
    }
    if (h.auto) e.auto++;
    yrs.set(y, e);
  }
  const ys = [...yrs.entries()].sort((a, b) => b[0] - a[0]);
  // by client type and by team
  const group = (f: (h: (typeof H)[number]) => string | undefined) => {
    const g = new Map<string, { n: number; pay: number }>();
    for (const h of H) {
      const k = f(h);
      if (!k) continue;
      const e = g.get(k) ?? { n: 0, pay: 0 };
      e.n++;
      e.pay += h.pay;
      g.set(k, e);
    }
    return [...g.entries()].sort((a, b) => b[1].pay - a[1].pay);
  };
  const byType = group((h) => h.ctype ?? s.clients[h.client]?.type),
    byTeam = group((h) => h.team || undefined),
    maxT = Math.max(1, ...byType.map(([, v]) => v.pay));
  const top = [...done]
    .sort((a, b) => (sort === "paid" ? b.paid - a.paid : sort === "gigs" ? b.gigs - a.gigs : b.sat - a.sat))
    .slice(0, 12);
  const autoN = H.filter((h) => h.auto).length;
  return (
    <div className="stack" style={{ gap: 14 }}>
      <CompanyHistory s={s} />
      <div className="kpis" data-deliveries="">
        <Kpi
          l={tr("Earned from clients")}
          v={fmt$(Math.round(earned))}
          sub={tr("since {{v0}}{{v1}}", { v0: ms[0]?.l ?? "—", v1: bad ? ` · ${fmt$(Math.round(bad))} never paid` : "" })}
          c="var(--good)"
        />
        <Kpi l={tr("Jobs delivered")} v={String(s.gigsDone)} sub={tr("{{length}} in progress", { length: s.contracts.length })} />
        <Kpi
          l={tr("On time")}
          v={
            onT + late
              ? (onT / (onT + late)).toLocaleString(dateLoc(), { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 })
              : "—"
          }
          sub={tr("{{onT}} on time, {{late}} late", { onT, late })}
          c={onT + late && late / (onT + late) > 0.2 ? "var(--bad)" : undefined}
        />
        <Kpi l={tr("Cancelled for lateness")} v={String(cancelled)} sub={tr("Excluded from deliveries")} />
        {lateHistory > 0 && (
          <Kpi
            l={tr("Late penalties")}
            v={penalties.length ? fmt$(penalties.reduce((sum, h) => sum + h.penalty!, 0)) : "—"}
            sub={tr("Fees recorded for {{n}} of {{total}} late deliveries in saved history", { n: penalties.length, total: lateHistory })}
          />
        )}
        <Kpi
          l={tr("Average job")}
          v={H.length ? fmt$(Math.round(H.reduce((a, h) => a + h.pay, 0) / H.length)) : "—"}
          sub={perDay ? tr("{{v0}} a person-day", { v0: fmt$(Math.round(perDay)) }) : tr("per job")}
        />
        <Kpi
          l={tr("Clients with a job delivered")}
          v={String(done.length)}
          sub={tr("{{repeat}} came back ({{v1}})", { repeat, v1: pct(repeat, done.length) })}
        />
      </div>
      {ms.length > 1 && (
        <div className="card">
          <h3>
            {tr("Earned per month")} <span className="mute small">{tr("invoices and deposits paid; dashed = 12-month average")}</span>
          </h3>
          <Chart
            h={160}
            fmt={fmtK}
            zero
            series={[
              { v: ms.map((m) => m.rev), c: "var(--good)", name: tr("Earned"), area: true },
              { v: ma, c: "var(--info)", name: tr("12-month average"), dash: true },
            ]}
            xl={(i) => ms[i]?.l ?? ""}
          />
        </div>
      )}
      {ms.length > 1 && (
        <div className="card">
          <h3>{tr("Jobs delivered per month")}</h3>
          <Chart
            h={110}
            zero
            series={[{ v: ms.map((m) => jobsBy.get(m.l) ?? 0), c: "var(--acc)", name: tr("Jobs"), area: true }]}
            xl={(i) => ms[i]?.l ?? ""}
          />
        </div>
      )}
      <div className="card pad0 scroll">
        <div style={{ padding: "12px 14px 0" }}>
          <h3>{tr("By year")}</h3>
        </div>
        <SortableTable className="table">
          <thead>
            <tr>
              <th>{tr("Year")}</th>
              <th className="r">{tr("Earned")}</th>
              <th className="r">{tr("Jobs")}</th>
              <th className="r">{tr("Average job")}</th>
              <th className="r">{tr("Per person-day")}</th>
              <th className="r">{tr("On time")}</th>
              {autoN > 0 && <th className="r">{tr("By autopilot")}</th>}
            </tr>
          </thead>
          <tbody>
            {ys.map(([y, e]) => (
              <tr key={y}>
                <td>
                  {y}
                  {y === year(s) ? <span className="dim tiny"> {tr("so far")}</span> : ""}
                </td>
                <td className="r num good">{fmt$(Math.round(e.rev))}</td>
                <td className="r num">{e.jobs}</td>
                <td className="r num">{e.jobs ? fmt$(Math.round(e.pay / e.jobs)) : "—"}</td>
                <td className="r num">{e.pd ? fmt$(Math.round(e.pdPay / e.pd)) : "—"}</td>
                <td className="r num">{pct(e.jobs - e.late, e.jobs)}</td>
                {autoN > 0 && <td className="r num">{e.auto}</td>}
              </tr>
            ))}
          </tbody>
        </SortableTable>
      </div>
      <div className="grid g2" style={{ alignItems: "start" }}>
        <div className="card pad0 scroll">
          <div className="row between" style={{ padding: "12px 14px 0" }}>
            <h3>{tr("Top clients")}</h3>
            <div className="seg" role="group" aria-label={tr("Sort clients")}>
              {(
                [
                  ["paid", tr("Earned")],
                  ["gigs", tr("Jobs")],
                  ["sat", tr("Happiest")],
                ] as const
              ).map(([k, l]) => (
                <button key={k} aria-pressed={sort === k} onClick={() => setSort(k)}>
                  {l}
                </button>
              ))}
            </div>
          </div>
          <SortableTable key={sort} className="table small">
            <thead>
              <tr>
                <th>{tr("Client")}</th>
                <th className="r">{tr("Jobs")}</th>
                <th className="r">{tr("Earned")}</th>
                <th className="r">{tr("Late")}</th>
                <th className="r">{tr("Happy")}</th>
              </tr>
            </thead>
            <tbody>
              {top.map((c) => (
                <tr key={c.name}>
                  <td>
                    {tx(c.name)}
                    {c.big ? <span className="dim tiny"> {tr("· big")}</span> : ""}
                    <div className="dim tiny">{tx(c.type)}</div>
                  </td>
                  <td className="r num">{c.gigs}</td>
                  <td className="r num">{fmt$(Math.round(c.paid))}</td>
                  <td className={"r num " + (c.late ? "bad" : "")}>{c.late}</td>
                  <td className={"r num " + (c.sat >= 70 ? "good" : c.sat < 40 ? "bad" : "")}>{Math.round(c.sat)}</td>
                </tr>
              ))}
            </tbody>
          </SortableTable>
        </div>
        <div className="stack" style={{ gap: 14 }}>
          {byType.length > 0 && (
            <div className="card stack" style={{ gap: 5 }}>
              <h3>
                {tr("By kind of client")} <span className="mute small">{tr("last {{length}} jobs", { length: H.length })}</span>
              </h3>
              {byType.map(([k, v]) => (
                <div key={k} className="hbar">
                  <span className="mute">{tx(k)}</span>
                  <span className="pbar">
                    <i style={{ width: `${(v.pay / maxT) * 100}%`, background: "var(--good)" }} />
                  </span>
                  <span className="num r">
                    {fmtK(v.pay)} · {v.n}
                  </span>
                </div>
              ))}
            </div>
          )}
          {byTeam.length > 1 && (
            <div className="card stack" style={{ gap: 4 }}>
              <h3>{tr("By team")}</h3>
              {byTeam.map(([k, v]) => (
                <div key={k} className="row between small">
                  <span>{tx(k)}</span>
                  <span className="num">{tr("{{n}} jobs · {{v1}}", { n: v.n, v1: fmt$(Math.round(v.pay)) })}</span>
                </div>
              ))}
            </div>
          )}
          <div className="card pad0 scroll">
            <div style={{ padding: "12px 14px 0" }}>
              <h3>{tr("Latest jobs")}</h3>
            </div>
            <SortableTable className="table small">
              <thead>
                <tr>
                  <th>{tr("Month")}</th>
                  <th>{tr("Job")}</th>
                  <th>{tr("Paid")}</th>
                  <th>{tr("Status")}</th>
                </tr>
              </thead>
              <tbody>
                {H.slice()
                  .reverse()
                  .slice(0, 10)
                  .map((h, i) => (
                    <tr key={i}>
                      <td data-sort={h.day} className="dim num">
                        {mkey(s, h.day)}
                      </td>
                      <td>
                        {tx(h.title)}
                        <div className="dim tiny">
                          {h.client}
                          {h.team ? ` · ${h.team}` : ""}
                          {h.auto ? tr(" · autopilot") : ""}
                        </div>
                      </td>
                      <td data-sort={h.pay} className="r num">
                        {fmt$(h.pay)}
                      </td>
                      <td className={h.late ? "bad" : "good"}>
                        {h.late
                          ? h.penalty != null
                            ? tr("Late · penalty {{amount}}", { amount: fmt$(h.penalty) })
                            : tr("Late")
                          : tr("on time")}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </SortableTable>
          </div>
        </div>
      </div>
      <p className="dim tiny" style={{ margin: 0 }}>
        {tr(
          "Earned = client money that reached your account (deposits and paid invoices), by month. Jobs, averages and per-kind figures use the last {{length}} delivered jobs{{v1}}. Per person-day counts only jobs delivered since this was tracked.",
          {
            length: H.length,
            v1: s.gigsDone > H.length ? tr(" (of {{gigsDone}}; older ones weren't kept)", { gigsDone: s.gigsDone }) : "",
          },
        )}
      </p>
    </div>
  );
}
