import { useRef, useState } from "react";
import { fmt$ } from "../../engine";
import { isTeamManager, otherManagers } from "../../engine/teamPage";
import { ask } from "../../engine/ask";
import type { TargetRef } from "../../engine/types";
import { tr } from "../../i18n";
import { openDeep, type Props } from "../kit";
import { ManagerWarning } from "../ManagerWarning";
import { dispatch } from "../store";
import { targetName } from "./Team";

export function Staffing({ s }: Pick<Props, "s">) {
  const moves = s.products.filter((p) => p.mig);
  return (
    <div className="hqscroll stack" data-staffing="">
      {!moves.length && <b>{tr("No active migrations.")}</b>}
      {moves.map((p) => (
        <Move key={p.id} s={s} product={p} />
      ))}
      {!s.products.length
        ? tr("Create a product first to migrate its technology.")
        : s.products.some((p) => !p.mig) && (
            <section className="card stack">
              <h3>{tr("Start a migration")}</h3>
              <p>{tr("Open a product’s Tech view. Select Move beside a layer, choose a technology and select Start moving.")}</p>
              <div className="row" style={{ flexWrap: "wrap" }}>
                {s.products
                  .filter((p) => !p.mig)
                  .map((p) => (
                    <button type="button" className="btn sm" key={p.id} onClick={() => openDeep("products", { prodtab: "quality" }, p.id)}>
                      {tr("{{name}} · Tech", { name: p.name })}
                    </button>
                  ))}
              </div>
            </section>
          )}
    </div>
  );
}
/** Who could work on a product's move (dzygar/game/src/movers.rs): ids of tasks, teams and people. */
interface Movers {
  tasks: string[];
  teams: string[];
  options: { person: string; tasks: string[]; from: string | null; team: string; before: Part[]; after: Part[] }[];
}
interface Part {
  target: TargetRef;
  share: number;
}
function Move({ s, product }: Pick<Props, "s"> & { product: Props["s"]["products"][number] }) {
  const heading = useRef<HTMLButtonElement>(null);
  const [id, set] = useState("");
  const m = product.mig!;
  const days = s.day - (m.moved ?? m.start);
  const found = ask<Movers>(s, { q: "movers", id: product.id }),
    task = (x: string) => m.tasks.find((t) => t.id === x)!,
    team = (x: string | null) => s.teams.find((t) => t.id === x),
    tasks = found.tasks.map(task),
    teams = found.teams;
  const options = found.options.map((o) => ({
    ...o,
    p: s.people.find((p) => p.id === o.person)!,
    skills: o.tasks.map(task),
    from: team(o.from),
    team: team(o.team)!,
  }));
  const current = options.filter((o) => o.team === o.from);
  const choices = options.filter((o) => o.team !== o.from);
  const key = (o: (typeof choices)[number]) => JSON.stringify([o.p.id, o.team.id]);
  const selected = choices.find((o) => key(o) === id),
    clash = !!selected && s.speed === 0 && isTeamManager(s, selected.p) && otherManagers(s, selected.team.id, selected.p.id).length > 0;
  const work = (list: (typeof options)[number]["before"]) =>
    list.map((a) => tr("{{work}} ({{pct}}%)", { work: targetName(s, a.target), pct: Math.round(a.share * 100) })).join(", ") || tr("None");
  return (
    <section className="card stack" style={{ overflowWrap: "anywhere" }}>
      <div>
        <button ref={heading} type="button" className="alink" onClick={() => openDeep("products", { prodtab: "quality" }, product.id)}>
          {product.name}
        </button>{" "}
        ·{" "}
        {days >= 21
          ? tr("Stalled for {{n}} days", { n: days })
          : m.moved == null
            ? tr("Waiting to start")
            : tr("Last progress {{n}} days ago", { n: days })}
      </div>
      {tasks.map((t) => (
        <div key={t.id}>
          <b>
            {tr(t.kind)} {t.tech}
          </b>{" "}
          · {tr("{{pct}}% done", { pct: Math.floor((100 * t.done) / t.total) })} ·{" "}
          {current
            .filter((o) => o.skills.includes(t))
            .map((o) => o.p.name)
            .join(", ") || tr("No matching worker assigned")}
        </div>
      ))}
      {!teams.length ? (
        tr("Assign a team with building duties to this product first.")
      ) : !choices.length ? (
        tr("No eligible transfers. Check migration priority, team allocations and skills.")
      ) : (
        <>
          <label>
            {tr("Review a transfer")}{" "}
            <select style={{ maxWidth: "100%" }} value={selected ? id : ""} onChange={(e) => set(e.target.value)}>
              <option value="">{tr("Choose a worker and team")}</option>
              {choices.map((o) => (
                <option key={key(o)} value={key(o)}>
                  {o.p.name} · {o.skills.map((t) => tr(t.kind)).join(", ")} → {o.team.name}
                </option>
              ))}
            </select>
          </label>
          {selected && (
            <div className="stack">
              <div>
                {tr("Monthly salary stays at {{pay}}. The worker takes on the new team’s assignments.", { pay: fmt$(selected.p.salary) })}
              </div>
              <div>
                {tr("Current work · {{team}} · {{work}}", { team: selected.from?.name ?? tr("None"), work: work(selected.before) })}
              </div>
              <div>{tr("Projected work · {{team}} · {{work}}", { team: selected.team.name, work: work(selected.after) })}</div>
              {clash ? (
                <ManagerWarning
                  s={s}
                  team={selected.team.id}
                  person={selected.p.id}
                  onConfirm={() => {
                    dispatch({ t: "moveMember", person: selected.p.id, team: selected.team.id });
                    set("");
                    heading.current?.focus();
                  }}
                  onCancel={() => set("")}
                />
              ) : (
                <button
                  type="button"
                  disabled={s.speed !== 0}
                  onClick={() => {
                    dispatch({ t: "moveMember", person: selected.p.id, team: selected.team.id });
                    set("");
                    heading.current?.focus();
                  }}
                >
                  {s.speed ? tr("Pause to transfer") : tr("Move {{name}} to {{team}}", { name: selected.p.name, team: selected.team.name })}
                </button>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
