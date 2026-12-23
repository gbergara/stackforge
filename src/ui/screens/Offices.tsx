import { openPerson } from "../face";
import { AgentDesk } from "../agents";
import { OfficePic } from "../pics";
import { StatBars, scale } from "../statbars";
import { agencyById } from "../../engine/agents";
import { PlacePicker, inPlace, placeLabel, type Place } from "../place";
import { MarketViews, sortView, type MarketView } from "../marketview";
import { PropArchive, PropHistory, ValueBox } from "./PropHistory";
import { officeValue } from "../../engine/valuation";
import { useDeepTab } from "../kit";
import { movePlan } from "../../engine/relocation";
import { CNAME } from "../../engine/data/people";
import { suggestAsk } from "../../engine/hr";
import { payLevel } from "../../engine/wages";
import { useState } from "react";
import { fmt$, fmtK, shortDate, year, type GameState, type Office, type OfficeListing } from "../../engine";
import { CITIES, cityById, condOf } from "../../engine/data/offices";
import { homeCity } from "../../engine/homes";
import { RENO, deskRent, letWaitWeeks, marketLetRent, whyCantLet, desksUsed, hq, occupants, officeCap, officeLoanFor, officeMonthly, officeMorale, renoCost, rentM2 } from "../../engine/offices";
import { Av, Bar, CardModal, Pill, Tabs } from "../kit";
import { Flag } from "../face";
import { dispatch } from "../store";

const flagOf = (city: string) => <Flag cc={cityById(city).cc} />;

function Mine({ s, o }: { s: GameState; o: Office }) {
  const [armed, setArmed] = useState(false);
  const ppl = occupants(s, o), cap = officeCap(s, o), used = desksUsed(s, o), nH = ppl.filter((p) => p.mode === "hybrid").length, nR = ppl.filter((p) => p.mode === "remote").length, reno = o.renoUntil && s.day < o.renoUntil;
  const others = s.people.filter((p) => !ppl.includes(p));
  return <article className="card stack" style={{ gap: 10 }}>
    <div className="row between" style={{ alignItems: "flex-start" }}>
      <div className="row" style={{ gap: 12, alignItems: "flex-start" }}><OfficePic kind={o.kind} desks={o.desks} cond={o.cond} seed={o.id} size={58} /><div><div className="eyebrow">{flagOf(o.city)} {cityById(o.city).l} · {o.kind === "cowork" ? "coworking" : o.own ? "owned" : "rented"}{s.hq === o.id ? " · HQ" : ""}</div><h3>{o.name}</h3></div></div>
      <div className="stack" style={{ gap: 2, alignItems: "flex-end" }}><b className="num">{fmt$(officeMonthly(s, o) - (o.sublet?.rent ?? 0))}/mo</b><span className="dim tiny">total{ppl.length ? ` · ${fmt$((officeMonthly(s, o) - (o.sublet?.rent ?? 0)) / ppl.length)} per person` : ""}</span></div>
    </div>
    <div className="row" style={{ gap: 6 }}>
      <Pill k={o.cond >= 80 ? "good" : o.cond < 55 ? "warn" : ""}>{condOf(o.cond).l} · {Math.round(o.cond)}</Pill>
      <Pill k={used > cap ? "bad" : ""}>{+used.toFixed(1)} of {cap} desks used{nH ? ` (${nH} hybrid at ½ desk)` : ""}{cap - used >= 1 ? ` · ${Math.floor(cap - used)} free` : ""}</Pill><span className="dim tiny" title={`${o.desks} desks in total${o.sublet ? `; ${o.sublet.desks} sublet to ${o.sublet.who}, so ${cap} are yours` : ""}${o.renoUntil && s.day < o.renoUntil ? "; half closed while builders are in" : ""}`}>{ppl.length} {ppl.length === 1 ? "person" : "people"}{nH ? ` · ${nH} hybrid (half a desk each)` : ""}{nR ? ` · ${nR} remote (no desk)` : ""}{o.sublet ? ` · ${o.desks} desks, ${o.sublet.desks} sublet` : ""}{o.renoUntil && s.day < o.renoUntil ? " · half closed for works" : ""}</span>
      <Pill k="info">morale {officeMorale(s, ppl[0]?.id ?? "") >= 0 ? "+" : ""}{o.kind === "cowork" ? 2 : 4}{o.cond >= 60 ? "+" : ""}{Math.round((o.cond - 60) / 10)}</Pill>
      {reno && <Pill k="warn">Builders in until {shortDate(s, o.renoUntil!)}</Pill>}
      {o.own && <Pill k="good">Worth {fmtK(o.value)}</Pill>}
    </div>
    <Bar v={Math.min(100, (100 * used) / Math.max(1, cap))} c={used > cap ? "var(--bad)" : used >= cap ? "var(--warn)" : "var(--cyan)"} />
    {used > cap + 1e-9 && <div className="alert warn"><div><b>{Math.ceil(used - cap)} {Math.ceil(used - cap) === 1 ? "person has" : "people have"} no desk</b><p>{reno ? "Builders take half the space until the renovation ends. " : ""}Rent more desks, move someone to another office, or make someone hybrid or remote (their card → Manage).</p></div></div>}
    {!ppl.length ? <span className="mute small">Nobody works here yet.</span> : <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
      {[...ppl].sort((a, b) => MODE_ORD[a.mode ?? "onsite"] - MODE_ORD[b.mode ?? "onsite"]).map((p) => { const m = p.mode ?? "onsite";
        return <button key={p.id} className="chip row" style={{ gap: 6, alignItems: "center", padding: "2px 8px 2px 2px", borderRadius: 999, border: "1px solid var(--line)", background: "transparent", color: "inherit", cursor: "pointer" }} onClick={() => openPerson(p.id)} title={`${p.name}: ${m === "onsite" ? "on-site, a full desk" : m === "hybrid" ? "hybrid, half a desk (shares it)" : "remote, no desk"}. Click to open their card.`}>
          <Av p={p} /><span className="small">{p.founder ? "You" : p.name.split(" ")[0]}</span>{m !== "onsite" && <Pill k={m === "hybrid" ? "info" : ""}>{m === "hybrid" ? "Hybrid · ½ desk" : "Remote"}</Pill>}</button>; })}</div>}
    <div className="gitem" style={{ display: "grid", gap: 3 }}>
      {o.kind === "cowork" ? <div className="row between small"><span className="mute">Desks: {o.desks} × {fmt$(o.rent)}</span><span className="num">{fmt$(o.desks * o.rent)}</span></div>
        : o.own ? <>{o.loan && <div className="row between small"><span className="mute">Mortgage</span><span className="num">{fmt$(o.loan.pay)}</span></div>}<div className="row between small"><span className="mute">Property tax and upkeep</span><span className="num">{fmt$(Math.round((o.value * 0.006) / 12))}</span></div></>
        : <div className="row between small"><span className="mute">Rent: {o.m2} m², {o.desks} desks{o.desks ? ` (${fmt$(o.rent / o.desks)} a desk)` : ""}</span><span className="num">{fmt$(o.rent)}</span></div>}
      {o.sublet && <div className="row between small"><span className="mute">Sublet to {o.sublet.who} ({o.sublet.desks} desks)</span><span className="num good">−{fmt$(o.sublet.rent)}</span></div>}
      <div className="row between small" style={{ borderTop: "1px solid var(--line)", paddingTop: 4 }}><b>Every month</b><b className="num">{fmt$(officeMonthly(s, o) - (o.sublet?.rent ?? 0))}</b></div>
    </div>
    {o.loan && <OfficeLoan s={s} o={o} />}
    <MoveAll s={s} o={o} />
    {o.kind === "office" && <LetOut s={s} o={o} />}
    {o.own && <ValueBox val={officeValue(s, o)} />}
    <PropHistory s={s} id={"o:" + o.id} />
    {o.sublet && !o.sublet.whole && <div className="alert tip"><div><b>Sublet to {o.sublet.who}</b>{o.sublet.kind ? <span className="dim"> · {o.sublet.kind}</span> : null}<p>{o.sublet.since != null ? `Since ${shortDate(s, o.sublet.since)} ${year(s, o.sublet.since)} · ` : ""}{o.sublet.desks} desks, +{fmt$(o.sublet.rent)}/month {o.sublet.flex ? "month to month: they leave when a long-term tenant signs for the whole office." : `until ${shortDate(s, o.sublet.until)} ${year(s, o.sublet.until)}.`}</p></div><button className="btn sm ghost" onClick={() => dispatch({ t: "endSublet", id: o.id })}>End</button></div>}
    <div className="row" style={{ gap: 6 }}>
      {o.kind === "cowork" && <><button className="btn sm" onClick={() => dispatch({ t: "setDesks", id: o.id, n: o.desks - 1 })} disabled={o.desks <= Math.max(1, Math.ceil(used))}>− desk</button><button className="btn sm" onClick={() => dispatch({ t: "setDesks", id: o.id, n: o.desks + 1 })} disabled={o.desks >= (o.maxDesks ?? 12)} title={`${o.desks + 1} desks: ${fmt$((o.desks + 1) * o.rent)} a month`}>+ desk · {fmt$(o.rent)} → {fmt$((o.desks + 1) * o.rent)}/mo</button></>}
      {o.kind === "office" && (Object.keys(RENO) as (keyof typeof RENO)[]).map((k) => <button key={k} className="btn sm" disabled={!!reno || o.cond >= RENO[k].to || s.cash < renoCost(s, o, k) || (!o.own && k === "full")} title={`${RENO[k].l}. ${RENO[k].days} days with half the desks.${!o.own && k === "full" ? " Needs the landlord: only for owned offices." : ""}`} onClick={() => dispatch({ t: "renovate", id: o.id, k })}>{k === "light" ? "Refresh" : "Renovate"} · {fmtK(renoCost(s, o, k))}</button>)}
      {s.hq !== o.id && <button className="btn sm" onClick={() => dispatch({ t: "makeHQ", id: o.id })}>Make HQ</button>}
      {others.length > 0 && used < cap && <select aria-label={`Move someone to ${o.name}`} value="" onChange={(e) => e.target.value && dispatch({ t: "assignOffice", person: e.target.value, office: o.id })} style={{ width: "auto" }}><option value="">Move someone here…</option>{others.map((p) => { const away = p.founder && o.city !== homeCity(s); return <option key={p.id} value={p.id} disabled={away}>{p.founder ? (away ? `You: you live in ${cityById(homeCity(s)).l}; get a home in ${cityById(o.city).l} first (Personal → Home)` : "You") : p.name}</option>; })}</select>}
      <button className={"btn sm" + (armed ? " primary" : " ghost")} onClick={() => { if (armed) { dispatch({ t: "leaveOffice", id: o.id }); setArmed(false); } else setArmed(true); }}>{armed ? (o.own ? `Sell · ${fmtK(o.value * 0.95 - (o.loan?.bal ?? 0))} net` : `Confirm${o.deposit ? ` · ${fmt$(o.deposit)} back` : ""}`) : o.own ? "Sell" : "Leave"}</button>
    </div>
  </article>;
}

function Listing({ s, l, down, years }: { s: GameState; l: OfficeListing; down: number; years: number }) {
  const c = cityById(l.city), m = l.kind === "office" ? officeLoanFor(s, l, down / 100, years) : null;
  const monthly = l.kind === "cowork" ? l.rent : l.rent;
  return <article className="gitem" style={{ display: "grid", gap: 6 }}>
    <OfficePic kind={l.kind} desks={l.desks} cond={l.cond} seed={l.id} size={58} />
    <div className="row between"><span className="brand2">{flagOf(l.city)} {c.l} · {l.kind === "cowork" ? "coworking" : "office"}</span><span className="dim tiny">{l.expires - s.day}d left</span></div>
    <b>{l.name}</b>
    {l.via && <div className="small"><Pill k="info">Found for you by {agencyById(l.via)?.name}</Pill></div>}
    {l.hot && !l.deal && <div className="alert warn" style={{ padding: "6px 10px" }}><div className="small"><b>🔥 Hot deal · {Math.round(l.hot * 100)}% under market</b><p className="tiny">A motivated seller{l.kind === "cowork" ? ": cheap desks" : ""}. Gone in {Math.max(1, l.expires - s.day)} days.</p></div></div>}
    {l.deal && <div className="alert tip" style={{ padding: "6px 10px" }}><div className="small"><b>Deal · ≈{Math.round(l.deal.est * 100)}% under market</b><p className="tiny">{l.deal.who}'s estimate, from an estate or forced sale. Let out ≈{(l.deal.yield * 100).toFixed(1)}% gross a year. Estimates can be wrong: a weaker accountant misjudges more.</p></div></div>}
    {(() => { const mkt = l.kind === "cowork" ? deskRent(s, l.city) : l.m2 * rentM2(s, l.city), r = l.rent / Math.max(1, mkt), mor = (l.kind === "office" ? 4 : 2) + (l.cond - 60) / 10;
      return <StatBars compact stats={[
        { l: "Rent", v: scale(r, 0.6, 1.4), txt: `${r < 1 ? "−" : "+"}${Math.abs(Math.round((r - 1) * 100))}% vs city`, good: false, tip: `Against a typical ${l.kind === "cowork" ? "desk" : "office of this size"} in ${c.l} today` },
        { l: "Condition", v: l.cond / 100, txt: condOf(l.cond).l, good: true },
        { l: "Morale", v: scale(mor, -2, 8), txt: `${mor >= 0 ? "+" : ""}${mor.toFixed(0)}`, good: true, tip: "What working here does to people's morale (own office +4, coworking +2, ±1 per 10 points of condition)" },
        { l: "Desks", v: scale(l.desks, 0, 60), txt: l.kind === "cowork" ? `up to ${l.desks}` : `${l.desks} · ${l.m2} m²`, good: true },
      ]} />; })()}
    <div className="row between small"><span>Rent <b className="num">{fmt$(monthly)}</b>{l.kind === "cowork" ? "/desk" : ""}/mo</span>{l.kind === "office" && <span>Buy <b className="num">{fmtK(l.price)}</b></span>}</div>
    {c.cc !== "ES" && <span className="dim tiny">Salaries here ≈ {Math.round(payLevel(s, { city: c.id }) * 100)}% of Barcelona's today. Hiring for this office brings mostly local candidates.</span>}
    <div className="row" style={{ gap: 6 }}>
      <button className="btn sm" disabled={!s.bank || s.cash < (l.kind === "cowork" ? l.rent * 2 : l.rent * 3)} onClick={() => dispatch({ t: "leaseOffice", id: l.id, desks: l.kind === "cowork" ? Math.min(l.desks, Math.max(2, s.people.length + 1)) : undefined })}>Rent{l.kind === "office" ? ` · ${fmtK(l.rent * 3)} to start` : ""}</button>
      {m && <button className="btn sm primary" disabled={(m.loan > 0 && !m.ok) || s.cash < m.upfront || !s.company || s.company.form === "sole"} title={m.why || `${down}% down + ≈10% taxes: ${fmt$(m.upfront)}${m.loan ? `; then ${fmt$(m.pay)}/mo for ${years} years` : ""}`} onClick={() => dispatch({ t: "buyOffice", id: l.id, down: down / 100, years })}>Buy · {fmtK(m.upfront)} upfront{m.loan ? ` + ${fmt$(m.pay)}/mo` : ""}</button>}
    </div>
  </article>;
}

const MODE_ORD: Record<string, number> = { onsite: 0, hybrid: 1, remote: 2 };
export function Offices({ s }: { s: GameState }) {
  const [tab, setTab] = useDeepTab<"mine" | "market" | "prices">("offices", s.offices.length ? "mine" : "market");
  const [view, setView] = useState<"list" | "cards">("list");
  const [pl, setPl] = useState<Place>({}), [kind, setKind] = useState<"all" | "office" | "cowork">("all"), [down, setDown] = useState(40), [years, setYears] = useState(15), [mv, setMv] = useState<MarketView>("all");
  const city = pl.city ?? "all", cc = pl.cc ?? "all";
  const inKind = s.officeMarket.filter((l) => kind === "all" || l.kind === kind);
  const value = (l: (typeof inKind)[number]) => l.kind === "cowork" ? l.rent / Math.max(1, deskRent(s, l.city) * l.desks) : l.rent / Math.max(1, l.m2 * rentM2(s, l.city)); // < 1: under the city's going rate
  const list = sortView(inKind.filter((l) => inPlace(pl, l.city)), mv, { hot: (l) => (l.hot ?? 0) + (l.deal ? l.deal.est : 0), value, price: (l) => l.rent, size: (l) => l.m2, since: (l) => l.since ?? 0, ends: (l) => l.expires });
  const count = (p: Place) => inKind.filter((l) => inPlace(p, l.city)).length;
  const hotN = inKind.filter((l) => inPlace(pl, l.city) && (l.hot || l.deal)).length;
  const h = hq(s);
  return <div className="stack" style={{ gap: 12 }}>
    <Tabs tabs={[["mine", `Your offices (${s.offices.length})`], ["market", `Listings (${s.officeMarket.length})`], ["prices", "Cities & prices"]]} cur={tab} set={setTab} />
    {tab === "mine" && s.offices.length > 0 && (() => { const tot = s.offices.reduce((a, o) => a + officeMonthly(s, o) - (o.sublet?.rent ?? 0), 0), desks = s.offices.reduce((a, o) => a + officeCap(s, o), 0);
      return <div className="row small" style={{ gap: 16 }}><span><span className="mute">All offices</span> {tot >= 0 ? <b className="num">{fmt$(tot)}/month</b> : <b className="num good">+{fmt$(-tot)}/month net income</b>}</span><span className="mute">{desks} desks · {s.people.length} {s.people.length === 1 ? "person" : "people"}{tot > 0 ? ` · ${fmt$(tot / Math.max(1, s.people.length))} a person` : ""}</span></div>; })()}
    {tab === "mine" && s.offices.length > 0 && <div className="row between"><span className="dim small">Click an office to open its card.</span><div className="seg" role="group" aria-label="View"><button aria-pressed={view === "list"} onClick={() => setView("list")}>List</button><button aria-pressed={view === "cards"} onClick={() => setView("cards")}>Cards</button></div></div>}
    {tab === "mine" && (s.offices.length ? view === "list" ? <OfficeList s={s} /> : <div className="grid g2" style={{ alignItems: "start" }}>{s.offices.map((o) => <Mine key={o.id} s={s} o={o} />)}</div>
      : <div className="empty"><b>You work from home</b>Rent coworking desks or an office to make room for a team. New listings arrive every week.<div style={{ marginTop: 10 }}><button className="btn primary" onClick={() => setTab("market")}>See listings</button></div></div>)}
    {tab === "mine" && <PropArchive s={s} kinds={["office", "cowork"]} />}
    {tab === "market" && <>
      <div className="row" style={{ gap: 10 }}>
        <PlacePicker value={pl} onChange={setPl} count={count} />
        <div className="seg" role="group" aria-label="Type">{([["all", "All"], ["office", "Offices"], ["cowork", "Coworking"]] as const).map(([k, l]) => <button key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>{l}</button>)}</div>
        <label className="row small" style={{ gap: 6 }}><span className="mute">Buying: down</span><input type="range" min={40} max={100} step={10} value={down} onChange={(e) => setDown(+e.target.value)} style={{ width: 110 }} /><b className="num">{down}%</b></label>
        <div className="seg" role="group" aria-label="Loan term" style={down >= 100 ? { opacity: 0.4 } : undefined}>{[5, 10, 15, 20].map((y) => <button key={y} aria-pressed={years === y} onClick={() => setYears(y)}>{y}y</button>)}</div>
        <span className="dim tiny">{h ? `HQ: ${h.name}` : "No office yet"} · banks lend up to 60% for commercial property</span>
      </div>
      <MarketViews cur={mv} set={setMv} hot={hotN} />
      {cc !== "all" && <div className="row small" style={{ gap: 8 }}><button className="btn sm" onClick={() => dispatch({ t: "browseListings", cc, city: city !== "all" ? city : undefined, kind: kind !== "all" ? kind : undefined })}>Search the listings in {placeLabel(pl)} (free)</button><span className="dim tiny">Or hire an estate agent below to search to your brief.</span></div>}
      {list.length ? <div className="gear">{list.map((l) => <Listing key={l.id} s={s} l={l} down={down} years={years} />)}</div> : <div className="empty"><b>Nothing on the market here right now</b>{cc !== "all" ? "Search the listings here, ask an agent, or wait: new listings arrive every week." : "Pick a country to search its listings, or wait: new listings arrive every week."}</div>}
      <AgentDesk s={s} kind="office" place={cc !== "all" ? pl : undefined} />
    </>}
    {tab === "prices" && <div className="card pad0 scroll"><table className="table"><thead><tr><th>City</th><th className="r">Office rent €/m²/mo</th><th className="r">Buy €/m²</th><th className="r">Coworking desk</th><th className="r">Salaries vs Spain</th></tr></thead><tbody>
      {CITIES.map((c) => <tr key={c.id}><td>{flagOf(c.id)} {c.l}</td><td className="r num">{rentM2(s, c.id).toFixed(1)}</td><td className="r num">{fmt$(Math.round(c.price * (rentM2(s, c.id) / c.rent)))}</td><td className="r num">{fmt$(deskRent(s, c.id))}</td><td className="r num">{Math.round(c.pay * 100)}%</td></tr>)}
    </tbody></table><p className="dim tiny" style={{ padding: "8px 12px" }}>Typical B-grade office space, scaled through the years by each market's cycle (Spain's 2007 peak and crash, Berlin and Lisbon's later boom).</p></div>}
  </div>;
}

/** An office mortgage, with early payments from the business account (same rules as a home). */
function OfficeLoan({ s, o }: { s: GameState; o: Office }) {
  const L = o.loan!, [amt, setAmt] = useState("10000"), [mode, setMode] = useState<"pay" | "term">("term");
  const end = s.day + L.left * 30, part = Math.min(+amt || 0, L.bal);
  return <div className="gitem" style={{ display: "grid", gap: 6 }}>
    <div className="row between small"><b>Mortgage</b><span className="num">{fmt$(L.pay)}/month · {(L.rate * 100).toFixed(1)}%</span></div>
    <div className="bar"><i style={{ width: `${(1 - L.left / L.months) * 100}%`, background: "var(--good)" }} /></div>
    <div className="row between small"><span className="mute">{fmt$(L.bal)} still owed · {L.left} of {L.months} payments left</span><span>ends {shortDate(s, end)} {year(s, end)}</span></div>
    <div className="row" style={{ gap: 6 }}>
      <input type="number" min={0} step={1000} value={amt} onChange={(e) => setAmt(e.target.value)} aria-label="Amount to pay off" style={{ width: 110 }} />
      <div className="seg" role="group" aria-label="What to reduce"><button aria-pressed={mode === "pay"} onClick={() => setMode("pay")}>Lower payment</button><button aria-pressed={mode === "term"} onClick={() => setMode("term")}>Shorter term</button></div>
      <button className="btn sm" disabled={!(part > 0) || s.cash < part * 1.0025} onClick={() => dispatch({ t: "payOfficeLoan", office: o.id, amt: part, mode })}>Pay {fmtK(part)}</button>
      <button className="btn sm primary" disabled={s.cash < L.bal * 1.0025} onClick={() => dispatch({ t: "payOfficeLoan", office: o.id })}>Pay it all · {fmtK(L.bal * 1.0025)}</button></div>
    <span className="dim tiny">From the business account ({fmt$(s.cash)}). Early repayment fee 0.25%. Lower payment keeps the end date; shorter term keeps the payment and saves more interest.</span>
  </div>;
}

/** [M90] Rent out an office you own, whole. */
function LetOut({ s, o }: { s: GameState; o: Office }) {
  const mk = marketLetRent(s, o), [ask, setAsk] = useState(0), [open, setOpen] = useState(false), why = whyCantLet(s, o);
  if (o.sublet?.whole) return <div className="alert tip"><div><b>Let to {o.sublet.who}</b>{o.sublet.kind ? <span className="dim"> · {o.sublet.kind}</span> : null}<p>{o.sublet.since != null ? `Tenant since ${shortDate(s, o.sublet.since)} ${year(s, o.sublet.since)} · ` : ""}+{fmt$(o.sublet.rent)}/month until {shortDate(s, o.sublet.until)} {year(s, o.sublet.until)} (market today ≈ {fmt$(mk)}). You still pay the mortgage, property tax and upkeep.</p></div>
    <button className="btn sm ghost" title="Commercial leases can't be ended for free" onClick={() => dispatch({ t: "endSublet", id: o.id })}>End the lease early · {fmt$(o.sublet.rent * 3)}</button></div>;
  if (o.letting) return <div className="alert tip"><div><b>For rent at {fmt$(o.letting.ask)}/month</b><p>Listed {Math.round((s.day - o.letting.since) / 7)} weeks ago · market ≈ {fmt$(mk)} · typically {Math.round(letWaitWeeks(s, o, o.letting.ask))} weeks to find a tenant at this price. Offers arrive in the inbox.</p></div>
    <div className="row" style={{ gap: 4 }}><button className="btn sm" onClick={() => dispatch({ t: "listForRent", id: o.id, ask: Math.round(o.letting!.ask * 0.92 / 50) * 50 })}>Lower 8%</button><button className="btn sm ghost" onClick={() => dispatch({ t: "listForRent", id: o.id, ask: 0 })}>Take off the market</button></div></div>;
  const a = ask || mk, wk = letWaitWeeks(s, o, a), cost = officeMonthly(s, o), adv = suggestAsk(s, o, mk, (x) => letWaitWeeks(s, o, x));
  if (!open) return <div className="row small" style={{ gap: 8 }}><button className="btn sm" onClick={() => setOpen(true)}>Rent it out…</button><span className="dim tiny">{why || `Market rent ≈ ${fmt$(mk)}/month for ${o.m2} m² (${condOf(o.cond).l.toLowerCase()})`}</span></div>;
  return <div className="stack small" style={{ gap: 6, background: "var(--panel2)", borderRadius: 8, padding: 10 }}>
    <div className="row between"><b>Rent out {o.name}</b><button className="btn sm ghost" onClick={() => setOpen(false)}>Close</button></div>
    {why ? <span className="warn">{why}</span> : <>
      <div className="row" style={{ gap: 8 }}><span className="mute">Asking rent</span><input type="number" step={50} value={a} onChange={(e) => setAsk(+e.target.value)} style={{ width: 110 }} aria-label="Asking rent per month" />
        <span className="dim">market ≈ {fmt$(mk)} · {a > mk * 1.1 ? "above market" : a < mk * 0.92 ? "below market" : "at market"} · expect ≈ {wk < 2 ? "1–2" : Math.round(wk)} weeks</span></div>
      {adv && <div className="row" style={{ gap: 8 }}><span className="mute">{adv.who} suggests asking <b className="num">{fmt$(adv.ask)}</b>: the best rent over a 5-year lease once the wait is counted.</span>{a !== adv.ask && <button className="btn sm ghost" onClick={() => setAsk(adv.ask)}>Use it</button>}</div>}
      {!adv && <span className="dim tiny">An accountant would suggest the best asking rent.</span>}
      <div className="row between"><span className="mute">Your costs on it</span><span className="num">{fmt$(cost)}/month {o.own ? "(mortgage, tax, upkeep)" : "(your rent to the landlord)"}</span></div>
      <div className="row between"><span className="mute">Net once let</span><b className={"num " + (a - cost >= 0 ? "good" : "warn")}>{a - cost >= 0 ? "+" : "−"}{fmt$(Math.abs(a - cost))}/month</b></div>
      <div className="row"><button className="btn sm primary" onClick={() => { dispatch({ t: "listForRent", id: o.id, ask: a }); setOpen(false); }}>List it at {fmt$(a)}/month</button></div>
      <span className="dim tiny">Tenants sign 3–10 year leases. The higher you ask above market, the longer it sits empty (each 10% over roughly halves the chance per week). Ending a lease early costs three months' rent.</span></>}
  </div>;
}

/** Your offices as a list: click a row for the full card. */
function OfficeList({ s }: { s: GameState }) {
  const [open, setOpen] = useState("");
  const o = s.offices.find((x) => x.id === open);
  return <>
    <div className="card pad0 scroll"><table className="table">
      <thead><tr><th>Office</th><th>Type</th><th className="r" title="Hybrid people use half a desk, remote people none">Desks used</th><th className="r">People</th><th>Condition</th><th className="r">Per month</th><th>Status</th></tr></thead>
      <tbody>{s.offices.map((x) => { const cap = officeCap(s, x), used = desksUsed(s, x), ppl = occupants(s, x), net = officeMonthly(s, x) - (x.sublet?.rent ?? 0);
        const st = x.sublet?.whole ? <Pill k="good">Let to {x.sublet.who}</Pill> : x.letting ? <Pill k="info">For rent · {fmt$(x.letting.ask)}</Pill> : x.renoUntil && s.day < x.renoUntil ? <Pill k="warn">Renovating</Pill> : x.sublet ? <Pill>{x.sublet.desks} desks sublet to {x.sublet.who}</Pill> : used > cap ? <Pill k="bad">Over capacity</Pill> : null;
        return <tr key={x.id} style={{ cursor: "pointer" }} tabIndex={0} onClick={() => setOpen(x.id)} onKeyDown={(e) => e.key === "Enter" && setOpen(x.id)}>
          <td><b>{x.name}</b><div className="dim tiny"><Flag cc={cityById(x.city).cc} /> {cityById(x.city).l}{s.hq === x.id ? " · HQ" : ""}</div></td>
          <td className="small">{x.kind === "cowork" ? "Coworking" : x.own ? "Owned" : "Rented"}{x.loan ? " · mortgage" : ""}</td>
          <td className={"r num " + (used > cap ? "bad" : "")} title={`${ppl.filter((p) => (p.mode ?? "onsite") === "onsite").length} on-site × 1 + ${ppl.filter((p) => p.mode === "hybrid").length} hybrid × ½`}>{x.sublet?.whole ? <span className="dim">let</span> : `${+used.toFixed(1)}/${cap}`}</td>
          <td className="r"><div className="row" style={{ gap: 2, justifyContent: "flex-end", flexWrap: "nowrap" }}>{ppl.slice(0, 6).map((p) => <Av key={p.id} p={p} />)}{ppl.length > 6 && <span className="dim small">+{ppl.length - 6}</span>}{!ppl.length && <span className="dim">—</span>}</div></td>
          <td className="small">{x.kind === "cowork" ? <span className="dim">—</span> : <>{condOf(x.cond).l} <span className="dim">{Math.round(x.cond)}</span></>}</td>
          <td className={"r num " + (net < 0 ? "good" : "")}>{net < 0 ? "+" : ""}{fmt$(Math.abs(net))}</td>
          <td className="small">{st ?? <span className="dim">—</span>}</td>
        </tr>; })}</tbody></table><p className="dim tiny" style={{ padding: "6px 12px", margin: 0 }}>Desks used: on-site people take a desk, hybrid people half a desk (they share), remote people none. So 9 on-site and 1 hybrid show as 9.5.</p></div>
    {o && <CardModal title={o.name} close={() => setOpen("")}><Mine s={s} o={o} /></CardModal>}
  </>;
}

/** Move everyone at this office to another one in the same country. */
function MoveAll({ s, o }: { s: GameState; o: Office }) {
  const cc = cityById(o.city).cc, others = s.offices.filter((x) => x.id !== o.id && cityById(x.city).cc === cc && !x.sublet?.whole);
  const [to, setTo] = useState(""), [open, setOpen] = useState(false);
  const n = occupants(s, o).length;
  if (!others.length || !n) return null;
  if (!open) return <div className="row small" style={{ gap: 8 }}><button className="btn sm" onClick={() => { setOpen(true); setTo(others[0].id); }}>Move everyone to another office…</button><span className="dim tiny">{n} {n === 1 ? "person" : "people"} here · {others.length} other office{others.length > 1 ? "s" : ""} in {CNAME[cc] ?? cc}</span></div>;
  const pl = movePlan(s, o.id, to), mv = pl?.rows.filter((r) => r.kind === "move") ?? [], cost = mv.reduce((t, r) => t + r.cost, 0), raise = mv.reduce((t, r) => t + r.sal - r.p.salary, 0);
  return <div className="stack small" style={{ gap: 6, background: "var(--panel2)", borderRadius: 8, padding: 10 }}>
    <div className="row between"><b>Move everyone from {o.name}</b><button className="btn sm ghost" onClick={() => setOpen(false)}>Close</button></div>
    <div className="row" style={{ gap: 8 }}><span className="mute">To</span><select value={to} onChange={(e) => setTo(e.target.value)} aria-label="Target office" style={{ width: "auto" }}>{others.map((x) => <option key={x.id} value={x.id}>{x.name} · {cityById(x.city).l} · {Math.max(0, Math.floor(officeCap(s, x) - desksUsed(s, x)))} desks free</option>)}</select></div>
    {pl && <>
      <span>{pl.rows.filter((r) => r.kind === "desk").length} change desks{pl.b.city === o.city ? " (same city)" : ""}{mv.length ? ` · ${mv.length} must relocate to ${cityById(pl.b.city).l}: each gets an offer at their fair moving salary and may say no` : ""}{pl.rows.some((r) => r.kind === "founder") ? ` · you need a home in ${cityById(pl.b.city).l} to come too` : ""}.</span>
      {mv.length > 0 && <span className="mute">Relocation packages ≈ {fmt$(cost)} upfront{raise > 0 ? `, salaries +${fmt$(raise)}/month for those who accept` : ""}.</span>}
      {pl.need > pl.free + 1e-9 && <span className="warn">Needs {pl.need} desks, {Math.max(0, Math.floor(pl.free))} free: the rest stay.</span>}
      <div className="row"><button className="btn primary sm" onClick={() => { const m = dispatch({ t: "moveEveryone", from: o.id, to }); if (m) setOpen(false); }}>Move them</button></div>
    </>}
  </div>;
}
