import { SortableTable } from "../SortableTable";
import { tr, tx } from "../../i18n";
// [M123] Company → Employment: where you're a legal employer, how each person is engaged, the risks, and EOR providers.
import { useState } from "react";
import { DiiaCard } from "../diiaCard";
import { template } from "../../engine/clauses";
import { ncLaw } from "../../engine/data/clauses";
import { hqCountry } from "../../engine/ledger";
import { countryLabel } from "../PlaceSearch";
import type { JobClauses } from "../../engine/types";
import type { GameState } from "../../engine";
import { fmt$, year } from "../../engine";
import { dateStr } from "../../engine/core";
import {
  ENG_L,
  PROVIDERS,
  atRisk,
  covers,
  eorHeads,
  entityMonthly,
  entitySetupCost,
  entitySetupDays,
  exposureOf,
  feeOf,
  hrCan,
  legalCov,
  probation,
  providerById,
  providersNow,
  riskOf,
  riskWhy,
  strictness,
  b2bPremium,
  type Eng,
} from "../../engine/employment";
import { engOf, entities, hasEntity, workCountry } from "../../engine/ledger";
import { ssRate } from "../../engine/data/countries";
import { CNAME, flag } from "../../engine/data/people";
import { CITIES } from "../../engine/data/offices";
import { dispatch } from "../store";
import { Pill, inkOn } from "../kit";
import { StatBars, scale } from "../statbars";
import { PlacePicker, type Place } from "../place";

const nm = (cc: string) => CNAME[cc] ?? cc;
const ENG_K: Record<Eng, string> = { employee: "good", eor: "info", contractor: "warn", freelance: "" };
const strictL = (x: number) => (x >= 0.7 ? "strict" : x >= 0.45 ? tr("fairly strict") : "relaxed");

/** [#19] The clauses new hires sign, and what the law where you're based says about them. */
export function ClausesCard({ s }: { s: GameState }) {
  const c = template(s),
    home = hqCountry(s),
    law = ncLaw(home);
  const set = (x: Partial<JobClauses>) => dispatch({ t: "setClauses", ...c, ...x });
  const months = [0, 6, 12, 18, 24, 36].filter((m) => m <= law.max);
  const signed = s.people.filter((p) => !p.founder && p.clauses).length,
    staff = s.people.filter((p) => !p.founder).length;
  return (
    <section className="card stack" style={{ gap: 8 }}>
      <div className="cardh">
        <h3>{tr("Contract clauses")}</h3>
        <span className="mute small">
          {tr("what new hires sign; people already here keep their contract ({{signed}} of {{staff}} have clauses)", { signed, staff })}
        </span>
      </div>
      <div className="row small" style={{ gap: 14, flexWrap: "wrap" }}>
        <label className="row" style={{ gap: 6 }}>
          {tr("Non-compete")}
          <select value={c.nc} onChange={(e) => set({ nc: +e.target.value })} style={{ width: "auto" }}>
            {months.map((m) => (
              <option key={m} value={m}>
                {m ? tr("{{n}} months", { n: m }) : tr("None")}
              </option>
            ))}
          </select>
        </label>
        <label className="row" style={{ gap: 6 }}>
          <input type="checkbox" checked={c.ip} onChange={(e) => set({ ip: e.target.checked })} />
          {tr("IP assignment")}
        </label>
        <label className="row" style={{ gap: 6 }}>
          <input type="checkbox" checked={c.conf} onChange={(e) => set({ conf: e.target.checked })} />
          {tr("Confidentiality")}
        </label>
      </div>
      <span className="tiny mute">
        {law.pay
          ? tr(
              "In {{country}} a non-compete is valid for up to {{max}} months and you must pay {{pct}}% of their salary for each month of it when they leave. Courts uphold about {{enf}}% of them.",
              { country: countryLabel(home), max: law.max, pct: Math.round(law.pay * 100), enf: Math.round(law.enforce * 100) },
            )
          : tr(
              "In {{country}} a non-compete can last up to {{max}} months with no pay required, but courts only uphold it if it's reasonable: about {{enf}}% of the time.",
              { country: countryLabel(home), max: law.max, enf: Math.round(law.enforce * 100) },
            )}{" "}
        {tr("It keeps recruiters away from your people, but candidates see it as a pay cut of about {{pen}}% for each year it lasts.", {
          pen: law.pay ? 3 : 6,
        })}
      </span>
      {!c.ip && (
        <div className="alert warn small">
          <div>
            <b>{tr("No IP assignment in new contracts")}</b>
            <p>{tr("Contractors keep the copyright on the code they write unless they sign an IP assignment.")}</p>
          </div>
        </div>
      )}
      <span className="tiny mute">
        {tr(
          "Employees' code belongs to the company by law; a contractor's doesn't unless they sign an IP assignment. Without confidentiality, people who join a rival can take what they know.",
        )}
      </span>
    </section>
  );
}
export function Employment({ s }: { s: GameState }) {
  const y = year(s),
    ents = entities(s),
    staff = s.people.filter((p) => !p.founder);
  const [pl, setPl] = useState<Place>({});
  const by: Record<Eng, number> = { employee: 0, eor: 0, contractor: 0, freelance: 0 };
  for (const p of staff) by[engOf(s, p)]++;
  const risky = atRisk(s),
    exposure = risky.reduce((a, p) => a + exposureOf(s, p), 0);
  const cc = pl.cc;
  return (
    <div className="stack" style={{ gap: 14 }}>
      <DiiaCard s={s} />
      <div className="grid g4" style={{ gap: 10 }}>
        {(Object.keys(by) as Eng[]).map((k) => (
          <div key={k} className="card stack" style={{ gap: 2 }}>
            <span className="eyebrow">{tx(ENG_L[k])}</span>
            <b className="num" style={{ fontSize: 22 }}>
              {by[k]}
            </b>
            <span className="tiny mute">
              {k === "employee"
                ? (() => {
                    const r = ents.filter((e) => e.ready <= s.day).length,
                      pend = ents.length - r;
                    return pend
                      ? tr("entity countries: {{n}} ({{p}} being registered)", { n: r, p: pend })
                      : tr("entity countries: {{n}}", { n: r });
                  })()
                : k === "eor"
                  ? tr("{{v0}}/mo in provider fees", {
                      v0: fmt$(staff.filter((p) => engOf(s, p) === "eor").reduce((a, p) => a + feeOf(s, providerById(p.eor)!), 0)),
                    })
                  : (() => {
                      // [#221] each card counts its own people at risk
                      const n = risky.filter((p) => engOf(s, p) === k).length;
                      return k === "contractor"
                        ? tr("{{length}} at risk of an inspection", { length: n })
                        : n
                          ? tr("on fixed-term contracts · {{n}} at risk of an inspection", { n })
                          : tr("on fixed-term contracts");
                    })()}
            </span>
          </div>
        ))}
      </div>
      {risky.length > 0 && (
        <div className="alert warn">
          <div>
            <b>
              {risky.length === 1
                ? tr("1 person looks like an employee to a labour inspector")
                : tr("{{n}} people look like employees to a labour inspector", { n: risky.length })}
            </b>
            {/* [#221] who, and why: the parts of the risk that apply to each */}
            <ul className="small" style={{ margin: "4px 0", paddingLeft: 18 }}>
              {risky.map((p) => (
                <li key={p.id}>
                  <b>{tx(p.name)}</b> ({tx(ENG_L[engOf(s, p)])}, {tr("{{v0}}%/yr", { v0: (riskOf(s, p) * 100).toFixed(1) })}):{" "}
                  {riskWhy(s, p).join("; ")}
                </li>
              ))}
            </ul>
            <p>
              {tr(
                "If inspectors rule that, you'd owe about {{v0}} in back social security and fines. Move them to a proper contract below{{v1}}.",
                {
                  v0: fmt$(exposure),
                  v1: hrCan(s) ? (legalCov(s) > 0 ? tr(", or let Legal handle it") : tr(", or let HR handle it")) : "",
                },
              )}
            </p>
          </div>
        </div>
      )}
      <label
        className="row small"
        style={{ gap: 6, opacity: hrCan(s) ? 1 : 0.55 }}
        title={hrCan(s) ? "" : tr("Hire a recruiter (HR) or a lawyer (Legal) first")}
      >
        <input
          type="checkbox"
          disabled={!hrCan(s)}
          checked={!!s.delegate.employment}
          onChange={(e) => dispatch({ t: "delegate", key: "employment", v: e.target.checked })}
        />
        {legalCov(s) > 0
          ? tr(
              "Legal handles employment: renews freelancers, moves risky contractors to EOR or your own entity, moves EOR staff to your entity when you have one, and buys annual plans when they pay off. Contract clauses are set in Company → Legal.",
            )
          : tr(
              "HR handles employment: renews freelancers, moves risky contractors to EOR or your own entity, moves EOR staff to your entity when you have one, and buys annual plans when they pay off. Contract clauses are set in Company → Legal.",
            )}
      </label>
      <div className="grid g2" style={{ gap: 14, alignItems: "start" }}>
        <section className="card stack" style={{ gap: 8 }}>
          <div className="cardh">
            <h3>{tr("Your legal entities")}</h3>
            <span className="mute small">{tr("where you can employ people yourself")}</span>
          </div>
          <SortableTable className="table">
            <thead>
              <tr>
                <th>{tr("Country")}</th>
                <th>{tr("Entity")}</th>
                <th className="r">{tr("Employees")}</th>
                <th className="r">{tr("Upkeep")}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {ents.map((e) => {
                const n = staff.filter((p) => engOf(s, p) === "employee" && workCountry(s, p) === e.cc).length,
                  ready = e.ready <= s.day;
                return (
                  <tr key={e.cc}>
                    <td>
                      {flag(e.cc)} {nm(e.cc)}
                    </td>
                    <td>
                      {e.kind === "hq" ? (
                        <Pill k="good">{tr("Headquarters")}</Pill>
                      ) : e.acq ? (
                        <Pill k="info">{tr("Bought: {{name}}", { name: e.acq })}</Pill>
                      ) : ready ? (
                        <Pill k="info">{tr("Subsidiary")}</Pill>
                      ) : (
                        <Pill k="warn">{tr("Setting up · {{v0}} days", { v0: e.ready - s.day })}</Pill>
                      )}
                    </td>
                    <td className="r num">{n}</td>
                    <td className="r num" title={e.acq ? tr("Its running costs are in its own results") : undefined}>
                      {e.kind === "hq" || e.acq ? "—" : fmt$(entityMonthly(e.cc))}
                    </td>
                    <td className="r">
                      {e.kind === "sub" && !e.acq && (
                        <button className="btn sm ghost" onClick={() => dispatch({ t: "closeEntity", cc: e.cc })}>
                          {tr("Wind up")}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </SortableTable>
          <div className="stack small" style={{ gap: 6 }}>
            <b>{tr("Register a subsidiary")}</b>
            <PlacePicker value={pl} onChange={(p) => setPl({ cont: p.cont, cc: p.cc })} />
            {cc &&
              (hasEntity(s, cc, false) ? (
                <span className="mute">{tr("You already have an entity in {{v0}}.", { v0: nm(cc) })}</span>
              ) : (
                <div className="lfbox stack" style={{ gap: 3 }}>
                  <b>
                    {flag(cc)} {nm(cc)}
                  </b>
                  <StatBars
                    stats={[
                      {
                        l: "Set-up",
                        v: scale(entitySetupCost(cc, s), 1500, 14500),
                        txt: fmt$(entitySetupCost(cc, s)),
                        good: false,
                        tip: tr("Lawyers, notary, registration and capital paperwork, once"),
                      },
                      {
                        l: tr("Takes"),
                        v: scale(entitySetupDays(s, cc), 20, 160),
                        txt: `≈${entitySetupDays(s, cc)} days`,
                        good: false,
                        tip: tr("Until you can employ people there"),
                      },
                      {
                        l: tr("Upkeep"),
                        v: scale(entityMonthly(cc), 200, 1700),
                        txt: `${fmt$(entityMonthly(cc))}/mo`,
                        good: false,
                        tip: tr("Local accounting, payroll, filings and a registered address"),
                      },
                      {
                        l: "Employer SS",
                        v: scale(ssRate(cc, y), 0, 0.45),
                        txt: `${Math.round(ssRate(cc, y) * 100)}%`,
                        good: false,
                        tip: tr("Social security you pay on top of each salary there"),
                      },
                      {
                        l: tr("Probation"),
                        v: scale(probation(cc), 1, 6),
                        txt: `${probation(cc)} months`,
                        good: true,
                        tip: tr("How long a new hire can be let go easily"),
                      },
                      {
                        l: tr("Strictness"),
                        v: strictness(cc, y),
                        txt: strictL(strictness(cc, y)),
                        good: false,
                        tip: tr("How hard inspectors look at contractors who are really employees"),
                      },
                      {
                        l: tr("EOR cover"),
                        v: scale(providersNow(s).filter((p) => covers(s, p, cc)).length, 0, PROVIDERS.length),
                        txt: `${providersNow(s).filter((p) => covers(s, p, cc)).length} providers`,
                        good: true,
                        tip: tr("The alternative: employ through a provider instead"),
                      },
                    ]}
                  />
                  <div>
                    <button
                      className="btn sm primary"
                      disabled={!s.company || s.cash < entitySetupCost(cc, s)}
                      onClick={() => dispatch({ t: "openEntity", cc })}
                    >
                      {tr("Register in {{v0}}", { v0: nm(cc) })}
                    </button>
                  </div>
                </div>
              ))}
            <span className="tiny dim">
              {tr(
                "Opening an office abroad registers a subsidiary there too. Worth it when you have several people in a country: EOR fees add up.",
              )}
            </span>
          </div>
        </section>

        <section className="card stack" style={{ gap: 8 }}>
          <div className="cardh">
            <h3>{tr("Employer of Record providers")}</h3>
            <span className="mute small">{tr("they employ people for you, anywhere they cover")}</span>
          </div>
          {PROVIDERS.map((pv) => {
            const on = pv.from <= y,
              acc = s.eorAcc?.[pv.id],
              n = eorHeads(s, pv.id),
              cov = CITIES.length ? [...new Set(CITIES.map((c) => c.cc))].filter((c) => covers(s, pv, c)).length : 0;
            return (
              <div key={pv.id} className={"eorrow" + (on ? "" : " faded")} title={tx(pv.note)}>
                <span className="eorlogo" style={{ background: pv.color, color: inkOn(pv.color) }}>
                  {pv.tag}
                </span>
                <div className="stack" style={{ gap: 1, flex: 1, minWidth: 0 }}>
                  <div className="row between" style={{ gap: 6 }}>
                    <span>
                      <b>{tx(pv.name)}</b> <span className="tiny mute">{tx(pv.note).split(". ")[0].replace(/\.$/, "")}</span>
                    </span>
                    {on ? (
                      acc ? (
                        <Pill k="good">
                          {acc.plan === "annual" ? tr("Annual · {{v0}} seats", { v0: Math.max(n, acc.seats ?? 0) }) : tr("Pay as you go")}
                        </Pill>
                      ) : null
                    ) : (
                      <Pill>{tr("from {{v0}}", { v0: pv.from })}</Pill>
                    )}
                  </div>
                  {on && (
                    <StatBars
                      compact
                      stats={[
                        {
                          l: "Fee",
                          v: scale(
                            feeOf(s, pv),
                            Math.min(...providersNow(s).map((x) => feeOf(s, x))) * 0.8,
                            Math.max(...providersNow(s).map((x) => feeOf(s, x))),
                          ),
                          txt: `${fmt$(feeOf(s, pv))}/person`,
                          good: false,
                          tip: tr("A month, per person employed through them (volume and annual discounts included)"),
                        },
                        {
                          l: tr("Countries"),
                          v: scale(cov, 0, 160),
                          txt: `${cov}`,
                          good: true,
                          tip: tr("Where they can employ people for you"),
                        },
                        {
                          l: tr("Payroll"),
                          v: scale(pv.q, 0.85, 1),
                          txt: `${Math.round(pv.q * 100)}% right`,
                          good: true,
                          tip: tr("Months without a payroll mistake (a mistake costs morale)"),
                        },
                        {
                          l: tr("Contractors"),
                          v: pv.cm ? 1 - scale(pv.cm, 0, 60) : 0,
                          txt: pv.cm ? `${fmt$(pv.cm)}/mo` : "no",
                          good: true,
                          tip: tr("Compliant contractor agreements and invoicing: lower inspection risk"),
                        },
                        {
                          l: tr("Own entities"),
                          v: pv.own ? 1 : 0.15,
                          txt: pv.own ? "yes" : "partners",
                          good: true,
                          tip: tr("Their own companies in each country are safer than a network of partners"),
                        },
                      ]}
                    />
                  )}
                  {on && n > 0 && <span className="tiny mute">{tr("{{n}} of your people", { n })}</span>}
                  {on && (
                    <div className="row" style={{ gap: 6, marginTop: 2 }}>
                      {acc?.plan !== "annual" && (
                        <button
                          className="btn sm"
                          onClick={() => dispatch({ t: "eorPlan", id: pv.id, plan: "annual" })}
                          title={tr("Prepay a year for at least 3 seats: 15% off")}
                        >
                          {tr("Annual plan −15%")}
                        </button>
                      )}
                      {acc?.plan === "annual" && (
                        <button className="btn sm ghost" onClick={() => dispatch({ t: "eorPlan", id: pv.id, plan: "monthly" })}>
                          {tr("Back to pay as you go")}
                        </button>
                      )}
                      {acc && !n && (
                        <button className="btn sm ghost" onClick={() => dispatch({ t: "eorPlan", id: pv.id, plan: "close" })}>
                          {tr("Close account")}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
          <span className="tiny dim">
            {tr("Volume discounts: 10+ people −10%, 50+ −20%. Fees fall about 2% a year as the market matures.")}
          </span>
        </section>
      </div>

      <section className="card pad0 scroll">
        <div className="cardh" style={{ padding: "10px 12px 0" }}>
          <h3>{tr("Your people")}</h3>
          <span className="mute small">{tr("change how anyone is engaged: a new contract")}</span>
        </div>
        {staff.length ? (
          <SortableTable className="table">
            <thead>
              <tr>
                <th>{tr("Person")}</th>
                <th>{tr("Lives in")}</th>
                <th>{tr("Works")}</th>
                <th>{tr("Engaged as")}</th>
                <th className="r">{tr("Cost/mo")}</th>
                <th className="r">{tr("Inspection risk")}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {staff.map((p) => {
                const e = engOf(s, p),
                  wc = workCountry(s, p),
                  rk = riskOf(s, p),
                  base = e === "contractor" || e === "freelance" ? p.salary : p.salary * (1 + ssRate(wc, y)),
                  fee = e === "eor" ? feeOf(s, providerById(p.eor)!) : 0;
                const cc0 = p.mode === "remote" ? p.cc : wc;
                return (
                  <tr key={p.id}>
                    <td>
                      <b>{tx(p.name)}</b>
                    </td>
                    <td className="nowrap">
                      {flag(p.cc)} {nm(p.cc)}
                    </td>
                    <td className="small nowrap">
                      {p.mode ?? "onsite"}
                      {p.mode !== "remote" ? ` · ${nm(wc)}` : ""}
                    </td>
                    <td>
                      <Pill k={ENG_K[e]}>{tx(ENG_L[e])}</Pill>
                      {e === "eor" && <span className="tiny mute"> {providerById(p.eor)?.name}</span>}
                      {e === "freelance" && p.until != null && (
                        <span className={"tiny " + (p.until - s.day < 31 ? "warn" : "mute")}>
                          {" "}
                          {tr("until {{v0}} ({{v1}}d)", { v0: dateStr(s, p.until), v1: p.until - s.day })}
                        </span>
                      )}
                    </td>
                    <td className="r num">{fmt$(Math.round(base + fee))}</td>
                    <td className="r">
                      {e === "contractor" || e === "freelance" ? (
                        <span
                          className={rk >= 0.08 ? "warn" : "mute"}
                          title={`${tr("If ruled an employee: ≈{{v0}}", { v0: fmt$(exposureOf(s, p)) })}\n${riskWhy(s, p)
                            .map((w) => `• ${w}`)
                            .join("\n")}`}
                        >
                          {tr("{{v0}}%/yr", { v0: (rk * 100).toFixed(1) })}
                        </span>
                      ) : (
                        <span className="dim">—</span>
                      )}
                    </td>
                    <td className="r">
                      <span className="row" style={{ gap: 4, justifyContent: "flex-end", flexWrap: "nowrap" }}>
                        <select
                          aria-label={tr("Engage {{name}} as", { name: p.name })}
                          value=""
                          onChange={(ev) => {
                            const v = ev.target.value;
                            if (!v) return;
                            const [k, pid] = v.split(":");
                            dispatch({ t: "setEng", id: p.id, eng: k as Eng, provider: pid || undefined });
                          }}
                          className="selsm"
                        >
                          <option value="">{tr("Change…")}</option>
                          {e !== "employee" && (
                            <option value="employee" disabled={!hasEntity(s, cc0)}>
                              {tr("Employee{{v0}}", { v0: hasEntity(s, cc0) ? "" : tr(" (no {{v0}} entity)", { v0: nm(cc0) }) })}
                            </option>
                          )}
                          {providersNow(s)
                            .filter((pv) => covers(s, pv, cc0) && !(e === "eor" && p.eor === pv.id))
                            .map((pv) => (
                              <option key={pv.id} value={`eor:${pv.id}`} disabled={hasEntity(s, cc0)}>
                                {tr("EOR · {{name}} ({{v1}}/mo)", { name: pv.name, v1: fmt$(feeOf(s, pv)) })}
                              </option>
                            ))}
                          {e !== "contractor" && (
                            <option value="contractor">
                              {tr("Contractor (rate ×{{v0}})", { v0: b2bPremium(cc0, y, "contractor").toFixed(2) })}
                            </option>
                          )}
                          {e !== "freelance" && <option value="freelance">{tr("Freelancer, 6 months")}</option>}
                        </select>
                        {e === "freelance" && (
                          <button className="btn sm" onClick={() => dispatch({ t: "renewFreelance", id: p.id })}>
                            {tr("Renew")}
                          </button>
                        )}
                        {e === "contractor" && providersNow(s).some((pv) => pv.cm) && (
                          <select
                            aria-label={tr("Contractor paperwork")}
                            value={p.cman ?? ""}
                            onChange={(ev) => dispatch({ t: "setCman", id: p.id, provider: ev.target.value || undefined })}
                            className="selsm"
                            title={tr("Compliant contracts and invoicing through a provider: lower inspection risk")}
                          >
                            <option value="">{tr("Own contract")}</option>
                            {providersNow(s)
                              .filter((pv) => pv.cm)
                              .map((pv) => (
                                <option key={pv.id} value={pv.id}>
                                  {tr("{{name}} ({{v1}}/mo)", { name: pv.name, v1: fmt$(pv.cm) })}
                                </option>
                              ))}
                          </select>
                        )}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </SortableTable>
        ) : (
          <div className="empty">
            <b>{tr("No staff yet")}</b>
            {tr("When you hire, you choose how: employee where you have an entity, or EOR, contractor or freelancer anywhere else.")}
          </div>
        )}
      </section>
    </div>
  );
}
