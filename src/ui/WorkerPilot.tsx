// [#321] Worker mode: the simulation runs in a dedicated Worker; this screen reads compact indexed projections
// (dashboard, finance, paged products, people, teams and jobs) and explicit checkpoints, never a full-state clone.
import { useEffect, useState } from "react";
import { fmt$, fmtK, fmtN } from "../engine";
import type { FinanceProjection, JobsProjection, PeopleProjection, ProductsProjection, TeamsProjection } from "../engine/projection";
import { tr, tx, useLang } from "../i18n";
import { Chart } from "./kit";
import { LangPicker, ThemePicker } from "./pickers";
import {
  setEngineMode,
  useEngineMode,
  useToast,
  useWorkerCheckpointDay,
  useWorkerError,
  useWorkerProjection,
  workerCommand,
  workerProject,
  workerSnapshot,
  workerTickDay,
} from "./store";

type WorkerTab = "dashboard" | "finance" | "products" | "people" | "teams" | "jobs";

export function WorkerPilot() {
  const mode = useEngineMode();
  const p = useWorkerProjection();
  const error = useWorkerError();
  const checkpointDay = useWorkerCheckpointDay();
  const tst = useToast();
  const { lang } = useLang();
  const SPEEDS: [number, string][] = [
    [0, tr("Pause")],
    [1, "1×"],
    [3, "3×"],
    [10, "10×"],
    [30, "30×"],
  ];
  const [tab, setTab] = useState<WorkerTab>("dashboard");
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [pq, setPq] = useState("");
  const [pPage, setPPage] = useState(1);
  const [tq, setTq] = useState("");
  const [tPage, setTPage] = useState(1);
  const [people, setPeople] = useState<PeopleProjection | null>(null);
  const [jobs, setJobs] = useState<JobsProjection | null>(null);
  const [finance, setFinance] = useState<FinanceProjection | null>(null);
  const [products, setProducts] = useState<ProductsProjection | null>(null);
  const [teams, setTeams] = useState<TeamsProjection | null>(null);
  const [viewError, setViewError] = useState("");
  const gameId = p?.gameId;

  // Saved preference: boot on the worker dashboard and hand it the current game snapshot if no client exists yet.
  useEffect(() => {
    if (mode === "worker" && !p) void setEngineMode("worker");
  }, [mode, p]);

  useEffect(() => {
    if (tab !== "finance" || mode !== "worker") return;
    void gameId;
    void lang;
    let alive = true;
    void workerProject({ screen: "finance" })
      .then((r) => {
        if (alive && r.screen === "finance") {
          setFinance(r.projection as FinanceProjection);
          setViewError("");
        }
      })
      .catch((e) => {
        if (alive) setViewError(String((e as Error)?.message ?? e));
      });
    return () => {
      alive = false;
    };
  }, [tab, mode, gameId, lang]);

  useEffect(() => {
    if (tab !== "people" || mode !== "worker") return;
    void gameId;
    void lang;
    let alive = true;
    const timer = setTimeout(() => {
      void workerProject({ screen: "people", query: { q, page, pageSize: 10 } })
        .then((r) => {
          if (alive && r.screen === "people") {
            setPeople(r.projection as PeopleProjection);
            setViewError("");
          }
        })
        .catch((e) => {
          if (alive) setViewError(String((e as Error)?.message ?? e));
        });
    }, 120);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [tab, q, page, mode, gameId, lang]);

  useEffect(() => {
    if (tab !== "products" || mode !== "worker") return;
    void gameId;
    void lang;
    let alive = true;
    const timer = setTimeout(() => {
      void workerProject({ screen: "products", query: { q: pq, page: pPage, pageSize: 10 } })
        .then((r) => {
          if (alive && r.screen === "products") {
            setProducts(r.projection as ProductsProjection);
            setViewError("");
          }
        })
        .catch((e) => {
          if (alive) setViewError(String((e as Error)?.message ?? e));
        });
    }, 120);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [tab, pq, pPage, mode, gameId, lang]);

  useEffect(() => {
    if (tab !== "teams" || mode !== "worker") return;
    void gameId;
    void lang;
    let alive = true;
    const timer = setTimeout(() => {
      void workerProject({ screen: "teams", query: { q: tq, page: tPage, pageSize: 10 } })
        .then((r) => {
          if (alive && r.screen === "teams") {
            setTeams(r.projection as TeamsProjection);
            setViewError("");
          }
        })
        .catch((e) => {
          if (alive) setViewError(String((e as Error)?.message ?? e));
        });
    }, 120);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [tab, tq, tPage, mode, gameId, lang]);

  useEffect(() => {
    if (tab !== "jobs" || mode !== "worker") return;
    void gameId;
    void lang;
    let alive = true;
    void workerProject({ screen: "jobs" })
      .then((r) => {
        if (alive && r.screen === "jobs") {
          setJobs(r.projection as JobsProjection);
          setViewError("");
        }
      })
      .catch((e) => {
        if (alive) setViewError(String((e as Error)?.message ?? e));
      });
    return () => {
      alive = false;
    };
  }, [tab, mode, gameId, lang]);

  const run = async (job: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    try {
      await job();
    } catch (e) {
      setViewError(String((e as Error)?.message ?? e));
    } finally {
      setBusy(false);
    }
  };
  const speed = p?.speed ?? 0;
  return (
    <div className="app worker-pilot">
      <header className="top">
        <div className="brand">
          <div className="logo" aria-hidden="true">
            S
          </div>
          <div>
            <b>{tr("Worker dashboard")}</b>
            <small>{tr("Simulation runs off the main thread")}</small>
          </div>
        </div>
        <div className="topstats">
          <span className="tstat">
            <span>{tr("Mode")}</span>
            <b>{tr("Worker")}</b>
          </span>
          <span className="tstat">
            <span>{tr("Checkpoint")}</span>
            <b>{checkpointDay != null ? tr("day {{day}}", { day: checkpointDay }) : "—"}</b>
          </span>
        </div>
        <div className="topactions">
          <LangPicker />
          <ThemePicker />
          <button type="button" className="btn sm primary" onClick={() => void setEngineMode("sync")}>
            {tr("Back to main thread")}
          </button>
        </div>
      </header>
      <main className="main" id="main">
        <div className="head slim">
          <div>
            <div className="eyebrow">{tr("Experimental engine pilot")}</div>
            <h1>{p ? p.company || tr("Freelancer") : tr("Starting the worker…")}</h1>
          </div>
          {p && (
            <div className="row">
              <span className="eyebrow">
                {p.date} · {tr("{{n}} people", { n: p.people })}
              </span>
            </div>
          )}
        </div>
        <p className="small mute">
          {tr(
            "Worker mode runs the authoritative simulation off the main thread and sends compact projections for the core views below. Full play screens stay on the main thread.",
          )}
        </p>
        {error && (
          <div className="alert bad" role="alert">
            <b>{tr("Worker status")}:</b> {error}
          </div>
        )}
        {viewError && (
          <div className="alert bad" role="alert">
            {viewError}
          </div>
        )}
        {!p ? (
          <section className="card stack" role="status">
            <p>{tr("Starting the simulation worker and asking for the dashboard projection…")}</p>
            <div className="row">
              <button type="button" className="btn sm" onClick={() => setEngineMode("sync")}>
                {tr("Back to main thread")}
              </button>
            </div>
          </section>
        ) : (
          <>
            <section className="card stack" style={{ gap: 10, marginBottom: 12 }}>
              <div className="row between" style={{ gap: 8, flexWrap: "wrap" }}>
                <div className="row" role="group" aria-label={tr("Time speed")}>
                  {SPEEDS.map(([v, l]) => (
                    <button
                      key={v}
                      type="button"
                      className={"btn sm" + (speed === v ? " primary" : "")}
                      aria-pressed={speed === v}
                      onClick={() => void workerCommand({ t: "speed", v })}
                    >
                      {l}
                    </button>
                  ))}
                </div>
                <div className="row">
                  <button type="button" className="btn sm" disabled={busy} onClick={() => void run(() => workerTickDay())}>
                    {tr("Advance one day")}
                  </button>
                  <button
                    type="button"
                    className="btn sm"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        await workerSnapshot("manual");
                        setViewError("");
                      })
                    }
                  >
                    {tr("Save now")}
                  </button>
                </div>
              </div>
              <div className="ktiles hqkpis">
                <div className="ktile">
                  <span>{tr("Day")}</span>
                  <b>{p.day}</b>
                  <small>{tr("{{year}} · day {{day}}", { year: p.year, day: p.day })}</small>
                </div>
                <div className="ktile">
                  <span>{tr("Cash")}</span>
                  <b>{fmtK(p.cash)}</b>
                  <small>{tr("Personal {{v0}}", { v0: fmtK(p.savings) })}</small>
                </div>
                <div className="ktile">
                  <span>{tr("MRR")}</span>
                  <b>{fmtK(p.mrr)}</b>
                  <small>{tr("Burn {{v0}}/mo", { v0: fmtK(p.burn) })}</small>
                </div>
                <div className="ktile">
                  <span>{p.staff ? tr("Team morale") : tr("Your morale")}</span>
                  <b>{p.morale}%</b>
                  <small>{tr("{{n}} staff · {{t}} teams", { n: p.staff, t: p.teams })}</small>
                </div>
              </div>
              <div className="row small" style={{ gap: 14, flexWrap: "wrap" }}>
                <span>
                  {tr("Runway")}: <b>{p.runway != null ? tr("{{v0}} months", { v0: p.runway }) : tr("covered")}</b>
                </span>
                <span>
                  {tr("Open jobs")}: <b>{p.openJobs}</b> · {tr("Applicants")}: <b>{p.applicants}</b>
                </span>
                <span>
                  {tr("Unread mail")}: <b>{p.unreadMail}</b> · {tr("Live products")}: <b>{p.liveProducts}</b>
                </span>
                <span>
                  {tr("Open bugs")}: <b>{p.bugs}</b>
                </span>
              </div>
            </section>
            <div className="tabs" role="tablist" aria-label={tr("Worker projections")}>
              {(
                [
                  ["dashboard", tr("Dashboard")],
                  ["finance", tr("Finance")],
                  ["products", tr("Products")],
                  ["people", tr("People")],
                  ["teams", tr("Teams")],
                  ["jobs", tr("Jobs")],
                ] as const
              ).map(([k, l]) => (
                <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>
                  {l}
                </button>
              ))}
            </div>
            {tab === "dashboard" && (
              <div className="grid g2" style={{ marginTop: 12, alignItems: "start" }}>
                <section className="card stack hqbriefcard">
                  <div className="cardh">
                    <h2>{tr("Products")}</h2>
                    <span className="small mute">{tr("{{n}} live", { n: p.liveProducts })}</span>
                  </div>
                  {p.products.length ? (
                    p.products.map((item) => (
                      <div key={item.id} className="row between small">
                        <span>
                          <b>{tx(item.name)}</b> <span className="mute">· {item.stage}</span>
                        </span>
                        <span className="num">
                          {fmtN(item.users)} {tr("users")} ·{" "}
                          {item.oneOff
                            ? tr("{{amount}} this month", { amount: fmtK(item.revenue) })
                            : tr("{{amount}}/mo", { amount: fmtK(item.revenue) })}
                        </span>
                      </div>
                    ))
                  ) : (
                    <p className="small mute">{tr("No products yet.")}</p>
                  )}
                </section>
                <section className="card stack hqbriefcard">
                  <div className="cardh">
                    <h2>{tr("Decisions waiting ({{length}})", { length: p.decisions.length })}</h2>
                  </div>
                  {p.decisions.length ? (
                    p.decisions.map((d) => (
                      <div key={d.id} className="brief-dec">
                        <b>{tx(d.title)}</b>
                        <div className="tiny mute">{tx(d.text)}</div>
                      </div>
                    ))
                  ) : (
                    <p className="small mute">{tr("Nothing waiting for a decision.")}</p>
                  )}
                </section>
                <section className="card stack hqbriefcard" style={{ gridColumn: "1 / -1" }}>
                  <div className="cardh">
                    <h2>{tr("Recent feed")}</h2>
                  </div>
                  {p.feed.length ? (
                    p.feed.map((f) => (
                      <div key={f.id} className="row between small">
                        <span>
                          <b>{tx(f.title)}</b> <span className="mute">{tx(f.text)}</span>
                        </span>
                        <span className="num mute">d{f.day}</span>
                      </div>
                    ))
                  ) : (
                    <p className="small mute">{tr("Nothing new.")}</p>
                  )}
                </section>
              </div>
            )}
            {tab === "finance" && (
              <section className="card stack" style={{ marginTop: 12 }}>
                {finance ? (
                  <>
                    <div className="ktiles hqkpis">
                      <div className="ktile">
                        <span>{tr("Cash")}</span>
                        <b>{fmtK(finance.cash)}</b>
                        <small>{tr("Personal {{v0}}", { v0: fmtK(finance.savings) })}</small>
                      </div>
                      <div className="ktile">
                        <span>{tr("MRR")}</span>
                        <b>{fmtK(finance.mrr)}</b>
                        <small>{tr("Net {{v0}}/mo", { v0: fmtK(finance.net) })}</small>
                      </div>
                      <div className="ktile">
                        <span>{tr("Costs")}</span>
                        <b>{fmtK(finance.burn)}</b>
                        <small>{tr("Payroll {{v0}}/mo", { v0: fmtK(finance.payroll) })}</small>
                      </div>
                      <div className="ktile">
                        <span>{tr("Runway")}</span>
                        <b>{finance.runway != null ? tr("{{v0}} months", { v0: finance.runway }) : tr("covered")}</b>
                        <small>{tr("Debt {{v0}}", { v0: fmtK(finance.debt) })}</small>
                      </div>
                    </div>
                    <Chart
                      label={tr("Cash and MRR over the last {{n}} days", { n: finance.cashHistory.length })}
                      series={[
                        { v: finance.cashHistory, c: "var(--acc)", name: tr("Cash") },
                        { v: finance.mrrHistory, c: "var(--good)", name: tr("MRR") },
                      ]}
                      fmt={fmtK}
                    />
                    <h3>{tr("Closed months")}</h3>
                    {finance.monthly.length ? (
                      <table className="table">
                        <thead>
                          <tr>
                            <th>{tr("Month")}</th>
                            <th className="r">{tr("Revenue")}</th>
                            <th className="r">{tr("Costs")}</th>
                            <th className="r">{tr("Profit")}</th>
                            <th className="r">{tr("MRR")}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {finance.monthly.map((m, i) => (
                            <tr key={m.day ?? m.label + i}>
                              <td>{m.label}</td>
                              <td className="r num">{fmt$(m.revenue)}</td>
                              <td className="r num">{fmt$(m.costs)}</td>
                              <td className="r num">{fmt$(m.profit)}</td>
                              <td className="r num">{m.mrr != null ? fmt$(m.mrr) : "—"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : (
                      <p className="small mute">{tr("No month has closed yet")}</p>
                    )}
                    {!!finance.loans.length && (
                      <>
                        <h3>{tr("Loans")}</h3>
                        <table className="table">
                          <thead>
                            <tr>
                              <th>{tr("Lender")}</th>
                              <th className="r">{tr("Balance")}</th>
                              <th className="r">{tr("APR")}</th>
                              <th className="r">{tr("Payment")}</th>
                              <th className="r">{tr("Left")}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {finance.loans.map((l) => (
                              <tr key={l.id}>
                                <td>{tx(l.lender)}</td>
                                <td className="r num">{fmt$(l.balance)}</td>
                                <td className="r num">{l.apr.toFixed(2)}%</td>
                                <td className="r num">{fmt$(l.payment)}</td>
                                <td className="r num">{l.left}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </>
                    )}
                  </>
                ) : (
                  <p className="small mute" role="status">
                    {tr("Loading the finance projection…")}
                  </p>
                )}
              </section>
            )}
            {tab === "products" && (
              <section className="card stack" style={{ marginTop: 12 }}>
                <div className="row between" style={{ gap: 8, flexWrap: "wrap" }}>
                  <label className="small">
                    <span className="mute">{tr("Search products")} </span>
                    <input
                      type="search"
                      value={pq}
                      onChange={(e) => {
                        setPq(e.target.value);
                        setPPage(1);
                      }}
                      aria-label={tr("Search products")}
                      placeholder={tr("Name, stage…")}
                    />
                  </label>
                  {products && (
                    <span className="small mute">
                      {tr("{{matched}} of {{total}} products", { matched: products.matched, total: products.total })}
                    </span>
                  )}
                </div>
                {products ? (
                  <>
                    <table className="table">
                      <thead>
                        <tr>
                          <th>{tr("Name")}</th>
                          <th>{tr("Stage")}</th>
                          <th className="r">{tr("Users")}</th>
                          <th className="r">{tr("Revenue")}</th>
                          <th className="r">{tr("Bugs")}</th>
                          <th className="r">{tr("Rating")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {products.rows.map((row) => (
                          <tr key={row.id}>
                            <td>
                              {tx(row.name)} <span className="dim small num">{row.version}</span>
                            </td>
                            <td>{row.stage}</td>
                            <td className="r num">{fmtN(row.users)}</td>
                            <td className="r num">
                              {row.oneOff
                                ? tr("{{amount}} this month", { amount: fmtK(row.revenue) })
                                : tr("{{amount}}/mo", { amount: fmtK(row.revenue) })}
                            </td>
                            <td className="r num">{row.bugs}</td>
                            <td className="r num">{row.rating.toFixed(1)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {!products.rows.length && (
                      <p className="small mute">{pq.trim() ? tr("No products match that search.") : tr("No products yet.")}</p>
                    )}
                    <div className="row between">
                      <button
                        type="button"
                        className="btn sm"
                        disabled={products.page <= 1}
                        onClick={() => setPPage((n) => Math.max(1, n - 1))}
                      >
                        {tr("Previous")}
                      </button>
                      <span className="small mute">{tr("Page {{page}} of {{pages}}", { page: products.page, pages: products.pages })}</span>
                      <button
                        type="button"
                        className="btn sm"
                        disabled={products.page >= products.pages}
                        onClick={() => setPPage((n) => n + 1)}
                      >
                        {tr("Next")}
                      </button>
                    </div>
                  </>
                ) : (
                  <p className="small mute" role="status">
                    {tr("Loading the products projection…")}
                  </p>
                )}
              </section>
            )}
            {tab === "people" && (
              <section className="card stack" style={{ marginTop: 12 }}>
                <div className="row between" style={{ gap: 8, flexWrap: "wrap" }}>
                  <label className="small">
                    <span className="mute">{tr("Search people")} </span>
                    <input
                      type="search"
                      value={q}
                      onChange={(e) => {
                        setQ(e.target.value);
                        setPage(1);
                      }}
                      aria-label={tr("Search people")}
                      placeholder={tr("Name, role, team…")}
                    />
                  </label>
                  {people && (
                    <span className="small mute">
                      {tr("{{matched}} of {{total}} people", { matched: people.matched, total: people.total })}
                    </span>
                  )}
                </div>
                {people ? (
                  <>
                    <table className="table">
                      <thead>
                        <tr>
                          <th>{tr("Name")}</th>
                          <th>{tr("Role")}</th>
                          <th>{tr("Team")}</th>
                          <th className="r">{tr("Level")}</th>
                          <th className="r">{tr("Salary")}</th>
                          <th className="r">{tr("Morale")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {people.rows.map((row) => (
                          <tr key={row.id}>
                            <td>
                              {row.founder ? tr("You") : row.name}
                              {row.onNotice && <span className="pill warn"> {tr("On notice")}</span>}
                            </td>
                            <td>{tx(row.title)}</td>
                            <td>{row.team}</td>
                            <td className="r num">{row.level}</td>
                            <td className="r num">{fmtK(row.salary)}</td>
                            <td className="r num">{row.morale}%</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {!people.rows.length && <p className="small mute">{tr("No people match that search.")}</p>}
                    <div className="row between">
                      <button
                        type="button"
                        className="btn sm"
                        disabled={people.page <= 1}
                        onClick={() => setPage((n) => Math.max(1, n - 1))}
                      >
                        {tr("Previous")}
                      </button>
                      <span className="small mute">{tr("Page {{page}} of {{pages}}", { page: people.page, pages: people.pages })}</span>
                      <button type="button" className="btn sm" disabled={people.page >= people.pages} onClick={() => setPage((n) => n + 1)}>
                        {tr("Next")}
                      </button>
                    </div>
                  </>
                ) : (
                  <p className="small mute" role="status">
                    {tr("Loading the people projection…")}
                  </p>
                )}
              </section>
            )}
            {tab === "teams" && (
              <section className="card stack" style={{ marginTop: 12 }}>
                <div className="row between" style={{ gap: 8, flexWrap: "wrap" }}>
                  <label className="small">
                    <span className="mute">{tr("Search teams")} </span>
                    <input
                      type="search"
                      value={tq}
                      onChange={(e) => {
                        setTq(e.target.value);
                        setTPage(1);
                      }}
                      aria-label={tr("Search teams")}
                      placeholder={tr("Team or lead…")}
                    />
                  </label>
                  {teams && (
                    <span className="small mute">
                      {tr("{{matched}} of {{total}} teams", { matched: teams.matched, total: teams.total })}
                    </span>
                  )}
                </div>
                {teams ? (
                  <>
                    <table className="table">
                      <thead>
                        <tr>
                          <th>{tr("Team")}</th>
                          <th>{tr("Lead")}</th>
                          <th className="r">{tr("Members")}</th>
                          <th className="r">{tr("Morale")}</th>
                          <th className="r">{tr("On notice")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {teams.rows.map((row) => (
                          <tr key={row.id}>
                            <td>{tx(row.name)}</td>
                            <td>{row.leadName || "—"}</td>
                            <td className="r num">{row.members}</td>
                            <td className="r num">{row.morale}%</td>
                            <td className="r num">{row.onNotice}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {!teams.rows.length && (
                      <p className="small mute">{tq.trim() ? tr("No teams match that search.") : tr("No teams yet.")}</p>
                    )}
                    <div className="row between">
                      <button
                        type="button"
                        className="btn sm"
                        disabled={teams.page <= 1}
                        onClick={() => setTPage((n) => Math.max(1, n - 1))}
                      >
                        {tr("Previous")}
                      </button>
                      <span className="small mute">{tr("Page {{page}} of {{pages}}", { page: teams.page, pages: teams.pages })}</span>
                      <button type="button" className="btn sm" disabled={teams.page >= teams.pages} onClick={() => setTPage((n) => n + 1)}>
                        {tr("Next")}
                      </button>
                    </div>
                  </>
                ) : (
                  <p className="small mute" role="status">
                    {tr("Loading the teams projection…")}
                  </p>
                )}
              </section>
            )}
            {tab === "jobs" && (
              <section className="card stack" style={{ marginTop: 12 }}>
                {jobs ? (
                  <>
                    <div className="row between small">
                      <b>{tr("Open positions")}</b>
                      <span className="mute">{tr("{{n}} open · {{a}} applicants", { n: jobs.openJobs, a: jobs.applicants })}</span>
                    </div>
                    {jobs.rows.length ? (
                      <table className="table">
                        <thead>
                          <tr>
                            <th>{tr("Role")}</th>
                            <th>{tr("Team")}</th>
                            <th className="r">{tr("Level")}</th>
                            <th className="r">{tr("Salary")}</th>
                            <th className="r">{tr("Applicants")}</th>
                            <th>{tr("Mode")}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {jobs.rows.map((row) => (
                            <tr key={row.id}>
                              <td>{tx(row.title)}</td>
                              <td>{row.team}</td>
                              <td className="r num">{row.level}</td>
                              <td className="r num">{fmtK(row.salary)}</td>
                              <td className="r num">{row.applicants}</td>
                              <td>{{ onsite: tr("On-site"), hybrid: tr("Hybrid"), remote: tr("Remote") }[row.remote]}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : (
                      <p className="small mute">{tr("No open positions.")}</p>
                    )}
                  </>
                ) : (
                  <p className="small mute" role="status">
                    {tr("Loading the jobs projection…")}
                  </p>
                )}
              </section>
            )}
          </>
        )}
      </main>
      {tst && (
        <div className="toast" role="status" key={tst.id}>
          {tx(tst.text)}
        </div>
      )}
    </div>
  );
}
