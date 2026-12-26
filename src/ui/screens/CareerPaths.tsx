import { BAND, LV, LV_MIN, M_BAND, MG, TENURE, TOP_IC, TOP_MGR, jobTitle, marketPay } from "../../engine/data/people";
import { LEAD_MIN, mgrTitle } from "../../engine/people";
import { fmt$, year, type GameState, type Person } from "../../engine";
import { tr } from "../../i18n";
import { Av, openDeep } from "../kit";

function PeopleAt({ ps }: { ps: Person[] }) {
  if (!ps.length) return <span className="small dim">{tr("none yet")}</span>;
  return (
    <span className="row career-people" style={{ gap: 4, flexWrap: "wrap", alignItems: "center" }}>
      {ps.slice(0, 7).map((p) => (
        <Av key={p.id} p={p} />
      ))}
      {ps.length > 7 && <span className="small mute">+{ps.length - 7}</span>}
      <span className="small num mute">{ps.length}</span>
    </span>
  );
}

/** Company → Career paths: the nine-level IC ladder, the management ladder, pay bands and who sits where today. */
export function CareerPaths({ s }: { s: GameState }) {
  const y = year(s),
    ic = Array.from({ length: TOP_IC + 1 }, (_, i) => i),
    mgmt = Array.from({ length: TOP_MGR - 2 }, (_, i) => i + 3);
  return (
    <div className="stack" style={{ gap: 14 }}>
      <section className="card stack" style={{ gap: 8 }}>
        <div className="cardh">
          <h3>{tr("Individual contributor ladder")}</h3>
          <span className="small mute">{tr("Skill bar and typical pay in Spain for {{y}}; roles and places scale it.", { y })}</span>
        </div>
        <p className="small mute" style={{ margin: 0 }}>
          {tr(
            "People move up when they meet the next level's skill bar and have spent the usual time at their level. You can promote earlier from their card.",
          )}
        </p>
        <div className="scroll">
          <table className="table career-table">
            <thead>
              <tr>
                <th>{tr("Level")}</th>
                <th>{tr("Example title")}</th>
                <th className="r">{tr("Typical pay / month")}</th>
                <th className="r">{tr("Skill bar")}</th>
                <th>{tr("Usual time before next")}</th>
                <th>{tr("People")}</th>
              </tr>
            </thead>
            <tbody>
              {ic.map((i) => {
                const ps = s.people.filter((p) => !p.founder && p.track !== "mgr" && p.level === i);
                return (
                  <tr key={i} data-career-level={i}>
                    <td>
                      <b>{LV[i]}</b>
                    </td>
                    <td className="small">{jobTitle(0, i, false, y)}</td>
                    <td className="r num">
                      {fmt$(marketPay(i, y))}
                      <span className="tiny mute"> ×{BAND[i]}</span>
                    </td>
                    <td className="r num">≥ {LV_MIN[i]}</td>
                    <td className="small">{i >= TOP_IC ? tr("Top step") : tr("{{n}} months", { n: Math.round(TENURE[i] / 30) })}</td>
                    <td>
                      <PeopleAt ps={ps} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <span className="tiny dim">
          {tr("Titles shown are the engineering examples; each role has its own parallel titles.")}{" "}
          <button type="button" className="alink" onClick={() => openDeep("team", { team: "roles" })}>
            {tr("Team → Roles")}
          </button>
        </span>
      </section>
      <section className="card stack" style={{ gap: 8 }}>
        <div className="cardh">
          <h3>{tr("Management ladder")}</h3>
          <span className="small mute">{tr("Leadership and typical pay in Spain for {{y}}.", { y })}</span>
        </div>
        <p className="small mute" style={{ margin: 0 }}>
          {tr(
            "Management keeps its own ladder: Team Lead, Manager, Senior Manager, Director and Executive. An Executive (C-level or top department head) sits in Leadership, not in a team.",
          )}
        </p>
        <div className="scroll">
          <table className="table career-table">
            <thead>
              <tr>
                <th>{tr("Level")}</th>
                <th>{tr("Example title")}</th>
                <th className="r">{tr("Typical pay / month")}</th>
                <th className="r">{tr("Leadership needed")}</th>
                <th>{tr("Usual time before next")}</th>
                <th>{tr("People")}</th>
              </tr>
            </thead>
            <tbody>
              {mgmt.map((i) => {
                const ps = s.people.filter((p) => !p.founder && p.track === "mgr" && p.level === i);
                return (
                  <tr key={i} data-career-manager={i}>
                    <td>
                      <b>{MG[i]}</b>
                    </td>
                    <td className="small">{i === 3 ? tr("Team Lead · {{l}}", { l: tr("Backend dev") }) : mgrTitle("backend", i)}</td>
                    <td className="r num">
                      {fmt$(marketPay(i, y, true))}
                      <span className="tiny mute"> ×{M_BAND[i]}</span>
                    </td>
                    <td className="r num">≥ {LEAD_MIN[i]}</td>
                    <td className="small">{i >= TOP_MGR ? tr("Top step") : tr("{{n}} months", { n: Math.round(TENURE[i] / 30) })}</td>
                    <td>
                      <PeopleAt ps={ps} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <span className="tiny dim">{tr("Each department has its own management titles; see Team → Roles for the full list.")}</span>
      </section>
    </div>
  );
}
