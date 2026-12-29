import { SortableTable } from "../SortableTable";
import { tr, tx } from "../../i18n";
import { useState } from "react";
import { fmt$, year, shortDate, type GameState } from "../../engine";
import {
  actualOf,
  budgetLines,
  budgetMethod,
  budgetNow,
  budgetTotal,
  equipmentPlan,
  lineLabel,
  proposeBudget,
  teamPayroll,
  financeLead,
} from "../../engine/budget";
import type { MonthClose } from "../../engine/types";
import { roleOf } from "../../engine/data/people";
import { marketRole, payWhere } from "../../engine/wages";
import { employerSS } from "../../engine/ledger";
import { deptCap, hrCov, hrRetention, recruitCov } from "../../engine/hr";
import { financeTier } from "../../engine/forecast";
import { Bar, Chart, Kpi } from "../kit";
import { dispatch } from "../store";

/** [M93] Budget vs actual per line: last closed month, this month's pace, and the year so far. */
export function BudgetView({ s }: { s: GameState }) {
  const b = budgetNow(s),
    fin = deptCap(s, "finance"),
    prop = proposeBudget(s),
    y = year(s);
  const [edit, setEdit] = useState<Record<string, string>>({});
  if (!fin.cap)
    return (
      <div className="locked">
        <b>{tr("Budgets need an accountant.")}</b>{" "}
        {tr(
          "They draft a monthly budget for each team and cost line from your run rate, then flag anything more than 10% over after each month closes. A CFO also books the hires you're recruiting. Team leads with delegated hiring stay inside their team's salary budget.",
        )}
      </div>
    );
  const months = s.monthly.filter((m) => m.label.endsWith(" " + y)),
    last = s.monthly[s.monthly.length - 1];
  const lastA = last ? actualOf(s, last.books) : {},
    nowA = actualOf(s, s.books),
    days = Math.max(1, s.books.days);
  const ytd: Record<string, number> = {};
  for (const m of months) for (const [k, v] of Object.entries(actualOf(s, m.books))) ytd[k] = (ytd[k] ?? 0) + v;
  const keys = [...new Set([...budgetLines(s), ...Object.keys(b?.lines ?? {})])];
  const lines = b?.lines ?? prop?.lines ?? {},
    tot = budgetTotal({ lines });
  const lastTot = keys.reduce((a, k) => a + (lastA[k] ?? 0), 0),
    ytdTot = keys.reduce((a, k) => a + (ytd[k] ?? 0), 0),
    ytdBud = tot * months.length;
  // what's left: a team line is a monthly payroll ceiling, so its room is what new hires could cost; other lines are spent month by month
  const left = (k: string) => {
    const bud = lines[k] ?? 0;
    if (k.startsWith("team:")) {
      const t = s.teams.find((x) => "team:" + x.id === k),
        free = bud - teamPayroll(s, k.slice(5));
      const ms = s.people.filter((p) => t?.members.includes(p.id) && !p.founder),
        roles = ms.map((p) => p.role),
        role = roles.sort((a, c) => roles.filter((r) => r === c).length - roles.filter((r) => r === a).length)[0] ?? "fullstack";
      // a Regular where this team works (its first member's office or country), with that country's employer social security
      const ref = ms[0] ?? s.people.find((p) => p.founder),
        hire = marketRole(s, ref ? payWhere(s, ref) : { cc: "ES" }, role, 1) * (1 + (ref && !ref.founder ? employerSS(s, ref) : 0.3));
      return {
        v: free,
        sub:
          free >= hire
            ? tr("room for ~{{v0}} Regular {{v1}}{{v2}} (~{{v3}}/mo each)", {
                v0: Math.floor(free / hire),
                v1: roleOf(role).l.toLowerCase(),
                v2: Math.floor(free / hire) > 1 ? "s" : "",
                v3: fmt$(hire),
              })
            : free >= 0
              ? tr("full: no room for a hire")
              : tr("over: payroll above budget"),
        unit: "/mo",
      };
    }
    const spentNow = nowA[k] ?? 0,
      yearLeft = bud * 12 - (ytd[k] ?? 0) - spentNow;
    return { v: bud - spentNow, sub: tr("{{v0}} left for {{y}}", { v0: fmt$(yearLeft), y }), unit: tr(" this month") };
  };
  const teamFree = keys.filter((k) => k.startsWith("team:")).reduce((a, k) => a + Math.max(0, left(k).v), 0);
  const yearLeftAll = b ? tot * 12 - ytdTot - keys.reduce((a, k) => a + (nowA[k] ?? 0), 0) : 0;
  const save = (k: string) => {
    const v = +(edit[k] ?? "");
    if (b && Number.isFinite(v) && v >= 0) dispatch({ t: "budgetLine", k, v });
    setEdit((e) => {
      const n = { ...e };
      delete n[k];
      return n;
    });
  };
  return (
    <div className="stack" style={{ gap: 14 }}>
      {(() => {
        const fl = financeLead(s);
        return (
          <div className="card row between" style={{ gap: 10, flexWrap: "wrap" }}>
            <div>
              <b>{fl ? tr("Let {{name}} run the budget", { name: fl.name }) : tr("Delegate the budget")}</b>
              <div className="mute small">
                {fl
                  ? tr(
                      "{{v0}} drafts and adopts each year's budget in January, and after every month closes revises lines: team salaries to payroll + open posts, lines running over to last month +5%, and releases lines under 60% spent for three months. Raises only while 12 months of runway remain. Every change is logged below.",
                      { v0: fl.name.split(" ")[0] },
                    )
                  : tr("Hire an accountant: they can draft, adopt and revise the budget for you.")}
              </div>
            </div>
            <label className="row small" style={{ gap: 6 }}>
              <input
                type="checkbox"
                disabled={!fl}
                checked={!!s.delegate.budget}
                onChange={(e) => dispatch({ t: "delegate", key: "budget", v: e.target.checked })}
              />{" "}
              {tr("Delegated")}
            </label>
          </div>
        );
      })()}
      <div className="kpis">
        <Kpi
          l={b ? `${y} budget` : tr("{{who}}'s draft for {{y}}", { who: fin.who, y })}
          v={`${fmt$(tot)}/mo`}
          sub={b ? tr("set {{v0}}", { v0: b.by ? `with ${b.by}` : "by you" }) : tr("not adopted yet")}
        />
        <Kpi
          l={last ? tr("Spent in {{label}}", { label: last.label }) : tr("Last month")}
          v={last ? fmt$(lastTot) : "—"}
          sub={
            last && b
              ? tr("{{v0}}{{v1}}% vs budget", { v0: lastTot > tot ? "+" : "", v1: Math.round((lastTot / Math.max(1, tot) - 1) * 100) })
              : ""
          }
          c={last && b ? (lastTot > tot * 1.05 ? "var(--bad)" : "var(--good)") : undefined}
        />
        {b && (
          <Kpi
            l={tr("Left to spend")}
            v={fmt$(yearLeftAll)}
            sub={tr("in {{y}} · {{v1}}/mo free in team salaries for hiring", { y, v1: fmt$(teamFree) })}
            c={yearLeftAll < 0 ? "var(--bad)" : "var(--good)"}
          />
        )}
        <Kpi
          l={tr("{{y}} so far", { y })}
          v={months.length ? fmt$(ytdTot) : "—"}
          sub={
            b && months.length
              ? tr("budget {{v0}} · {{v1}} by {{v2}}", {
                  v0: fmt$(ytdBud),
                  v1: ytdTot > ytdBud ? "over" : "under",
                  v2: fmt$(Math.abs(ytdTot - ytdBud)),
                })
              : tr("{{length}} months closed", { length: months.length })
          }
          c={b && months.length ? (ytdTot > ytdBud ? "var(--bad)" : "var(--good)") : undefined}
        />
      </div>
      {!b && prop && (
        <div className="alert tip">
          <div>
            <b>{tr("{{who}} drafted a {{y}} budget", { who: fin.who, y })}</b>
            <p>
              {tr("Payroll, rent and hosting as they are today; the rest by {{method}}. Taxes and your own living costs aren't budgeted.", {
                method: prop.method,
              })}
            </p>
          </div>
          <button className="btn primary" onClick={() => dispatch({ t: "setBudget", lines: prop.lines, by: prop.who })}>
            {tr("Adopt it")}
          </button>
        </div>
      )}
      <div className="card pad0 scroll">
        <SortableTable className="table">
          <thead>
            <tr>
              <th>{tr("Line")}</th>
              <th className="r">{tr("Budget / month")}</th>
              <th className="r">{last ? last.label : tr("Last month")}</th>
              <th style={{ width: 140 }}>{tr("This month's pace")}</th>
              <th className="r">{tr("Year so far")}</th>
              <th className="r">{tr("vs budget")}</th>
              <th
                className="r"
                title={tr(
                  "Team salaries: the monthly payroll room left for new hires or raises. Other lines: what's left this month, and for the rest of the year.",
                )}
              >
                {tr("Left")}
              </th>
            </tr>
          </thead>
          <tbody>
            {keys
              .filter((k) => (lines[k] ?? 0) > 0 || (lastA[k] ?? 0) > 0 || (nowA[k] ?? 0) > 0)
              .map((k) => {
                const bud = lines[k] ?? 0,
                  la = lastA[k] ?? 0,
                  pace = ((nowA[k] ?? 0) / days) * 30.4,
                  yt = ytd[k] ?? 0,
                  yb = bud * months.length,
                  v = yb ? yt / yb - 1 : 0;
                return (
                  <tr key={k}>
                    <td>
                      <b>{lineLabel(s, k)}</b>
                    </td>
                    <td data-sort={bud} className="r">
                      {b ? (
                        <input
                          type="number"
                          step={50}
                          style={{ width: 100, textAlign: "right" }}
                          aria-label={tr("Budget for {{v0}}", { v0: lineLabel(s, k) })}
                          value={edit[k] ?? String(bud)}
                          onChange={(e) => setEdit({ ...edit, [k]: e.target.value })}
                          onBlur={() => save(k)}
                          onKeyDown={(e) => e.key === "Enter" && save(k)}
                        />
                      ) : (
                        <span className="num dim">{fmt$(bud)}</span>
                      )}
                    </td>
                    <td data-sort={la} className={"r num " + (b && la > bud * 1.1 && la - bud > 300 ? "bad" : "")}>
                      {fmt$(la)}
                    </td>
                    <td data-sort={pace}>
                      <Bar
                        v={bud ? (pace / bud) * 66 : pace ? 100 : 0}
                        c={bud && pace > bud * 1.1 ? "var(--bad)" : "var(--good)"}
                        title={tr("{{v0}} a month at this pace{{v1}}", {
                          v0: fmt$(pace),
                          v1: bud ? tr(" ({{v0}}% of budget)", { v0: Math.round((pace / bud) * 100) }) : "",
                        })}
                      />
                    </td>
                    <td className="r num">{months.length ? fmt$(yt) : "—"}</td>
                    <td className={"r num " + (b && months.length ? (v > 0.1 ? "bad" : v < -0.1 ? "good" : "") : "dim")}>
                      {b && months.length && yb ? `${v > 0 ? "+" : ""}${Math.round(v * 100)}%` : "—"}
                    </td>
                    <td className="r">
                      {(() => {
                        const l = left(k);
                        return bud ? (
                          <>
                            <b className={"num " + (l.v < 0 ? "bad" : "good")}>
                              {fmt$(l.v)}
                              {l.unit === "/mo" ? "/mo" : ""}
                            </b>
                            <div className="dim tiny">{l.sub}</div>
                          </>
                        ) : (
                          <span className="dim">—</span>
                        );
                      })()}
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </SortableTable>
      </div>
      {b && prop && (
        <div className="row" style={{ gap: 8 }}>
          <button className="btn sm ghost" onClick={() => dispatch({ t: "setBudget", lines: prop.lines, by: prop.who })}>
            {tr("Re-plan with {{who}}'s numbers ({{v1}}/mo)", { who: prop.who, v1: fmt$(budgetTotal(prop)) })}
          </button>
          <span className="dim tiny">
            {tr("The bar is this month's spending pace; the full bar is 150% of budget. {{who}}'s estimates are within ±{{v1}}%.", {
              who: fin.who,
              v1: Math.round((0.04 + 0.14 * (1 - fin.best)) * 50),
            })}
          </span>
        </div>
      )}
      <Changes s={s} />
      <Method s={s} />
      <YearChart s={s} lines={lines} months={months} />
      <History s={s} />
    </div>
  );
}

/** [M120] Every change to this year's budget: when, which line, from → to, who and why. */
function Changes({ s }: { s: GameState }) {
  const b = budgetNow(s),
    [all, setAll] = useState(false);
  if (!b?.log?.length) return null;
  const log = b.log.slice().reverse(),
    shown = all ? log : log.slice(0, 8);
  return (
    <div className="card pad0 scroll">
      <div className="cardh" style={{ padding: "12px 14px 0" }}>
        <h3>{tr("Changes in {{y}} ({{length}})", { y: b.y, length: log.length })}</h3>
        <span className="mute small">{tr("who changed what, and why")}</span>
      </div>
      <SortableTable className="table">
        <thead>
          <tr>
            <th>{tr("When")}</th>
            <th>{tr("Line")}</th>
            <th className="r">{tr("From")}</th>
            <th className="r">{tr("To")}</th>
            <th>{tr("By")}</th>
            <th>{tr("Why")}</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((x, i) => (
            <tr key={i}>
              <td data-sort={x.day} className="num">
                {shortDate(s, x.day)}
              </td>
              <td>{x.k === "*" ? <b>{tr("Whole budget")}</b> : lineLabel(s, x.k)}</td>
              <td data-sort={x.from} className="r num">
                {fmt$(x.from)}
              </td>
              <td data-sort={x.to} className={"r num " + (x.to > x.from ? "bad" : "good")}>
                {fmt$(x.to)}
              </td>
              <td className="small">{x.by}</td>
              <td className="small mute">{tx(x.why)}</td>
            </tr>
          ))}
        </tbody>
      </SortableTable>
      {log.length > 8 && (
        <div style={{ padding: "6px 14px 12px" }}>
          <button className="btn sm ghost" onClick={() => setAll(!all)}>
            {all ? tr("Show fewer") : tr("Show all {{length}}", { length: log.length })}
          </button>
        </div>
      )}
    </div>
  );
}
/** What your accountants or recruiters do for you, with today's numbers. Without them: what you'd get. */
export function BackOfficeCard({ s, d }: { s: GameState; d: "finance" | "people" }) {
  const c = deptCap(s, d),
    n = s.people.filter((p) => p.role === (d === "finance" ? "accountant" : "recruiter")).length;
  const tier = financeTier(s);
  const rows: [string, string, boolean][] =
    d === "finance"
      ? [
          [
            tr("Chases late invoices"),
            tr("{{length}} overdue now; clients pay sooner with someone on it", {
              length: s.receivables.filter((r) => r.due < s.day).length,
            }),
            true,
          ],
          [tr("Forecast range and advice"), tr("The likely range of your cash and tips: Finance → Forecast"), true],
          [
            tr("Yearly budget"),
            budgetNow(s)
              ? tr("{{v0}} budget set; warns when a line goes 10% over", { v0: year(s) })
              : tr("Drafts one on 5 January (Finance → Budget)"),
            true,
          ],
          [
            tr("Property deals"),
            tr("Finds offices for sale below market, about {{v0}} leads a year at this capacity", {
              v0: Math.round(Math.min(0.45, 0.1 * c.cap) * 52),
            }),
            true,
          ],
          [
            tr("Empty offices and rents"),
            tr("Flags offices empty for a month and suggests the rent to ask ({{length}} empty now)", {
              length: s.offices.filter((o) => o.idleSince != null).length,
            }),
            true,
          ],
          [
            tr("Unit economics (CFO)"),
            tier >= 2 ? tr("Lifetime value vs acquisition cost per product") : tr("Promote an accountant to Finance Manager"),
            tier >= 2,
          ],
          [tr("Hiring plan in the budget (CFO)"), tier >= 2 ? tr("Open roles are booked in the budget") : tr("Needs a CFO"), tier >= 2],
        ]
      : [
          [
            tr("Sourcing"),
            tr("{{v0}}% coverage of {{v1}} open roles: up to +80% applicants", {
              v0: Math.round(recruitCov(s) * 100),
              v1: s.jobs.reduce((q, j) => q + (j.count ?? 1), 0),
            }),
            true,
          ],
          [tr("Screening"), tr("Meets two candidates and sends you the stronger (✓ screened)"), true],
          [
            tr("Retention"),
            tr("HR covers {{v0}}% of staff: quits ×{{v1}}", { v0: Math.round(hrCov(s) * 100), v1: hrRetention(s).toFixed(2) }),
            true,
          ],
          [tr("Probation reviews"), tr("10 days before probation ends, with output and the cost of letting go"), true],
          [tr("Exit interviews"), tr("Tells you the real reasons when someone resigns"), true],
          [tr("Holidays and pay review"), tr("With a People team and a Team Lead, delegate them (Team → Teams)"), true],
        ];
  return (
    <div className="card stack" style={{ gap: 8 }}>
      <div className="cardh">
        <h3>
          {d === "finance"
            ? n
              ? tr("What your {{v0}}", { v0: n > 1 ? tr("accountants do") : tr("accountant does") })
              : tr("What an accountant would do")
            : n
              ? tr("What your {{v0}}", { v0: n > 1 ? tr("recruiters do") : tr("recruiter does") })
              : tr("What a recruiter (HR) would do")}
        </h3>
        <span className="mute small">
          {n
            ? tr("{{who}}{{v1}} · capacity {{v2}} · skill shapes how well", {
                who: c.who,
                v1: n > 1 ? tr(" and {{v0}} more", { v0: n - 1 }) : "",
                v2: c.cap.toFixed(1),
              })
            : tr("Hire one: Team → Hiring → Back office")}
        </span>
      </div>
      <div className="stack" style={{ gap: 4 }}>
        {rows.map(([l, v, on]) => (
          <div key={l} className={"row between small" + (n && on ? "" : " faded")}>
            <b>
              {n && on ? "✓ " : ""}
              {l}
            </b>
            <span className="mute r" style={{ maxWidth: "62%" }}>
              {v}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** How the accountant built the numbers, and how far off that usually is. */
function Method({ s }: { s: GameState }) {
  const fin = deptCap(s, "finance"),
    m = budgetMethod(s),
    eq = equipmentPlan(s);
  if (!fin.cap) return null;
  const tip =
    m.k === "naive"
      ? tr(
          "Copies last month: a big purchase or a quiet month throws the whole year off. A more skilled accountant (or a Finance Manager) averages and plans.",
        )
      : m.k === "avg"
        ? tr(
            "Averages the last three months: steadier, but misses what's coming. A strong accountant or a Finance Manager also books planned hires, kit and replacements.",
          )
        : tr("Plans ahead: commitments on top of the average.");
  return (
    <div className="card small stack" style={{ gap: 4 }}>
      <div>
        <b>{tr("How {{who}} drafts", { who: fin.who })}</b>{" "}
        <span className="mute">
          {tr("· skill {{v0}} · method: {{l}} · estimates usually within ±{{v2}}%", {
            v0: Math.round(fin.best * 100),
            l: m.l,
            v2: Math.round(m.sd * 50),
          })}
        </span>
      </div>
      <div className="dim">{tip}</div>
      <div className="dim">
        {tr(
          "Equipment plan{{v0}}: {{hires}} open job{{v2}} × {{v3}} kit + {{old}} machine{{v5}} below 40% of today's speed × {{v6}} = {{v7}} this year ({{v8}}/mo).",
          {
            v0: m.k === "plan" ? "" : tr(" (a planner would book this)"),
            hires: eq.hires,
            v2: eq.hires === 1 ? "" : "s",
            v3: fmt$(eq.kit),
            old: eq.old,
            v5: eq.old === 1 ? "" : "s",
            v6: fmt$(eq.pc),
            v7: fmt$(eq.total),
            v8: fmt$(eq.total / 12),
          },
        )}
      </div>
    </div>
  );
}

/** This year month by month: budget against what was spent. */
function YearChart({ s, lines, months }: { s: GameState; lines: Record<string, number>; months: MonthClose[] }) {
  const tot = budgetTotal({ lines });
  if (!months.length || !tot) return null;
  const act = months.map((m) => Object.values(actualOf(s, m.books)).reduce((a, v) => a + v, 0));
  let cb = 0,
    ca = 0;
  const cumB = months.map(() => (cb += tot)),
    cumA = act.map((v) => (ca += v));
  return (
    <div className="grid g2" style={{ gap: 14 }}>
      <div className="card">
        <div className="cardh">
          <h3>{tr("{{v0}} by month", { v0: year(s) })}</h3>
          <span className="mute small">{tr("spent vs budget")}</span>
        </div>
        <Chart
          series={[
            { v: act, c: "var(--acc)", name: tr("Spent"), area: true },
            { v: months.map(() => tot), c: "var(--info)", name: tr("Budget"), dash: true },
          ]}
          fmt={fmt$}
          xl={(i) => months[i]?.label.split(" ")[0] ?? ""}
          zero
        />
      </div>
      <div className="card">
        <div className="cardh">
          <h3>{tr("Year to date")}</h3>
          <span className={"small " + (ca > cb ? "bad" : "good")}>
            {ca > cb ? tr("over by {{v}}", { v: fmt$(Math.abs(ca - cb)) }) : tr("under by {{v}}", { v: fmt$(Math.abs(ca - cb)) })}
          </span>
        </div>
        <Chart
          series={[
            { v: cumA, c: "var(--acc)", name: tr("Spent so far"), area: true },
            { v: cumB, c: "var(--info)", name: tr("Budget so far"), dash: true },
          ]}
          fmt={fmt$}
          xl={(i) => months[i]?.label.split(" ")[0] ?? ""}
          zero
        />
      </div>
    </div>
  );
}

/** Past years: what you budgeted, what you spent, and how good the draft was. */
function History({ s }: { s: GameState }) {
  const h = s.budgetHist ?? [],
    [open, setOpen] = useState<number | null>(null);
  if (!h.length)
    return (
      <p className="dim small">
        {tr(
          "Each year's budget is filed here in January next to what was really spent, so you can see how well you (and your accountant) planned.",
        )}
      </p>
    );
  const tb = h.map((x) => budgetTotal(x)),
    ta = h.map((x) => Object.values(x.actual).reduce((a, v) => a + v, 0));
  const sel = open != null ? h.find((x) => x.y === open) : null;
  return (
    <div className="card stack" style={{ gap: 10 }}>
      <div className="cardh">
        <h3>{tr("Past budgets")}</h3>
        <span className="mute small">{tr("monthly average per year")}</span>
      </div>
      {h.length > 1 && (
        <Chart
          series={[
            { v: ta, c: "var(--acc)", name: tr("Spent"), area: true },
            { v: tb, c: "var(--info)", name: tr("Budget"), dash: true },
          ]}
          fmt={fmt$}
          xl={(i) => String(h[i]?.y ?? "")}
          zero
        />
      )}
      <SortableTable className="table">
        <thead>
          <tr>
            <th>{tr("Year")}</th>
            <th className="r">{tr("Budget / mo")}</th>
            <th className="r">{tr("Spent / mo")}</th>
            <th className="r">{tr("Off by")}</th>
            <th>{tr("Drafted by")}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {h
            .slice()
            .reverse()
            .map((x) => {
              const b = budgetTotal(x),
                a = Object.values(x.actual).reduce((t, v) => t + v, 0),
                v = b ? a / b - 1 : 0;
              return (
                <tr key={x.y}>
                  <td>
                    <b>{x.y}</b>
                    {x.months < 12 ? <span className="dim tiny"> {tr("· {{months}} months", { months: x.months })}</span> : null}
                  </td>
                  <td data-sort={b} className="r num">
                    {fmt$(b)}
                  </td>
                  <td data-sort={a} className="r num">
                    {fmt$(a)}
                  </td>
                  <td className={"r num " + (Math.abs(v) <= 0.05 ? "good" : v > 0 ? "bad" : "")}>
                    {v > 0 ? "+" : ""}
                    {Math.round(v * 100)}%
                  </td>
                  <td className="small mute">
                    {x.by ?? tr("you")}
                    {x.method ? ` · ${tx(x.method)}` : ""}
                  </td>
                  <td>
                    <button className="btn sm ghost" onClick={() => setOpen(open === x.y ? null : x.y)}>
                      {open === x.y ? tr("Hide") : tr("Lines")}
                    </button>
                  </td>
                </tr>
              );
            })}
        </tbody>
      </SortableTable>
      {sel && (
        <SortableTable className="table">
          <thead>
            <tr>
              <th>{tr("{{y}} line", { y: sel.y })}</th>
              <th className="r">{tr("Budget / mo")}</th>
              <th className="r">{tr("Spent / mo")}</th>
              <th className="r">{tr("Off by")}</th>
            </tr>
          </thead>
          <tbody>
            {[...new Set([...Object.keys(sel.lines), ...Object.keys(sel.actual)])]
              .filter((k) => (sel.lines[k] ?? 0) > 0 || (sel.actual[k] ?? 0) > 1)
              .map((k) => {
                const b = sel.lines[k] ?? 0,
                  a = sel.actual[k] ?? 0,
                  v = b ? a / b - 1 : 0;
                return (
                  <tr key={k}>
                    <td>{lineLabel(s, k)}</td>
                    <td data-sort={b} className="r num">
                      {fmt$(b)}
                    </td>
                    <td data-sort={a} className="r num">
                      {fmt$(a)}
                    </td>
                    <td className={"r num " + (!b ? "dim" : Math.abs(v) <= 0.05 ? "good" : v > 0 ? "bad" : "")}>
                      {b ? `${v > 0 ? "+" : ""}${Math.round(v * 100)}%` : tr("not budgeted")}
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </SortableTable>
      )}
    </div>
  );
}
