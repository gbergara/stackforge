import { Hints } from "../kit";
import { teamLabel } from "../../engine/teamNames";
import { Combobox, type ComboOption } from "../Combobox";
import { PlaceSearch, countryLabel } from "../PlaceSearch";
import { SortableTable } from "../SortableTable";
import { tr, perLang, tx } from "../../i18n";
import { isCLevel } from "../../engine/exec";
import { leaderPlace } from "../../engine/placement";
// Team → People list (sort and filter; click opens the card), Team calendar (holidays, requests, sick days, coverage)
// and the duties picker for a team.
import { useState } from "react";
import { dateOf, fmt$, shortDate, year, type GameState, type Person, type Team } from "../../engine";
import { CNAME, roleOf } from "../../engine/data/people";
import { staff, statusText, titleOf, workPlace, onVacation, staffRow } from "../../engine/people";
import { holidayLabel, holidayRule } from "../../engine/holidays";
import { manualProducts, orgOf } from "../../engine/orgs";
import { DUTIES } from "../../engine/work";
import { teamState } from "../../engine/teamPage";
import type { Duty } from "../../engine/types";
import { Av, CardModal, Pill } from "../kit";
import { TeamPicker } from "../TeamPicker";
import { ManagerWarning } from "../ManagerWarning";
import { isTeamManager, otherManagers } from "../../engine/teamPage";
import { Flag, openPerson } from "../face";
import { dispatch } from "../store";

const DEPTS: [string, string][] = perLang(() => [
  ["eng", tr("Engineering")],
  ["design", tr("Design")],
  ["qa", "QA"],
  ["ops", tr("Ops")],
  ["support", tr("Support")],
  ["marketing", tr("Marketing")],
  ["sales", tr("Sales")],
  ["finance", tr("Finance")],
  ["people", tr("People (HR)")],
]);
type Col = { k: string; l: string; v: (r: PRow) => number | string; r?: boolean; tip?: string };
type PRow = {
  p: Person;
  t?: Team;
  leader: string;
  dept: string;
  teamName: string;
  w: ReturnType<typeof workPlace>;
  whereL: string;
  med: number;
  pos: number;
  pf: number;
  rk: number;
  st: string;
  vac: number;
  allow: number;
  search: string;
  eligible: boolean;
  away: boolean;
};

/** Shared pagination for long Team lists so 300+ people don't build tens of thousands of DOM nodes. */
export function Pager({
  page,
  pages,
  from,
  to,
  total,
  onPage,
}: {
  page: number;
  pages: number;
  from: number;
  to: number;
  total: number;
  onPage: (p: number) => void;
}) {
  if (!total) return null;
  return (
    <div className="row between small" style={{ gap: 8, flexWrap: "wrap" }} data-pager="">
      <span className="dim">{tr("{{v0}}–{{v1}} of {{v2}}", { v0: from, v1: to, v2: total })}</span>
      {pages > 1 && (
        <div className="row" style={{ gap: 6 }}>
          <button type="button" className="btn sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
            {tr("Previous")}
          </button>
          <span className="mute">{tr("Page {{v0}} of {{v1}}", { v0: page, v1: pages })}</span>
          <button type="button" className="btn sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>
            {tr("Next")}
          </button>
        </div>
      )}
    </div>
  );
}

const LIST_PAGE = 50;

/* ---------------- People list ---------------- */
export function PeopleList({ s }: { s: GameState }) {
  const [q, setQ] = useState(""),
    [team, setTeam] = useState(""),
    [dept, setDept] = useState(""),
    [cc, setCc] = useState(""),
    [flt, setFlt] = useState("");
  const [sort, setSort] = useState<{ k: string; d: 1 | -1 }>({ k: "risk", d: -1 }),
    [sel, setSel] = useState<string[]>([]),
    [page, setPage] = useState(1),
    [move, setMove] = useState(""),
    [bulkPending, setBulkPending] = useState(""),
    [movePending, setMovePending] = useState("");
  // Precompute everything the columns, filters, sort and rows need once per render (300 people: big difference).
  const now = staff(s),
    teamByPerson = new Map<string, Team>();
  for (const t of s.teams) for (const id of t.members) if (!teamByPerson.has(id)) teamByPerson.set(id, t);
  const rows: PRow[] = s.people.map((p, i) => {
    const x = now[i],
      t = teamByPerson.get(p.id),
      leader = leaderPlace(s, p) ?? "",
      role = roleOf(p.role),
      w = workPlace(s, p),
      med = p.founder ? 0 : x.market,
      risk = x.risk;
    return {
      p,
      t,
      leader,
      dept: role.d,
      teamName: t ? teamLabel(t) : leader || "~",
      w,
      whereL: tx(w.l.replace(/^.*, /, "")),
      med,
      pos: p.founder ? -1 : x.pos,
      pf: x.pct ?? -1,
      rk: risk,
      st: statusText(s, p, x),
      vac: x.vacLeft,
      allow: x.vacAllow,
      search: `${tx(p.name)} ${titleOf(p)} ${Object.keys(p.tp).join(" ")}`.toLowerCase(),
      eligible: x.eligible,
      away: onVacation(s, p) || p.sick > 0,
    };
  });
  const cols: Col[] = [
    { k: "name", l: tr("Name"), v: (r) => r.p.name },
    { k: "level", l: tr("Title"), v: (r) => (r.p.founder ? 99 : r.p.level * 10 + (r.p.track === "mgr" ? 5 : 0)) },
    { k: "team", l: tr("Team"), v: (r) => r.teamName },
    { k: "where", l: tr("Works from"), v: (r) => r.whereL },
    { k: "salary", l: tr("Salary"), r: true, v: (r) => r.p.salary },
    {
      k: "pos",
      l: tr("Pay pos."),
      r: true,
      tip: tr("Percentile in the market range for their role, level and place"),
      v: (r) => r.pos,
    },
    {
      k: "perf",
      l: tr("Output"),
      r: true,
      tip: tr("Output percentile against peers in the same department"),
      v: (r) => r.pf,
    },
    { k: "morale", l: tr("Morale"), r: true, v: (r) => r.p.morale },
    { k: "fatigue", l: tr("Fatigue"), r: true, v: (r) => r.p.fatigue },
    { k: "risk", l: tr("Risk"), r: true, tip: tr("Chance they resign within 12 months"), v: (r) => r.rk },
    { k: "vac", l: tr("Holiday"), r: true, v: (r) => r.vac },
    { k: "hired", l: tr("Joined"), r: true, v: (r) => -(r.p.founder ? 1e9 : r.p.hired) },
  ];
  const ccs = [...new Set(rows.map((r) => r.w.cc))];
  const FLT: [string, string, (r: PRow) => boolean][] = [
    ["noteam", tr("No team"), (r) => !r.t && !r.leader],
    ["promo", tr("Wants promotion"), (r) => !r.p.founder && r.p.readySince != null && r.eligible],
    ["risk", tr("At risk"), (r) => r.rk > 0.2],
    ["under", tr("Underpaid"), (r) => !r.p.founder && r.pos < 0.25],
    ["tired", tr("Tired"), (r) => r.p.fatigue > 60],
    ["away", tr("Away"), (r) => r.away],
    ["hybrid", tr("Hybrid"), (r) => r.p.mode === "hybrid"],
    ["remote", tr("Remote"), (r) => r.p.mode === "remote"],
    ["leaving", tr("Leaving"), (r) => !!r.p.notice],
  ];
  const filterCounts = FLT.map(([k, l, f]) => ({ k, l, n: rows.filter(f).length }));
  const activeFilter = FLT.find((f) => f[0] === flt)?.[2];
  let list = rows.filter(
    (r) =>
      (!q || r.search.includes(q.toLowerCase())) &&
      (!team || (team === "-" ? !r.t && !r.leader : r.t?.id === team)) &&
      (!dept || r.dept === dept) &&
      (!cc || r.w.cc === cc) &&
      (!activeFilter || activeFilter(r)),
  );
  const col = cols.find((c) => c.k === sort.k)!;
  list = [...list].sort((a, b) => {
    const x = col.v(a),
      y = col.v(b);
    return (typeof x === "string" ? x.localeCompare(y as string) : x - (y as number)) * sort.d;
  });
  const resetPage = () => setPage(1);
  const pages = Math.max(1, Math.ceil(list.length / LIST_PAGE)),
    curPage = Math.min(page, pages),
    from = list.length ? (curPage - 1) * LIST_PAGE + 1 : 0,
    to = Math.min(curPage * LIST_PAGE, list.length),
    shown = list.slice(from ? from - 1 : 0, to);
  const pc = (v: number) => (v < 0 ? "—" : `P${Math.max(1, Math.min(99, Math.round(v * 100)))}`);
  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
        <input
          type="search"
          placeholder={tr("Search name, title or tech…")}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            resetPage();
          }}
          style={{ width: 230 }}
          aria-label={tr("Search people")}
        />
        <Combobox
          label={tr("Team")}
          value={team}
          onChange={(v) => {
            setTeam(v);
            resetPage();
          }}
          style={{ width: 200 }}
          options={[
            { value: "", label: tr("All teams"), group: tr("All teams") },
            ...s.teams.map((t) => ({
              value: t.id,
              label: teamLabel(t),
              hint: tr("{{n}} people", { n: t.members.length }),
              group: t.id === team ? tr("Current team") : tr("Other teams"),
              color: t.color,
            })),
            { value: "-", label: tr("No team"), group: tr("No team") },
          ]}
        />
        <Combobox
          label={tr("Department")}
          value={dept}
          onChange={(v) => {
            setDept(v);
            resetPage();
          }}
          style={{ width: 190 }}
          options={[
            { value: "", label: tr("All departments") },
            ...DEPTS.filter(([d]) => rows.some((r) => r.dept === d)).map(([d, l]) => ({ value: d, label: l })),
          ]}
        />
        <PlaceSearch
          allowed={ccs}
          pick={(v) => {
            setCc(v);
            resetPage();
          }}
        />
        <Combobox
          label={tr("Country")}
          value={cc}
          onChange={(v) => {
            setCc(v);
            resetPage();
          }}
          style={{ width: 200 }}
          options={[{ value: "", label: tr("All countries") }, ...ccs.map((c) => ({ value: c, label: countryLabel(c) }))]}
        />
        <div className="row" style={{ gap: 4 }}>
          {filterCounts.map(({ k, l, n }) =>
            n ? (
              <button
                key={k}
                className={"pill" + (flt === k ? " info" : "")}
                onClick={() => {
                  setFlt(flt === k ? "" : k);
                  resetPage();
                }}
              >
                {l} {n}
              </button>
            ) : null,
          )}
        </div>
        <span className="dim small" style={{ marginLeft: "auto" }}>
          {tr("{{v0}} of {{v1}}", { v0: list.length, v1: rows.length })}
        </span>
      </div>
      {sel.length > 0 && (
        <div className="row small" style={{ gap: 8, background: "var(--panel2)", borderRadius: 8, padding: "6px 10px" }}>
          <b>{tr("{{n}} selected", { n: sel.length })}</b>
          <Combobox
            label={tr("Move selected to team")}
            value=""
            onChange={(v) => {
              if (!v) return;
              const target = v === "-" ? "" : v,
                ids = sel.filter((id) => !isCLevel(s, s.people.find((x) => x.id === id)!)),
                managers = target
                  ? ids.filter((id) => {
                      const p = s.people.find((x) => x.id === id);
                      return p && isTeamManager(s, p);
                    })
                  : [];
              if (target && managers.length && otherManagers(s, target).some((m) => !ids.includes(m.id))) {
                setBulkPending(target);
                return;
              }
              setBulkPending("");
              for (const id of ids) dispatch({ t: "moveMember", person: id, team: target });
              setSel([]);
            }}
            style={{ width: 220 }}
            placeholder={tr("Move to team…")}
            options={[
              ...s.teams.map((t) => ({
                value: t.id,
                label: teamLabel(t),
                hint: tr("{{n}} people", { n: t.members.length }),
                group: tr("Other teams"),
                color: t.color,
              })),
              { value: "-", label: tr("No team"), group: tr("No team") },
            ]}
          />
          <button
            className="btn sm ghost"
            onClick={() => {
              setSel([]);
              setBulkPending("");
            }}
          >
            {tr("Clear")}
          </button>
          {bulkPending && (
            <ManagerWarning
              s={s}
              team={bulkPending}
              exclude={sel}
              onConfirm={() => {
                for (const id of sel)
                  if (!isCLevel(s, s.people.find((x) => x.id === id)!)) dispatch({ t: "moveMember", person: id, team: bulkPending });
                setSel([]);
                setBulkPending("");
              }}
              onCancel={() => setBulkPending("")}
            />
          )}
        </div>
      )}
      <Pager
        page={curPage}
        pages={pages}
        from={from}
        to={to}
        total={list.length}
        onPage={(p) => curPage !== p && (setPage(p), document.getElementById("main")?.scrollTo(0, 0))}
      />
      <div className="card pad0 scroll">
        <SortableTable className="table">
          <thead>
            <tr>
              <th style={{ width: 28 }}>
                <input
                  type="checkbox"
                  aria-label={tr("Select all on this page")}
                  checked={shown.length > 0 && shown.every((r) => sel.includes(r.p.id))}
                  onChange={(e) => {
                    const ids = shown.map((r) => r.p.id);
                    setSel((cur) => (e.target.checked ? [...new Set([...cur, ...ids])] : cur.filter((id) => !ids.includes(id))));
                  }}
                />
              </th>
              {cols.map((c) => (
                <th
                  key={c.k}
                  className={c.r ? "r" : ""}
                  title={tx(c.tip)}
                  style={{ cursor: "pointer", whiteSpace: "nowrap" }}
                  aria-sort={sort.k === c.k ? (sort.d > 0 ? "ascending" : "descending") : "none"}
                  onClick={() => {
                    setSort(sort.k === c.k ? { k: c.k, d: (sort.d * -1) as 1 | -1 } : { k: c.k, d: c.r || c.k === "level" ? -1 : 1 });
                    resetPage();
                  }}
                >
                  {tx(c.l)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => {
              const { p, t, leader, w, pos, pf, rk, st } = r;
              return (
                <tr
                  key={p.id}
                  style={{ cursor: "pointer" }}
                  onClick={() => openPerson(p.id)}
                  tabIndex={0}
                  onKeyDown={(e) => e.key === "Enter" && e.target === e.currentTarget && openPerson(p.id)}
                >
                  {/* biome-ignore lint/a11y/useKeyWithClickEvents: only stops a click on the checkbox from opening the person; the checkbox has its own keys */}
                  <td onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      aria-label={tr("Select {{name}}", { name: p.name })}
                      checked={sel.includes(p.id)}
                      onChange={(e) => setSel(e.target.checked ? [...sel, p.id] : sel.filter((x) => x !== p.id))}
                    />
                  </td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    <div className="row" style={{ gap: 8, flexWrap: "nowrap" }}>
                      <Av p={p} shirt={t?.color} />
                      <div>
                        <b>
                          <Flag cc={p.cc} /> {p.founder ? tr("You") : p.name}
                        </b>
                        <div className="dim tiny ell" style={{ maxWidth: 170 }}>
                          {st}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="small">
                    {p.founder ? tr("Founder") : titleOf(p)}
                    {p.notice ? (
                      <>
                        {" "}
                        <Pill k="bad">{tr("Leaving")}</Pill>
                      </>
                    ) : r.eligible && p.readySince != null ? (
                      <>
                        {" "}
                        <Pill k="acc">{tr("Promo")}</Pill>
                      </>
                    ) : null}
                  </td>
                  {/* biome-ignore lint/a11y/useKeyWithClickEvents: only stops a click on the controls in this cell from opening the person */}
                  <td className="small" onClick={(e) => e.stopPropagation()}>
                    {!t && leader && !p.founder ? (
                      <Pill k="info" title={tr("Leads from above the teams")}>
                        {leader}
                      </Pill>
                    ) : (
                      <button
                        type="button"
                        className="linkbtn"
                        aria-label={tr("Team of {{name}}: {{team}}. Change team", {
                          name: p.name,
                          team: t ? teamLabel(t) : tr("No team"),
                        })}
                        style={{
                          whiteSpace: "nowrap",
                          borderLeft: `3px solid ${t?.color ?? "var(--warn)"}`,
                          paddingLeft: 6,
                          color: t ? undefined : "var(--warn)",
                        }}
                        onClick={() => {
                          setMove(p.id);
                          setMovePending("");
                        }}
                      >
                        {t ? tx(t.name) : tr("No team")}
                      </button>
                    )}
                  </td>
                  <td className="small" style={{ whiteSpace: "nowrap" }}>
                    <Flag cc={w.cc} /> {r.whereL}
                  </td>
                  <td data-sort={p.salary} className="r num">
                    {fmt$(p.salary)}
                  </td>
                  <td className={"r num " + (pos < 0 ? "dim" : pos < 0.25 ? "bad" : pos < 0.45 ? "warn" : "")}>{pc(pos)}</td>
                  <td className={"r num " + (pf < 0 ? "dim" : pf > 0.75 ? "good" : pf < 0.25 ? "warn" : "")}>{pc(pf)}</td>
                  <td className={"r num " + (p.morale < 45 ? "bad" : p.morale < 65 ? "warn" : "good")}>{Math.round(p.morale)}</td>
                  <td className={"r num " + (p.fatigue > 70 ? "bad" : p.fatigue > 45 ? "warn" : "dim")}>{Math.round(p.fatigue)}</td>
                  <td className={"r num " + (rk > 0.2 ? "bad" : rk > 0.1 ? "warn" : "dim")}>
                    {p.founder ? "—" : `${Math.round(rk * 100)}%`}
                  </td>
                  <td className="r num">
                    {r.vac}
                    <span className="dim tiny">/{r.allow}</span>
                  </td>
                  <td
                    className="r num dim small"
                    style={{ whiteSpace: "nowrap" }}
                    title={p.founder ? "" : `${shortDate(s, p.hired)} ${year(s, p.hired)}`}
                  >
                    {p.founder ? "—" : year(s, p.hired)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </SortableTable>
        {!list.length && (
          <p className="mute small" style={{ padding: 12 }}>
            {tr("Nobody matches.")}
          </p>
        )}
      </div>
      <Pager
        page={curPage}
        pages={pages}
        from={from}
        to={to}
        total={list.length}
        onPage={(p) => curPage !== p && (setPage(p), document.getElementById("main")?.scrollTo(0, 0))}
      />
      {move &&
        (() => {
          const p = s.people.find((x) => x.id === move);
          if (!p) return null;
          const t = teamByPerson.get(p.id);
          return (
            <CardModal
              title={tr("Move {{name}} to a team", { name: p.name })}
              close={() => {
                setMove("");
                setMovePending("");
              }}
            >
              <div className="stack" style={{ gap: 10 }}>
                <TeamPicker
                  s={s}
                  label={tr("Team of {{name}}", { name: p.name })}
                  value={movePending || (t?.id ?? "")}
                  onChange={(v) => {
                    if (v && v !== (t?.id ?? "") && isTeamManager(s, p) && otherManagers(s, v, p.id).length) {
                      setMovePending(v);
                      return;
                    }
                    setMovePending("");
                    dispatch({ t: "moveMember", person: p.id, team: v });
                    setMove("");
                  }}
                />
                {movePending && (
                  <ManagerWarning
                    s={s}
                    team={movePending}
                    person={p.id}
                    onConfirm={() => {
                      dispatch({ t: "moveMember", person: p.id, team: movePending });
                      setMove("");
                      setMovePending("");
                    }}
                    onCancel={() => setMovePending("")}
                  />
                )}
                <span className="small mute">{tr("Moving someone between teams doesn't change their pay or role.")}</span>
              </div>
            </CardModal>
          );
        })()}
    </div>
  );
}

/* ---------------- Team calendar ---------------- */
export function TeamCalendar({ s }: { s: GameState }) {
  const [team, setTeam] = useState(""),
    [off, setOff] = useState(0),
    [page, setPage] = useState(1);
  const WEEKS = 9,
    start = s.day - ((dateOf(s).getDay() + 6) % 7) + off * 7 - 7,
    days = Array.from({ length: WEEKS * 7 }, (_, i) => start + i);
  const dow = (d: number) => dateOf(s, d).getDay(),
    wk = (d: number) => dow(d) === 0 || dow(d) === 6;
  const ppl = s.people.filter((p) => !team || s.teams.find((t) => t.id === team)?.members.includes(p.id));
  const pages = Math.max(1, Math.ceil(ppl.length / LIST_PAGE)),
    curPage = Math.min(page, pages),
    from = ppl.length ? (curPage - 1) * LIST_PAGE + 1 : 0,
    to = Math.min(curPage * LIST_PAGE, ppl.length),
    shown = ppl.slice(from ? from - 1 : 0, to);
  const goPage = (p: number) => {
    if (curPage === p) return;
    setPage(p);
    document.getElementById("main")?.scrollTo(0, 0);
  };
  type St = "" | "vac" | "req" | "sick" | "gone" | "pub";
  const state = (p: Person, d: number): St => {
    if (p.notice && d >= p.notice) return "gone";
    if (p.vac && d >= p.vac.from && d <= p.vac.to) return "vac";
    if (p.vacReq && d >= p.vacReq.from && d <= (staffRow(s, p.id).reqTo ?? 0)) return "req";
    if (p.sick > 0 && d >= s.day && d < s.day + p.sick) return "sick";
    if (!wk(d) && holidayRule(s, workPlace(s, p).cc, d)) return "pub";
    return "";
  };
  const C: Record<St, string> = {
    "": "transparent",
    vac: "var(--info)",
    req: "var(--warn)",
    sick: "var(--bad)",
    gone: "var(--line)",
    pub: "var(--violet)",
  };
  const away = (d: number) => ppl.filter((p) => ["vac", "sick", "gone", "pub"].includes(state(p, d))).length;
  const peak = days.filter((d) => !wk(d) && d >= s.day).reduce((m, d) => Math.max(m, away(d)), 0);
  const left = ppl.filter((p) => !p.founder).reduce((a, p) => a + staffRow(s, p.id).vacLeft, 0),
    month = dateOf(s).getMonth();
  const unbooked = ppl.filter((p) => !p.founder && staffRow(s, p.id).vacLeft > 10 && month >= 8);
  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="grid g4">
        <div className="card">
          <div className="lbl">{tr("Away today")}</div>
          <b className="big num">{away(s.day)}</b>
          <div className="dim tiny">
            {tr("of {{length}} people{{v1}}", {
              length: ppl.length,
              v1: ppl.filter((p) => onVacation(s, p)).length
                ? ` · ${ppl
                    .filter((p) => onVacation(s, p))
                    .map((p) => p.name.split(" ")[0])
                    .join(", ")}`
                : "",
            })}
          </div>
        </div>
        <div className="card">
          <div className="lbl">{tr("Most away at once (next weeks)")}</div>
          <b className={"big num " + (peak / Math.max(1, ppl.length) > 0.4 ? "warn" : "")}>{peak}</b>
          <div className="dim tiny">
            {peak / Math.max(1, ppl.length) > 0.4 ? tr("under 60% of the team present: deadlines slip") : tr("coverage is fine")}
          </div>
        </div>
        <div className="card">
          <div className="lbl">{tr("Requests waiting")}</div>
          <b className={"big num " + (ppl.some((p) => p.vacReq) ? "warn" : "")}>{ppl.filter((p) => p.vacReq).length}</b>
          <div className="dim tiny">{tr("answer below, in the inbox, or delegate to leads")}</div>
        </div>
        <div className="card">
          <div className="lbl">{tr("Holiday days left this year")}</div>
          <b className="big num">{left}</b>
          <div className="dim tiny">
            {unbooked.length
              ? tr("{{v0}} still {{v1}} 10+ days: unused days hurt morale in January", {
                  v0: unbooked
                    .map((p) => p.name.split(" ")[0])
                    .slice(0, 4)
                    .join(", "),
                  v1: unbooked.length === 1 ? "has" : "have",
                })
              : tr("across the team")}
          </div>
        </div>
      </div>
      <div className="card stack" style={{ gap: 8 }}>
        <div className="row between" style={{ flexWrap: "wrap", gap: 8 }}>
          <h3>{tr("Team calendar")}</h3>
          <div className="row" style={{ gap: 6 }}>
            <Combobox
              label={tr("Team")}
              value={team}
              onChange={(v) => {
                setTeam(v);
                setPage(1);
              }}
              style={{ width: 200 }}
              options={[
                { value: "", label: tr("Everyone") },
                ...s.teams.map((t) => ({
                  value: t.id,
                  label: teamLabel(t),
                  hint: tr("{{n}} people", { n: t.members.length }),
                  group: t.id === team ? tr("Current team") : tr("Other teams"),
                  color: t.color,
                })),
              ]}
            />
            <div className="seg">
              <button onClick={() => setOff(off - 4)} aria-label={tr("Earlier")}>
                ←
              </button>
              <button aria-pressed={off === 0} onClick={() => setOff(0)}>
                {tr("Today")}
              </button>
              <button onClick={() => setOff(off + 4)} aria-label={tr("Later")}>
                →
              </button>
            </div>
          </div>
        </div>
        <Pager page={curPage} pages={pages} from={from} to={to} total={ppl.length} onPage={goPage} />
        <div className="scroll">
          <div
            style={{
              display: "grid",
              gridTemplateColumns: `180px repeat(${days.length}, minmax(11px, 1fr)) 150px`,
              gap: 1,
              alignItems: "center",
              fontSize: 11,
              minWidth: 900,
            }}
          >
            <span />
            {days.map((d) => {
              const dt = dateOf(s, d);
              return (
                <span
                  key={d}
                  className="dim"
                  style={{ textAlign: "center", fontWeight: d === s.day ? 800 : 400, color: d === s.day ? "var(--acc)" : undefined }}
                >
                  {dt.getDate() === 1 || d === days[0] ? shortDate(s, d).split(" ")[0] : dow(d) === 1 ? dt.getDate() : ""}
                </span>
              );
            })}
            <span className="dim r" style={{ textAlign: "right" }}>
              {tr("days left")}
            </span>
            {shown.map((p) => (
              <PRow key={p.id} s={s} p={p} days={days} state={state} wk={wk} C={C} />
            ))}
            <span className="dim">{tr("Away")}</span>
            {days.map((d) => {
              const n = away(d),
                f = n / Math.max(1, ppl.length);
              return (
                <span
                  key={d}
                  title={tr("{{v0}}: {{n}} away", { v0: shortDate(s, d), n })}
                  style={{
                    height: 14,
                    borderRadius: 2,
                    background: wk(d)
                      ? "transparent"
                      : f > 0.4
                        ? "var(--bad)"
                        : f > 0.2
                          ? "var(--warn)"
                          : n
                            ? "var(--info)"
                            : "var(--panel2)",
                    opacity: wk(d) ? 0 : 0.3 + f,
                  }}
                />
              );
            })}
            <span />
          </div>
        </div>
        <Requests s={s} ppl={ppl} away={away} />
        <Closure s={s} />
        <div className="row small" style={{ gap: 14 }}>
          {(
            [
              ["vac", tr("Holiday")],
              ["pub", tr("Public holiday where they work")],
              ["req", tr("Requested")],
              ["sick", tr("Sick")],
              ["gone", tr("After they leave")],
            ] as const
          ).map(([k, l]) => (
            <span key={k} className="row" style={{ gap: 5 }}>
              <i style={{ width: 12, height: 12, borderRadius: 3, background: C[k], display: "inline-block" }} />
              {l}
            </span>
          ))}
          <Hints
            className="dim"
            items={[
              tr("Weekends are grey"),
              tr("Today is orange"),
              tr("Holiday allowance follows the law where each person works (Engine → Holidays)"),
            ]}
          />
        </div>
      </div>
    </div>
  );
}
function PRow({
  s,
  p,
  days,
  state,
  wk,
  C,
}: {
  s: GameState;
  p: Person;
  days: number[];
  state: (p: Person, d: number) => string;
  wk: (d: number) => boolean;
  C: Record<string, string>;
}) {
  const al = staffRow(s, p.id).vacAllow,
    used = p.vacUsed ?? 0,
    booked = (p.vac?.days ?? 0) + (p.vacReq?.days ?? 0),
    left = staffRow(s, p.id).vacLeft;
  return (
    <>
      <button className="linkbtn row" style={{ gap: 6, flexWrap: "nowrap", minWidth: 0 }} onClick={() => openPerson(p.id)}>
        <Av p={p} plain />
        <span className="ell small">{p.founder ? tr("You") : p.name}</span>
      </button>
      {days.map((d) => {
        const st = state(p, d);
        return (
          <span
            key={d}
            title={`${shortDate(s, d)}${st ? `: ${{ vac: tr("on holiday"), req: tr("requested"), sick: tr("sick"), gone: tr("gone"), pub: `${tx(holidayLabel(workPlace(s, p).cc, holidayRule(s, workPlace(s, p).cc, d) ?? ""))} (${tx(CNAME[workPlace(s, p).cc] ?? "")})` }[st]}` : ""}`}
            style={{
              height: 18,
              borderRadius: 2,
              background: st ? C[st] : wk(d) ? "var(--panel2)" : "rgba(255,255,255,.03)",
              opacity: st === "req" ? 0.75 : 1,
              outline: d === s.day ? "1px solid var(--acc)" : undefined,
            }}
          />
        );
      })}
      <div className="row" style={{ gap: 6, flexWrap: "nowrap", justifyContent: "flex-end" }}>
        <div
          style={{ width: 60, height: 6, background: "var(--line)", borderRadius: 3, display: "flex", overflow: "hidden" }}
          title={tr("{{used}} used, {{booked}} booked or requested, {{left}} left of {{al}}", { used, booked, left, al })}
        >
          <i style={{ width: `${(used / al) * 100}%`, background: "var(--mute)" }} />
          <i style={{ width: `${(booked / al) * 100}%`, background: "var(--info)" }} />
        </div>
        <b className={"num small " + (left > 10 && dateOf(s).getMonth() >= 8 ? "warn" : "")}>{left}</b>
        <span className="dim tiny">/{al}</span>
      </div>
    </>
  );
}

/* ---------------- Team duties ---------------- */
export function DutyPicker({ s, t }: { s: GameState; t: Team }) {
  const cur = t.duties ?? [];
  const set = (d: Duty[], scope?: "all" | "chosen") => dispatch({ t: "teamDuties", team: t.id, duties: d, scope });
  const org = orgOf(s, t);
  const funcOnly =
    cur.length > 0 &&
    !cur.includes("build") &&
    !cur.includes("clients") &&
    cur.some((d) => d === "support" || d === "growth" || d === "ops");
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="row between small">
        <span className="lbl" style={{ margin: 0 }}>
          {tr("Responsible for")}
        </span>
        <span className="dim tiny">{cur.length ? tr("pick any mix") : tr("everything (a general squad)")}</span>
      </div>
      <div className="row" style={{ gap: 4, flexWrap: "wrap" }}>
        <button
          className={"pill" + (!cur.length ? " info" : "")}
          onClick={() => set([])}
          title={tr("Each person does what their role allows on the team's products")}
        >
          {tr("Everything")}
        </button>
        {DUTIES.map((d) => {
          const on = cur.includes(d.id);
          return (
            <button
              key={d.id}
              className={"pill" + (on ? " info" : "")}
              title={tx(d.tip)}
              aria-pressed={on}
              onClick={() => set(on ? cur.filter((x) => x !== d.id) : [...cur, d.id])}
            >
              {on ? "✓ " : ""}
              {tx(d.l)}
            </button>
          );
        })}
      </div>
      {(t.mobileOnly || !cur.length || cur.includes("build") || cur.includes("clients")) && (
        <>
          <label className="row small" style={{ gap: 6 }}>
            <input
              type="checkbox"
              data-mobile-only=""
              checked={!!t.mobileOnly}
              onChange={(e) => dispatch({ t: "teamMobileOnly", team: t.id, on: e.target.checked })}
            />
            {tr("Mobile tasks only")}
          </label>
          <span className="mute tiny">
            {tr(
              "Mobile developers always work on mobile tasks only. Enable this for the whole team to limit delivery to mobile apps and phone client migrations. Other work, including QA, needs another team.",
            )}
          </span>
        </>
      )}
      {funcOnly &&
        (org ? (
          <span className="small dim">
            {manualProducts(org)
              ? tr(
                  "{{org}} lets this team choose its products in its team card. To cover every live product, remove the team from the organization in Team → Organization, then enable automatic coverage here.",
                  { org: tx(org.name) },
                )
              : tr(
                  "{{org}} assigns products to this team. To cover every live product, remove the team from the organization in Team → Organization, then enable automatic coverage here.",
                  { org: tx(org.name) },
                )}
          </span>
        ) : (
          <label className="row small" style={{ gap: 6 }}>
            <input type="checkbox" checked={teamState(s, t.id).all} onChange={(e) => set(cur, e.target.checked ? "all" : "chosen")} />
            {tr("Covers every live product (new launches join automatically)")}
          </label>
        ))}
      {cur.length > 0 && <span className="dim tiny">{explain(s, t)}</span>}
    </div>
  );
}
function explain(s: GameState, t: Team) {
  const ms = t.members.map((id) => s.people.find((p) => p.id === id)).filter(Boolean) as Person[],
    cur = t.duties ?? [];
  const map: Record<string, Duty> = {
    eng: "build",
    design: "build",
    qa: "build",
    founder: "build",
    product: "product",
    support: "support",
    marketing: "growth",
    sales: "growth",
    ops: "ops",
  };
  const off = ms.filter((p) => {
    const d = map[roleOf(p.role).d];
    return d && !cur.includes(d) && !(d === "build" && cur.includes("clients"));
  });
  const duties = cur.map((d) => tr(DUTIES.find((x) => x.id === d)!.l).toLowerCase()).join(", ");
  return off.length
    ? tr(
        "On products, members only do {{duties}}; other teams' gaps stop counting this one. {{names}} can't do any of it, so they keep doing their own job.",
        { duties, names: off.map((p) => p.name.split(" ")[0]).join(", ") },
      )
    : tr("On products, members only do {{duties}}; other teams' gaps stop counting this one.", { duties });
}

function Requests({ s, ppl, away }: { s: GameState; ppl: Person[]; away: (d: number) => number }) {
  const req = ppl.filter((p) => p.vacReq).sort((a, b) => a.vacReq!.from - b.vacReq!.from);
  if (!req.length) return null;
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="lbl">{tr("Waiting for your answer")}</div>
      {req.map((p) => {
        const q = p.vacReq!,
          to = staffRow(s, p.id).reqTo ?? q.from,
          peak = Math.max(...Array.from({ length: to - q.from + 1 }, (_, i) => away(q.from + i))),
          t = s.teams.find((x) => x.members.includes(p.id));
        const clash = t
          ? t.members.filter((id) => {
              const x = s.people.find((y) => y.id === id);
              return x && x !== p && x.vac && x.vac.from <= to && x.vac.to >= q.from;
            }).length
          : 0;
        return (
          <div
            key={p.id}
            className="row between small"
            style={{ gap: 8, background: "var(--panel2)", borderRadius: 8, padding: "6px 10px" }}
          >
            <span className="row" style={{ gap: 8 }}>
              <Av p={p} />
              <b>{tx(p.name)}</b> {tr("{{days}} days · {{v1}} – {{v2}}", { days: q.days, v1: shortDate(s, q.from), v2: shortDate(s, to) })}{" "}
              <span className="dim">
                {tr("· starts in {{v0}}d · {{v1}} left before this", { v0: q.from - s.day, v1: staffRow(s, p.id).vacLeft + q.days })}
              </span>
              {clash ? (
                <Pill k="warn">{tr("{{clash}} of {{name}} away then", { clash, name: t!.name })}</Pill>
              ) : peak ? (
                <span className="dim">{tr("· {{peak}} others away", { peak })}</span>
              ) : null}
            </span>
            <span className="row" style={{ gap: 4 }}>
              <button className="btn sm primary" onClick={() => dispatch({ t: "vacation", id: p.id, choice: "ok" })}>
                {tr("Approve")}
              </button>
              <button className="btn sm" onClick={() => dispatch({ t: "vacation", id: p.id, choice: "move" })} title={tr("Morale −2")}>
                {tr("Two weeks later")}
              </button>
              <button className="btn sm ghost" onClick={() => dispatch({ t: "vacation", id: p.id, choice: "no" })} title={tr("Morale −6")}>
                {tr("Refuse")}
              </button>
            </span>
          </div>
        );
      })}
      <span className="dim tiny">
        {tr("Unanswered requests lapse on their start date (morale −3). Leads can answer for you: Teams → Delegate.")}
      </span>
    </div>
  );
}
function Closure({ s }: { s: GameState }) {
  const [open, setOpen] = useState(false),
    [wk, setWk] = useState(4),
    [days, setDays] = useState(5);
  const mon = s.day + ((8 - dateOf(s).getDay()) % 7 || 7);
  const opts = Array.from({ length: 40 }, (_, i) => mon + i * 7);
  if (!open)
    return (
      <div className="row">
        <button className="btn sm" onClick={() => setOpen(true)} title={tr("Everyone takes the same days off from their allowance")}>
          {tr("Plan a company closure…")}
        </button>
        <span className="dim tiny" style={{ marginLeft: 8 }}>
          {tr("Like August or Christmas week in Spain, Italy and France")}
        </span>
      </div>
    );
  const from = opts[Math.min(wk, opts.length - 1)];
  return (
    <div className="row small" style={{ gap: 8, background: "var(--panel2)", borderRadius: 8, padding: "8px 10px", flexWrap: "wrap" }}>
      <b>{tr("Company closure")}</b>
      <select aria-label={tr("Starting week")} value={wk} onChange={(e) => setWk(+e.target.value)} style={{ width: "auto" }}>
        {opts.map((d, i) => (
          <option key={d} value={i}>
            {tr("from Mon {{v0}} {{v1}}", { v0: shortDate(s, d), v1: year(s, d) })}
          </option>
        ))}
      </select>
      <div className="seg">
        {[3, 5, 10, 15].map((n) => (
          <button key={n} aria-pressed={days === n} onClick={() => setDays(n)}>
            {n === 5 ? tr("1 week") : n === 10 ? tr("2 weeks") : n === 15 ? tr("3 weeks") : `${n} days`}
          </button>
        ))}
      </div>
      <span className="dim">
        {tr("{{v0}} · client deadlines keep running", {
          v0: s.people.filter((p) => !p.founder && staffRow(s, p.id).vacLeft < days).length
            ? tr("{{length}} people have fewer days left", {
                length: s.people.filter((p) => !p.founder && staffRow(s, p.id).vacLeft < days).length,
              })
            : tr("everyone has the days"),
        })}
      </span>
      <button
        className="btn sm primary"
        onClick={() => {
          dispatch({ t: "closure", from, days });
          setOpen(false);
        }}
      >
        {tr("Close the company")}
      </button>
      <button className="btn sm ghost" onClick={() => setOpen(false)}>
        {tr("Cancel")}
      </button>
    </div>
  );
}

/** Teams tab: everyone without a team, with a notification and a link to see and assign them. */
export function Unassigned({ s }: { s: GameState }) {
  const [open, setOpen] = useState(false),
    [pending, setPending] = useState<{ person: string; team: string } | null>(null);
  const free = s.people.filter((p) => !leaderPlace(s, p) && !s.teams.some((t) => t.members.includes(p.id)));
  if (!free.length) return null;
  return (
    <section className="card stack" style={{ gap: 8, borderColor: "var(--warn)" }} data-unassigned={free.length}>
      <div className="row between" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <b className="warn">
            {free.length === 1 ? tr("1 employee is with no team") : tr("{{n}} employees are with no team", { n: free.length })}
          </b>
          <button type="button" className="alink" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
            {open ? tr("Hide the list") : tr("See them and assign a team")}
          </button>
        </div>
        <span className="small mute">{tr("They sit idle until they have a team.")}</span>
      </div>
      {open && (
        <div className="stack" style={{ gap: 6 }} data-unassigned-list="">
          {free.map((p) => (
            <div key={p.id} className="stack" style={{ gap: 4 }}>
              <div
                className="row between"
                style={{ gap: 8, flexWrap: "wrap", background: "var(--panel2)", borderRadius: 8, padding: "4px 8px" }}
              >
                <button type="button" className="linkbtn row" style={{ gap: 6, minWidth: 0 }} onClick={() => openPerson(p.id)}>
                  <Av p={p} plain />
                  <span>
                    <b>{p.founder ? tr("You") : p.name}</b> <span className="mute small">{p.founder ? tr("Founder") : titleOf(p)}</span>
                  </span>
                </button>
                <select
                  aria-label={tr("Team for {{name}}", { name: p.name })}
                  value={pending?.person === p.id ? pending.team : ""}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (!v) return;
                    if (isTeamManager(s, p) && otherManagers(s, v, p.id).length) {
                      setPending({ person: p.id, team: v });
                      return;
                    }
                    setPending(null);
                    dispatch({ t: "moveMember", person: p.id, team: v });
                  }}
                  style={{ width: "auto", padding: "2px 6px", minHeight: 0 }}
                >
                  <option value="">{tr("Add to…")}</option>
                  {s.teams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {teamLabel(t)}
                    </option>
                  ))}
                </select>
              </div>
              {pending?.person === p.id && (
                <ManagerWarning
                  s={s}
                  team={pending.team}
                  person={p.id}
                  onConfirm={() => {
                    dispatch({ t: "moveMember", person: p.id, team: pending.team });
                    setPending(null);
                  }}
                  onCancel={() => setPending(null)}
                />
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
/** On a team card: add anyone from another team or from nowhere. */
export function AddMember({ s, t }: { s: GameState; t: Team }) {
  const [pending, setPending] = useState("");
  const others = s.people.filter((p) => !t.members.includes(p.id) && !isCLevel(s, p));
  if (!others.length) return null;
  const teamName = (p: Person) => {
    const t = s.teams.find((x) => x.members.includes(p.id));
    return t && teamLabel(t);
  };
  const opts: ComboOption[] = others
    .sort((a, b) => (teamName(a) ? 1 : 0) - (teamName(b) ? 1 : 0))
    .map((p) => ({
      value: p.id,
      label: p.founder ? tr("You") : p.name,
      hint: `${p.founder ? tr("Founder") : titleOf(p)} · ${teamName(p) ? tr("from {{team}}", { team: teamName(p)! }) : tr("no team")}`,
      group: teamName(p) ? teamName(p)! : tr("No team"),
      color: s.teams.find((x) => x.members.includes(p.id))?.color,
    }));
  return (
    <div className="stack" style={{ gap: 6 }}>
      <Combobox
        label={tr("Add someone to {{name}}", { name: teamLabel(t) })}
        value=""
        onChange={(v) => {
          if (!v) return;
          const p = s.people.find((x) => x.id === v);
          if (p && isTeamManager(s, p) && otherManagers(s, t.id, p.id).length) {
            setPending(v);
            return;
          }
          setPending("");
          dispatch({ t: "moveMember", person: v, team: t.id });
        }}
        placeholder={tr("+ Add person to {{name}}…", { name: teamLabel(t) })}
        options={opts}
        stacked
      />
      {pending && (
        <ManagerWarning
          s={s}
          team={t.id}
          person={pending}
          onConfirm={() => {
            dispatch({ t: "moveMember", person: pending, team: t.id });
            setPending("");
          }}
          onCancel={() => setPending("")}
        />
      )}
    </div>
  );
}
