import { leaderPlace } from "../engine/placement";
import { askBackP, canReturn } from "../engine/boomerang";
import type { ExitRec } from "../engine/exits";
import { openDeep } from "./kit";
import { toReplace } from "../engine/exits";
import { replaceExit } from "./screens/Team";
import { BackOfficeCard } from "./screens/Budget";
import { useEffect, useRef, useState } from "react";
import { firstName } from "../engine/core";
import { fmt$, shortDate, teamOf, year, type GameState, type Person } from "../engine";
import { CNAME, LV, SKILLS } from "../engine/data/people";
import { LEAD_MIN , nextRound, joinedTitle } from "../engine/people";
import { localMarket, moraleParts, moraleTarget, severanceInfo, workPlace, MAX_MENTEES, TRAINING, craft, promoAcceptP, promoWant, barFor, canLeadTrack, core, eligible, learnSpeed, nextTitle, onProbation, perfOf, promoCase, quitHazard, severanceOf, statusOf, titleOf } from "../engine/people";
import { dispatch } from "./store";
import { techLevel } from "../engine/work";
import { vacLeft, vacAllow } from "../engine/vacation";
import { gearById } from "../engine/data/gear";
import { gearOutput } from "../engine/gear";
import { HOMES, carById } from "../engine/data/life";
import { income, outgoings } from "../engine/life";
import { Av, Bar, Chart, Pill } from "./kit";
import { Flag } from "./face";
import { cityById } from "../engine/data/offices";
import { homeCity } from "../engine/homes";
import { deskNeed, desksUsed, officeCap } from "../engine/offices";
import { fairOffer, homeTie, livesIn, needsMove, relocCost, relocP } from "../engine/relocation";
import { marketRole } from "../engine/wages";

const SKC = ["var(--info)", "var(--violet)", "var(--good)", "var(--warn)"];
export const techRank = (v: number) => (v >= 80 ? "Expert" : v >= 55 ? "Proficient" : v >= 30 ? "Competent" : "Learning");
const tenure = (days: number) => { const y = Math.floor(days / 365), m = Math.floor((days % 365) / 30.4); return y ? `${y}y ${m}m` : m ? `${m} months` : `${days} days`; };

/** The open card, listening for openPerson(id) from anywhere. */
export function PersonHost({ s, go }: { s: GameState; go: (x: string) => void }) {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => { const f = (e: Event) => setId((e as CustomEvent).detail); addEventListener("sf:person", f); return () => removeEventListener("sf:person", f); }, []);
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === "Escape" && setId(null); addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, []);
  const p = id ? s.people.find((x) => x.id === id) : null;
  const ex = !p && id ? (s.exits ?? []).filter((e) => e.id === id).pop() : undefined;
  if (!p && ex) return <div className="overlay" onClick={() => setId(null)}>
    <div className="modal pcard" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={`${ex.name}, former employee`}>
      <FormerCard s={s} e={ex} />
      <div className="row" style={{ justifyContent: "flex-end" }}><button className="btn sm primary" onClick={() => setId(null)}>Close</button></div>
    </div></div>;
  if (!p) return null;
  const others = s.people;
  const i = others.indexOf(p);
  return <div className="overlay" onClick={() => setId(null)}>
    <div className="modal pcard" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={`${p.name} card`}>
      <PersonCard s={s} p={p} />
      <div className="row between"><div className="row"><button className="btn sm ghost" disabled={i <= 0} onClick={() => setId(others[i - 1].id)}>‹ Previous</button><button className="btn sm ghost" disabled={i >= others.length - 1} onClick={() => setId(others[i + 1].id)}>Next ›</button></div>
        <div className="row">{p.founder ? <button className="btn sm" onClick={() => { setId(null); go("life"); }}>Your life</button> : <button className="btn sm" onClick={() => { setId(null); go("team"); }}>Manage on Team</button>}<button className="btn sm primary" onClick={() => setId(null)}>Close</button></div></div>
    </div></div>;
}

const HOW: Record<string, string> = { resigned: "Resigned", poached: "Hired away", "let go": "Let go", probation: "Let go on probation" };
/** A former employee's record, as it was on their last day: read-only. */
function FormerCard({ s, e }: { s: GameState; e: ExitRec }) {
  const p = e.snap;
  const yrs = e.days / 365;
  return <div className="stack" style={{ gap: 14 }}>
    <div className="phead">{p ? <Av p={p} xl /> : null}
      <div className="stack" style={{ gap: 4, minWidth: 0 }}>
        <h2>{p ? <Flag cc={p.cc} /> : null} {e.name}</h2>
        <div className="mute">{p ? titleOf(p) : e.role} · former employee</div>
        <div className="row" style={{ gap: 6, flexWrap: "wrap" }}><Pill k={e.kind === "resigned" || e.kind === "poached" ? "warn" : "bad"}>{HOW[e.kind]}{e.to ? ` to ${e.to}` : ""}</Pill><Pill>{shortDate(s, e.d)} {year(s, e.d)}</Pill><Pill>stayed {yrs >= 1 ? `${yrs.toFixed(1)} years` : `${Math.round(e.days / 30)} months`}</Pill>{e.regret ? <Pill k="warn">a top performer</Pill> : null}{e.replaced ? <Pill k="good">replaced</Pill> : null}</div>
      </div></div>
    {e.back ? <div className="alert tip"><div><b>Came back on {shortDate(s, e.back)} {year(s, e.back)}</b></div></div>
      : canReturn(s, e) ? <div className="row between small" style={{ gap: 8 }}><span className="mute">{s.inbound.some((a) => a.back === `${e.id}@${e.d}`) ? "Their application to come back is in Team → Hiring." : e.asked != null && s.day - e.asked < 180 ? `You asked ${Math.max(1, Math.round((s.day - e.asked) / 30))} month(s) ago: wait six months to ask again.` : `Would they come back? ${askBackP(s, e) > 0.3 ? "Good chance" : askBackP(s, e) > 0.12 ? "Maybe" : "Unlikely"}: they left ${e.kind === "let go" ? "because you let them go" : `with morale ${e.morale}`}, ${Math.round((s.day - e.d) / 30)} months ago.`}</span>
        {!(e.asked != null && s.day - e.asked < 180) && !s.inbound.some((a) => a.back === `${e.id}@${e.d}`) && <button className="btn sm primary" onClick={() => dispatch({ t: "askBack", id: e.id })}>Ask them back</button>}</div> : null}
    {e.reasons?.length ? <section className="stack" style={{ gap: 4 }}><div className="eyebrow">Exit interview{e.hr ? ` (by ${e.hr.split(" ")[0]})` : ""}</div>
      {e.reasons.slice(0, 5).map((r) => <div key={r.k} className="row between small"><span>{r.k}</span><span className="num mute">{r.v}%</span></div>)}</section> : null}
    {p ? <>
      <section className="stack" style={{ gap: 4 }}><div className="eyebrow">Skills when they left</div>
        {SKILLS.map((k, i) => <div key={k} className="skrow"><span>{k}</span><Bar v={p.sk[i]} /><span className="num small">{Math.round(p.sk[i])}</span></div>)}
        {Object.keys(p.tp ?? {}).length ? <div className="small mute">{Object.entries(p.tp).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([t, v]) => `${t} ${Math.round(v)}`).join(" · ")}</div> : null}</section>
      <div className="facts"><div><span>Morale at the end</span><b>{e.morale}</b></div><div><span>Pay vs market</span><b>{Math.round(e.pay * 100)}%</b></div>{(p as Person & { team?: string }).team ? <div><span>Team</span><b>{(p as Person & { team?: string }).team}</b></div> : null}</div>
      <Career s={s} p={p} end={e.d} />
    </> : <p className="mute small">They left before the game kept full records of former employees: only the summary above is known.</p>}
  </div>;
}

export function PersonCard({ s, p }: { s: GameState; p: Person }) {
  const t = teamOf(s, p.id), perf = perfOf(s, p), bar = p.level < 5 && !p.founder ? barFor(p, p.level + 1) : null;
  const techs = Object.keys({ ...Object.fromEntries(p.techs.map((x) => [x, 1])), ...p.tp }).map((k) => [k, techLevel(p, k)] as [string, number]).filter((x) => x[1] > 0).sort((a, b) => b[1] - a[1]);
  const g = p.gear, rec = Object.entries(p.rec).filter(([, v]) => v > 0.5).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const histDays = p.hist.slice(-52);
  const home = HOMES.find((h) => h.id === s.home.id), car = s.car && carById(s.car.id);
  return <div className="stack" style={{ gap: 14 }}>
    <div className="phead">
      <Av p={p} xl shirt={t?.color} />
      <div className="stack" style={{ gap: 4, minWidth: 0 }}>
        <h2><Flag cc={p.cc} /> {p.founder ? "You" : p.name}</h2>
        <div className="mute">{titleOf(p)}{t ? ` · ${t.name}` : leaderPlace(s, p) ? ` · ${leaderPlace(s, p)}` : " · no team"}{p.track === "mgr" ? " · management track" : ""}</div>
        <div className="row" style={{ gap: 6 }}><Pill>{statusOf(s, p)}</Pill><Pill k="info">{p.trait}</Pill>{p.notice != null && <><Pill k="bad">Leaving in {Math.max(0, p.notice - s.day)} days</Pill>{p.replacing ? <Pill>Replacement posted</Pill> : <button className="btn sm" onClick={() => { const e = toReplace(s).find((x) => x.id === p.id); if (e) { replaceExit(e); openDeep("team", { team: "hiring" }); window.dispatchEvent(new CustomEvent("sf:person", { detail: "" })); } }}>Replace {p.name.split(" ")[0]}</button>}</>}{!p.founder && eligible(p) && <Pill k="warn">Ready for {nextTitle(p)}</Pill>}{p.internUntil != null && <Pill k="violet">Intern</Pill>}</div>
      </div>
    </div>
    {!p.founder && <Manage s={s} p={p} />}
    {p.founder && <MyWork s={s} p={p} />}
    {p.founder && s.company && (() => { const t = teamOf(s, p.id), n = t?.members.length ?? 0; return <div className="card stack" style={{ gap: 6 }}>
      <div className="row between"><b>Lead your team{t ? `: ${t.name}` : ""}</b><button className={"btn sm" + (p.leads ? "" : " primary")} disabled={!p.leads && n < 3} onClick={() => dispatch({ t: "founderLead", v: !p.leads })}>{p.leads ? "Stop leading" : "Lead it"}</button></div>
      <span className="small mute">{p.leads ? `You spend 30% of your time leading: the team loses less to coordination and everyone on it gets a morale boost, growing with your leadership (now ${Math.round(p.lead)}). The rest of your time stays hands-on.` : n < 3 ? "Once your team has 3 or more people you can lead it yourself: 30% of your time on leading, 70% still hands-on." : `Spend 30% of your time leading ${t?.name}: less coordination overhead, better morale, and your leadership (now ${Math.round(p.lead)}) grows faster. You decide as always; delegation needs a hired lead.`}</span>
    </div>; })()}
    {(p.role === "accountant" || p.role === "recruiter") && <BackOfficeCard s={s} d={p.role === "accountant" ? "finance" : "people"} />}
    <div className="facts">
      <div><span>From</span><b><Flag cc={p.cc} /> {CNAME[p.cc] ?? p.cc}</b></div>
      {(() => { const w = workPlace(s, p); return <div><span>Works from</span><b><Flag cc={w.cc} /> {w.l}</b></div>; })()}
      <div><span>{p.founder ? "Founded" : "Joined"}</span><b>{p.founder ? (s.company ? s.company.founded : "Not yet") : shortDate(s, p.hired) + " " + year(s, p.hired)}</b></div>
      <div><span>{p.founder ? "Going for" : "With you"}</span><b>{tenure(s.day - (p.founder ? 0 : p.hired))}</b></div>
      <div><span>{p.founder ? "You pay yourself" : "Salary"}</span><b>{fmt$(p.salary)}/mo</b></div>
      <div><span>Morale</span><b className={p.morale < 45 ? "bad" : p.morale >= 70 ? "good" : ""}>{Math.round(p.morale)}%</b></div>
      <div><span>Fatigue</span><b className={p.fatigue > 70 ? "bad" : ""}>{Math.round(p.fatigue)}%</b></div>
      <div><span>Leadership</span><b>{Math.round(p.lead)}</b></div>
      <div><span>Support</span><b>{Math.round(p.care ?? 0)}</b></div>
      <div><span>Holidays left</span><b>{vacLeft(p, s)} of {vacAllow(s, p)} days</b></div>
    </div>
    <div className="grid g2" style={{ alignItems: "start" }}>
      <section className="stack" style={{ gap: 8 }}>
        <div className="eyebrow">Skills · learns ×{learnSpeed(s, p).toFixed(2)}</div>
        {p.sk.map((v, k) => <div key={k} className="skrow"><span>{SKILLS[k]}</span><Bar v={v} c={SKC[k]} /><b className="num r">{Math.round(v)}</b></div>)}
        <div className="skrow"><span>Lead</span><Bar v={p.lead} c="var(--acc)" /><b className="num r">{Math.round(p.lead)}</b></div>
        <div className="skrow" title="Customer support: grows by answering customers; makes support faster"><span>Support</span><Bar v={p.care ?? 0} c="var(--violet)" /><b className="num r">{Math.round(p.care ?? 0)}</b></div>
        {histDays.length > 2 && <Chart h={80} series={[0, 1, 2, 3].map((k) => ({ v: histDays.map((h) => h[k + 1]), c: SKC[k], name: SKILLS[k] }))} fmt={(v) => String(Math.round(v))} />}
        {bar && <p className="small mute">Next: <b>{nextTitle(p)}</b> needs {bar.k} {bar.need} (now {Math.round(bar.v)}{bar.mix ? ` = ${bar.mix}` : ""}).{perf ? ` Output in the top ${100 - perf.pct}% of ${perf.peers} peers.` : ""}</p>}
      </section>
      <section className="stack" style={{ gap: 8 }}>
        <div className="eyebrow">Languages & tools</div>
        {techs.length ? <div className="techs">{techs.map(([k, v]) => <div key={k} className={"tech" + (v >= 80 ? " exp" : "")} title={p.tp[k] == null ? "Transfers from a language they know" : "Rises with practice on real work"}>
          <div className="row"><b>{k}</b><span className="num small">{Math.round(v)}</span></div><Bar v={v} c={v >= 80 ? "var(--acc)" : "var(--cyan)"} /><small>{p.tp[k] == null ? "via base language" : techRank(v)}</small></div>)}</div>
          : <span className="mute small">None yet.</span>}
        <div className="eyebrow" style={{ marginTop: 6 }}>Today</div>
        {p.activities.length ? p.activities.slice(0, 4).map((a, i) => <div key={i} className="row small" style={{ gap: 8 }}><span className="num dim" style={{ width: 36 }}>{Math.round(a.share * 100)}%</span><span className={a.target ? "" : "warn"}>{a.label}</span></div>) : <span className="mute small">{statusOf(s, p)}</span>}
      </section>
    </div>
    <div className="grid g2" style={{ alignItems: "start" }}>
      <section className="stack" style={{ gap: 6 }}>
        <div className="eyebrow">Equipment · output ×{gearOutput(s, p).toFixed(2)}</div>
        {[["Computer", g.pc], ["Screen", g.mon], ["Desk", g.desk], ["Chair", g.chair]].map(([l, id]) => { const x = gearById(id); return <div key={l} className="row between small"><span className="mute">{l}</span><span>{x ? `${x.brand} ${x.name}` : id}{l === "Screen" && g.monN > 1 ? ` ×${g.monN}` : ""}</span></div>; })}
      </section>
      <section className="stack" style={{ gap: 6 }}>
        {p.founder ? <>
          <div className="eyebrow">Your life</div>
          <div className="row between small"><span className="mute">Bank account</span><span className="num">{fmt$(s.savings)}</span></div>
          <div className="row between small"><span className="mute">Every month</span><span className={"num " + (income(s) - outgoings(s) >= 0 ? "good" : "bad")}>{fmt$(income(s) - outgoings(s))}</span></div>
          <div className="row between small"><span className="mute">Home</span><span>{home?.l}{s.home.own ? " (owned)" : ""}</span></div>
          <div className="row between small"><span className="mute">Car</span><span>{car ? `${car.brand} ${car.name}` : "Metro"}</span></div>
          {s.employment && <div className="row between small"><span className="mute">Day job</span><span>{s.employment.client}, {fmt$(s.employment.salary)}/mo</span></div>}
        </> : <>
          <div className="eyebrow">Work record since {shortDate(s, p.recSince)}</div>
          {rec.length ? rec.map(([k, v]) => <div key={k} className="row between small"><span className="mute">{k}</span><span className="num">{v >= 10 ? Math.round(v) : v.toFixed(1)}</span></div>) : <span className="mute small">Too early to tell.</span>}
          <div className="row between small"><span className="mute">Risk of leaving this year</span><span className="num">{Math.round(100 * (1 - Math.pow(1 - quitHazard(s, p), 12)))}%</span></div>
        </>}
      </section>
    </div>
    <MoralePanel s={s} p={p} />
    <Career s={s} p={p} />
    <span className="dim tiny">{core(p) >= 80 ? "One of the best in the field." : ""} Skills grow with the work they do; languages and tools grow when they use them on real tasks.</span>
  </div>;
}

/** Salary, promotion, management track and letting go: everything you decide about one person. */
/** Your own card: how you work and where (the Manage section is for employees). */
function MyWork({ s, p }: { s: GameState; p: Person }) {
  if (!s.company) return null;
  const home = homeCity(s), near = s.offices.filter((o) => o.city === home);
  return <section className="card stack" style={{ gap: 10, background: "var(--panel2)" }}>
    <div className="eyebrow">How you work</div>
    <div className="row between small" style={{ flexWrap: "wrap", gap: 8 }}>
      <span><span className="mute">You work</span> {{ onsite: "on-site, a desk of your own", hybrid: "hybrid, a shared desk", remote: "remote, from home" }[p.mode ?? "onsite"]}{p.mode !== "remote" && s.offices.find((o) => o.id === p.office) ? ` at ${s.offices.find((o) => o.id === p.office)!.name}` : ""}</span>
      <div className="seg" role="group" aria-label="How you work">{(["onsite", "hybrid", "remote"] as const).map((m) => <button key={m} aria-pressed={(p.mode ?? "onsite") === m} disabled={m !== "remote" && !near.length && s.offices.length > 0} onClick={() => dispatch({ t: "workMode", id: p.id, mode: m })}>{{ onsite: "On-site", hybrid: "Hybrid", remote: "Remote" }[m]}</button>)}</div>
    </div>
    {near.length > 1 && <label className="row small" style={{ gap: 8 }}><span className="mute">Office</span><select value={p.office ?? ""} onChange={(e) => dispatch({ t: "assignOffice", person: p.id, office: e.target.value })} style={{ width: "auto" }}>{near.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>}
    {s.offices.length > 0 && !near.length && <span className="small warn">You live in {cityById(home).l} and none of your offices is there: to come in, open an office there (Company → Offices) or move to a city with one (Personal → Home).</span>}
  </section>;
}
function Manage({ s, p }: { s: GameState; p: Person }) {
  const [armed, setArmed] = useState(false), [offer, setOffer] = useState<number | null>(null);
  const of = s.offices.find((x) => x.id === p.office) ?? s.offices.find((x) => x.id === s.hq), where = p.mode === "remote" ? (CNAME[p.cc] ?? p.cc) : of ? cityById(of.city).l : "Spain";
  const mkt = localMarket(s, p), gap = p.salary / Math.max(1, mkt) - 1;
  const next = p.level < 5 && p.internUntil == null ? barFor(p, p.level + 1) : null, sev = severanceOf(s, p), prob = onProbation(s, p);
  return <section className="card stack" style={{ gap: 10, background: "var(--panel2)" }}>
    <div className="eyebrow">Manage {p.name.split(" ")[0]}</div>
    <div className="row between small" style={{ flexWrap: "wrap", gap: 8 }}>
      <span><span className="mute">Salary</span> <b className="num">{fmt$(p.salary)}/mo</b> <span className={gap < -0.08 ? "warn" : gap > 0.1 ? "good" : "mute"}>· market for {titleOf(p)} in {where} ≈ {fmt$(mkt)}{gap < -0.08 ? ` (${Math.round(-gap * 100)}% under: a flight risk)` : gap > 0.1 ? ` (${Math.round(gap * 100)}% over)` : ""}</span></span>
      <div className="row" style={{ gap: 4 }}>{[5, 10, 15].map((v) => <button key={v} className="btn sm" title={`New salary ${fmt$(Math.round((p.salary * (1 + v / 100)) / 50) * 50)}/mo · morale up`} onClick={() => dispatch({ t: "raise", id: p.id, pct: v })}>Raise {v}%</button>)}</div>
    </div>
    <Grow s={s} p={p} />
    <div className="row between small" style={{ flexWrap: "wrap", gap: 8 }}>
      <span><span className="mute">Works</span> {{ onsite: "on-site, a desk of their own", hybrid: "hybrid, shares a desk", remote: "remote, no desk" }[p.mode ?? "onsite"]}</span>
      <div className="seg" role="group" aria-label="How they work">{(["onsite", "hybrid", "remote"] as const).map((m) => <button key={m} aria-pressed={(p.mode ?? "onsite") === m} onClick={() => dispatch({ t: "workMode", id: p.id, mode: m })}>{{ onsite: "On-site", hybrid: "Hybrid", remote: "Remote" }[m]}</button>)}</div>
    </div>
    <Relocate s={s} p={p} />
    <div className="row between small" style={{ flexWrap: "wrap", gap: 8 }}>
      <span><span className="mute">Promotion</span> {p.internUntil != null ? "interns get an offer at the end of the internship" : !next ? "at the top of the ladder" : eligible(p) ? <><b className="good">ready for {nextTitle(p)}</b>{p.readySince == null && nextRound(s) !== "now" ? <span className="dim"> · next promotion round: {nextRound(s)}</span> : null}</> : <>{nextTitle(p)} needs {next.k} {next.need} (now {Math.round(next.v)}){next.mix && <span className="dim tiny"> · {next.mix}</span>}</>}</span>
      <div className="row" style={{ gap: 4 }}>
        {next && <button className="btn sm primary" disabled={!eligible(p)} title={eligible(p) ? promoCase(s, p) : "Not ready yet: promoting too early hurts their output and the team's trust"} onClick={() => { setOffer(promoWant(s, p)); }}>Promote to {nextTitle(p)}…</button>}
        {p.track === "ic" && p.internUntil == null && <button className="btn sm" disabled={!canLeadTrack(p)} title={canLeadTrack(p) ? "Moves them to the management track: Team Lead, then Manager, then Director or C-level" : `Team Lead needs Senior level (now ${LV[p.level]}) and leadership ${LEAD_MIN[3]} (now ${Math.round(p.lead)}). Leadership grows with seniority, mentoring and leading.`} onClick={() => dispatch({ t: "toManagement", id: p.id })}>Make Team Lead{canLeadTrack(p) ? "" : ` · needs ${p.level < 2 ? "Senior" : `leadership ${LEAD_MIN[3]}`}`}</button>}
      </div>
    </div>
    {offer != null && eligible(p) && (() => { const want = promoWant(s, p), nm = localMarket(s, p, Math.min(5, p.level + 1)), pa = promoAcceptP(s, p, offer), pct = Math.round((offer / p.salary - 1) * 100);
      return <div className="stack" style={{ gap: 8, borderTop: "1px solid var(--line)", paddingTop: 8 }}>
        <div className="row between small"><span>Offer as <b>{nextTitle(p)}</b>: <b className="num">{fmt$(offer)}/mo</b> <span className="mute">(+{pct}% · market ≈ {fmt$(nm)}{p.counter ? ` · they asked for ${fmt$(p.counter)}` : ""})</span></span>
          <span className={pa >= 0.75 ? "good" : pa >= 0.45 ? "warn" : "bad"}>{Math.round(pa * 100)}% they accept</span></div>
        <input type="range" min={p.salary} max={Math.max(p.salary * 1.5, nm * 1.1)} step={50} value={offer} onChange={(e) => setOffer(+e.target.value)} aria-label="Salary with the promotion" />
        <div className="row" style={{ gap: 6 }}>
          <button className="btn sm ghost" onClick={() => setOffer(p.salary)}>Same pay</button>
          <button className="btn sm ghost" onClick={() => setOffer(Math.round((p.salary * 1.05) / 50) * 50)}>+5%</button>
          <button className="btn sm ghost" onClick={() => setOffer(want)}>What they expect</button>
          <span className="spacer" />
          <button className="btn sm ghost" onClick={() => setOffer(null)}>Cancel</button>
          <button className="btn sm primary" onClick={() => { dispatch({ t: "promote", id: p.id, salary: offer }); setOffer(null); }}>Offer the promotion</button></div>
        <span className="dim tiny">Below what they expect, they may turn it down and name a number; accepted, a smaller raise lifts morale less. Pay far under the market makes them likelier to leave.</span>
      </div>; })()}
    <div className="row between small" style={{ flexWrap: "wrap", gap: 8 }}>
      <span className="mute">{prob ? "On probation: no severance, no notice." : <span title={severanceInfo(s, p).parts.join("\n")}>Letting them go costs {fmt$(sev)} under {severanceInfo(s, p).law}{severanceInfo(s, p).parts.length ? ` (${severanceInfo(s, p).parts.map((x) => x.split(":")[0].toLowerCase()).join(" + ")})` : ""}.</span>} The team's morale dips.</span>
      <button className={"btn sm" + (armed ? " primary" : " ghost")} onClick={() => { if (armed) { dispatch({ t: "letGo", id: p.id }); setArmed(false); } else setArmed(true); }}>{armed ? `Confirm: let ${p.name.split(" ")[0]} go${sev ? ` · ${fmt$(sev)}` : ""}` : "Let go…"}</button>
    </div>
  </section>;
}

/** [M74] Mentoring and training. */
function Grow({ s, p }: { s: GameState; p: Person }) {
  const [sk, setSk] = useState(() => { const r = craft(p); return Math.max(0, ["Code", "Design", "Ops", "Sales", "Support"].indexOf(r.k.split(" & ")[0])); });
  const mine = craft(p).v, mentor = s.people.find((x) => x.id === p.mentor), mentees = s.people.filter((x) => x.mentor === p.id);
  const can = s.people.filter((m) => m !== p && craft(m).v >= mine + 15 && (s.people.filter((x) => x.mentor === m.id && x !== p).length < MAX_MENTEES));
  const t = p.training && s.day <= p.training.until ? p.training : null, yr = year(s);
  const cost = (k: keyof typeof TRAINING) => Math.round(TRAINING[k].cost * (1 + Math.max(0, yr - 1998) * 0.02) / 50) * 50;
  const skName = ["Code", "Design", "Ops", "Sales", "Support"];
  return <>
    <div className="row between small" style={{ flexWrap: "wrap", gap: 8 }}>
      <span><span className="mute">Mentor</span> {mentor ? <b>{mentor.founder ? "You" : firstName(mentor)}</b> : p.founder ? "—" : "nobody"}{mentees.length ? <span className="mute"> · mentors {mentees.map((m) => firstName(m)).join(", ")}</span> : null}{mentor ? <span className="good"> · learns 60% faster</span> : null}</span>
      {!p.founder && <select aria-label="Choose a mentor" value={p.mentor ?? ""} onChange={(e) => dispatch({ t: "mentor", id: p.id, mentor: e.target.value })} style={{ width: "auto" }}>
        <option value="">{can.length || mentor ? "No mentor" : "Nobody is far enough ahead"}</option>
        {[...(mentor && !can.includes(mentor) ? [mentor] : []), ...can].map((m) => <option key={m.id} value={m.id}>{m.founder ? "You" : m.name} · {craft(m).k} {Math.round(craft(m).v)} · gives 10% of their time</option>)}
      </select>}
    </div>
    <div className="row between small" style={{ flexWrap: "wrap", gap: 8 }}>
      <span><span className="mute">Training</span> {t ? <b>{TRAINING[t.kind].l}: {skName[t.sk]}{t.kind !== "books" ? (s.day < t.from ? `, from ${shortDate(s, t.from)}` : ", away now") : ""} until {shortDate(s, t.until)}</b> : "none"}</span>
      {!t && <div className="row" style={{ gap: 4 }}>
        <select aria-label="Skill to train" value={sk} onChange={(e) => setSk(+e.target.value)} style={{ width: "auto" }}>{skName.map((n, i) => <option key={n} value={i}>{n}</option>)}</select>
        <button className="btn sm" title="25% faster learning for 30 days, no time off" onClick={() => dispatch({ t: "train", id: p.id, kind: "books", sk })}>{yr >= 2012 ? "Online course" : "Books"} · {fmt$(cost("books"))}</button>
        <button className="btn sm" title={`${TRAINING.course.away} working days away, practising ${skName[sk]} at 4× the usual pace; starts in a week`} onClick={() => dispatch({ t: "train", id: p.id, kind: "course", sk })}>Course · 5 days · {fmt$(cost("course"))}</button>
        <button className="btn sm" title={`${TRAINING.conf.away} working days away, ${skName[sk]} at 2.5× pace, morale +8; starts in a week`} onClick={() => dispatch({ t: "train", id: p.id, kind: "conf", sk })}>Conference · 3 days · {fmt$(cost("conf"))}</button>
      </div>}
    </div>
  </>;
}

const EV_ICON: Record<string, string> = { join: "●", pay: "€", promo: "▲", mgr: "▲", no: "✕", team: "⇄", office: "⌂", mode: "⌂", train: "✎", mentor: "✎", intern: "▲", notice: "!", stay: "€", star: "★", seat: "◆" };
/** Someone's career with you: pay over time against the market, and every raise, promotion and move. */
export function Career({ s, p, end }: { s: GameState; p: Person; end?: number }) {
  const today = end ?? s.day, gone = end != null;
  const [all, setAll] = useState(false);
  const log = p.log ?? [], start = p.founder ? 0 : p.hired;
  const first = log.find((e) => e.was != null)?.was ?? log[0]?.sal ?? p.salary;
  const promos = log.filter((e) => e.k === "promo" || e.k === "mgr").length;
  const salAt = (d: number) => { let v = first; for (const e of log) if (e.d <= d) v = e.sal; return d >= today ? p.salary : v; };
  const lvlAt = (d: number) => p.level - log.filter((e) => (e.k === "promo" || (e.k === "mgr" && e.was != null && e.sal > e.was)) && e.d > d).length;
  const span = today - start, stepD = Math.max(7, Math.ceil(span / 120)), days: number[] = [];
  for (let d = start; d < today; d += stepD) days.push(d);
  days.push(today);
  const rows = [...log].reverse(), shown = all ? rows : rows.slice(0, 8);
  const ch = p.salary / Math.max(1, first) - 1;
  return <section className="stack" style={{ gap: 8 }}>
    <div className="eyebrow">Career {p.founder ? "" : gone ? "with you (until they left)" : "with you"}</div>
    <div className="facts">
      <div><span>Started at</span><b>{fmt$(first)}/mo</b></div>
      <div><span>{gone ? "Last salary" : "Now"}</span><b>{fmt$(p.salary)}/mo{Math.abs(ch) >= 0.005 ? <span className={ch > 0 ? "good" : "bad"}> {ch > 0 ? "+" : "−"}{Math.round(Math.abs(ch) * 100)}%</span> : null}</b></div>
      {!p.founder && !gone && <div><span>Market for {titleOf(p).split(" ")[0]}</span><b>{fmt$(localMarket(s, p))}/mo</b></div>}
      <div><span>Promotions</span><b>{promos}</b></div>
      <div><span>Paid so far</span><b>{fmt$(p.paid ?? 0)}</b></div>
    </div>
    {days.length > 2 && <Chart h={90} series={[{ v: days.map(salAt), c: "var(--acc)", name: "Salary" }, ...(p.founder ? [] : [{ v: days.map((d) => localMarket(s, p, Math.max(0, lvlAt(d)), d)), c: "var(--mute)", name: "Market pay for their level", dash: true }])]} fmt={(v) => fmt$(v)} lo={Math.floor(Math.min(...days.map(salAt), ...(p.founder ? [] : days.map((d) => localMarket(s, p, Math.max(0, lvlAt(d)), d)))) * 0.8 / 100) * 100} xl={(i) => `${shortDate(s, days[i])} ${year(s, days[i])}`} />}
    <div className="stack" style={{ gap: 4 }}>
      {shown.map((e, i) => <div key={i} className="row small" style={{ gap: 8, alignItems: "baseline" }}>
        <span className="num dim" style={{ width: 92, flex: "none" }}>{shortDate(s, e.d)} {year(s, e.d)}</span>
        <span className={e.k === "promo" || e.k === "mgr" || e.k === "intern" || e.k === "seat" ? "good" : e.k === "no" || e.k === "notice" ? "warn" : "dim"} style={{ width: 14, flex: "none" }}>{EV_ICON[e.k]}</span>
        <span style={{ flex: 1 }}>{e.t}</span>
        {e.was != null && <span className="num">{fmt$(e.was)} → <b>{fmt$(e.sal)}</b> <span className={e.sal > e.was ? "good" : "bad"}>{pctCh(e.sal, e.was)}</span></span>}
      </div>)}
      {(all || rows.length <= 8) && <div className="row small" style={{ gap: 8, alignItems: "baseline" }}><span className="num dim" style={{ width: 92, flex: "none" }}>{p.founder ? "" : `${shortDate(s, p.hired)} ${year(s, p.hired)}`}</span><span className="good" style={{ width: 14, flex: "none" }}>●</span><span style={{ flex: 1 }}>{p.founder ? "Founder" : `Joined as ${joinedTitle(p)} at ${fmt$(first)}/mo`}</span></div>}
      {rows.length > 8 && <button className="btn sm ghost" onClick={() => setAll(!all)}>{all ? "Show less" : `Show all ${rows.length}`}</button>}
      {!log.length && <span className="dim tiny">Raises, promotions, team and office moves and courses will show here as they happen.</span>}
    </div>
  </section>;
}

/** Offer someone a move to an office in another city: new local salary, a relocation package, and they may say no. */
/** a pay change in %, with one decimal under 1% so a small cut never reads "−0%" */
const pctCh = (a: number, b: number) => { const v = Math.abs(a / b - 1) * 100; return `${a >= b ? "+" : "−"}${v < 1 ? v.toFixed(1) : Math.round(v)}%`; };
function Relocate({ s, p }: { s: GameState; p: Person }) {
  // only offices you work in with a free desk for them: not ones let to a tenant, not full ones
  const need = deskNeed(p.mode === "remote" ? "onsite" : p.mode);
  const away = s.offices.filter((o) => needsMove(s, p, o.id)), targets = away.filter((o) => !o.sublet?.whole && officeCap(s, o) - desksUsed(s, o) >= need), hidden = away.length - targets.length;
  const [oid, setOid] = useState(""), [sal, setSal] = useState(0);
  if (!away.length) return null;
  if (!targets.length) return <p className="mute small">No office in another city has a free desk for {p.name.split(" ")[0]}: {hidden === 1 ? "the other one is" : `all ${hidden} are`} full or let to a tenant.</p>;
  const o = s.offices.find((x) => x.id === oid), fair = o ? fairOffer(s, p, o.id) : 0, offer = sal || fair;
  const P = o ? relocP(s, p, o.id, offer) : 0, cost = o ? relocCost(s, p, o.id, offer) : 0, there = o ? marketRole(s, { city: o.city }, p.role, p.level) : 0, tie = o ? homeTie(s, p, o.city) : 0;
  const home = livesIn(s, p), c = P > 0.6 ? "var(--good)" : P > 0.35 ? "var(--warn)" : "var(--bad)";
  return <div className="stack small" style={{ gap: 6 }}>
    <div className="row between" style={{ flexWrap: "wrap", gap: 8 }}>
      <span><span className="mute">Lives in</span> {home ? <><Flag cc={cityById(home).cc} /> {cityById(home).l}</> : <><Flag cc={p.cc} /> {CNAME[p.cc] ?? p.cc}</>}</span>
      <select aria-label="Relocate to" value={oid} onChange={(e) => { setOid(e.target.value); setSal(0); }} style={{ width: "auto" }}>
        <option value="">Relocate to…</option>{targets.map((t) => <option key={t.id} value={t.id}>{t.name}, {cityById(t.city).l} · {Math.floor(officeCap(s, t) - desksUsed(s, t))} free</option>)}</select>{hidden > 0 && <span className="dim tiny" title="Offices let to a tenant or with no free desk aren't listed">{hidden} full or let, not listed</span>}</div>
    {o && <div className="gitem" style={{ display: "grid", gap: 6 }}>
      <div className="row between"><span>Market for their level in {cityById(o.city).l}: <b className="num">{fmt$(there)}</b> <span className="dim">(where they are now: {fmt$(localMarket(s, p))})</span></span><span className="dim tiny">same position vs market: {fmt$(fair)}</span></div>
      <div className="row" style={{ gap: 8 }}>
        <label className="mute">New salary</label><input type="number" step={50} value={offer} onChange={(e) => setSal(+e.target.value)} style={{ width: 100 }} aria-label="Salary after the move" />
        <span><span className="pbar"><i style={{ width: `${P * 100}%`, background: c }} /></span> <b className="num" style={{ color: c }}>{Math.round(P * 100)}%</b> <span className="mute">they say yes</span></span>
        <button className="btn sm primary" disabled={s.cash < cost} onClick={() => { const r = dispatch({ t: "relocate", id: p.id, office: o.id, salary: offer }); void r; setOid(""); }}>Offer the move · {fmt$(cost)}</button></div>
      {tie !== 0 && <span className={"small " + (tie > 0 ? "good" : "warn")}>{tie > 0 ? `Going home to ${CNAME[p.cc] ?? p.cc}: much easier to say yes.` : `Leaving ${CNAME[p.cc] ?? p.cc}, their own country: harder to say yes.`}</span>}
      <span className="dim tiny">The company pays a relocation package ({fmt$(cost)}: about a month's pay + moving{cityById(o.city).cc !== (home ? cityById(home).cc : p.cc) ? " + papers abroad" : ""}). People weigh real pay (salary against the local market), how much richer the new place is, and their roots: family and years where they live. If they say no, they won't like being asked again soon.</span>
    </div>}
  </div>;
}

/** Why morale is what it is: the parts of its target, where it's heading, and its history. */
function MoralePanel({ s, p }: { s: GameState; p: Person }) {
  const parts = moraleParts(s, p), base = parts.find((x) => x.k === "Base"), rest = parts.filter((x) => x !== base).sort((a, b) => a.v - b.v);
  const target = moraleTarget(s, p), now = p.morale, recent = now - target;
  const mh = p.mh ?? [], max = Math.max(10, ...rest.map((x) => Math.abs(x.v)));
  return <section className="stack" style={{ gap: 8 }}>
    <div className="eyebrow">Morale {Math.round(now)} · heading to {Math.round(target)}</div>
    <div className="grid g2" style={{ alignItems: "start" }}>
      <div className="stack" style={{ gap: 4 }}>
        <div className="row between small"><span className="mute">Starting point</span><b className="num">{Math.round(base?.v ?? 0)}</b></div>
        {rest.map((x) => <div key={x.k} className="row small" style={{ gap: 8 }} title={x.tip}>
          <span style={{ width: 150, flex: "none" }}>{x.k}</span>
          <div style={{ flex: 1, position: "relative", height: 12 }}>
            <i style={{ position: "absolute", top: 0, bottom: 0, left: x.v < 0 ? `${50 - (Math.abs(x.v) / max) * 50}%` : "50%", width: `${(Math.abs(x.v) / max) * 50}%`, background: x.v < 0 ? "var(--bad)" : "var(--good)", borderRadius: 3, opacity: 0.8 }} />
            <i style={{ position: "absolute", left: "50%", top: -2, bottom: -2, width: 1, background: "var(--mute)" }} /></div>
          <b className={"num " + (x.v < 0 ? "bad" : "good")} style={{ width: 40, textAlign: "right" }}>{Math.abs(x.v) < 0.05 ? "±" : x.v > 0 ? "+" : "−"}{Math.abs(x.v) < 10 ? Math.abs(x.v).toFixed(1) : Math.round(Math.abs(x.v))}</b></div>)}
        <div className="row between small" style={{ borderTop: "1px solid var(--line)", paddingTop: 4 }}><b>Where it's heading</b><b className="num">{Math.round(target)}</b></div>
        {Math.abs(recent) >= 2 && <span className="tiny mute">Now {recent > 0 ? `${Math.round(recent)} above` : `${Math.round(-recent)} below`} that, from recent events ({recent > 0 ? "a raise, promotion, course or holiday" : "a refusal, a turned-down request or a colleague let go"}); it drifts back by about 1% of the gap a day.</span>}
      </div>
      <div>{mh.length > 2 ? <Chart h={120} series={[{ v: mh.map((x) => x[1]), c: "var(--acc)", name: "Morale" }, { v: mh.map((x) => x[2]), c: "var(--mute)", name: "Heading to", dash: true }]} lo={0} hi={100} fmt={(v) => String(Math.round(v))} xl={(i) => `${shortDate(s, mh[i][0])} ${year(s, mh[i][0])}`} />
        : <span className="dim small">The history fills in week by week.</span>}
        <span className="dim tiny">Below 45 people slow down and start looking elsewhere; above 70 they're happy. Hover a line for how it's computed.</span></div>
    </div>
  </section>;
}

/** "Welcome aboard": a pop-up the moment someone joins (your offer accepted, an applicant hired, or a manager's hire). */
export function HiredHost({ s }: { s: GameState }) {
  const known = useRef<{ game: string; ids: Set<string> } | null>(null), [queue, setQueue] = useState<string[]>([]);
  useEffect(() => {
    if (!known.current || known.current.game !== s.gameId) { known.current = { game: s.gameId, ids: new Set(s.people.map((p) => p.id)) }; return; }
    const fresh = s.people.filter((p) => !known.current!.ids.has(p.id) && !p.founder && s.day - p.hired <= 2).map((p) => p.id);
    for (const p of s.people) known.current.ids.add(p.id);
    if (fresh.length) setQueue((q) => [...q, ...fresh]);
  });
  const p = s.people.find((x) => x.id === queue[0]);
  useEffect(() => { if (queue.length && !p) setQueue((q) => q.slice(1)); }, [queue, p]);
  if (!p) return null;
  const t = teamOf(s, p.id), next = () => setQueue((q) => q.slice(1)), w = workPlace(s, p);
  return <div className="overlay" onClick={next}>
    <div className="modal" style={{ maxWidth: 440, textAlign: "center" }} onClick={(e) => e.stopPropagation()} role="dialog" aria-label={`${p.name} joined`}>
      <div className="eyebrow" style={{ color: "var(--good)" }}>✓ Offer accepted</div>
      <div style={{ display: "grid", placeItems: "center", margin: "10px 0" }}><Av p={p} xl shirt={t?.color} /></div>
      <h2 style={{ margin: 0 }}><Flag cc={p.cc} /> {p.name} joins {s.company?.name ?? "you"}</h2>
      <p className="mute">{titleOf(p)}{t ? ` · ${t.name} team` : ""} · {fmt$(p.salary)}/month · works from {w.l}{p.mode === "remote" ? " (remote)" : p.mode === "hybrid" ? " (hybrid)" : ""}</p>
      <p className="small dim">{p.trait} · starts today{queue.length > 1 ? ` · ${queue.length - 1} more joined` : ""}</p>
      <div className="row" style={{ justifyContent: "center", gap: 8 }}><button className="btn primary" onClick={next}>{queue.length > 1 ? "Next" : "Great"}</button>
        <button className="btn" onClick={() => { next(); dispatchEvent(new CustomEvent("sf:person", { detail: p.id })); }}>Open their card</button></div>
    </div></div>;
}
