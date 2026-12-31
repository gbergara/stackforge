import { say } from "../../i18n/messages";
import { SKILL_BAR, skillsOf } from "../skills";
import { teamLabel } from "../../engine/teamNames";
import { SortableTable } from "../SortableTable";
import { tr, perLang, tx } from "../../i18n";
import { openDeep } from "../kit";
// [M120] Organizations: teams grouped by duty; each can split its products among its teams automatically or leave
// each team's products to the player (the default, #409).
import type { Duty, GameState } from "../../engine";
import type { TargetRef } from "../../engine/types";
import { dispatch } from "../store";
import { ORG_PRESETS, directorTitles, leaderless, manualProducts, orgState, productDuty, teamLoads } from "../../engine/orgs";
import type { ReactNode } from "react";
import { Av, CardModal, LeadAv } from "../kit";
import { openPerson } from "../face";
import { useState } from "react";
import { staffRow, titleOf } from "../../engine/people";
import { seatOf } from "../../engine/exec";
import { teamState } from "../../engine/teamPage";
import { ClientPolicyCard } from "../ClientPolicy";
import { OrgMap } from "./OrgMap";

const DUTY_L: Partial<Record<Duty, string>> = perLang(() => ({
  build: tr("builds the products"),
  product: tr("tests and plans what gets built for the whole company"),
  support: tr("answers users"),
  growth: tr("markets and sells"),
  ops: tr("runs the servers"),
  sre: tr("keeps releases reliable"),
  security: tr("secures the products"),
  clients: tr("delivers client work"),
  finance: tr("books, payroll and taxes for the whole company"),
  people: tr("hiring, HR and people care for the whole company"),
  legal: tr("contracts, compliance and legal risk for the whole company"),
}));

export function Orgs({ s }: { s: GameState }) {
  const orgs = s.orgs ?? [],
    free = s.teams.filter((t) => !orgs.some((o) => o.teams.includes(t.id)) && t.members.length);
  const nameOf = (t: TargetRef) =>
    t.kind === "product"
      ? (s.products.find((p) => p.id === t.id)?.name ?? "?")
      : tr("Client: {{v0}}", { v0: s.contracts.find((c) => t.kind === "contract" && c.id === t.id)?.client ?? "?" });
  return (
    <div className="card stack" style={{ gap: 10 }}>
      <div className="row between">
        <div>
          <h3 style={{ margin: 0 }}>{tr("Organizations")}</h3>
          <p className="small mute" style={{ margin: 0 }}>
            {tr(
              "Group teams by what they do. Each organization can split its products among its teams automatically, or let each team choose its products manually (the default).",
            )}
          </p>
        </div>
        {free.length > 0 && (
          <button
            className="btn primary sm"
            onClick={() => dispatch({ t: "autoOrgs" })}
            title={tr("An organization per duty, with the teams that do it")}
          >
            {tr("Group my teams")}
          </button>
        )}
      </div>
      <ClientPolicyCard s={s} compact />
      {orgs.map((o) => {
        const { work, directors } = orgState(s, o.id),
          dirs = s.people.filter((p) => directors.includes(p.id)),
          dir = s.people.find((p) => p.id === o.director),
          hasProductScope = productDuty(o),
          manual = manualProducts(o);
        return (
          <div key={o.id} className="gitem stack" style={{ gap: 6 }}>
            <div className="row between">
              <b>
                {tx(o.name)} <span className="mute small">· {DUTY_L[o.duty]}</span>
              </b>
              <div className="row" style={{ gap: 6 }}>
                {hasProductScope && (
                  <label
                    className="row small"
                    style={{ gap: 4 }}
                    title={tr(
                      "When checked, each team in this organization chooses its products in its team card. When unchecked, the organization splits its products among its teams automatically.",
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={manual}
                      onChange={(e) => dispatch({ t: "orgManual", org: o.id, manual: e.target.checked })}
                    />
                    {tr("Choose each team's products manually")}
                  </label>
                )}
                {hasProductScope && !manual && (
                  <select
                    aria-label={tr("What it covers")}
                    value={o.scope === "all" ? "all" : "some"}
                    onChange={(e) =>
                      dispatch({ t: "orgScope", org: o.id, scope: e.target.value === "all" ? "all" : s.products.map((p) => p.id) })
                    }
                    style={{ width: "auto" }}
                  >
                    <option value="all">{tr("Everything")}</option>
                    <option value="some">{tr("Chosen products")}</option>
                  </select>
                )}
                <select
                  aria-label={tr("Director")}
                  value={o.director ?? ""}
                  onChange={(e) => dispatch({ t: "orgDirector", org: o.id, who: e.target.value || undefined })}
                  style={{ width: "auto" }}
                  title={tr(
                    "A director (a manager at level 4+ from this department) re-balances weekly instead of monthly, moves work less often, and helps teams coordinate",
                  )}
                >
                  <option value="">{dirs.length ? tr("No director") : tr("No director (needs a level-4 manager)")}</option>
                  {dirs.map((p) => (
                    <option key={p.id} value={p.id}>
                      {tx(p.name)} · {titleOf(p)}
                    </option>
                  ))}
                </select>
                {!dir &&
                  (() => {
                    const ts = directorTitles(o);
                    return (
                      <span className="tiny dim" style={{ flexBasis: "100%" }}>
                        {tr("Can direct it:")} {ts.map((x) => tr("{{a}} or {{b}}", { a: x.mgr, b: x.exec })).join(", ")}
                        {tr(", or your CEO.")}{" "}
                        {!dirs.length && (
                          <button
                            type="button"
                            className="alink"
                            onClick={() => {
                              sessionStorage.setItem("sf.jobpos", `${ts[0].role}:4`);
                              openDeep("team", { team: "hiring" });
                            }}
                          >
                            {tr("Hire a {{mgr}} →", { mgr: ts[0].mgr })}
                          </button>
                        )}
                        {dirs.length > 0 && <> {tr("Pick one in the list.")}</>}
                      </span>
                    );
                  })()}
                <button className="btn sm" onClick={() => dispatch({ t: "orgBalance", org: o.id })}>
                  {tr("Re-balance now")}
                </button>
                <button
                  className="btn sm ghost"
                  onClick={() => dispatch({ t: "deleteOrg", org: o.id })}
                  title={tr("Teams keep what they have now and go back to being set by hand")}
                >
                  {tr("Remove")}
                </button>
              </div>
            </div>
            {hasProductScope && !manual && o.scope !== "all" && (
              <div className="row small" style={{ gap: 8, flexWrap: "wrap" }}>
                {s.products.map((p) => (
                  <label key={p.id} className="row" style={{ gap: 4 }}>
                    <input
                      type="checkbox"
                      checked={(o.scope as string[]).includes(p.id)}
                      onChange={(e) =>
                        dispatch({
                          t: "orgScope",
                          org: o.id,
                          scope: e.target.checked ? [...(o.scope as string[]), p.id] : (o.scope as string[]).filter((x) => x !== p.id),
                        })
                      }
                    />
                    {tx(p.name)}
                  </label>
                ))}
              </div>
            )}
            <div className="row small" style={{ gap: 6, flexWrap: "wrap" }}>
              <span className="mute">{tr("Teams:")}</span>
              {o.teams.map((id) => {
                const t = s.teams.find((x) => x.id === id);
                return t ? (
                  <span key={id} className="pill">
                    {teamLabel(t)} ({t.members.length}){" "}
                    <button
                      type="button"
                      className="alink"
                      aria-label={tr("Take {{name}} out", { name: teamLabel(t) })}
                      onClick={() => {
                        dispatch({ t: "orgTeam", org: o.id, team: id, on: false });
                      }}
                    >
                      ×
                    </button>
                  </span>
                ) : null;
              })}
              {free.length > 0 && (
                <select
                  aria-label={tr("Add a team")}
                  value=""
                  onChange={(e) => e.target.value && dispatch({ t: "orgTeam", org: o.id, team: e.target.value, on: true })}
                  style={{ width: "auto" }}
                >
                  <option value="">{tr("+ Add a team…")}</option>
                  {free.map((t) => (
                    <option key={t.id} value={t.id}>
                      {teamLabel(t)}
                    </option>
                  ))}
                </select>
              )}
            </div>
            {work.length > 0 && (
              <div
                className="small"
                title={
                  manual
                    ? tr("Products chosen by hand for each team.")
                    : tr(
                        "Longest Processing Time first (Graham 1969): busiest work first, each to the team with the most spare capacity; work stays with its team unless moving it helps by 20% (10% with a director)",
                      )
                }
              >
                {o.teams.map((id) => {
                  const t = s.teams.find((x) => x.id === id);
                  if (!t) return null;
                  const mine = work.filter((w) => w.teams.includes(id));
                  return (
                    <div key={id}>
                      <b>{teamLabel(t)}</b>:{" "}
                      {mine.length ? (
                        mine.map((w) => `${nameOf(w.target)}${w.teams.length > 1 ? tr(" (shared)") : ""}`).join(", ")
                      ) : (
                        <span className="mute">{tr("nothing yet")}</span>
                      )}
                      <span className="dim tiny">
                        {" "}
                        {tr("· load {{v0}}", {
                          v0: mine.reduce((a, w) => a + w.load, 0).toFixed(1),
                        })}
                      </span>
                    </div>
                  );
                })}
                {dir && <div className="tiny dim">{tr("Directed by {{name}}: re-balanced weekly.", { name: dir.name })}</div>}
              </div>
            )}
            {!o.teams.length && <span className="small warn">{tr("No teams yet: add one above.")}</span>}
          </div>
        );
      })}
      {ORG_PRESETS.filter(([d]) => !orgs.some((o) => o.duty === d)).length > 0 && (
        <div className="row small" style={{ gap: 6, flexWrap: "wrap" }}>
          <span className="mute">{tr("New organization:")}</span>
          {ORG_PRESETS.filter(([d]) => !orgs.some((o) => o.duty === d)).map(([d, l]) => (
            <button key={d} className="btn sm ghost" onClick={() => dispatch({ t: "newOrg", duty: d })}>
              {tx(l)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** [M120] A product's priorities per kind of work (organizations and teams weigh their time by them). */
export function FocusRow({ s, pid }: { s: GameState; pid: string }) {
  const p = s.products.find((x) => x.id === pid);
  if (!p) return null;
  const rows: ["build" | "support" | "marketing" | "sales", string][] = [
    ["build", tr("Development")],
    ["support", tr("Support")],
    ["marketing", tr("Marketing")],
    ["sales", tr("Sales")],
  ];
  return (
    <div className="stack" style={{ gap: 4 }}>
      <h4 style={{ margin: "16px 0 4px" }}>
        {tr("Company priorities")}{" "}
        <span className="mute small">
          {tr("how much of each kind of work {{name}} gets, against your other products", { name: p.name })}
        </span>
      </h4>
      {p.frozen != null && (
        <span className="tiny dim">{tr("Development is frozen, so its priority doesn't count until you resume it.")}</span>
      )}
      {rows
        .filter(([k]) => !(k === "build" && p.frozen != null))
        .map(([k, l]) => (
          <div key={k} className="row between small">
            <span className="mute">{l}</span>
            <div className="seg" role="group" aria-label={tr("{{l}} priority", { l })}>
              {(
                [
                  [0.5, "Low"],
                  [1, "Normal"],
                  [2, "High"],
                ] as const
              ).map(([v, t]) => (
                <button key={t} aria-pressed={(p.focus?.[k] ?? 1) === v} onClick={() => dispatch({ t: "prodFocus", id: p.id, duty: k, v })}>
                  {t}
                </button>
              ))}
            </div>
          </div>
        ))}
    </div>
  );
}

/** [M120] The company as a tree: company/CEO apex, C-levels, each organization with its director, and compact team
 * chips. [#310] Readable without horizontal scroll; Support reports to COO, else CTO, else the CEO; empty executive
 * seats do not take up full columns. */
export function OrgChart({ s }: { s: GameState }) {
  const [open, setOpen] = useState<string | null>(null);
  const [view, setView] = useState<"map" | "list">(() => (typeof window === "undefined" ? "list" : "map"));
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const toggle = (key: string) => setClosed((c) => ({ ...c, [key]: !c[key] }));
  const orgs = s.orgs ?? [],
    me = s.people.find((p) => p.founder),
    hiredCeo = s.people.find((p) => p.role === "ceo" && !p.founder),
    free = s.teams.filter((t) => t.members.length && !orgs.some((o) => o.teams.includes(t.id)));
  const founderSeat = me ? (seatOf(me, s) ?? titleOf(me) ?? tr("Founder")) : tr("Founder"),
    founderLabel = founderSeat === "CEO" ? tr("CEO & Founder") : tr(founderSeat);
  // Dzygar picks the team's lead; the org chart only shows it.
  const leadOf = (t: GameState["teams"][number]) => {
    const id = teamState(s, t.id).lead;
    return id ? s.people.find((p) => p.id === id) : undefined;
  };
  const prods = (t: GameState["teams"][number]) =>
    t.alloc
      .filter((a) => a.target.kind === "product")
      .map((a) => s.products.find((p) => p.id === (a.target as { id: string }).id)?.name)
      .filter(Boolean) as string[];
  const tone = (r: number) => (r > 1.4 ? "var(--bad)" : r > 1.15 ? "var(--warn)" : r < 0.6 ? "var(--info, #6aa9ff)" : "var(--good)");
  const teamChip = (t: GameState["teams"][number], r?: { ratio: number }) => {
    const l = leadOf(t),
      ps = prods(t);
    return (
      <button
        key={t.id}
        type="button"
        className="btn sm org-team-chip"
        data-org-team={t.id}
        onClick={() => setOpen(t.id)}
        title={tr("Click to see the people")}
        style={{ display: "grid", gap: 2, textAlign: "left", height: "auto", whiteSpace: "normal", alignItems: "flex-start" }}
      >
        <span>
          <b>{teamLabel(t)}</b> <span className="num mute">{t.members.length} 👤</span>
        </span>
        <span className="org-team-lead">
          {l && <LeadAv p={l} plain badge={false} />}
          <span className="tiny mute" style={{ whiteSpace: "normal" }}>
            {l
              ? tr("Lead: {{name}}", { name: l.name })
              : (() => {
                  const pick = s.people.find((p) => p.id === leaderless(s).find((x) => x.team === t.id)?.pick);
                  return pick ? tr("No lead · suggested: {{v0}}", { v0: pick.name.split(" ")[0] }) : tr("No lead");
                })()}
            {t.members.length > 12 && (
              <span
                style={{ color: "var(--warn)" }}
                title={tr("Communication paths grow as n(n−1)/2 (Brooks): big teams slow down. Split it into squads in Team → Teams.")}
              >
                {" "}
                {tr("· too big to run well")}
              </span>
            )}
            {r && (
              <span style={{ color: tone(r.ratio) }} title={tr("Work per person against the organization's average (1.0×)")}>
                {" "}
                · {r.ratio > 1.4 ? tr("overloaded") : r.ratio > 1.15 ? tr("busy") : r.ratio < 0.6 ? tr("spare hands") : tr("balanced")} ·{" "}
                {r.ratio.toFixed(2)}×
              </span>
            )}
            {ps.length > 0 && <span> · {ps.join(", ")}</span>}
          </span>
        </span>
      </button>
    );
  };
  const teamNode = (t: GameState["teams"][number], r?: { ratio: number }) => (
    <div key={t.id} role="listitem" className="org-node org-team-node">
      {teamChip(t, r)}
    </div>
  );
  const toggleButton = (key: string, name: string) => {
    const isClosed = !!closed[key];
    return (
      <button
        type="button"
        className="btn sm ghost org-toggle"
        aria-expanded={!isClosed}
        aria-label={tr("Toggle {{name}}", { name })}
        title={isClosed ? tr("Expand") : tr("Collapse")}
        onClick={() => toggle(key)}
      >
        <span aria-hidden="true">{isClosed ? "▸" : "▾"}</span>
      </button>
    );
  };
  const orgCard = (o: (typeof orgs)[number]) => {
    const key = `org:${o.id}`,
      isClosed = !!closed[key],
      d = s.people.find((p) => p.id === o.director),
      loads = teamLoads(s, o),
      ppl = o.teams.reduce((a, id) => a + (s.teams.find((t) => t.id === id)?.members.length ?? 0), 0);
    const worst = Math.max(0, ...[...loads.values()].map((x) => x.ratio)),
      best = Math.min(9, ...[...loads.values()].map((x) => x.ratio)),
      teams = o.teams.map((id) => s.teams.find((t) => t.id === id)).filter((t): t is NonNullable<typeof t> => !!t);
    return (
      <div key={o.id} role="listitem" className="org-node org-org-node" data-org-duty={o.duty}>
        <div className="gitem org-node-card stack" style={{ padding: "8px 10px", gap: 5, minWidth: 0 }}>
          <div className="row between" style={{ gap: 6, flexWrap: "wrap" }}>
            <b>{tx(o.name)}</b>
            <span className="row" style={{ gap: 4, alignItems: "center" }}>
              <span className="tiny mute">{peopleTxt(ppl)}</span>
              {teams.length > 0 && toggleButton(key, tx(o.name))}
            </span>
          </div>
          <div className="tiny org-org-meta" style={{ color: d ? undefined : "var(--mute)" }}>
            {d && <Av p={d} />}
            <span>{d ? tr("Director: {{name}}", { name: d.name }) : tr("No director")}</span>
            {loads.size > 1 && (
              <span style={{ color: worst / Math.max(0.01, best) > 1.5 ? "var(--warn)" : "var(--good)" }}>
                {" "}
                ·{" "}
                {worst / Math.max(0.01, best) > 1.5
                  ? tr("uneven: {{v0}}×–{{v1}}×{{v2}}", {
                      v0: best.toFixed(1),
                      v1: worst.toFixed(1),
                      v2: d ? tr(", the director moves people monthly") : "",
                    })
                  : tr("work evenly spread")}
              </span>
            )}
          </div>
          {teams.length > 0 ? (
            !isClosed ? (
              <div className="org-tree-children org-teams-children" role="list">
                {teams.map((t) => teamNode(t, loads.get(t.id)))}
              </div>
            ) : null
          ) : (
            <span className="tiny mute">{tr("No teams yet")}</span>
          )}
        </div>
      </div>
    );
  };
  // [#310] C-levels under the CEO, excluding the founder and the hired CEO shown at the apex.
  const execs = s.people
    .filter((p) => !p.founder && p !== hiredCeo && !!seatOf(p, s))
    .map((p) => ({ p, title: (seatOf(p, s) ?? "").replace(/^Founder & /, "") }));
  const findExec = (re: RegExp) => execs.find((x) => re.test(x.title))?.p;
  // Each organization reports to the executive whose area it is. Support falls back to the CTO, then the CEO.
  const orgExec = (o: (typeof orgs)[number]) => {
    switch (o.duty) {
      case "build":
      case "ops":
      case "sre":
        return findExec(/CTO|Head of Infrastructure/);
      case "security":
        return findExec(/CISO|Chief Information Security Officer/) ?? findExec(/CTO|Head of Infrastructure/);
      case "legal":
        return findExec(/General Counsel|Head of Legal/);
      case "growth":
        return findExec(/CMO/) ?? findExec(/VP of Sales/) ?? findExec(/COO/);
      case "clients":
        return findExec(/VP of Sales/) ?? findExec(/CMO/) ?? findExec(/COO/);
      case "finance":
        return findExec(/CFO/);
      case "people":
        return findExec(/Head of People/);
      case "product":
        return findExec(/CPO|Chief Product Officer|Head of Product/);
      case "support":
        return findExec(/^COO\b/) ?? findExec(/CTO|Head of Infrastructure/);
      default:
        return undefined;
    }
  };
  const byExec = new Map<string, typeof orgs>(),
    ceoOrgs: typeof orgs = [];
  for (const o of orgs) {
    const e = orgExec(o);
    if (e) byExec.set(e.id, [...(byExec.get(e.id) ?? []), o]);
    else ceoOrgs.push(o);
  }
  const withOrgs = execs.filter((x) => (byExec.get(x.p.id) ?? []).length),
    emptyExecs = execs.filter((x) => !(byExec.get(x.p.id) ?? []).length);
  const total = s.people.length,
    teamCount = s.teams.filter((t) => t.members.length).length;
  const peopleTxt = (n: number) => (n === 1 ? tr("1 person") : tr("{{ppl}} people", { ppl: n }));
  const execNode = ({ p, title }: (typeof execs)[number]) => {
    const key = `exec:${p.id}`,
      isClosed = !!closed[key],
      kids = byExec.get(p.id) ?? [];
    return (
      <div key={p.id} role="listitem" data-org-exec={title} className="org-node org-exec-node">
        <div className="gitem org-node-card" style={{ padding: "8px 10px" }}>
          <div className="row between" style={{ gap: 6, alignItems: "flex-start" }}>
            <div className="row" style={{ gap: 8, alignItems: "flex-start", minWidth: 0 }}>
              <Av p={p} />
              <div style={{ minWidth: 0 }}>
                <b>{title}</b>
                <div className="tiny mute">{p.name}</div>
              </div>
            </div>
            {kids.length > 0 && toggleButton(key, title)}
          </div>
        </div>
        {kids.length > 0 && !isClosed && (
          <div className="org-tree-children" role="list">
            {kids.map(orgCard)}
          </div>
        )}
      </div>
    );
  };
  const mainHasChildren = ceoOrgs.length > 0 || withOrgs.length > 0 || free.length > 0;
  const root = hiredCeo ? (
    <div className="org-tree-root has-children">
      <div className="gitem org-node-card org-founder-card" data-org-company="" data-org-founder="">
        <div className="row" style={{ gap: 8, alignItems: "flex-start" }}>
          {me && <Av p={me} />}
          <div style={{ minWidth: 0 }}>
            <b>{s.company?.name ?? tr("Your company")}</b>
            <div className="tiny mute">{peopleTxt(total)}</div>
            <div className="small">
              <b>{founderLabel}</b>
              {me ? ` · ${me.name}` : ""}
            </div>
          </div>
        </div>
      </div>
      <span className="org-apex-link" aria-hidden="true" />
      <div className="gitem org-node-card org-ceo-card" data-org-apex="">
        <div className="row" style={{ gap: 8, alignItems: "flex-start" }}>
          <Av p={hiredCeo} />
          <div style={{ minWidth: 0 }}>
            <b>CEO</b>
            <div className="tiny mute">{hiredCeo.name}</div>
          </div>
        </div>
      </div>
    </div>
  ) : (
    <div className={"org-tree-root" + (mainHasChildren ? " has-children" : "")}>
      <div className="gitem org-node-card org-founder-card" data-org-apex="" data-org-founder="">
        <div className="row" style={{ gap: 8, alignItems: "flex-start" }}>
          {me && <Av p={me} />}
          <div style={{ minWidth: 0 }}>
            <b>{s.company?.name ?? tr("Your company")}</b>
            {me && <div className="tiny mute">{me.name}</div>}
            <div className="small">
              <b>{founderLabel}</b> <span className="mute">· {peopleTxt(total)}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
  return (
    <section className="card stack" style={{ gap: 10 }} data-org-chart="" aria-label={tr("Org chart")}>
      {open &&
        (() => {
          const t = s.teams.find((x) => x.id === open);
          if (!t) return null;
          return (
            <CardModal
              wide
              title={tr("{{name}} · {{length}} people", { name: teamLabel(t), length: t.members.length })}
              close={() => setOpen(null)}
            >
              <TeamPeople s={s} ids={t.members} close={() => setOpen(null)} />
            </CardModal>
          );
        })()}
      <div className="cardh">
        <h3>{tr("Org chart")}</h3>
        <div className="row" style={{ gap: 10, flexWrap: "wrap", alignItems: "center" }}>
          <span className="row small mute" style={{ gap: 4, flexWrap: "wrap" }}>
            <span>{peopleTxt(total)}</span>·
            <span>
              {orgs.length} {orgs.length === 1 ? tr("organization") : tr("organizations")}
            </span>
            ·
            <span>
              {teamCount} {teamCount === 1 ? tr("team") : tr("teams")}
            </span>
          </span>
          <div className="seg" role="group" aria-label={tr("View")}>
            <button type="button" aria-pressed={view === "map"} onClick={() => setView("map")}>
              {tr("Map")}
            </button>
            <button type="button" aria-pressed={view === "list"} onClick={() => setView("list")}>
              {tr("List")}
            </button>
          </div>
        </div>
      </div>
      {view === "map" ? (
        <OrgMap s={s} onOpenTeam={setOpen} />
      ) : (
        <div className="org-tree">
          {root}
          {mainHasChildren && (
            <div className="org-tree-main" role="list" aria-label={tr("Leadership and organizations")}>
              {ceoOrgs.length > 0 && (
                <div role="listitem" className="org-node org-ceo-orgs-node" data-org-ceo-orgs="">
                  <span className="tiny mute org-group-label">{tr("Reports to the CEO")}</span>
                  <div className="org-tree-children" role="list">
                    {ceoOrgs.map(orgCard)}
                  </div>
                </div>
              )}
              {withOrgs.map(execNode)}
              {free.length > 0 && (
                <div role="listitem" data-org-unassigned="" className="org-node org-unassigned-node">
                  <div className="gitem org-node-card stack" style={{ padding: "8px 10px", gap: 5, minWidth: 0 }}>
                    <b>{tr("Not in an organization")}</b>
                    <span className="tiny mute">
                      {free.length === 1
                        ? tr("1 team you steer by hand")
                        : tr("{{length}} teams you steer by hand", { length: free.length })}
                    </span>
                    <div className="org-tree-children org-teams-children" role="list">
                      {free.map((t) => teamNode(t))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
      {emptyExecs.length > 0 && (
        <div className="stack" style={{ gap: 4 }} data-org-empty-execs="">
          <span className="tiny mute">{tr("Executives without organizations yet")}</span>
          <div className="row" style={{ gap: 5, flexWrap: "wrap" }}>
            {emptyExecs.map(({ p, title }) => (
              <span key={p.id} className="pill" data-org-exec={title}>
                <b>{title}</b> · {p.name}
              </span>
            ))}
          </div>
        </div>
      )}
      <div className="row small" style={{ gap: 12, flexWrap: "wrap" }}>
        <span className="mute">{tr("Team colour, work per person against its organization:")}</span>
        {(
          [
            ["var(--good)", "balanced"],
            ["var(--warn)", tr("busy (> 1.15×)")],
            ["var(--bad)", tr("overloaded (> 1.4×)")],
            ["var(--info, #6aa9ff)", tr("spare hands (< 0.6×)")],
          ] as const
        ).map(([c, l]) => (
          <span key={l} className="row tiny" style={{ gap: 4 }}>
            <i style={{ width: 10, height: 10, background: c, borderRadius: 2, display: "inline-block" }} />
            {l}
          </span>
        ))}
      </div>
    </section>
  );
}

/** [M120] How organizations work, with the methods behind them. */
export function OrgHow() {
  const rows: [string, string][] = [
    [
      tr("Work split"),
      tr(
        "Longest Processing Time first (Graham 1969): the busiest product goes to the team with the most spare capacity; work stays put unless moving it helps by 10–20%.",
      ),
    ],
    [
      tr("Who works on what"),
      tr("Inside a team, the Hungarian algorithm (Kuhn 1955) gives each person the 1–2 projects that fit their skills best."),
    ],
    [
      "Re-staffing",
      tr(
        "Monthly, a director sets each team's fair headcount by its share of the work (Hamilton's largest remainders) and moves 1–3 people from the most over- to the most under-staffed team.",
      ),
    ],
    [tr("Stability"), tr("Nobody is moved twice within 60 days, managers and founders stay (Tuckman: teams need time to form).")],
    [tr("Team size"), tr("Communication paths grow as n(n−1)/2 (Brooks): past ~9 people the team is split into squads (Team Topologies).")],
    [
      tr("Priorities"),
      tr("Each product's Development / Support / Marketing / Sales priority (Low ½×, Normal 1×, High 2×) weighs its share of the work."),
    ],
  ];
  return (
    <div className="card stack" style={{ gap: 6 }}>
      <div className="cardh">
        <h3>{tr("How it works")}</h3>
        <button
          type="button"
          className="alink tiny"
          onClick={() => {
            openDeep("engine");
          }}
        >
          {tr("All formulas on the Engine screen →")}
        </button>
      </div>
      {rows.map(([k, v]) => (
        <div key={k} className="row small" style={{ gap: 10, alignItems: "flex-start" }}>
          <b style={{ minWidth: 120 }}>{k}</b>
          <span className="mute">{v}</span>
        </div>
      ))}
    </div>
  );
}

/** [M120] Teams without a lead: who the director suggests, with one click to promote or to post a Team Lead job. */
export function LeadSuggestions({ s }: { s: GameState }) {
  const who = (id: string | null) => s.people.find((p) => p.id === id),
    all = leaderless(s).map((x) => ({
      ...x,
      team: s.teams.find((t) => t.id === x.team)!,
      by: who(x.by),
      pick: who(x.pick),
      near: who(x.near),
    })),
    [more, setMore] = useState(false),
    xs = more ? all : all.slice(0, 4);
  if (!all.length) return null;
  const hireLead = (t: string, role: string) => {
    sessionStorage.setItem("sf.jobpos", JSON.stringify({ role, lvl: 3, mgr: true, team: t }));
    openDeep("team", { team: "hiring" });
  };
  return (
    <div className="card stack" style={{ gap: 8 }}>
      <div className="cardh">
        <div>
          <h3>{tr("{{length}} {{v1}} no lead", { length: all.length, v1: all.length === 1 ? tr("team has") : tr("teams have") })}</h3>
          <span className="small mute">
            {tr(
              "A lead takes overhead off the team, keeps morale up and tells you who the team needs. Suggestions from each team's director (or the CEO).",
            )}
          </span>
        </div>
      </div>
      {xs.map((x) => (
        <div
          key={x.team.id}
          className="row between small"
          style={{ gap: 10, padding: "6px 0", borderTop: "1px solid var(--line)", flexWrap: "nowrap" }}
        >
          <div style={{ minWidth: 0 }}>
            <b>{teamLabel(x.team)}</b> <span className="mute">{tr("· {{length}} people", { length: x.team.members.length })}</span>
            <span className="tiny mute">
              {" "}
              · {x.by ? `${x.by.name.split(" ")[0]} suggests: ` : tr("Suggestion: ")}
              {x.pick
                ? tr("{{name}} (leadership {{v1}}, {{v2}})", {
                    name: x.pick.name,
                    v1: Math.round(x.pick.lead ?? 0),
                    v2: titleOf(x.pick),
                  })
                : x.near
                  ? tr("nobody is ready; closest is {{name}} (leadership {{v1}} of {{need}} needed{{v3}}). Hire a lead.", {
                      name: x.near.name,
                      v1: Math.round(x.near.lead ?? 0),
                      need: x.need,
                      v3: x.near.level < 2 ? tr(", and Senior level") : "",
                    })
                  : tr("hire a lead.")}
            </span>
          </div>
          <div className="row" style={{ gap: 6, flex: "0 0 auto" }}>
            {x.pick && (
              <button className="btn primary sm" onClick={() => dispatch({ t: "toManagement", id: x.pick!.id })}>
                {tr("Make {{v0}} lead", { v0: x.pick.name.split(" ")[0] })}
              </button>
            )}
            <button className="btn sm" onClick={() => hireLead(x.team.id, x.role)}>
              {tr("Hire a Team Lead")}
            </button>
          </div>
        </div>
      ))}
      {all.length > 4 && (
        <button className="btn sm ghost" onClick={() => setMore(!more)}>
          {more ? tr("Show fewer") : tr("Show {{v0}} more", { v0: all.length - 4 })}
        </button>
      )}
    </div>
  );
}

// [#141] the names say which skill a bar is, so the bars share one colour and the names keep the text colour
const BAR_C = SKILL_BAR,
  JOB_C = "var(--acc)";
const SK5 = perLang(() => skillsOf({ sk: [0, 0, 0, 0] }, { lead: false }).map((x) => x.l)),
  skOf = (p: Parameters<typeof skillsOf>[0]) => skillsOf(p, { lead: false }).map((x) => x.v);
/** [M120] A team's people with their four skills as bars, leadership and morale; click a header to sort. */
function TeamPeople({ s, ids, close }: { s: GameState; ids: string[]; close: () => void }) {
  const [k, setK] = useState<number | "lead" | "morale" | "name" | "job">("job"),
    [d, setD] = useState<1 | -1>(-1);
  const ps = ids.map((id) => s.people.find((p) => p.id === id)).filter((p): p is NonNullable<typeof p> => !!p);
  const craft = (p: (typeof ps)[number]) => staffRow(s, p.id).craft;
  const val = (p: (typeof ps)[number]) =>
    k === "name" ? 0 : k === "lead" ? (p.lead ?? 0) : k === "morale" ? p.morale : k === "job" ? craft(p).v : skOf(p)[k];
  const sg = d === -1 ? 1 : -1,
    rows = [...ps].sort((a, b) => (k === "name" ? a.name.localeCompare(b.name) * sg : (val(b) - val(a)) * sg));
  const avg = SK5.map((_, i) => ps.reduce((a, p) => a + skOf(p)[i], 0) / Math.max(1, ps.length));
  const head = (key: typeof k, l: ReactNode, w?: number) => (
    <th
      aria-sort={k !== key ? "none" : (key === "name" ? d === -1 : d === 1) ? "ascending" : "descending"}
      style={{ cursor: "pointer", width: w, whiteSpace: "nowrap", textAlign: "left" }}
      onClick={() => {
        if (k === key) setD(d === 1 ? -1 : 1);
        else {
          setK(key);
          setD(-1);
        }
      }}
    >
      {l}
    </th>
  );
  // the number first, in the bar's colour, then the bar: each value reads as its own column's
  const bar = (v: number, c: string) => (
    <div className="row" style={{ gap: 6, flexWrap: "nowrap", paddingRight: 14 }}>
      <b className="num tiny" style={{ width: 20, textAlign: "right", color: c }}>
        {Math.round(v)}
      </b>
      <div style={{ flex: 1, minWidth: 40, height: 7, background: "var(--line)", borderRadius: 4 }}>
        <div style={{ width: `${Math.min(100, v)}%`, height: 7, borderRadius: 4, background: c }} />
      </div>
    </div>
  );
  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="row" style={{ gap: 14, flexWrap: "wrap" }}>
        <span className="small mute">{tr("Team profile (average):")}</span>
        {SK5.map((l, i) => (
          <div key={l} style={{ width: 140 }}>
            <div className="tiny">{l}</div>
            {bar(avg[i], BAR_C)}
          </div>
        ))}
      </div>
      <div style={{ maxHeight: 420, overflowY: "auto" }}>
        <SortableTable className="tbl small" style={{ width: "100%" }}>
          <thead>
            <tr>
              <th></th>
              {head("name", "Name")}
              {head(
                "job",
                <span
                  title={tr(
                    "The skill their role is judged on: their role's mix (full-stack = 80% Programming + 20% Design); Customer service for support staff",
                  )}
                >
                  {tr("Job skill")}
                </span>,
                96,
              )}
              {SK5.map((l, i) => head(i, <span>{l}</span>, 92))}
              {head("lead", <span>{tr("Leadership")}</span>, 100)}
              {head("morale", "Morale", 64)}
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr
                key={p.id}
                style={{ cursor: "pointer" }}
                onClick={() => {
                  close();
                  openPerson(p.id);
                }}
                title={tr("Open their card")}
              >
                <td>
                  <Av p={p} />
                </td>
                <td style={{ maxWidth: 190, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                  <b>{p.founder ? tr("You") : p.name}</b>
                  <div className="tiny mute" style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                    {p.founder ? tr("Founder") : titleOf(p)}
                  </div>
                </td>
                <td title={say(craft(p).mix ?? craft(p).k)}>
                  {bar(craft(p).v, JOB_C)}
                  <div className="tiny dim" style={{ marginTop: -2 }}>
                    {say(craft(p).k)}
                  </div>
                </td>
                {skOf(p).map((v, i) => (
                  <td key={i}>{bar(v, BAR_C)}</td>
                ))}
                <td>{bar(p.lead ?? 0, BAR_C)}</td>
                <td
                  className="num"
                  style={{ paddingLeft: 10, color: p.morale < 50 ? "var(--bad)" : p.morale < 65 ? "var(--warn)" : undefined }}
                >
                  {Math.round(p.morale)}
                </td>
              </tr>
            ))}
          </tbody>
        </SortableTable>
      </div>
      <p className="tiny dim" style={{ margin: 0 }}>
        {tr("Click a column to sort, a person to open their card.")}
      </p>
    </div>
  );
}
