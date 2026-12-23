// [M120] Company → All hands: the quarter in one page, plus company events.
import { useState, type ReactNode } from "react";
import { fmt$, fmtK, fmtN } from "../../engine";
import { dispatch } from "../store";
import { quarters, quarterReport, highlights, starsByGroup, quarterGoals, execNotes, MEDAL, medalLabel, topPct, type QReport } from "../../engine/allhands";
import { EVENTS, allHandsQ, eventBlock, eventCost, eventGlow, type EventKind } from "../../engine/events";
import { shortDate } from "../../engine/core";
import { Av, Pill, type Props } from "../kit";
import { openPerson } from "../face";

const delta = (a: number, b: number, money = false) => {
  if (!isFinite(a) || !isFinite(b) || (a === 0 && b === 0)) return null;
  const d = a - b, up = d >= 0;
  const t = b ? `${up ? "+" : "−"}${Math.abs(Math.round((d / Math.abs(b)) * 100))}%` : `${up ? "+" : "−"}${money ? fmtK(Math.abs(d)) : fmtN(Math.abs(d))}`;
  return <span className={"ahd " + (d === 0 ? "" : up ? "up" : "down")}>{d === 0 ? "±0" : t}</span>;
};
function Big({ l, v, d, sub, c }: { l: string; v: ReactNode; d?: ReactNode; sub?: ReactNode; c?: string }) {
  return <div className="ahk"><span>{l}</span><b style={{ color: c }}>{v}</b><small>{d}{d && sub ? " " : ""}{sub}</small></div>;
}
/** Revenue vs costs, month by month (paired bars). */
function MonthBars({ r }: { r: QReport }) {
  const m = r.monthly.length ? r.monthly : [{ l: "—", rev: 0, cost: 0 }];
  const hi = Math.max(1, ...m.flatMap((x) => [x.rev, x.cost]));
  return <div className="ahbars">{m.map((x) => <div key={x.l} className="ahbar">
    <div className="ahbarcol"><i style={{ height: `${(x.rev / hi) * 100}%`, background: "var(--good)" }} title={`Revenue ${fmt$(x.rev)}`} /><i style={{ height: `${(x.cost / hi) * 100}%`, background: "var(--bad)" }} title={`Costs ${fmt$(x.cost)}`} /></div>
    <small>{x.l}</small><small className={x.rev - x.cost >= 0 ? "good" : "bad"}>{x.rev - x.cost >= 0 ? "+" : "−"}{fmtK(Math.abs(x.rev - x.cost))}</small></div>)}
    {r.live && r.monthly.length < 3 && <div className="ahbar mute"><div className="ahbarcol" /><small>to come</small></div>}
  </div>;
}

export function AllHands({ s }: Props) {
  const qs = quarters(s);
  const [q, setQ] = useState(qs.includes(allHandsQ(s)) ? allHandsQ(s) : qs[0]);
  const [team, setTeam] = useState(s.teams[0]?.id ?? "");
  const r = quarterReport(s, q), pi = qs.indexOf(q), prev = qs[pi + 1] ? quarterReport(s, qs[pi + 1]) : undefined;
  const subHeads = (s.subs ?? []).reduce((a, x) => a + x.heads, 0);
  const heads = highlights(s, r, prev), G = quarterGoals(s, q), notes = execNotes(s, r, prev);
  const stars = r.live ? starsByGroup(s) : s.qStars?.[q] ?? [];
  const groups = [...new Set(stars.map((x) => x.group))];
  const person = (id: string) => s.people.find((p) => p.id === id);
  const held = (s.events ?? []).find((e) => e.k === "allhands" && e.q === q);
  const quits = r.leavers.filter((l) => l.kind === "resigned" || l.kind === "poached").length;
  const staff = s.people.filter((p) => !p.founder);
  const glow = staff.length ? staff.reduce((a, p) => a + eventGlow(s, p), 0) / staff.length : 0;
  const recent = (s.events ?? []).slice(-6).reverse();
  return <div className="stack ah">
    <section className="ahhero">
      <div><div className="eyebrow">{s.company?.name ?? "Your company"} · all-hands</div>
        <h2>{q}{r.live && <Pill k="acc">so far · day {r.to - r.from + 1}</Pill>}</h2>
        <span className="mute">{shortDate(s, r.from)} – {shortDate(s, r.to)}{prev ? ` · compared with ${prev.q}` : ""}</span></div>
      <div className="row" style={{ gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }}>
        <button className="btn sm" disabled={pi >= qs.length - 1} onClick={() => setQ(qs[pi + 1])}>‹ {qs[pi + 1] ?? ""}</button>
        <select value={q} onChange={(e) => setQ(e.target.value)} aria-label="Quarter" style={{ width: 120 }}>{qs.map((x) => <option key={x}>{x}</option>)}</select>
        <button className="btn sm" disabled={pi <= 0} onClick={() => setQ(qs[pi - 1])}>{qs[pi - 1] ?? ""} ›</button>
        {q === allHandsQ(s) && (held ? <Pill k="good">Held on {shortDate(s, held.day)}</Pill>
          : <button className="btn sm pri" disabled={!!eventBlock(s, "allhands")} title={eventBlock(s, "allhands") || `Share this with everyone: ${fmt$(eventCost(s, "allhands").cost)}, morale up to +3`} onClick={() => dispatch({ t: "holdEvent", k: "allhands" } as never)}>Hold the all-hands</button>)}
      </div>
    </section>

    {r.rounds.map((x) => <section key={x.l} className="ahround"><span className="ahroundic">🎉</span>
      <div className="stack" style={{ gap: 2 }}><b>{x.l} closed: {fmt$(x.inv)} from {x.by}</b>
        <span className="small mute">{shortDate(s, x.day)} · {fmt$(x.pre)} pre-money, {fmt$(x.pre + x.inv)} post-money · investors took {Math.round((x.inv / (x.pre + x.inv)) * 100)}%</span></div></section>)}
    <div className="ahkpis">
      <Big l="Revenue" v={fmtK(r.rev)} d={prev && delta(r.rev, prev.rev, true)} sub={prev ? `vs ${fmtK(prev.rev)}${r.live ? ` (full ${prev.q})` : ""}` : ""} />
      <Big l="Profit before tax" v={`${r.profit < 0 ? "−" : ""}${fmtK(Math.abs(r.profit))}`} c={r.profit < 0 ? "var(--bad)" : "var(--good)"} d={prev && (r.profit === prev.profit ? null : <span className={"ahd " + (r.profit > prev.profit ? "up" : "down")}>{r.profit > prev.profit ? "+" : "−"}{fmtK(Math.abs(r.profit - prev.profit))}</span>)} sub={prev ? `vs ${prev.profit < 0 ? "−" : ""}${fmtK(Math.abs(prev.profit))}` : ""} />
      <Big l="Recurring revenue" v={`${fmtK(r.mrrEnd)}/mo`} d={delta(r.mrrEnd, r.mrrStart, true)} sub={`from ${fmtK(r.mrrStart)}`} />
      <Big l="Users" v={fmtN(r.users)} d={delta(r.users, r.usersStart)} sub={`from ${fmtN(r.usersStart)}`} />
      <Big l="Employees" v={r.headsEnd} d={delta(r.headsEnd, r.headsStart)} sub={`${r.hires.length} joined · ${r.leavers.length} left${r.live && subHeads ? ` · group ${r.headsEnd + 1 + subHeads} with you and acquired companies` : ""}`} />
      <Big l="World ranking" v={r.rankEnd ? `#${r.rankEnd.toLocaleString("en-US")}` : "—"} d={r.rankStart && r.rankEnd ? (r.rankEnd === r.rankStart ? <span className="ahd">±0</span> : <span className={"ahd " + (r.rankEnd < r.rankStart ? "up" : "down")}>{r.rankEnd < r.rankStart ? "▲" : "▼"} {Math.abs(r.rankStart - r.rankEnd).toLocaleString("en-US")}</span>) : null} />
    </div>

    <div className="grid g2">
      <section className="card stack" style={{ alignContent: "start" }}><h3>Headlines</h3>
        {heads.length ? <ol className="ahheads">{heads.slice(0, 7).map((h, i) => <li key={i}>{h}</li>)}</ol> : <span className="mute">A quiet quarter{r.live ? " so far" : ""}.</span>}
      </section>
      <section className="card stack"><div className="row between"><h3>Money</h3><span className="small mute"><i className="ahsw" style={{ background: "var(--good)" }} /> revenue <i className="ahsw" style={{ background: "var(--bad)" }} /> costs</span></div>
        <MonthBars r={r} />
        <div className="row between small"><span className="mute">Client work</span><span>{r.gigs.n} jobs · {fmt$(r.gigs.pay)}{r.gigs.late ? ` · ${r.gigs.late} late` : ""}</span></div>
        {r.rounds.map((x) => <div key={x.l} className="row between small"><span className="mute">{x.l}</span><span>{fmt$(x.inv)} from {x.by} at {fmtK(x.pre)} pre-money</span></div>)}
        <div className="row between small"><span className="mute">Cash today</span><span>{fmt$(s.cash)}</span></div>
      </section>
    </div>

    <div className="grid g2">
      <section className="card stack"><h3>Products</h3>
        {r.launches.length || r.shipped.length ? <ul className="ahtl">
          {[...r.launches.map((l) => ({ d: l.day, t: <><b>{l.name}</b> {l.what === "launched" ? "launched" : l.what === "beta" ? "opened its beta" : l.what === "acquired" ? "came with an acquisition" : "started"}</>, k: l.what === "launched" ? "good" : "acc" })),
            ...r.shipped.map((f) => ({ d: f.day, t: <><b>{f.feature}</b> shipped in {f.product}</>, k: "" }))].sort((a, b) => b.d - a.d).slice(0, 14)
            .map((x, i) => <li key={i} className={x.k}><small>{shortDate(s, x.d)}</small><span>{x.t}</span></li>)}
          {r.launches.length + r.shipped.length > 14 && <li><small /><span className="mute">and {r.launches.length + r.shipped.length - 14} more</span></li>}
        </ul> : <span className="mute">No launches or shipped features.</span>}
      </section>
      <section className="card stack"><div className="row between"><h3>Leadership goals</h3>{G.avg != null && <Pill k={G.avg >= 0.7 ? "good" : G.avg >= 0.4 ? "warn" : "bad"}>{Math.round(G.avg * 100)}% {r.live ? "so far" : "delivered"}</Pill>}</div>
        {G.strategy && <span className="small"><b>Focus: {G.strategy}.</b> <span className="mute">{G.why}</span></span>}
        {G.goals.length ? G.goals.map((g, i) => <div key={i} className="ahgoal">
          <div className="row between small"><span><b>{g.title}</b> <span className="mute">· {g.seat} · {g.who}</span></span><b style={{ color: g.pct >= 0.7 ? "var(--good)" : g.pct >= 0.4 ? "var(--warn)" : "var(--bad)" }}>{Math.round(g.pct * 100)}%</b></div>
          <div className="bar"><i style={{ width: `${g.pct * 100}%`, background: g.pct >= 0.7 ? "var(--good)" : g.pct >= 0.4 ? "var(--warn)" : "var(--bad)" }} /></div>
          <div className="row between small mute"><span>from {g.base} → {g.done ? "ended at" : "now"} {g.now} · target {g.target}</span>{g.steps[1] > 0 && <span>{g.steps[0]}/{g.steps[1]} steps</span>}</div>
          {g.note && <span className="small mute">{g.note}</span>}</div>)
          : <span className="mute">No leadership goals for this quarter. They come with C-level seats (Company → Leadership).</span>}
        {G.misread && <span className="small warn">The CEO misread the numbers: {G.misread}</span>}
        {G.goals.length > 0 && <span className="small mute">0.7 is a good score: goals are meant to stretch.</span>}
      </section>
    </div>

    {notes.length > 0 && <section className="card stack"><div className="row between"><h3>From the leadership</h3><span className="small mute">each seat on its own scope</span></div>
      <div className="ahnotes">{notes.map((n) => <div key={n.d} className={"ahnote" + (n.who ? "" : " empty")}>
        <div className="row" style={{ gap: 8 }}>{n.who ? <Av p={n.who} /> : <span className="ahvac">?</span>}
          <div className="stack" style={{ gap: 0 }}><b>{n.who ? (n.you ? "You" : n.who.name) : "Seat empty"}</b><small className="mute">{n.seat}{n.you ? " (you hold it)" : ""}</small></div></div>
        <small className="mute">{n.scope}</small>
        {n.who ? <div className="ahquote">{n.lines.map((l, i) => <p key={i}>{l}</p>)}</div> : <small className="warn">{n.lack}</small>}
      </div>)}</div>
    </section>}

    <section className="card stack"><div className="row between"><h3>Top performers</h3><span className="small mute">{r.live ? "standings so far: the medals go into their history when the quarter closes" : `at the end of ${q}`} · top 3 of each organization, by output against their own department</span></div>
      {groups.length ? <div className="ahstars">{groups.map((g) => <div key={g} className="ahgroup"><div className="eyebrow">{g}</div>
        {stars.filter((x) => x.group === g).map((x, i) => { const p = person(x.id);
          return <button key={x.id} type="button" className="ahstar" onClick={() => p && openPerson(x.id)} disabled={!p}>
            <span className="ahmedal">{MEDAL[i]}</span>{p ? <Av p={p} /> : <Av p={{ name: x.name, founder: false }} />}
            <span className="stack" style={{ gap: 0, textAlign: "left" }}><b>{x.name}</b><small className="mute" title={`Top ${topPct(x)}% of the ${x.peers} in their department by output per day`}>{medalLabel(i, g)} · {x.role}{p ? "" : " · has left"}</small></span></button>; })}
      </div>)}</div> : <span className="mute">{r.live ? "Nobody stands out yet: top performers need a few months of work and peers to compare with." : "Not recorded for this quarter (they're kept from now on, at each quarter's close)."}</span>}
    </section>

    <section className="card stack"><div className="row between"><h3>People</h3><span className="small mute">{r.headsStart} → {r.headsEnd} people{quits ? ` · ${quits} quit` : ""}</span></div>
      <div className="grid g3">
        <div className="stack" style={{ gap: 6 }}><div className="eyebrow">Welcome ({r.hires.length})</div>
          <div className="ahfaces">{r.hires.slice(-40).map((h) => { const p = person(h.id); return p ? <Av key={h.id} p={p} /> : null; })}</div>
          {r.hires.length > 40 && <small className="mute">+{r.hires.length - 40} more</small>}
          {!r.hires.length && <span className="small mute">Nobody joined.</span>}</div>
        <div className="stack" style={{ gap: 4 }}><div className="eyebrow">Promoted ({r.promos.length})</div>
          {r.promos.slice(-8).reverse().map((x, i) => <button key={i} type="button" className="ahrow" onClick={() => openPerson(x.id)}><b>{x.name}</b><span className="mute">{x.to}</span></button>)}
          {r.promos.length > 8 && <small className="mute">and {r.promos.length - 8} more</small>}
          {!r.promos.length && <span className="small mute">No promotions.</span>}</div>
        <div className="stack" style={{ gap: 4 }}><div className="eyebrow">Moved on ({r.leavers.length})</div>
          {(["resigned", "poached", "let go", "probation"] as const).map((k) => { const n = r.leavers.filter((l) => l.kind === k).length;
            return n ? <div key={k} className="row between small"><span className="mute">{k === "resigned" ? "Quit" : k === "poached" ? "Hired away" : k === "let go" ? "Let go" : "Didn't pass probation"}</span><b>{n}</b></div> : null; })}
          {!r.leavers.length && <span className="small mute">Nobody left.</span>}</div>
      </div>
    </section>

    <section className="card stack"><div className="row between"><h3>Events</h3><span className="small mute">average lift right now: +{glow.toFixed(1)} morale</span></div>
      <span className="small mute">Team building has a real, moderate effect on how people feel about their team (Klein et al. 2009). It fades over weeks, and the same treat again within 90 days lifts half as much.</span>
      <div className="grid g3">{EVENTS.filter((e) => e.k !== "allhands").map((e) => { const tm = e.team ? team : undefined, why = eventBlock(s, e.k as EventKind, tm), c = eventCost(s, e.k as EventKind, tm);
        return <div key={e.k} className="ahev stack"><div className="row between"><b>{e.l}</b><Pill k="acc">+{e.lift}</Pill></div>
          <span className="small mute">{e.what}</span>
          {e.team && <select value={team} onChange={(x) => setTeam(x.target.value)} aria-label="Team">{s.teams.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.members.length})</option>)}</select>}
          <div className="row between"><span className="small">{c.n} people · {fmt$(c.cost)}</span>
            <button className="btn sm" disabled={!!why} title={why} onClick={() => dispatch({ t: "holdEvent", k: e.k, team: tm } as never)}>Hold</button></div></div>; })}</div>
      {recent.length > 0 && <div className="stack" style={{ gap: 3 }}><div className="eyebrow">Recent</div>{recent.map((e) => <div key={e.id} className="row between small">
        <span>{EVENTS.find((x) => x.k === e.k)?.l}{e.team ? ` · ${s.teams.find((t) => t.id === e.team)?.name ?? "a team"}` : ""}</span><span className="mute">{shortDate(s, e.day)} · {e.n} people · {fmt$(e.cost)}</span></div>)}</div>}
    </section>
  </div>;
}
