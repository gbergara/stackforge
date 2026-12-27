// [#335] Dedicated outsourcing-subsidiary workspace: a focused subgame for one subsidiary's teams, people,
// P&L and client work — never the full parent company Team screen.
import { useState } from "react";
import { fmt$, shortDate, type GameState, type Offer, type Team } from "../../engine";
import { MONTHS } from "../../engine/core";
import {
  isOutsourcingSub,
  outsourcingCapacity,
  outsourcingClients,
  outsourcingMonths,
  outsourcingStats,
  spinOutPlan,
  type OutsourceSub,
} from "../../engine/outsourcing";
import { contractPct, contractShare, gigPayFor, teamMeetsBar } from "../../engine/contracts";
import { employerSS } from "../../engine/ledger";
import { roleOf } from "../../engine/data/people";
import { cityById } from "../../engine/data/offices";
import { tr, tx } from "../../i18n";
import { Av, Bar, CardModal, Chart, Tabs, openDeep } from "../kit";
import { Flag } from "../face";
import { TeamCard } from "./Team";
import { TeamPicker } from "../TeamPicker";
import { dispatch } from "../store";

type SubTab = "overview" | "growth" | "capacity" | "customers" | "teams" | "contracts";

const peopleLabel = (n: number) => (n === 1 ? tr("1 person") : tr("{{n}} people", { n }));
const teamsLabel = (n: number) => (n === 1 ? tr("1 team") : tr("{{n}} teams", { n }));

function teamCost(s: GameState, t: Team) {
  return t.members.reduce((a, id) => {
    const p = s.people.find((x) => x.id === id);
    return a + (p ? p.salary * (1 + employerSS(s, p)) : 0);
  }, 0);
}

function OfferRow({ s, o, teams }: { s: GameState; o: Offer; teams: Team[] }) {
  const [team, setTeam] = useState(teams[0]?.id ?? "");
  const chosen = teams.find((t) => t.id === team) ?? teams[0];
  const ok = !!chosen && teamMeetsBar(s, chosen.id, o).ok;
  const pay = gigPayFor(s, o);
  return (
    <div className="suboffer card" data-offer={o.id}>
      <div className="row between" style={{ gap: 8, flexWrap: "wrap" }}>
        <div>
          <b>{tx(o.title)}</b>
          <div className="tiny mute">
            {o.client} · {tr("{{d}} person-days", { d: o.d })} · {tr("{{days}} days left", { days: Math.max(0, o.exp - s.day) })}
          </div>
        </div>
        <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
          <b className="num">{fmt$(pay)}</b>
          {teams.length > 1 && (
            <TeamPicker
              s={s}
              teams={teams}
              value={chosen?.id ?? ""}
              onChange={setTeam}
              label={tr("Team")}
              allowNone={false}
              style={{ width: 170 }}
            />
          )}
          <button
            type="button"
            className="btn sm primary"
            disabled={!ok}
            title={ok ? "" : tr("This team's skills are not enough for this one yet.")}
            onClick={() => dispatch({ t: "takeOffer", id: o.id, team: chosen.id, share: 1 })}
          >
            {tr("Take")}
          </button>
        </div>
      </div>
    </div>
  );
}

function offersCount(s: GameState, subId: string) {
  const teams = new Set(s.teams.filter((t) => t.sub === subId).map((t) => t.id));
  return s.offers.filter((o) => [...teams].some((id) => teamMeetsBar(s, id, o).ok)).length;
}

export function Subsidiary({ s, subId }: { s: GameState; subId: string; go: (screen: string) => void }) {
  const sub = (s.subs ?? []).find((x) => x.id === subId && isOutsourcingSub(x)) as OutsourceSub | undefined;
  const [tab, setTab] = useState<SubTab>("overview");
  const [editing, setEditing] = useState("");
  const [moveTeam, setMoveTeam] = useState("");
  const [armed, setArmed] = useState(false);
  const back = () => openDeep("company", { company: "subs" });
  if (!sub)
    return (
      <div className="stack" style={{ gap: 12 }}>
        <div className="head slim">
          <div>
            <div className="eyebrow">{tr("Outsourcing subsidiary")}</div>
            <h1>{tr("Subsidiary not found")}</h1>
          </div>
          <button type="button" className="btn" onClick={back}>
            {tr("Back to Subsidiaries")}
          </button>
        </div>
        <p className="small mute">{tr("This subsidiary was closed or does not exist in this save.")}</p>
      </div>
    );
  const st = outsourcingStats(s, sub),
    cap = outsourcingCapacity(s, sub),
    hist = outsourcingMonths(s, sub, 12),
    customers = outsourcingClients(s, sub),
    monthLabel = (h: { y: number; m: number }) => `${tr(MONTHS[h.m])} ${String(h.y).slice(2)}`,
    topShare = customers.rows[0]?.share ?? 0;
  const teams = st.teams,
    teamIds = new Set(teams.map((t) => t.id)),
    contracts = s.contracts.filter((c) => c.sub === sub.id),
    receivables = s.receivables.filter((r) => r.sub === sub.id),
    jobs = s.jobs.filter((j) => teamIds.has(j.team)),
    recentPayments = (sub.revLog ?? []).filter((r) => r.d > s.day - 365),
    recent = recentPayments.slice(-8).reverse();
  const moveOptions = s.teams.filter((t) => !t.sub && spinOutPlan(s, t.id).ok);
  const selectedMove = moveOptions.find((t) => t.id === moveTeam) ?? moveOptions[0];
  const editingTeam = teams.find((t) => t.id === editing);
  const city = cityById(sub.city ?? "");
  return (
    <div className="subworkspace" data-subsidiary={sub.id}>
      <div className="head slim subhero">
        <div>
          <button type="button" className="btn sm ghost subback" onClick={back}>
            ← {tr("Subsidiaries")}
          </button>
          <div className="eyebrow" style={{ marginTop: 8 }}>
            {tr("Outsourcing subsidiary")}
          </div>
          <h1>
            {sub.cc && <Flag cc={sub.cc} />} {tx(sub.name)}
          </h1>
          <span className="small mute">
            {city?.l ? `${tx(city.l)} · ` : ""}
            {tr("since {{when}}", { when: shortDate(s, sub.since) })} · {peopleLabel(st.heads)} · {teamsLabel(teams.length)}
          </span>
        </div>
        <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <label
            className="row small"
            style={{ gap: 5 }}
            title={tr("The subsidiary finds and takes fitting offers by itself, within team capacity and at a safe day rate.")}
          >
            <input
              type="checkbox"
              checked={sub.auto !== false}
              onChange={(e) => dispatch({ t: "outSubAuto", id: sub.id, v: e.target.checked })}
            />
            {tr("Run client work automatically")}
          </label>
          <button
            type="button"
            className={"btn sm " + (armed ? "danger" : "ghost")}
            onBlur={() => setArmed(false)}
            onClick={() => {
              if (armed) {
                dispatch({ t: "dissolveSub", id: sub.id });
                setArmed(false);
                back();
              } else setArmed(true);
            }}
          >
            {armed ? tr("Sure? Close it") : tr("Close subsidiary")}
          </button>
        </div>
      </div>
      <div className="ktiles hqkpis subkpis">
        <div className="ktile">
          <span>{tr("Revenue (12m)")}</span>
          <b>{fmt$(Math.round(st.revenue))}</b>
          <small>{tr("received all-time {{v0}}", { v0: fmt$(Math.round(st.received)) })}</small>
        </div>
        <div className="ktile">
          <span>{tr("Profit/mo")}</span>
          <b className={st.monthlyProfit >= 0 ? "good" : "bad"}>{fmt$(Math.round(st.monthlyProfit))}</b>
          <small>{st.revenue > 0 ? tr("margin {{v0}}%", { v0: Math.round(st.margin * 100) }) : tr("no revenue yet")}</small>
        </div>
        <div className="ktile">
          <span>{tr("Cost/mo")}</span>
          <b>{fmt$(Math.round(st.monthlyCost))}</b>
          <small>
            {tr("payroll {{v0}} · office {{v1}}", { v0: fmt$(Math.round(st.monthlyPayroll)), v1: fmt$(Math.round(st.monthlyOffice)) })}
          </small>
        </div>
        <div className="ktile">
          <span>{tr("Customers")}</span>
          <b>{customers.rows.length}</b>
          <small>
            {tr("{{v0}}% top client · {{v1}} active job{{v2}}", {
              v0: Math.round(topShare * 100),
              v1: st.contracts,
              v2: st.contracts === 1 ? "" : "s",
            })}
          </small>
        </div>
        <div className="ktile">
          <span>{tr("Pipeline")}</span>
          <b>{fmt$(Math.round(st.pipeline))}</b>
          <small>{tr("owed {{v0}}", { v0: fmt$(Math.round(st.owed)) })}</small>
        </div>
      </div>
      <Tabs
        tabs={[
          ["overview", tr("Overview")],
          ["growth", tr("Growth")],
          ["capacity", tr("Capacity")],
          ["customers", tr("Customers ({{n}})", { n: customers.rows.length })],
          ["teams", tr("Teams & people ({{n}})", { n: st.heads })],
          ["contracts", tr("Contracts & offers ({{n}})", { n: contracts.length + offersCount(s, sub.id) })],
        ]}
        cur={tab}
        set={(v) => setTab(v as SubTab)}
      />
      {tab === "overview" && (
        <div className="stack" style={{ gap: 12, marginTop: 12 }}>
          <div className="grid g2" style={{ alignItems: "start" }}>
            <section className="card stack" style={{ gap: 8 }}>
              <div className="cardh">
                <h2>{tr("Standalone P&L")}</h2>
                <span className="tiny mute">{tr("management view · consolidated cash stays in the group")}</span>
              </div>
              <div className="stack" style={{ gap: 4 }}>
                <div className="row between small">
                  <span>{tr("Client revenue (last 12 months)")}</span>
                  <b className="num">{fmt$(Math.round(st.revenue))}</b>
                </div>
                <div className="row between small">
                  <span>{tr("Payroll and employer social security")}</span>
                  <span className="num">{fmt$(Math.round(st.monthlyPayroll))}/mo</span>
                </div>
                <div className="row between small">
                  <span>{tr("Office cost share")}</span>
                  <span className="num">{fmt$(Math.round(st.monthlyOffice))}/mo</span>
                </div>
                <div className="row between small" style={{ borderTop: "1px solid var(--line)", paddingTop: 4 }}>
                  <b>{tr("Profit per month")}</b>
                  <b className={"num " + (st.monthlyProfit >= 0 ? "good" : "bad")}>{fmt$(Math.round(st.monthlyProfit))}</b>
                </div>
              </div>
              <span className="tiny mute">
                {tr("Last 12 months receipts: {{n}} payments. Client deposits and invoices are attributed when paid after spin-out.", {
                  n: recentPayments.length,
                })}
              </span>
              {recent.length > 0 && (
                <div className="stack" style={{ gap: 2 }}>
                  <span className="lbl">{tr("Recent receipts")}</span>
                  {recent.slice(0, 5).map((r, i) => (
                    <div key={i} className="row between tiny">
                      <span className="mute">
                        {shortDate(s, r.d)}
                        {r.client ? ` · ${r.client}` : ""}
                      </span>
                      <span className="num">{fmt$(Math.round(r.amt))}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>
            <section className="card stack" style={{ gap: 8 }}>
              <div className="cardh">
                <h2>{tr("Teams")}</h2>
                <button type="button" className="btn sm" onClick={() => setTab("teams")}>
                  {tr("Manage teams")} ›
                </button>
              </div>
              {teams.length ? (
                teams.map((t) => (
                  <div key={t.id} className="row between small subteamrow">
                    <span>
                      <b>{tx(t.name)}</b> <span className="mute">· {tr("{{n}} people", { n: t.members.length })}</span>
                    </span>
                    <span className="num mute">{fmt$(Math.round(teamCost(s, t)))}/mo</span>
                  </div>
                ))
              ) : (
                <p className="small mute">{tr("No teams assigned yet.")}</p>
              )}
              <span className="tiny mute">
                {tr("People in these teams belong to this subsidiary. Hires into these teams join it automatically.")}
              </span>
            </section>
          </div>
          <section className="card stack" style={{ gap: 8 }}>
            <div className="cardh">
              <h2>{tr("Active client work ({{n}})", { n: contracts.length })}</h2>
              <button type="button" className="btn sm ghost" onClick={() => setTab("contracts")}>
                {tr("View contracts")} ›
              </button>
            </div>
            {contracts.length ? (
              <div className="stack" style={{ gap: 8 }}>
                {contracts.slice(0, 4).map((c) => {
                  const sh = contractShare(s, c),
                    t = teams.find((x) => x.id === sh?.team);
                  return (
                    <div key={c.id} className="subcontract">
                      <div className="row between" style={{ gap: 8 }}>
                        <span>
                          <b>{tx(c.title)}</b>{" "}
                          <span className="mute small">
                            · {c.client} · {t ? tx(t.name) : tr("no team")}
                          </span>
                        </span>
                        <span className="num small">{fmt$(c.pay)}</span>
                      </div>
                      <Bar v={contractPct(c)} />
                      <div className="row between tiny mute">
                        <span>{tr("{{left}} days left", { left: c.dl - (s.day - c.start) })}</span>
                        <span>{Math.round(contractPct(c))}%</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="small mute">{tr("No active contracts for this subsidiary. Take work in Client work.")}</p>
            )}
          </section>
        </div>
      )}
      {tab === "growth" && (
        <div className="stack" style={{ gap: 12, marginTop: 12 }}>
          <div className="ktiles hqkpis">
            <div className="ktile">
              <span>{tr("Revenue (12m)")}</span>
              <b>{fmt$(Math.round(st.revenue))}</b>
              <small className={st.growth >= 0 ? "good" : "bad"}>
                {tr("vs prior 12m: {{v0}}{{v1}}%", { v0: st.growth >= 0 ? "+" : "−", v1: Math.abs(Math.round(st.growth * 100)) })}
              </small>
            </div>
            <div className="ktile">
              <span>{tr("Profit/mo")}</span>
              <b className={st.monthlyProfit >= 0 ? "good" : "bad"}>{fmt$(Math.round(st.monthlyProfit))}</b>
              <small>{st.revenue > 0 ? tr("margin {{v0}}%", { v0: Math.round(st.margin * 100) }) : tr("no revenue yet")}</small>
            </div>
            <div className="ktile">
              <span>{tr("Avg revenue / client")}</span>
              <b>{fmt$(customers.rows.length ? Math.round(st.revenue / customers.rows.length) : 0)}</b>
              <small>{tr("{{n}} client{{v1}}", { n: customers.rows.length, v1: customers.rows.length === 1 ? "" : "s" })}</small>
            </div>
            <div className="ktile">
              <span>{tr("Revenue / head")}</span>
              <b>{fmt$(st.heads ? Math.round(st.revenue / st.heads) : 0)}</b>
              <small>{tr("{{n}} people", { n: st.heads })}</small>
            </div>
            <div className="ktile">
              <span>{tr("Unassigned old receipts")}</span>
              <b>{fmt$(Math.round(customers.unassignedHistorical))}</b>
              <small>{tr("before client tracking")}</small>
            </div>
          </div>
          <div className="grid g2" style={{ alignItems: "start" }}>
            <section className="card stack" style={{ gap: 8 }}>
              <div className="cardh">
                <h2>{tr("Monthly client receipts")}</h2>
                <span className="tiny mute">{tr("cash received, last 12 months")}</span>
              </div>
              <Chart
                label={tr("Monthly client receipts, last 12 months")}
                series={[{ name: "Client receipts", v: hist.map((h) => h.revenue), c: "var(--acc)", area: true }]}
                fmt={(v) => fmt$(Math.round(v))}
                labels={[monthLabel(hist[0]), monthLabel(hist[hist.length - 1])]}
                xl={(i) => monthLabel(hist[i])}
              />
            </section>
            <section className="card stack" style={{ gap: 8 }}>
              <div className="cardh">
                <h2>{tr("Monthly profit")}</h2>
                <span className="tiny mute">{tr("receipts − team cost snapshot")}</span>
              </div>
              <Chart
                label={tr("Monthly profit, last 12 months")}
                series={[
                  { name: "Client receipts", v: hist.map((h) => h.revenue), c: "var(--acc)" },
                  { name: "Team cost", v: hist.map((h) => h.cost), c: "var(--warn)", dash: true },
                ]}
                fmt={(v) => fmt$(Math.round(v))}
                labels={[monthLabel(hist[0]), monthLabel(hist[hist.length - 1])]}
                xl={(i) => monthLabel(hist[i])}
              />
            </section>
          </div>
          <div className="grid g2" style={{ alignItems: "start" }}>
            <section className="card stack" style={{ gap: 8 }}>
              <div className="cardh">
                <h2>{tr("Paying customers")}</h2>
                <span className="tiny mute">{tr("distinct clients with a receipt that month")}</span>
              </div>
              {hist.some((h) => h.clients > 0) ? (
                <Chart
                  label={tr("Paying customers by month")}
                  series={[
                    { name: "Paying customers", v: hist.map((h) => h.clients), c: "var(--good)", area: true },
                    { name: "Headcount", v: hist.map((h) => h.heads), c: "var(--acc)", dash: true },
                  ]}
                  fmt={(v) => String(Math.round(v))}
                  labels={[monthLabel(hist[0]), monthLabel(hist[hist.length - 1])]}
                  xl={(i) => monthLabel(hist[i])}
                />
              ) : (
                <p className="small mute">
                  {tr("Customer history starts from new payments: older receipts were recorded without a client name.")}
                </p>
              )}
            </section>
            <section className="card stack" style={{ gap: 8 }}>
              <div className="cardh">
                <h2>{tr("Monthly ledger")}</h2>
                <span className="tiny mute">{tr("receipts, cost, profit")}</span>
              </div>
              <div className="scroll" style={{ overflowX: "auto" }}>
                <table className="table">
                  <thead>
                    <tr>
                      <th>{tr("Month")}</th>
                      <th className="r">{tr("Receipts")}</th>
                      <th className="r">{tr("Cost")}</th>
                      <th className="r">{tr("Profit")}</th>
                      <th className="r">{tr("Customers")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...hist].reverse().map((h) => (
                      <tr key={h.key}>
                        <td>{monthLabel(h)}</td>
                        <td className="r num">{fmt$(Math.round(h.revenue))}</td>
                        <td className="r num">{fmt$(Math.round(h.cost))}</td>
                        <td className={"r num " + (h.profit >= 0 ? "good" : "bad")}>{fmt$(Math.round(h.profit))}</td>
                        <td className="r num">{h.clients}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </div>
      )}
      {tab === "capacity" && (
        <div className="stack" style={{ gap: 12, marginTop: 12 }}>
          <div className="ktiles hqkpis">
            <div className="ktile">
              <span>{tr("Utilization")}</span>
              <b className={cap.utilization >= 0.7 ? "good" : cap.utilization >= 0.4 ? "warn" : "bad"}>
                {Math.round(cap.utilization * 100)}%
              </b>
              <small>{tr("{{v0}} billable of {{v1}} people", { v0: cap.billable.toFixed(1), v1: cap.heads })}</small>
            </div>
            <div className="ktile">
              <span>{tr("Bench")}</span>
              <b className={cap.benchCost > 0 ? "warn" : "good"}>{cap.bench.toFixed(1)}</b>
              <small>{tr("{{v0}}/mo idle payroll", { v0: fmt$(Math.round(cap.benchCost)) })}</small>
            </div>
            <div className="ktile">
              <span>{tr("Ending soon")}</span>
              <b className={cap.endingSoon > 0 ? "warn" : "good"}>{cap.endingSoon}</b>
              <small>{tr("contract{{v1}} within 30 days", { v1: cap.endingSoon === 1 ? "" : "s" })}</small>
            </div>
            <div className="ktile">
              <span>{tr("Team payroll")}</span>
              <b>{fmt$(Math.round(cap.payroll))}</b>
              <small>{tr("{{n}} team{{v1}}", { n: cap.teams.length, v1: cap.teams.length === 1 ? "" : "s" })}</small>
            </div>
          </div>
          {cap.benchCost > 0 && cap.utilization < 0.8 && (
            <div className="callout warn small">
              {tr(
                "Bench is {{p}}% of payroll ({{cost}}/month). Turn on automatic client work, take an offer, or move people to another team.",
                { p: Math.round((1 - cap.utilization) * 100), cost: fmt$(Math.round(cap.benchCost)) },
              )}
            </div>
          )}
          {cap.teams.length ? (
            <div className="grid g2" style={{ alignItems: "start" }}>
              {cap.teams.map((tc) => (
                <section key={tc.team.id} className="card stack" style={{ gap: 8 }} data-sub-capacity={tc.team.id}>
                  <div className="row between" style={{ gap: 8 }}>
                    <div>
                      <b style={{ borderLeft: `4px solid ${tc.team.color ?? "var(--line)"}`, paddingLeft: 8 }}>{tx(tc.team.name)}</b>
                      <div className="tiny mute">
                        {tr("{{n}} people · {{cost}}/mo payroll", { n: tc.members.length, cost: fmt$(Math.round(tc.payroll)) })}
                      </div>
                    </div>
                    <b className={tc.utilization >= 0.7 ? "good" : tc.utilization >= 0.4 ? "warn" : "bad"}>
                      {Math.round(tc.utilization * 100)}%
                    </b>
                  </div>
                  <Bar
                    v={Math.round(tc.utilization * 100)}
                    c={tc.utilization >= 0.7 ? "var(--good)" : tc.utilization >= 0.4 ? "var(--warn)" : "var(--bad)"}
                  />
                  <div className="row small" style={{ gap: 12, flexWrap: "wrap" }}>
                    <span>{tr("{{v0}} billable", { v0: tc.billable.toFixed(1) })}</span>
                    <span className={tc.benchCost > 0 ? "warn" : "mute"}>
                      {tr("{{v0}} bench · {{v1}}/mo", { v0: tc.bench.toFixed(1), v1: fmt$(Math.round(tc.benchCost)) })}
                    </span>
                    <span className="mute">
                      {tr("{{n}} active contract{{v1}}", { n: tc.contracts.length, v1: tc.contracts.length === 1 ? "" : "s" })}
                    </span>
                  </div>
                  {tc.contracts.length ? (
                    <div className="stack" style={{ gap: 6 }}>
                      {tc.contracts.map((c) => (
                        <div key={c.id}>
                          <div className="row between small" style={{ gap: 8 }}>
                            <span>
                              <b>{tx(c.title)}</b> <span className="mute">· {c.client}</span>
                            </span>
                            <span className="num">{fmt$(c.pay)}</span>
                          </div>
                          <Bar v={Math.round(c.pct)} />
                          <div className="row between tiny mute">
                            <span className={c.endingSoon ? "warn" : ""}>{tr("{{left}} days left", { left: c.daysLeft })}</span>
                            <span>{Math.round(c.pct)}% done</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="small mute">{tr("No active contracts: this whole team is on the bench.")}</p>
                  )}
                  <div className="tiny mute">{tc.members.map((p) => `${p.name} (${tx(roleOf(p.role).l)})`).join(" · ")}</div>
                </section>
              ))}
            </div>
          ) : (
            <p className="small mute">{tr("No teams assigned yet. Add one in Teams & people.")}</p>
          )}
        </div>
      )}
      {tab === "customers" && (
        <div className="stack" style={{ gap: 12, marginTop: 12 }}>
          {topShare > 0.4 && customers.rows.length > 1 && (
            <div className="callout warn small">
              {tr("Concentration risk: {{name}} is {{p}}% of receipts. Win a second large client before renewing.", {
                name: customers.rows[0].name,
                p: Math.round(topShare * 100),
              })}
            </div>
          )}
          <section className="card stack" style={{ gap: 8 }}>
            <div className="row between" style={{ gap: 8, flexWrap: "wrap" }}>
              <div>
                <h2 style={{ margin: 0 }}>{tr("Customer detail")}</h2>
                <span className="small mute">
                  {tr("Revenue, open work, payment history and relationship for each client of {{name}}.", { name: tx(sub.name) })}
                </span>
              </div>
              <span className="small mute">
                {tr("{{n}} clients · {{v}} receipts last 12m", { n: customers.rows.length, v: fmt$(Math.round(customers.total)) })}
              </span>
            </div>
            {customers.rows.length ? (
              <div className="scroll" style={{ overflowX: "auto" }}>
                <table className="table" data-customer-detail>
                  <thead>
                    <tr>
                      <th>{tr("Client")}</th>
                      <th className="r">{tr("Revenue (12m)")}</th>
                      <th>{tr("Share")}</th>
                      <th>{tr("Open work")}</th>
                      <th className="r">{tr("Owed")}</th>
                      <th>{tr("Relationship")}</th>
                      <th className="r">{tr("Last paid")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {customers.rows.map((c) => (
                      <tr key={c.name} data-customer={c.name}>
                        <td>
                          <b>
                            {c.cc && <Flag cc={c.cc} />} {c.name}
                          </b>
                          <div className="tiny mute">
                            {c.city ? `${tx(cityById(c.city)?.l ?? c.city)} · ` : ""}
                            {c.payments} payment{c.payments === 1 ? "" : "s"} · all-time {fmt$(Math.round(c.historical))}
                          </div>
                        </td>
                        <td className="r num">{fmt$(Math.round(c.revenue))}</td>
                        <td style={{ minWidth: 110 }}>
                          <Bar v={Math.round(c.share * 100)} />
                          <span className="tiny mute">{Math.round(c.share * 100)}%</span>
                        </td>
                        <td className="small">
                          {c.contracts > 0 ? (
                            <>
                              <b>{c.contracts}</b> active · pipeline <b>{fmt$(Math.round(c.pipeline))}</b>
                              <div className="tiny mute">{c.contractTitles.join(" · ")}</div>
                            </>
                          ) : (
                            <span className="mute">{tr("No active contracts")}</span>
                          )}
                        </td>
                        <td className={"r num " + (c.overdue > 0 ? "bad" : "")}>
                          {c.owed > 0 ? fmt$(Math.round(c.owed)) : "—"}
                          {c.overdue > 0 && <div className="tiny">{tr("{{n}} overdue", { n: c.overdue })}</div>}
                        </td>
                        <td className="small">
                          {c.satisfaction != null ? (
                            <>
                              {tr("Satisfaction {{v0}}%", { v0: c.satisfaction })}
                              <div className="tiny mute">
                                {tr("{{n}} job{{v1}}{{v2}}", {
                                  n: c.gigs,
                                  v1: c.gigs === 1 ? "" : "s",
                                  v2: c.latePay ? tr(" · {{n}} late payment{{v1}}", { n: c.latePay, v1: c.latePay === 1 ? "" : "s" }) : "",
                                })}
                              </div>
                            </>
                          ) : (
                            <span className="mute">{tr("New client")}</span>
                          )}
                        </td>
                        <td className="r num">{c.lastPaid != null ? shortDate(s, c.lastPaid) : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="small mute">{tr("No customers yet. Turn on automatic client work or take an offer in Contracts.")}</p>
            )}
            {customers.unassigned > 0 && (
              <p className="tiny mute">
                {tr("Plus {{v0}} of receipts in the last 12m from before client-level tracking (no client name).", {
                  v0: fmt$(Math.round(customers.unassigned)),
                })}
              </p>
            )}
          </section>
        </div>
      )}
      {tab === "teams" && (
        <div className="stack" style={{ gap: 12, marginTop: 12 }}>
          <section className="card stack" style={{ gap: 8 }}>
            <div className="row between" style={{ gap: 8, flexWrap: "wrap" }}>
              <div>
                <h2 style={{ margin: 0 }}>{tr("Subsidiary teams")}</h2>
                <span className="small mute">{tr("Only this subsidiary's teams and people are shown here.")}</span>
              </div>
              {moveOptions.length > 0 ? (
                <div className="row" style={{ gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                  <span className="small mute">{tr("Add team")}</span>
                  <TeamPicker
                    s={s}
                    teams={moveOptions}
                    value={selectedMove?.id ?? ""}
                    onChange={setMoveTeam}
                    label={tr("Team")}
                    style={{ width: 190 }}
                  />
                  <button
                    type="button"
                    className="btn sm"
                    disabled={!selectedMove}
                    onClick={() => selectedMove && dispatch({ t: "moveTeamToSub", team: selectedMove.id, sub: sub.id })}
                  >
                    {tr("Add team")}
                  </button>
                </div>
              ) : (
                <span className="small mute">
                  {tr("No other client-delivery team in the parent can be added yet: move its leaders or product work out first.")}
                </span>
              )}
            </div>
            {jobs.length > 0 && (
              <div className="row between small">
                <span className="mute">{tr("Open roles in this subsidiary")}</span>
                <span>
                  {jobs.map((j) => `${tx(roleOf(j.role).l)} (${j.apps.length})`).join(" · ")}{" "}
                  <button type="button" className="btn sm ghost" onClick={() => openDeep("team", { team: "hiring" })}>
                    {tr("Hiring")} ›
                  </button>
                </span>
              </div>
            )}
          </section>
          <div className="subteamgrid">
            {teams.map((t) => {
              const ms = t.members.map((id) => s.people.find((p) => p.id === id)).filter(Boolean) as NonNullable<
                  ReturnType<typeof s.people.find>
                >[],
                tContracts = contracts.filter((c) => contractShare(s, c)?.team === t.id),
                canReturn = teams.length > 1;
              return (
                <section key={t.id} className="card stack subteam" data-sub-team={t.id} style={{ gap: 8 }}>
                  <div className="row between" style={{ gap: 8 }}>
                    <div>
                      <b style={{ borderLeft: `4px solid ${t.color ?? "var(--line)"}`, paddingLeft: 8 }}>{tx(t.name)}</b>
                      <div className="tiny mute">
                        {tr("{{people}} · {{cost}}/mo", { people: peopleLabel(ms.length), cost: fmt$(Math.round(teamCost(s, t))) })}
                      </div>
                    </div>
                    <div className="row" style={{ gap: 4, flexWrap: "wrap" }}>
                      <button type="button" className="btn sm" onClick={() => setEditing(t.id)}>
                        {tr("Edit team")}
                      </button>
                      <button
                        type="button"
                        className="btn sm ghost"
                        disabled={!canReturn}
                        title={canReturn ? "" : tr("A subsidiary needs at least one team; close it instead.")}
                        onClick={() => dispatch({ t: "returnTeam", team: t.id })}
                      >
                        {tr("Return to parent")}
                      </button>
                    </div>
                  </div>
                  <div className="subtteam-members">
                    {ms.map((p) => (
                      <div key={p.id} className="row between small subperson">
                        <span className="row" style={{ gap: 6, minWidth: 0 }}>
                          <Av p={p} />
                          <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            <b>{p.founder ? tr("You") : p.name}</b>{" "}
                            <span className="mute">
                              · {tx(roleOf(p.role).l)} · L{p.level}
                            </span>
                          </span>
                        </span>
                        <span className="num mute">{fmt$(p.salary)}</span>
                      </div>
                    ))}
                    {!ms.length && <span className="small warn">{tr("No people in this team.")}</span>}
                  </div>
                  {tContracts.length > 0 && (
                    <span className="tiny mute">
                      {tr("Client work")}: {tContracts.map((c) => tx(c.title)).join(" · ")}
                    </span>
                  )}
                </section>
              );
            })}
          </div>
          <section className="card stack" style={{ gap: 8 }}>
            <div>
              <h2 style={{ margin: 0 }}>{tr("People in {{name}}", { name: tx(sub.name) })}</h2>
              <span className="small mute">{tr("Click an avatar to open the person card. Edit a team to add or move people.")}</span>
            </div>
            <div className="scroll" style={{ overflowX: "auto" }}>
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
                  {st.members.map((p) => {
                    const t = teams.find((x) => x.members.includes(p.id));
                    return (
                      <tr key={p.id}>
                        <td>
                          <span className="row" style={{ gap: 6 }}>
                            <Av p={p} />
                            <b>{p.founder ? tr("You") : p.name}</b>
                          </span>
                        </td>
                        <td>{tx(roleOf(p.role).l)}</td>
                        <td>{t ? tx(t.name) : "—"}</td>
                        <td className="r num">{p.level}</td>
                        <td className="r num">{fmt$(p.salary)}</td>
                        <td className="r num">{Math.round(p.morale)}%</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
      {tab === "contracts" && (
        <div className="stack" style={{ gap: 12, marginTop: 12 }}>
          <section className="card stack" style={{ gap: 8 }}>
            <div className="cardh">
              <h2>{tr("Active contracts")}</h2>
              <span className="small mute">{tr("{{n}} in progress", { n: contracts.length })}</span>
            </div>
            {contracts.length ? (
              contracts.map((c) => {
                const sh = contractShare(s, c),
                  t = teams.find((x) => x.id === sh?.team);
                return (
                  <div key={c.id} className="subcontract">
                    <div className="row between" style={{ gap: 8 }}>
                      <b>{tx(c.title)}</b>
                      <b className="num">{fmt$(c.pay)}</b>
                    </div>
                    <div className="tiny mute">
                      {c.client} · {t ? tx(t.name) : tr("no team")} · {tr("{{left}} days left", { left: c.dl - (s.day - c.start) })}
                    </div>
                    <Bar v={contractPct(c)} />
                  </div>
                );
              })
            ) : (
              <p className="small mute">{tr("No active contracts.")}</p>
            )}
          </section>
          {receivables.length > 0 && (
            <section className="card stack" style={{ gap: 8 }}>
              <div className="cardh">
                <h2>{tr("Invoices awaiting payment")}</h2>
                <span className="num small">{fmt$(Math.round(st.owed))}</span>
              </div>
              {receivables.map((r) => (
                <div key={r.id} className="row between small">
                  <span>
                    <b>{r.client}</b> · <span className="mute">{r.title}</span>
                  </span>
                  <span className={"num " + (r.bad ? "bad" : "")}>{fmt$(r.amt)}</span>
                </div>
              ))}
            </section>
          )}
          <section className="card stack" style={{ gap: 8 }}>
            <div className="cardh">
              <h2>{tr("Client offers")}</h2>
              <span className="small mute">{tr("Take an offer with one of this subsidiary's teams.")}</span>
            </div>
            {teams.length === 0 ? (
              <p className="small mute">{tr("Add a team first.")}</p>
            ) : s.offers.length ? (
              s.offers.map((o) => <OfferRow key={o.id} s={s} o={o} teams={teams} />)
            ) : (
              <p className="small mute">{tr("No offers right now. Check Client work later.")}</p>
            )}
          </section>
        </div>
      )}
      {editing && editingTeam && (
        <CardModal title={tx(editingTeam.name)} close={() => setEditing("")} wide>
          <TeamCard s={s} t={editingTeam} />
        </CardModal>
      )}
    </div>
  );
}
