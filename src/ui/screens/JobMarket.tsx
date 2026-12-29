import { Hints } from "../kit";
import { rolesIn } from "../../engine/data/people";
import { PlaceSearch, countryLabel } from "../PlaceSearch";
import { SortableTable } from "../SortableTable";
import { tr, tx } from "../../i18n";
import { useDeepTab } from "../kit";
// Team → Job market: pay ranges by role, level and country; where the market is going; a merit-based raise planner;
// and where hiring is cheapest. [M79] market cycle, [M82] role pay, ranges, forecast, heat and merit matrix.
import { useState } from "react";
import { fmt$, shortDate, year, type GameState, type Person } from "../../engine";
import { CNAME, LV, isManagement, roleOf } from "../../engine/data/people";
import { cityById, homeCc } from "../../engine/data/offices";
import { ssRate } from "../../engine/data/countries";
import { ROLE_OPTIONS } from "../../engine/hiring";
import { moraleParts, quitHazard, titleOf, workPlace } from "../../engine/people";
import { hrRetention } from "../../engine/hr";
import { MERIT, WAGE_COUNTRIES, bandOf, forecast, heat, hireCost, marketRole, meritPlan, payWhere, percentileIn } from "../../engine/wages";
import { Chart, Pill, Tabs } from "../kit";
import { Flag, openPerson } from "../face";
import { dispatch } from "../store";
import { RaiseButton } from "../RaiseButton";
import { raiseTarget, suggestedBudget } from "../../engine/payreview";

const COL = [
  "var(--acc)",
  "var(--info)",
  "var(--good)",
  "var(--violet)",
  "var(--warn)",
  "var(--bad)",
  "#e879f9",
  "#94a3b8",
  "#22d3ee",
  "#a3e635",
];
const pct = (v: number, d = 0) => {
  const t = Math.abs(v * 100).toFixed(d);
  return `${+t === 0 ? "" : v >= 0 ? "+" : "−"}${t}%`;
};
const P = (q: number) => `P${Math.max(1, Math.min(99, Math.round(q * 100)))}`;
type Row = { p: Person; med: number; pc: number; gap: number; risk: number };

export function JobMarket({ s }: { s: GameState }) {
  const [tab, setTab] = useDeepTab<"overview" | "markets" | "planner" | "where">("jobmarket", "overview");
  const staff = s.people.filter((p) => !p.founder),
    retention = hrRetention(s);
  const rows: Row[] = staff.map((p) => {
    const mgr = isManagement(p.track, p.level),
      med = marketRole(s, payWhere(s, p), p.role, p.level, s.day, false, mgr);
    return {
      p,
      med,
      pc: percentileIn(p.salary, med, p.level, mgr),
      gap: p.salary / Math.max(1, med) - 1,
      risk: 1 - Math.pow(1 - quitHazard(s, p, retention), 12),
    };
  });
  return (
    <div className="stack" style={{ gap: 12 }}>
      <Tabs
        tabs={[
          ["overview", tr("Your pay vs market")],
          ["markets", tr("Markets & forecast")],
          ["planner", tr("Raise planner")],
          ["where", tr("Where to hire")],
        ]}
        cur={tab}
        set={setTab}
      />
      {tab === "overview" && <Overview s={s} rows={rows} />}
      {tab === "markets" && <Markets s={s} />}
      {tab === "planner" && <Planner s={s} />}
      {tab === "where" && <Where s={s} />}
    </div>
  );
}

/* ---------------- Overview ---------------- */
function Overview({ s, rows }: { s: GameState; rows: Row[] }) {
  if (!rows.length)
    return (
      <div className="empty">
        <b>{tr("No employees yet")}</b>
        {tr("Once you hire, this shows where each person sits in their market's pay range, and who's at risk.")}
      </div>
    );
  const compa = rows.reduce((a, r) => a + r.p.salary / r.med, 0) / rows.length,
    medPc = [...rows].sort((a, b) => a.pc - b.pc)[Math.floor(rows.length / 2)].pc;
  const under = rows.filter((r) => r.pc < 0.25),
    atRisk = rows.filter((r) => r.risk > 0.2);
  const toP50 = rows.filter((r) => r.p.salary < r.med).reduce((a, r) => a + (r.med - r.p.salary), 0);
  const h = s.wages?.h ?? [],
    compaH = h.filter((e) => e.compa != null);
  const sorted = [...rows].sort((a, b) => a.pc - b.pc);
  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="grid g4">
        <Kpi
          l={tr("Pay vs market (compa-ratio)")}
          v={`${Math.round(compa * 100)}%`}
          k={compa < 0.92 ? "warn" : compa > 1.12 ? "info" : "good"}
          d={tr("average salary ÷ market median for each person's role, level and place")}
        />
        <Kpi
          l={tr("Median position")}
          v={P(medPc)}
          k={medPc < 0.3 ? "warn" : ""}
          d={tr("half your people are paid below this percentile of their market")}
        />
        <Kpi
          l={tr("Below P25")}
          v={String(under.length)}
          k={under.length ? "warn" : "good"}
          d={
            toP50
              ? tr("{{v0}}/month brings everyone under the median up to it", { v0: fmt$(toP50) })
              : tr("everyone is at or above the median")
          }
        />
        <Kpi
          l={tr("Likely to leave (>20%/yr)")}
          v={String(atRisk.length)}
          k={atRisk.length ? "bad" : "good"}
          d={
            atRisk.length
              ? atRisk
                  .map((r) => r.p.name.split(" ")[0])
                  .slice(0, 4)
                  .join(", ")
              : tr("nobody at high risk")
          }
        />
      </div>
      <div className="card stack" style={{ gap: 6 }}>
        <div className="row between">
          <h3>{tr("Where each person sits in their pay range")}</h3>
          <Hints
            items={[
              tr("Bar: P10–P90 for their role, level and place"),
              tr("Darker: P25–P75"),
              tr("Line: the median"),
              tr("Dot: their salary"),
            ]}
          />
        </div>
        {sorted.map((r) => (
          <BandRow key={r.p.id} s={s} r={r} />
        ))}
      </div>
      <div className="grid g2" style={{ alignItems: "start" }}>
        <div className="card stack" style={{ gap: 6 }}>
          <h3>{tr("Pay vs risk of leaving")}</h3>
          <Scatter rows={rows} />
          <span className="dim tiny">
            {tr(
              "Each dot is a person: further left = paid less than their market; higher = more likely to resign within a year (pay is one reason, morale and waiting for a promotion are others). Colour = morale. Click to open.",
            )}
          </span>
        </div>
        <div className="card stack" style={{ gap: 6 }}>
          <h3>{tr("What to look at")}</h3>
          <Insights s={s} rows={rows} />
          {compaH.length > 1 && (
            <>
              <div className="lbl" style={{ marginTop: 6 }}>
                {tr("Your compa-ratio over time")}
              </div>
              <Chart
                h={110}
                series={[
                  { v: compaH.map((e) => e.compa! * 100), c: "var(--acc)", name: tr("You"), area: true },
                  { v: compaH.map(() => 100), c: "var(--mute)", name: tr("Market median"), dash: true },
                ]}
                fmt={(v) => `${Math.round(v)}%`}
                lo={60}
                xl={(i) => `${shortDate(s, compaH[i].d)} ${year(s, compaH[i].d)}`}
              />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
function Kpi({ l, v, d, k = "" }: { l: string; v: string; d: string; k?: string }) {
  return (
    <div className="card">
      <div className="lbl">{l}</div>
      <b className={"big num " + k}>{v}</b>
      <div className="dim tiny">{d}</div>
    </div>
  );
}
function BandRow({ s, r }: { s: GameState; r: Row }) {
  const b = bandOf(r.med, r.p.level, isManagement(r.p.track, r.p.level)),
    lo = b.p10 * 0.8,
    hi = b.p90 * 1.2,
    x = (v: number) => `${(Math.log(v / lo) / Math.log(hi / lo)) * 100}%`;
  const w = workPlace(s, r.p),
    dot = Math.max(lo * 1.01, Math.min(hi * 0.99, r.p.salary)),
    c = r.pc < 0.25 ? "var(--bad)" : r.pc < 0.45 ? "var(--warn)" : r.pc > 0.85 ? "var(--info)" : "var(--good)";
  const need = Math.ceil((r.med / r.p.salary - 1) * 100);
  return (
    <div className="row small" style={{ gap: 10, flexWrap: "nowrap" }}>
      <button className="linkbtn" style={{ width: 200, flex: "none", textAlign: "left" }} onClick={() => openPerson(r.p.id)}>
        <b>
          <Flag cc={r.p.cc} /> {tx(r.p.name)}
        </b>
        <div className="dim tiny">
          {titleOf(r.p)} · <Flag cc={w.cc} /> {tx(w.l.replace(/^.*, /, ""))}
        </div>
      </button>
      <div
        style={{ flex: 1, position: "relative", height: 22 }}
        title={tr("{{l}}, {{v1}}: P10 {{v2}} · P25 {{v3}} · median {{v4}} · P75 {{v5}} · P90 {{v6}}", {
          l: roleOf(r.p.role).l,
          v1: LV[r.p.level],
          v2: fmt$(b.p10),
          v3: fmt$(b.p25),
          v4: fmt$(b.p50),
          v5: fmt$(b.p75),
          v6: fmt$(b.p90),
        })}
      >
        <i
          style={{
            position: "absolute",
            top: 7,
            height: 8,
            left: x(b.p10),
            width: `calc(${x(b.p90)} - ${x(b.p10)})`,
            background: "var(--line)",
            borderRadius: 4,
          }}
        />
        <i
          style={{
            position: "absolute",
            top: 7,
            height: 8,
            left: x(b.p25),
            width: `calc(${x(b.p75)} - ${x(b.p25)})`,
            background: "var(--mute)",
            opacity: 0.45,
            borderRadius: 4,
          }}
        />
        <i style={{ position: "absolute", top: 3, height: 16, left: x(b.p50), width: 2, background: "var(--mute)" }} />
        <i style={{ position: "absolute", top: 5, width: 12, height: 12, marginLeft: -6, left: x(dot), background: c, borderRadius: 6 }} />
      </div>
      <span className="num" style={{ width: 120, textAlign: "right" }}>
        {fmt$(r.p.salary)} <span className="dim tiny">/ {fmt$(r.med)}</span>
      </span>
      <b className="num" style={{ width: 40, textAlign: "right", color: c }}>
        {P(r.pc)}
      </b>
      <span style={{ width: 130, textAlign: "right" }}>
        {r.p.salary < r.med && !r.p.notice ? (
          <RaiseButton
            id={r.p.id}
            pct={need}
            salary={r.p.salary}
            label={tr("To median +{{need}}%", { need })}
            title={tr("To the median: {{v0}}", { v0: fmt$(r.med) })}
          />
        ) : r.p.notice ? (
          <Pill k="bad">{tr("Leaving")}</Pill>
        ) : (
          <span className="dim tiny">{tr("{{v0}} vs median", { v0: pct(r.gap) })}</span>
        )}
      </span>
    </div>
  );
}
function Scatter({ rows }: { rows: Row[] }) {
  const W = 100,
    H = 60,
    x = (c: number) => ((Math.max(0.5, Math.min(1.5, c)) - 0.5) / 1) * W,
    y = (r: number) => H - Math.min(1, r / 0.5) * H;
  return (
    <svg
      viewBox={`-8 -4 ${W + 14} ${H + 14}`}
      style={{ width: "100%", height: 230 }}
      role="img"
      aria-label={tr(
        "Scatter chart: one dot per person, pay against the market median (across) and how likely they are to leave (up). Everyone is also listed above, in their pay range.",
      )}
    >
      <rect x={x(0.5)} y={0} width={x(0.9) - x(0.5)} height={H} fill="var(--bad)" opacity={0.07} />
      <line x1={x(1)} x2={x(1)} y1={0} y2={H} stroke="var(--mute)" strokeDasharray="1 1" strokeWidth={0.3} />
      <line x1={0} x2={W} y1={y(0.2)} y2={y(0.2)} stroke="var(--bad)" strokeDasharray="1 1" strokeWidth={0.3} />
      {[0.6, 0.8, 1, 1.2, 1.4].map((c) => (
        <text key={c} x={x(c)} y={H + 5} fontSize={3} textAnchor="middle" fill="var(--mute)">
          {Math.round(c * 100)}%
        </text>
      ))}
      {[0, 0.1, 0.2, 0.3, 0.4, 0.5].map((r) => (
        <text key={r} x={-2} y={y(r) + 1} fontSize={3} textAnchor="end" fill="var(--mute)">
          {Math.round(r * 100)}%
        </text>
      ))}
      <text x={W / 2} y={H + 10} fontSize={3} textAnchor="middle" fill="var(--mute)">
        {tr("salary ÷ market median →")}
      </text>
      {rows.map((r) => {
        const c = r.p.morale < 45 ? "var(--bad)" : r.p.morale < 65 ? "var(--warn)" : "var(--good)";
        return (
          // biome-ignore lint/a11y/noStaticElementInteractions: a mouse shortcut on a chart dot; everyone is listed above, with keyboard links
          <g key={r.p.id} style={{ cursor: "pointer" }} onClick={() => openPerson(r.p.id)}>
            <circle cx={x(r.p.salary / r.med)} cy={y(r.risk)} r={1.8} fill={c} opacity={0.9}>
              <title>
                {tr("{{name}}: {{v1}}% of market, {{v2}}% likely to leave, morale {{v3}}", {
                  name: r.p.name,
                  v1: Math.round((r.p.salary / r.med) * 100),
                  v2: Math.round(r.risk * 100),
                  v3: Math.round(r.p.morale),
                })}
              </title>
            </circle>
            <text x={x(r.p.salary / r.med) + 2.4} y={y(r.risk) + 1} fontSize={2.6} fill="var(--mute)">
              {r.p.name.split(" ")[0]}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
function Insights({ s, rows }: { s: GameState; rows: Row[] }) {
  const out: { k: string; t: string }[] = [];
  for (const r of [...rows].sort((a, b) => b.risk - a.risk).slice(0, 3))
    if (r.risk > 0.15) {
      const drag = moraleParts(s, r.p)
        .filter((x) => x.k !== "Base")
        .sort((a, b) => a.v - b.v)[0];
      out.push({
        k: "bad",
        t: [
          tr("{{name}} is {{v0}}% likely to leave within a year, paid at {{v1}}.", {
            name: r.p.name,
            v0: Math.round(r.risk * 100),
            v1: P(r.pc),
          }),
          drag && drag.v < -3 ? tr("Biggest morale drag: {{v0}} ({{v1}}).", { v0: tr(drag.k), v1: Math.round(drag.v) }) : "",
          r.p.salary < r.med
            ? tr("Reaching the median costs {{v0}}/month; replacing them costs far more.", { v0: fmt$(r.med - r.p.salary) })
            : "",
        ]
          .filter(Boolean)
          .join(" "),
      });
    }
  const ccs = [...new Set(rows.map((r) => workPlace(s, r.p).cc))];
  for (const cc of ccs) {
    const f = forecast(s, cc, 12),
      hh = heat(s, cc);
    if (f.mid > 1.06)
      out.push({
        k: "warn",
        t: tr(
          "{{v0}}: pay expected {{v1}} in 12 months (80%: {{v2}} to {{v3}}). Your people there will drift under the market unless you keep up.",
          { v0: CNAME[cc] ?? cc, v1: pct(f.mid - 1), v2: pct(f.lo - 1), v3: pct(f.hi - 1) },
        ),
      });
    else if (f.mid < 0.98)
      out.push({
        k: "good",
        t: tr(
          "{{v0}}: pay expected {{v1}} in 12 months as the market cools ({{v2}}). Hiring there gets cheaper; hold off on big raises for people above the median.",
          { v0: CNAME[cc] ?? cc, v1: pct(f.mid - 1), v2: tr(hh.l) },
        ),
      });
  }
  const over = rows.filter((r) => r.pc > 0.9);
  if (over.length)
    out.push({
      k: "",
      t: tr("{{count}} people above P90 ({{v0}}). Fine for stars; otherwise hold raises until the market catches up.", {
        count: over.length,
        v0: over.map((r) => r.p.name.split(" ")[0]).join(", "),
      }),
    });
  if (!out.length) out.push({ k: "good", t: tr("Nothing urgent: pay is in range and nobody is at high risk.") });
  return (
    <div className="stack" style={{ gap: 6 }}>
      {out.slice(0, 6).map((x, i) => (
        <div key={i} className="row small" style={{ gap: 8, alignItems: "baseline", flexWrap: "nowrap" }}>
          <span className={x.k}>●</span>
          <span>{x.t}</span>
        </div>
      ))}
    </div>
  );
}

/* ---------------- Markets & forecast ---------------- */
function Markets({ s }: { s: GameState }) {
  const staff = s.people.filter((p) => !p.founder);
  const mine = [...new Set(["ES", ...s.offices.map((o) => cityById(o.city).cc), ...staff.map((p) => workPlace(s, p).cc)])];
  const [shown, setShown] = useState<string[]>(mine.slice(0, 6));
  const [lvl, setLvl] = useState(1),
    [role, setRole] = useState("backend"),
    [range, setRange] = useState<"2y" | "5y" | "all">("5y");
  const h = s.wages?.h ?? [],
    from = range === "all" ? 0 : s.day - (range === "2y" ? 730 : 1825);
  const pts = [...h.filter((e) => e.d >= from).map((e) => e.d), s.day];
  const fut = Array.from({ length: 13 }, (_, i) => i);
  const ago = (cc: string) => (s.day > 365 && h.length ? marketRole(s, { cc }, role, lvl, s.day - 365, true) : null);
  const roles = rolesIn(ROLE_OPTIONS, year(s));
  const [all, setAll] = useState(false);
  const tableCcs = (all ? WAGE_COUNTRIES : [...new Set([...mine, ...shown])])
    .slice()
    .sort((a, b) => marketRole(s, { cc: b }, role, lvl, s.day, true) - marketRole(s, { cc: a }, role, lvl, s.day, true));
  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="card stack" style={{ gap: 8 }}>
        <div className="row between" style={{ flexWrap: "wrap", gap: 8 }}>
          <h3>{tr("{{v0}} {{v1}}, median monthly pay", { v0: LV[lvl], v1: roleOf(role as never).l.toLowerCase() })}</h3>
          <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
            <select aria-label={tr("Role")} value={role} onChange={(e) => setRole(e.target.value)} style={{ width: "auto" }}>
              {roles.map((r) => (
                <option key={r.id} value={r.id}>
                  {tx(r.l)}
                </option>
              ))}
            </select>
            <div className="seg wrap" role="group" aria-label={tr("Level")}>
              {LV.map((l, i) => (
                <button key={l} aria-pressed={lvl === i} onClick={() => setLvl(i)}>
                  {l}
                </button>
              ))}
            </div>
            <div className="seg" role="group" aria-label={tr("Range")}>
              {(["2y", "5y", "all"] as const).map((r) => (
                <button key={r} aria-pressed={range === r} onClick={() => setRange(r)}>
                  {r === "all" ? tr("All") : r}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="row" style={{ gap: 4, flexWrap: "wrap" }}>
          {shown.map((cc, i) => (
            <button
              key={cc}
              className="pill info"
              style={{ borderColor: COL[i % COL.length] }}
              title={tr("Remove from the chart")}
              onClick={() => setShown(shown.filter((x) => x !== cc))}
            >
              <Flag cc={cc} /> {tx(CNAME[cc] ?? cc)}
              {mine.includes(cc) ? " ●" : ""} ×
            </button>
          ))}
          <PlaceSearch allowed={WAGE_COUNTRIES.filter((c) => !shown.includes(c))} pick={(cc) => setShown([...shown, cc])} />
          <select
            aria-label={tr("Add a country")}
            value=""
            onChange={(e) => e.target.value && setShown([...shown, e.target.value])}
            style={{ width: "auto", padding: "3px 8px", minHeight: 0 }}
          >
            <option value="">{tr("+ Add country…")}</option>
            {[...WAGE_COUNTRIES]
              .filter((cc) => !shown.includes(cc))
              .sort((a, b) => countryLabel(a).localeCompare(countryLabel(b)))
              .map((cc) => (
                <option key={cc} value={cc}>
                  {countryLabel(cc)}
                </option>
              ))}
          </select>
        </div>
        <div className="grid" style={{ gridTemplateColumns: "2fr 1fr", gap: 12, alignItems: "start" }}>
          <div>
            <div className="lbl">{tr("History")}</div>
            {pts.length > 2 ? (
              <Chart
                h={210}
                series={shown.map((cc, i) => ({
                  v: pts.map((d) => marketRole(s, { cc }, role, lvl, d, true)),
                  c: COL[i % COL.length],
                  name: CNAME[cc] ?? cc,
                }))}
                fmt={(v) => fmt$(v)}
                lo={0}
                xl={(i) => `${shortDate(s, pts[i])} ${year(s, pts[i])}`}
              />
            ) : (
              <p className="mute small">{tr("Fills in month by month.")}</p>
            )}
          </div>
          <div>
            <div className="lbl">
              {tr("Next 12 months{{v0}}", {
                v0: shown[0] ? tr(" · shaded: 80% range for {{v0}}", { v0: CNAME[shown[0]] ?? shown[0] }) : "",
              })}
            </div>
            {shown.length ? (
              <Chart
                h={210}
                series={shown.map((cc, i) => ({
                  v: fut.map((m) => marketRole(s, { cc }, role, lvl, s.day, true) * forecast(s, cc, m).mid),
                  c: COL[i % COL.length],
                  name: CNAME[cc] ?? cc,
                  dash: true,
                }))}
                band={{
                  lo: fut.map((m) => marketRole(s, { cc: shown[0] }, role, lvl, s.day, true) * forecast(s, shown[0], m).lo),
                  hi: fut.map((m) => marketRole(s, { cc: shown[0] }, role, lvl, s.day, true) * forecast(s, shown[0], m).hi),
                  c: COL[0],
                }}
                fmt={(v) => fmt$(v)}
                lo={Math.min(...shown.map((cc) => marketRole(s, { cc }, role, lvl, s.day, true) * forecast(s, cc, 12).lo)) * 0.9}
                xl={(i) => (i ? `+${i} mo` : "now")}
              />
            ) : null}
          </div>
        </div>
        <span className="dim tiny">
          {tr(
            "Median = Spanish pay for the level × the role's pay in that era (support and sales earn less than developers; mobile, DevOps and UX had premiums in their booms) × the country's pay level relative to Spain (real convergence and currency shocks since 1998) × a cycle that follows the tech job market and reverts to normal. The forecast uses the same model (Engine → Job market).",
          )}
        </span>
      </div>
      <div className="grid" style={{ gridTemplateColumns: "3fr 2fr", gap: 12, alignItems: "start" }}>
        <div className="card stack" style={{ gap: 6 }}>
          <div className="row between">
            <h3>{tr("Countries · {{v0}} {{v1}}", { v0: LV[lvl], v1: roleOf(role as never).l.toLowerCase() })}</h3>
            <div className="seg">
              <button aria-pressed={!all} onClick={() => setAll(false)}>
                {tr("Yours & charted")}
              </button>
              <button aria-pressed={all} onClick={() => setAll(true)}>
                {tr("All {{length}}", { length: WAGE_COUNTRIES.length })}
              </button>
            </div>
          </div>
          <SortableTable className="table">
            <thead>
              <tr>
                <th>{tr("Country")}</th>
                <th>{tr("Market")}</th>
                <th className="r">{tr("Median")}</th>
                <th className="r">P25–P75</th>
                <th className="r">{tr("Last 12 mo")}</th>
                <th className="r">{tr("Next 12 mo")}</th>
              </tr>
            </thead>
            <tbody>
              {tableCcs.map((cc) => {
                const now = marketRole(s, { cc }, role, lvl, s.day, true),
                  a = ago(cc),
                  f = forecast(s, cc, 12),
                  hh = heat(s, cc),
                  b = bandOf(now, lvl),
                  n = staff.filter((p) => workPlace(s, p).cc === cc).length;
                return (
                  <tr key={cc}>
                    <td style={{ whiteSpace: "nowrap" }}>
                      <Flag cc={cc} /> {tx(CNAME[cc] ?? cc)}
                      {n ? <span className="dim tiny"> {tr("· {{n}} yours", { n })}</span> : null}
                    </td>
                    <td>
                      <Pill k={hh.k}>{tx(hh.l)}</Pill>
                    </td>
                    <td className="r num">
                      <b>{fmt$(Math.round(now / 50) * 50)}</b>
                    </td>
                    <td className="r num dim" style={{ whiteSpace: "nowrap" }}>
                      {fmt$(Math.round(b.p25 / 50) * 50)}–{fmt$(Math.round(b.p75 / 50) * 50)}
                    </td>
                    <td className={"r num " + (a == null ? "dim" : now >= a ? "good" : "bad")}>{a == null ? "—" : pct(now / a - 1, 1)}</td>
                    <td
                      className={"r num " + (f.mid >= 1 ? "warn" : "good")}
                      title={tr("80% range {{v0}} to {{v1}}", { v0: pct(f.lo - 1), v1: pct(f.hi - 1) })}
                    >
                      {pct(f.mid - 1, 1)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </SortableTable>
          <span className="dim tiny">
            {tr(
              "Heat: how far pay sits above (hot) or below (cold) its normal level. Hot markets mean fewer applicants per post and higher asks.",
            )}
          </span>
        </div>
        <div className="card stack" style={{ gap: 6 }}>
          <h3>{tr("Roles · {{v0}} in {{v1}}", { v0: LV[lvl], v1: CNAME[shown[0] ?? "ES"] ?? tr("Spain") })}</h3>
          <SortableTable className="table">
            <thead>
              <tr>
                <th>{tr("Role")}</th>
                <th className="r">{tr("Median")}</th>
                <th className="r">P25–P75</th>
                <th className="r">{tr("vs backend")}</th>
              </tr>
            </thead>
            <tbody>
              {roles.map((r) => {
                const cc = shown[0] ?? "ES",
                  m = marketRole(s, { cc }, r.id, lvl, s.day, true),
                  be = marketRole(s, { cc }, "backend", lvl, s.day, true),
                  b = bandOf(m, lvl);
                return (
                  <tr key={r.id} className={r.id === role ? "sel" : ""} style={{ cursor: "pointer" }} onClick={() => setRole(r.id)}>
                    <td>{tx(r.l)}</td>
                    <td className="r num">
                      <b>{fmt$(Math.round(m / 50) * 50)}</b>
                    </td>
                    <td className="r num dim" style={{ whiteSpace: "nowrap" }}>
                      {fmt$(Math.round(b.p25 / 50) * 50)}–{fmt$(Math.round(b.p75 / 50) * 50)}
                    </td>
                    <td className={"r num " + (m < be * 0.97 ? "dim" : m > be * 1.03 ? "good" : "")}>{pct(m / be - 1)}</td>
                  </tr>
                );
              })}
            </tbody>
          </SortableTable>
          <span className="dim tiny">
            {tr(
              "From European salary guides (Hays, Michael Page, Robert Walters) and the Stack Overflow survey. Click a role to chart it.",
            )}
          </span>
        </div>
      </div>
    </div>
  );
}

/* ---------------- Raise planner ---------------- */
function Planner({ s }: { s: GameState }) {
  const sug = suggestedBudget(s);
  const [budget, setBudget] = useState(sug),
    [edit, setEdit] = useState<Record<string, number>>({});
  const plan = meritPlan(s, budget);
  if (!plan.rows.length)
    return (
      <div className="empty">
        <b>{tr("No one to review")}</b>
        {tr("Hire people first.")}
      </div>
    );
  const rows = plan.rows.map((r) => ({ ...r, pct: edit[r.p.id] ?? r.pct }));
  const cost = rows.reduce((a, r) => a + raiseTarget(r.p.salary, r.pct) - r.p.salary, 0);
  const done = s.review?.y === year(s) && s.review.day != null ? s.review : null;
  const apply = () => {
    dispatch({ t: "applyRaises", rows: rows.map((r) => ({ id: r.p.id, pct: r.pct })), budget });
    setEdit({});
  };
  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="grid g2" style={{ alignItems: "start" }}>
        <div className="card stack" style={{ gap: 8 }}>
          <h3>{tr("Raise budget")}</h3>
          <div className="row" style={{ gap: 10 }}>
            <input
              type="range"
              min={0}
              max={12}
              step={0.5}
              value={budget}
              onChange={(e) => {
                setBudget(+e.target.value);
                setEdit({});
              }}
              style={{ flex: 1 }}
              aria-label={tr("Budget, % of payroll")}
            />
            <b className="num">{tr("{{budget}}% of payroll", { budget })}</b>
          </div>
          <div className="row between small">
            <span className="mute">{tr("Payroll")}</span>
            <span className="num">{tr("{{cost}}/month", { cost: fmt$(plan.payroll) })}</span>
          </div>
          <div className="row between small">
            <span className="mute">{tr("This plan")}</span>
            <b className={"num " + (cost > ((plan.payroll * budget) / 100) * 1.05 ? "warn" : "")}>
              {tr("+{{v0}}/month · +{{v1}}/year", { v0: fmt$(cost), v1: fmt$(cost * 12) })}
            </b>
          </div>
          <div className="row between small">
            <span className="mute">{tr("Suggested for {{v0}}", { v0: year(s) })}</span>
            <span>
              <button
                className="linkbtn"
                onClick={() => {
                  setBudget(sug);
                  setEdit({});
                }}
              >
                <b className="num">{sug}%</b>
              </button>{" "}
              <span className="dim tiny">{tr("market move + 1.5 for merit")}</span>
            </span>
          </div>
          <div className="row between small">
            <span className="mute">{tr("Last review")}</span>
            <span className="num">{s.review ? `${s.review.y}${s.review.done ? "" : tr(" (open in the inbox)")}` : tr("never")}</span>
          </div>
          <span className="dim tiny">
            {tr(
              "Typical yearly merit budgets: 2–4% in slow years, 5–8% in tech booms, more in fast-growing markets like Poland or Ukraine. The matrix spends more where performance is high and pay is low in the range.",
            )}
          </span>
          {done ? (
            <div className="stack" style={{ gap: 4, background: "var(--panel2)", borderRadius: 8, padding: 10 }}>
              <b className="good">{tr("✓ {{v0}} pay review done on {{v1}}", { v0: year(s), v1: shortDate(s, done.day!) })}</b>
              <span className="small">
                {tr("{{v0}}. The next review opens in January {{v1}}.", {
                  v0: done.n ? tr("{{n}} raises, +{{v1}} a month", { n: done.n, v1: fmt$(done.cost ?? 0) }) : tr("No raises this year"),
                  v1: year(s) + 1,
                })}
              </span>
              <span className="dim tiny">
                {tr(
                  "The table below shows what next year's plan would look like at today's pay. Off-cycle raises for one person: open their card.",
                )}
              </span>
            </div>
          ) : (
            <button className="btn primary" disabled={!rows.some((r) => r.pct > 0)} onClick={apply}>
              {tr("Run the {{v0}} pay review: {{length}} raises · +{{v2}}/month", {
                v0: year(s),
                length: rows.filter((r) => r.pct > 0).length,
                v2: fmt$(cost),
              })}
            </button>
          )}
        </div>
        <div className="card stack" style={{ gap: 6 }}>
          <h3>{tr("Merit matrix")}</h3>
          <SortableTable className="table">
            <thead>
              <tr>
                <th>{tr("Performance ↓ · position →")}</th>
                {MERIT.comp.map((c) => (
                  <th key={c} className="r">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...MERIT.perf].reverse().map((pf, ri) => {
                const i = MERIT.perf.length - 1 - ri;
                return (
                  <tr key={pf}>
                    <td>{pf}</td>
                    {MERIT.grid[i].map((v, j) => (
                      <td key={j} className="r num">
                        {(Math.round(v * plan.scale * 2) / 2).toFixed(1)}%
                        <span className="dim tiny"> ({rows.filter((r) => r.perf === i && r.comp === j).length})</span>
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </SortableTable>
          {plan.across > 0.05 && (
            <span className="small warn">
              {tr(
                "The matrix can only use part of a {{budget}}% budget ({{v1}}): the other {{v2}}% goes to everyone but low performers, as a general increase.",
                {
                  budget,
                  v1: plan.scale >= 3 ? tr("it's capped at ×3") : tr("most people are already high in their range"),
                  v2: plan.across.toFixed(1),
                },
              )}
            </span>
          )}
          <span className="dim tiny">
            {tr(
              'Base grid (WorldatWork practice) scaled ×{{v0}} to fit the budget. Performance = output against peers in the same department (with fewer than 3 peers: "Solid"). Position = percentile in their market range. In brackets: people in each cell.',
              { v0: plan.scale.toFixed(2) },
            )}
          </span>
        </div>
      </div>
      <div className="card stack" style={{ gap: 6 }}>
        <h3>{tr("Proposed raises")}</h3>
        <SortableTable className="table">
          <thead>
            <tr>
              <th>{tr("Person")}</th>
              <th>{tr("Performance")}</th>
              <th className="r">{tr("Now")}</th>
              <th className="r">{tr("Position")}</th>
              <th className="r">{tr("Raise")}</th>
              <th className="r">{tr("New salary")}</th>
              <th className="r">{tr("New position")}</th>
              <th className="r">{tr("Cost/mo")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const ns = raiseTarget(r.p.salary, r.pct),
                npc = percentileIn(ns, r.med, r.p.level, isManagement(r.p.track, r.p.level));
              return (
                <tr key={r.p.id}>
                  <td>
                    <button className="linkbtn" onClick={() => openPerson(r.p.id)}>
                      <Flag cc={r.p.cc} /> {tx(r.p.name)}
                    </button>
                    <div className="dim tiny">{titleOf(r.p)}</div>
                  </td>
                  <td>
                    <Pill k={r.perf >= 3 ? "good" : r.perf === 0 ? "warn" : ""}>{MERIT.perf[r.perf]}</Pill>
                  </td>
                  <td data-sort={r.p.salary} className="r num">
                    {fmt$(r.p.salary)}
                  </td>
                  <td className="r num">
                    {P(r.pc)}
                    {r.red && (
                      <div className="tiny warn" title={tr("Paid more than 20% over the market median: above the top of the range")}>
                        {tr("above range: no raise")}
                      </div>
                    )}
                  </td>
                  <td className="r">
                    <input
                      type="number"
                      step={0.5}
                      min={0}
                      max={40}
                      value={r.pct}
                      onChange={(e) => setEdit({ ...edit, [r.p.id]: Math.max(0, +e.target.value) })}
                      style={{ width: 64 }}
                      aria-label={tr("Raise for {{name}}, %", { name: r.p.name })}
                    />
                    %
                  </td>
                  <td data-sort={ns} className="r num">
                    {fmt$(ns)}
                  </td>
                  <td className={"r num " + (npc < 0.25 ? "warn" : "")}>{P(npc)}</td>
                  <td className="r num">+{fmt$(ns - r.p.salary)}</td>
                </tr>
              );
            })}
          </tbody>
        </SortableTable>
      </div>
    </div>
  );
}

/* ---------------- Where to hire ---------------- */
export function Where({ s }: { s: GameState }) {
  const [role, setRole] = useState("backend"),
    [lvl, setLvl] = useState(1);
  const y = year(s),
    list = hireCost(s, role, lvl, (cc, emp) => (emp ? ssRate(cc, y) : 0));
  const home = homeCc(s),
    es = list.find((x) => x.cc === home)!,
    max = Math.max(...list.map((x) => x.total));
  return (
    <div className="card stack" style={{ gap: 8 }}>
      <div className="row between" style={{ flexWrap: "wrap", gap: 8 }}>
        <h3>{tr("Monthly cost of a {{v0}} {{v1}}", { v0: LV[lvl].toLowerCase(), v1: roleOf(role as never).l.toLowerCase() })}</h3>
        <div className="row" style={{ gap: 6 }}>
          <select aria-label={tr("Role")} value={role} onChange={(e) => setRole(e.target.value)} style={{ width: "auto" }}>
            {rolesIn(ROLE_OPTIONS, year(s)).map((r) => (
              <option key={r.id} value={r.id}>
                {tx(r.l)}
              </option>
            ))}
          </select>
          <div className="seg wrap" role="group" aria-label={tr("Level")}>
            {LV.map((l, i) => (
              <button key={l} aria-pressed={lvl === i} onClick={() => setLvl(i)}>
                {l}
              </button>
            ))}
          </div>
        </div>
      </div>
      <SortableTable className="table">
        <thead>
          <tr>
            <th>{tr("Country")}</th>
            <th>{tr("As")}</th>
            <th>{tr("Market")}</th>
            <th className="r">{tr("Salary")}</th>
            <th className="r">{tr("Employer costs")}</th>
            <th style={{ width: "28%" }}>{tr("Total")}</th>
            <th className="r">{tr("vs {{country}}", { country: countryLabel(home) })}</th>
          </tr>
        </thead>
        <tbody>
          {list.map((x) => (
            <tr key={x.cc}>
              <td>
                <Flag cc={x.cc} /> {tx(CNAME[x.cc] ?? x.cc)}
              </td>
              <td className="small mute">{tx(x.how)}</td>
              <td>
                <Pill k={x.heat.k}>{tx(x.heat.l)}</Pill>
              </td>
              <td data-sort={x.pay} className="r num">
                {fmt$(x.pay)}
              </td>
              <td className="r num dim">{x.ss ? `+${Math.round(x.ss * 100)}%` : tr("none")}</td>
              <td>
                <div className="row" style={{ gap: 6, flexWrap: "nowrap" }}>
                  <div style={{ flex: 1, height: 8, background: "var(--line)", borderRadius: 4 }}>
                    <i
                      style={{
                        display: "block",
                        height: 8,
                        width: `${(x.total / max) * 100}%`,
                        background: x.cc === home ? "var(--acc)" : "var(--info)",
                        borderRadius: 4,
                      }}
                    />
                  </div>
                  <b className="num">{fmt$(x.total)}</b>
                </div>
              </td>
              <td className={"r num " + (x.total < es.total ? "good" : "bad")}>{pct(x.total / es.total - 1)}</td>
            </tr>
          ))}
        </tbody>
      </SortableTable>
      <span className="dim tiny">
        {tr(
          "Employer costs = social security where they'd be your employee (an office of yours in that country, or {{home}}). Remote people abroad work as contractors and invoice you, so none. Cheaper isn't free: remote people learn less from mentors, and hot markets bring fewer applicants.",
          { home: countryLabel(home) },
        )}
      </span>
    </div>
  );
}
