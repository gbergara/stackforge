// [#266] Outsourcing arms: real teams and people delivering Client work through their own subsidiary company.
import { useState } from "react";
import { fmt$, shortDate, type GameState } from "../engine";
import type { Sub } from "../engine/acquisitions";
import {
  defaultOutsourcingName,
  isClientDeliveryTeam,
  outsourcingStats,
  outsourcingSubs,
  spinLocations,
  spinOutPlan,
} from "../engine/outsourcing";
import { tr, tx } from "../i18n";
import { Flag } from "./face";
import { Pill, openDeep } from "./kit";
import { dispatch } from "./store";
import { TeamPicker } from "./TeamPicker";
import { cityById } from "../engine/data/offices";
import { CNAME } from "../engine/data/people";

function SubCard({ s, x }: { s: GameState; x: Sub }) {
  const st = outsourcingStats(s, x);
  const parentTeams = s.teams.filter((t) => !t.sub),
    moveOptions = parentTeams.filter((t) => spinOutPlan(s, t.id).ok);
  const [moveTeam, setMoveTeam] = useState(moveOptions[0]?.id ?? "");
  const effectiveMove = moveOptions.some((t) => t.id === moveTeam) ? moveTeam : (moveOptions[0]?.id ?? "");
  const [armed, setArmed] = useState(false);
  return (
    <section className="card stack" style={{ gap: 8 }} data-outsourcing-sub={x.id}>
      <div className="row between" style={{ gap: 8, flexWrap: "wrap" }}>
        <div>
          <b>
            {x.cc && <Flag cc={x.cc} />} {tx(x.name)}
          </b>{" "}
          <Pill>{tr("Outsourcing")}</Pill>
          <div className="tiny mute">
            {tr("{{what}} · since {{when}} · {{teams}} teams · {{heads}} people", {
              what: tx(x.what ?? ""),
              when: shortDate(s, x.since),
              teams: st.teams.length,
              heads: st.heads,
            })}
          </div>
        </div>
        <div className="row" style={{ gap: 4 }}>
          <button
            type="button"
            className="btn sm primary"
            onClick={() => {
              location.hash = `sub?sub=${encodeURIComponent(x.id)}`;
              document.querySelector(".main")?.scrollTo(0, 0);
            }}
          >
            {tr("Open subsidiary")} ›
          </button>
          <button
            type="button"
            className={"btn sm " + (armed ? "danger" : "ghost")}
            onBlur={() => setArmed(false)}
            onClick={() => {
              if (armed) {
                dispatch({ t: "dissolveSub", id: x.id });
                setArmed(false);
              } else setArmed(true);
            }}
          >
            {armed ? tr("Sure? Close it") : tr("Close subsidiary")}
          </button>
        </div>
      </div>
      <div className="row small" style={{ gap: 14, flexWrap: "wrap" }}>
        <span>
          {tr("Revenue (12m)")}: <b className="num">{fmt$(Math.round(st.revenue))}</b>
        </span>
        <span>
          {tr("Payroll/mo")}: <b className="num">{fmt$(Math.round(st.monthlyPayroll))}</b>
        </span>
        <span>
          {tr("Office share/mo")}: <b className="num">{fmt$(Math.round(st.monthlyOffice))}</b>
        </span>
        <span>
          {tr("Profit/mo")}: <b className={"num " + (st.monthlyProfit >= 0 ? "good" : "bad")}>{fmt$(Math.round(st.monthlyProfit))}</b>
        </span>
        <span>
          {tr("Margin")}: {st.revenue > 0 ? `${st.margin < 0 ? "−" : ""}${Math.abs(Math.round(st.margin * 100))}%` : "—"}
        </span>
        <span>
          {tr("Active contracts")}: <b className="num">{st.contracts}</b>
        </span>
        <span>
          {tr("Pipeline")}: <b className="num">{fmt$(Math.round(st.pipeline))}</b>
        </span>
        <span>
          {tr("Owed")}: <b className="num">{fmt$(Math.round(st.owed))}</b>
        </span>
      </div>
      <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
        {st.teams.map((t) => (
          <span key={t.id} className="pill">
            {tx(t.name)} · {tr("{{n}} people", { n: t.members.length })}
          </span>
        ))}
        {!st.teams.length && <span className="warn small">{tr("No teams assigned. Add one below.")}</span>}
      </div>
      {moveOptions.length ? (
        <div className="row small" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <span className="mute">{tr("Move a parent client team in")}</span>
          <TeamPicker s={s} teams={moveOptions} value={effectiveMove} onChange={setMoveTeam} label={tr("Team")} style={{ width: 220 }} />
          <button
            type="button"
            className="btn sm"
            disabled={!effectiveMove}
            onClick={() => dispatch({ t: "moveTeamToSub", team: effectiveMove, sub: x.id })}
          >
            {tr("Add team")}
          </button>
        </div>
      ) : null}
    </section>
  );
}

export function OutsourcingSubs({ s }: { s: GameState }) {
  const subs = outsourcingSubs(s);
  const parentClientTeams = s.teams.filter((t) => !t.sub && isClientDeliveryTeam(t));
  const eligible = parentClientTeams.filter((t) => spinOutPlan(s, t.id).ok);
  const [teamId, setTeamId] = useState(() => eligible[0]?.id ?? "");
  const [name, setName] = useState("");
  const [place, setPlace] = useState("");
  const selected = eligible.find((t) => t.id === teamId) ?? eligible[0];
  const locations = selected ? spinLocations(s, selected.id) : [];
  const chosenPlace = locations.some((l) => l.key === place) ? place : (locations[0]?.key ?? "");
  const plan = selected ? spinOutPlan(s, selected.id, chosenPlace || undefined) : null;
  const cost = plan?.ok ? plan.cost : 0;
  const selectedContracts = selected
    ? s.contracts.filter((c) => selected.alloc.some((a) => a.target.kind === "contract" && a.target.id === c.id)).length
    : 0;
  if (!s.company)
    return <div className="card mute small">{tr("Register a company first to create an outsourcing subsidiary for Client work.")}</div>;
  return (
    <div className="stack" style={{ gap: 10 }}>
      {subs.map((x) => (
        <SubCard key={x.id} s={s} x={x} />
      ))}
      {parentClientTeams.length > 0 && (
        <section className="card stack" style={{ gap: 8 }} data-client-delivery-teams>
          <div className="row between" style={{ gap: 8, flexWrap: "wrap" }}>
            <div>
              <h3 style={{ margin: 0 }}>{tr("Client-delivery teams in the parent")}</h3>
              <span className="small mute">
                {tr("Only client-delivery teams can be spun out. Product, Finance, PeopleOps and Legal teams stay in the parent company.")}
              </span>
            </div>
            {parentClientTeams.some((t) => !spinOutPlan(s, t.id).ok) && (
              <button type="button" className="btn sm ghost" onClick={() => openDeep("team", { team: "teams" })}>
                {tr("Team → Teams")} ›
              </button>
            )}
          </div>
          <div className="stack" style={{ gap: 6 }}>
            {parentClientTeams.map((t) => {
              const p = spinOutPlan(s, t.id),
                active = s.contracts.filter((c) => t.alloc.some((a) => a.target.kind === "contract" && a.target.id === c.id)).length;
              return (
                <div key={t.id} className="row between outclientrow" data-client-team={t.id} style={{ gap: 8, alignItems: "flex-start" }}>
                  <div>
                    <b>{tx(t.name)}</b>{" "}
                    <span className="small mute">
                      · {tr("{{n}} people", { n: t.members.length })} · {tr("{{n}} active client jobs", { n: active })}
                    </span>
                    {!p.ok && <div className="tiny warn">{p.error}</div>}
                  </div>
                  <Pill k={p.ok ? "good" : "warn"}>{p.ok ? tr("Ready to spin out") : tr("Blocked")}</Pill>
                </div>
              );
            })}
          </div>
        </section>
      )}
      <section className="card stack" style={{ gap: 8 }}>
        <div>
          <h3 style={{ margin: 0 }}>{tr("Spin out a client team")}</h3>
          <span className="small mute">
            {tr(
              "Move a real team and its people into a wholly owned outsourcing subsidiary. The team keeps its people, tenure and contracts; the subsidiary gets its own P&L from the client work it delivers.",
            )}
          </span>
        </div>
        {selected && plan?.ok ? (
          <>
            <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <TeamPicker
                s={s}
                teams={eligible}
                value={selected.id}
                onChange={setTeamId}
                label={tr("Team to spin out")}
                style={{ width: 240 }}
              />
              {locations.length > 0 && (
                <select
                  value={chosenPlace}
                  onChange={(e) => setPlace(e.target.value)}
                  aria-label={tr("Where the subsidiary is based")}
                  style={{ width: 235 }}
                >
                  {locations.map((l) => (
                    <option key={l.key} value={l.key}>
                      {tx(cityById(l.city).l)}, {tr(CNAME[l.cc] ?? l.cc)} ·{" "}
                      {l.members === 1 ? tr("1 team member") : tr("{{n}} team members", { n: l.members })}
                    </option>
                  ))}
                </select>
              )}
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={defaultOutsourcingName(s, selected.name)}
                aria-label={tr("Subsidiary name")}
                style={{ width: 200 }}
              />
              <button
                type="button"
                className="btn primary"
                disabled={s.cash < cost}
                title={tr("Legal set-up for the subsidiary in {{cc}}: {{cost}}", { cc: plan.cc, cost: fmt$(cost) })}
                onClick={() => {
                  dispatch({
                    t: "spinOut",
                    team: selected.id,
                    name: name.trim() || defaultOutsourcingName(s, selected.name),
                    place: chosenPlace,
                  });
                  setName("");
                  setPlace("");
                }}
              >
                {tr("Spin out · {{cost}} set-up", { cost: fmt$(cost) })}
              </button>
            </div>
            <span className="tiny mute">
              {tr("{{heads}} people · {{jobs}} active client jobs · based in {{city}}. The team's current client work moves with it.", {
                heads: plan.members.length,
                jobs: selectedContracts,
                city: tx(cityById(plan.city).l),
              })}
              {s.cash < cost ? ` · ${tr("Not enough cash ({{v0}}).", { v0: fmt$(s.cash) })}` : ""}
            </span>
            {locations.length > 0 && (
              <span className="tiny mute">
                {tr(
                  "Available places are where this team already works: an office city (move the team there first) or a country where members are remote. Set-up cost follows the chosen country.",
                )}
              </span>
            )}
          </>
        ) : (
          <p className="small mute">
            {tr(
              "No client team can be spun out right now. Fix the blocked reason above: a team needs at least one person, no founder or C-level, and no product work.",
            )}
          </p>
        )}
      </section>
    </div>
  );
}
