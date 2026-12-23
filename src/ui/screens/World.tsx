// [M111, M112] World ranking: your path from startup to megacorp, the league table, and the race for #1.
import { useMemo, useState } from "react";
import { dateOf, type GameState } from "../../engine";
import { mrr } from "../../engine/ledger";
import { ranking, chase, neighbours, fmtRev, fmtRank, MILESTONES, psMultiple, worldRevenue, STAGES, BADGES, stageMetrics, stageOf, type RankRow } from "../../engine/ranking";
import { MEGAS } from "../../engine/data/megacorps";
import { CATS } from "../../engine/data/categories";
import { Bar, Chart, Kpi, Pill, Seg, CardModal, Tabs, useDeepTab, type Props } from "../kit";
import { Acquire } from "./Acquire";
import { Flag } from "../face";
import { CNAME } from "../../engine/data/people";

type Metric = "rev" | "heads" | "products" | "users" | "value" | "growth";
const METRICS: [Metric, string][] = [["rev", "Revenue"], ["value", "Market value"], ["heads", "Employees"], ["users", "Users"], ["products", "Products"], ["growth", "Growth"]];
type View = "near" | "top" | "giants" | "country" | "markets";
const fmtN = (v: number) => (v >= 1e9 ? `${(v / 1e9).toFixed(1)}B` : v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1e4 ? `${Math.round(v / 1000)}k` : Math.round(v).toLocaleString("en-US"));
const fmtG = (g: number) => `${g >= 0 ? "+" : "−"}${Math.abs(Math.round(g * 100))}%`;
const cell = (m: Metric, x: RankRow) => (m === "rev" || m === "value" ? fmtRev(x[m]) : m === "growth" ? fmtG(x.growth) : fmtN(x[m]));
const yrOf = (s0: string, d: number) => new Date(+new Date(s0) + d * 864e5).getFullYear();

function Move({ now, was }: { now: number; was?: number }) {
  if (!was) return <span className="dim tiny">–</span>;
  const d = was - now;
  if (!d) return <span className="dim tiny">–</span>;
  return <span className={"tiny " + (d > 0 ? "good" : "bad")} title={`${d > 0 ? "Up" : "Down"} ${Math.abs(d).toLocaleString("en-US")} since last month`}>{d > 0 ? "▲" : "▼"}{fmtN(Math.abs(d))}</span>;
}

/** Freelancer → Startup → Scale-up → Mid-size → Corporation → Multinational → Megacorp → World #1. */
function Path({ s, rows }: { s: GameState; rows: RankRow[] }) {
  const m = stageMetrics(s, rows), cur = stageOf(s, m), next = STAGES[cur.k + 1], peak = s.world?.stage ?? cur.k;
  return <div className="card stack" style={{ gap: 10, marginBottom: 14 }}>
    <div className="row between"><h3>Your path</h3><div className="row" style={{ gap: 6 }}>{BADGES(m).map(([l, ok, t]) => <Pill key={l} k={ok ? "good" : ""} title={t}>{ok ? "★ " : ""}{l}</Pill>)}</div></div>
    <div style={{ display: "grid", gridTemplateColumns: `repeat(${STAGES.length}, minmax(0, 1fr))`, gap: 4 }}>
      {STAGES.map((st) => { const done = st.k <= cur.k, here = st.k === cur.k;
        return <div key={st.id} title={st.d} style={{ padding: "8px 6px", borderRadius: 8, textAlign: "center", border: "1px solid var(--line)", background: here ? "var(--acc)" : done ? "var(--good-soft)" : "transparent", color: here ? "#fff" : done ? "var(--good)" : "var(--mute)", fontWeight: here ? 700 : 500, fontSize: 12.5 }}>
          <div style={{ fontSize: 10.5, opacity: 0.8 }}>{st.k}</div>{st.l}{st.k <= peak && !done ? <div className="tiny">reached before</div> : null}</div>; })}
    </div>
    <div className="small"><b>{cur.l}</b>: {cur.d}</div>
    {next && <div className="stack" style={{ gap: 6 }}>
      <div className="small mute">Next: <b>{next.l}</b>{next.any ? " (any one of these)" : ""}</div>
      {next.need(m).map(([l, v, g, f]) => <div key={l} className="row small" style={{ gap: 10 }}><span style={{ minWidth: 240 }}>{l}</span><div style={{ flex: 1, maxWidth: 320 }}><Bar v={Math.min(100, (v / g) * 100)} c={v >= g ? "var(--good)" : "var(--acc)"} /></div><span className="num mute">{f(v)} / {f(g)}</span></div>)}
    </div>}
  </div>;
}

export function World({ s, go }: Props) {
  const w = s.world;
  const [metric, setMetric] = useState<Metric>("rev");
  const [view, setView] = useState<View>("near");
  const [open, setOpen] = useState<RankRow | null>(null);
  const [tab, setTab] = useDeepTab<"league" | "buy">("world", "league");
  const rows = useMemo(() => ranking(s), [s.day, s.world?.firms.length, s.monthly.length]);
  if (!s.company || !w) return <>
    <div className="head"><div><div className="eyebrow">The world's software companies</div><h1>Ranking</h1></div></div>
    <div className="card"><p className="mute">Register your business to enter the world ranking: every software and IT-services company, ranked by revenue over the last 12 months. The path goes from startup to megacorp; the goal is to become the world's #1 and stay there.</p>
      <button className="btn" onClick={() => go("company")}>Register a business</button></div></>;

  const me = rows.find((x) => x.me)!, rank = me.rank, myCc = me.cc;
  const myCats = new Set(s.products.filter((p) => p.stage !== "dev").map((p) => p.cat));
  const ch = chase(s, rows), lastM = w.rankHist.length > 1 ? w.rankHist[w.rankHist.length - 2][1] : 0, y0 = w.ly?.me;
  const fightOf = (id: string) => { const f = w.firms.find((x) => x.id === id)?.fight ?? w.mega?.[id]?.fight; return f != null && s.day < f ? f : null; };

  // which rows to show (sorted by the chosen metric; ranks stay revenue ranks)
  const sortBy = (xs: RankRow[]) => (metric === "rev" ? xs : [...xs].sort((a, b) => b[metric] - a[metric]));
  let list: (RankRow | null)[];
  if (view === "top") list = sortBy(rows.filter((x) => x.rank <= 100 || x.me));
  else if (view === "giants") list = sortBy(rows.filter((x) => x.mega || x.me));
  else if (view === "country") list = sortBy(rows.filter((x) => x.cc === myCc));
  else if (view === "markets") list = sortBy(rows.filter((x) => x.me || (x.rival && [...myCats].some((c) => CATS[c].l === x.rival)) || (x.mega && (s.rivals ?? []).some((r) => r.parent === x.id && myCats.has(r.cat) && r.gone == null))));
  else {
    const top = rows.slice(0, 5), around = rows.filter((x) => Math.abs(x.rank - rank) <= 5);
    const taken = new Set(around.map((x) => x.rank)), syn = rank > 300 ? neighbours(s, rank, 5, taken) : [];
    const near = [...around, ...syn].sort((a, b) => a.rank - b.rank);
    list = near[0] && near[0].rank > 6 ? [...top, null, ...near] : [...rows.slice(0, Math.max(10, rank + 5))];
  }

  const rh = w.rankHist.slice(-160), tp = (w.top ?? []).slice(-160);
  const done = new Set(w.seen), reached = (k: number) => (k > 0 ? (w.best && w.best <= k) || done.has(k) : done.has(k));
  const yf = dateOf(s).getFullYear() + dateOf(s).getMonth() / 12;

  return <>
    <div className="head"><div><div className="eyebrow">Every software and IT-services company in the world · by revenue, last 12 months</div><h1>Ranking</h1></div>
      <div className="row small mute">World industry {fmtRev(worldRevenue(s))} a year · software valued at {psMultiple(yf).toFixed(1)}× sales</div></div>

    <Path s={s} rows={rows} />
    <Tabs tabs={[["league", "World league"], ["buy", `Buy companies${(w.deals?.length ?? 0) ? ` (${w.deals!.length})` : ""}`]]} cur={tab} set={setTab} />
    {tab === "buy" ? <Acquire s={s} /> : <>

    <div className="hero">
      <div className="card stack" style={{ gap: 10 }}>
        <div className="row" style={{ gap: 18, alignItems: "center" }}>
          <div style={{ fontSize: rank > 99999 ? 34 : 46, fontWeight: 800, lineHeight: 1, color: rank === 1 ? "var(--good)" : undefined }}>{fmtRank(rank)}</div>
          <div className="stack" style={{ gap: 4 }}>
            <b>{me.name} <Flag cc={myCc} /></b>
            <div className="small mute">{fmtRev(me.rev)} in the last 12 months · {fmtG(me.growth)} on the year before · {me.heads.toLocaleString("en-US")} people</div>
            <div className="row small" style={{ gap: 10, flexWrap: "wrap" }}>
              <span>Last month: <Move now={rank} was={lastM || undefined} /></span>
              <span>Since January: {y0 ? <Move now={rank} was={y0} /> : <span className="dim">–</span>}</span>
              <span>Best: <b>{fmtRank(w.best || rank)}</b></span>
              {(w.m1 ?? 0) > 0 && <span>Months at #1: <b>{w.m1}</b></span>}
            </div>
          </div>
        </div>
        <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>{MILESTONES.map(([k, l]) => <Pill key={k} k={reached(k) ? "good" : ""} title={reached(k) ? "Reached" : "Not yet"}>{reached(k) ? "✓ " : ""}{l}</Pill>)}</div>
      </div>
      <div className="card stack" style={{ gap: 8 }}>
        {ch && ch.rank === 1 && "next" in ch ? <>
          <h3>Defend #1</h3>
          {ch.next ? <p className="small">Closest challenger: <b>{ch.next.name}</b> with {fmtRev(ch.next.rev)} ({fmtG(ch.next.growth)} a year). Your lead: <b>{fmtRev(ch.lead)}</b>. {ch.next.growth > me.growth ? <span className="bad">They grow faster than you.</span> : <span className="good">You grow faster: the lead widens.</span>}</p> : null}
        </> : ch && "up" in ch && ch.up ? <>
          <h3>Next to pass</h3>
          <p className="small"><b>{fmtRank(ch.up.rank)} {ch.up.name}</b> {ch.up.cc && <Flag cc={ch.up.cc} />}{ch.up.rival ? <> · your rival in {ch.up.rival}</> : null}: {fmtRev(ch.up.rev)} a year.</p>
          <p className="small">Gap: <b>{fmtRev(ch.gap)}</b>. {Number.isFinite(ch.months) ? <span className="good">At today's growth you pass them in ≈{Math.max(1, Math.round(ch.months))} months.</span> : <span className="warn">You're not catching up yet: grow revenue faster than ≈8% a year.</span>}</p>
          {fightOf(ch.up.id) && <p className="small bad">They're fighting back for a while: price cuts and marketing.</p>}
          {(() => { const t100 = rows.find((x) => x.rank === 100), t1 = rows[0]; return <p className="small mute">To reach the top 100: {t100 ? fmtRev(t100.rev) : "–"} a year. The #1, {t1.name}, makes {fmtRev(t1.rev)}: {fmtN(t1.rev / Math.max(1, me.rev))}× you.</p>; })()}
        </> : null}
        <p className="tiny dim">Ways up: win bigger markets (Products → Market research), more and bigger client work, raise money and hire, enter growing categories early, expand to more countries. Giants fight back when you get close.</p>
      </div>
    </div>

    <p className="small mute" style={{ margin: "0 0 6px" }} title="Investors value you on ARR (recurring revenue × 12); the ranking uses all revenue in the last 12 closed months">Your ARR (MRR × 12): <b className="num">{fmtRev(mrr(s) * 12)}</b>. Revenue in the ranking is everything you earned in the last 12 closed months, client work and one-offs included. Funding rounds look at ARR: see Finance → Investors.</p>
    <div className="kpis" style={{ marginBottom: 14 }}>
      {METRICS.map(([m, l]) => { const better = rows.filter((x) => x[m] > me[m]).length;
        return <Kpi key={m} l={`${l}`} v={cell(m, me)} sub={better < 300 ? `${fmtRank(better + 1)} in the world` : `top ${Math.round(Math.min(100, (better / Math.max(1, rows.length)) * 100))}% of the ${rows.length} big names`} onClick={() => setMetric(m)} />; })}
    </div>

    <div className="grid g2" style={{ marginBottom: 14 }}>
      <div className="card"><h3>Your rank over time</h3>
        {rh.length > 1 ? <Chart h={140} fmt={(v) => fmtRank(Math.pow(10, -v))} series={[{ v: rh.map((x) => -Math.log10(Math.max(1, x[1]))), c: "var(--acc)", name: "Rank" }]} xl={(i) => String(yrOf(s.start, rh[i]?.[0] ?? 0))} /> : <p className="small mute">Updates at each month end.</p>}
        <p className="tiny dim">Log scale: from #100,000 to #10,000 is as far as from #100 to #10.</p></div>
      <div className="card"><h3>Revenue: you vs the #1</h3>
        {tp.length > 1 ? <Chart h={140} fmt={(v) => fmtRev(Math.pow(10, v))} series={[{ v: tp.map((x) => Math.log10(Math.max(1, x[2]))), c: "var(--warn)", name: "#1", dash: true }, { v: tp.map((x) => Math.log10(Math.max(1, x[1]))), c: "var(--good)", name: me.name, area: true }]} xl={(i) => String(yrOf(s.start, tp[i]?.[0] ?? 0))} /> : <p className="small mute">Comes after a couple of month ends.</p>}
        <p className="tiny dim">Log scale (each step ×10). Now: you {fmtRev(me.rev)} · #1 {fmtRev(rows[0].rev)}.</p></div>
    </div>

    <div className="card pad0">
      <div className="row between" style={{ padding: "10px 12px", flexWrap: "wrap", gap: 8 }}>
        <Seg label="Show" cur={view} set={setView} opts={[["near", "Top & around you"], ["top", "Top 100"], ["giants", "Giants"], ["country", `${CNAME[myCc] ?? myCc}`], ["markets", "Your markets"]]} />
        <Seg label="Sort by" cur={metric} set={setMetric} opts={METRICS} />
      </div>
      <div className="scroll" style={{ maxHeight: 560 }}><table className="table"><thead><tr><th className="r">Rank</th><th></th><th>Company</th>{METRICS.map(([m, l]) => <th key={m} className="r" style={{ cursor: "pointer", color: m === metric ? "var(--acc)" : undefined }} onClick={() => setMetric(m)}>{l}{m === metric ? " ▾" : ""}</th>)}<th className="r">Founded</th></tr></thead><tbody>
        {list.map((x, i) => x == null ? <tr key={"gap" + i}><td colSpan={10} className="dim tiny" style={{ textAlign: "center" }}>⋯ {rank > 1000 ? `${fmtN(rank - 11)} companies` : ""} ⋯</td></tr> : <tr key={x.id} onClick={() => setOpen(x)} style={{ cursor: "pointer", background: x.me ? "var(--acc-soft, rgba(80,120,255,.12))" : undefined, fontWeight: x.me ? 700 : undefined, opacity: x.synth ? 0.75 : 1 }}>
          <td className="r num">{x.rank.toLocaleString("en-US")}</td>
          <td><Move now={x.rank} was={w.lm?.[x.id]} /></td>
          <td><div className="row" style={{ gap: 6 }}>{x.cc && <Flag cc={x.cc} />}<span>{x.name}</span>{x.me && <Pill k="good">You</Pill>}{x.mega && <Pill k="info" title={x.mega}>giant</Pill>}{x.rival && <Pill title={`Competes with products in ${x.rival}`}>{x.rival}</Pill>}{fightOf(x.id) && <Pill k="bad" title="Fighting back against you">fighting back</Pill>}</div></td>
          {METRICS.map(([m]) => <td key={m} className={"r num " + (m === "growth" ? (x.growth >= 0 ? "good" : "bad") : "")} style={{ opacity: m === metric ? 1 : 0.8 }}>{cell(m, x)}</td>)}
          <td className="r num dim">{x.founded}</td></tr>)}
        {!list.length && <tr><td colSpan={10} className="mute small">No companies here yet.</td></tr>}
      </tbody></table></div>
    </div>
    <p className="tiny dim" style={{ marginTop: 8 }}>The giants follow the revenue arcs of real industry archetypes (names invented); a few hundred large firms grow by Gibrat's law; below them, hundreds of thousands of small firms follow Zipf's law, so your rank is exact for your revenue. Your market rivals are in the table at their real size; giants' products count toward the giant. Market value = revenue × the era's software multiple, higher with growth. Formulas: Engine → World ranking.</p>
    {open && <FirmCard s={s} x={open} rows={rows} close={() => setOpen(null)} />}
    </>}
  </>;
}

function FirmCard({ s, x, rows, close }: { s: GameState; x: RankRow; rows: RankRow[]; close: () => void }) {
  const f = s.world?.firms.find((y) => y.id === x.id), rv = s.rivals?.find((y) => y.id === x.id), mg = MEGAS.find((m) => m.id === x.id), me = rows.find((r) => r.me);
  const kids = mg ? (s.rivals ?? []).filter((r) => r.parent === mg.id && r.gone == null) : [];
  const hist = f?.hist ?? (x.me ? (s.world?.top ?? []).slice(-24).map((t) => t[1]) : rv?.hist?.slice(-24).map((h) => h[1]) ?? []);
  return <CardModal title={`${fmtRank(x.rank)} ${x.name}`} close={close}>
    <div className="stack" style={{ gap: 10 }}>
      <div className="row small" style={{ gap: 8, flexWrap: "wrap" }}>{x.cc && <><Flag cc={x.cc} /><span>{x.city ? `${x.city}, ` : ""}{CNAME[x.cc] ?? x.cc}</span></>}<span className="mute">founded {x.founded}</span>{x.rival && <Pill>Your rival in {x.rival}</Pill>}{x.me && <Pill k="good">You</Pill>}{mg && <Pill k="info">giant</Pill>}</div>
      {mg && <p className="small">{mg.what}.</p>}
      {kids.length > 0 && <p className="small">In your game's markets: {kids.map((k) => `${k.name} (${CATS[k.cat].l}, ${fmtN(k.users)} users)`).join(" · ")}</p>}
      <div className="kpis">{METRICS.map(([m, l]) => <Kpi key={m} l={l} v={cell(m, x)} sub={me && !x.me && m !== "growth" ? `${fmtN(x[m] / Math.max(1, me[m]))}× yours` : undefined} />)}</div>
      {hist.length > 1 && <div><div className="small mute">{rv && !f ? "Users" : "Revenue a year"}, recent months</div><Chart h={110} zero fmt={rv && !f ? fmtN : fmtRev} series={[{ v: hist, c: "var(--acc)", name: x.name, area: true }]} /></div>}
      {x.synth && <p className="tiny dim">One of the many small companies around your size: sized from Zipf's law, not simulated one by one.</p>}
      {!x.me && me && <p className="small">{x.rev > me.rev ? `They make ${fmtRev(x.rev - me.rev)} a year more than you.` : `You make ${fmtRev(me.rev - x.rev)} a year more than they do.`}</p>}
    </div>
  </CardModal>;
}
