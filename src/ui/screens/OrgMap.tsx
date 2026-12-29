// [#326] Zoomable, pannable org map: a compact top-level tree whose organization cards expand into their teams on demand.
import { useEffect, useMemo, useState } from "react";
import {
  Background,
  BackgroundVariant,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  useViewport,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import type { GameState, Person, Team } from "../../engine";
import type { Org } from "../../engine/orgs";
import { leadSuggestions, teamLoads } from "../../engine/orgs";
import { teamLabel } from "../../engine/teamNames";
import { tr, tx, useLang } from "../../i18n";
import { Av } from "../kit";
import { orgChartGroups } from "./orgChartModel";

const ROOT_W = 320,
  ROOT_H = 100,
  CEO_W = 224,
  CEO_H = 88,
  BRANCH_W = 300,
  EXEC_H = 88,
  ORG_BASE_H = 108,
  TEAM_ROW_H = 50,
  TEAM_GAP = 6,
  COL_GAP = 42,
  LEVEL_GAP = 64,
  ORG_GAP = 24;

type TeamChip = {
  id: string;
  name: string;
  count: number;
  lead: string;
  leadPerson?: Person;
  products: string;
  load?: string;
  tone?: string;
};

type OrgMapData = {
  kind: "company" | "ceo" | "exec" | "org" | "unassigned";
  w: number;
  h: number;
  focus: boolean;
  showTarget: boolean;
  showSource: boolean;
  person?: Person;
  companyName?: string;
  label?: string;
  personName?: string;
  peopleCount?: number;
  orgName?: string;
  duty?: string;
  director?: string;
  directorPerson?: Person;
  load?: string;
  loadTone?: string;
  teams?: TeamChip[];
  teamCount?: number;
  expanded?: boolean;
  focusTeam?: string | null;
  onToggle?: () => void;
  onOpenTeam?: (id: string) => void;
  toggleLabel?: string;
};

type OrgMapNode = Node<OrgMapData, "orgnode">;

const NODE_TYPES = { orgnode: OrgMapNodeCard };

function OrgMapNodeCard({ data }: NodeProps<OrgMapNode>) {
  const d = data;
  const shell = (cls: string, children: React.ReactNode, attrs: Record<string, string | undefined> = {}) => (
    <div
      className={"org-map-node " + cls + (d.focus ? " is-focus" : "")}
      style={{ width: d.w, height: d.h }}
      data-org-company={attrs.company}
      data-org-founder={attrs.founder}
      data-org-apex={attrs.apex}
      data-org-exec={attrs.exec}
      data-org-duty={attrs.duty}
      data-org-team={attrs.team}
      data-org-unassigned={attrs.unassigned}
    >
      {d.showTarget && <Handle type="target" position={Position.Top} />}
      {children}
      {d.showSource && <Handle type="source" position={Position.Bottom} />}
    </div>
  );
  if (d.kind === "company")
    return shell(
      "org-map-company",
      <div className="row org-map-head" style={{ gap: 8 }}>
        {d.person && <Av p={d.person} />}
        <div style={{ minWidth: 0 }}>
          <b className="org-map-title">{d.companyName}</b>
          <div className="tiny mute">{d.label}</div>
          <div className="tiny mute">{d.personName}</div>
        </div>
      </div>,
      { company: "", founder: "", apex: d.showTarget ? undefined : "" },
    );
  if (d.kind === "ceo")
    return shell(
      "org-map-ceo",
      <div className="row org-map-head" style={{ gap: 8 }}>
        {d.person && <Av p={d.person} />}
        <div style={{ minWidth: 0 }}>
          <b className="org-map-title">{d.label}</b>
          <div className="tiny mute">{d.personName}</div>
        </div>
      </div>,
      { apex: "" },
    );
  if (d.kind === "exec")
    return shell(
      "org-map-exec",
      <div className="row between org-map-head" style={{ gap: 8, alignItems: "flex-start" }}>
        <div className="row" style={{ gap: 8, alignItems: "flex-start", minWidth: 0 }}>
          {d.person && <Av p={d.person} />}
          <div style={{ minWidth: 0 }}>
            <b className="org-map-title">{d.label}</b>
            <div className="tiny mute">{d.personName}</div>
          </div>
        </div>
        {d.onToggle && (
          <button
            type="button"
            className="btn sm ghost org-toggle nodrag"
            aria-expanded={d.expanded}
            aria-label={tr("Toggle {{name}}", { name: d.toggleLabel ?? d.label ?? "" })}
            title={d.expanded ? tr("Collapse") : tr("Expand")}
            onClick={d.onToggle}
          >
            <span aria-hidden="true">{d.expanded ? "▾" : "▸"}</span>
          </button>
        )}
      </div>,
      { exec: d.label },
    );
  if (d.kind === "org")
    return shell(
      "org-map-org",
      <>
        <div className="row between org-map-head" style={{ gap: 6, alignItems: "flex-start" }}>
          <div style={{ minWidth: 0 }}>
            <b className="org-map-title">{d.orgName}</b>
            <div className="tiny mute">{d.duty}</div>
          </div>
          <div className="row" style={{ gap: 4, alignItems: "center", flex: "0 0 auto" }}>
            <span className="tiny mute">{d.peopleCount === 1 ? tr("1 person") : tr("{{ppl}} people", { ppl: d.peopleCount ?? 0 })}</span>
            {(d.teamCount ?? 0) > 0 && (
              <button
                type="button"
                className="btn sm ghost org-toggle nodrag"
                aria-expanded={!!d.expanded}
                aria-label={tr("Toggle {{name}}, {{n}} {{team}}", {
                  name: d.orgName ?? "",
                  n: d.teamCount,
                  team: d.teamCount === 1 ? tr("team") : tr("teams"),
                })}
                title={d.expanded ? tr("Collapse") : tr("Expand")}
                onClick={d.onToggle}
              >
                <span aria-hidden="true">{d.expanded ? "▾" : "▸"}</span>
                <span className="tiny">
                  {" "}
                  {d.teamCount} {d.teamCount === 1 ? tr("team") : tr("teams")}
                </span>
              </button>
            )}
          </div>
        </div>
        <div className="org-map-meta">
          {d.directorPerson ? (
            <span className="org-map-person small">
              <Av p={d.directorPerson} className="nodrag nopan" />
              <span>{tr("Director: {{name}}", { name: d.directorPerson.name })}</span>
            </span>
          ) : (
            <span className="small mute">{tr("No director")}</span>
          )}
          {d.load && (
            <span className="tiny" style={{ color: d.loadTone }}>
              {d.load}
            </span>
          )}
        </div>
        {d.expanded && (d.teams?.length ?? 0) > 0 ? (
          <div className="org-map-teams nowheel" role="group" aria-label={tr("Teams")}>
            {d.teams!.map((t) => (
              <button
                key={t.id}
                type="button"
                className={"btn sm org-map-team nodrag" + (d.focusTeam === t.id ? " is-focus" : "")}
                data-org-team={t.id}
                title={tr("Click to see the people")}
                onClick={() => d.onOpenTeam?.(t.id)}
              >
                <span className="org-map-team-top">
                  <b>{t.name}</b>
                  <span className="num mute">{t.count}</span>
                  {t.load && <span style={{ color: t.tone }}>{t.load}</span>}
                </span>
                <span className="org-map-team-sub tiny mute">
                  {t.leadPerson && <Av p={t.leadPerson} plain />}
                  <span className="org-map-team-subtxt">
                    {t.lead}
                    {t.products ? ` · ${t.products}` : ""}
                  </span>
                </span>
              </button>
            ))}
          </div>
        ) : null}
      </>,
      { duty: d.duty },
    );
  return shell(
    "org-map-unassigned",
    <>
      <div className="row between org-map-head" style={{ gap: 6, alignItems: "flex-start" }}>
        <div style={{ minWidth: 0 }}>
          <b className="org-map-title">{tr("Not in an organization")}</b>
          <div className="tiny mute">
            {(d.teamCount ?? 0) === 1
              ? tr("1 team you steer by hand")
              : tr("{{length}} teams you steer by hand", { length: d.teamCount ?? 0 })}
          </div>
        </div>
        {(d.teamCount ?? 0) > 0 && (
          <button
            type="button"
            className="btn sm ghost org-toggle nodrag"
            aria-expanded={!!d.expanded}
            aria-label={tr("Toggle {{name}}", { name: tr("Not in an organization") })}
            title={d.expanded ? tr("Collapse") : tr("Expand")}
            onClick={d.onToggle}
          >
            <span aria-hidden="true">{d.expanded ? "▾" : "▸"}</span>
          </button>
        )}
      </div>
      {d.expanded && (d.teams?.length ?? 0) > 0 ? (
        <div className="org-map-teams nowheel" role="group" aria-label={tr("Teams")}>
          {d.teams!.map((t) => (
            <button
              key={t.id}
              type="button"
              className={"btn sm org-map-team nodrag" + (d.focusTeam === t.id ? " is-focus" : "")}
              data-org-team={t.id}
              title={tr("Click to see the people")}
              onClick={() => d.onOpenTeam?.(t.id)}
            >
              <span className="org-map-team-top">
                <b>{t.name}</b>
                <span className="num mute">{t.count}</span>
              </span>
              <span className="org-map-team-sub tiny mute">
                {t.leadPerson && <Av p={t.leadPerson} plain />}
                <span className="org-map-team-subtxt">{t.lead}</span>
              </span>
            </button>
          ))}
        </div>
      ) : null}
    </>,
    { unassigned: "" },
  );
}

function teamChipInfo(
  s: GameState,
  t: Team,
  r: { ratio: number } | undefined,
  suggestions: Map<string, { pick?: Person } | undefined>,
): TeamChip {
  const ms = t.members
      .map((id) => s.people.find((p) => p.id === id))
      .filter((p): p is NonNullable<typeof p> => !!p && p.track === "mgr" && p.level >= 3),
    dir = s.orgs?.find((o) => o.teams.includes(t.id))?.director,
    lead = ms.filter((p) => p.id !== dir).sort((a, b) => b.level - a.level || (b.lead ?? 0) - (a.lead ?? 0))[0] ?? ms[0],
    g = lead ? undefined : suggestions.get(t.id),
    prods = t.alloc
      .filter((a) => a.target.kind === "product")
      .map((a) => s.products.find((p) => p.id === (a.target as { id: string }).id)?.name)
      .filter(Boolean) as string[];
  return {
    id: t.id,
    name: teamLabel(t),
    count: t.members.length,
    lead: lead
      ? tr("Lead: {{name}}", { name: lead.name })
      : g?.pick
        ? tr("No lead · suggested: {{v0}}", { v0: g.pick.name.split(" ")[0] })
        : tr("No lead"),
    leadPerson: lead,
    products: prods.join(", "),
    load: r
      ? `${r.ratio > 1.4 ? tr("overloaded") : r.ratio > 1.15 ? tr("busy") : r.ratio < 0.6 ? tr("spare hands") : tr("balanced")} ${r.ratio.toFixed(2)}×`
      : undefined,
    tone: r ? (r.ratio > 1.4 ? "var(--bad)" : r.ratio > 1.15 ? "var(--warn)" : r.ratio < 0.6 ? "var(--info)" : "var(--good)") : undefined,
  };
}

function orgHeight(teams: number, expanded: boolean) {
  if (!expanded || !teams) return ORG_BASE_H;
  const rows = Math.min(teams, 8);
  return ORG_BASE_H + 8 + rows * TEAM_ROW_H + (rows - 1) * TEAM_GAP;
}

function orgChipData(s: GameState, o: Org, expanded: boolean, suggestions: Map<string, { pick?: Person } | undefined>) {
  const d = s.people.find((p) => p.id === o.director),
    loads = teamLoads(s, o),
    ppl = o.teams.reduce((a, id) => a + (s.teams.find((t) => t.id === id)?.members.length ?? 0), 0);
  const ratios = [...loads.values()].map((x) => x.ratio),
    worst = Math.max(0, ...ratios),
    best = Math.min(9, ...ratios),
    uneven = loads.size > 1 && worst / Math.max(0.01, best) > 1.5,
    teams = o.teams
      .map((id) => s.teams.find((t) => t.id === id))
      .filter((t): t is NonNullable<typeof t> => !!t)
      .map((t) => teamChipInfo(s, t, loads.get(t.id), suggestions));
  return {
    orgName: tx(o.name),
    duty: o.duty,
    peopleCount: ppl,
    director: d ? tr("Director: {{name}}", { name: d.name }) : tr("No director"),
    directorPerson: d,
    load:
      loads.size > 1
        ? uneven
          ? tr("uneven: {{v0}}×–{{v1}}×{{v2}}", {
              v0: best.toFixed(1),
              v1: worst.toFixed(1),
              v2: d ? tr(", the director moves people monthly") : "",
            })
          : tr("work evenly spread")
        : undefined,
    loadTone: uneven ? "var(--warn)" : "var(--good)",
    teams,
    teamCount: teams.length,
    height: orgHeight(teams.length, expanded),
  };
}

function ZoomLabel() {
  const { zoom } = useViewport();
  return (
    <span className="tiny mute num org-map-zoom" aria-live="polite">
      {Math.round(zoom * 100)}%
    </span>
  );
}

function OrgMapInner({ s, onOpenTeam }: { s: GameState; onOpenTeam: (id: string) => void }) {
  const flow = useReactFlow<OrgMapNode, Edge>(),
    groups = useMemo(() => orgChartGroups(s), [s]);
  // teams are visible by default; "collapsed" stores the orgs the player hid
  const [collapsedOrgs, setCollapsedOrgs] = useState<Record<string, boolean>>({}),
    [closedExecs, setClosedExecs] = useState<Record<string, boolean>>({}),
    [unassignedOpen, setUnassignedOpen] = useState(true),
    [focusId, setFocusId] = useState<string | null>(null),
    [focusTeam, setFocusTeam] = useState<string | null>(null),
    [pendingCenter, setPendingCenter] = useState<string | null>(null),
    [q, setQ] = useState(""),
    [ready, setReady] = useState(false);
  useLang();
  const suggestions = useMemo(() => new Map(leadSuggestions(s).map((x) => [x.team.id, x.pick ? { pick: x.pick } : undefined])), [s]);

  const layout = useMemo(() => {
    const nodes: OrgMapNode[] = [],
      edges: Edge[] = [],
      positions = new Map<string, { x: number; y: number; w: number; h: number }>();
    const addNode = (
      id: string,
      x: number,
      y: number,
      w: number,
      h: number,
      data: Omit<OrgMapData, "w" | "h" | "focus"> & { focus?: boolean },
    ) => {
      nodes.push({ id, type: "orgnode", position: { x, y }, data: { ...data, w, h, focus: focusId === id } });
      positions.set(id, { x, y, w, h });
    };
    const addEdge = (source: string, target: string) =>
      edges.push({
        ariaLabel: tr("Org chart link"),
        id: `e-${source}-${target}`,
        source,
        target,
        type: "smoothstep",
        style: { stroke: "var(--line2)", strokeWidth: 2 },
      });
    const apexId = groups.hiredCeo ? "ceo" : "company";
    // top-level branches: each C-level with its organizations, direct-to-CEO orgs, and unassigned teams
    type Branch = { key: string; kind: "exec" | "org" | "unassigned"; height: number };
    const branches: Branch[] = [];
    for (const { p } of groups.withOrgs) {
      const kids = groups.byExec.get(p.id) ?? [],
        open = !closedExecs[p.id];
      const childHeights = open ? kids.map((o) => orgChipData(s, o, !collapsedOrgs[o.id], suggestions).height) : [];
      const height =
        EXEC_H +
        (open && childHeights.length ? LEVEL_GAP + childHeights.reduce((a, h) => a + h, 0) + (childHeights.length - 1) * ORG_GAP : 0);
      branches.push({ key: `exec:${p.id}`, kind: "exec", height });
    }
    for (const o of groups.ceoOrgs)
      branches.push({ key: `org:${o.id}`, kind: "org", height: orgChipData(s, o, !collapsedOrgs[o.id], suggestions).height });
    if (groups.free.length)
      branches.push({
        key: "unassigned",
        kind: "unassigned",
        height: orgHeight(groups.free.length, unassignedOpen),
      });
    const branchCount = branches.length,
      totalW = branchCount ? branchCount * BRANCH_W + (branchCount - 1) * COL_GAP : 0,
      startX = -totalW / 2,
      rootY = 0,
      ceoY = ROOT_H + LEVEL_GAP,
      apexBottom = groups.hiredCeo ? ceoY + CEO_H : ROOT_H,
      branchY = apexBottom + LEVEL_GAP;
    // company and founder/Chair node
    addNode("company", -ROOT_W / 2, rootY, ROOT_W, ROOT_H, {
      kind: "company",
      showTarget: false,
      showSource: !!groups.hiredCeo || branchCount > 0,
      person: groups.me,
      companyName: s.company?.name ?? tr("Your company"),
      label: groups.founderLabel,
      personName: groups.me?.name,
    });
    // hired CEO node between company and branches
    if (groups.hiredCeo)
      addNode("ceo", -CEO_W / 2, ceoY, CEO_W, CEO_H, {
        kind: "ceo",
        showTarget: true,
        showSource: branchCount > 0,
        person: groups.hiredCeo,
        label: "CEO",
        personName: groups.hiredCeo.name,
      });
    if (groups.hiredCeo) addEdge("company", "ceo");
    branches.forEach((b, i) => {
      const x = startX + i * (BRANCH_W + COL_GAP);
      if (b.kind === "exec") {
        const p = groups.execs.find((e) => `exec:${e.p.id}` === b.key)!.p,
          kids = groups.byExec.get(p.id) ?? [],
          open = !closedExecs[p.id],
          title = groups.execs.find((e) => e.p.id === p.id)!.title;
        addNode(b.key, x, branchY, BRANCH_W, EXEC_H, {
          kind: "exec",
          showTarget: true,
          showSource: open && kids.length > 0,
          person: p,
          label: title,
          personName: p.name,
          expanded: open,
          toggleLabel: title,
          onToggle: () => {
            setClosedExecs((c) => ({ ...c, [p.id]: !c[p.id] }));
            setFocusId(b.key);
            setPendingCenter(b.key);
          },
        });
        addEdge(apexId, b.key);
        if (open) {
          let y = branchY + EXEC_H + LEVEL_GAP - ORG_GAP;
          for (const o of kids) {
            const expanded = !collapsedOrgs[o.id],
              inf = orgChipData(s, o, expanded, suggestions);
            y += ORG_GAP;
            addNode(`org:${o.id}`, x, y, BRANCH_W, inf.height, {
              kind: "org",
              showTarget: true,
              showSource: false,
              orgName: inf.orgName,
              duty: inf.duty,
              peopleCount: inf.peopleCount,
              director: inf.director,
              directorPerson: inf.directorPerson,
              load: inf.load,
              loadTone: inf.loadTone,
              teams: inf.teams,
              teamCount: inf.teamCount,
              expanded,
              focusTeam,
              toggleLabel: inf.orgName,
              onToggle: () => {
                setCollapsedOrgs((c) => ({ ...c, [o.id]: !c[o.id] }));
                setFocusId(`org:${o.id}`);
                setPendingCenter(`org:${o.id}`);
              },
              onOpenTeam,
            });
            addEdge(b.key, `org:${o.id}`);
            y += inf.height;
          }
        }
      } else if (b.kind === "org") {
        const o = groups.ceoOrgs.find((x) => `org:${x.id}` === b.key)!,
          expanded = !collapsedOrgs[o.id],
          inf = orgChipData(s, o, expanded, suggestions);
        addNode(b.key, x, branchY, BRANCH_W, inf.height, {
          kind: "org",
          showTarget: true,
          showSource: false,
          orgName: inf.orgName,
          duty: inf.duty,
          peopleCount: inf.peopleCount,
          director: inf.director,
          directorPerson: inf.directorPerson,
          load: inf.load,
          loadTone: inf.loadTone,
          teams: inf.teams,
          teamCount: inf.teamCount,
          expanded,
          focusTeam,
          toggleLabel: inf.orgName,
          onToggle: () => {
            setCollapsedOrgs((c) => ({ ...c, [o.id]: !c[o.id] }));
            setFocusId(b.key);
            setPendingCenter(b.key);
          },
          onOpenTeam,
        });
        addEdge(apexId, b.key);
      } else {
        const teams = groups.free.map((t) => teamChipInfo(s, t, undefined, suggestions));
        addNode("unassigned", x, branchY, BRANCH_W, orgHeight(teams.length, unassignedOpen), {
          kind: "unassigned",
          showTarget: true,
          showSource: false,
          teams,
          teamCount: teams.length,
          expanded: unassignedOpen,
          focusTeam,
          toggleLabel: tr("Not in an organization"),
          onToggle: () => {
            setUnassignedOpen((v) => !v);
            setFocusId("unassigned");
            setPendingCenter("unassigned");
          },
          onOpenTeam,
        });
        addEdge(apexId, "unassigned");
      }
    });
    return { nodes, edges, positions };
  }, [s, groups, collapsedOrgs, closedExecs, unassignedOpen, focusId, focusTeam, suggestions, onOpenTeam]);

  useEffect(() => {
    if (!pendingCenter) return;
    const p = layout.positions.get(pendingCenter);
    if (!p) {
      setPendingCenter(null);
      return;
    }
    const reduced = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    void flow.setCenter(p.x + p.w / 2, p.y + p.h / 2, { zoom: 0.95, duration: reduced ? 0 : 380 });
    setPendingCenter(null);
  }, [pendingCenter, layout, flow]);

  const results = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return [];
    const focusNode = (id: string) => {
        setFocusId(id);
        setPendingCenter(id);
      },
      focusOrg = (o: Org) => {
        setCollapsedOrgs((c) => ({ ...c, [o.id]: false }));
        const ex = groups.orgExecId.get(o.id);
        if (ex) setClosedExecs((c) => ({ ...c, [ex]: false }));
        setFocusTeam(null);
        focusNode(`org:${o.id}`);
      },
      can = (x: string) => x.toLowerCase().includes(needle),
      out: { key: string; label: string; sub: string; run: () => void }[] = [];
    for (const o of groups.orgs)
      if (can(o.name) || can(tx(o.name)))
        out.push({
          key: `org:${o.id}`,
          label: tx(o.name),
          sub: tr("organization"),
          run: () => focusOrg(o),
        });
    for (const t of s.teams) {
      if (!t.members.length || !can(teamLabel(t))) continue;
      const org = groups.orgs.find((o) => o.teams.includes(t.id));
      out.push({
        key: `team:${t.id}`,
        label: teamLabel(t),
        sub: org ? tr("team in {{name}}", { name: tx(org.name) }) : tr("team"),
        run: () => {
          if (org) {
            setCollapsedOrgs((c) => ({ ...c, [org.id]: false }));
            const ex = groups.orgExecId.get(org.id);
            if (ex) setClosedExecs((c) => ({ ...c, [ex]: false }));
            setFocusTeam(t.id);
            focusNode(`org:${org.id}`);
          } else {
            setUnassignedOpen(true);
            setFocusTeam(t.id);
            focusNode("unassigned");
          }
        },
      });
    }
    for (const { p, title } of groups.execs)
      if (can(p.name) || can(title))
        out.push({
          key: `exec:${p.id}`,
          label: `${title} · ${p.name}`,
          sub: tr("executive"),
          run: () => {
            setClosedExecs((c) => ({ ...c, [p.id]: false }));
            focusNode(`exec:${p.id}`);
          },
        });
    return out.slice(0, 8);
  }, [q, groups, s.teams]);
  const expandAll = () => {
    setCollapsedOrgs({});
    setClosedExecs({});
    setUnassignedOpen(true);
  };
  const collapseAll = () => {
    setCollapsedOrgs(Object.fromEntries(groups.orgs.map((o) => [o.id, true])));
    setUnassignedOpen(false);
  };
  const ariaLabelConfig = {
    "node.a11yDescription.default": tr("Org chart node"),
    "node.a11yDescription.keyboardDisabled": tr("Org chart node"),
    "node.a11yDescription.ariaLiveMessage": () => "",
    "edge.a11yDescription.default": tr("Org chart link"),
    "controls.ariaLabel": tr("Chart controls"),
    "controls.zoomIn.ariaLabel": tr("Zoom in"),
    "controls.zoomOut.ariaLabel": tr("Zoom out"),
    "controls.fitView.ariaLabel": tr("Fit chart"),
    "controls.interactive.ariaLabel": tr("Chart controls"),
    "minimap.ariaLabel": tr("Org chart minimap"),
    "handle.ariaLabel": tr("Org chart connector"),
  };
  return (
    <div className="org-map-wrap" data-org-map="">
      <div className="org-map-toolbar">
        <div className="org-map-search">
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label={tr("Search org or team")}
            placeholder={tr("Search org or team")}
          />
          {q.trim() && (
            <div className="org-map-results">
              {results.length ? (
                results.map((r) => (
                  <button
                    key={r.key}
                    type="button"
                    onClick={() => {
                      r.run();
                      setQ("");
                    }}
                  >
                    <b>{r.label}</b>
                    <span className="tiny mute"> · {r.sub}</span>
                  </button>
                ))
              ) : (
                <span className="small mute org-map-noresult">{tr("No matches")}</span>
              )}
            </div>
          )}
        </div>
        <div className="row org-map-actions" style={{ gap: 6, flexWrap: "wrap" }}>
          <button type="button" className="btn sm" disabled={!ready} onClick={() => void flow.zoomOut()} aria-label={tr("Zoom out")}>
            −
          </button>
          <button type="button" className="btn sm" disabled={!ready} onClick={() => void flow.zoomIn()} aria-label={tr("Zoom in")}>
            +
          </button>
          <ZoomLabel />
          <button type="button" className="btn sm" disabled={!ready} onClick={() => void flow.fitView({ padding: 0.22 })}>
            {tr("Fit chart")}
          </button>
          <button type="button" className="btn sm ghost" onClick={expandAll}>
            {tr("Expand all teams")}
          </button>
          <button type="button" className="btn sm ghost" onClick={collapseAll}>
            {tr("Collapse all teams")}
          </button>
        </div>
      </div>
      <div className="org-map-canvas">
        <ReactFlow
          nodes={layout.nodes}
          edges={layout.edges}
          nodeTypes={NODE_TYPES}
          fitView
          onInit={() => setReady(true)}
          fitViewOptions={{ padding: 0.22, maxZoom: 1, minZoom: 0.58 }}
          minZoom={0.12}
          maxZoom={2.2}
          nodesDraggable={false}
          nodesConnectable={false}
          elementsSelectable={false}
          panOnDrag
          zoomOnScroll
          zoomOnPinch
          zoomOnDoubleClick
          defaultEdgeOptions={{ type: "smoothstep", style: { stroke: "var(--line2)", strokeWidth: 2 } }}
          ariaLabelConfig={ariaLabelConfig}
          aria-label={tr("Org chart map")}
          proOptions={{ hideAttribution: true }}
        >
          <Background variant={BackgroundVariant.Dots} gap={24} size={1} color="var(--line)" />
          <MiniMap
            pannable={false}
            zoomable={false}
            ariaLabel={tr("Org chart minimap")}
            nodeColor={(n) => (n.data?.kind === "org" ? "var(--acc)" : "var(--line2)")}
            maskColor="rgba(120,130,150,0.12)"
            style={{ background: "var(--panel)", border: "1px solid var(--line)", borderRadius: 8, width: 140, height: 92 }}
          />
        </ReactFlow>
      </div>
    </div>
  );
}

export function OrgMap({ s, onOpenTeam }: { s: GameState; onOpenTeam: (id: string) => void }) {
  return (
    <ReactFlowProvider>
      <OrgMapInner s={s} onOpenTeam={onOpenTeam} />
    </ReactFlowProvider>
  );
}
