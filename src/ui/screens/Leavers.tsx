import { SortableTable } from "../SortableTable";
import { tr, perLang, tx } from "../../i18n";
import { openPerson } from "../face";
import { shortDate, year, type GameState } from "../../engine";
import { exitReasons, turnover } from "../../engine/exits";
import { backOffice } from "../../engine/hr";
import { Chart, Kpi, Pill, openDeep } from "../kit";
import { replaceExit } from "./Team";

const KIND: Record<string, [string, string]> = perLang(() => ({
  resigned: [tr("Quit"), "warn"],
  poached: [tr("Hired away"), "bad"],
  "let go": [tr("Let go"), ""],
  probation: [tr("Failed probation"), ""],
  "contract ended": [tr("Contract ended"), ""],
  sold: [tr("Went with a company you sold"), ""],
}));
const yrs = (d: number) => (d >= 365 ? `${(d / 365).toFixed(1)} yr` : `${Math.round(d / 30)} mo`);

/** Team → Leavers: who left, why, and how fast people turn over. */
export function Leavers({ s }: { s: GameState }) {
  const ex = (s.exits ?? []).slice().reverse(),
    tv = turnover(s),
    why = exitReasons(s),
    hr = backOffice(s).people;
  const cur = tv[tv.length - 1];
  if (!ex.length)
    return (
      <div className="empty">
        <b>{tr("Nobody has left yet")}</b>
        {tr("When someone quits, is hired away or let go, they appear here{{v0}}.", {
          v0: hr.cap ? tr(", with what {{v0}} learned in the exit interview", { v0: hr.who.split(" ")[0] }) : "",
        })}
      </div>
    );
  const maxN = Math.max(1, ...why.reasons.map((r) => r.n));
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="grid g4">
        <Kpi
          l={tr("Turnover this year")}
          v={cur ? `${Math.round(cur.rate * 100)}%` : "—"}
          sub={
            cur
              ? tr("{{left}} left · {{v1}} people on average{{v2}}", {
                  left: cur.left,
                  v1: cur.avg.toFixed(1),
                  v2: cur.y === year(s) ? tr(" · annualised") : "",
                })
              : ""
          }
          c={cur && cur.rate > 0.2 ? "var(--bad)" : undefined}
        />
        <Kpi l={tr("Quit or hired away")} v={why.quits} sub={tr("average stay {{v0}}", { v0: yrs(why.tenure) })} />
        <Kpi l={tr("Regretted")} v={why.regret} sub={tr("top third of their department")} c={why.regret ? "var(--warn)" : undefined} />
        <Kpi
          l={tr("Underpaid when they quit")}
          v={why.quits ? tr("{{a}} of {{b}}", { a: why.underpaid, b: why.quits }) : "—"}
          sub={tr("under 90% of their local market")}
        />
      </div>
      <p className="mute small" style={{ margin: 0 }}>
        {tr(
          "Software companies typically lose 13–20% of their people a year (LinkedIn Talent Insights 2018: tech had the highest turnover of any industry, ≈13%). Above 20%, knowledge walks out faster than you can hire it back.",
        )}
      </p>
      <div className="grid g2" style={{ alignItems: "start" }}>
        <div className="card stack" style={{ gap: 8 }}>
          <h3>{tr("Why they quit")}</h3>
          {why.told ? (
            why.reasons.map((r) => (
              <div key={r.k} className="hbar" style={{ gridTemplateColumns: "minmax(0, 1fr) 120px 40px" }}>
                <span className="small">{tx(r.k)}</span>
                <span className="pbar">
                  <i style={{ width: `${(r.n / maxN) * 100}%`, background: "var(--bad)" }} />
                </span>
                <span className="num r small" title={tr("average morale effect {{v0}}", { v0: Math.round(r.avg) })}>
                  {r.n}
                </span>
              </div>
            ))
          ) : (
            <p className="mute small">
              {tr("{{quits}} left, but nobody held exit interviews. A recruiter or HR person asks every leaver why.", { quits: why.quits })}
            </p>
          )}
          {why.told > 0 && why.told < why.quits && (
            <p className="dim tiny">{tr("{{v0}} left before you had HR: reasons unknown.", { v0: why.quits - why.told })}</p>
          )}
          {why.to.length > 0 && (
            <>
              <h3 style={{ marginTop: 6 }}>{tr("Where they went")}</h3>
              {why.to.map(([c, n]) => (
                <div key={c} className="row between small">
                  <span>{c}</span>
                  <b className="num">{n}</b>
                </div>
              ))}
            </>
          )}
        </div>
        <div className="card stack" style={{ gap: 8 }}>
          <h3>{tr("Turnover by year")}</h3>
          {tv.length > 1 && (
            <Chart
              h={120}
              series={[{ v: tv.map((r) => r.rate * 100), c: "var(--warn)", name: "turnover %", area: true }]}
              fmt={(v) => `${Math.round(v)}%`}
              xl={(i) => String(tv[i]?.y ?? "")}
              zero
            />
          )}
          <SortableTable className="table">
            <thead>
              <tr>
                <th>{tr("Year")}</th>
                <th className="r">{tr("Left")}</th>
                <th className="r">{tr("Of which quit")}</th>
                <th className="r">{tr("Avg. staff")}</th>
                <th className="r">{tr("Turnover")}</th>
              </tr>
            </thead>
            <tbody>
              {tv
                .slice()
                .reverse()
                .map((r) => (
                  <tr key={r.y}>
                    <td>{r.y}</td>
                    <td className="r num">{r.left}</td>
                    <td className="r num">{r.quit}</td>
                    <td className="r num">{r.avg.toFixed(1)}</td>
                    <td className={"r num " + (r.rate > 0.2 ? "bad" : "")}>{Math.round(r.rate * 100)}%</td>
                  </tr>
                ))}
            </tbody>
          </SortableTable>
        </div>
      </div>
      {(() => {
        const pr = ex.filter((x) => x.kind === "probation");
        if (!pr.length) return null;
        const by = pr.filter((x) => x.review && x.review.by !== "You").length;
        return (
          <div className="card pad0 scroll">
            <div className="cardh" style={{ padding: "12px 14px 0" }}>
              <h3>{tr("Failed probation ({{length}})", { length: pr.length })}</h3>
              <span className="mute small">
                {tr("{{v0}}the numbers they had, to catch unfair calls", { v0: by ? tr("{{by}} decided by managers · ", { by }) : "" })}
              </span>
            </div>
            <SortableTable className="table">
              <thead>
                <tr>
                  <th>{tr("Left")}</th>
                  <th>{tr("Who")}</th>
                  <th>{tr("Decided by")}</th>
                  <th>{tr("Why")}</th>
                  <th className="r" title={tr("Output per day against others in their department (percentile)")}>
                    {tr("Output")}
                  </th>
                  <th className="r" title={tr("Days worked of the working days since they joined")}>
                    {tr("Days worked")}
                  </th>
                  <th
                    className="r"
                    title={tr("Work recorded, against what an average colleague in the same role records in the same number of days")}
                  >
                    {tr("Work vs role")}
                  </th>
                  <th className="r">{tr("Skill")}</th>
                  <th className="r">{tr("Pay vs market")}</th>
                  <th className="r">{tr("Morale")}</th>
                </tr>
              </thead>
              <tbody>
                {pr.map((x) => {
                  const r = x.review;
                  return (
                    <tr key={x.id + x.d}>
                      <td data-sort={x.d} className="num">
                        {shortDate(s, x.d)} {year(s, x.d)}
                      </td>
                      <td>
                        <button className="linkbtn" onClick={() => openPerson(x.id)}>
                          <b>{tx(x.name)}</b>
                        </button>{" "}
                        <span className="dim small">{x.role}</span>
                      </td>
                      {r ? (
                        <>
                          <td className="small">{r.by}</td>
                          <td className="small">{tx(r.why)}</td>
                          <td className={"r num " + (r.pct != null && r.pct < 0.1 ? "bad" : r.pct != null && r.pct >= 0.5 ? "good" : "")}>
                            {r.pct != null ? (
                              tr("{{v0}}th of {{peers}}", { v0: Math.round(r.pct * 100), peers: r.peers })
                            ) : (
                              <span className="dim">{tr("too new")}</span>
                            )}
                          </td>
                          <td className={"r num " + (r.days < r.expected * 0.25 ? "bad" : "")}>
                            {r.days} / {r.expected}
                          </td>
                          <td className={"r num " + (r.roleWork != null && r.work < r.roleWork * 0.25 ? "bad" : "")}>
                            {r.roleWork != null ? (
                              `${Math.round((r.work / Math.max(1e-9, r.roleWork)) * 100)}%`
                            ) : (
                              <span className="dim">{tr("no peers")}</span>
                            )}
                          </td>
                          <td className="r num">{r.skill}</td>
                          <td className={"r num " + (r.pay > 1.3 ? "bad" : "")}>{Math.round(r.pay * 100)}%</td>
                          <td className="r num">{r.morale}</td>
                        </>
                      ) : (
                        <td colSpan={8} className="dim small">
                          {tr("Left before reviews were recorded.")}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </SortableTable>
          </div>
        );
      })()}
      <div className="card pad0 scroll">
        <SortableTable className="table">
          <thead>
            <tr>
              <th>{tr("Left")}</th>
              <th>{tr("Who")}</th>
              <th>{tr("How")}</th>
              <th className="r">{tr("Stayed")}</th>
              <th className="r">{tr("Pay vs market")}</th>
              <th>{tr("Exit interview")}</th>
            </tr>
          </thead>
          <tbody>
            {ex.map((x) => (
              <tr key={x.id + x.d}>
                <td data-sort={x.d} className="num">
                  {shortDate(s, x.d)} {year(s, x.d)}
                </td>
                <td>
                  <button
                    className="linkbtn"
                    title={x.snap ? tr("Open their record") : tr("Summary only (left before records were kept)")}
                    onClick={() => openPerson(x.id)}
                  >
                    <b>{tx(x.name)}</b>
                  </button>{" "}
                  <span className="dim small">{x.role}</span>
                  {!x.replaced && x.kind !== "probation" ? (
                    <>
                      {" "}
                      <button
                        className="btn sm ghost"
                        onClick={() => {
                          replaceExit(x);
                          openDeep("team", { team: "hiring" });
                        }}
                      >
                        {tr("Replace")}
                      </button>
                    </>
                  ) : x.replaced ? (
                    <span className="dim tiny"> {tr("· replaced")}</span>
                  ) : null}
                  {x.back ? <span className="good tiny"> {tr("· came back")}</span> : null}
                  {x.regret ? (
                    <>
                      {" "}
                      <Pill k="warn" title={tr("Top third of their department's output")}>
                        {tr("regretted")}
                      </Pill>
                    </>
                  ) : null}
                </td>
                <td>
                  <Pill k={KIND[x.kind][1]}>{KIND[x.kind][0]}</Pill>
                  {x.to ? <span className="dim small"> {tr("to {{n}}", { n: x.to })}</span> : null}
                </td>
                <td className="r num">{yrs(x.days)}</td>
                <td className={"r num " + (x.pay < 0.9 ? "bad" : x.pay > 1.1 ? "good" : "")}>{Math.round(x.pay * 100)}%</td>
                <td className="small">
                  {x.reasons?.length ? (
                    x.reasons.map((r) => `${tx(r.k).toLowerCase()} (${r.v})`).join(", ")
                  ) : x.kind === "resigned" || x.kind === "poached" ? (
                    <span className="dim">{tr("no interview")}</span>
                  ) : (
                    <span className="dim">—</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </SortableTable>
      </div>
    </div>
  );
}
