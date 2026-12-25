import { SKILL_BAR, skillsOf } from "../skills";
import { teamLabel } from "../../engine/teamNames";
import { SortableTable } from "../SortableTable";
import { tr, perLang, tx } from "../../i18n";
import { openDeep } from "../kit";
// [M120] Organizations: teams grouped by duty; each splits its work among its teams automatically.
import type { Duty, GameState } from "../../engine";
import { dispatch } from "../store";
import { ORG_PRESETS, directorsFor, planOrg, orgItems, directorTitles, teamLoads, leadSuggestions } from "../../engine/orgs";
import type { ReactNode } from "react";
import { Av, CardModal } from "../kit";
import { openPerson } from "../face";
import { useState } from "react";
import { BACK_OFFICE, targetKey } from "../../engine/work";
import { titleOf, craft } from "../../engine/people";
import { seatOf } from "../../engine/exec";
import { ClientPolicyCard } from "../ClientPolicy";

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
  const nameOf = (k: string) => {
    const [kind, id] = k.split(":");
    return kind === "product"
      ? (s.products.find((p) => p.id === id)?.name ?? "?")
      : tr("Client: {{v0}}", { v0: s.contracts.find((c) => c.id === id)?.client ?? "?" });
  };
  return (
    <div className="card stack" style={{ gap: 10 }}>
      <div className="row between">
        <div>
          <h3 style={{ margin: 0 }}>{tr("Organizations")}</h3>
          <p className="small mute" style={{ margin: 0 }}>
            {tr(
              "Group teams by what they do. Each organization covers every product (or the ones you pick) and splits them among its teams by workload and each product's priorities. No more adding products to teams by hand.",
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
        const plan = planOrg(s, o),
          items = orgItems(s, o),
          dirs = directorsFor(s, o),
          dir = s.people.find((p) => p.id === o.director),
          hasProductScope = o.duty !== "clients" && !BACK_OFFICE.includes(o.duty);
        return (
          <div key={o.id} className="gitem stack" style={{ gap: 6 }}>
            <div className="row between">
              <b>
                {tx(o.name)} <span className="mute small">· {DUTY_L[o.duty]}</span>
              </b>
              <div className="row" style={{ gap: 6 }}>
                {hasProductScope && (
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
                        {tr("Can direct it:")} {ts.map((x) => `${x.mgr} or ${x.exec}`).join(", ")}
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
            {hasProductScope && o.scope !== "all" && (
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
            {o.teams.length > 0 && items.length > 0 && (
              <div
                className="small"
                title={tr(
                  "Longest Processing Time first (Graham 1969): busiest work first, each to the team with the most spare capacity; work stays with its team unless moving it helps by 20% (10% with a director)",
                )}
              >
                {o.teams.map((id) => {
                  const t = s.teams.find((x) => x.id === id);
                  if (!t) return null;
                  const mine = [...plan.entries()].filter(([, ts]) => ts.includes(id)).map(([k]) => k);
                  return (
                    <div key={id}>
                      <b>{teamLabel(t)}</b>:{" "}
                      {mine.length ? (
                        mine.map((k) => `${nameOf(k)}${(plan.get(k)?.length ?? 1) > 1 ? " (shared)" : ""}`).join(", ")
                      ) : (
                        <span className="mute">{tr("nothing yet")}</span>
                      )}
                      <span className="dim tiny">
                        {" "}
                        {tr("· load {{v0}}", {
                          v0: mine.reduce((a, k) => a + (items.find((i) => targetKey(i.target) === k)?.load ?? 0), 0).toFixed(1),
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

/** [M120] The company as a tree: you and the CEO, each organization with its director, each team with its lead,
 * people and how much work per person it carries against the organization's average. */
// [#88] the org chart's pieces live outside the component, so they aren't remounted on every render
const OrgNode = ({ children, w = 220, accent, onClick }: { children: ReactNode; w?: number; accent?: string; onClick?: () => void }) => (
  // biome-ignore lint/a11y/noStaticElementInteractions: when clickable it's a button (role, tabIndex, Enter and Space); otherwise a box
  // biome-ignore lint/a11y/useKeyWithClickEvents: it has onKeyDown when clickable
  <div
    className="gitem"
    onClick={onClick}
    title={onClick ? tr("Click to see the people") : undefined}
    style={{
      width: w,
      flex: "0 0 auto",
      boxSizing: "border-box",
      overflow: "hidden",
      overflowWrap: "anywhere",
      padding: "8px 10px",
      borderTop: `3px solid ${accent ?? "var(--line)"}`,
      cursor: onClick ? "pointer" : undefined,
    }}
  >
    {children}
  </div>
);
const OrgBranch = ({ head, kids }: { head: ReactNode; kids: ReactNode[] }) => (
  <div className="stack" style={{ gap: 8, alignItems: "flex-start", flex: "0 0 auto" }}>
    {head}
    {kids.length > 0 && (
      <div className="stack" style={{ gap: 8, marginLeft: 18, paddingLeft: 14, borderLeft: "2px solid var(--line)", flex: "0 0 auto" }}>
        {kids.map((k, i) => (
          <div key={i} style={{ position: "relative" }}>
            <span style={{ position: "absolute", left: -14, top: 18, width: 12, borderTop: "2px solid var(--line)" }} />
            {k}
          </div>
        ))}
      </div>
    )}
  </div>
);
const OrgTree = ({ root, cols }: { root: ReactNode; cols: ReactNode[] }) => (
  <div className="stack" style={{ gap: 0, alignItems: "flex-start", width: "max-content", paddingBottom: 6 }}>
    {root}
    <span style={{ height: 14, marginLeft: 24, borderLeft: "2px solid var(--line)" }} />
    <div
      className="row"
      style={{ gap: 24, alignItems: "flex-start", flexWrap: "nowrap", position: "relative", paddingTop: 14, width: "max-content" }}
    >
      {cols.map((c, i) => (
        <div key={i} style={{ position: "relative", flex: "0 0 auto" }}>
          {cols.length > 1 && (
            <span
              style={{
                position: "absolute",
                top: -14,
                left: i === 0 ? 24 : -12,
                ...(i === cols.length - 1 ? { width: 36 + (i === 0 ? -24 : 0) } : { right: -12 }),
                borderTop: "2px solid var(--line)",
              }}
            />
          )}
          <span style={{ position: "absolute", top: -14, left: 24, height: 14, borderLeft: "2px solid var(--line)" }} />
          {c}
        </div>
      ))}
    </div>
  </div>
);
export function OrgChart({ s }: { s: GameState }) {
  const [open, setOpen] = useState<string | null>(null);
  const orgs = s.orgs ?? [],
    me = s.people.find((p) => p.founder);
  const free = s.teams.filter((t) => t.members.length && !orgs.some((o) => o.teams.includes(t.id)));
  // [M120] a team's lead: its own manager, not the org's director who happens to sit in it (they lead only if nobody else does)
  const leadOf = (t: GameState["teams"][number]) => {
    const dir = (s.orgs ?? []).find((o) => o.teams.includes(t.id))?.director;
    const ms = t.members
      .map((id) => s.people.find((p) => p.id === id))
      .filter((p): p is NonNullable<typeof p> => !!p && p.track === "mgr" && p.level >= 3);
    return ms.filter((p) => p.id !== dir).sort((a, b) => b.level - a.level || (b.lead ?? 0) - (a.lead ?? 0))[0] ?? ms[0];
  };
  const prods = (t: GameState["teams"][number]) =>
    t.alloc
      .filter((a) => a.target.kind === "product")
      .map((a) => s.products.find((p) => p.id === (a.target as { id: string }).id)?.name)
      .filter(Boolean) as string[];
  const tone = (r: number) => (r > 1.4 ? "var(--bad)" : r > 1.15 ? "var(--warn)" : r < 0.6 ? "var(--info, #6aa9ff)" : "var(--good)");
  const teamNode = (t: GameState["teams"][number], r?: { ratio: number }) => {
    const l = leadOf(t),
      ps = prods(t);
    return (
      <OrgNode key={t.id} w={190} accent={r ? tone(r.ratio) : undefined} onClick={() => setOpen(t.id)}>
        <div className="row between small">
          <b style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{teamLabel(t)}</b>
          <span className="num mute">{t.members.length} 👤</span>
        </div>
        <div className="tiny mute">
          {l
            ? tr("Lead: {{name}}", { name: l.name })
            : (() => {
                const g = leadSuggestions(s).find((x) => x.team.id === t.id);
                return g?.pick ? tr("No lead · suggested: {{v0}}", { v0: g.pick.name.split(" ")[0] }) : tr("No lead");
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
        </div>
        {ps.length > 0 && (
          <div className="tiny dim" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={ps.join(", ")}>
            {ps.join(", ")}
          </div>
        )}
        {r && (
          <div className="tiny" style={{ color: tone(r.ratio) }} title={tr("Work per person against the organization's average (1.0×)")}>
            {r.ratio > 1.4 ? tr("overloaded") : r.ratio > 1.15 ? tr("busy") : r.ratio < 0.6 ? tr("spare hands") : tr("balanced")} ·{" "}
            {r.ratio.toFixed(2)}×
          </div>
        )}
      </OrgNode>
    );
  };
  const orgBranch = (o: (typeof orgs)[number]) => {
    const d = s.people.find((p) => p.id === o.director),
      loads = teamLoads(s, o),
      ppl = o.teams.reduce((a, id) => a + (s.teams.find((t) => t.id === id)?.members.length ?? 0), 0);
    const worst = Math.max(0, ...[...loads.values()].map((x) => x.ratio)),
      best = Math.min(9, ...[...loads.values()].map((x) => x.ratio));
    return (
      <OrgBranch
        key={o.id}
        head={
          <OrgNode w={210} accent="var(--info, #6aa9ff)">
            <div className="row" style={{ gap: 8 }}>
              {d && <Av p={d} />}
              <div>
                <b>{tx(o.name)}</b>
                <div className="tiny mute">
                  {tr("{{v0}} · {{ppl}} people", { v0: d ? tr("Director: {{name}}", { name: d.name }) : tr("No director"), ppl })}
                </div>
                {loads.size > 1 && (
                  <div className="tiny" style={{ color: worst / Math.max(0.01, best) > 1.5 ? "var(--warn)" : "var(--good)" }}>
                    {worst / Math.max(0.01, best) > 1.5
                      ? tr("uneven: {{v0}}×–{{v1}}×{{v2}}", {
                          v0: best.toFixed(1),
                          v1: worst.toFixed(1),
                          v2: d ? tr(", the director moves people monthly") : "",
                        })
                      : tr("work evenly spread")}
                  </div>
                )}
              </div>
            </div>
          </OrgNode>
        }
        kids={o.teams
          .map((id) => s.teams.find((t) => t.id === id))
          .filter((t): t is NonNullable<typeof t> => !!t)
          .map((t) => teamNode(t, loads.get(t.id)))}
      />
    );
  };
  // [M120] the C-suite under the company; each organization reports to the executive whose area it is (else the CEO)
  const AREA: [RegExp, Duty[]][] = [
    [/CTO|Head of Infrastructure/, ["build", "ops", "sre"]],
    [/CISO|Chief Information Security Officer/, ["security"]],
    [/General Counsel|Head of Legal/, ["legal"]],
    [/CMO/, ["growth"]],
    [/VP of Sales/, ["clients", "growth"]],
    [/CFO/, ["finance"]],
    [/Head of People/, ["people"]],
    [/CPO|Chief Product Officer|Head of Product/, ["product"]],
    [/Customer Success/, ["support"]],
  ];
  const execs = s.people
    .filter((p) => p.role === "ceo" || (p.track === "mgr" && p.level >= 5) || (p.founder && !/Chair/.test(seatOf(p, s) ?? "")))
    .map((p) => ({ p, title: (seatOf(p, s) ?? "").replace(/^Founder & /, "") }));
  if (!execs.some((x) => /CEO/.test(x.title))) {
    const f = s.people.find((p) => p.founder);
    if (f && !execs.some((x) => x.p === f)) execs.unshift({ p: f, title: "CEO" });
  }
  execs.sort((a, b) => (/CEO/.test(b.title) ? 1 : 0) - (/CEO/.test(a.title) ? 1 : 0));
  const claimed = new Set<string>();
  const execCols = execs.map((x) => {
    const duties = AREA.find(([r]) => r.test(x.title))?.[1] ?? [];
    const mine = orgs.filter((o) => !claimed.has(o.id) && duties.includes(o.duty));
    mine.forEach((o) => claimed.add(o.id));
    return { ...x, mine };
  });
  const boss = execCols.find((x) => /CEO/.test(x.title)) ?? execCols[0];
  if (boss) boss.mine.push(...orgs.filter((o) => !claimed.has(o.id)));
  const total = s.people.length;
  // root centred on top, organizations as columns joined by a bar, teams hanging under each
  return (
    <div className="card stack" style={{ gap: 12, overflowX: "auto" }}>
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
        <span className="mute small">
          {tr("{{total}} people · {{length}} organizations · {{v2}} teams", {
            total,
            length: orgs.length,
            v2: s.teams.filter((t) => t.members.length).length,
          })}
        </span>
      </div>
      <OrgTree
        root={
          <OrgNode w={260} accent="var(--accent, #f5b942)">
            <div className="row" style={{ gap: 8 }}>
              {me && <Av p={me} />}
              <div>
                <b>{s.company?.name ?? tr("Your company")}</b>
                <div className="tiny mute">
                  {tr("{{ppl}} people", { ppl: total })}
                  {me && /Chair/.test(seatOf(me, s) ?? "") ? tr(" · {{name}}, Founder & Chair", { name: me.name }) : ""}
                </div>
              </div>
            </div>
          </OrgNode>
        }
        cols={[
          ...execCols.map(({ p, title, mine }) => (
            <OrgBranch
              key={p.id}
              head={
                <OrgNode w={230} accent="var(--accent, #f5b942)">
                  <div className="row" style={{ gap: 8, alignItems: "flex-start" }}>
                    <Av p={p} />
                    <div style={{ minWidth: 0 }}>
                      <b>{title}</b>
                      <div className="tiny mute">{p.founder ? tr("You") : p.name}</div>
                    </div>
                  </div>
                </OrgNode>
              }
              kids={mine.map(orgBranch)}
            />
          )),
          ...(free.length
            ? [
                <OrgBranch
                  key="free"
                  head={
                    <OrgNode w={210}>
                      <b>{tr("Not in an organization")}</b>
                      <div className="tiny mute">{tr("{{length}} teams you steer by hand", { length: free.length })}</div>
                    </OrgNode>
                  }
                  kids={free.map((t) => teamNode(t))}
                />,
              ]
            : []),
        ]}
      />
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
    </div>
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
  const all = leadSuggestions(s),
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
                <td title={craft(p).mix ?? craft(p).k}>
                  {bar(craft(p).v, JOB_C)}
                  <div className="tiny dim" style={{ marginTop: -2 }}>
                    {craft(p).k}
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
