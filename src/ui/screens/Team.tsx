import { leaderPlace } from "../../engine/placement";
import { engOptions, b2bPremium, ENG_L, type Eng } from "../../engine/employment";
import { hqCountry } from "../../engine/ledger";
const offCcOf = (s: GameState, office?: string) => { const of = s.offices.find((o) => o.id === office) ?? s.offices.find((o) => o.id === s.hq); return of ? cityById(of.city).cc : undefined; };
import { financeLead } from "../../engine/budget";
import { openDeep } from "../kit";
import { Orgs , OrgChart, OrgHow, LeadSuggestions } from "./Orgs";
import { isCLevel, seatOf, deptBoost, jobGoal, staleJobs } from "../../engine/exec";
import { replacementOf, toReplace, type ExitRec } from "../../engine/exits";
import { Leavers } from "./Leavers";
import { useDeepTab, Kpi } from "../kit";
import { deptCap , recruiterFor , peopleCare, topPerformers } from "../../engine/hr";
import { Roles } from "./Roles";
import { BackOfficeCard } from "./Budget";
import { JobMarket } from "./JobMarket";
import { AddMember, DutyPicker, PeopleList, TeamCalendar, Unassigned } from "./TeamViews";
import { isBackOffice, projectsOf, switchKeep, maxProducts, targetKey, spreadThin, balancer } from "../../engine/work";
import { Fragment, useEffect, useState } from "react";
import { roomIn, officesWithRoom, deskNeed, capacityAll, desksUsedAll } from "../../engine/offices";
import { teamOf, fmt$, shortDate, year, type Allocation, type Applicant, type GameState, type JobPost, type Person, type RoleId, type Team as TeamT, type TargetRef } from "../../engine";
import { CHANNELS, CNAME, LV, NAMES, flag, roleOf, SKILLS } from "../../engine/data/people";
import { CITIES, cityById } from "../../engine/data/offices";
import { techInYear } from "../../engine/data/tech";
import { acceptP, askFor, hireBlock, jobMarket, knowsAsk, ROLE_OPTIONS , jobCountry, hiringManager, hireBar } from "../../engine/hiring";
import { mgrTitle, moraleParts, moraleTarget, postTitle, workPlace , nextRound, promoRounds } from "../../engine/people";
import { backOfficeLead, teamNeeds, duplicateJobs , teamAsks, askHold, teamLead } from "../../engine/leadership";
import { teamFreeIn } from "../../engine/contracts";
import { vacLeft, vacAllow } from "../../engine/vacation";
import { leadShare } from "../../engine/people";
import { core, effOf, onProbation, SCHED_DAYS, severanceOf, statusOf, steadyF, titleOf, SUSTAIN, eligible, nextTitle, canLeadTrack, perfOf, promoCase, quitHazard, barFor, LEAD_MIN } from "../../engine/people";
import { teamOverhead, buildsOnly } from "../../engine/work";
import { Av, Bar, CardModal, Pill, Tabs, type Props } from "../kit";
import { Flag, openPerson } from "../face";
import { techRank } from "../person";
import { dispatch } from "../store";

const targetName = (s: GameState, t: TargetRef) => t.kind === "product" ? s.products.find((p) => p.id === t.id)?.name ?? "?" : t.kind === "contract" ? `Client: ${s.contracts.find((c) => c.id === t.id)?.client ?? "?"}` : t.kind === "bizdev" ? "New business (find clients, build the brand)" : "Day job";
const sameT = (a: TargetRef, b: TargetRef) => JSON.stringify(a) === JSON.stringify(b);

function Record({ s, p }: { s: GameState; p: GameState["people"][number] }) {
  const pf = perfOf(s, p), b = p.level < 5 ? barFor(p, p.level + 1) : null, q = quitHazard(s, p);
  const rows = Object.entries(p.rec).sort((x, y) => y[1] - x[1]);
  return <div className="stack" style={{ gap: 8, padding: "4px 0 8px" }}>
    <div className="row small" style={{ gap: 18 }}>
      <span><span className="mute">Leadership</span> <b className="num">{Math.round(p.lead)}</b>{p.track === "ic" && p.level >= 2 ? <span className="dim"> (Team Lead needs {LEAD_MIN[3]})</span> : null}</span>
      {b && <span><span className="mute">Next: {nextTitle(p)}</span> <b className="num" title={b.mix}>{b.k} {Math.floor(b.v)}/{b.need}</b></span>}
      {pf && <span><span className="mute">Output vs {pf.peers} peers</span> <b className="num">P{Math.round(pf.pct * 100)}</b></span>}
      <span><span className="mute">Holiday left</span> <b className="num">{vacLeft(p, s)}/{vacAllow(s, p)}</b>{p.vac ? <span className="dim"> · booked {p.vac.days}d</span> : null}</span>
      {!p.founder && <span><span className="mute">Chance of quitting</span> <b className={"num " + (q > 0.05 ? "bad" : q > 0.02 ? "warn" : "")}>{(q * 100).toFixed(1)}%/mo</b></span>}
    </div>
    <div className="lbl">Work record since {p.founder ? "the start" : "last promotion"} ({p.workDays} working days)</div>
    {rows.length ? <div className="rec">{rows.map(([k, v]) => <span key={k}><span className="mute">{k}</span> <b className="num">{v >= 10 ? Math.round(v) : v.toFixed(1)}</b></span>)}</div> : <span className="mute small">Nothing yet.</span>}
    {!p.founder && eligible(p) && <p className="small" style={{ margin: 0 }}><b>Their case:</b> <span className="mute">{promoCase(s, p)}</span></p>}
  </div>;
}

function People({ s }: { s: GameState }) {
  const [armed, setArmed] = useState("");
  const [open, setOpen] = useState("");
  const SKC = ["var(--info)", "var(--violet)", "var(--good)", "var(--warn)"];
  return <div className="ptiles">
    {s.people.map((p) => { const t = s.teams.find((x) => x.members.includes(p.id));
      const techs = Object.entries(p.tp).sort((a, b) => b[1] - a[1]).slice(0, 6);
      return <article key={p.id} className="ptile" style={t?.color ? { borderTopColor: t.color } : undefined}>
        <div className="row" style={{ gap: 10, alignItems: "flex-start", flexWrap: "nowrap" }}>
          <Av p={p} lg shirt={t?.color} />
          <div style={{ minWidth: 0, flex: 1 }}>
            <button className="linkbtn" onClick={() => openPerson(p.id)}><b><Flag cc={p.cc} /> {p.founder ? "You" : p.name}</b></button>
            {(() => { const w = workPlace(s, p); return <div className="dim tiny" title={`From ${CNAME[p.cc] ?? p.cc}; works from ${w.l}`}>works from <Flag cc={w.cc} /> {w.l}</div>; })()}
            <div className="mute small">{titleOf(p)}{p.internUntil != null ? ` · ${Math.max(0, p.internUntil - s.day)}d left` : onProbation(s, p) ? " · probation" : ""}</div>
            <div className="dim tiny">{p.founder ? `Since ${shortDate(s, 0)} ${year(s, 0)}` : `Joined ${shortDate(s, p.hired)} ${year(s, p.hired)} · ${p.trait}`}</div>
          </div>
          <span className="num small" title="Monthly salary">{fmt$(p.salary)}</span>
        </div>
        {(p.notice || (p.readySince != null && eligible(p))) && <div>{p.notice ? <Pill k="bad">Leaving in {p.notice - s.day}d</Pill> : <Pill k="acc">Wants promotion</Pill>}</div>}
        <div className="small mute ell">{statusOf(s, p)}</div>
        <div className="stack" style={{ gap: 4 }}>{p.sk.map((v, k) => <div key={k} className="skrow sm"><span>{SKILLS[k]}</span><Bar v={v} c={SKC[k]} /><b className="num r">{Math.round(v)}</b></div>)}
          <div className="skrow sm" title="Customer support: how fast they answer tickets; grows by answering customers"><span>Support</span><Bar v={p.care ?? 0} c="var(--violet)" /><b className="num r">{Math.round(p.care ?? 0)}</b></div>
          <div className="skrow sm" title="Leadership: needed to lead a team; grows by leading and mentoring"><span>Lead</span><Bar v={p.lead} c="var(--acc)" /><b className="num r">{Math.round(p.lead)}</b></div></div>
        <div className="chips">{techs.map(([k, v]) => <span key={k} className={"tchip" + (v >= 80 ? " exp" : "")} title={`${k}: ${techRank(v)} (${Math.round(v)})`}>{k}<i style={{ width: `${v}%` }} /></span>)}</div>
        <div className="row" style={{ gap: 12 }}>
          <label className="mini" title={`Morale ${Math.round(p.morale)}, heading to ${Math.round(moraleTarget(s, p))}\n` + moraleParts(s, p).filter((q) => q.k !== "Base").sort((q, r) => Math.abs(r.v) - Math.abs(q.v)).slice(0, 4).map((q) => `${q.k} ${q.v > 0 ? "+" : "−"}${Math.abs(Math.round(q.v))}`).join("\n")}><span>Morale</span><Bar v={p.morale} c={p.morale < 50 ? "var(--bad)" : p.morale < 65 ? "var(--warn)" : "var(--good)"} /></label>
          <label className="mini"><span>Fatigue</span><Bar v={p.fatigue} c={p.fatigue > 70 ? "var(--bad)" : p.fatigue > SUSTAIN ? "var(--warn)" : "var(--info)"} title={`Fatigue ${Math.round(p.fatigue)}`} /></label>
        </div>
        <div className="row" style={{ gap: 4 }}>
          <button className="btn sm" onClick={() => openPerson(p.id)}>{p.founder ? "Card" : "Card · salary · promote"}</button>
          {!p.founder && eligible(p) && <button className="btn sm primary" title={`${promoCase(s, p)} Opens the card to agree the salary.`} onClick={() => openPerson(p.id)}>Promote to {nextTitle(p)}…</button>}
          <button className="btn sm ghost" style={{ marginLeft: "auto" }} onClick={() => setOpen(open === p.id ? "" : p.id)} aria-expanded={open === p.id} aria-label={`More for ${p.name}`}>{p.founder ? "Team" : "Manage"} ⋯</button>
        </div>
        {open === p.id && <div className="stack" style={{ background: "var(--panel2)", borderRadius: 8, padding: 10, gap: 8 }}>
          {isCLevel(p) ? <span className="small mute">{leaderPlace(s, p)}: C-levels lead from the leadership team, not inside a team.</span>
            : <select aria-label={`Team of ${p.name}`} value={t?.id ?? ""} onChange={(e) => dispatch({ t: "moveMember", person: p.id, team: e.target.value })}><option value="">No team</option>{s.teams.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>}
          {!p.founder && <div className="row" style={{ gap: 4 }}>
            {canLeadTrack(p) && <button className="btn sm" onClick={() => dispatch({ t: "toManagement", id: p.id })} title="Moves them to the management track">Make Team Lead</button>}
            <button className="btn sm" onClick={() => dispatch({ t: "raise", id: p.id, pct: 10 })} title="+10% salary">Raise 10%</button>
            <button className={"btn sm" + (armed === p.id ? " primary" : " ghost")} onClick={() => { if (armed === p.id) { dispatch({ t: "letGo", id: p.id }); setArmed(""); } else setArmed(p.id); }}>{armed === p.id ? `Confirm${severanceOf(s, p) ? ` · ${fmt$(severanceOf(s, p))}` : ""}` : "Let go"}</button></div>}
          {!p.founder && <Record s={s} p={p} />}
        </div>}
      </article>; })}
  </div>;
}

/** Salary input with the live chance they accept. */
const MODES = [["onsite", "On-site"], ["hybrid", "Hybrid"], ["remote", "Remote"]] as const;
function OfferBox({ s, a, remote: post, base, label, onOffer, where, negotiate, offCc }: { s: GameState; a: Applicant; remote: JobPost["remote"]; base: number; label: string; onOffer: (sal: number, mode: JobPost["remote"], eng?: Eng, provider?: string) => void; where?: string; negotiate?: boolean; offCc?: string }) {
  const [sal, setSal] = useState(a.counter ?? base), [remote, setRemote] = useState<JobPost["remote"]>(post), [eng0, setEng] = useState<Eng | "">("");
  // [M123] the legal ways to take them on, for where they'd work
  const opts = offCc !== undefined || negotiate ? engOptions(s, a.cc, remote, sal, offCc) : [];
  const eng = (eng0 && opts.find((o) => o.eng === eng0)?.ok ? eng0 : opts.find((o) => o.ok)?.eng) as Eng | undefined, opt = opts.find((o) => o.eng === eng);
  const wcc = remote === "remote" ? a.cc : offCc ?? hqCountry(s);
  const p = acceptP(s, a, eng ? sal / b2bPremium(wcc, year(s), eng) : sal, remote, false, where);
  const c = p > 0.7 ? "var(--good)" : p > 0.4 ? "var(--warn)" : "var(--bad)";
  return <div className="offerbox">
    <label className="small mute" htmlFor={`o-${a.id}`}>Offer</label>
    <input id={`o-${a.id}`} type="number" step={50} value={sal} onChange={(e) => setSal(+e.target.value)} aria-label={`Monthly salary for ${a.name}`} />
    <span className="small" title={a.iv ? "After the interview you know what other offers they have" : "Estimate: interview them to learn about their other offers"}><span className="pbar"><i style={{ width: `${p * 100}%`, background: c }} /></span> <b className="num">{Math.round(p * 100)}%</b>{a.iv ? "" : " est."}</span>
    {negotiate && <div className="seg" role="group" aria-label={`Where ${a.name} would work`}>{MODES.map(([m, l]) => <button key={m} aria-pressed={remote === m} title={m === post ? "As posted" : "Change the work mode for this candidate"} onClick={() => setRemote(m)}>{l}{a.iv && a.pref === m ? " ★" : ""}</button>)}</div>}
    {opts.length > 0 && <div className="row small" style={{ gap: 6, flexBasis: "100%", flexWrap: "wrap" }}><span className="mute">Hire as</span>
      <div className="seg" role="group" aria-label={`How to employ ${a.name}`}>{opts.map((o) => <button key={o.eng} disabled={!o.ok} aria-pressed={eng === o.eng} title={o.ok ? o.note : o.why} onClick={() => setEng(o.eng)}>{ENG_L[o.eng].replace("Through an ", "")}</button>)}</div>
      {opt && <span className="tiny mute" title={opt.note}>costs you <b className="num">{fmt$(opt.cost)}</b>/mo{opt.eng === "contractor" || opt.eng === "freelance" ? " (their rate includes their own social security)" : ""}</span>}
      {opts[0] && !opts[0].ok && <span className="tiny dim">{opts[0].why}</span>}</div>}
    <button className="btn sm primary" onClick={() => onOffer(sal, remote, eng, opt?.provider)}>{label}</button>
  </div>;
}

/** [M118] target name, marked when the product's development is frozen */
const fzName = (s: GameState, x: TargetRef) => targetName(s, x) + (x.kind === "product" && s.products.find((p) => p.id === x.id)?.frozen != null ? " (frozen: no development)" : "");
function AllocEditor({ s, t }: { s: GameState; t: TeamT }) {
  const targets: TargetRef[] = [...s.products.map((p) => ({ kind: "product", id: p.id }) as TargetRef), ...s.contracts.map((c) => ({ kind: "contract", id: c.id }) as TargetRef), { kind: "bizdev" }];
  const nProd = t.alloc.filter((a) => a.target.kind === "product").length;
  const dev = buildsOnly(s, t), frozen = (x: TargetRef) => x.kind === "product" && s.products.find((p) => p.id === x.id)?.frozen != null;
  // a development team can't pick a frozen product: there is nothing for it to build there
  const inOrg = (s.orgs ?? []).some((o) => o.teams.includes(t.id));
  const free = targets.filter((x) => !(inOrg && (x.kind === "product" || x.kind === "contract")) && !t.alloc.some((a) => sameT(a.target, x)) && !(x.kind === "product" && nProd >= maxProducts(t)) && !(dev && frozen(x)));
  const nProj = projectsOf(t.alloc), keepEng = switchKeep(nProj, "eng"), keepGtm = switchKeep(nProj, "support");
  const tot = t.alloc.reduce((a, x) => a + x.share, 0) || 1;
  const set = (alloc: Allocation[]) => dispatch({ t: "setAlloc", team: t.id, alloc });
  const og = (s.orgs ?? []).find((o) => o.teams.includes(t.id));
  return <div className="stack" style={{ gap: 8 }}>
    {og && <p className="small good" style={{ margin: 0 }}>Part of {og.name}: it decides which {og.duty === "clients" ? "client jobs" : "products"} this team covers. Change priorities on each product, or the organization in Team → Teams.</p>}
    <div className="row between small"><span className="mute">{t.manual ? "Fixed percentages" : "By workload: time goes where the work is"}</span>
      <div className="seg" role="group" aria-label="How this team splits its time"><button aria-pressed={!t.manual} onClick={() => dispatch({ t: "teamMode", team: t.id, manual: false })}>By workload</button><button aria-pressed={!!t.manual} onClick={() => dispatch({ t: "teamMode", team: t.id, manual: true })}>Fixed %</button></div></div>
    {t.alloc.map((a, i) => t.manual ? <div key={i} className="hbar" style={{ gridTemplateColumns: "minmax(0, 1fr) 120px 44px 30px" }}>
      <span className="small">{fzName(s, a.target)}</span>
      <input type="range" min={5} max={100} step={5} value={Math.round(a.share * 100)} aria-label={`Share for ${fzName(s, a.target)}`} onChange={(e) => set(t.alloc.map((x, k) => (k === i ? { ...x, share: +e.target.value / 100 } : x)))} />
      <span className="num r small">{Math.round((a.share / tot) * 100)}%</span>
      <button className="btn sm ghost" aria-label="Remove" onClick={() => set(t.alloc.filter((_, k) => k !== i))}>×</button></div>
    : <div key={i} className="hbar" style={{ gridTemplateColumns: "minmax(0, 1fr) auto 44px 30px" }}>
      <span className="small" style={{ minWidth: 0 }}>{fzName(s, a.target)}<div className="dim tiny ell">{a.why ?? ""}</div></span>
      <div className="seg" role="group" aria-label={`Priority of ${fzName(s, a.target)}`}>{([[0.5, "Low"], [1, "Normal"], [2, "High"]] as const).map(([v, l]) => <button key={l} aria-pressed={(a.prio ?? 1) === v} onClick={() => set(t.alloc.map((x, k) => (k === i ? { ...x, prio: v } : x)))}>{l}</button>)}</div>
      <span className="num r small" title="Today's share, from the workload">{Math.round((a.share / tot) * 100)}%</span>
      <button className="btn sm ghost" aria-label="Remove" onClick={() => set(t.alloc.filter((_, k) => k !== i))}>×</button></div>)}
    {!t.manual && t.alloc.some((a) => a.target.kind === "product") && <div className="row between small" title="Client deadlines can't take more than the rest. New offers' time estimates account for it, so you'll see which gigs still fit.">
      <span className="mute">Always keep for products</span>
      <div className="seg" role="group" aria-label="Protected product time">{[0, 0.2, 0.35, 0.5].map((v) => <button key={v} aria-pressed={(t.keep ?? 0) === v} onClick={() => dispatch({ t: "teamKeep", team: t.id, keep: v })}>{v ? `${Math.round(v * 100)}%` : "None"}</button>)}</div></div>}
    {(() => { const map = t.assign?.map ?? {}, who = Object.keys(map);
      if (who.length) { const k2n = (k: string) => { const a = t.alloc.find((x) => targetKey(x.target) === k); return a ? targetName(s, a.target) : k; };
        return <div className="stack" style={{ gap: 2 }} title="Hungarian algorithm (Kuhn 1955): each person takes 1–2 projects, by share of the work, knowing the tech, and staying where they were. Re-checked weekly.">
          <span className="small mute">{nProj} projects, so each person takes 1–2 of them (Weinberg: 2 keep 80% of the time, everyone on all {nProj} would keep {Math.round(switchKeep(nProj, "eng") * 100)}%):</span>
          {who.map((id) => { const p = s.people.find((x) => x.id === id); return p ? <span key={id} className="tiny"><b>{p.name}</b>: {[...new Set(map[id])].map(k2n).join(" + ")}</span> : null; })}</div>; }
      return nProj >= 2 ? <span className={"small " + (nProj >= 3 ? "warn" : "mute")} title="Weinberg (1992): every extra project costs time to switch context">Juggling {nProj} projects: engineers lose {Math.round((1 - keepEng) * 100)}% of their time to switching, support and sales {Math.round((1 - keepGtm) * 100)}%.{nProj > 2 * t.members.length ? " Too few people to give each 1–2 projects: hire into this team." : ""}</span> : null; })()}
    {(() => { const w = spreadThin(s, t); return w ? <div className="alert tip"><div style={{ width: "100%" }}><p style={{ margin: 0 }} className="small">{w}</p><button className="btn sm" style={{ marginTop: 6 }} title="The new squad takes half the products (balanced by workload) and the people mostly working on them" onClick={() => dispatch({ t: "splitTeam", id: t.id })}>Split into squads</button></div></div> : null; })()}
    {maxProducts(t) < Infinity && <span className="tiny dim">Can take up to {maxProducts(t)} products: 2 per person{nProd >= maxProducts(t) ? ". Full: hire into this team to take more." : "."}</span>}
    {!t.alloc.length && <span className="warn small">Not pointed at anything: {t.members.length ? "these people sit idle." : "add people first."}</span>}
    {free.length > 0 && <select aria-label="Add work for this team" value="" onChange={(e) => { const x = free[+e.target.value]; if (x) set([...t.alloc, { target: x, share: t.alloc.length ? 0.3 : 1 }]); }}><option value="">+ Add work for {t.name}…</option>{free.map((x, i) => <option key={i} value={i}>{fzName(s, x)}</option>)}</select>}
  </div>;
}

/** [M116] Leadership: not a team, a group that appears once you have a C-level. They run departments, not projects. */
function LeadershipGroup({ s }: { s: GameState }) {
  const cl = s.people.filter(isCLevel), me = s.people.find((p) => p.founder);
  if (!cl.length) return null;
  return <div className="card stack" style={{ gap: 8, borderColor: "var(--acc)" }}>
    <div className="row between"><h3>Leadership</h3><span className="dim small">Not a team: C-levels lead departments, set goals in the executive meeting (Company → Leadership), and don't take project work</span></div>
    <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
      {me && <button className="gitem row" style={{ gap: 8, cursor: "pointer" }} onClick={() => openPerson(me.id)}><Av p={me} /><div style={{ textAlign: "left" }}><b>You</b><div className="tiny mute">{seatOf(me, s)}{teamOf(s, me.id) ? ` · also in ${teamOf(s, me.id)!.name}` : ""}</div></div></button>}
      {cl.map((p) => <button key={p.id} className="gitem row" style={{ gap: 8, cursor: "pointer" }} onClick={() => openPerson(p.id)}><Av p={p} /><div style={{ textAlign: "left" }}><b>{p.name}</b><div className="tiny mute">{titleOf(p)} · {p.activities[0]?.label ?? "leading"}{p.role !== "ceo" ? ` · +${((deptBoost(s, s.people.find((x) => !isCLevel(x) && !x.founder && x.role === p.role) ?? p) - 1) * 100).toFixed(1)}% for their department` : ""}</div></div></button>)}
    </div>
  </div>;
}
function Teams({ s }: { s: GameState }) {
  const [name, setName] = useState(""), [view, setView] = useState<"list" | "cards">("list");
  return <div className="stack">
    {(s.orgs ?? []).length > 0 && <p className="small mute" style={{ margin: 0 }}>Organizations, directors and the org chart: <a href="#" onClick={(e) => { e.preventDefault(); openDeep("team", { team: "orgs" }); }}>Organization tab →</a></p>}
    <PromoRounds s={s} />
    {(() => { const leads = s.people.filter((p) => leadShare(p) > 0 && !p.founder); return <div className="card stack"><div className="cardh"><h3>Delegate to managers</h3><span className="mute small">{leads.length ? `${leads.length} lead${leads.length > 1 ? "s" : ""}: ${leads.map((l) => `${l.name.split(" ")[0]} (leadership ${Math.round(l.lead)})`).join(", ")}` : "Make someone a Team Lead to delegate"}</span></div>
      <div className="row">{([["vacation", "Holiday requests", !leads.length], ["promotions", "Promotions", !leads.length], ["headcount", "Headcount requests (only while 6 months of runway remain)", !leads.length], ["retention", "Resignations and outside offers (counter, promote or let go)", !leads.length && !backOfficeLead(s, "people")], ["probation", "Probation reviews (confirm unless they did no work, are in the bottom 10%, or are overpaid for poor output)", !leads.length && !backOfficeLead(s, "people")], ["hiring", "Hiring: team leads interview and make offers on their team's posts (teams without a lead stay with you)", !leads.length], ["budget", "Budget: yearly plan and monthly revisions (Finance lead or senior accountant)", !financeLead(s)], ["payreview", "Annual pay review (People team lead)", !backOfficeLead(s, "people")], ["rebalance", "Move people between teams (a Manager or Director)", !s.people.some((p) => !p.founder && leadShare(p) > 0 && p.level >= 4)]] as const).map(([k, l, off]) => <label key={k} className="row small" style={{ gap: 6 }} title={off ? ((k as string) === "budget" ? "Needs an accountant (or a Finance team with a lead)" : k === "payreview" ? "Needs a People team (a team responsible for People (HR)) with a Team Lead in it" : undefined) : undefined}><input type="checkbox" disabled={off} checked={!!s.delegate[k]} onChange={(e) => dispatch({ t: "delegate", key: k, v: e.target.checked })} />{l}</label>)}</div>
      <p className="mute small" style={{ margin: 0 }}>Leads decide for their own team; a Manager or Director decides for leads. Better leadership means fewer bad calls. Anyone without a manager still comes to you, unless a People team has a lead: then holidays go to them.</p></div>; })()}
    <p className="mute small">A team splits its time across products, client contracts and new business: by workload (client deadlines first, then products by priority and work waiting), or by fixed percentages. Inside a product, each person does what their role allows: engineers build and fix, ops runs servers, support answers customers, marketing brings users, sales closes deals.</p>
    <Unassigned s={s} />
    <LeadershipGroup s={s} />
    <div className="row between"><span className="dim small">{s.teams.length} {s.teams.length === 1 ? "team" : "teams"} · click one to open its card</span><div className="seg" role="group" aria-label="View"><button aria-pressed={view === "list"} onClick={() => setView("list")}>List</button><button aria-pressed={view === "cards"} onClick={() => setView("cards")}>Cards</button></div></div>
    {view === "list" ? <TeamList s={s} /> : <div className="grid gauto bal" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(340px, 1fr))", ["--min" as string]: "340px", alignItems: "start" }}>{s.teams.map((t) => <div key={t.id} className="card"><TeamCard s={s} t={t} /></div>)}</div>}
      <div className="card row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}><h3 style={{ margin: 0 }}>New team</h3><input type="text" placeholder="e.g. Support, Sales & marketing, Finance, People" value={name} onChange={(e) => setName(e.target.value)} aria-label="New team name" style={{ width: 260 }} /><button className="btn" disabled={!name.trim()} onClick={() => { dispatch({ t: "newTeam", name }); setName(""); }}>Create team</button></div>
  </div>;
}

const JOB_GROUPS: [string, string[]][] = [["Engineering", ["eng", "ops", "qa"]], ["Design", ["design"]], ["Sales and marketing", ["sales", "marketing"]], ["Customers", ["support"]], ["Back office", ["finance", "people"]]];
/** One pick per leadership job: the title carries the department and the level (no separate role + track + level). */
function mgrPositions(s: GameState): { v: string; l: string; taken?: string }[] {
  const base: RoleId[] = ["backend", "ops", "qa", "designer", "sales", "marketer", "support", "accountant", "recruiter"];
  const ceo = s.people.find((p) => p.role === "ceo");
  const out: { v: string; l: string; taken?: string }[] = [{ v: "ceo:4", l: "CEO (chief executive): you become Founder & Chair", taken: ceo?.name }], seen = new Set<string>();
  for (const lvl of [3, 4, 5]) for (const r of base) {
    const l = lvl === 3 ? `Team Lead · ${roleOf(r).l}` : mgrTitle(r, lvl);
    if (seen.has(l)) continue; seen.add(l);
    const holder = lvl === 5 ? s.people.find((p) => p.track === "mgr" && p.level >= 5 && mgrTitle(p.role, 5) === l) : undefined;
    out.push({ v: `${r}:${lvl}`, l: lvl === 3 ? l : `${l} (${lvl === 4 ? "manager" : "director"})`, taken: holder?.name });
  }
  return out;
}

/** Who handles a job's applicants: you, or your recruiter within a brief. */
function BriefLine({ s, j }: { s: GameState; j: JobPost }) {
  const hr = deptCap(s, "people"), [edit, setEdit] = useState(false), [minSk, setMinSk] = useState(j.brief?.minSk ?? hireBar(j.role, j.lvl)), [maxSal, setMaxSal] = useState(j.brief?.maxSal ?? Math.round(j.sal * 1.1 / 50) * 50), [modes, setModes] = useState<JobPost["remote"][]>(j.brief?.modes ?? [j.remote]), [office, setOffice] = useState(j.office ?? s.hq ?? "");
  const desks = s.offices.filter((o) => !o.sublet?.whole), at = (id?: string) => { const o = s.offices.find((x) => x.id === (id ?? s.hq)); return o ? `${o.name}, ${cityById(o.city).l}` : "home"; };
  const bym = j.brief?.by ? s.people.find((p) => p.id === j.brief!.by) : undefined;
  if (!hr.cap && !bym) return s.delegate.hiring && !hiringManager(s, j) ? <div className="small warn" style={{ marginTop: 4 }}>No team lead: you choose who to hire.</div> : null;
  const who = (bym?.name ?? recruiterFor(s, { rec: j.rec })?.name ?? hr.who).split(" ")[0];
  if (edit) return <div className="row small" style={{ gap: 6, alignItems: "center", marginTop: 4 }}><span className="mute">{who} hires skill ≥</span><input type="number" style={{ width: 60 }} aria-label="Minimum skill" value={minSk} onChange={(e) => setMinSk(+e.target.value)} /><span className="mute">up to</span><input type="number" step={50} style={{ width: 86 }} aria-label="Maximum salary" value={maxSal} onChange={(e) => setMaxSal(+e.target.value)} /><span className="mute">/mo, as</span>{MODES.map(([m, l]) => <label key={m} className="row" style={{ gap: 3 }}><input type="checkbox" checked={modes.includes(m)} onChange={(e) => setModes(e.target.checked ? [...modes, m] : modes.filter((x) => x !== m))} /> {l.toLowerCase()}</label>)}{modes.some((m) => m !== "remote") && desks.length > 1 && <><span className="mute">at</span><select aria-label="Office" value={office} onChange={(e) => setOffice(e.target.value)} style={{ width: "auto" }}>{desks.map((o) => <option key={o.id} value={o.id}>{o.name} · {cityById(o.city).l}{o.id === s.hq ? " (HQ)" : ""}</option>)}</select></>}<button className="btn sm primary" disabled={!modes.length} onClick={() => { dispatch({ t: "briefJob", id: j.id, minSk, maxSal, modes, office: office || undefined }); setEdit(false); }}>Hand over</button><button className="btn sm ghost" onClick={() => setEdit(false)}>Cancel</button></div>;
  return <div className="row small" style={{ gap: 6, alignItems: "center", marginTop: 4 }}>{j.brief ? <><Pill k="good">Handed to {who}</Pill><span className="mute">skill ≥ {j.brief.minSk} · up to {fmt$(j.brief.maxSal)}/mo · {(j.brief.modes ?? [j.remote]).join(" or ")}{(j.brief.modes ?? [j.remote]).some((m) => m !== "remote") ? ` at ${at(j.office)}` : ""} · interviews weekly, emails you</span><button className="btn sm ghost" onClick={() => setEdit(true)}>Change</button><button className="btn sm ghost" onClick={() => dispatch({ t: "briefJob", id: j.id })}>Take it back</button></>
    : <button className="btn sm" onClick={() => setEdit(true)}>Hand it to {who}…</button>}</div>;
}

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** Company policy: when promotions are decided. */
function PromoRounds({ s }: { s: GameState }) {
  const cur = promoRounds(s), presets: [string, number[]][] = [["Any time", []], ["Once a year", [cur.length === 1 ? cur[0] : 2]], ["Twice a year", cur.length === 2 ? cur : [2, 8]], ["Quarterly", [0, 3, 6, 9]]];
  const kind = !cur.length ? 0 : cur.length === 1 ? 1 : cur.length === 2 ? 2 : cur.length === 4 && cur.join() === "0,3,6,9" ? 3 : -1;
  const waiting = s.people.filter((p) => !p.founder && eligible(p) && p.readySince == null).length;
  return <div className="card stack" style={{ gap: 8 }}>
    <div className="cardh"><h3>Promotion rounds</h3><span className="mute small">{cur.length ? `next: ${nextRound(s)}` : "people ask when ready"}{waiting ? ` · ${waiting} ready, waiting for the round` : ""}</span></div>
    <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
      <div className="seg" role="group" aria-label="How often">{presets.map(([l, m], i) => <button key={l} aria-pressed={kind === i} onClick={() => dispatch({ t: "promoRounds", months: m })}>{l}</button>)}</div>
      {cur.length > 0 && cur.length < 4 && <div className="row" style={{ gap: 2 }} role="group" aria-label="Months">{MON.map((m, i) => <button key={m} className={"btn sm" + (cur.includes(i) ? " primary" : " ghost")} onClick={() => dispatch({ t: "promoRounds", months: cur.includes(i) ? cur : cur.length === 1 ? [i] : [...cur.slice(1), i] })}>{m}</button>)}</div>}
    </div>
    <span className="small dim">{cur.length ? "People who are ready ask in the round's month, once per round; managers you delegated to decide then too. Between rounds nobody asks, and waiting for the round doesn't hurt morale." : "Anyone ready asks right away, and asks again 120 days after a no. Many requests through the year; rounds batch them."}</span>
  </div>;
}

function JobForm({ s, close }: { s: GameState; close: () => void }) {
  const yr = year(s);
  // a link elsewhere ("Hire a Marketing Manager") can pre-select the position
  // or, from Leavers, a whole profile to replace someone: {"role","lvl","mgr","team","remote","office","lang","sal","who"}
  const [pre] = useState(() => { const v = sessionStorage.getItem("sf.jobpos"); sessionStorage.removeItem("sf.jobpos"); if (!v) return null;
    if (v.startsWith("{")) { try { return JSON.parse(v) as { role: RoleId; lvl: number; mgr: boolean; team?: string; remote?: JobPost["remote"]; office?: string; lang?: string; sal?: number; who?: string; minSk?: number; maxSk?: number; replaces?: string }; } catch { return null; } }
    const [r, l] = v.split(":"); return { role: r as RoleId, lvl: +l || 1, mgr: !!l } as { role: RoleId; lvl: number; mgr: boolean; team?: string; remote?: JobPost["remote"]; office?: string; lang?: string; sal?: number; who?: string; minSk?: number; maxSk?: number; replaces?: string }; });
  const [f, setF] = useState<{ role: RoleId; lvl: number; sal: number; remote: JobPost["remote"]; lang: string; chan: string; team: string; from: string; mgr: boolean; office: string }>({ office: (pre?.office && s.offices.some((o) => o.id === pre.office) ? pre.office : s.hq) ?? "", mgr: pre?.mgr ?? false, role: pre?.role ?? "backend", lvl: pre?.lvl ?? 1, sal: jobMarket(s, { lvl: pre?.lvl ?? 1, remote: pre?.remote ?? "hybrid", role: pre?.role ?? "backend" }), remote: pre?.remote ?? "hybrid", lang: pre?.lang ?? "", chan: deptCap(s, "people").cap ? "inhouse" : "board", team: (pre?.team && s.teams.some((t) => t.id === pre.team) ? pre.team : s.teams[0]?.id) ?? "", from: "" });
  // [M119] keep the chosen office one with room for this way of working
  useEffect(() => { if (f.remote === "remote") return; const cur = s.offices.find((o) => o.id === f.office); const ok = officesWithRoom(s, f.remote);
    if ((!cur || roomIn(s, cur) < deskNeed(f.remote) - 1e-9) && ok.length && ok[0].id !== f.office) setF((x) => ({ ...x, office: ok[0].id, sal: jobMarket(s, { ...x, office: ok[0].id }) })); }, [f.remote, f.office]); // eslint-disable-line
  const [count, setCount] = useState(1);
  const hr = deptCap(s, "people"), [hand, setHand] = useState(!!hr.cap), [minSk, setMinSk] = useState(pre?.minSk ?? 0), [maxSal, setMaxSal] = useState(0), [also, setAlso] = useState<JobPost["remote"][]>([]);
  const bar = minSk || hireBar(f.role, f.mgr ? Math.max(2, f.lvl - 1) : f.lvl), cap = maxSal || Math.round(f.sal * 1.1 / 50) * 50;
  const mk = jobMarket(s, { lvl: f.lvl, remote: "onsite", role: f.role, office: f.office || undefined }), mkFrom = jobMarket(s, f), d = Math.round((f.sal / mkFrom - 1) * 100), ch = CHANNELS.find((c) => c[0] === f.chan)!;
  return <div className="card stack"><h3>{pre?.who ? `Replace ${pre.who}` : "Post a job"}</h3>
    {pre?.who && <p className="small mute" style={{ margin: 0 }}>Same position, level, team, work mode and office{pre.lang ? `, and must know ${pre.lang}` : ""}. Salary at today's market rate{pre.sal ? ` (${pre.who.split(" ")[0]} earned ${fmt$(pre.sal)})` : ""}.{pre.minSk != null && hr.cap ? ` The recruiter's skill bar starts near theirs (${pre.minSk + 10}): ${pre.minSk}–${pre.maxSk}.` : ""} Change anything before posting.</p>}
    <div className="grid g3">
      <div className="field" style={{ gridColumn: f.mgr ? "span 2" : undefined }}><label htmlFor="jr">Position</label><select id="jr" value={f.mgr ? `${f.role}:${f.lvl}` : f.role} onChange={(e) => { const [r, l] = e.target.value.split(":"), role = r as RoleId, mgr = !!l, lvl = mgr ? +l : f.mgr ? 1 : f.lvl; setF({ ...f, role, mgr, lvl, sal: jobMarket(s, { ...f, role, lvl }) }); }}>
        {JOB_GROUPS.map(([g, ds]) => { const rs = ROLE_OPTIONS.filter((r) => ds.includes(r.d)); return rs.length ? <optgroup key={g} label={g}>{rs.map((r) => <option key={r.id} value={r.id}>{r.l}{r.id === "sales" ? " (account executive)" : r.id === "support" ? " (help desk)" : r.id === "recruiter" ? " (HR, people ops)" : ""}</option>)}</optgroup> : null; })}
        <optgroup label="Leadership: leads, managers, C-level">{mgrPositions(s).map((m) => <option key={m.v} value={m.v} disabled={!!m.taken}>{m.l}{m.taken ? ` · taken by ${m.taken}` : ""}</option>)}</optgroup>
      </select></div>
      {!f.mgr && <div className="field"><label htmlFor="jl">Level</label><select id="jl" value={f.lvl} onChange={(e) => { const l = +e.target.value; setF({ ...f, lvl: l, sal: jobMarket(s, { ...f, lvl: l }) }); }}>{LV.slice(0, 5).map((l, i) => <option key={l} value={i}>{l}</option>)}</select></div>}
      {!(f.mgr && f.lvl >= 5) && <div className="field"><label htmlFor="jn">How many</label><input id="jn" type="number" min={1} max={20} value={count} onChange={(e) => setCount(Math.max(1, Math.min(20, Math.round(+e.target.value || 1))))} title="One post, several hires: it stays open until the last one joins" /></div>}
      <div className="field"><label htmlFor="js">Salary per month</label><input id="js" type="number" step={100} value={f.sal} onChange={(e) => setF({ ...f, sal: +e.target.value })} /></div>
      <div className="field"><label htmlFor="jw">Where</label><select id="jw" value={f.remote} onChange={(e) => setF({ ...f, remote: e.target.value as JobPost["remote"] })}><option value="onsite">On-site · a desk each</option><option value="hybrid">Hybrid · half a desk</option><option value="remote">Remote · no desk</option></select></div>
      {f.remote !== "onsite" && <div className="field"><label htmlFor="jf">Hire from</label><select id="jf" value={f.from} onChange={(e) => { const cc = e.target.value; setF({ ...f, from: cc, sal: jobMarket(s, { ...f, from: cc }) }); }}><option value="">Anywhere</option>{Object.keys(NAMES).filter((c) => c !== "ES").sort((a, b) => CNAME[a].localeCompare(CNAME[b])).map((c) => <option key={c} value={c}>{CNAME[c]}</option>)}</select></div>}
      {(f.remote !== "remote" || (hand && also.some((m) => m !== "remote"))) && s.offices.filter((o) => !o.sublet?.whole).length > 1 && <div className="field"><label htmlFor="jo">{f.remote === "remote" ? "Office (for on-site or hybrid offers)" : "Office"}</label><select id="jo" value={f.office} onChange={(e) => { const office = e.target.value; setF({ ...f, office, sal: jobMarket(s, { ...f, office }) }); }}>{s.offices.filter((o) => !o.sublet?.whole).map((o) => { const r = roomIn(s, o), ok = f.remote === "remote" || r >= deskNeed(f.remote) - 1e-9; return <option key={o.id} value={o.id} disabled={!ok}>{o.name} · {cityById(o.city).l}{o.id === s.hq ? " (HQ)" : ""} · {r > 0 ? `${Math.floor(r * 2) / 2} desk${r === 1 ? "" : "s"} free` : "full"}</option>; })}</select>
        <span className="tiny dim">Free desks count the people there and the posts already hiring for it. Full offices can't take on-site or hybrid hires.</span></div>}
      {f.remote !== "remote" && s.offices.length > 0 && !officesWithRoom(s, f.remote).length && <p className="warn small">No office has a free desk for a{f.remote === "onsite" ? "n on-site" : " hybrid"} hire. Lease more desks (Company → Offices), or post it remote.</p>}
      <div className="field"><label htmlFor="jc">Channel</label><select id="jc" value={f.chan} onChange={(e) => setF({ ...f, chan: e.target.value })}>{CHANNELS.map((c) => <option key={c[0]} value={c[0]} disabled={c[0] === "inhouse" && !hr.cap}>{c[1]}{c[2] ? ` · ${fmt$(c[2])}` : ""}</option>)}</select></div>
      <div className="field"><label htmlFor="jt">Team</label><select id="jt" value={f.team} onChange={(e) => setF({ ...f, team: e.target.value })}><option value="">No team</option>{s.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
      <div className="field"><label htmlFor="jg">Must know</label><select id="jg" value={f.lang} onChange={(e) => setF({ ...f, lang: e.target.value })}><option value="">Anything</option>{techInYear(yr).sort().map((t) => <option key={t}>{t}</option>)}</select></div>
    </div>
    <WorkModes cur={f.remote} yr={yr} pick={(m) => setF({ ...f, remote: m })} />
    <p className="small mute">Market rate for a {LV[f.lvl]} {roleOf(f.role).l} in {yr}: <b className="num">{fmt$(mk)}</b>/month{f.from && f.remote !== "onsite" ? <>, in {CNAME[f.from]} ≈ <b className="num">{fmt$(Math.round((mk * (CITIES.find((c) => c.cc === f.from)?.pay ?? 0.7)) / 50) * 50)}</b></> : ""}. You offer {d >= 0 ? `${d}% above` : `${-d}% below`} market: expect {d >= 10 ? "lots of" : d >= -5 ? "a steady trickle of" : "very few"} applicants. {ch[0] === "recruiter" ? `The recruiter charges ${fmt$(f.sal * 12 * 0.15)} on hire and sends stronger people.` : `Posting costs ${fmt$(ch[2])}.`}</p>
    {hr.cap ? <div className="row small" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
      <label className="row" style={{ gap: 6 }}><input type="checkbox" checked={hand} onChange={(e) => setHand(e.target.checked)} /> Hand it to {(recruiterFor(s, {})?.name ?? hr.who).split(" ")[0]} (your least busy recruiter): they interview, hire the best who meets</label>
      {hand && <><span className="mute">skill ≥</span><input type="number" min={0} max={100} style={{ width: 64 }} aria-label="Minimum skill" value={bar} onChange={(e) => setMinSk(+e.target.value)} /><span className="mute">for up to</span><input type="number" step={50} style={{ width: 90 }} aria-label="Maximum salary" value={cap} onChange={(e) => setMaxSal(+e.target.value)} /><span className="mute">/month, and email you.</span><span className="mute">They may also offer</span>{MODES.filter(([m]) => m !== f.remote).map(([m, l]) => <label key={m} className="row" style={{ gap: 4 }}><input type="checkbox" checked={also.includes(m)} onChange={(e) => setAlso(e.target.checked ? [...also, m] : also.filter((x) => x !== m))} /> {l.toLowerCase()}</label>)}</>}
    </div> : <p className="dim small">With a recruiter on the team you could hand jobs over: they'd interview and hire within a skill bar and salary you set.</p>}
    <div className="row"><button className="btn primary" onClick={() => { const m = dispatch({ t: "postJob", ...f, count: f.mgr && f.lvl >= 5 ? 1 : count, replaces: pre?.replaces, from: f.from || undefined, mgr: f.mgr || undefined, office: f.office || undefined, brief: hand && hr.cap ? { minSk: bar, maxSal: cap, modes: also.filter((m) => m !== f.remote) } : undefined }); if (/posted/.test(m)) close(); }}>Post the job</button><button className="btn ghost" onClick={close}>Cancel</button></div>
  </div>;
}

/** Leavers not yet replaced: one click opens the job form with their profile. */
export const replaceExit = (e: ExitRec) => sessionStorage.setItem("sf.jobpos", JSON.stringify(replacementOf(e)));
function ReplaceList({ s, open }: { s: GameState; open: () => void }) {
  const list = toReplace(s).slice(0, 6);
  if (!list.length) return null;
  return <div className="card stack" style={{ gap: 6 }}><h3>Open a position to replace</h3><span className="dim tiny">Hiring takes weeks: start while they serve their notice, and the new person can overlap for a handover.</span>
    {list.map((e) => <div key={e.id + e.d} className="row between small" style={{ gap: 8 }}>
      <span><b>{e.name}</b> <span className="mute">· {e.role}{e.level ? `, level ${e.level}` : ""} · </span>{e.soon ? <span className="warn">on notice, leaves in {e.d - s.day} day{e.d - s.day === 1 ? "" : "s"}</span> : <span className="mute">{e.kind === "let go" ? "let go" : e.kind} {shortDate(s, e.d)}</span>}{e.regret ? <span className="warn"> · a top performer</span> : null}</span>
      <span className="row" style={{ gap: 4 }}><button className="btn sm primary" onClick={() => { replaceExit(e); open(); }}>Replace {e.name.split(" ")[0]}</button><button className="btn sm ghost" title="Don't replace: remove from this list" onClick={() => dispatch({ t: "dismissExit", id: `${e.id}@${e.d}` })}>✕</button></span></div>)}
  </div>;
}

/** [M120] Desks short for on-site or hybrid hiring while some are sublet: end a sublet from here. */
function SubletDesks({ s }: { s: GameState }) {
  const subs = s.offices.filter((o) => o.sublet);
  if (!subs.length) return null;
  const free = capacityAll(s) - desksUsedAll(s);
  const want = s.jobs.reduce((a, j) => a + (j.remote === "remote" ? 0 : deskNeed(j.remote) * (j.count ?? 1)), 0);
  if (free >= Math.max(1, want) - 1e-9) return null;
  return <div className="alert warn"><div className="stack" style={{ gap: 6, width: "100%" }}>
    <b>{free < 1 ? "No desk free" : `${free} desk${free === 1 ? "" : "s"} free for ${want} on-site or hybrid opening${want === 1 ? "" : "s"}`}, and you sublet {subs.reduce((a, o) => a + (o.sublet!.desks), 0)}</b>
    {subs.map((o) => { const u = o.sublet!, fee = u.whole ? u.rent * 3 : 0;
      return <div key={o.id} className="row between small" style={{ gap: 10 }}><span><b>{o.name}</b>: {u.who} rents {u.whole ? "the whole office" : `${u.desks} desks`} for {fmt$(u.rent)}/mo{u.whole ? `, until ${shortDate(s, u.until)}` : ", month to month"}. Ending it frees {u.desks} desks{fee ? ` and costs ${fmt$(fee)} (three months' rent)` : " at no cost"}; you lose {fmt$(u.rent)}/mo of income.</span>
        <button className="btn sm" disabled={fee > s.cash} title={fee > s.cash ? `Needs ${fmt$(fee)}` : ""} onClick={() => dispatch({ t: "endSublet", id: o.id })}>End the sublet</button></div>; })}
  </div></div>;
}
function Hiring({ s }: { s: GameState }) {
  const why = hireBlock(s, "remote"); // no desk free? you can still offer remote
  const [form, setForm] = useState(() => !!sessionStorage.getItem("sf.jobpos"));
  const [team, setTeam] = useState(s.teams[0]?.id ?? "");
  // [M120] the inbox of applications folds away (remembered between visits)
  const [inOpen, setInOpen] = useState(() => localStorage.getItem("sf.inboundOpen") !== "0");
  return <div className="stack" style={{ gap: 16 }}>
    <TeamAsks s={s} />
    {why && <div className="alert warn"><div><b>You can't hire yet</b><p>{why}</p></div></div>}
    <SubletDesks s={s} />
    {s.company && <BackOfficeCard s={s} d="people" />}
    <div className="card"><div className="cardh" style={{ cursor: "pointer" }} onClick={() => { const v = !inOpen; setInOpen(v); localStorage.setItem("sf.inboundOpen", v ? "1" : "0"); }} title={inOpen ? "Collapse" : "Expand"}><h3>{inOpen ? "▾" : "▸"} People who wrote to you{s.inbound.length ? ` (${s.inbound.length})` : ""}</h3><span className="mute small">Job requests and internships arrive as your reputation grows</span></div>
      {!inOpen ? null : s.inbound.length ? <div className="stack">{s.inbound.map((a) => <div key={a.id} className="row between" style={{ borderBottom: "1px solid var(--line)", paddingBottom: 10, alignItems: "flex-start" }}>
        <div className="who" style={{ alignItems: "flex-start" }}><Av p={a.back ? { ...a, id: a.back.split("@")[0] } : a} /><div><b>{flag(a.cc)} {a.name}</b> {a.intern ? <Pill k="acc">Internship</Pill> : <Pill>{roleOf(a.role).l}</Pill>}{a.back && <> <Pill k="good">Former employee</Pill></>}
          <div className="mute small">{a.note} {roleOf(a.role).l} · {a.counter ? <>would sign for <b>{fmt$(a.counter)}</b>/mo</> : knowsAsk(a) ? <>asks <b>{fmt$(askFor(s, a, "onsite", true))}</b>/mo</> : <span title="Interview them to learn their real number: other offers, and how they feel about the work mode">would likely sign for ~{fmt$(askFor(s, a, "onsite"))}/mo</span>} · answer within {a.exp - s.day} days</div>
          <div className="small">{a.iv && a.pref ? <span title="Where they want to work from">wants {a.pref === "onsite" ? "on-site" : a.pref} · </span> : null}{a.iv ? <>Skill {Math.round(core(a))} · potential reading <b className="num">×{a.signal!.toFixed(2)}</b> <span className="dim">(interviews are ±0.25)</span></> : <>Skill ~{Math.max(1, Math.round(core(a)) - 12)}–{Math.round(core(a)) + 12} · potential unknown</>}{a.techs.length ? <span className="dim"> · {a.techs.join(", ")}</span> : null}</div></div></div>
        <div className="row" style={{ gap: 6 }}>{!a.iv && <button className="btn sm" onClick={() => dispatch({ t: "interviewInbound", id: a.id })}>Interview · €50</button>}{!why && <OfferBox s={s} a={a} remote="onsite" base={a.counter ?? askFor(s, a, "onsite", knowsAsk(a))} label={a.intern ? "Offer internship" : "Make offer"} negotiate onOffer={(sal, mode) => dispatch({ t: "hireInbound", id: a.id, team, salary: sal, mode })} />}<button className="btn sm ghost" onClick={() => dispatch({ t: "dismissInbound", id: a.id })}>Pass</button></div></div>)}
        <label className="row small"><span className="mute">New people join</span><select value={team} onChange={(e) => setTeam(e.target.value)} style={{ width: "auto" }}>{s.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label></div>
        : <p className="mute small">{s.company && s.company.form !== "sole" ? "Nobody yet. A better reputation brings more people to your door." : "Once you have a limited company, people will start asking you for jobs and internships."}</p>}
    </div>
    {!form && <ReplaceList s={s} open={() => { setForm(false); setTimeout(() => setForm(true)); }} />}
    {form ? <JobForm s={s} close={() => setForm(false)} /> : <div className="row" style={{ gap: 8 }}><button className="btn primary" disabled={!!why} onClick={() => setForm(true)}>Post a job</button>
      {staleJobs(s).length > 0 && <button className="btn" title={`Posted before the ${s.exec?.q} plan, which doesn't ask for: ${staleJobs(s).map((j) => j.role).join(", ")}`} onClick={() => dispatch({ t: "closeStaleJobs" })}>Close posts the plan no longer needs ({staleJobs(s).length})</button>}
      {duplicateJobs(s).length > 0 && <button className="btn" title="Same role for the same team posted more than once: keeps the post with the most applicants" onClick={() => dispatch({ t: "closeDupJobs" })}>Close duplicate posts ({duplicateJobs(s).length})</button>}</div>}
    {/* [M118] open positions grouped by the team they join */}
    {[...s.teams, null].map((tm) => { const js = s.jobs.filter((j) => (tm ? j.team === tm.id : !s.teams.some((t) => t.id === j.team))); if (!js.length) return null;
      const apps = js.reduce((n, j) => n + j.apps.length, 0);
      return <div key={tm?.id ?? "none"} className="stack" style={{ gap: 8 }}>
        <div className="row between" style={{ borderBottom: `2px solid ${tm?.color ?? "var(--line)"}`, paddingBottom: 4 }}><h3 style={{ margin: 0 }}>{tm?.name ?? "No team"}</h3><span className="small mute">{js.reduce((q, j) => q + (j.count ?? 1), 0)} open position{js.reduce((q, j) => q + (j.count ?? 1), 0) === 1 ? "" : "s"} · {apps} applicant{apps === 1 ? "" : "s"} · {tm ? `${tm.members.length} people now` : "pick a team when you hire"}</span></div>
        {s.delegate.hiring && (() => { const mine = js.filter((j) => !hiringManager(s, j)); const ts = [...new Set(mine.map((j) => s.teams.find((t) => t.id === j.team)?.name ?? "no team"))];
          return mine.length ? <div className="alert warn" style={{ gridColumn: "1 / -1" }}><div><b>{mine.length} post{mine.length === 1 ? "" : "s"} still with you</b><p>No team lead to hire for {ts.join(", ")}. Pick the applicants yourself, hand the post to a recruiter, or promote a lead (Team → Top performers or the org chart's suggested leads).</p></div></div> : null; })()}
        {js.map((j) => <div key={j.id} className="card"><div className="cardh"><div><h3>{postTitle(j.role, j.lvl, j.mgr)}{(j.count ?? 1) > 1 && <span className="mute"> ×{j.count}</span>} <Pill k="info">{j.apps.length} applicants</Pill>{(j.count ?? 1) > 1 && <span className="tiny dim"> · {j.count} still to hire</span>}</h3><p className="mute small">{fmt$(j.sal)}/mo · {j.remote}{j.remote !== "remote" && s.offices.length > 1 ? ` at ${s.offices.find((o) => o.id === (j.office ?? s.hq))?.name ?? "HQ"}` : ""} · {s.teams.find((t) => t.id === j.team)?.name ?? "no team"} · posted {s.day - j.posted} days ago</p>{staleJobs(s).some((x) => x.id === j.id) ? <p className="tiny warn" style={{ margin: "2px 0 0" }}>{j.src ? `Asked for by an earlier plan (${j.src}). ` : "Posted before this quarter's plan. "}The {s.exec?.q} plan doesn't ask for this role: hire only if you still want it.</p> : j.src ? <p className="tiny good" style={{ margin: "2px 0 0" }} title="What asked for this post">Asked for by: {j.src}</p> : (() => { const g = jobGoal(s, j.role); return g ? <p className="tiny good" style={{ margin: "2px 0 0" }}>For the quarter's plan: {g.title} ({g.seat})</p> : s.exec?.held ? <p className="tiny dim" style={{ margin: "2px 0 0" }}>Not part of this quarter's plan</p> : null; })()}<BriefLine s={s} j={j} /></div><button className="btn sm ghost" onClick={() => dispatch({ t: "closeJob", id: j.id })}>Close</button></div>
      {j.apps.length ? <div className="stack">{j.apps.map((a) => <div key={a.id} className="row between"><div className="who"><Av p={a} /><div><b>{flag(a.cc)} {a.name}</b>{a.screened && <span className="good tiny" title="Your recruiter met two candidates and sent you the stronger one"> ✓ screened</span>}<small>{CNAME[a.cc]} · {a.trait} · {a.iv && a.pref ? <span className={a.pref === j.remote ? "good" : "warn"} title="Where they want to work from. Offering it makes them cheaper to sign; the opposite end costs you">wants {a.pref === "onsite" ? "on-site" : a.pref} · </span> : null}{a.iv ? `${SKILLS[a.sk.indexOf(core(a))]} ${core(a)}` : `skill ~${Math.max(1, core(a) - 12)}–${core(a) + 12}`} · {a.counter ? <>would sign for <b>{fmt$(a.counter)}</b></> : knowsAsk(a) ? <>asks <b>{fmt$(askFor(s, a, j.remote, true, jobCountry(s, j)))}</b></> : <span title="Interview them to learn their real number: other offers, and how they feel about the work mode">would likely sign for ~{fmt$(askFor(s, a, j.remote, false, jobCountry(s, j)))}</span>}</small></div></div>
        <div className="row" style={{ gap: 6 }}>{!a.iv && <button className="btn sm" onClick={() => dispatch({ t: "interview", job: j.id, app: a.id })}>Interview</button>}<OfferBox s={s} a={a} remote={j.remote} where={jobCountry(s, j)} base={a.counter ?? askFor(s, a, j.remote, knowsAsk(a), jobCountry(s, j))} label="Make offer" negotiate offCc={offCcOf(s, j.office)} onOffer={(sal, mode, eng, provider) => dispatch({ t: "hire", job: j.id, app: a.id, salary: sal, mode, eng, provider })} /><button className="btn sm ghost" onClick={() => dispatch({ t: "pass", job: j.id, app: a.id })}>Pass</button></div></div>)}</div>
        : <p className="mute small">No applicants yet. They arrive over the next days.</p>}</div>)}
      </div>; })}
  </div>;
}

function Schedule({ s }: { s: GameState }) {
  const rows = (Object.keys(SCHED_DAYS) as (keyof typeof SCHED_DAYS)[]).flatMap((dk) => [6, 8, 10, 12].map((h) => { const F = steadyF(h, SCHED_DAYS[dk].d.length), e = effOf(F); return { dk, h, F, e, out: (SCHED_DAYS[dk].d.length * h * e) / 40 }; }));
  return <div className="grid g2">
    <div className="card stack"><h3>Work schedule</h3>
      <div className="lbl">Days</div><div className="seg">{(Object.keys(SCHED_DAYS) as (keyof typeof SCHED_DAYS)[]).map((k) => <button key={k} aria-pressed={s.sched.days === k} onClick={() => dispatch({ t: "sched", days: k })}>{SCHED_DAYS[k].l}</button>)}</div>
      <div className="lbl">Hours a day</div><div className="seg">{[6, 8, 10, 12].map((h) => <button key={h} aria-pressed={s.sched.hours === h} onClick={() => dispatch({ t: "sched", hours: h })}>{h} h</button>)}</div>
      <label className="row small"><input type="checkbox" checked={s.sched.ffw} onChange={(e) => dispatch({ t: "sched", ffw: e.target.checked })} />Fast-forward nights and weekends (4×)</label>
      <div className="lbl">Your holidays</div>
      <div className="row">{s.people[0].vac ? <span className="small">Booked: {s.people[0].vac.days} working days</span> : <><button className="btn sm" onClick={() => dispatch({ t: "myVacation", days: 5 })}>Take a week off</button><button className="btn sm" onClick={() => dispatch({ t: "myVacation", days: 10 })}>Take two weeks off</button></>}<span className="dim small">Fatigue {Math.round(s.people[0].fatigue)} · rest brings it down fast</span></div>
      <p className="mute small">Past a sustainable load (fatigue {SUSTAIN}), every hour produces less, people get sick, and morale drops.</p></div>
    <div className="card pad0 scroll"><table className="table"><thead><tr><th>Schedule</th><th className="r">h/week</th><th className="r">Fatigue</th><th className="r">Efficiency</th><th className="r">Output</th></tr></thead><tbody>
      {rows.map((r) => <tr key={r.dk + r.h} style={r.dk === s.sched.days && r.h === s.sched.hours ? { background: "var(--panel2)" } : undefined}><td className="small">{SCHED_DAYS[r.dk].l} · {r.h} h</td><td className="r num">{SCHED_DAYS[r.dk].d.length * r.h}</td><td className={"r num " + (r.F > 70 ? "bad" : r.F > SUSTAIN ? "warn" : "")}>{r.F.toFixed(0)}</td><td className="r num">{Math.round(r.e * 100)}%</td><td className="r num">{Math.round(r.out * 100)}%</td></tr>)}</tbody></table></div>
  </div>;
}

export function Team({ s }: Props) {
  const [tab, setTab] = useDeepTab<"people" | "teams" | "orgs" | "care" | "stars" | "hiring" | "market" | "calendar" | "schedule" | "roles" | "leavers">("team", "people");
  const [view, setView] = useState<"list" | "cards">("list");
  const payroll = s.people.reduce((a, p) => a + p.salary, 0);
  return <>
    <div className="head"><div><h1>Team</h1><p>{s.people.length} {s.people.length === 1 ? "person" : "people"} · payroll {fmt$(payroll)}/month. As you grow you need more than engineers: someone to answer customers, someone to bring users, someone to sell.</p></div></div>
    <Tabs tabs={[["people", "People"], ["teams", `Teams (${s.teams.length})`], ["orgs", "Organization"], ["stars", "Top performers"], ["care", `People care${(() => { const n = peopleCare(s).items.filter((x) => x.risk >= 0.3).length; return n ? ` (${n})` : ""; })()}`], ["hiring", `Hiring${s.inbound.length ? ` (${s.inbound.length})` : ""}`], ["market", "Job market"], ["calendar", "Calendar"], ["schedule", "Schedule"], ["roles", "Roles"], ["leavers", `Leavers${s.exits?.length ? ` (${s.exits.length})` : ""}`]]} cur={tab} set={setTab} />
    {tab === "people" && <div className="stack" style={{ gap: 10 }}><div className="row between"><span className="dim small">Click anyone to open their card.</span><div className="seg" role="group" aria-label="View"><button aria-pressed={view === "list"} onClick={() => setView("list")}>List</button><button aria-pressed={view === "cards"} onClick={() => setView("cards")}>Cards</button></div></div>
      {view === "list" ? <PeopleList s={s} /> : <People s={s} />}</div>}
    {tab === "teams" && <Teams s={s} />}
    {tab === "care" && <PeopleCare s={s} />}
    {tab === "stars" && <TopPerformers s={s} />}
    {tab === "orgs" && <div className="stack"><LeadSuggestions s={s} /><OrgChart s={s} /><div className="grid g2" style={{ alignItems: "start" }}><Orgs s={s} /><OrgHow /></div></div>}
    {tab === "hiring" && <Hiring s={s} />}
    {tab === "market" && <JobMarket s={s} />}
    {tab === "calendar" && <TeamCalendar s={s} />}
    {tab === "roles" && <Roles s={s} />}
    {tab === "leavers" && <Leavers s={s} />}
    {tab === "schedule" && <Schedule s={s} />}
  </>;
}

/** Pros and cons of each way of working, side by side; the chosen one is highlighted. */
function WorkModes({ cur, yr, pick }: { cur: JobPost["remote"]; yr: number; pick: (m: JobPost["remote"]) => void }) {
  const rows: [string, string, string, string][] = [
    ["Desk", "One each", "Half: two share a desk", "None: hire even when the office is full"],
    ["Applicants", "Mostly local", "Local and from further away, ×1.2", yr >= 2020 ? "From anywhere, ×3" : "From anywhere, ×1.6 (×3 after 2020)"],
    ["Pay", "Local market rate", "Local market rate", "Their country's rate: often much cheaper"],
    ["Employer taxes", "Office country's social security", "Office country's social security", "None if they live abroad: they invoice you as contractors"],
    ["Quitting", "Normal", "A third less often", "A third less often"],
    ["Learning", "Full benefit from mentors and seniors", "¾ of it", "Half: less feedback at a distance"],
    ["Office morale", "Full bonus from a good office", "Half", "None"],
  ];
  const col = (m: JobPost["remote"]) => ({ background: cur === m ? "color-mix(in srgb, var(--accent) 12%, transparent)" : undefined, cursor: "pointer" });
  return <table className="table small" style={{ margin: 0 }}><thead><tr><th></th>{(["onsite", "hybrid", "remote"] as const).map((m) => <th key={m} style={col(m)} onClick={() => pick(m)}>{{ onsite: "On-site", hybrid: "Hybrid", remote: "Remote" }[m]}{cur === m ? " ✓" : ""}</th>)}</tr></thead>
    <tbody>{rows.map(([l, a, b, c]) => <tr key={l}><td className="mute">{l}</td><td style={col("onsite")} onClick={() => pick("onsite")}>{a}</td><td style={col("hybrid")} onClick={() => pick("hybrid")}>{b}</td><td style={col("remote")} onClick={() => pick("remote")}>{c}</td></tr>)}</tbody></table>;
}

const SKC = ["var(--info)", "var(--violet)", "var(--good)", "var(--warn)", "var(--acc)", "var(--violet)"];
/** Side-by-side skills of a team's members: who is strongest at what, and where the team is thin. */
function TeamSkills({ ms }: { ms: Person[] }) {
  const cols = [...SKILLS.map((l, k) => [l, (p: Person) => p.sk[k]] as const), ["Lead", (p: Person) => p.lead] as const, ["Support", (p: Person) => p.care ?? 0] as const];
  const best = cols.map(([, f]) => Math.max(...ms.map(f)));
  const cell = (v: number, c: string, top: boolean) => <td style={{ padding: "2px 4px" }} title={String(Math.round(v))}>
    <div style={{ position: "relative", height: 16, background: "var(--line)", borderRadius: 3, overflow: "hidden" }}><i style={{ position: "absolute", inset: 0, width: `${v}%`, background: c, opacity: top ? 0.75 : 0.4 }} />
      <span className="num" style={{ position: "relative", fontSize: 11, paddingLeft: 4, fontWeight: top ? 700 : 400 }}>{Math.round(v)}</span></div></td>;
  return <details open={ms.length <= 6}>
    <summary className="lbl" style={{ cursor: "pointer" }}>Skills compared</summary>
    <table style={{ width: "100%", borderCollapse: "collapse", tableLayout: "fixed", marginTop: 4 }}>
      <thead><tr><th style={{ width: "22%" }} /><th className="dim tiny" style={{ width: "13%", fontWeight: 500, textAlign: "left" }}>Level</th>{cols.map(([l]) => <th key={l} className="dim tiny" style={{ fontWeight: 500, textAlign: "left", padding: "0 4px" }}>{l}</th>)}</tr></thead>
      <tbody>
        {ms.map((p) => <tr key={p.id}><td className="small" style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}><button className="linkish" style={{ background: "none", border: 0, padding: 0, color: "inherit", cursor: "pointer" }} onClick={() => openPerson(p.id)}>{p.founder ? "You" : p.name.split(" ")[0]}</button></td>
          <td className="tiny" title={p.founder ? "Founder" : titleOf(p)}><span className={"pill " + (p.level >= 3 ? "info" : p.level >= 2 ? "good" : "")} style={{ padding: "0 6px" }}>{p.founder ? "Founder" : p.internUntil != null ? "Intern" : p.track === "mgr" && p.level >= 3 ? (p.level >= 5 ? "Exec" : p.level >= 4 ? "Mgr" : "Lead") : LV[p.level]}</span></td>
          {cols.map(([l, f], i) => <Fragment key={l}>{cell(f(p), SKC[i], ms.length > 1 && f(p) === best[i])}</Fragment>)}</tr>)}
        {ms.length > 1 && <tr style={{ borderTop: "1px solid var(--line)" }}><td className="small mute">Average</td><td />{cols.map(([l, f], i) => <Fragment key={l}>{cell(ms.reduce((a, p) => a + f(p), 0) / ms.length, SKC[i], false)}</Fragment>)}</tr>}
      </tbody>
    </table>
    <span className="dim tiny">Bold: the team's best at it. A column that's low for everyone is a gap to hire or train for.</span>
  </details>;
}

export function TeamCard({ s, t }: { s: GameState; t: TeamT }) {
  const ms = t.members.map((id) => s.people.find((p) => p.id === id)!).filter(Boolean);
  return <div className="card stack" style={{ boxShadow: "none", border: 0, padding: 0 }}>
        <div className="row between"><input key={t.id + ":" + t.name} type="text" aria-label="Team name" defaultValue={t.name} onBlur={(e) => dispatch({ t: "renameTeam", id: t.id, name: e.target.value })} style={{ fontWeight: 700, maxWidth: 220, borderColor: "transparent", background: "none", paddingLeft: 0 }} />
          <span className="dim tiny">{ms.length ? `overhead ×${teamOverhead(s, ms[0].id).toFixed(2)}` : ""}</span></div>
        {!t.manual && t.alloc.length > 0 && !isBackOffice(t) && <span className="dim tiny" title="How often the split of work is re-tuned to what's waiting. New or finished work is split at once.">Work balanced by {balancer(s, t).l}</span>}
        <div className="row" style={{ gap: 6 }}>{ms.map((p) => <span key={p.id} className="pill" style={{ paddingLeft: 3 }}><Av p={p} />{p.founder ? "You" : p.name.split(" ")[0]} · {p.founder ? "Founder" : titleOf(p)}</span>)}{!ms.length && <span className="mute small">No members. Move people here from People.</span>}</div>
        <AddMember s={s} t={t} />
        {ms.length > 0 && <TeamSkills ms={ms} />}
        <DutyPicker s={s} t={t} />
        <div className="lbl">Works on</div>{isBackOffice(t) ? <span className="small mute">The whole company: {t.duties!.map((d) => d === "finance" ? "books, budgets, collections and the property desk" : "recruiting, onboarding, reviews and holidays").join("; ")}. {t.members.some((id) => { const p = s.people.find((x) => x.id === id); return p && !["finance", "people"].includes(roleOf(p.role).d); }) ? <span className="warn">Others in this team have no product work here.</span> : null}</span> : <AllocEditor s={s} t={t} />}
        {(() => { const f = teamFreeIn(s, t.id); return f.committed > 0 ? <span className="small mute">{Math.round(f.committed * 100)}% of the team's time is on client work; free again in ≈{f.days} days.</span> : null; })()}
        {(() => { const nd = teamNeeds(s, t); return nd.length ? <div className="stack" style={{ gap: 4 }}><div className="lbl">Gaps on this team</div>{nd.slice(0, 3).map((n) => <div key={n.role} className="small"><b>{roleOf(n.role).l}</b> <span className="mute">· {n.why}</span></div>)}</div> : null; })()}
        {!ms.length && <button className="btn sm ghost" onClick={() => dispatch({ t: "deleteTeam", id: t.id })}>Delete team</button>}
      </div>;
}

/** Teams as a list: click a row to open the full card. */
function TeamList({ s }: { s: GameState }) {
  const [open, setOpen] = useState("");
  const t = s.teams.find((x) => x.id === open);
  return <>
    <div className="card pad0 scroll"><table className="table">
      <thead><tr><th>Team</th><th>People</th><th>Responsible for</th><th>Works on</th><th className="r">Mode</th><th>Gaps</th></tr></thead>
      <tbody>{s.teams.map((x) => { const ms = x.members.map((id) => s.people.find((p) => p.id === id)).filter(Boolean) as Person[], tot = x.alloc.reduce((a, q) => a + q.share, 0) || 1, nd = teamNeeds(s, x);
        return <tr key={x.id} style={{ cursor: "pointer" }} tabIndex={0} onClick={() => setOpen(x.id)} onKeyDown={(e) => e.key === "Enter" && setOpen(x.id)}>
          <td style={{ whiteSpace: "nowrap" }}><b style={{ borderLeft: `4px solid ${x.color ?? "var(--line)"}`, paddingLeft: 8 }}>{x.name}</b></td>
          <td><div className="row" style={{ gap: 2, flexWrap: "nowrap" }}>{ms.slice(0, 8).map((p) => <span key={p.id} title={`${p.founder ? "You" : p.name} · ${p.founder ? "Founder" : titleOf(p)}`}><Av p={p} /></span>)}{ms.length > 8 && <span className="dim small">+{ms.length - 8}</span>}{!ms.length && <span className="warn small">nobody</span>}</div></td>
          <td className="small">{x.duties?.length ? x.duties.map((d) => d[0].toUpperCase() + d.slice(1)).join(", ").replace("Clients", "Client work") : <span className="dim">Everything</span>}</td>
          <td className="small">{isBackOffice(x) ? <span className="mute">The whole company</span> : x.alloc.length ? x.alloc.slice().sort((a, b) => b.share - a.share).slice(0, 3).map((a) => `${targetName(s, a.target)}${a.target.kind === "product" && s.products.find((p) => p.id === (a.target as { id: string }).id)?.frozen != null ? " ❄" : ""} ${Math.round((a.share / tot) * 100)}%`).join(" · ") + (x.alloc.length > 3 ? ` +${x.alloc.length - 3}` : "") : <span className="warn">nothing: idle</span>}</td>
          <td className="r small mute">{x.manual ? "Fixed %" : "Workload"}{x.keep ? ` · keeps ${Math.round(x.keep * 100)}%` : ""}</td>
          <td className="small">{nd.length ? <span className="warn">{nd.slice(0, 2).map((n) => roleOf(n.role).l).join(", ")}</span> : <span className="dim">—</span>}</td>
        </tr>; })}</tbody></table></div>
    {t && <CardModal title={t.name} close={() => setOpen("")}><TeamCard s={s} t={t} /></CardModal>}
  </>;
}

/** [M120] What the teams ask for, not yet posted: post one, a team's, or all of it at once. */
function TeamAsks({ s }: { s: GameState }) {
  const asks = teamAsks(s), [msg, setMsg] = useState("");
  if (!asks.length) return null;
  const total = asks.reduce((a, x) => a + x.n, 0), byTeam = new Map<string, typeof asks>();
  for (const x of asks) byTeam.set(x.team.id, [...(byTeam.get(x.team.id) ?? []), x]);
  const go = (a: { team?: string; role?: string }) => setMsg(dispatch({ t: "postAsks", ...a } as never) || "");
  return <div className="card stack" style={{ gap: 8 }}>
    <div className="cardh"><div><h3>Your teams ask for {total} {total === 1 ? "person" : "people"}</h3><span className="small mute">Not posted yet. Posts go up at the market salary, hybrid (remote if no office has a desk).{s.delegate.headcount ? " Team leads post their team's asks every week; the rest is yours." : " Delegate headcount requests (Team → Teams) and team leads post these weekly."}</span></div>
      <button className="btn primary sm" onClick={() => go({})}>Post all ({total})</button></div>
    {[...byTeam.values()].map((xs) => <div key={xs[0].team.id} className="gitem stack" style={{ gap: 4 }}>
      <div className="row between small"><b>{xs[0].team.name}</b>{xs.length > 1 && <button className="btn sm ghost" onClick={() => go({ team: xs[0].team.id })}>Post this team's ({xs.reduce((a, x) => a + x.n, 0)})</button>}</div>
      {!teamLead(s, xs[0].team) && (() => { const t = xs[0].team, open = s.jobs.find((j) => j.team === t.id && j.mgr);
        // the lead to hire: the team's most common role, as a Team Lead (level 3)
        const cnt = new Map<string, number>(); for (const id of t.members) { const p = s.people.find((x) => x.id === id); if (p && !p.founder) cnt.set(p.role, (cnt.get(p.role) ?? 0) + 1); }
        const role = ([...cnt.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? xs[0].role) as RoleId;
        return <div className="alert warn" style={{ padding: "6px 10px" }}><div className="small"><b>{t.name} doesn't have a team lead.</b> {open ? `A ${roleOf(open.role).l} Team Lead post is open (${open.apps.length} applicant${open.apps.length === 1 ? "" : "s"}); until it's filled, these requests are yours.` : "Hire or promote one so the team posts and fills its own jobs; until then you handle them."}</div>
          {!open && <button className="btn sm" onClick={() => setMsg(dispatch({ t: "postJob", role, lvl: 3, mgr: true, sal: jobMarket(s, { lvl: 3, remote: "hybrid", role }), remote: "hybrid", lang: "", chan: "board", team: t.id } as never) || `Team Lead post opened for ${t.name}.`)}>Post a {roleOf(role).l} Team Lead job</button>}</div>; })()}
      {xs.map((x) => <div key={x.role} className="row between small" style={{ gap: 8 }}><span><b>{x.n} × {roleOf(x.role).l}</b> <span className="mute">· {x.why}</span>{s.delegate.headcount && (() => { const h = askHold(s, x); return <div className={"tiny " + (h ? "warn" : "good")}>{h || `${teamLead(s, x.team)?.name.split(" ")[0]} posts it at the next weekly round`}</div>; })()}</span><button className="btn sm" onClick={() => go({ team: x.team.id, role: x.role })}>Post</button></div>)}
    </div>)}
    {msg && <p className="small warn" style={{ margin: 0 }}>{msg}</p>}
  </div>;
}

/** [M120] The Head of People's report: who may leave, why, and what would help. */
function PeopleCare({ s }: { s: GameState }) {
  const r = peopleCare(s), [msg, setMsg] = useState(""), [all, setAll] = useState(false);
  const xs = all ? r.items : r.items.slice(0, 15), who = r.by ? `${r.by.name} (${titleOf(r.by)})` : null;
  const lvl = (x: number) => (x >= 0.5 ? "var(--bad)" : x >= 0.3 ? "var(--warn)" : "var(--mute, #999)");
  const under = r.items.filter((x) => x.fixes.some((f) => f.l.startsWith("Raise")));
  return <div className="stack" style={{ gap: 14 }}>
    <div className="card stack" style={{ gap: 6 }}>
      <div className="cardh"><div><h3>Retention report</h3><span className="small mute">{who ? `From ${who}. ` : "Nobody in People yet, so this is your own read. Hire a Head of People to get it from them. "}People who may leave in the next 12 months, why, and what would help.</span></div></div>
      <div className="kpis"><Kpi l="Expected to leave in 12 months" v={`${Math.round(r.leavers)}`} sub={`of ${s.people.filter((p) => !p.founder).length} staff`} c={r.leavers / Math.max(1, s.people.length) > 0.15 ? "bad" : undefined} />
        <Kpi l="At high risk" v={`${r.items.filter((x) => x.risk >= 0.5).length}`} sub="50% or more" /><Kpi l="Average morale" v={`${Math.round(r.morale)}`} />
        <Kpi l="Cost if they go" v={fmt$(Math.round(r.cost))} sub="≈ 6 months' pay each to replace, × risk" /></div>
      {under.length > 1 && <div className="row" style={{ gap: 8 }}><button className="btn sm" onClick={() => { for (const x of under) { const f = x.fixes.find((y) => y.l.startsWith("Raise"))!; dispatch(f.act as never); } setMsg(`Raised ${under.length} people to market.`); }}>Raise all {under.length} underpaid to market</button>
        <span className="tiny mute">+{fmt$(Math.round(under.reduce((a, x) => a + x.p.salary * ((x.fixes.find((y) => y.l.startsWith("Raise"))!.act as { pct: number }).pct / 100), 0)))}/month</span></div>}
      {msg && <p className="small good" style={{ margin: 0 }}>{msg}</p>}
    </div>
    {!r.items.length ? <div className="card"><p className="small mute" style={{ margin: 0 }}>Nobody looks likely to leave. Morale and pay are in good shape.</p></div> :
    <div className="card stack" style={{ gap: 0 }}>
      {xs.map((x) => <div key={x.p.id} className="row between small" style={{ gap: 10, padding: "8px 0", borderTop: "1px solid var(--line)", flexWrap: "nowrap" }}>
        <div className="row" style={{ gap: 10, minWidth: 0 }}><Av p={x.p} /><div style={{ minWidth: 0 }}><b>{x.p.name}</b> <span className="mute">· {titleOf(x.p)}</span>
          <div className="tiny mute">{x.why.join(" · ") || "low morale"}</div></div></div>
        <div className="row" style={{ gap: 6, flex: "0 0 auto" }}><b className="num" style={{ color: lvl(x.risk), minWidth: 44, textAlign: "right" }} title="Chance they leave in the next 12 months">{Math.round(x.risk * 100)}%</b>
          {x.fixes.map((f) => <button key={f.l} className={"btn sm" + (f.open ? " ghost" : "")} onClick={() => { if ((f as { go?: boolean }).go) openDeep("company", { company: "perks" }); else if (f.open) openPerson(x.p.id); else setMsg(dispatch(f.act as never) || `${f.l}: done for ${x.p.name.split(" ")[0]}.`); }}>{f.l}</button>)}</div>
      </div>)}
      {r.items.length > 15 && <button className="btn sm ghost" style={{ marginTop: 6 }} onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${r.items.length}`}</button>}
    </div>}
    <p className="tiny dim" style={{ margin: 0 }}>Risk = 1 − (1 − monthly quit chance)^12. The monthly chance rises steeply as morale drops, and with pay under 90% of market, a promotion overdue by 2 months, a refused promotion, or the first two years after an acquisition. Hybrid and remote work cut it by a third.</p>
  </div>;
}

const DEPT_L: Record<string, string> = { eng: "Engineering", design: "Design", qa: "QA", ops: "Ops", support: "Support", marketing: "Marketing", sales: "Sales", finance: "Finance", people: "People" };
/** [M120] Who does the most work against their peers, what they've done, and what would keep them. */
function TopPerformers({ s }: { s: GameState }) {
  const [dept, setDept] = useState(""), [msg, setMsg] = useState("");
  const all = topPerformers(s), xs = all.filter((x) => !dept || roleOf(x.p.role).d === dept);
  const depts = [...new Set(all.map((x) => roleOf(x.p.role).d))];
  const atRisk = all.filter((x) => x.flags.length);
  return <div className="stack" style={{ gap: 14 }}>
    <div className="card stack" style={{ gap: 8 }}>
      <div className="cardh"><div><h3>Top performers</h3><span className="small mute">The top 20% by work done per day against peers in the same department. Keep them: they're the ones other companies call first.</span></div></div>
      <div className="kpis"><Kpi l="Top performers" v={`${all.length}`} sub={`of ${s.people.filter((p) => !p.founder).length} staff`} />
        <Kpi l="Paid under market" v={`${all.filter((x) => x.pay < 1).length}`} c={all.some((x) => x.pay < 0.9) ? "bad" : undefined} />
        <Kpi l="Due a promotion" v={`${all.filter((x) => x.promo).length}`} /><Kpi l="At risk of leaving" v={`${all.filter((x) => x.risk >= 0.2).length}`} c={all.some((x) => x.risk >= 0.3) ? "bad" : undefined} /></div>
      <div className="row" style={{ gap: 6, flexWrap: "wrap" }}><button className={"btn sm" + (dept ? " ghost" : " primary")} onClick={() => setDept("")}>All ({all.length})</button>
        {depts.map((d) => <button key={d} className={"btn sm" + (dept === d ? " primary" : " ghost")} onClick={() => setDept(d)}>{DEPT_L[d] ?? d} ({all.filter((x) => roleOf(x.p.role).d === d).length})</button>)}
        {atRisk.some((x) => x.fixes.length) && <button className="btn sm" style={{ marginLeft: "auto" }} onClick={() => { let n = 0; for (const x of atRisk) for (const f of x.fixes) { dispatch(f.act as never); n++; } setMsg(`${n} raises and promotions done.`); }}>Fix all ({atRisk.reduce((a, x) => a + x.fixes.length, 0)})</button>}</div>
      {msg && <p className="small good" style={{ margin: 0 }}>{msg}</p>}
    </div>
    {!xs.length ? <div className="card"><p className="small mute" style={{ margin: 0 }}>Nobody yet: people need about a month of work and at least two peers in their department to be compared.</p></div> :
    <div className="card stack" style={{ gap: 0 }}>{xs.map((x, i) => <div key={x.p.id} className="row between small" style={{ gap: 10, padding: "8px 0", borderTop: i ? "1px solid var(--line)" : undefined, flexWrap: "nowrap" }}>
      <div className="row" style={{ gap: 10, minWidth: 0 }}><b className="num mute" style={{ width: 22, textAlign: "right" }}>{i + 1}</b><Av p={x.p} />
        <div style={{ minWidth: 0 }}><button className="linkbtn" onClick={() => openPerson(x.p.id)}><b>{x.p.name}</b></button> <span className="mute">· {titleOf(x.p)} · {DEPT_L[roleOf(x.p.role).d] ?? ""}</span>
          <div className="tiny mute" style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{x.why}</div>
          {x.flags.length > 0 && <div className="tiny" style={{ color: "var(--warn)" }}>{x.flags.join(" · ")}</div>}</div></div>
      <div className="row" style={{ gap: 8, flex: "0 0 auto", alignItems: "center" }}>
        <div style={{ width: 110 }} title={`Better than ${Math.round(x.pct * 100)}% of ${x.peers} peers in ${DEPT_L[roleOf(x.p.role).d] ?? "the department"}`}><div className="tiny mute">Top {Math.max(1, Math.round((1 - x.pct) * 100))}%</div><Bar v={x.pct * 100} c="var(--good)" /></div>
        <div className="row tiny" style={{ gap: 8, flexWrap: "nowrap" }} title="Skills: Code, Design, Ops, Sales, Support">{(["Code", "Design", "Ops", "Sales", "Support"] as const).map((l, i) => <span key={l} style={{ color: ["var(--info)", "var(--violet)", "var(--good)", "var(--warn)", "#f0a35e"][i] }}>{l} <b className="num">{Math.round([...x.p.sk, x.p.care ?? 0][i])}</b></span>)}</div>
        {x.fixes.map((f) => <button key={f.l} className="btn sm" onClick={() => setMsg(dispatch(f.act as never) || `${f.l}: done for ${x.p.name.split(" ")[0]}.`)}>{f.l}</button>)}</div>
    </div>)}</div>}
    <p className="tiny dim" style={{ margin: 0 }}>Output = work done per working day (features, fixes, tickets, deals…), compared with everyone in the same department as a percentile of a normal curve. New people need about 20 working days to count.</p>
  </div>;
}
