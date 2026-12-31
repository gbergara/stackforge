// [#253] Company → Legal: the in-house team, its effects, lawsuits, client collections and legal costs.
import { useState } from "react";
import { fmt$, shortDate, year, type GameState } from "../../engine";
import { backOffice } from "../../engine/hr";
import { employment } from "../../engine/employment";
import { suitForTx } from "../../engine/founders";
import { clausesMatch, clauseText, template } from "../../engine/clauses";
import { roleOf } from "../../engine/data/people";
import { titleOf } from "../../engine/people";
import { tr, tx } from "../../i18n";
import { Bar, CardModal, Pill, openDeep } from "../kit";
import { SuitActions, SuitReport } from "../SuitReport";
import { dispatch } from "../store";
import { ClausesCard } from "./Employment";
import { Invoices } from "./Finance";

const reduction = (v: number) => {
  const n = Math.round(v);
  return n > 0 ? `−${n}%` : "—";
};
const points = (v: number) => {
  const n = Math.round(v);
  return n > 0 ? `+${n} pp` : "—";
};
const plus = (v: number) => {
  const n = Math.round(v);
  return n > 0 ? `+${n}` : "—";
};

const LEGAL_CATS = [
  "Professional services|IP settlements",
  "Professional services|Court costs",
  "Legal & admin|Collections",
  "Legal & admin|Data protection fine",
  "Legal & admin|Data breach",
  "Salaries|Legal",
];

export function Legal({ s }: { s: GameState }) {
  const [caseId, setCaseId] = useState("");
  const { legal: cov, staff: contracts } = employment(s),
    d = backOffice(s).legal,
    lawyers = s.people.filter((p) => roleOf(p.role).d === "legal"),
    risky = s.people.filter((p) => contracts[p.id].risky).sort((a, b) => contracts[b.id].risk - contracts[a.id].risk),
    cases = (s.suits ?? []).slice().sort((a, b) => (a.done == null ? 0 : 1) - (b.done == null ? 0 : 1) || b.filed - a.filed),
    charges = s.ledger
      .map((t, i) => ({ t, i }))
      .filter(({ t }) => LEGAL_CATS.includes(t.cat))
      .slice(-20)
      .reverse(),
    selected = cases.find((x) => x.id === caseId),
    tpl = template(s),
    staff = s.people
      .filter((p) => !p.founder)
      .slice()
      .sort((a, b) => Number(clausesMatch(a, tpl)) - Number(clausesMatch(b, tpl)) || a.name.localeCompare(b.name)),
    needs = staff.filter((p) => !p.notice && !clausesMatch(p, tpl)).length,
    current = staff.filter((p) => clausesMatch(p, tpl)).length;
  return (
    <div className="stack" style={{ gap: 14 }}>
      <section className="card stack" style={{ gap: 10 }}>
        <div className="cardh">
          <h3>{tr("Lawsuits")}</h3>
          <span className="mute small">
            {tr("{{length}} case{{v1}} on record", { length: cases.length, v1: cases.length === 1 ? "" : "s" })}
          </span>
        </div>
        {cases.length ? (
          cases.map((x) => (
            <div key={x.id} className="stack" style={{ gap: 6, borderTop: "1px solid var(--line)", paddingTop: 8 }}>
              <SuitReport s={s} x={x} />
              <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                <SuitActions x={x} />
                <button
                  type="button"
                  className="btn sm ghost"
                  onClick={() => {
                    const prod = s.products.find((p) => p.id === x.pid || p.name === x.prod);
                    if (prod) openDeep("products", { prodtab: "market" }, prod.id);
                  }}
                >
                  {tr("Open product market")}
                </button>
              </div>
            </div>
          ))
        ) : (
          <p className="mute small" style={{ margin: 0 }}>
            {tr("No lawsuits so far.")}
          </p>
        )}
      </section>

      <div className="grid g2" style={{ alignItems: "start" }}>
        <section className="card stack" style={{ gap: 8 }}>
          <div className="cardh">
            <h3>{tr("Legal team")}</h3>
            <Pill k={cov > 0.75 ? "good" : cov > 0 ? "" : "warn"}>{tr("{{v0}}% coverage", { v0: Math.round(cov * 100) })}</Pill>
          </div>
          <Bar v={cov * 100} c="var(--good)" />
          {lawyers.length ? (
            <>
              <p className="small" style={{ margin: 0 }}>
                {tr("{{name}} leads {{length}} lawyer{{v1}} in house. Good counsel matters: skill and morale drive legal coverage.", {
                  name: d.who || lawyers[0].name.split(" ")[0],
                  length: lawyers.length,
                  v1: lawyers.length === 1 ? "" : "s",
                })}
              </p>
              <div className="row small" style={{ gap: 6, flexWrap: "wrap" }}>
                {lawyers.map((p) => (
                  <Pill key={p.id}>{tr("{{name}} · level {{level}}", { name: p.name, level: p.level })}</Pill>
                ))}
              </div>
            </>
          ) : (
            <p className="small" style={{ margin: 0 }}>
              {tr(
                "No in-house counsel: Legal work falls on you and outside lawyers. Hire a lawyer in Team → Hiring or create a Legal organization.",
              )}
            </p>
          )}
          <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
            <button type="button" className="btn sm" onClick={() => openDeep("team", { team: "hiring" })}>
              {tr("Hire a lawyer")}
            </button>
            <button type="button" className="btn sm ghost" onClick={() => openDeep("company", { company: "employment" })}>
              {tr("Contract clauses")}
            </button>
          </div>
        </section>
        <section className="card stack" style={{ gap: 6 }}>
          <h3>{tr("What Legal does")}</h3>
          <p className="small" style={{ margin: 0 }}>
            {tr("Coverage lowers legal risk and external legal bills across the company.")}
          </p>
          <div className="stack small" style={{ gap: 3 }}>
            <div className="row between">
              <span className="mute">{tr("Contractor risk / findings")}</span>
              <b className="num">
                {reduction(50 * cov)} / ×{(1.3 - 0.25 * cov).toFixed(2)}
              </b>
            </div>
            <div className="row between">
              <span className="mute">{tr("Subsidiary setup cost / time")}</span>
              <b className="num">
                {reduction(40 * cov)} / {reduction(30 * cov)}
              </b>
            </div>
            <div className="row between">
              <span className="mute">{tr("Contractor IP claim win chance")}</span>
              <b className="num">{points(30 * cov)}</b>
            </div>
            <div className="row between">
              <span className="mute">{tr("Rival lawsuit settlement / defence fees")}</span>
              <b className="num">
                {reduction(20 * cov)} / {reduction(40 * cov)}
              </b>
            </div>
            <div className="row between">
              <span className="mute">{tr("Burofax success / court costs")}</span>
              <b className="num">
                {points(15 * cov)} / {reduction(40 * cov)}
              </b>
            </div>
            <div className="row between">
              <span className="mute">{tr("Court enforcement / trial odds")}</span>
              <b className="num">
                {plus(10 * cov)} / {points(15 * cov)}
              </b>
            </div>
          </div>
        </section>
      </div>

      <div className="grid g2" style={{ alignItems: "start" }}>
        <ClausesCard s={s} />
        <section className="card stack" style={{ gap: 8 }}>
          <h3>{tr("Contractors at risk ({{length}})", { length: risky.length })}</h3>
          {risky.length ? (
            <div className="stack" style={{ gap: 3 }}>
              {risky.slice(0, 8).map((p) => (
                <div key={p.id} className="row between small">
                  <span>
                    {p.name} <span className="mute">· {roleOf(p.role).l}</span>
                  </span>
                  <span className="num warn">{Math.round(contracts[p.id].risk * 100)}%</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="small good" style={{ margin: 0 }}>
              {tr("No contractors at significant inspection risk.")}
            </p>
          )}
        </section>
      </div>

      <section className="card pad0 scroll">
        <div className="cardh" style={{ padding: "12px 14px 0", gap: 10, flexWrap: "wrap" }}>
          <div>
            <h3>{tr("Contracts")}</h3>
            <span className="mute small">
              {tr("{{current}} of {{total}} match the current template; {{missing}} need updating.", {
                current,
                total: staff.length,
                missing: needs,
              })}
            </span>
          </div>
          {needs > 0 && (
            <button type="button" className="btn sm primary" onClick={() => dispatch({ t: "updateClauses" })}>
              {tr("Update all contracts ({{n}})", { n: needs })}
            </button>
          )}
        </div>
        <table className="table">
          <thead>
            <tr>
              <th>{tr("Employee")}</th>
              <th>{tr("Contract")}</th>
              <th>{tr("Status")}</th>
              <th className="r" />
            </tr>
          </thead>
          <tbody>
            {staff.map((p) => {
              const match = clausesMatch(p, tpl);
              return (
                <tr key={p.id}>
                  <td>
                    <b>{p.name}</b>
                    <div className="dim tiny">{titleOf(p)}</div>
                  </td>
                  <td className="small">{p.clauses ? clauseText(p.clauses) : tr("No clauses")}</td>
                  <td>
                    <Pill k={p.notice ? "warn" : match ? "good" : "warn"}>
                      {p.notice ? tr("Leaving") : match ? tr("Current") : tr("Needs update")}
                    </Pill>
                  </td>
                  <td className="r">
                    {!p.notice && !match && (
                      <button type="button" className="btn sm" onClick={() => dispatch({ t: "updateClauses", id: p.id })}>
                        {tr("Update")}
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
            {!staff.length && (
              <tr>
                <td colSpan={4} className="mute">
                  {tr("Nobody on the team yet.")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>

      <section className="card stack" style={{ gap: 8 }}>
        <h3>{tr("Client collections & court")}</h3>
        <Invoices s={s} />
      </section>

      <section className="card pad0 scroll">
        <div className="cardh" style={{ padding: "12px 14px 0" }}>
          <h3>{tr("Recent legal costs")}</h3>
          <span className="mute small">{tr("Charges booked under Legal & admin and IP cases")}</span>
        </div>
        <table className="table">
          <thead>
            <tr>
              <th>{tr("Date")}</th>
              <th>{tr("Category")}</th>
              <th>{tr("Note")}</th>
              <th className="r">{tr("Amount")}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {charges.map(({ t, i }) => {
              const suit = suitForTx(s, t);
              return (
                <tr key={i}>
                  <td data-sort={t.day} className="num dim">
                    {shortDate(s, t.day)} {year(s, t.day)}
                  </td>
                  <td>{tx(t.cat.replace("|", " · "))}</td>
                  <td className="mute small">{tx(t.note)}</td>
                  <td data-sort={t.amt} className={"r num " + (t.amt >= 0 ? "good" : "")}>
                    {fmt$(t.amt)}
                  </td>
                  <td className="r">
                    {suit && (
                      <button type="button" className="btn sm ghost" onClick={() => setCaseId(suit.id)}>
                        {tr("View case")}
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
            {!charges.length && (
              <tr>
                <td colSpan={5} className="mute">
                  {tr("No legal costs booked yet.")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>

      {selected && (
        <CardModal
          title={tr("Lawsuit: {{rival}} over {{product}}", { rival: selected.rival, product: selected.prod })}
          close={() => setCaseId("")}
        >
          <div className="stack" style={{ gap: 10 }}>
            <SuitReport s={s} x={selected} />
            <SuitActions x={selected} />
          </div>
        </CardModal>
      )}
    </div>
  );
}
