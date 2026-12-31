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
import { ENG_L, PROVIDERS, abroad, employment, providerById, type Eng } from "../../engine/employment";
import { say } from "../../i18n/messages";
import { CNAME, flag } from "../../engine/data/people";
import { dispatch } from "../store";
import { Pill, inkOn } from "../kit";
import { StatBars, scale } from "../statbars";
import { PlacePicker, type Place } from "../place";

const nm = (cc: string) => CNAME[cc] ?? cc;
const ENG_K: Record<Eng, string> = { employee: "good", eor: "info", contractor: "warn", freelance: "" };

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
    { entities: ents, staff: contracts, services, offered, handled, legal } = employment(s),
    feeOf = (id?: string) => services.find((x) => x.id === id)?.fee ?? 0,
    on = PROVIDERS.filter((pv) => pv.from <= y),
    staff = s.people.filter((p) => !p.founder);
  const [pl, setPl] = useState<Place>({});
  const by: Record<Eng, number> = { employee: 0, eor: 0, contractor: 0, freelance: 0 };
  for (const p of staff) by[contracts[p.id].eng]++;
  const risky = staff.filter((p) => contracts[p.id].risky),
    exposure = risky.reduce((a, p) => a + contracts[p.id].exposure, 0);
  const cc = pl.cc,
    there = cc ? abroad(s, cc) : null;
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
                      v0: fmt$(staff.filter((p) => contracts[p.id].eng === "eor").reduce((a, p) => a + feeOf(p.eor), 0)),
                    })
                  : (() => {
                      // [#221] each card counts its own people at risk
                      const n = risky.filter((p) => contracts[p.id].eng === k).length;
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
                  <b>{tx(p.name)}</b> ({tx(ENG_L[contracts[p.id].eng])}, {tr("{{v0}}%/yr", { v0: (contracts[p.id].risk * 100).toFixed(1) })}
                  ): {contracts[p.id].why.map(say).join("; ")}
                </li>
              ))}
            </ul>
            <p>
              {tr(
                "If inspectors rule that, you'd owe about {{v0}} in back social security and fines. Move them to a proper contract below{{v1}}.",
                {
                  v0: fmt$(exposure),
                  v1: handled ? (legal > 0 ? tr(", or let Legal handle it") : tr(", or let HR handle it")) : "",
                },
              )}
            </p>
          </div>
        </div>
      )}
      <label
        className="row small"
        style={{ gap: 6, opacity: handled ? 1 : 0.55 }}
        title={handled ? "" : tr("Hire a recruiter (HR) or a lawyer (Legal) first")}
      >
        <input
          type="checkbox"
          disabled={!handled}
          checked={!!s.delegate.employment}
          onChange={(e) => dispatch({ t: "delegate", key: "employment", v: e.target.checked })}
        />
        {legal > 0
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
                const ready = e.ready <= s.day;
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
                    <td className="r num">{e.staff}</td>
                    <td className="r num" title={e.acq ? tr("Its running costs are in its own results") : undefined}>
                      {e.upkeep == null ? "—" : fmt$(e.upkeep)}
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
              there &&
              (there.have ? (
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
                        v: scale(there.cost, 1500, 14500),
                        txt: fmt$(there.cost),
                        good: false,
                        tip: tr("Lawyers, notary, registration and capital paperwork, once"),
                      },
                      {
                        l: tr("Takes"),
                        v: scale(there.days, 20, 160),
                        txt: `≈${there.days} days`,
                        good: false,
                        tip: tr("Until you can employ people there"),
                      },
                      {
                        l: tr("Upkeep"),
                        v: scale(there.upkeep, 200, 1700),
                        txt: `${fmt$(there.upkeep)}/mo`,
                        good: false,
                        tip: tr("Local accounting, payroll, filings and a registered address"),
                      },
                      {
                        l: "Employer SS",
                        v: scale(there.security, 0, 0.45),
                        txt: `${Math.round(there.security * 100)}%`,
                        good: false,
                        tip: tr("Social security you pay on top of each salary there"),
                      },
                      {
                        l: tr("Probation"),
                        v: scale(there.probation, 1, 6),
                        txt: `${there.probation} months`,
                        good: true,
                        tip: tr("How long a new hire can be let go easily"),
                      },
                      {
                        l: tr("Strictness"),
                        v: there.strict,
                        txt: say(there.called),
                        good: false,
                        tip: tr("How hard inspectors look at contractors who are really employees"),
                      },
                      {
                        l: tr("EOR cover"),
                        v: scale(there.by.length, 0, PROVIDERS.length),
                        txt: `${there.by.length} providers`,
                        good: true,
                        tip: tr("The alternative: employ through a provider instead"),
                      },
                    ]}
                  />
                  <div>
                    <button
                      className="btn sm primary"
                      disabled={!s.company || !there.open || s.cash < there.cost}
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
            const { on, heads: n, countries: cov, fee } = services.find((x) => x.id === pv.id)!,
              fees = services.filter((x) => x.on).map((x) => x.fee),
              acc = s.eorAcc?.[pv.id];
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
                          v: scale(fee, Math.min(...fees) * 0.8, Math.max(...fees)),
                          txt: `${fmt$(fee)}/person`,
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
                const { eng: e, cc: wc, at: cc0, risk: rk, risky, cost, exposure, why } = contracts[p.id],
                  ways = offered[cc0];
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
                    <td className="r num">{fmt$(cost)}</td>
                    <td className="r">
                      {e === "contractor" || e === "freelance" ? (
                        <span
                          className={risky ? "warn" : "mute"}
                          title={`${tr("If ruled an employee: ≈{{v0}}", { v0: fmt$(exposure) })}\n${why
                            .map((w) => `• ${say(w)}`)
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
                            <option value="employee" disabled={!ways.own}>
                              {tr("Employee{{v0}}", { v0: ways.own ? "" : tr(" (no {{v0}} entity)", { v0: nm(cc0) }) })}
                            </option>
                          )}
                          {on
                            .filter((pv) => ways.by.includes(pv.id) && !(e === "eor" && p.eor === pv.id))
                            .map((pv) => (
                              <option key={pv.id} value={`eor:${pv.id}`} disabled={ways.own}>
                                {tr("EOR · {{name}} ({{v1}}/mo)", { name: pv.name, v1: fmt$(feeOf(pv.id)) })}
                              </option>
                            ))}
                          {e !== "contractor" && (
                            <option value="contractor">{tr("Contractor (rate ×{{v0}})", { v0: ways.contractor.toFixed(2) })}</option>
                          )}
                          {e !== "freelance" && <option value="freelance">{tr("Freelancer, 6 months")}</option>}
                        </select>
                        {e === "freelance" && (
                          <button className="btn sm" onClick={() => dispatch({ t: "renewFreelance", id: p.id })}>
                            {tr("Renew")}
                          </button>
                        )}
                        {e === "contractor" && on.some((pv) => pv.cm) && (
                          <select
                            aria-label={tr("Contractor paperwork")}
                            value={p.cman ?? ""}
                            onChange={(ev) => dispatch({ t: "setCman", id: p.id, provider: ev.target.value || undefined })}
                            className="selsm"
                            title={tr("Compliant contracts and invoicing through a provider: lower inspection risk")}
                          >
                            <option value="">{tr("Own contract")}</option>
                            {on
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
