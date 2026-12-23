import { calDaysFor } from "../../engine/holidays";
import { hqCountry } from "../../engine/ledger";
import { ClientStats } from "./ClientStats";
import { useDeepTab } from "../kit";
import { adbudg } from "../../engine/models";
import { owedBy } from "../../engine/collections";
import { useEffect, useState } from "react";
import { fmt$, isSolo, shortDate, year, type GameState, type Offer } from "../../engine";
import { jobHolidays } from "../../engine/vacation";
import { netPay, salaryStr } from "../../engine/life";
import { Flag } from "../face";
import { TRAIT_GOOD, TRAIT_LABEL, contractPct, gigLambda, gigPayFor, knowsClient, owedTotal, profile, projectLambda, teamMeetsBar , clientTeams, jobLimit } from "../../engine/contracts";
import { dayRate } from "../../engine/data/gigs";
import { techLevel } from "../../engine/work";
import { offerEta, autoPick, clientTeam, salesLead } from "../../engine/contracts";
import { priceLevel, cityById } from "../../engine/data/offices";
import { openDeep } from "../kit";
import { Av, Bar, Pill, Tabs, type Props } from "../kit";
import { passP } from "../../engine/career";
import { slowdown, etaAt, contractShare, penRate, PEN_CAP, teamFreeIn, jobNeeds } from "../../engine/contracts";
import { LV, SKILLS, flag } from "../../engine/data/people";
import { knowsYou, nextStep } from "../../engine/career";
const roleLabel = (x: { role?: string; lvl?: number; track?: number }) => (x.track != null ? x.role ?? "" : `${LV[x.lvl ?? 1]} ${x.role ?? "developer"}`);
import { core } from "../../engine/people";
import { demand } from "../../engine/macro";
import { extensionP, flexKnown, flexLabel, typeFlex } from "../../engine/extensions";
import { dispatch } from "../store";

function Traits({ s, name }: { s: GameState; name: string }) {
  if (!knowsClient(s, name)) return <span className="dim tiny">New client: you'll learn how they negotiate and pay by working with them.</span>;
  const pr = profile(s, name);
  const t = Object.entries(pr).filter(([k, v]) => TRAIT_LABEL[k][v]);
  return <div className="reqs">{t.length ? t.map(([k, v]) => <Pill key={k} k={TRAIT_GOOD.has(v) ? "good" : "bad"}>{TRAIT_LABEL[k][v]}</Pill>) : <Pill>Easy-going</Pill>}</div>;
}

const eta = offerEta;

function FlexLine({ s, client, type, big }: { s: GameState; client: string; type: string; big: boolean }) {
  const c = s.clients[client];
  const k = c ? flexKnown(c) : { f: typeFlex(type, big), known: false };
  return <span className="small mute" title="How readily they move a deadline if you ask">Deadlines: <b className={k.f >= 0.45 ? "good" : k.f < 0.28 ? "bad" : "warn"}>{flexLabel(k.f)}</b>{k.known ? "" : ` (typical for a ${type}; you'll know after working with them)`}</span>;
}
function ExtBox({ s, c }: { s: GameState; c: import("../../engine").Contract }) {
  const [days, setDays] = useState(7);
  const p = extensionP(s, c, days), asks = c.asks ?? 0;
  return <div className="row small" style={{ gap: 8, marginBottom: 8 }}>
    <FlexLine s={s} client={c.client} type={c.ctype} big={!!c.big} />
    {c.ext ? <Pill k="info">+{c.ext} days granted</Pill> : null}
    <span style={{ marginLeft: "auto" }} className="row" >
      <div className="seg" role="group" aria-label="Extra days">{[3, 7, 14].map((d) => <button key={d} aria-pressed={days === d} onClick={() => setDays(d)}>+{d}d</button>)}</div>
      <button className="btn sm" disabled={asks >= 2} title={asks >= 2 ? "You've asked twice already" : "Every request costs a little goodwill; a no costs more"} onClick={() => dispatch({ t: "askExtension", id: c.id, days })}>Ask for more time · {Math.round(p * 100)}%</button>
    </span>
  </div>;
}

function AssignBox({ s, c }: { s: GameState; c: import("../../engine").Contract }) {
  const me = s.people.find((p) => p.founder)!;
  const mine = s.teams.find((t) => t.members.includes(me.id));
  const [team, setTeam] = useState(mine?.id ?? s.teams[0]?.id ?? "");
  const [share, setShare] = useState(1);
  const busy = (s.teams.find((t) => t.id === team)?.alloc.length ?? 0) > 0;
  return <div className="row" style={{ marginTop: 10, borderTop: "1px solid var(--line)", paddingTop: 10 }}>
    <span className="warn small">Nobody is working on this.</span>
    <select aria-label="Team" value={team} onChange={(e) => setTeam(e.target.value)} style={{ width: "auto" }}>{s.teams.map((t) => <option key={t.id} value={t.id}>{t.name}{t.members.includes(me.id) ? " (you)" : ""}</option>)}</select>
    {busy && !!s.teams.find((t) => t.id === team)?.manual && <label className="row small" style={{ gap: 6 }}><span className="mute">Time</span><input type="range" min={10} max={100} step={5} value={share * 100} onChange={(e) => setShare(+e.target.value / 100)} style={{ width: 110 }} /><span className="num">{Math.round(share * 100)}%</span></label>}
    <button className="btn sm primary" onClick={() => dispatch({ t: "assignContract", id: c.id, team, share: busy ? share : 1 })}>Assign</button>
  </div>;
}

export function CV({ s }: { s: GameState }) {
  const me = s.people.find((p) => p.founder)!;
  const my = (d: number) => new Date(new Date(s.start).getTime() + d * 864e5).toLocaleDateString("en-GB", { month: "short", year: "numeric" });
  const span = (a: number, b?: number) => { const m = Math.max(1, Math.round(((b ?? s.day) - a) / 30.4)); return `${m >= 12 ? `${Math.floor(m / 12)} yr${m >= 24 ? "s" : ""} ` : ""}${m % 12 ? `${m % 12} mo` : ""}`.trim(); };
  const clients = Object.values(s.clients).filter((c) => c.gigs > 0).sort((a, b) => b.gigs - a.gigs);
  const techs = Object.entries(me.tp).filter(([, v]) => v >= 5).sort((a, b) => b[1] - a[1]);
  const word = (v: number) => (v >= 80 ? "expert" : v >= 60 ? "advanced" : v >= 35 ? "intermediate" : v >= 15 ? "basic" : "beginner");
  return <div className="cvpage card">
    <div className="row" style={{ gap: 14, alignItems: "center" }}><Av p={me} xl /><div><h2 style={{ margin: 0 }}>Curriculum vitae</h2><div className="mute small">{me.name === "You" ? "You" : me.name} · <Flag cc={me.cc} /> Spain · {s.company ? `${s.myRoles?.[s.myRoles.length - 1]?.title ?? "Founder"} of ${s.company.name}` : s.employment ? `${roleLabel(s.employment)} at ${s.employment.client}` : "Available"}</div></div>
      <div style={{ marginLeft: "auto", textAlign: "right" }} className="small"><div className="mute">Reputation</div><b className="num">{Math.round(s.rep)}</b></div></div>
    <div className="cvgrid">
      <section><h4>Experience</h4>
        {s.company && <div className="cvjob"><div className="row between"><b>{s.company.name}</b><span className="mute small num">{s.company.founded ?? ""}–now</span></div>
          {(s.myRoles?.length ? s.myRoles : [{ day: s.regDay ?? 0, title: "Founder" }]).slice().reverse().map((r, k) => <div key={k} className="small">{r.title} <span className="dim">· from {my(r.day)}</span></div>)}
          <div className="dim tiny">Your company · {s.people.length} people</div></div>}
        {s.cv.slice().reverse().map((j, i) => <div key={i} className="cvjob">
          <div className="row between"><b>{j.company}</b><span className="mute small num">{my(j.from)} – {j.to != null ? my(j.to) : "now"} · {span(j.from, j.to)}</span></div>
          {j.roles.slice().reverse().map((r, k) => <div key={k} className="small">{r.title} <span className="dim">· from {my(r.day)}</span></div>)}
          <div className="dim tiny">{j.ctype}{j.why ? ` · ${j.why}` : ""}</div></div>)}
        {clients.length > 0 && <div className="cvjob"><div className="row between"><b>Freelance</b><span className="mute small num">{s.gigsDone} job{s.gigsDone === 1 ? "" : "s"}</span></div>
          <div className="small">{clients.slice(0, 8).map((c) => `${c.name} (${c.gigs})`).join(" · ")}{clients.length > 8 ? ` and ${clients.length - 8} more` : ""}</div>
          <div className="dim tiny">{clients.filter((c) => c.sat >= 70).length} happy clients · {clients.reduce((a, c) => a + c.onTime, 0)} on time, {clients.reduce((a, c) => a + c.late, 0)} late</div></div>}
        {!s.cv.length && !clients.length && !s.company && <div className="empty"><b>Nothing yet</b>Everyone starts somewhere: an internship, or a first small gig.</div>}
      </section>
      <section><h4>Skills</h4>
        {SKILLS.map((k, i) => <div key={k} className="skrow"><span>{k}</span><Bar v={me.sk[i]} /><span className="num small">{Math.round(me.sk[i])}</span></div>)}
        <h4 style={{ marginTop: 14 }}>Languages and tools</h4>
        {techs.length ? <div className="chips">{techs.map(([t, v]) => <span key={t} className="tchip" title={`${Math.round(v)}/100`}>{t} <span className="dim">· {word(v)}</span></span>)}</div> : <p className="mute small">None yet.</p>}
        <h4 style={{ marginTop: 14 }}>Languages</h4><p className="small">Spanish (native){year(s) >= 1998 ? " · English (school)" : ""}</p>
      </section>
    </div>
  </div>;
}

const lvlWord = (v: number) => (v >= 80 ? "expert" : v >= 60 ? "advanced" : v >= 35 ? "intermediate" : v >= 15 ? "basic" : v >= 5 ? "beginner" : "new to you");
function Needs({ s, o }: { s: GameState; o: Offer }) {
  const rows = jobNeeds(s, o);
  return <div className="needs" aria-label="What the job is made of">
    {rows.map((r) => <div key={r.kind} className="need">
      <span className="nk">{r.kind}</span><span className="num dim">{Math.round(r.share * 100)}%</span>
      {r.tech ? <span className="tchip">{r.tech}</span> : <span className="dim small">no special tools</span>}
      {r.tech && <span className={"small " + (r.level! >= 35 ? "good" : r.level! >= 5 ? "warn" : "mute")}>{lvlWord(r.level!)}{r.level! >= 5 ? ` · ${Math.round(r.level!)}` : ""}</span>}
      {r.gain > 0 && <span className="small info" title="What you'd learn by doing this part (power law of practice)">you’d gain +{r.gain}</span>}
    </div>)}
  </div>;
}

/** Sales autopilot: a salesperson takes suitable client work for the client team, by your rules. */
function AutoPilot({ s }: { s: GameState }) {
  const a = s.autoClients ?? { on: false, minDay: Math.round(dayRate(year(s)) * priceLevel(s) / 10) * 10, maxJobs: 2 };
  const sp = salesLead(s), t = clientTeam(s), pick = autoPick(s);
  const set = (v: Partial<typeof a>) => dispatch({ t: "autoClients", v: { ...a, ...v } });
  return <div className="card stack" style={{ gap: 6, marginBottom: 12 }}>
    <div className="row between"><b>Sales autopilot {a.on ? <Pill k="good">On</Pill> : <Pill>Off</Pill>}</b>
      {sp && t ? <button className={"btn sm" + (a.on ? "" : " primary")} onClick={() => set({ on: !a.on })}>{a.on ? "Turn off" : "Turn on"}</button>
        : <button className="btn sm" onClick={() => { sessionStorage.setItem("sf.jobpos", "sales"); openDeep("team", { team: "hiring" }); }} hidden={!!sp}>Hire a salesperson</button>}</div>
    <span className="mute small">{sp ? <>{sp.name.split(" ")[0]} (your {sp.level >= 4 ? "senior " : ""}salesperson) can take client work for {t ? <b>{t.name}</b> : "your client team"} without asking you: only jobs the team qualifies for, paying at least your minimum, that it can finish on time without delaying the work it already has. The best paid per day first, at most one a day. Before signing, {sp.name.split(" ")[0]} negotiates what you tick below: deadlines up to 50% too short are worth a try if they may ask for more time.</> : "A salesperson can take client work for you automatically, by rules you set: minimum day rate, how many jobs at once, never late. Hire one to turn it on."}</span>
    {sp && !t && <span className="small warn">No team is responsible for client work. Set one on Team → Teams (Responsible for: Client work).</span>}
    {sp && t && <div className="row small" style={{ gap: 14, flexWrap: "wrap" }}>
      <label className="row" style={{ gap: 6 }}><span className="mute">At least</span><input type="number" min={0} step={10} value={a.minDay} style={{ width: 80 }} onChange={(e) => set({ minDay: Math.max(0, +e.target.value || 0) })} /><span className="mute">a person-day</span></label>
      <label className="row" style={{ gap: 6 }}><span className="mute">Up to</span><select value={a.maxJobs} onChange={(e) => set({ maxJobs: +e.target.value })} style={{ width: "auto" }}><option value={0}>Auto: 1 per 3 people</option>{[1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30].map((n) => <option key={n} value={n}>{n}</option>)}</select><span className="mute">jobs at once per client team{a.maxJobs === 0 ? ` (now ${clientTeams(s).map((x) => `${x.name} ${jobLimit(s, x)}`).join(", ")})` : clientTeams(s).length > 1 ? ` (${clientTeams(s).length} teams)` : ""}</span></label>
      <span className="dim">Market day rate ≈ {fmt$(Math.round(dayRate(year(s)) * priceLevel(s)))}</span></div>}
    {sp && t && <div className="row small" style={{ gap: 12, flexWrap: "wrap" }}><span className="mute">{sp.name.split(" ")[0]} may negotiate:</span>
      {([["price", "a higher price", "Only where they think there's room; a small risk the client walks away"], ["time", "more time", "When your team's estimate is tight against the deadline"], ["pay", "a deposit and faster payment", "When the client is the kind who agrees"]] as const).map(([k, l, tip]) => <label key={k} className="row" style={{ gap: 4 }} title={tip}><input type="checkbox" checked={a.neg?.[k] !== false} onChange={(e) => set({ neg: { ...a.neg, [k]: e.target.checked } })} />{l}</label>)}</div>}
    {sp && t && a.on && <span className="dim tiny">{pick.o ? `Next pick: ${pick.o.client}, ${pick.o.title} (${fmt$(Math.round(gigPayFor(s, pick.o) / pick.o.d))} a day).` : pick.why}</span>}
  </div>;
}

function OfferList({ s, def }: { s: GameState; def: number }) {
  const list = s.offers.slice().sort((a, b) => b.arr - a.arr);
  const [sel, setSel] = useState(list[0]?.id);
  const o = list.find((x) => x.id === sel) ?? list[0];
  const tid = s.teams.find((t) => t.members.length)?.id ?? "t0";
  return <div className="md">
    <div className="mdlist" role="listbox" aria-label="Offers">{list.map((x) => { const bar = teamMeetsBar(s, tid, x);
      return <button key={x.id} role="option" aria-selected={x.id === o?.id} className="mditem" onClick={() => setSel(x.id)}>
        <div className="row between" style={{ flexWrap: "nowrap" }}><b className="ell">{x.title}</b><span className="num">{fmt$(gigPayFor(s, x))}</span></div>
        <div className="row between small mute" style={{ flexWrap: "nowrap" }}><span className="ell">{x.client}{(() => { const t = [...new Set(jobNeeds(s, x).map((n) => n.tech).filter(Boolean))]; return t.length ? ` · ${t.join(", ")}` : ""; })()}</span><span className={bar.ok ? "" : "warn"}>{bar.ok ? `${x.dl} working days` : `needs ${x.need}`}</span></div>
      </button>; })}</div>
    <div className="mddetail">{o && <OfferCard key={o.id + def} s={s} o={o} def={def} />}</div>
  </div>;
}

function OfferCard({ s, o, def }: { s: GameState; o: Offer; def: number }) {
  const eligible = s.teams.filter((t) => t.members.length);
  const ct = eligible.find((t) => t.focus === "clients");
  const [team, setTeam] = useState((ct && teamMeetsBar(s, ct.id, o) ? ct : eligible[0])?.id ?? "t0");
  const busy = (s.teams.find((t) => t.id === team)?.alloc.length ?? 0) > 0;
  const [share, setShare] = useState(def);
  const bar = teamMeetsBar(s, team, o);
  const pay = gigPayFor(s, o);
  const days = eta(s, o, team, busy ? share : 1);
  const late = days > o.dl;
  const blocked = s.employment ? "You have a full-time job." : o.kind === "project" && !s.company ? "Projects need a company." : o.big && !s.company ? "They only hire registered businesses (they need a proper invoice)." : !bar.ok ? `Needs skill ${o.need} on the main task (best on this team: ${Math.round(bar.best)}).` : "";
  return <article className="card offer">
    <div className="top2"><div><div className="mute small">{o.ctype} · {o.client}{o.kind === "project" && <> · <Pill k="info">Project</Pill></>}{s.clients[o.client] && <> · <span className="good">returning, satisfaction {Math.round(s.clients[o.client].sat)}</span></>}</div><h3 style={{ marginTop: 4 }}>{o.title}</h3></div>
      <div className="price"><b>{fmt$(pay)}</b><span className="mute small num">{fmt$(pay / o.d)}/person-day</span></div></div>
    <p className="mute small">{o.desc}</p>
    <Traits s={s} name={o.client} />
    <div className="reqs"><Pill k={bar.ok ? "good" : "bad"}>Skill {o.need}+</Pill><Pill>~{o.d} person-days</Pill></div>
    <Needs s={s} o={o} />
    <div className="row small"><span className="mute">Negotiate:</span>
      <button className="btn sm" disabled={o.neg.p} onClick={() => dispatch({ t: "negotiate", id: o.id, kind: "p10" })}>+10%</button>
      <button className="btn sm" disabled={o.neg.p} onClick={() => dispatch({ t: "negotiate", id: o.id, kind: "p25" })}>+25%</button>
      <button className="btn sm" disabled={o.neg.t} onClick={() => dispatch({ t: "negotiate", id: o.id, kind: "t" })}>More time</button>
      <button className="btn sm" disabled={o.neg.d || o.dep >= 0.5} onClick={() => dispatch({ t: "negotiate", id: o.id, kind: "dep" })}>50% upfront</button>
      <button className="btn sm" disabled={o.neg.n || !o.net} onClick={() => dispatch({ t: "negotiate", id: o.id, kind: "net" })}>Pay on delivery</button>
      {salesLead(s) && !(o.neg.p && o.neg.t && o.neg.d && o.neg.n) && <button className="btn sm primary" title={`${salesLead(s)!.name.split(" ")[0]} reads the client (sales skill ${Math.round(salesLead(s)!.sk[3])}): pushes the price only where there's room, asks for time if the deadline is tight, and for a deposit and faster payment when the client is open to it`} onClick={() => dispatch({ t: "salesNegotiate", id: o.id, team })}>Let {salesLead(s)!.name.split(" ")[0]} negotiate</button>}</div>
    {(() => { const owes = owedBy(s, o.client), cl0 = s.clients[o.client], tot = owes.reduce((x, i) => x + i.amt, 0), nc = o.neg.c ?? {};
      return <>{(owes.length > 0 || (cl0?.unpaid ?? 0) > 0 || (cl0?.latePay ?? 0) > 1) && <p className="small warn">{owes.length ? `${o.client} still owes you ${fmt$(tot)} (${Math.max(...owes.map((i) => s.day - i.due))} days late).` : cl0?.unpaid ? `${o.client} never paid you ${cl0.unpaid === 1 ? "once" : `${cl0.unpaid} times`}.` : `${o.client} has paid you late ${cl0!.latePay} times.`} Protect yourself with a clause.</p>}
        <div className="row small"><span className="mute">Clauses:</span>
          <button className="btn sm" disabled={!!nc.late || !!o.cl?.late} title="Late-payment interest written into the contract: they pay sooner and a burofax works better" onClick={() => dispatch({ t: "clause", id: o.id, kind: "late" })}>{o.cl?.late ? "✓ Late fees" : "Late fees"}</button>
          <button className="btn sm" disabled={!!nc.keep || !!o.cl?.keep} title="You hand over the code only once they've paid: they rarely default" onClick={() => dispatch({ t: "clause", id: o.id, kind: "keep" })}>{o.cl?.keep ? "✓ Code held until paid" : "Code held until paid"}</button>
          {owes.length > 0 && <button className="btn sm" disabled={!!nc.settle} onClick={() => dispatch({ t: "clause", id: o.id, kind: "settle" })}>Pay the {fmt$(tot)} first</button>}</div></>; })()}
    {o.replies.length > 0 && <div className="stack" style={{ gap: 4 }}>{o.replies.map((r, i) => <div key={i} className="quote">{r}</div>)}</div>}
    <p className="small"><b>Payment:</b> {o.dep ? `${Math.round(o.dep * 100)}% upfront, the rest ` : "all "}{o.net ? `${o.net} days after delivery` : "on delivery"} · <b>Deadline</b> {o.dl} working days <span className="dim">(due {shortDate(s, s.day + calDaysFor(s, s.day, o.dl, hqCountry(s)))} if you sign today; weekends and holidays don't count)</span> · <FlexLine s={s} client={o.client} type={o.ctype} big={o.big} /> · late: −{Math.round(penRate(o) * 100)}% a day, up to −{Math.round(PEN_CAP * 100)}%; very late and they cancel · open {o.exp - s.day} more days</p>
    {(() => { const f = teamFreeIn(s, team); return f.days > 0 ? <p className="small mute">{s.teams.find((t) => t.id === team)?.name} is {Math.round(f.committed * 100)}% committed to client work and free again in ≈{f.days} days.</p> : null; })()}
    <div className="row" style={{ borderTop: "1px solid var(--line)", paddingTop: 10 }}>
      {eligible.length > 1 && <select aria-label="Team" value={team} onChange={(e) => setTeam(e.target.value)} style={{ width: "auto" }}>{eligible.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>}
      {busy && <label className="row small" style={{ gap: 6 }}><span className="mute">Time</span><input type="range" min={10} max={100} step={5} value={share * 100} onChange={(e) => setShare(+e.target.value / 100)} style={{ width: 110 }} aria-label="Share of the team's time" /><span className="num">{Math.round(share * 100)}%</span></label>}
      <span className={"small " + (late ? "warn" : "mute")}>≈ {isFinite(days) ? days : "—"} working days{late ? " · late (−10%)" : ""}</span>
      <span className="spacer" />
      <button className="btn primary" disabled={!!blocked} title={blocked} onClick={() => dispatch({ t: "takeOffer", id: o.id, team, share: busy ? share : 1 })}>{blocked ? "Can't take" : "Take it"}</button>
    </div>
    {blocked && <span className="warn tiny">{blocked}</span>}
    {busy && !blocked && slowdown(s, team, share).map(({ c, left, now, after }) => <span key={c.id} className={"tiny " + (after != null && after > left ? "warn" : "mute")}>Slows {c.title}: {now != null && after != null ? `≈${now}d → ≈${after}d, ${after > left ? `${after - left} days past its deadline` : `${left - after} days to spare`}` : `${left} days to its deadline (not enough progress yet to estimate)`}</span>)}
  </article>;
}

/** Your current job and any job offer (Client work and Personal → Jobs for you). */
export function MyJob({ s }: { s: GameState }) {
  const e = s.employment, jo = s.jobOffer;
  return <>
    {e && <div className="card" style={{ borderColor: "var(--info)", marginBottom: 14 }}><div className="row between"><div><h3>{roleLabel(e)} at {e.client}</h3><p className="mute small">{salaryStr(e.salary)}, {Math.round((s.day - e.since) / 30)} months in. {e.intern ? "Internship review" : "Next review"} {s.day < e.raiseAt ? `in ${e.raiseAt - s.day} days` : "soon"}: {(() => { const n = nextStep(s); return n.top ? "top of the ladder." : Math.round(n.have) >= n.need ? `your ${n.skill} ${Math.round(n.have)} already meets the ${n.title} bar.` : `${n.title} needs ${n.skill} ${n.need} (you: ${Math.round(n.have)}).`; })()} No freelancing while employed.</p></div>
      <div className="row"><button className="btn" onClick={() => dispatch({ t: "askPromotion" })}>Ask for a promotion</button><button className="btn danger" onClick={() => dispatch({ t: "quitJob" })}>Quit the job</button></div></div>
      {(() => { const h = jobHolidays(s), me = s.people.find((p) => p.founder)!; return <div className="row small" style={{ marginTop: 10, gap: 8 }}>
        <span className="mute">Holidays</span><b className="num">{h.left} of {h.total} days left</b><span className="dim">· fatigue {Math.round(me.fatigue)}%</span>
        {me.vac ? <Pill k="info">{s.day >= me.vac.from ? "On holiday" : "Booked"}: {me.vac.days} day{me.vac.days === 1 ? "" : "s"}, back {shortDate(s, me.vac.to + 1)}</Pill>
          : <span className="row" style={{ gap: 4, marginLeft: "auto" }}>{[[1, "A day off"], [5, "A week"], [10, "Two weeks"]].map(([d, l]) => <button key={d} className="btn sm" disabled={h.left < (d as number)} onClick={() => dispatch({ t: "myVacation", days: d as number })}>{l}</button>)}</span>}
      </div>; })()}
      <label className="row small" style={{ marginTop: 10 }}><span className="mute">Evenings on your own products</span><input type="range" min={0} max={50} step={5} value={e.sideShare * 100} onChange={(x) => dispatch({ t: "sideShare", v: +x.target.value / 100 })} style={{ width: 160 }} /><span className="num">{(e.sideShare * 10).toFixed(1)} h/day</span><span className="dim">more hours, more fatigue</span></label></div>}
    {jo && <div className="card" style={{ borderColor: "var(--acc)", marginBottom: 14 }}><h3>{jo.client} offers you a full-time job</h3><p className="mute small" style={{ margin: "6px 0 10px" }}>{salaryStr(jo.salary)}, steady. You'd stop freelancing; your products get your evenings. Expires in {jo.expires - s.day} days.{!isSolo(s) && " You have employees, so you can't accept."}</p>
      <div className="row"><button className="btn primary" onClick={() => dispatch({ t: "acceptJob" })}>Accept</button><button className="btn" onClick={() => dispatch({ t: "counterJob" })}>Ask for 15% more</button><button className="btn ghost" onClick={() => dispatch({ t: "declineJob" })}>Decline</button></div></div>}
  </>;
}

/** Companies hiring someone like you (Personal → Jobs for you). */
export function JobsForYou({ s }: { s: GameState }) {
  const me = core(s.people.find((p) => p.founder)!);
  return <div className="stack">
      <MyJob s={s} />
      <p className="mute small">Companies hiring someone like you. The economy matters: demand is ×{demand(s).toFixed(2)} this year. Your skill {Math.round(me)}, reputation {Math.round(s.rep)}.{s.employment ? " You can apply while employed: accepting an offer means resigning." : !isSolo(s) ? " You have employees, so you can't take a job." : ""}</p>
      {s.applications.map((a) => <div key={a.id} className="alert tip"><div><b>Applied to {a.opening.company}</b><p>{roleLabel(a.opening)}. They'll answer by day {a.decide - s.day > 0 ? `${a.decide - s.day} from now` : "today"}.</p></div></div>)}
      {s.jobBoard.length ? <div className="card pad0 scroll"><table className="table"><thead><tr><th>Company</th><th>Role</th><th className="r">Gross a year</th><th className="r">Your chance</th><th></th></tr></thead><tbody>
        {s.jobBoard.map((o) => <tr key={o.id}><td><b>{o.company}</b><div className="dim tiny">{o.city ? `${flag(cityById(o.city).cc)} ${cityById(o.city).l} · ` : ""}{o.ctype}{o.remote ? " · remote" : ""} · closes in {o.expires - s.day}d</div></td><td>{roleLabel(o)}{knowsYou(s, o.company) > 0 && <> <Pill k="good">knows your work</Pill></>}{o.techs?.length ? <div className="chips" style={{ marginTop: 3 }}>{o.techs.map((t) => { const v = techLevel(s.people.find((p) => p.founder)!, t); return <span key={t} className={"tchip " + (v >= 35 ? "good" : v >= 5 ? "warn" : "mute")} title={`You: ${Math.round(v)}/100`}>{t}{v >= 5 ? ` · ${Math.round(v)}` : ""}</span>; })}</div> : null}<div className="dim tiny">bar: {o.intern ? "none, they train you" : `${SKILLS[o.track ?? 0]} ${o.need}`}</div></td><td className="r num">{fmt$(o.salary * 12)}<div className="dim tiny">≈ {fmt$(netPay(o.salary))} net/mo</div></td>
          <td className="r num">{Math.round(passP(s, o) * 100)}%</td><td className="r"><button className="btn sm primary" disabled={!isSolo(s) || s.applications.some((a) => a.opening.company === o.company)} onClick={() => dispatch({ t: "applyJob", id: o.id })}>Apply</button></td></tr>)}</tbody></table></div>
        : <div className="empty"><b>No openings right now</b>New ones appear every week, more in good years.</div>}
    </div>;
}

export function Work({ s }: Props) {
  const [tab, setTab] = useDeepTab<"offers" | "active" | "clients" | "stats" | "jobs" | "cv">("work", "offers");
  const e = s.employment;
  // [M120] your CV and the job board moved to Personal: old links follow them there
  useEffect(() => { if (tab === "jobs" || tab === "cv") { setTab("offers"); openDeep("life", { life: tab }); } }, [tab]);
  const [defShare, setDefShare] = useState(() => +(localStorage.getItem("sf.gigShare") ?? 1) || 1);
  const setDef = (v: number) => { setDefShare(v); try { localStorage.setItem("sf.gigShare", String(v)); } catch { /* private mode */ } };


  const owed = owedTotal(s);
  return <>
    <div className="head slim"><div><div className="eyebrow">Day rate ≈ {fmt$(dayRate(year(s)))} in {year(s)}</div><h1>Client work</h1></div>
      <div className="row" style={{ gap: 18 }}>
        {(() => { const m = 1 + adbudg(s.today.bizdev, 0, 1.5, 1.2, 0.6); return <div className="tstat" title={`Client offers a month. Time spent on "New business: finding clients" multiplies them (up to ×2.5): today ×${m.toFixed(2)}. Reputation and the economy also count.`}><span>New gigs{m > 1.05 ? ` · ×${m.toFixed(1)} from new business` : ""}</span><b>~{(gigLambda(s) * 22).toFixed(0)}/mo{s.prospectUntil > s.day ? " ×3" : ""}</b></div>; })()}
        <div className="tstat" title={s.company && s.people.length >= 3 ? "Sales on new business finds more" : "Needs a company of 3+"}><span>Projects</span><b>{s.company && s.people.length >= 3 ? `~${(projectLambda(s) * 22).toFixed(1)}/mo` : "—"}</b></div>
        <div className="tstat"><span>Delivered</span><b>{s.gigsDone}</b></div>
        <div className="tstat"><span>Owed to you</span><b>{fmt$(owed)}</b></div>
        <button className="btn" disabled={!!e || s.prospectUntil > s.day} onClick={() => dispatch({ t: "prospect" })}>{s.prospectUntil > s.day ? `Networking · ${s.prospectUntil - s.day}d` : "Look for clients"}</button></div></div>
    <MyJob s={s} />
    <Tabs tabs={[["offers", `Open offers (${s.offers.length})`], ["active", `In progress (${s.contracts.length})`], ["clients", "Clients and invoices"], ["stats", "Stats"]]} cur={tab} set={setTab} />
    {tab === "offers" && s.company && <AutoPilot s={s} />}
    {tab === "offers" && <div className="row small" style={{ gap: 8, margin: "0 0 10px" }}><span className="mute">New client work gets</span><div className="seg" role="group" aria-label="Default share of the team's time for new client work">{[1, 0.75, 0.5, 0.25].map((v) => <button key={v} aria-pressed={defShare === v} onClick={() => setDef(v)}>{v * 100}%</button>)}</div><span className="dim tiny">of the team's time, unless you change it on the offer. Other work keeps the rest.</span></div>}
    {tab === "offers" && (s.offers.length ? <OfferList s={s} def={defShare} />
      : <div className="empty"><b>No offers right now</b>{e ? "You have a job." : "Clients post on weekdays. Looking for clients triples the rate for a few days; a salesperson on New business does it all the time."}</div>)}
    {tab === "active" && (s.contracts.length ? <div className="stack">{s.contracts.map((c) => { const team = s.teams.find((t) => t.alloc.some((a) => a.target.kind === "contract" && a.target.id === c.id)); const left = c.dl - (s.day - c.start);
      return <div key={c.id} className="card"><div className="row between"><div><h3>{c.title}</h3><p className="mute small">{c.client} · {fmt$(c.pay)} · {team ? team.name : <span className="warn">no team on it</span>}</p></div><div className="stack" style={{ gap: 4, alignItems: "flex-end" }}><Pill k={left < 0 ? "bad" : left < 5 ? "warn" : ""}>{left < 0 ? `${-left} days late` : `${left} days left`}</Pill>
        {(() => { const sh = contractShare(s, c), e = sh ? etaAt(s, c, sh.share) : null; return e != null ? <span className={"tiny " + (e > left ? "bad" : "good")}>{e > left ? `At this pace: ${e - left} days late` : `At this pace: done in ≈${e}d`}{sh ? ` · ${Math.round(sh.share * 100)}% of ${s.teams.find((t) => t.id === sh.team)?.name}` : ""}</span> : null; })()}</div></div>
        <div style={{ margin: "10px 0" }}><Bar v={contractPct(c)} /></div>
        {(() => { const sh = contractShare(s, c), e = sh ? etaAt(s, c, sh.share) : null, el = s.day - c.start, end = Math.max(c.dl, el + (e ?? c.dl - el)), W = (x: number) => `${Math.min(100, (100 * x) / end)}%`;
          return <div title="Timeline: elapsed, projected finish, deadline" style={{ position: "relative", height: 14, background: "var(--panel2)", borderRadius: 4, margin: "0 0 10px", overflow: "hidden" }}>
            <i style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: W(el), background: "var(--line2)" }} />
            {e != null && <i style={{ position: "absolute", left: W(el), top: 4, height: 6, width: `calc(${W(el + e)} - ${W(el)})`, background: el + e > c.dl ? "var(--bad)" : "var(--good)", borderRadius: 3 }} />}
            <i style={{ position: "absolute", left: W(c.dl), top: 0, bottom: 0, width: 2, background: "var(--acc)" }} /></div>; })()}
        <ExtBox s={s} c={c} />
        <div className="stack" style={{ gap: 6 }}>{c.tasks.map((t) => <div key={t.id} className="task"><span>{t.kind}{t.tech && <span className="dim"> · {t.tech}</span>}</span><Bar v={(100 * t.done) / t.total} c={t.done >= t.total ? "var(--good)" : undefined} /><span className="who2">{t.done >= t.total ? <span className="dim tiny">Done</span> : t.who.length ? t.who.map((id) => { const p = s.people.find((x) => x.id === id); return p ? <Av key={id} p={p} /> : null; }) : <Pill k="warn">Unstaffed</Pill>}</span></div>)}</div>
        {!team && <AssignBox s={s} c={c} />}</div>; })}</div>
      : <div className="empty"><b>Nothing in progress</b>Take an offer to start.</div>)}
    {tab === "stats" && <ClientStats s={s} />}
    {tab === "clients" && <div className="grid g2">
      <div className="card pad0 scroll"><table className="table"><thead><tr><th>Client</th><th className="r">Jobs</th><th className="r">Paid</th><th>Satisfaction</th><th></th></tr></thead><tbody>
        {Object.values(s.clients).sort((a, b) => b.paid - a.paid).map((c) => <tr key={c.name}><td><b>{c.name}</b><div className="dim tiny">{c.type}{c.latePay ? ` · paid late ${c.latePay}×` : ""}</div></td><td className="r num">{c.gigs}</td><td className="r num">{fmt$(c.paid)}</td><td style={{ width: 110 }}><Bar v={c.sat} c={c.sat < 50 ? "var(--bad)" : c.sat < 70 ? "var(--warn)" : "var(--good)"} /></td>
          <td><button className="btn sm" disabled={s.day - c.asked < 60 || c.sat < 50 || !!e} onClick={() => dispatch({ t: "court", name: c.name })}>{s.day - c.asked < 60 ? "Asked" : "Ask for work"}</button></td></tr>)}
        {!Object.keys(s.clients).length && <tr><td colSpan={5} className="mute">No clients yet.</td></tr>}</tbody></table></div>
      <div className="card pad0 scroll"><table className="table"><thead><tr><th>Invoice</th><th className="r">Amount</th><th className="r">Due</th></tr></thead><tbody>
        {s.receivables.map((r) => <tr key={r.id}><td>{r.client}<div className="dim tiny">{r.title}</div></td><td className="r num">{fmt$(r.amt)}</td><td className={"r num " + (s.day > r.due ? "bad" : "")}>{s.day > r.due ? `${s.day - r.due}d late` : r.due === s.day ? "today" : `in ${r.due - s.day}d`}</td></tr>)}
        {!s.receivables.length && <tr><td colSpan={3} className="mute">Nobody owes you money.</td></tr>}</tbody></table></div>
    </div>}
  </>;
}
