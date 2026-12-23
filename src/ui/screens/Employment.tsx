// [M123] Company → Employment: where you're a legal employer, how each person is engaged, the risks, and EOR providers.
import { useState } from "react";
import type { GameState } from "../../engine";
import { fmt$, year } from "../../engine";
import { dateStr } from "../../engine/core";
import { ENG_L, PROVIDERS, atRisk, covers, eorHeads, entityMonthly, entitySetupCost, entitySetupDays, exposureOf, feeOf, hrCan, probation, providerById, providersNow, riskOf, strictness, b2bPremium, type Eng } from "../../engine/employment";
import { engOf, entities, hasEntity, workCountry } from "../../engine/ledger";
import { ssRate } from "../../engine/data/countries";
import { CNAME, flag } from "../../engine/data/people";
import { CITIES } from "../../engine/data/offices";
import { dispatch } from "../store";
import { Pill } from "../kit";
import { StatBars, scale } from "../statbars";
import { PlacePicker, type Place } from "../place";

const nm = (cc: string) => CNAME[cc] ?? cc;
const ENG_K: Record<Eng, string> = { employee: "good", eor: "info", contractor: "warn", freelance: "" };
const strictL = (x: number) => (x >= 0.7 ? "strict" : x >= 0.45 ? "fairly strict" : "relaxed");

export function Employment({ s }: { s: GameState }) {
  const y = year(s), ents = entities(s), staff = s.people.filter((p) => !p.founder);
  const [pl, setPl] = useState<Place>({});
  const by: Record<Eng, number> = { employee: 0, eor: 0, contractor: 0, freelance: 0 };
  for (const p of staff) by[engOf(s, p)]++;
  const risky = atRisk(s), exposure = risky.reduce((a, p) => a + exposureOf(s, p), 0);
  const cc = pl.cc;
  return <div className="stack" style={{ gap: 14 }}>
    <div className="grid g4" style={{ gap: 10 }}>
      {(Object.keys(by) as Eng[]).map((k) => <div key={k} className="card stack" style={{ gap: 2 }}><span className="eyebrow">{ENG_L[k]}</span><b className="num" style={{ fontSize: 22 }}>{by[k]}</b>
        <span className="tiny mute">{k === "employee" ? (() => { const r = ents.filter((e) => e.ready <= s.day).length, pend = ents.length - r; return `entities in ${r} ${r === 1 ? "country" : "countries"}${pend ? `, ${pend} being registered` : ""}`; })() : k === "eor" ? `${fmt$(staff.filter((p) => engOf(s, p) === "eor").reduce((a, p) => a + feeOf(s, providerById(p.eor)!), 0))}/mo in provider fees` : k === "contractor" ? `${risky.length} at risk of an inspection` : "on fixed-term contracts"}</span></div>)}
    </div>
    {risky.length > 0 && <div className="alert warn"><div><b>{risky.length} {risky.length === 1 ? "contractor looks" : "contractors look"} like {risky.length === 1 ? "an employee" : "employees"}</b><p>If inspectors rule that, you'd owe about {fmt$(exposure)} in back social security and fines. Move them to a proper contract below{hrCan(s) ? ", or let HR handle it" : ""}.</p></div></div>}
    <label className="row small" style={{ gap: 6, opacity: hrCan(s) ? 1 : 0.55 }} title={hrCan(s) ? "" : "Hire a recruiter (HR) first"}>
      <input type="checkbox" disabled={!hrCan(s)} checked={!!s.delegate.employment} onChange={(e) => dispatch({ t: "delegate", key: "employment", v: e.target.checked })} />
      HR handles employment: renews freelancers, moves risky contractors to EOR or your own entity, moves EOR staff to your entity when you have one, and buys annual plans when they pay off
    </label>

    <div className="grid g2" style={{ gap: 14, alignItems: "start" }}>
      <section className="card stack" style={{ gap: 8 }}>
        <div className="cardh"><h3>Your legal entities</h3><span className="mute small">where you can employ people yourself</span></div>
        <table className="table"><thead><tr><th>Country</th><th>Entity</th><th className="r">Employees</th><th className="r">Upkeep</th><th></th></tr></thead><tbody>
          {ents.map((e) => { const n = staff.filter((p) => engOf(s, p) === "employee" && workCountry(s, p) === e.cc).length, ready = e.ready <= s.day;
            return <tr key={e.cc}><td>{flag(e.cc)} {nm(e.cc)}</td><td>{e.kind === "hq" ? <Pill k="good">Headquarters</Pill> : ready ? <Pill k="info">Subsidiary</Pill> : <Pill k="warn">Setting up · {e.ready - s.day} days</Pill>}</td>
              <td className="r num">{n}</td><td className="r num">{e.kind === "hq" ? "—" : fmt$(entityMonthly(e.cc))}</td>
              <td className="r">{e.kind === "sub" && <button className="btn sm ghost" onClick={() => dispatch({ t: "closeEntity", cc: e.cc })}>Wind up</button>}</td></tr>; })}
        </tbody></table>
        <div className="stack small" style={{ gap: 6 }}>
          <b>Register a subsidiary</b>
          <PlacePicker value={pl} onChange={(p) => setPl({ cont: p.cont, cc: p.cc })} />
          {cc && (hasEntity(s, cc, false) ? <span className="mute">You already have an entity in {nm(cc)}.</span> : <div className="lfbox stack" style={{ gap: 3 }}>
            <b>{flag(cc)} {nm(cc)}</b>
            <StatBars stats={[
              { l: "Set-up", v: scale(entitySetupCost(cc, s), 1500, 14500), txt: fmt$(entitySetupCost(cc, s)), good: false, tip: "Lawyers, notary, registration and capital paperwork, once" },
              { l: "Takes", v: scale(entitySetupDays(s, cc), 20, 160), txt: `≈${entitySetupDays(s, cc)} days`, good: false, tip: "Until you can employ people there" },
              { l: "Upkeep", v: scale(entityMonthly(cc), 200, 1700), txt: `${fmt$(entityMonthly(cc))}/mo`, good: false, tip: "Local accounting, payroll, filings and a registered address" },
              { l: "Employer SS", v: scale(ssRate(cc, y), 0, 0.45), txt: `${Math.round(ssRate(cc, y) * 100)}%`, good: false, tip: "Social security you pay on top of each salary there" },
              { l: "Probation", v: scale(probation(cc), 1, 6), txt: `${probation(cc)} months`, good: true, tip: "How long a new hire can be let go easily" },
              { l: "Strictness", v: strictness(cc, y), txt: strictL(strictness(cc, y)), good: false, tip: "How hard inspectors look at contractors who are really employees" },
              { l: "EOR cover", v: scale(providersNow(s).filter((p) => covers(s, p, cc)).length, 0, PROVIDERS.length), txt: `${providersNow(s).filter((p) => covers(s, p, cc)).length} providers`, good: true, tip: "The alternative: employ through a provider instead" },
            ]} />
            <div><button className="btn sm primary" disabled={!s.company || s.cash < entitySetupCost(cc, s)} onClick={() => dispatch({ t: "openEntity", cc })}>Register in {nm(cc)}</button></div></div>)}
          <span className="tiny dim">Opening an office abroad registers a subsidiary there too. Worth it when you have several people in a country: EOR fees add up.</span>
        </div>
      </section>

      <section className="card stack" style={{ gap: 8 }}>
        <div className="cardh"><h3>Employer of Record providers</h3><span className="mute small">they employ people for you, anywhere they cover</span></div>
        {PROVIDERS.map((pv) => { const on = pv.from <= y, acc = s.eorAcc?.[pv.id], n = eorHeads(s, pv.id), cov = CITIES.length ? [...new Set(CITIES.map((c) => c.cc))].filter((c) => covers(s, pv, c)).length : 0;
          return <div key={pv.id} className="eorrow" style={{ opacity: on ? 1 : 0.45 }} title={pv.note}>
            <span className="eorlogo" style={{ background: pv.color }}>{pv.tag}</span>
            <div className="stack" style={{ gap: 1, flex: 1, minWidth: 0 }}>
              <div className="row between" style={{ gap: 6 }}><span><b>{pv.name}</b> <span className="tiny mute">{pv.note.split(". ")[0].replace(/\.$/, "")}</span></span>{on ? acc ? <Pill k="good">{acc.plan === "annual" ? `Annual · ${Math.max(n, acc.seats ?? 0)} seats` : "Pay as you go"}</Pill> : null : <Pill>from {pv.from}</Pill>}</div>
              {on && <StatBars compact stats={[
                { l: "Fee", v: scale(feeOf(s, pv), Math.min(...providersNow(s).map((x) => feeOf(s, x))) * 0.8, Math.max(...providersNow(s).map((x) => feeOf(s, x)))), txt: `${fmt$(feeOf(s, pv))}/person`, good: false, tip: "A month, per person employed through them (volume and annual discounts included)" },
                { l: "Countries", v: scale(cov, 0, 160), txt: `${cov}`, good: true, tip: "Where they can employ people for you" },
                { l: "Payroll", v: scale(pv.q, 0.85, 1), txt: `${Math.round(pv.q * 100)}% right`, good: true, tip: "Months without a payroll mistake (a mistake costs morale)" },
                { l: "Contractors", v: pv.cm ? 1 - scale(pv.cm, 0, 60) : 0, txt: pv.cm ? `${fmt$(pv.cm)}/mo` : "no", good: true, tip: "Compliant contractor agreements and invoicing: lower inspection risk" },
                { l: "Own entities", v: pv.own ? 1 : 0.15, txt: pv.own ? "yes" : "partners", good: true, tip: "Their own companies in each country are safer than a network of partners" },
              ]} />}
              {on && n > 0 && <span className="tiny mute">{n} of your people</span>}
              {on && <div className="row" style={{ gap: 6, marginTop: 2 }}>
                {acc?.plan !== "annual" && <button className="btn sm" onClick={() => dispatch({ t: "eorPlan", id: pv.id, plan: "annual" })} title="Prepay a year for at least 3 seats: 15% off">Annual plan −15%</button>}
                {acc?.plan === "annual" && <button className="btn sm ghost" onClick={() => dispatch({ t: "eorPlan", id: pv.id, plan: "monthly" })}>Back to pay as you go</button>}
                {acc && !n && <button className="btn sm ghost" onClick={() => dispatch({ t: "eorPlan", id: pv.id, plan: "close" })}>Close account</button>}</div>}
            </div></div>; })}
        <span className="tiny dim">Volume discounts: 10+ people −10%, 50+ −20%. Fees fall about 2% a year as the market matures.</span>
      </section>
    </div>

    <section className="card pad0 scroll">
      <div className="cardh" style={{ padding: "10px 12px 0" }}><h3>Your people</h3><span className="mute small">change how anyone is engaged: a new contract</span></div>
      {staff.length ? <table className="table"><thead><tr><th>Person</th><th>Lives in</th><th>Works</th><th>Engaged as</th><th className="r">Cost/mo</th><th className="r">Inspection risk</th><th></th></tr></thead><tbody>
        {staff.map((p) => { const e = engOf(s, p), wc = workCountry(s, p), rk = riskOf(s, p), base = e === "contractor" || e === "freelance" ? p.salary : p.salary * (1 + ssRate(wc, y)), fee = e === "eor" ? feeOf(s, providerById(p.eor)!) : 0;
          const cc0 = p.mode === "remote" ? p.cc : wc;
          return <tr key={p.id}><td><b>{p.name}</b></td><td className="nowrap">{flag(p.cc)} {nm(p.cc)}</td><td className="small nowrap">{p.mode ?? "onsite"}{p.mode !== "remote" ? ` · ${nm(wc)}` : ""}</td>
            <td><Pill k={ENG_K[e]}>{ENG_L[e]}</Pill>{e === "eor" && <span className="tiny mute"> {providerById(p.eor)?.name}</span>}{e === "freelance" && p.until != null && <span className={"tiny " + (p.until - s.day < 31 ? "warn" : "mute")}> until {dateStr(s, p.until)} ({p.until - s.day}d)</span>}</td>
            <td className="r num">{fmt$(Math.round(base + fee))}</td>
            <td className="r">{e === "contractor" || e === "freelance" ? <span className={rk >= 0.08 ? "warn" : "mute"} title={`If ruled an employee: ≈${fmt$(exposureOf(s, p))}`}>{(rk * 100).toFixed(1)}%/yr</span> : <span className="dim">—</span>}</td>
            <td className="r"><span className="row" style={{ gap: 4, justifyContent: "flex-end", flexWrap: "nowrap" }}>
              <select aria-label={`Engage ${p.name} as`} value="" onChange={(ev) => { const v = ev.target.value; if (!v) return; const [k, pid] = v.split(":"); dispatch({ t: "setEng", id: p.id, eng: k as Eng, provider: pid || undefined }); }} className="selsm">
                <option value="">Change…</option>
                {e !== "employee" && <option value="employee" disabled={!hasEntity(s, cc0)}>Employee{hasEntity(s, cc0) ? "" : ` (no ${nm(cc0)} entity)`}</option>}
                {providersNow(s).filter((pv) => covers(s, pv, cc0) && !(e === "eor" && p.eor === pv.id)).map((pv) => <option key={pv.id} value={`eor:${pv.id}`} disabled={hasEntity(s, cc0)}>EOR · {pv.name} ({fmt$(feeOf(s, pv))}/mo)</option>)}
                {e !== "contractor" && <option value="contractor">Contractor (rate ×{b2bPremium(cc0, y, "contractor").toFixed(2)})</option>}
                {e !== "freelance" && <option value="freelance">Freelancer, 6 months</option>}
              </select>
              {e === "freelance" && <button className="btn sm" onClick={() => dispatch({ t: "renewFreelance", id: p.id })}>Renew</button>}
              {e === "contractor" && providersNow(s).some((pv) => pv.cm) && <select aria-label="Contractor paperwork" value={p.cman ?? ""} onChange={(ev) => dispatch({ t: "setCman", id: p.id, provider: ev.target.value || undefined })} className="selsm" title="Compliant contracts and invoicing through a provider: lower inspection risk">
                <option value="">Own contract</option>{providersNow(s).filter((pv) => pv.cm).map((pv) => <option key={pv.id} value={pv.id}>{pv.name} ({fmt$(pv.cm)}/mo)</option>)}</select>}
            </span></td></tr>; })}
      </tbody></table> : <div className="empty"><b>No staff yet</b>When you hire, you choose how: employee where you have an entity, or EOR, contractor or freelancer anywhere else.</div>}
    </section>
  </div>;
}
