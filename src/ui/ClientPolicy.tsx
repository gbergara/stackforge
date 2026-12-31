// [#275] Client work intake policy and capacity: set by the VP of Sales or the Client work director.
import { fmt$, type GameState } from "../engine";
import { clientWork, offerView } from "../engine/clientWork";
import type { ClientPolicy } from "../engine/types";
import { say } from "../i18n/messages";
import { tr, tx } from "../i18n";
import { dispatch } from "./store";
import { openDeep, Pill } from "./kit";

export function ClientPolicyCard({ s, compact = false }: { s: GameState; compact?: boolean }) {
  const work = clientWork(s),
    { policy: pol, decides: actor, seller: sp } = work,
    set0 = s.clientPolicy,
    teams = work.teams.filter((t) => t.client),
    autoOn = s.autoClients?.on ?? false,
    pick = s.offers.find((o) => o.id === work.pick);
  const set = (v: Partial<ClientPolicy>) => dispatch({ t: "clientPolicy", v }),
    toggle = () => dispatch({ t: "autoClients", v: { on: !autoOn } });
  const blocked = s.offers.flatMap((o) => {
    const reasons = offerView(s, o.id).blocked;
    return reasons ? [{ o, reasons }] : [];
  });
  const day = (o: (typeof s.offers)[number]) => fmt$(Math.round(offerView(s, o.id).pay / Math.max(1, o.d)));
  return (
    <div className="card stack" style={{ gap: 8 }} data-client-policy="">
      <div className="row between" style={{ gap: 8, flexWrap: "wrap" }}>
        <div>
          <h3 style={{ margin: 0 }}>{tr("Client work intake policy")}</h3>
          <span className="small mute">
            {set0?.setByName
              ? tr("Set by {{name}} ({{role}}) · day {{day}}", {
                  name: set0.setByName,
                  role: tr(set0.setByRole ?? "CEO"),
                  day: set0.setDay ?? s.day,
                })
              : actor
                ? tr("Default rules. {{name}} ({{role}}) can tune them.", { name: actor.name, role: say(actor.role) })
                : tr("Default rules. Hire a VP of Sales or a Client work director to tune them.")}
          </span>
          {actor && <span className="tiny mute"> · {tr("{{role}} skill {{skill}}", { role: say(actor.role), skill: actor.skill })}</span>}
        </div>
        <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
          <Pill k={autoOn ? "good" : "info"}>{autoOn ? tr("Autopilot on") : tr("Autopilot off")}</Pill>
          <Pill k="info">{tr("{{jobs}} job{{v1}} max per team", { jobs: pol.maxJobs || "auto", v1: pol.maxJobs === 1 ? "" : "s" })}</Pill>
          <Pill k="info">{tr("{{pct}}% time cap", { pct: Math.round(pol.maxShare * 100) })}</Pill>
          {sp && teams.length > 0 && (
            <button type="button" className={"btn sm" + (autoOn ? "" : " primary")} onClick={toggle}>
              {autoOn ? tr("Turn off autopilot") : tr("Turn on autopilot")}
            </button>
          )}
          {!sp && (
            <button
              type="button"
              className="btn sm"
              onClick={() => {
                sessionStorage.setItem("sf.jobpos", "sales");
                openDeep("team", { team: "hiring" });
              }}
            >
              {tr("Hire a salesperson")}
            </button>
          )}
          <button
            type="button"
            className="btn sm ghost"
            onClick={() => openDeep(compact ? "work" : "team", compact ? { work: "offers" } : { team: "orgs" })}
          >
            {compact ? tr("Adjust policy") : tr("Team → Organization")}
          </button>
        </div>
      </div>
      <span className="small mute">
        {tr(
          "The VP of Sales (or the Client work director) governs which teams may take client work, how many jobs and how much of their time, minimum day rate and job size, deadline risk and negotiation. Automatic pickup obeys these limits; you can always accept an offer manually.",
        )}
      </span>
      <div className="stack" style={{ gap: 2 }}>
        <span className="small">
          <b>{tr("Sales autopilot")}:</b>{" "}
          {sp ? (
            <span className={autoOn ? "good" : "mute"}>
              {autoOn
                ? tr("On — {{name}} signs offers that fit these rules automatically, best paid per day first, one a day at most.", {
                    name: sp.name.split(" ")[0],
                  })
                : tr("Off — turn it on to let {{name}} sign offers that fit these rules automatically.", {
                    name: sp.name.split(" ")[0],
                  })}
            </span>
          ) : (
            <span className="mute">{tr("Off — hire a salesperson to take fitting client work automatically.")}</span>
          )}
        </span>
        {sp && autoOn && (
          <span className="dim tiny">
            {pick
              ? tr("Next pick: {{client}}, {{title}} ({{v2}} a day).", {
                  client: pick.client,
                  title: tx(pick.title),
                  v2: day(pick),
                })
              : work.why && say(work.why)}
          </span>
        )}
      </div>
      {teams.length === 0 ? (
        <span className="small warn">{tr("No client team yet: make a team responsible for Client work on Team → Teams.")}</span>
      ) : (
        <div className="stack" style={{ gap: 4 }}>
          {teams.map((f) => {
            const t = s.teams.find((x) => x.id === f.id)!,
              { jobs, limit: lim, allowed: on } = f;
            return (
              <div key={t.id} className="row between small" style={{ gap: 8, flexWrap: "wrap" }}>
                <span>
                  <b>{tx(t.name)}</b>{" "}
                  <span className="mute">
                    · {t.members.length} {tr("people")} · {tr("{{jobs}}/{{lim}} jobs", { jobs, lim })} ·{" "}
                    {tr("{{pct}}% committed to client work", { pct: Math.round(f.committed * 100) })}
                  </span>
                </span>
                <label className="row" style={{ gap: 4 }}>
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={(e) => {
                      const next = new Set(pol.teams.length ? pol.teams : teams.map((x) => x.id));
                      if (e.target.checked) next.add(t.id);
                      else next.delete(t.id);
                      set({ teams: [...next] });
                    }}
                  />
                  <span className="tiny">{tr("Allowed")}</span>
                </label>
              </div>
            );
          })}
        </div>
      )}
      {!compact && teams.length > 0 && (
        <div className="grid g2" style={{ gap: 8 }}>
          <label className="stack" style={{ gap: 2 }}>
            <span className="tiny mute">{tr("Max concurrent jobs per client team")}</span>
            <select value={pol.maxJobs} onChange={(e) => set({ maxJobs: +e.target.value })}>
              <option value={0}>{tr("Auto: 1 per 3 people")}</option>
              {[1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <label className="stack" style={{ gap: 2 }}>
            <span className="tiny mute">
              {tr("Max share of each team's time on client work: {{pct}}%", { pct: Math.round(pol.maxShare * 100) })}
            </span>
            <input
              type="range"
              min={10}
              max={100}
              step={5}
              value={Math.round(pol.maxShare * 100)}
              onChange={(e) => set({ maxShare: +e.target.value / 100 })}
            />
          </label>
          <label className="stack" style={{ gap: 2 }}>
            <span className="tiny mute">{tr("Minimum day rate (€ per person-day)")}</span>
            <input
              type="number"
              min={0}
              step={10}
              value={pol.minDay}
              onChange={(e) => set({ minDay: Math.max(0, +e.target.value || 0) })}
            />
          </label>
          <label className="stack" style={{ gap: 2 }}>
            <span className="tiny mute">{tr("Deadline risk tolerance")}</span>
            <select value={pol.risk} onChange={(e) => set({ risk: e.target.value as typeof pol.risk })}>
              <option value="strict">{tr("Strict: only if it fits on time")}</option>
              <option value="balanced">{tr("Balanced: ask for more time if needed")}</option>
              <option value="bold">{tr("Bold: accept very tight deadlines")}</option>
            </select>
          </label>
          <label className="stack" style={{ gap: 2 }}>
            <span className="tiny mute">{tr("Minimum job size (person-days)")}</span>
            <input
              type="number"
              min={0}
              step={5}
              value={pol.minDays}
              onChange={(e) => set({ minDays: Math.max(0, +e.target.value || 0) })}
            />
          </label>
          <label className="stack" style={{ gap: 2 }}>
            <span className="tiny mute">{tr("Maximum job size (person-days)")}</span>
            <input
              type="number"
              min={1}
              step={5}
              value={pol.maxDays >= 9999 ? "" : pol.maxDays}
              placeholder={tr("no limit")}
              onChange={(e) => set({ maxDays: e.target.value ? Math.max(1, +e.target.value || 1) : 9999 })}
            />
          </label>
          <label className="stack" style={{ gap: 2 }}>
            <span className="tiny mute">{tr("How workload is spread across client teams")}</span>
            <select value={pol.spread} onChange={(e) => set({ spread: e.target.value as typeof pol.spread })}>
              <option value="even">{tr("Even: share by workload")}</option>
              <option value="fill">{tr("Fill: first team first")}</option>
            </select>
          </label>
          <div className="stack" style={{ gap: 2 }}>
            <span className="tiny mute">{tr("Negotiation allowed")}</span>
            <div className="row small" style={{ gap: 10, flexWrap: "wrap" }}>
              {(
                [
                  ["price", tr("higher price")],
                  ["time", tr("more time")],
                  ["pay", tr("deposit / faster payment")],
                ] as const
              ).map(([k, l]) => (
                <label key={k} className="row" style={{ gap: 4 }}>
                  <input type="checkbox" checked={pol.neg[k] !== false} onChange={(e) => set({ neg: { [k]: e.target.checked } })} />
                  {l}
                </label>
              ))}
            </div>
          </div>
        </div>
      )}
      {blocked.length > 0 && (
        <div className="stack" style={{ gap: 3 }}>
          <b className="small">{tr("Blocked offers ({{n}})", { n: blocked.length })}</b>
          {blocked.slice(0, 4).map(({ o, reasons }) => (
            <span key={o.id} className="tiny mute">
              <b>{tx(o.title)}</b> · {o.client} · {day(o)}/{tr("day")} — {reasons.slice(0, 2).map(say).join(" ")}
            </span>
          ))}
        </div>
      )}
      {blocked.length > 0 && compact && (
        <span className="tiny mute">{tr("These offers don't fit the policy; open Client work to adjust it or accept one manually.")}</span>
      )}
    </div>
  );
}
