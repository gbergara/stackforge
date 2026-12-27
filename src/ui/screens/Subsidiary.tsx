// [#335] Dedicated outsourcing-subsidiary workspace: a focused subgame for one subsidiary's teams, people,
// P&L and client work — never the full parent company Team screen.
import { useState } from "react";
import { fmt$, shortDate, type GameState, type Offer, type Team } from "../../engine";
import { isOutsourcingSub, outsourcingStats, spinOutPlan, type OutsourceSub } from "../../engine/outsourcing";
import { contractPct, contractShare, gigPayFor, teamMeetsBar } from "../../engine/contracts";
import { employerSS } from "../../engine/ledger";
import { roleOf } from "../../engine/data/people";
import { cityById } from "../../engine/data/offices";
import { tr, tx } from "../../i18n";
import { Av, Bar, CardModal, Tabs, openDeep } from "../kit";
import { Flag } from "../face";
import { TeamCard } from "./Team";
import { TeamPicker } from "../TeamPicker";
import { dispatch } from "../store";

type SubTab = "overview" | "teams" | "clients";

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

export function Subsidiary({ s, subId, go }: { s: GameState; subId: string; go: (screen: string) => void }) {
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
  const st = outsourcingStats(s, sub);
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
        <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
          <button type="button" className="btn sm" onClick={() => go("work")}>
            {tr("Client work")}
          </button>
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
          <span>{tr("Client work")}</span>
          <b>{st.contracts}</b>
          <small>{tr("pipeline {{v0}} · owed {{v1}}", { v0: fmt$(Math.round(st.pipeline)), v1: fmt$(Math.round(st.owed)) })}</small>
        </div>
      </div>
      <Tabs
        tabs={[
          ["overview", tr("Overview")],
          ["teams", tr("Teams & people ({{n}})", { n: st.heads })],
          ["clients", tr("Client work ({{n}})", { n: contracts.length + receivables.length })],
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
                      <span className="mute">{shortDate(s, r.d)}</span>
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
              <button type="button" className="btn sm ghost" onClick={() => go("work")}>
                {tr("Open Client work")} ›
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
      {tab === "clients" && (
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
