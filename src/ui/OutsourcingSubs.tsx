// [#266] [#350] The group's outsourcing companies, and founding a new one from a client team.
import { useState } from "react";
import { fmt$, type GameState } from "../engine";
import type { Sub } from "../engine/acquisitions";
import {
  defaultOutsourcingName,
  isClientDeliveryTeam,
  outsourcingCapacity,
  outsourcingStats,
  outsourcingSubs,
  spinLocations,
  spinOutPlan,
} from "../engine/outsourcing";
import { UTIL_TARGET } from "../engine/staffing";
import { tr, tx } from "../i18n";
import { ArmLogo, armColor } from "./ArmLogo";
import { Flag } from "./face";
import { Pill, openDeep } from "./kit";
import { dispatch } from "./store";
import { TeamPicker } from "./TeamPicker";
import { cityById } from "../engine/data/offices";
import { CNAME } from "../engine/data/people";

const people = (n: number) => (n === 1 ? tr("1 person") : tr("{{n}} people", { n }));

function SubCard({ s, x }: { s: GameState; x: Sub }) {
  const st = outsourcingStats(s, x),
    cap = outsourcingCapacity(s, x),
    asks = x.requests?.length ?? 0,
    city = cityById(x.city ?? "");
  return (
    <section className="card armrow" data-outsourcing-sub={x.id} style={{ ["--arm" as string]: armColor(x) }}>
      <ArmLogo x={x} />
      <div className="armid">
        <b>{x.name}</b>
        <span className="tiny mute">
          {x.cc && <Flag cc={x.cc} />} {tr("{{city}} · {{people}}", { city: city ? tx(city.l) : "", people: people(st.heads) })}
        </span>
        <span className="row" style={{ gap: 4, flexWrap: "wrap" }}>
          {asks > 0 && <Pill k="info">{tr("Clients asking: {{n}}", { n: asks })}</Pill>}
          {cap.bench > 0 && <Pill k="warn">{tr("On the bench: {{n}}", { n: cap.bench })}</Pill>}
        </span>
      </div>
      <dl className="armfacts small">
        <div>
          <dt>{tr("Revenue (12m)")}</dt>
          <dd className="num">{fmt$(Math.round(st.revenue))}</dd>
        </div>
        <div>
          <dt>{tr("Profit/mo")}</dt>
          <dd className={"num " + (st.monthlyProfit >= 0 ? "good" : "bad")}>{fmt$(Math.round(st.monthlyProfit))}</dd>
        </div>
        <div>
          <dt>{tr("Time billed")}</dt>
          <dd className={"num " + (cap.utilization == null ? "" : cap.utilization >= UTIL_TARGET - 0.05 ? "good" : "warn")}>
            {cap.utilization == null ? "—" : `${Math.round(cap.utilization * 100)}%`}
          </dd>
        </div>
      </dl>
      <button type="button" className="btn sm primary" onClick={() => openDeep(`sub?sub=${encodeURIComponent(x.id)}`)}>
        {tr("Visit the company")} ›
      </button>
    </section>
  );
}

export function OutsourcingSubs({ s }: { s: GameState }) {
  const subs = outsourcingSubs(s),
    parents = s.teams.filter((t) => !t.sub && isClientDeliveryTeam(t)),
    eligible = parents.filter((t) => spinOutPlan(s, t.id).ok),
    blocked = parents.filter((t) => !eligible.includes(t));
  const [teamId, setTeamId] = useState(() => eligible[0]?.id ?? "");
  const [name, setName] = useState("");
  const [place, setPlace] = useState("");
  const team = eligible.find((t) => t.id === teamId) ?? eligible[0],
    locations = team ? spinLocations(s, team.id) : [],
    chosenPlace = locations.some((l) => l.key === place) ? place : (locations[0]?.key ?? ""),
    plan = team ? spinOutPlan(s, team.id, chosenPlace || undefined) : null,
    finalName = team ? name.trim() || defaultOutsourcingName(s, team.name) : "",
    taken =
      !!finalName && [s.company?.name ?? "", ...(s.subs ?? []).map((v) => v.name)].some((n) => n.toLowerCase() === finalName.toLowerCase());
  if (!s.company)
    return <div className="card mute small">{tr("Register your company first: then a client team can become a company of its own.")}</div>;
  return (
    <div className="stack" style={{ gap: 10 }}>
      {subs.map((x) => (
        <SubCard key={x.id} s={s} x={x} />
      ))}
      <section className="card stack" style={{ gap: 10 }} data-found-company>
        <div>
          <h2 style={{ margin: 0 }}>{tr("Found an outsourcing company")}</h2>
          <p className="small mute" style={{ margin: "4px 0 0" }}>
            {tr(
              "One of your client teams becomes a company you own, with its own name, reputation and accounts. Besides projects, it rents its people to clients by the day for months at a time: steadier money than one job after another.",
            )}
          </p>
        </div>
        {team && plan?.ok ? (
          <div className="armfound">
            <ArmLogo x={{ name: finalName, color: team.color }} size={56} />
            <div className="armform">
              <label className="stack" style={{ gap: 4 }}>
                <span className="lbl">{tr("Company name")}</span>
                <input
                  type="text"
                  value={name}
                  maxLength={40}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={defaultOutsourcingName(s, team.name)}
                />
              </label>
              <div className="stack" style={{ gap: 4 }}>
                <span className="lbl">{tr("Team")}</span>
                <TeamPicker s={s} teams={eligible} value={team.id} onChange={setTeamId} label={tr("Team that founds it")} />
              </div>
              <label className="stack" style={{ gap: 4 }}>
                <span className="lbl">{tr("Where it is based")}</span>
                <select value={chosenPlace} onChange={(e) => setPlace(e.target.value)}>
                  {locations.map((l) => (
                    <option key={l.key} value={l.key}>
                      {tr("{{city}}, {{country}} ({{people}})", {
                        city: tx(cityById(l.city).l),
                        country: tr(CNAME[l.cc] ?? l.cc),
                        people: people(l.members),
                      })}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="stack" style={{ gap: 6 }}>
              <button
                type="button"
                className="btn primary"
                disabled={s.cash < plan.cost || taken}
                onClick={() => {
                  dispatch({ t: "spinOut", team: team.id, name: finalName, place: chosenPlace });
                  setName("");
                  setPlace("");
                }}
              >
                {tr("Found it · {{cost}}", { cost: fmt$(plan.cost) })}
              </button>
              {taken && <span className="tiny warn">{tr("There's already a company with that name.")}</span>}
              {s.cash < plan.cost && <span className="tiny warn">{tr("Not enough cash ({{v0}}).", { v0: fmt$(s.cash) })}</span>}
            </div>
            <span className="tiny mute armnote">
              {tr(
                "Its current client work moves with it. It can be based where the team already works: move the team, or have someone remote there, to choose another place.",
              )}
            </span>
          </div>
        ) : (
          !blocked.length && (
            <div className="row small" style={{ gap: 8, flexWrap: "wrap" }}>
              <span className="mute">{tr("You need a team that does client work and no product work. Give a team that job first.")}</span>
              <button type="button" className="btn sm" onClick={() => openDeep("team", { team: "teams" })}>
                {tr("Teams")} ›
              </button>
            </div>
          )
        )}
        {blocked.length > 0 && (
          <div className="stack" style={{ gap: 4 }}>
            <span className="lbl">{tr("Client teams that can't yet")}</span>
            {blocked.map((t) => {
              const p = spinOutPlan(s, t.id);
              return (
                <div key={t.id} className="small" data-client-team={t.id}>
                  <b>{tx(t.name)}</b> <span className="warn">{p.ok ? "" : p.error}</span>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
