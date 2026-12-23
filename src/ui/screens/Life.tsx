import { CV, JobsForYou } from "./Work";
import { AgentDesk } from "../agents";
import { CarPic, HomePic } from "../pics";
import { StatBars, scale } from "../statbars";
import { agencyById } from "../../engine/agents";
import { PlacePicker, inPlace, type Place } from "../place";
import { MarketViews, sortView, type MarketView } from "../marketview";
// [M120] Life: your money, the homes you own (like offices: buy, then live in, let or keep), the market, your car.
import { PropArchive, PropHistory, ValueBox } from "./PropHistory";
import { homeValue } from "../../engine/valuation";
import { useDeepTab } from "../kit";
import { useState, type ReactNode } from "react";
import { fmt$, fmtK, shortDate, year } from "../../engine";
import { HOMES } from "../../engine/data/life";
import { condLabel, homeCities, homeCity, listingLabel, cityPriceF, cityRentF } from "../../engine/homes";
import { Flag } from "../face";
import { CNAME } from "../../engine/data/people";
import { cityById, CITIES } from "../../engine/data/offices";
import { priceOf, lodgers, homeRent, keepTest, dailyLiving, netPay, utilities, nextPayday, TERMS, PREPAY_FEE, carCost, carValue, carsNow, homeEquity, housingCost, income, lifeMorale, mortgageFor, outgoings, rentOf } from "../../engine/life";
import { carById } from "../../engine/data/life";
import { isLet, label, letLoanFor, lets, propEquity, propMonth, type Property } from "../../engine/property";
import type { GameState } from "../../engine";
import { moneyStress } from "../../engine/people";
import { Chart, Pill, Tabs, type Props } from "../kit";
import { dispatch } from "../store";

const sg = (v: number) => (Math.round(Math.abs(v)) === 0 ? "" : v >= 0 ? "+" : "−") + fmt$(Math.abs(v)).replace("−", "");
// [M126] drawn from the home's type, size and condition
const Art = ({ type, small, cond, m2, seed }: { type: string; small?: boolean; cond?: number; m2?: number; seed?: string }) => <HomePic type={type} cond={cond} m2={m2} seed={seed} size={small ? 48 : 60} />;
const title = (t: string) => t.replace(/^./, (c) => c.toUpperCase());
const place = (c?: string) => { const x = cityById(c ?? "bcn"); return <><Flag cc={x.cc} /> {x.l}</>; };

export function Life({ s }: Props) {
  const [raw, setTab] = useDeepTab<"overview" | "account" | "homes" | "car" | "jobs" | "cv" | "home" | "prop">("life", "overview");
  const tab = raw === "home" || raw === "prop" ? "homes" : raw; // old links
  const worth = s.savings + homeEquity(s) + carValue(s) + propEquity(s);
  const mine = lets(s);
  return <>
    <div className="head slim"><div><div className="eyebrow">Your private life · morale {lifeMorale(s) >= 0 ? "+" : ""}{lifeMorale(s)}</div><h1>Personal</h1></div>
      <span className="eyebrow">Net worth {fmtK(worth)}</span></div>
    <Tabs tabs={[["overview", "Overview"], ["account", "Bank account"], ["homes", `Homes${mine.length ? ` (${mine.length + (s.home.own ? 1 : 0)})` : ""}`], ["car", "Car"], ["jobs", `Jobs for you (${s.jobBoard.length})`], ["cv", "My CV"]]} cur={tab} set={setTab} />
    <div className="stack" style={{ maxWidth: 1120, gap: 14 }}>
      {tab === "overview" && <Overview s={s} go={setTab} />}
      {tab === "account" && <Account s={s} />}
      {tab === "homes" && <Homes s={s} />}
      {tab === "car" && <Car s={s} />}
      {tab === "jobs" && <JobsForYou s={s} />}
      {tab === "cv" && <CV s={s} />}
    </div>
  </>;
}

/* ---------------- overview ---------------- */
function Overview({ s, go }: { s: GameState; go: (t: "account" | "homes" | "car") => void }) {
  const debts = (s.home.loan?.bal ?? 0) + lets(s).reduce((a, p) => a + (p.loan?.bal ?? 0), 0);
  const parts: [string, number, string][] = [["Bank account", Math.max(0, s.savings), "var(--violet)"], ["Your home", Math.max(0, homeEquity(s)), "var(--good)"], ["Properties", Math.max(0, propEquity(s)), "var(--cyan)"], ["Car", carValue(s), "var(--acc)"]];
  const tot = Math.max(1, parts.reduce((a, x) => a + x[1], 0)), worth = s.savings + homeEquity(s) + carValue(s) + propEquity(s);
  const rents = lets(s).reduce((a, p) => a + propMonth(s, p).net, 0), net = income(s) - outgoings(s) + rents;
  const cur = HOMES.find((h) => h.id === s.home.id)!, car = s.car && carById(s.car.id), mine = lets(s);
  const letN = mine.filter((p) => p.tenant).length;
  return <>
    <section className="lfhero">
      <div className="stack" style={{ gap: 6, flex: 1.4 }}>
        <span className="eyebrow">Net worth</span>
        <b className="lfbig" style={{ color: worth < 0 ? "var(--bad)" : undefined }}>{fmt$(worth)}</b>
        <div className="lfstack">{parts.filter((x) => x[1] > 0).map(([l, v, c]) => <i key={l} style={{ width: `${(v / tot) * 100}%`, background: c }} title={`${l}: ${fmt$(v)}`} />)}</div>
        <div className="row small" style={{ gap: 14, flexWrap: "wrap" }}>{parts.map(([l, v, c]) => <span key={l}><i className="ahsw" style={{ background: c, marginLeft: 0 }} /> {l} <b className="num">{fmtK(v)}</b></span>)}
          {debts > 0 && <span className="mute">mortgages owed <b className="num">{fmtK(debts)}</b> (already taken off)</span>}</div>
      </div>
      <div className="lfflow">
        <span className="eyebrow">Every month</span>
        <div className="row between small"><span className="mute">Income</span><b className="num good">+{fmt$(income(s))}</b></div>
        <div className="row between small"><span className="mute">Living, home, car</span><b className="num">−{fmt$(outgoings(s))}</b></div>
        {mine.length > 0 && <div className="row between small"><span className="mute">Properties (after costs)</span><b className={"num " + (rents >= 0 ? "good" : "bad")}>{sg(rents)}</b></div>}
        <div className="row between" style={{ borderTop: "1px solid var(--line)", paddingTop: 6 }}><b>Net</b><b className={"num " + (net >= 0 ? "good" : "bad")}>{sg(net)}</b></div>
        {moneyStress(s) ? <Pill k="bad">Money worries: output −10%</Pill> : net < 0 ? <Pill k="warn">Living off savings</Pill> : <Pill k="good">Saving</Pill>}
      </div>
    </section>
    <div className="grid g3">
      <button type="button" className="lftile" onClick={() => go("homes")}><Art type={s.home.id} cond={s.home.cond} m2={s.home.m2} seed={(s.home.area ?? "") + s.home.id} />
        <div className="stack" style={{ gap: 2 }}><span className="eyebrow">Where you live</span><b>{s.home.area ? title(listingLabel({ type: s.home.id, area: s.home.area, m2: s.home.m2 })) : cur.l}</b>
          <span className="small mute">{place(homeCity(s))} · {s.home.own ? (s.home.loan ? `owned, ${fmtK(s.home.loan.bal)} mortgage left` : "owned outright") : cur.parents ? "free, with conditions" : `rented, ${fmt$(homeRent(s))}/mo`}</span>
          <span className="small">morale {lifeMorale(s) >= 0 ? "+" : ""}{lifeMorale(s)} (home and car)</span></div></button>
      <button type="button" className="lftile" onClick={() => go("homes")}><div className="lfart" style={{ background: "linear-gradient(135deg, #2f6f80, #2f6f8055)" }}><span>🔑</span></div>
        <div className="stack" style={{ gap: 2 }}><span className="eyebrow">Your properties</span><b>{mine.length ? `${mine.length} home${mine.length === 1 ? "" : "s"} · ${fmtK(propEquity(s))} equity` : "None yet"}</b>
          <span className="small mute">{mine.length ? `${letN} let · ${mine.filter((p) => !p.tenant && isLet(p)).length} looking for a tenant · ${mine.filter((p) => !isLet(p) && !p.tenant).length} empty` : "Buy a home on the market, then let it or move in."}</span>
          {mine.length > 0 && <span className={"small " + (rents >= 0 ? "good" : "bad")}>{sg(rents)}/month after costs, mortgages and tax</span>}</div></button>
      <button type="button" className="lftile" onClick={() => go("car")}><div className="lfart" style={{ background: "linear-gradient(135deg, #7a3f3f, #7a3f3f55)" }}><span>{car ? (car.ev ? "🔋" : "🚗") : "🚇"}</span></div>
        <div className="stack" style={{ gap: 2 }}><span className="eyebrow">Getting around</span><b>{car ? `${car.brand} ${car.name}` : "Metro pass"}</b>
          <span className="small mute">{car ? `worth ${fmt$(carValue(s))} · ${fmt$(carCost(s))}/mo to run` : `${fmt$(carCost(s))}/mo`}</span>
          {car && <span className="small">morale +{car.mor}</span>}</div></button>
    </div>
    <section className="card stack"><div className="cardh"><h3>Your account</h3><button className="btn sm ghost" onClick={() => go("account")}>Details ›</button></div>
      <Chart h={120} series={[{ v: s.hist.savings.length ? s.hist.savings : [s.savings], c: "var(--violet)", name: "Your account", area: true }]} fmt={(v) => fmtK(v)} /></section>
  </>;
}

/* ---------------- bank account ---------------- */
function Account({ s }: { s: GameState }) {
  const me = s.people.find((p) => p.founder)!;
  const [pay, setPay] = useState(String(me.salary)), [move, setMove] = useState("500");
  const pd = nextPayday(s), e = s.employment, net = income(s) - outgoings(s);
  const cur = HOMES.find((h) => h.id === s.home.id)!, car = s.car && carById(s.car.id);
  return <section className="card stack">
    <div className="cardh"><h3>Your personal account</h3>{moneyStress(s) ? <Pill k="bad">Money worries</Pill> : net < 0 ? <Pill k="warn">Spending savings</Pill> : <Pill k="good">Saving</Pill>}</div>
    <div className="cashbig" style={{ color: s.savings < 0 ? "var(--bad)" : undefined }}>{fmt$(s.savings)}</div>
    <Chart h={130} series={[{ v: s.hist.savings.length ? s.hist.savings : [s.savings], c: "var(--violet)", name: "Your account", area: true }]} fmt={(v) => fmtK(v)} />
    {e && <div className="gitem" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, borderColor: "var(--info)" }}>
      <div><b>Next payslip · {pd.label}</b><div className="mute small">{e.client} pays {fmt$(e.salary * 12)} gross a year: {fmt$(netPay(e.salary))} a month after social security and tax, on the 1st, for the month before{e.since > s.day - 31 ? " (your first one is pro rata)" : ""}.</div></div>
      <div style={{ textAlign: "right" }}><b className="num">{fmt$(e.accrued ?? 0)}</b><div className="mute small">earned so far · in {pd.days} day{pd.days === 1 ? "" : "s"}</div></div></div>}
    {!s.company && s.receivables.filter((i) => !i.bad).length > 0 && <div className="gitem stack" style={{ gap: 3 }}>
      <div className="row between"><b>Clients owe you</b><b className="num">{fmt$(s.receivables.filter((i) => !i.bad).reduce((x, i) => x + i.amt, 0))}</b></div>
      {s.receivables.filter((i) => !i.bad).slice(0, 4).map((i, k) => <div key={k} className="row between small"><span className="mute">{i.client}</span><span className="num">{fmt$(i.amt)} · {i.due > s.day ? `due ${shortDate(s, i.due)}` : <span className="warn">{s.day - i.due} days late</span>}</span></div>)}
      <div className="dim tiny">Paid into this account when they pay.</div></div>}
    <div className="stack" style={{ gap: 4 }}>
      {([[s.company ? "Pay from your business" : "", s.company ? me.salary : 0], [s.employment ? `Salary from ${s.employment.client} (net; ${fmt$(s.employment.salary * 12)} gross a year)` : "Salary", s.employment ? netPay(s.employment.salary) : 0], [cur.parents ? "Chipping in at home, phone, going out" : "Food, phone, clothes, going out", -dailyLiving(s)], ["Electricity, water, gas" + (cur.share ? " (your share)" : ""), -utilities(s)], [s.home.own ? (s.home.loan ? "Mortgage, property tax and upkeep" : "Property tax and upkeep (you own it: no rent)") + (lodgers(s) ? `, less ${fmt$(lodgers(s))} from lodgers` : "") : cur.parents ? "Rent (none)" : "Rent", -housingCost(s)], [car ? "Car running costs" : "Metro pass", -carCost(s)]] as [string, number][]).filter((x) => x[1] || x[0] === "Rent (none)").map(([l, v]) =>
        <div key={l} className="row between small"><span className="mute">{l}</span><span className="num">{sg(v)}</span></div>)}
      {lets(s).map((p) => { const m = propMonth(s, p); return <div key={p.id} className="row between small"><span className="mute">{title(label(p))}{p.tenant ? " (let)" : isLet(p) ? " (looking for a tenant)" : " (empty)"}</span><span className="num">{sg(m.net)}</span></div>; })}
      <div className="row between" style={{ borderTop: "1px solid var(--line)", paddingTop: 6 }}><b>Every month</b><b className={"num " + (net >= 0 ? "good" : "bad")}>{sg(net + lets(s).reduce((a, p) => a + propMonth(s, p).net, 0))}</b></div>
    </div>
    {s.company && <><div className="row"><label className="field" style={{ flex: 1 }}><span className="lbl">Pay yourself from the business (€/month)</span><input type="number" min={0} step={50} value={pay} onChange={(x) => setPay(x.target.value)} /></label>
      <button className="btn" style={{ alignSelf: "flex-end" }} onClick={() => dispatch({ t: "mySalary", v: +pay || 0 })}>Set</button></div>
      <div className="row"><label className="field" style={{ flex: 1 }}><span className="lbl">Move money · {s.company.name} has {fmt$(s.cash)}</span><input type="number" min={0} step={100} value={move} onChange={(x) => setMove(x.target.value)} /></label>
        <button className="btn" style={{ alignSelf: "flex-end" }} disabled={s.savings < 1 || !(+move > 0)} onClick={() => dispatch({ t: "invest", amt: Math.min(+move, Math.floor(s.savings)) })}>To the company →</button></div></>}
    {s.ptx.length > 0 && <div className="stack" style={{ gap: 3 }}><div className="eyebrow">Recent movements</div>
      {s.ptx.slice(-8).reverse().map((t, i) => <div key={i} className="row between small"><span className="mute">{shortDate(s, t.day)} · {t.note}</span><span className={"num " + (t.amt >= 0 ? "good" : "")}>{sg(t.amt)}</span></div>)}
      <div className="dim tiny">Plus living costs, every day.</div></div>}
    <p className="mute small">{s.company ? "Your pay is a business cost." : "No business yet, so no business account: clients and employers pay you here, and work costs (equipment, hosting) come out of here too."} Too little and you burn savings, then worry about money (output and learning −10%). Comfort at home and a car you like lift your morale.</p>
  </section>;
}

/* ---------------- homes: your portfolio + the market ---------------- */
function Homes({ s }: { s: GameState }) {
  const mine = lets(s);
  return <>
    <div className="row between"><h2 style={{ margin: 0 }}>Your homes</h2><span className="small mute">{s.home.own || mine.length ? `equity ${fmt$(homeEquity(s) + propEquity(s))}` : "You don't own a home yet"}</span></div>
    <div className="lfgrid"><MyHome s={s} />{mine.map((p) => <PropCard key={p.id} s={s} p={p} />)}</div>
    <Market s={s} />
    <AgentDesk s={s} kind="home" />
    <PropArchive s={s} kinds={["home", "rental"]} />
  </>;
}
function Equity({ value, owed, paid }: { value: number; owed: number; paid?: number }) {
  const eq = Math.max(0, value - owed);
  return <div className="stack" style={{ gap: 3 }}>
    <div className="lfeq"><i style={{ width: `${(eq / Math.max(1, value)) * 100}%` }} /></div>
    <div className="row between tiny"><span><b className="num good">{fmtK(eq)}</b> <span className="mute">yours</span>{owed > 0 && <> · <b className="num">{fmtK(owed)}</b> <span className="mute">owed</span></>}</span>
      <span className="mute">worth <b className="num" style={{ color: "var(--ink)" }}>{fmt$(value)}</b>{paid ? <> · {value >= paid ? <span className="good">+{fmtK(value - paid)}</span> : <span className="bad">−{fmtK(paid - value)}</span>} since you bought</> : null}</span></div></div>;
}
function MyHome({ s }: { s: GameState }) {
  const [more, setMore] = useState(false);
  const [amort, setAmort] = useState("5000"), [amode, setAmode] = useState<"pay" | "term">("term");
  const cur = HOMES.find((h) => h.id === s.home.id)!, L = s.home.loan;
  const buyNow = !s.home.own && cur.buy ? mortgageFor(s, s.home.id, 30, 0.2, s.home.f ?? 1) : null;
  return <article className="lfcard you">
    <div className="row" style={{ gap: 12, alignItems: "flex-start" }}><Art type={s.home.id} cond={s.home.cond} m2={s.home.m2} seed={(s.home.area ?? "") + s.home.id} />
      <div className="stack" style={{ gap: 2, flex: 1 }}><div className="row between"><Pill k="acc">You live here</Pill><Pill k={lifeMorale(s) >= 0 ? "good" : "warn"}>morale {lifeMorale(s) >= 0 ? "+" : ""}{lifeMorale(s)}</Pill></div>
        <b>{s.home.area ? title(listingLabel({ type: s.home.id, area: s.home.area, m2: s.home.m2 })) : cur.l}</b>
        <span className="small mute">{place(homeCity(s))}, {CNAME[cityById(homeCity(s)).cc] ?? ""}{s.home.cond != null ? ` · ${condLabel(s.home.cond)}` : ""} · since {shortDate(s, s.home.since)} {year(s, s.home.since)}</span></div></div>
    {s.home.own ? <Equity value={s.home.value} owed={L?.bal ?? 0} /> : <div className="row between small"><span className="mute">{cur.parents ? "Free, with conditions" : "Rent"}</span><b className="num">{cur.parents ? "—" : `${fmt$(homeRent(s))}/mo`}</b></div>}
    <div className="row between small"><span className="mute">Costs you each month</span><b className="num">{fmt$(housingCost(s))}</b></div>
    {L && <div className="lfbox stack" style={{ gap: 5 }}>
      <div className="row between small"><b>Mortgage</b><span className="num">{fmt$(L.pay)}/mo · {(L.rate * 100).toFixed(1)}% · {L.left} payments left</span></div>
      <div className="bar"><i style={{ width: `${(1 - L.left / L.months) * 100}%`, background: "var(--good)" }} /></div>
      <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
        <label className="field" style={{ width: 120 }}><span className="lbl">Pay off (€)</span><input type="number" min={0} step={1000} value={amort} onChange={(x) => setAmort(x.target.value)} /></label>
        <div className="seg" role="group" aria-label="What to reduce" style={{ alignSelf: "flex-end" }}><button aria-pressed={amode === "pay"} onClick={() => setAmode("pay")}>Lower payment</button><button aria-pressed={amode === "term"} onClick={() => setAmode("term")}>Shorter term</button></div>
        <button className="btn sm" style={{ alignSelf: "flex-end" }} disabled={!(+amort > 0) || s.savings < Math.min(+amort, L.bal) * (1 + PREPAY_FEE)} onClick={() => dispatch({ t: "payMortgage", amt: Math.min(+amort, L.bal), mode: amode })}>Pay {fmtK(Math.min(+amort || 0, L.bal))}</button>
        <button className="btn sm primary" style={{ alignSelf: "flex-end" }} disabled={s.savings < L.bal * (1 + PREPAY_FEE)} onClick={() => dispatch({ t: "payMortgage" })}>All of it · {fmtK(L.bal * (1 + PREPAY_FEE))}</button></div>
      <span className="dim tiny">Early repayment fee {(PREPAY_FEE * 100).toFixed(2)}% (Ley 5/2019). Lower payment keeps the end date; shorter term keeps the payment and saves more interest.</span></div>}
    <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
      {buyNow && <button className="btn sm" disabled={!buyNow.ok || s.savings < buyNow.upfront} title={buyNow.why || `20% down + ≈10% taxes and notary; ${fmt$(buyNow.pay)}/mo over 30 years`} onClick={() => dispatch({ t: "moveHome", id: s.home.id, buy: true, years: 30, down: 0.2 })}>Buy this place · {fmtK(buyNow.upfront)} upfront</button>}
      {!cur.parents && !s.home.own && <button className="btn sm ghost" onClick={() => dispatch({ t: "moveHome", id: "parents", buy: false })}>Move back to your parents'</button>}
      {s.home.own && <span className="tiny mute">To let it, move somewhere else (rent or buy below): you'll choose to keep it and let it, or sell.</span>}
      {s.home.own && <button className="btn sm ghost" style={{ marginLeft: "auto" }} onClick={() => setMore(!more)}>{more ? "Less" : "Value and history"}</button>}</div>
    {more && <><ValueBox val={homeValue(s, { ...s.home, type: s.home.id })} /><PropHistory s={s} id={`h:${s.home.id}:${s.home.since}`} /></>}
  </article>;
}
function PropCard({ s, p }: { s: GameState; p: Property }) {
  const [armed, setArmed] = useState(""), [more, setMore] = useState(false);
  const m = propMonth(s, p), t = p.tenant, letOn = isLet(p);
  const status: [string, string] = t?.arrears ? ["bad", `Tenant not paying · ${t.arrears} months to eviction`] : t?.out != null ? ["warn", `Tenant leaves ${shortDate(s, t.out)}`] : t ? ["good", `Let · ${fmt$(t.rent)}/mo`] : letOn ? ["info", `Looking for a tenant · ${s.day - p.vacantSince} days`] : ["", "Empty"];
  const sale = Math.round(p.value * 0.97 - (p.loan?.bal ?? 0)), mkt = Math.round((rentOf(s, p.type) * (p.fr ?? 1)) / 5) * 5;
  return <article className="lfcard">
    <div className="row" style={{ gap: 12, alignItems: "flex-start" }}><Art type={p.type} cond={p.cond} m2={p.m2} seed={p.id} />
      <div className="stack" style={{ gap: 2, flex: 1 }}><div className="row between"><Pill k={status[0]}>{status[1]}</Pill>{p.noRenew && t && <Pill k="warn">not renewing</Pill>}</div>
        <b>{title(label(p))}</b><span className="small mute">{place(p.city)} · bought {shortDate(s, p.since)} {year(s, p.since)} for {fmtK(p.paid)}</span></div></div>
    <Equity value={p.value} owed={p.loan?.bal ?? 0} paid={p.paid} />
    <div className="lfbox stack" style={{ gap: 3 }}>
      <div className="row between small"><span className="mute">{t ? "Rent" : `Rent if let (market)`}</span><span className="num">{t ? fmt$(m.rent) : `≈ ${fmt$(mkt)}`}</span></div>
      <div className="row between small"><span className="mute">Community, IBI, upkeep</span><span className="num">−{fmt$(m.costs)}</span></div>
      {m.pay > 0 && <div className="row between small"><span className="mute">Mortgage ({p.loan!.left} payments left)</span><span className="num">−{fmt$(m.pay)}</span></div>}
      {m.tax > 0 && <div className="row between small"><span className="mute">Tax on the rent</span><span className="num">−{fmt$(m.tax)}</span></div>}
      <div className="row between small" style={{ borderTop: "1px solid var(--line)", paddingTop: 3 }}><b>Each month</b><b className={"num " + (m.net >= 0 ? "good" : "bad")}>{sg(m.net) || "€0"}</b></div>
      {t && <span className="tiny mute">Lease until {shortDate(s, t.until)} {year(s, t.until)} · tenant since {shortDate(s, t.since)}</span>}</div>
    <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
      {(!letOn || p.noRenew) && <button className="btn sm primary" onClick={() => dispatch({ t: "letProp", id: p.id })} title={`Market rent ≈ ${fmt$(mkt)}/mo, ${((mkt * 12) / p.value * 100).toFixed(1)}% gross yield`}>{p.noRenew ? "Renew the lease after all" : "Let it"}</button>}
      {letOn && !p.noRenew && <button className="btn sm" onClick={() => dispatch({ t: "stopLetting", id: p.id })} title={t ? "The tenant stays until the lease ends (Spanish law); it isn't renewed" : "Take it off the rental market"}>Stop letting</button>}
      <button className="btn sm" disabled={!!t} title={t ? "There's a tenant: stop letting and move in once they've left" : "Move in: your current home joins your properties (or your lease ends)"} onClick={() => dispatch({ t: "moveIntoProp", id: p.id })}>Move in</button>
      {p.loan && <button className="btn sm ghost" disabled={s.savings < p.loan.bal * 1.0025} onClick={() => dispatch({ t: "payPropLoan", id: p.id })}>Pay off · {fmtK(p.loan.bal * 1.0025)}</button>}
      <button className={"btn sm" + (armed ? " primary" : " ghost")} onClick={() => { if (armed) { dispatch({ t: "sellLet", id: p.id }); setArmed(""); } else setArmed("y"); }}>{armed ? `Confirm: sell · ≈ ${fmtK(sale)} to you` : "Sell"}</button>
      <button className="btn sm ghost" style={{ marginLeft: "auto" }} onClick={() => setMore(!more)}>{more ? "Less" : "Value and history"}</button></div>
    {more && <><ValueBox val={homeValue(s, p, p.tenant)} paid={p.paid || undefined} /><PropHistory s={s} id={"p:" + p.id} /></>}
  </article>;
}

/** The market: homes to rent and for sale, in your city and your office cities. Financing only shows when buying. */
function Market({ s }: { s: GameState }) {
  const [mode, setMode] = useState<"sale" | "rent">("sale"), [pl, setPl] = useState<Place>({}), [mv, setMv] = useState<MarketView>("all");
  const [years, setYears] = useState(30), [down, setDown] = useState(20);
  const [ask, setAsk] = useState<{ lid: string; buy: boolean } | null>(null);
  const own = s.home.own, curName = (HOMES.find((x) => x.id === s.home.id)?.l.split(",")[0] ?? "home").toLowerCase();
  const saleNet = own ? Math.max(0, Math.round(s.home.value * 0.97 - (s.home.loan?.bal ?? 0))) : 0, letRent = own ? Math.round((rentOf(s, s.home.id) * (s.home.fr ?? 1)) / 5) * 5 : 0;
  const mk = s.homeMarket ?? [], cities = homeCities(s);
  const rentOfL = (l: (typeof mk)[number]) => Math.round((rentOf(s, l.type) * l.fr) / 5) * 5;
  const all0 = mk.filter((l) => (mode === "sale") === l.sale && inPlace(pl, l.city)).map((l) => ({ l, m: l.sale ? mortgageFor(s, l.type, years, down / 100, l.f) : null, inv: l.sale ? letLoanFor(s, l.type, Math.min(30, years), Math.max(0.3, down / 100), l.f, l.fr) : null, rent: rentOfL(l) }))
;
  const all = sortView(all0, mv, { hot: (x) => x.l.hot ?? 0, value: (x) => (x.m?.price ?? x.rent) / Math.max(1, x.l.m2 * (x.l.sale ? cityPriceF(x.l.city) : cityRentF(x.l.city))), yld: (x) => x.inv?.gross ?? 0, price: (x) => x.m?.price ?? x.rent, size: (x) => x.l.m2 ?? 0, since: (x) => x.l.since ?? 0, ends: (x) => x.l.expires });
  const hotN = all0.filter((x) => x.l.hot).length;
  const pick = (p: Place) => { setPl(p); const c = p.city ?? (p.cc ? CITIES.find((x) => x.cc === p.cc)?.id : undefined); if (c && !cities.includes(c)) dispatch({ t: "lookHomes", city: c }); };
  const count = (p: Place) => mk.filter((l) => (mode === "sale") === l.sale && inPlace(p, l.city)).length;
  return <section className="card stack">
    <div className="row between" style={{ flexWrap: "wrap", gap: 8 }}><h3 style={{ margin: 0 }}>The market</h3>
      <div className="row" style={{ gap: 8 }}><div className="seg" role="group" aria-label="Buy or rent"><button aria-pressed={mode === "sale"} onClick={() => setMode("sale")}>For sale ({mk.filter((l) => l.sale).length})</button><button aria-pressed={mode === "rent"} onClick={() => setMode("rent")}>To rent ({mk.filter((l) => !l.sale).length})</button></div>
        <PlacePicker value={pl} onChange={pick} count={count} /></div></div>
    <div className="row between" style={{ gap: 8, flexWrap: "wrap" }}><MarketViews cur={mv} set={setMv} hot={hotN} only={mode === "sale" ? undefined : ["all", "hot", "value", "cheap", "big", "new", "ends"]} />
      <span className="tiny dim">Your markets: {cities.map((c) => cityById(c).l).join(", ")}. Pick any city in the world to see its homes.</span></div>
    {mode === "sale" && <div className="lfbox row" style={{ gap: 18, flexWrap: "wrap" }}>
      <label className="row small" style={{ gap: 8 }}><span className="mute">Down payment</span><input type="range" min={20} max={100} step={5} value={down} onChange={(e) => setDown(+e.target.value)} style={{ width: 160 }} aria-label="Down payment percent" /><b className="num">{down}%</b></label>
      <div className="row small" style={{ gap: 8, ...(down >= 100 ? { opacity: 0.4, pointerEvents: "none" } : {}) }}><span className="mute">Term</span><div className="seg" role="group" aria-label="Mortgage term">{TERMS.map((y) => <button key={y} aria-pressed={years === y} onClick={() => setYears(y)}>{y}y</button>)}</div></div>
      <span className="tiny mute" style={{ flexBasis: "100%" }}>To live in, banks lend up to 80%; as an investment (to let or keep), up to 70% at +0.3%, so at least 30% down. Plus ≈10% taxes and notary. All your mortgages must stay under 35% of income (70% of rents counted).</span></div>}
    {!all.length && <p className="mute small">Nothing right now. New listings come every week.</p>}
    <div className="lfgrid lfmarket">{all.map(({ l, m, inv, rent }) => { const h = HOMES.find((x) => x.id === l.type)!, off = s.offices.find((o) => o.city === l.city), mor = h.mor + Math.round((l.cond - 60) / 20);
      const short = m ? s.savings + saleNet < m.upfront : false;
      return <article key={l.id} className="lfcard">
        <div className="row" style={{ gap: 12, alignItems: "flex-start" }}><Art type={l.type} small cond={l.cond} m2={l.m2} seed={l.id} />
          <div className="stack" style={{ gap: 2, flex: 1 }}><b>{title(listingLabel(l))}{l.via ? <> <Pill k="info">via {agencyById(l.via)?.name}</Pill></> : null}{l.hot ? <> <Pill k="warn">🔥 {Math.round(l.hot * 100)}% under market · {Math.max(1, l.expires - s.day)}d left</Pill></> : null}</b>
            <span className="small mute">{place(l.city)} · <Pill k={l.cond >= 75 ? "good" : l.cond < 50 ? "warn" : ""}>{condLabel(l.cond)}</Pill> · morale {mor >= 0 ? "+" : ""}{mor} if you live there</span>
            {s.offices.length > 0 && <span className={"tiny " + (off ? "good" : "warn")}>{off ? `${off.name} is here: on-site or hybrid` : "No office of yours here: you'd work remote"}</span>}</div></div>
        {(() => { const base = l.sale ? priceOf(s, l.type) * (l.m2 / (h.m2 || 1)) * cityPriceF(l.city) : rentOf(s, l.type) * (l.m2 / (h.m2 || 1)) * cityRentF(l.city), cur = l.sale ? (m?.price ?? 0) : rent, r = cur / Math.max(1, base);
          return <StatBars compact stats={[
            { l: l.sale ? "Price" : "Rent", v: scale(r, 0.6, 1.6), txt: `${r < 1 ? "−" : "+"}${Math.abs(Math.round((r - 1) * 100))}% vs city`, good: false, tip: "Against the city average for this size (neighbourhood and condition explain the rest)" },
            { l: "Morale", v: scale(mor, -4, 8), txt: `${mor >= 0 ? "+" : ""}${mor}`, good: true, tip: "What living there does to your morale" },
            { l: "Condition", v: l.cond / 100, txt: condLabel(l.cond), good: true },
            { l: "Size", v: scale(l.m2, 30, 200), txt: `${l.m2} m²`, good: true },
          ]} />; })()}
        {m && inv ? <div className="lfbox stack" style={{ gap: 3 }}>
          <div className="row between"><b className="num" style={{ fontSize: 18 }}>{fmt$(m.price)}</b><span className="tiny mute">{l.m2 ? `${fmt$(Math.round(m.price / l.m2))}/m²` : ""}</span></div>
          <div className="row between small"><span className="mute">To live in: {m.loan ? `${fmt$(m.pay)}/mo × ${years}y at ${(m.rate * 100).toFixed(1)}%` : "in cash"}</span><span className="num">{fmtK(m.upfront)} upfront</span></div>
          <div className="row between small"><span className="mute">As an investment: {inv.loan ? `${fmt$(inv.pay)}/mo at ${(inv.rate * 100).toFixed(1)}%` : "in cash"}</span><span className="num">{fmtK(inv.upfront)} upfront</span></div>
          <div className="row between small"><span className="mute">If let: ≈ {fmt$(inv.rent)}/mo · {(inv.gross * 100).toFixed(1)}% gross yield</span><span className={"num " + (inv.cash >= 0 ? "good" : "bad")} title="Rent − costs − mortgage, before tax">{sg(inv.cash)}/mo</span></div></div>
          : <div className="lfbox row between"><span>Rent <b className="num">{fmt$(rent)}</b>/mo</span><span className="tiny mute">agency fee one month · listed until {shortDate(s, l.expires)}</span></div>}
        <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
          {!l.sale ? <button className="btn sm primary" onClick={() => (own ? setAsk({ lid: l.id, buy: false }) : dispatch({ t: "moveHome", id: l.type, buy: false, lid: l.id }))}>Rent it and move in</button>
            : m && inv && <>
              <button className="btn sm primary" disabled={!m.ok || short} title={m.why || (short ? `${fmtK(m.upfront - s.savings - saleNet)} short` : undefined)} onClick={() => (own ? setAsk({ lid: l.id, buy: true }) : dispatch({ t: "moveHome", id: l.type, buy: true, years, down: down / 100, lid: l.id }))}>Buy and move in</button>
              <button className="btn sm" disabled={!inv.ok || s.savings < inv.upfront} title={inv.why || (s.savings < inv.upfront ? `You need ${fmt$(inv.upfront)}` : "It joins your homes, empty: let it, move in later, or keep it")} onClick={() => dispatch({ t: "buyToLet", type: l.type, years: Math.min(30, years), down: Math.max(0.3, down / 100), lid: l.id, use: "empty" })}>Buy as an investment</button>
              {!m.ok && <span className="tiny warn">Income too low for the bank</span>}</>}</div>
        {ask?.lid === l.id && (() => {
          const mm = ask.buy ? mortgageFor(s, l.type, years, down / 100, l.f) : null, k = mm ? keepTest(s, mm.pay) : { ok: true, why: "" };
          const cost = mm ? mm.upfront : rent + Math.round(400 * Math.pow(1.025, year(s) - 1998));
          const keepOk = k.ok && s.savings >= cost, sellOk = s.savings + saleNet >= cost;
          const go = (keep: boolean) => { dispatch({ t: "moveHome", id: l.type, buy: ask.buy, years, down: down / 100, keep, lid: l.id }); setAsk(null); };
          return <div className="alert tip"><div /><div><b>And your {curName}?</b><p>You own it{s.home.loan ? `, with ${fmtK(s.home.loan.bal)} left on the mortgage` : ""}.</p>
            <div className="row" style={{ gap: 6, marginTop: 6, flexWrap: "wrap" }}>
              <button className="btn sm primary" disabled={!keepOk} title={!k.ok ? k.why : undefined} onClick={() => go(true)}>Keep it and let it · ≈{fmt$(letRent)}/mo</button>
              <button className="btn sm" disabled={!sellOk} onClick={() => go(false)}>Sell it · {fmtK(saleNet)}</button>
              <button className="btn sm ghost" onClick={() => setAsk(null)}>Cancel</button></div>
            {!keepOk && <p className="tiny warn">{!k.ok ? k.why : `To keep it you need ${fmt$(cost)} in your account (you have ${fmt$(s.savings)}).`}</p>}</div></div>;
        })()}
      </article>; })}</div>
    <p className="dim tiny">New listings every week, in your city and where you have offices. Price = market price per m² × size × neighbourhood × condition × city, following the real market since 1998 (the 2007 bubble, the crash, the recovery). Tenants arrive within weeks, stay about 3 years; ≈2% a year stop paying for months. Rent is taxed after the housing reduction (50% from 2003, 60% from 2007). Selling costs ≈3%, plus 19% tax on the gain.</p>
  </section>;
}

/* ---------------- car ---------------- */
function Car({ s }: { s: GameState }) {
  const car = s.car && carById(s.car.id);
  const Stat = ({ l, v }: { l: string; v: ReactNode }) => <div className="stack" style={{ gap: 0 }}><span className="tiny mute">{l}</span><b className="num">{v}</b></div>;
  return <>
    <section className="lfhero">
      {car ? <CarPic c={car} size={96} /> : <div className="lfart" style={{ width: 96, height: 96, background: "linear-gradient(135deg, #7a3f3f, #7a3f3f55)" }}><span style={{ fontSize: 48 }}>🚇</span></div>}
      <div className="stack" style={{ gap: 6, flex: 1 }}><span className="eyebrow">Getting around</span><b className="lfbig" style={{ fontSize: 28 }}>{car ? `${car.brand} ${car.name}` : "Metro pass"}</b>
        <div className="row" style={{ gap: 24 }}>{car ? <><Stat l="Worth today" v={fmt$(carValue(s))} /><Stat l="Bought for" v={fmt$(s.car!.price)} /><Stat l="Running costs" v={`${fmt$(carCost(s))}/mo`} /><Stat l="Morale" v={`+${car.mor}`} /></> : <Stat l="Costs" v={`${fmt$(carCost(s))}/mo`} />}</div></div>
      {car && <button className="btn" onClick={() => dispatch({ t: "sellCar" })}>Sell · {fmtK(carValue(s))}</button>}
    </section>
    <section className="card stack"><h3>Showroom · {year(s)}</h3>
      <div className="gear">{carsNow(s).map((c) => <div key={c.id} className="gitem"><CarPic c={c} size={60} /><span className="brand2">{c.brand} · {c.from}</span><b>{c.name}{c.ev ? " ⚡" : ""}</b>
        <StatBars compact stats={[{ l: "Price", v: scale(c.price, 0, 130000), txt: fmt$(c.price), good: false }, { l: "Morale", v: scale(c.mor, 0, 6), txt: `+${c.mor}`, good: true }, { l: "Value in 3y", v: 0.85 ** 3, txt: fmt$(Math.round(c.price * 0.85 ** 3)), good: true, tip: "Cars lose about 15% a year" }]} />
        <button className="btn sm primary" disabled={s.car?.id === c.id || s.savings + carValue(s) < c.price} onClick={() => dispatch({ t: "buyCar", id: c.id })}>{s.car?.id === c.id ? "Yours" : `Buy · ${fmt$(c.price)}`}</button></div>)}</div>
      <p className="dim tiny">Real models and their launch prices in Spain. Cars lose about 15% of their value a year; your old one is traded in. {year(s) < 2011 ? "Electric cars arrive in the 2010s." : ""}</p></section>
  </>;
}
