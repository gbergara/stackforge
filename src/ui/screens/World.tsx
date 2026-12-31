import { say } from "../../i18n/messages";
import { SortableTable, type TableSort } from "../SortableTable";
import { numLoc } from "../../engine/core";
import { tr, perLang, tx } from "../../i18n";
// [M111, M112] World ranking: your path from startup to megacorp, the league table, and the race for #1.
import { useMemo, useState } from "react";
import type { GameState } from "../../engine";
import { mrr } from "../../engine/ledger";
import { badges, fmtRank, fmtRev, league, MILESTONES, STAGES, type League, type RankRow, type StageNeed } from "../../engine/ranking";
import { MEGAS } from "../../engine/data/megacorps";
import { CATS } from "../../engine/data/categories";
import { Bar, Chart, Kpi, Pill, Seg, CardModal, Tabs, useDeepTab, type Props } from "../kit";
import { Acquire } from "./Acquire";
import { Legacy } from "../legacy";
import { Flag, Flags } from "../face";
import { CNAME } from "../../engine/data/people";

type Metric = "rev" | "heads" | "products" | "users" | "value" | "growth";
const METRICS: [Metric, string][] = perLang(() => [
  ["rev", tr("Revenue")],
  ["value", tr("Market value")],
  ["heads", tr("Employees")],
  ["users", tr("Users")],
  ["products", tr("Products")],
  ["growth", tr("Growth")],
]);
type View = "near" | "top" | "giants" | "country" | "markets";
const fmtN = (v: number) =>
  v >= 1e9
    ? `${(v / 1e9).toFixed(1)}B`
    : v >= 1e6
      ? `${(v / 1e6).toFixed(1)}M`
      : v >= 1e4
        ? `${Math.round(v / 1000)}k`
        : Math.round(v).toLocaleString(numLoc());
const fmtG = (g: number) => {
  const k = Math.round(g * 100);
  return k === 0 ? "±0%" : `${k > 0 ? "+" : "−"}${Math.abs(k)}%`;
};
const cell = (m: Metric, x: RankRow) => (m === "rev" || m === "value" ? fmtRev(x[m]) : m === "growth" ? fmtG(x.growth) : fmtN(x[m]));
const yrOf = (s0: string, d: number) => new Date(+new Date(s0) + d * 864e5).getFullYear();

function Move({ now, was }: { now: number; was?: number }) {
  if (!was) return <span className="dim tiny">–</span>;
  const d = was - now;
  if (!d) return <span className="dim tiny">–</span>;
  return (
    <span
      className={"tiny " + (d > 0 ? "good" : "bad")}
      title={tr("{{v0}} {{v1}} since last month", { v0: d > 0 ? tr("Up") : tr("Down"), v1: Math.abs(d).toLocaleString(numLoc()) })}
    >
      {d > 0 ? "▲" : "▼"}
      {fmtN(Math.abs(d))}
    </span>
  );
}

/** How a stage's target is written, and how far along you are. */
function figure(n: StageNeed, v: number) {
  if (n.kind === "money") return fmtRev(v);
  if (n.kind === "part") return `${Math.round(v * 100)}%`;
  if (n.kind === "rank") return v ? fmtRank(v) : "–";
  if (n.kind === "yes") return v ? tr("done") : tr("not yet");
  return Math.round(v).toLocaleString(numLoc());
}
const reach = (n: StageNeed) => (n.kind === "rank" ? (n.now ? n.target / n.now : 0) : n.now / n.target);

function GrowthProgress({ s, jobs, sales }: { s: GameState } & League["growth"]) {
  const start = s.monthly.at(-37),
    end = s.monthly.at(-1);
  const rate = (v: number) => (v * 100).toLocaleString(numLoc(), { maximumFractionDigits: 2 });
  return (
    <div className="stack small" style={{ gap: 6 }}>
      <b>{tr("Start with at least 10 employees and grow employment or revenue by more than 20% per year over three years.")}</b>
      {start?.heads == null ? (
        <span>
          {s.monthly.length < 37
            ? tr("Waiting for three years of history · {{months}} of 36 months recorded.", { months: Math.max(0, s.monthly.length - 1) })
            : tr("The employee count from three years ago is missing.")}
        </span>
      ) : (
        <span>
          {start.heads < 10
            ? tr(
                "Not eligible yet. Three years ago you had {{n}} employees, fewer than the required 10. The starting month moves forward each month.",
                { n: start.heads },
              )
            : tr("Starting requirement met with {{n}} employees three years ago.", { n: start.heads })}
        </span>
      )}
      {jobs != null && (
        <span>
          {tr("Employees: {{from}} → {{to}} · {{rate}}% annualized growth", { from: start?.heads, to: end?.heads, rate: rate(jobs) })}
        </span>
      )}
      <span>
        {sales != null
          ? tr("Revenue: {{rate}}% annualized growth", { rate: rate(sales) })
          : s.monthly.length < 48
            ? tr("Revenue needs two full years of sales ending three years apart · {{n}} of 48 months recorded.", { n: s.monthly.length })
            : tr("Revenue growth is unavailable because the starting year had no sales.")}
      </span>
    </div>
  );
}

/** Freelancer → Startup → Scale-up → Mid-size → Corporation → Multinational → Megacorp → World #1. */
export function Path({ s, x }: { s: GameState; x: League }) {
  const cur = STAGES[x.stage],
    next = STAGES[cur.k + 1],
    peak = s.world?.stage ?? cur.k;
  return (
    <div className="card stack" style={{ gap: 10, marginBottom: 14 }}>
      <div className="row between">
        <div>
          <h3>{tr("Your path")}</h3>
          <a className="alink small" href="#engine?model=ranking">
            {tr("How stages are calculated")} →
          </a>
        </div>
        <div className="row" style={{ gap: 6 }}>
          {badges(x).map(([l, ok, t]) => (
            <Pill key={l} k={ok ? "good" : ""} title={t}>
              {ok ? "★ " : ""}
              {l}
            </Pill>
          ))}
        </div>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: `repeat(${STAGES.length}, minmax(0, 1fr))`, gap: 4 }}>
        {STAGES.map((st) => {
          const done = st.k <= cur.k,
            here = st.k === cur.k;
          return (
            <div
              key={st.id}
              title={tx(st.d)}
              style={{
                padding: "8px 6px",
                borderRadius: 8,
                textAlign: "center",
                border: "1px solid var(--line)",
                background: here ? "var(--acc)" : done ? "var(--good-soft)" : "transparent",
                color: here ? "var(--acc-ink)" : done ? "var(--good)" : "var(--mute)",
                fontWeight: here ? 700 : 500,
                fontSize: 12.5,
              }}
            >
              <div style={{ fontSize: 10.5 }}>{st.k}</div>
              {say(st.l)}
              {st.k <= peak && !done ? <div className="tiny">{tr("reached before")}</div> : null}
            </div>
          );
        })}
      </div>
      <div className="small">
        <b>{tx(cur.l)}</b>: {tx(cur.d)}
      </div>
      {next && (
        <div className="stack" style={{ gap: 6 }}>
          <div className="small mute">
            {tr("Next:")} <b>{tx(next.l)}</b>
            {next.staffOrBoth ? tr(" (meet the staff target or exceed both financial limits)") : ""}
          </div>
          {next.id === "scaleup" ? (
            <GrowthProgress s={s} {...x.growth} />
          ) : (
            x.needs.map((n) => (
              <div key={n.label.key} className="row small" style={{ gap: 10 }}>
                <span style={{ minWidth: 240 }}>{say(n.label)}</span>
                <div style={{ flex: 1, maxWidth: 320 }}>
                  <Bar v={Math.max(0, Math.min(100, reach(n) * 100))} c={n.met ? "var(--good)" : "var(--acc)"} />
                </div>
                <span className="num mute">
                  {n.met ? "✓ " : ""}
                  {figure(n, n.now)} / {n.strict ? "> " : ""}
                  {figure(n, n.target)}
                </span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}

export function World({ s, go }: Props) {
  const w = s.world;
  const [order, setOrder] = useState<TableSort>();
  const [metric, setMetric] = useState<Metric>("rev");
  const [view, setView] = useState<View>("near");
  const [open, setOpen] = useState<RankRow | null>(null);
  const [tab, setTab] = useDeepTab<"league" | "buy" | "legacy">("world", "league");
  // biome-ignore lint/correctness/useExhaustiveDependencies: the game state is one object changed in place (store.ts), so the memo is keyed on fields that change; the day, the firms and the months closed
  const all = useMemo(() => league(s), [s.day, s.world?.firms.length, s.monthly.length]);
  const rows = all.rows;
  if (!s.company || !w)
    return (
      <>
        <div className="head">
          <div>
            <div className="eyebrow">{tr("The world's software companies")}</div>
            <h1>{tr("Ranking")}</h1>
          </div>
        </div>
        <div className="card">
          <p className="mute">
            {tr(
              "Register your business to enter the world ranking: every software and IT-services company, ranked by revenue over the last 12 months. The path goes from startup to megacorp; the goal is to become the world's #1 and stay there.",
            )}
          </p>
          <button className="btn" onClick={() => go("company")}>
            {tr("Register a business")}
          </button>
        </div>
      </>
    );

  const me = rows.find((x) => x.me)!,
    rank = me.rank,
    myCc = me.cc;
  const myCats = new Set(s.products.filter((p) => p.stage !== "dev").map((p) => p.cat));
  const ch = all.chase,
    ahead = ch?.next,
    lastM = w.rankHist.length > 1 ? w.rankHist[w.rankHist.length - 2][1] : 0,
    y0 = w.ly?.me;
  const fightOf = (id: string) => {
    const f = w.firms.find((x) => x.id === id)?.fight ?? w.mega?.[id]?.fight;
    return f != null && s.day < f ? f : null;
  };

  // which rows to show (sorted by the chosen metric; ranks stay revenue ranks)
  const sortBy = (xs: RankRow[]) => (metric === "rev" ? xs : [...xs].sort((a, b) => b[metric] - a[metric]));
  let list: (RankRow | null)[];
  if (view === "top") list = sortBy(rows.filter((x) => x.rank <= 100 || x.me));
  else if (view === "giants") list = sortBy(rows.filter((x) => x.giant || x.me));
  else if (view === "country") list = sortBy(rows.filter((x) => x.cc === myCc));
  else if (view === "markets")
    list = sortBy(
      rows.filter(
        (x) =>
          x.me ||
          (x.rival && [...myCats].some((c) => CATS[c].l === x.rival)) ||
          (x.giant && (s.rivals ?? []).some((r) => r.parent === x.id && myCats.has(r.cat) && r.gone == null)),
      ),
    );
  else {
    const top = rows.slice(0, 5),
      around = rows.filter((x) => Math.abs(x.rank - rank) <= 5);
    const near = [...around, ...all.around].sort((a, b) => a.rank - b.rank);
    list = near[0] && near[0].rank > 6 ? [...top, null, ...near] : [...rows.slice(0, Math.max(10, rank + 5))];
  }

  const rh = w.rankHist.slice(-160),
    tp = (w.top ?? []).slice(-160);
  const done = new Set(w.seen),
    reached = (k: number) => (k > 0 ? (w.best && w.best <= k) || done.has(k) : done.has(k));

  return (
    <>
      <div className="head">
        <div>
          <div className="eyebrow">{tr("Every software and IT-services company in the world · by revenue, last 12 months")}</div>
          <h1>{tr("Ranking")}</h1>
        </div>
        <div className="row small mute">
          {tr("World industry {{v0}} a year · software valued at {{v1}}× sales", {
            v0: fmtRev(all.world),
            v1: all.multiple.toFixed(1),
          })}
        </div>
      </div>

      <Tabs
        tabs={[
          ["league", tr("World league")],
          ["buy", tr("Buy companies{{v0}}", { v0: (w.deals?.length ?? 0) ? ` (${w.deals!.length})` : "" })],
          ["legacy", s.saleCo ? tr("Your legacy · offer!") : tr("Your legacy")],
        ]}
        cur={tab}
        set={setTab}
      />
      {tab === "legacy" ? (
        <Legacy s={s} />
      ) : tab === "buy" ? (
        <Acquire s={s} />
      ) : (
        <>
          <div className="hero">
            <div className="card stack" style={{ gap: 10 }}>
              <div className="row" style={{ gap: 18, alignItems: "center" }}>
                <div
                  style={{
                    fontSize: rank > 99999 ? 34 : 46,
                    fontWeight: 800,
                    lineHeight: 1,
                    color: rank === 1 ? "var(--good)" : undefined,
                  }}
                >
                  {fmtRank(rank)}
                </div>
                <div className="stack" style={{ gap: 4 }}>
                  <b>
                    {tx(me.name)} <Flag cc={myCc} />
                  </b>
                  <div className="small mute">
                    {tr("{{v0}} in the last 12 months · {{v1}} on the year before · {{v2}} people", {
                      v0: fmtRev(me.rev),
                      v1: fmtG(me.growth),
                      v2: me.heads.toLocaleString(numLoc()),
                    })}
                  </div>
                  <div className="row small" style={{ gap: 10, flexWrap: "wrap" }}>
                    <span>
                      {tr("Last month:")} <Move now={rank} was={lastM || undefined} />
                    </span>
                    <span>
                      {tr("Since January:")} {y0 ? <Move now={rank} was={y0} /> : <span className="dim">–</span>}
                    </span>
                    <span>
                      {tr("Best:")} <b>{fmtRank(w.best || rank)}</b>
                    </span>
                    {(w.m1 ?? 0) > 0 && (
                      <span>
                        {tr("Months at #1:")} <b>{w.m1}</b>
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                {MILESTONES.map(([k, l]) => (
                  <Pill key={k} k={reached(k) ? "good" : ""} title={reached(k) ? tr("Reached") : tr("Not yet")}>
                    {reached(k) ? "✓ " : ""}
                    {tx(l)}
                  </Pill>
                ))}
              </div>
            </div>
            <div className="card stack" style={{ gap: 8 }}>
              {ch && rank === 1 ? (
                <>
                  <h3>{tr("Defend #1")}</h3>
                  {ahead ? (
                    <p className="small">
                      {tr("Closest challenger:")} <b>{tx(ahead.name)}</b>{" "}
                      {tr("with {{v0}} ({{v1}} a year). Your lead:", { v0: fmtRev(ahead.rev), v1: fmtG(ahead.growth) })}{" "}
                      <b>{fmtRev(ch.gap)}</b>.{" "}
                      {ahead.growth > me.growth ? (
                        <span className="bad">{tr("They grow faster than you.")}</span>
                      ) : (
                        <span className="good">{tr("You grow faster: the lead widens.")}</span>
                      )}
                    </p>
                  ) : null}
                </>
              ) : ch && ahead ? (
                <>
                  <h3>{tr("Next to pass")}</h3>
                  <p className="small">
                    <b>
                      {fmtRank(ahead.rank)} {tx(ahead.name)}
                    </b>{" "}
                    {ahead.cc && <Flag cc={ahead.cc} />}
                    {ahead.rival ? <> {tr("· your rival in {{rival}}", { rival: ahead.rival })}</> : null}
                    {tr(": {{v0}} a year.", { v0: fmtRev(ahead.rev) })}
                  </p>
                  <p className="small">
                    {tr("Gap:")} <b>{fmtRev(ch.gap)}</b>.{" "}
                    {ch.months != null ? (
                      <span className="good">
                        {tr("At today's growth you pass them in ≈{{v0}} months.", { v0: Math.max(1, Math.round(ch.months)) })}
                      </span>
                    ) : (
                      <span className="warn">{tr("You're not catching up yet: grow revenue faster than ≈8% a year.")}</span>
                    )}
                  </p>
                  {fightOf(ahead.id) && <p className="small bad">{tr("They're fighting back for a while: price cuts and marketing.")}</p>}
                  {(() => {
                    const t100 = rows.find((x) => x.rank === 100),
                      t1 = rows[0];
                    return (
                      <p className="small mute">
                        {tr("To reach the top 100: {{v0}} a year. The #1, {{name}}, makes {{v2}}: {{v3}}× you.", {
                          v0: t100 ? fmtRev(t100.rev) : "–",
                          name: t1.name,
                          v2: fmtRev(t1.rev),
                          v3: fmtN(t1.rev / Math.max(1, me.rev)),
                        })}
                      </p>
                    );
                  })()}
                </>
              ) : null}
              <p className="tiny dim">
                {tr(
                  "Ways up: win bigger markets (Products → Market research), more and bigger client work, raise money and hire, enter growing categories early, expand to more countries. Giants fight back when you get close.",
                )}
              </p>
            </div>
          </div>

          <Path s={s} x={all} />
          <p
            className="small mute"
            style={{ margin: "0 0 6px" }}
            title={tr("Investors value you on ARR (recurring revenue × 12); the ranking uses all revenue in the last 12 closed months")}
          >
            {tr("Your ARR (MRR × 12):")} <b className="num">{fmtRev(mrr(s) * 12)}</b>
            {tr(
              ". Revenue in the ranking is everything you earned in the last 12 closed months, client work and one-offs included. Funding rounds look at ARR: see Finance → Investors.",
            )}
          </p>
          <div className="kpis" style={{ marginBottom: 14 }}>
            {METRICS.map(([m, l]) => {
              const better = rows.filter((x) => x[m] > me[m]).length;
              return (
                <Kpi
                  key={m}
                  l={`${l}`}
                  v={cell(m, me)}
                  sub={
                    better < 300
                      ? tr("{{v0}} in the world", { v0: fmtRank(better + 1) })
                      : tr("top {{v0}}% of the {{length}} big names", {
                          v0: Math.round(Math.min(100, (better / Math.max(1, rows.length)) * 100)),
                          length: rows.length,
                        })
                  }
                  onClick={() => setMetric(m)}
                />
              );
            })}
          </div>

          <div className="grid g2" style={{ marginBottom: 14 }}>
            <div className="card">
              <h3>{tr("Your rank over time")}</h3>
              {rh.length > 1 ? (
                <Chart
                  h={140}
                  fmt={(v) => fmtRank(Math.pow(10, -v))}
                  series={[{ v: rh.map((x) => -Math.log10(Math.max(1, x[1]))), c: "var(--acc)", name: tr("Rank") }]}
                  xl={(i) => String(yrOf(s.start, rh[i]?.[0] ?? 0))}
                />
              ) : (
                <p className="small mute">{tr("Updates at each month end.")}</p>
              )}
              <p className="tiny dim">{tr("Log scale: from #100,000 to #10,000 is as far as from #100 to #10.")}</p>
            </div>
            <div className="card">
              <h3>{tr("Revenue: you vs the #1")}</h3>
              {tp.length > 1 ? (
                <Chart
                  h={140}
                  fmt={(v) => fmtRev(Math.pow(10, v))}
                  series={[
                    { v: tp.map((x) => Math.log10(Math.max(1, x[2]))), c: "var(--warn)", name: "#1", dash: true },
                    { v: tp.map((x) => Math.log10(Math.max(1, x[1]))), c: "var(--good)", name: me.name, area: true },
                  ]}
                  xl={(i) => String(yrOf(s.start, tp[i]?.[0] ?? 0))}
                />
              ) : (
                <p className="small mute">{tr("Comes after a couple of month ends.")}</p>
              )}
              <p className="tiny dim">
                {tr("Log scale (each step ×10). Now: you {{v0}} · #1 {{v1}}.", { v0: fmtRev(me.rev), v1: fmtRev(rows[0].rev) })}
              </p>
            </div>
          </div>

          <div className="card pad0">
            <div className="row between" style={{ padding: "10px 12px", flexWrap: "wrap", gap: 8 }}>
              <Seg
                label={tr("Show")}
                cur={view}
                set={setView}
                opts={[
                  ["near", tr("Top & around you")],
                  ["top", tr("Top 100")],
                  ["giants", tr("Giants")],
                  ["country", `${tx(CNAME[myCc] ?? myCc)}`],
                  ["markets", tr("Your markets")],
                ]}
              />
              <Seg
                label={tr("Sort by")}
                cur={metric}
                set={(m) => {
                  setMetric(m);
                  setOrder(undefined);
                }}
                opts={METRICS}
              />
            </div>
            {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must take focus so keyboard users can scroll it (WCAG 2.1.1; axe scrollable-region-focusable) */}
            <div className="scroll" style={{ maxHeight: 560 }} tabIndex={0} role="region" aria-label={tr("Company ranking")}>
              <SortableTable
                className="table"
                order={order}
                onOrder={(next) => {
                  setOrder(next);
                  const selected = METRICS[next.column - 3];
                  if (selected) setMetric(selected[0]);
                }}
              >
                <thead>
                  <tr>
                    <th className="r">{tr("Rank")}</th>
                    <th></th>
                    <th>{tr("Company")}</th>
                    {METRICS.map(([m, l]) => (
                      <th key={m} className="r" style={{ cursor: "pointer", color: m === metric ? "var(--acc)" : undefined }}>
                        {l}
                      </th>
                    ))}
                    <th className="r">{tr("Founded")}</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((x, i) =>
                    x == null ? (
                      <tr key={"gap" + i}>
                        <td colSpan={10} className="dim tiny" style={{ textAlign: "center" }}>
                          ⋯ {rank > 1000 ? `${fmtN(rank - 11)} companies` : ""} ⋯
                        </td>
                      </tr>
                    ) : (
                      <tr
                        key={x.id}
                        onClick={() => setOpen(x)}
                        style={{
                          cursor: "pointer",
                          background: x.me ? "var(--acc-soft, rgba(80,120,255,.12))" : undefined,
                          fontWeight: x.me ? 700 : undefined,
                          opacity: x.synth ? 0.75 : 1,
                        }}
                      >
                        <td data-sort={x.rank} className="r num">
                          {x.rank.toLocaleString(numLoc())}
                        </td>
                        <td>
                          <Move now={x.rank} was={w.lm?.[x.id]} />
                        </td>
                        <td data-sort={x.name}>
                          <div className="row" style={{ gap: 6 }}>
                            {x.cc && <Flag cc={x.cc} />}
                            <span>{tx(x.name)}</span>
                            {x.me && <Pill k="good">{tr("You")}</Pill>}
                            {x.giant && (
                              <Pill k="info" title={tx(MEGAS.find((m) => m.id === x.id)?.what ?? "")}>
                                {tr("giant")}
                              </Pill>
                            )}
                            {x.rival && <Pill title={tr("Competes with products in {{rival}}", { rival: x.rival })}>{x.rival}</Pill>}
                            {fightOf(x.id) && (
                              <Pill k="bad" title={tr("Fighting back against you")}>
                                {tr("fighting back")}
                              </Pill>
                            )}
                          </div>
                        </td>
                        {METRICS.map(([m]) => (
                          <td
                            key={m}
                            data-sort={x[m]}
                            className={"r num " + (m === "growth" ? (x.growth >= 0 ? "good" : "bad") : "")}
                            style={{ opacity: m === metric ? 1 : 0.8 }}
                          >
                            {cell(m, x)}
                          </td>
                        ))}
                        <td className="r num dim">{x.founded}</td>
                      </tr>
                    ),
                  )}
                  {!list.length && (
                    <tr>
                      <td colSpan={10} className="mute small">
                        {tr("No companies here yet.")}
                      </td>
                    </tr>
                  )}
                </tbody>
              </SortableTable>
            </div>
          </div>
          <p className="tiny dim" style={{ marginTop: 8 }}>
            {tr(
              "The giants follow the revenue arcs of real industry archetypes (names invented); a few hundred large firms grow by Gibrat's law; below them, hundreds of thousands of small firms follow Zipf's law, so your rank is exact for your revenue. Your market rivals are in the table at their real size; giants' products count toward the giant. Market value = revenue × the era's software multiple, higher with growth. Formulas: Engine → World ranking.",
            )}
          </p>
          {open && <FirmCard s={s} x={open} rows={rows} close={() => setOpen(null)} />}
        </>
      )}
    </>
  );
}

function FirmCard({ s, x, rows, close }: { s: GameState; x: RankRow; rows: RankRow[]; close: () => void }) {
  const f = s.world?.firms.find((y) => y.id === x.id),
    rv = s.rivals?.find((y) => y.id === x.id),
    mg = MEGAS.find((m) => m.id === x.id),
    me = rows.find((r) => r.me);
  const kids = mg ? (s.rivals ?? []).filter((r) => r.parent === mg.id && r.gone == null) : [];
  const hist = f?.hist ?? (x.me ? (s.world?.top ?? []).slice(-24).map((t) => t[1]) : (rv?.hist?.slice(-24).map((h) => h[1]) ?? []));
  return (
    <CardModal title={`${fmtRank(x.rank)} ${tx(x.name)}`} close={close}>
      <div className="stack" style={{ gap: 10 }}>
        <div className="row small" style={{ gap: 8, flexWrap: "wrap" }}>
          {x.cc && (
            <>
              <Flag cc={x.cc} />
              <span>
                {x.city ? `${x.city}, ` : ""}
                {tx(CNAME[x.cc] ?? x.cc)}
              </span>
            </>
          )}
          <span className="mute">{tr("founded {{y}}", { y: x.founded })}</span>
          {x.rival && <Pill>{tr("Your rival in {{rival}}", { rival: x.rival })}</Pill>}
          {x.me && <Pill k="good">{tr("You")}</Pill>}
          {mg && <Pill k="info">{tr("giant")}</Pill>}
        </div>
        {(x.offices?.length ?? 0) > 1 && (
          <p className="small">
            {tr("Offices in {{n}} countries", { n: x.offices!.length })}: <Flags list={x.offices!} max={12} />
          </p>
        )}
        {mg && <p className="small">{tx(mg.what)}.</p>}
        {kids.length > 0 && (
          <p className="small">
            {tr("In your game's markets:")} {kids.map((k) => `${tx(k.name)} (${tr(CATS[k.cat].l)}, ${fmtN(k.users)} users)`).join(" · ")}
          </p>
        )}
        <div className="kpis">
          {METRICS.map(([m, l]) => (
            <Kpi
              key={m}
              l={l}
              v={cell(m, x)}
              sub={me && !x.me && m !== "growth" ? tr("{{v0}}× yours", { v0: fmtN(x[m] / Math.max(1, me[m])) }) : undefined}
            />
          ))}
        </div>
        {hist.length > 1 && (
          <div>
            <div className="small mute">{tr("{{v0}}, recent months", { v0: rv && !f ? tr("Users") : tr("Revenue a year") })}</div>
            <Chart h={110} zero fmt={rv && !f ? fmtN : fmtRev} series={[{ v: hist, c: "var(--acc)", name: x.name, area: true }]} />
          </div>
        )}
        {x.synth && (
          <p className="tiny dim">
            {tr("One of the many small companies around your size: sized from Zipf's law, not simulated one by one.")}
          </p>
        )}
        {!x.me && me && (
          <p className="small">
            {x.rev > me.rev
              ? tr("They make {{v0}} a year more than you.", { v0: fmtRev(x.rev - me.rev) })
              : tr("You make {{v0}} a year more than they do.", { v0: fmtRev(me.rev - x.rev) })}
          </p>
        )}
      </div>
    </CardModal>
  );
}
