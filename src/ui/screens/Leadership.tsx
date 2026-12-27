import { Hints } from "../kit";
import { SortableTable } from "../SortableTable";
import { tr, tx } from "../../i18n";
import { fmtK } from "../../engine/core";
import { monthWhy } from "../../engine/ledger";
// [M113] Leadership: your C-levels, the quarterly executive meeting, the quarter's OKRs and past reviews.
import { useState } from "react";
import { dispatch } from "../store";
import type { GameState } from "../../engine";
import {
  jobsProgress,
  okrWhere,
  execs,
  seatOf,
  measure,
  scoreOf,
  fmtOkr,
  recommended,
  ceoOf,
  ceoSkill,
  gaps,
  mgmtBoost,
  stepDone,
  executor,
  failChance,
  leaderSkill,
  SEATS,
  SEAT_INFO,
  seatHolder,
  mySeat,
  hasExecTeam,
  EXEC_PICK_MAX,
  type Okr,
} from "../../engine/exec";
import { fmt$ } from "../../engine";
import { seatStatus, type SeatFact } from "../../engine/seatStatus";
import { openDeep } from "../kit";
import { Av, Bar, Pill } from "../kit";
import { openPerson } from "../face";
import { RelocReview } from "../RelocReview";

function seatFactLabel(f: SeatFact): string {
  switch (f.k) {
    case "openBugs":
      return tr("{{n}} open bugs", { n: f.v });
    case "minCoverage":
      return tr("weakest on-call coverage {{n}}%", { n: f.v });
    case "users":
      return tr("{{n}} users on the biggest product", { n: f.v.toLocaleString() });
    case "openMarkets":
      return tr("{{n}} open markets", { n: f.v });
    case "clientRevenue":
      return tr("{{v0}} client work in 90 days", { v0: fmt$(f.v) });
    case "financeTier":
      return f.v >= 2
        ? tr("CFO tools on: unit economics, commitments, funding advice")
        : f.v === 1
          ? tr("accountant tools on")
          : tr("no finance tools yet");
    case "hrCoverage":
      return tr("HR coverage {{n}}%", { n: f.v });
    case "recruitCoverage":
      return tr("recruiting coverage {{n}}%", { n: f.v });
    case "legalCoverage":
      return tr("legal coverage {{n}}%", { n: f.v });
    case "atRiskContractors":
      return tr("{{n}} contractors at risk", { n: f.v });
    case "openCases":
      return tr("{{n}} open lawsuits", { n: f.v });
    case "productManagers":
      return tr("{{n}} product managers", { n: f.v });
    case "ideasTested":
      return tr("{{n}} ideas tested", { n: f.v });
    case "uncoveredProducts":
      return f.v ? tr("{{n}} products with no PM: the CPO tests their backlog", { n: f.v }) : tr("every product has a PM");
    case "securityMaturity":
      return tr("weakest security maturity {{n}}%", { n: f.v });
    case "breaches":
      return tr("{{n}} breaches on record", { n: f.v });
    case "pendingSteps":
      return tr("{{n}} plan steps waiting for an empty seat", { n: f.v });
    case "doneSteps":
      return tr("{{n}} carried out this quarter", { n: f.v });
    case "emptySeats":
      return tr("{{n}} empty seats covered", { n: f.v });
    default:
      return "";
  }
}

function OkrCard({ s, o, live, sel, toggle }: { s: GameState; o: Okr; live?: boolean; sel?: boolean; toggle?: () => void }) {
  const v = measure(s, o),
    sc = live ? scoreOf(s, o) : 0;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a click anywhere on the card ticks it; the checkbox inside is the keyboard way
    // biome-ignore lint/a11y/useKeyWithClickEvents: as above
    <div
      className="gitem"
      style={{ display: "grid", gap: 6, outline: sel ? "2px solid var(--acc)" : undefined, cursor: toggle ? "pointer" : undefined }}
      onClick={toggle}
    >
      <div className="row between">
        <b>
          {toggle && (
            <input
              type="checkbox"
              checked={!!sel}
              aria-label={tx(o.title)}
              onChange={toggle}
              onClick={(e) => e.stopPropagation()}
              style={{ marginRight: 6 }}
            />
          )}
          {tx(o.title)}
        </b>
        <Pill>{o.seat}</Pill>
      </div>
      <div className="small mute">
        {tx(o.why)}
        {live &&
          (() => {
            const w = okrWhere(o);
            return (
              <>
                {" "}
                <button
                  type="button"
                  className="alink tiny"
                  title={tr("Where this number is tracked: {{l}}", { l: w.l })}
                  onClick={(e) => {
                    e.stopPropagation();
                    openDeep(w.go, w.tabs, w.prod);
                  }}
                >
                  {tr("See it in {{l}} →", { l: w.l })}
                </button>
              </>
            );
          })()}
      </div>
      {live && o.kind === "profit" && (
        <div className="tiny" style={{ display: "grid", gap: 2 }}>
          {s.monthly
            .slice(-3)
            .reverse()
            .map((m) => {
              const w = monthWhy(m);
              return (
                <div key={m.label}>
                  <span className={w.profit > 0 ? "good" : "bad"}>
                    {w.profit > 0 ? "✓" : "✗"} {tx(w.label)}: {w.profit >= 0 ? "+" : "−"}
                    {fmtK(Math.abs(w.profit))}
                  </span>
                  {w.profit <= 0 && w.oneOff > 0 && (
                    <span className="dim">
                      {" "}
                      {tr("· one-offs {{v0}} (", { v0: fmtK(w.oneOff) })}
                      {w.top.map(([l, v]) => `${l} ${fmtK(v)}`).join(", ")}){w.without > 0 ? tr(": without them it was profitable") : ""}
                    </span>
                  )}
                </div>
              );
            })}
          <span className="dim">
            {tr("Counts back from the last closed month; profit before the yearly corporate tax, one-off costs included.")}
          </span>
        </div>
      )}
      {live ? (
        <>
          <div className="row small" style={{ gap: 10 }}>
            <div style={{ flex: 1 }}>
              <Bar v={sc * 100} c={sc >= 0.7 ? "var(--good)" : sc >= 0.3 ? "var(--warn)" : "var(--bad)"} />
            </div>
            <span className="num">
              {fmtOkr(o, v)} / {fmtOkr(o, o.target)}
            </span>
            <b className="num">{Math.round(sc * 100)}%</b>
          </div>
          <div className="tiny mute">{tr("Plan start {{v0}} → target {{v1}}", { v0: fmtOkr(o, o.base), v1: fmtOkr(o, o.target) })}</div>
          {(v - o.base) * o.dir < 0 && (
            <div className="tiny bad">
              {tr("Behind the starting point ({{v0}}): progress stays at 0% until it recovers.", { v0: fmtOkr(o, o.base) })}
            </div>
          )}
        </>
      ) : (
        <div className="small">{tr("Now {{v0}} → target {{v1}}", { v0: fmtOkr(o, v), v1: fmtOkr(o, o.target) })}</div>
      )}
      {o.steps && o.steps.length > 0 && (
        // biome-ignore lint/a11y/noStaticElementInteractions: stops a click on the steps from ticking the card; nothing to do from the keyboard
        // biome-ignore lint/a11y/useKeyWithClickEvents: as above
        <div className="stack" style={{ gap: 4, borderTop: "1px solid var(--line)", paddingTop: 6 }} onClick={(e) => e.stopPropagation()}>
          <span className="tiny mute">{tr("How we'll get there")}</span>
          <Hints
            className="tiny mute"
            items={[
              ...(live
                ? [
                    tr("Fixed for the quarter"),
                    tr("Each leader does their own steps every month, and can fail (more often when less skilled)"),
                    tr("Tick the ones you've done"),
                  ]
                : []),
              ...(o.steps.some((x) => x.save)
                ? [tr("Saves up to {{v0}}/month", { v0: fmt$(o.steps.reduce((a, x) => a + (stepDone(s, x) ? 0 : (x.save ?? 0)), 0)) })]
                : []),
            ]}
          />
          {o.steps.map((st) => {
            const ok = stepDone(s, st);
            return (
              <div key={st.id} className="row small" style={{ gap: 6, alignItems: "flex-start" }}>
                <input
                  type="checkbox"
                  checked={ok}
                  title={ok ? tr("Untick") : tr("Mark as done")}
                  style={{ marginTop: 3 }}
                  onChange={(x) => dispatch({ t: "okrMark", okr: o.id, step: st.id, v: x.target.checked })}
                />
                <div style={{ flex: 1 }}>
                  <span className={ok ? "faded" : undefined} style={{ textDecoration: ok ? "line-through" : undefined }}>
                    {tx(st.l)}
                  </span>
                  {st.key.startsWith("jobs:") &&
                    (() => {
                      const [, r, n] = st.key.split(":"),
                        g = jobsProgress(s, r);
                      return (
                        <span className="tiny dim">
                          {" "}
                          {tr("· {{hired}} hired, {{open}} posted of {{n}}", { hired: g.hired, open: g.open, n })}
                        </span>
                      );
                    })()}
                  {st.save ? <span className="good tiny"> {tr("−{{v0}}/mo", { v0: fmt$(st.save) })}</span> : null}
                  {!ok &&
                    live &&
                    (() => {
                      const ex = executor(s, st);
                      return (
                        <span
                          className="tiny"
                          title={
                            ex
                              ? tr("Gets ≈{{v0}}% of what they try done", { v0: Math.round((1 - failChance(leaderSkill(ex))) * 100) })
                              : tr("Needs your decision")
                          }
                          style={{
                            marginLeft: 6,
                            padding: "0 5px",
                            borderRadius: 4,
                            border: "1px solid var(--line)",
                            color: ex ? "var(--good)" : "var(--warn)",
                          }}
                        >
                          {ex ? `${ex.name.split(" ")[0]} · ${seatOf(ex, s)}` : "you"}
                        </span>
                      );
                    })()}
                  {ok && st.by && <span className="tiny dim"> {tr("· done by {{by}}", { by: st.by })}</span>}
                  <div className="tiny dim">{tx(st.why)}</div>
                  {st.fail && !ok && <div className="tiny warn">{tr("Tried: {{fail}}.", { fail: st.fail })}</div>}
                </div>
                {!ok &&
                  (st.act ? (
                    <button className="btn sm" onClick={() => dispatch({ t: "okrStep", okr: o.id, step: st.id })}>
                      {tr("Do it")}
                    </button>
                  ) : st.go ? (
                    <button
                      className="btn sm ghost"
                      onClick={() => {
                        openDeep(st.go![0], st.go![1] ?? {});
                      }}
                    >
                      {tr("Open")}
                    </button>
                  ) : null)}
              </div>
            );
          })}
          {live && (o.extra ?? 0) > 0 && (
            <span className="tiny" style={{ color: "var(--acc)" }}>
              {tr(
                "{{extra}} new idea{{v1}} since this plan was set (things changed). The plan stays as agreed; press Re-plan above to add them.",
                { extra: o.extra, v1: o.extra === 1 ? "" : "s" },
              )}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

export function Leadership({ s }: { s: GameState }) {
  const e = s.exec,
    team = execs(s),
    me = s.people.find((p) => p.founder)!,
    ceo = ceoOf(s),
    missing = gaps(s);
  const [pick, setPick] = useState<string[]>(() => (e && !e.held ? recommended(e.props, e.strategy).map((o) => o.id) : []));
  const JOB: Record<string, string> = {
    exec: "ceo:7",
    eng: "backend:7",
    marketing: "marketer:7",
    sales: "sales:7",
    finance: "accountant:7",
    people: "recruiter:7",
    legal: "lawyer:7",
    product: "pm:7",
    coo: "coo:7",
    security: "security:7",
  };
  const hire = (d: string) => {
    sessionStorage.setItem("sf.jobpos", JOB[d]);
    openDeep("team", { team: "hiring" });
  };
  const toggle = (id: string) => setPick((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= EXEC_PICK_MAX ? p : [...p, id]));
  return (
    <div className="stack" style={{ gap: 14 }}>
      {ceo && e?.strategy && (
        <div className="card stack" style={{ gap: 8 }}>
          <div className="row between">
            <h3>{tr("Strategy: {{title}}", { title: e.strategy.title })}</h3>
            <span className="small mute">
              {tr("set by {{name}} (CEO, management skill {{v1}})", { name: ceo.name, v1: Math.round(ceoSkill(ceo)) })}
            </span>
          </div>
          <p className="small">{tx(e.strategy.why)}</p>
          <div className="row small" style={{ gap: 14, flexWrap: "wrap" }}>
            <span title={tr("A weaker CEO misreads the numbers more often and drops more of the work")}>
              {tr("Judgement:")}{" "}
              <b>{ceoSkill(ceo) >= 80 ? "sharp" : ceoSkill(ceo) >= 60 ? "solid" : ceoSkill(ceo) >= 40 ? "patchy" : "shaky"}</b>{" "}
              {tr("· gets ≈{{v0}}% of planned steps done", { v0: Math.round(100 - (5 + 30 * (1 - ceoSkill(ceo) / 100))) })}
            </span>
            <span>
              {tr("Effect on everyone's output:")} <b className="good">+{((mgmtBoost(s) - 1) * 100).toFixed(1)}%</b>{" "}
              <span className="dim">{e.held ? tr("(strategy + an approved plan)") : tr("(half until a plan is approved)")}</span>
            </span>
            <label className="row" style={{ gap: 6 }}>
              <input type="checkbox" checked={!!e.delegate} onChange={(x) => dispatch({ t: "execDelegate", v: x.target.checked })} />{" "}
              {tr("Let {{v0}} approve and run each quarter's plan", { v0: ceo.name.split(" ")[0] })}
            </label>
          </div>
        </div>
      )}

      {hasExecTeam(s) && !e?.props.length && (
        <div className="card row between">
          <span className="small">{tr("No meeting yet this quarter.")}</span>
          <button className="btn primary" onClick={() => dispatch({ t: "execMeet" })}>
            {tr("Call the executive meeting")}
          </button>
        </div>
      )}

      {e && e.props.length > 0 && !e.held && (
        <div className="card stack" style={{ gap: 10 }}>
          <div className="row between">
            <h3>{tr("{{q}} executive meeting", { q: e.q })}</h3>
            <span className="small mute">
              {tr("{{length}}/{{max}} picked{{v1}} · focus beats doing everything", {
                max: EXEC_PICK_MAX,
                length: pick.length,
                v1: e.strategy ? tr(' · pre-picked to fit "{{title}}"', { title: e.strategy.title }) : "",
              })}
            </span>
          </div>
          <div className="grid g2">
            {e.props.map((o) => (
              <OkrCard key={o.id} s={s} o={o} sel={pick.includes(o.id)} toggle={() => toggle(o.id)} />
            ))}
          </div>
          <div className="row" style={{ gap: 8 }}>
            <button className="btn primary" disabled={!pick.length} onClick={() => dispatch({ t: "execPick", ids: pick })}>
              {tr("Approve the plan ({{length}})", { length: pick.length })}
            </button>
            <span className="tiny dim">
              {tr("Execs whose goals you skip every quarter feel unheard; goals hit (≥70%) lift their morale.")}
            </span>
          </div>
        </div>
      )}

      {e?.held && (
        <div className="card stack" style={{ gap: 10 }}>
          <div className="row between">
            <h3>{e.q} plan</h3>
            <div className="row" style={{ gap: 10 }}>
              <span className="small mute">{tr("Reviewed on the first day of next quarter · 70% is a good score")}</span>
              <button
                className="btn sm"
                title={tr("Rebuild each goal's steps from today's numbers (finished steps stay ticked)")}
                onClick={() => dispatch({ t: "execReplan" })}
              >
                {tr("Re-plan")}
              </button>
            </div>
          </div>
          <div className="grid g2">
            {e.props
              .filter((o) => e.picked.includes(o.id))
              .map((o) => (
                <OkrCard key={o.id} s={s} o={o} live />
              ))}
          </div>
        </div>
      )}

      <RelocReview s={s} />

      <div className="card stack" style={{ gap: 10 }}>
        <div className="row between">
          <h3>{tr("The executive team")}</h3>
          <span className="small mute">
            {tr("Every quarter they meet, propose goals with measurable targets, and you pick up to five (OKRs)")}
          </span>
        </div>
        <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
          {[me, ...team].map((p) => (
            <button key={p.id} className="gitem row" style={{ gap: 8, cursor: "pointer" }} onClick={() => openPerson(p.id)}>
              <Av p={p} plain />
              <div style={{ textAlign: "left" }}>
                <b>{p.founder ? tr("You") : p.name}</b>
                <div className="tiny mute">
                  {tr("{{v0}}{{v1}} · morale {{v2}}", {
                    v0: seatOf(p, s),
                    v1: p.founder && p.role !== "founder" ? tr(" (and your own role)") : "",
                    v2: Math.round(p.morale),
                  })}
                </div>
              </div>
            </button>
          ))}
        </div>
        {missing.length > 0 && (
          <div className="stack" style={{ gap: 6 }}>
            <span className="small mute">
              {tr("Seats a company of {{length}} usually has, and you don't yet:", { length: s.people.length })}
            </span>
            <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
              {missing.map((m) => (
                <button key={m.d} className="btn sm" onClick={() => hire(m.d)} title={tx(m.why)}>
                  {tr("Hire a {{seat}}", { seat: m.seat })}
                </button>
              ))}
            </div>
            {ceo && (
              <span className="tiny dim">
                {tr("Until then, {{v0}} covers", { v0: ceo.name.split(" ")[0] })} {missing.map((m) => m.seat).join(", ")}{" "}
                {tr("goals in the meetings.")}
              </span>
            )}
          </div>
        )}
        {!ceo && (
          <div className="row small" style={{ gap: 8 }}>
            <span className="mute">
              {tr(
                "You're the CEO. A hired CEO sets the strategy, chairs these meetings, covers missing seats, and can run the plan for you; you become Founder & Chair and keep your own role.",
              )}
            </span>
            <button className="btn sm" onClick={() => hire("exec")}>
              {tr("Hire a CEO")}
            </button>
          </div>
        )}
        {!hasExecTeam(s) && (
          <div className="alert tip">
            <div />
            <div>
              <b>{tr("No other executives yet")}</b>
              <p>
                {tr(
                  "You're the CEO. Executive meetings need one more executive: hire one, promote a manager to Executive, or take another seat yourself below (CTO, CMO, CFO…).",
                )}
              </p>
            </div>
          </div>
        )}
      </div>

      <div className="card stack" style={{ gap: 8 }}>
        <div className="row between">
          <h3>{tr("The C-suite seats")}</h3>
          <span className="small mute">{tr("You can hold any seat yourself; a hire in that seat takes it over")}</span>
        </div>
        <div className="grid g3">
          {SEATS.map(([d, seat, from]) => {
            const h = seatHolder(s, d),
              info = SEAT_INFO[d],
              mine = mySeat(s) === d,
              need = s.people.length >= from,
              st = seatStatus(s, d),
              facts = st.facts
                .filter((f) => f.k !== "staff")
                .map(seatFactLabel)
                .filter(Boolean);
            return (
              <div key={d} className="gitem stack" style={{ gap: 4, borderColor: mine ? "var(--acc)" : undefined }}>
                <div className="row between">
                  <b>{seat}</b>
                  <span className={"tiny " + (h.who ? "good" : need ? "warn" : "mute")}>
                    {h.you
                      ? mine
                        ? tr("you hold it")
                        : tr("you (acting)")
                      : h.who
                        ? h.who.name
                        : need
                          ? tr("vacant")
                          : tr("vacant · usual from {{from}} staff", { from })}
                  </span>
                </div>
                <span className="tiny mute">
                  {tr(info.name)}. {tr(info.is)}
                </span>
                <span className="tiny">
                  <b>{tr("In the game:")}</b> {tr(info.does)}
                </span>
                {h.who && (
                  <div className="stack" style={{ gap: 2 }}>
                    {d === "exec" && st.boostPct > 0 && (
                      <span className="tiny good">
                        {tr("Active now: +{{pct}}% output for {{n}} people.", {
                          pct: st.boostPct,
                          n: st.facts.find((f) => f.k === "staff")?.v ?? 0,
                        })}
                      </span>
                    )}
                    {d !== "exec" && d !== "coo" && st.boostPct > 0 && (
                      <span className="tiny good">
                        {(st.facts.find((f) => f.k === "staff")?.v ?? 0) > 0
                          ? tr("Active now: +{{pct}}% output for {{n}} people in the department.", {
                              pct: st.boostPct,
                              n: st.facts.find((f) => f.k === "staff")?.v ?? 0,
                            })
                          : tr("Active now: +{{pct}}% output boost; no department staff to boost yet.", { pct: st.boostPct })}
                      </span>
                    )}
                    {facts.length > 0 && (
                      <span className="tiny mute" style={{ lineHeight: 1.35 }}>
                        {facts.join(" · ")}
                      </span>
                    )}
                    {d === "security" && (st.facts.find((f) => f.k === "staff")?.v ?? 0) === 0 && (
                      <span className="tiny warn">
                        {tr("No security engineers yet: the seat proposes the hire, but no security work happens until one joins.")}
                      </span>
                    )}
                  </div>
                )}
                {!h.who && (
                  <span className="tiny warn">
                    <b>{tr("Without one:")}</b> {tr(info.lack)}
                  </span>
                )}
                <div className="row" style={{ gap: 6, marginTop: 2 }}>
                  {!h.who || h.you
                    ? mine
                      ? d !== "exec" && (
                          <button className="btn sm ghost" onClick={() => dispatch({ t: "mySeat", d: ceo ? null : "exec" })}>
                            {tr("Step down")}
                          </button>
                        )
                      : !(d === "exec" && ceo) && (
                          <button className="btn sm ghost" onClick={() => dispatch({ t: "mySeat", d })}>
                            {tr("Take this seat")}
                          </button>
                        )
                    : null}
                  {(!h.who || h.you) && !(d === "exec" && ceo) && (
                    <button className="btn sm" onClick={() => hire(d)}>
                      {tr("Hire")}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        <span className="tiny dim">
          {tr(
            'You hold one seat at a time. As CEO you set the goals yourself. In another seat you propose that domain\'s goals, and your leadership skill lifts that department like a hired C-level would ({{v0}}/100). Taking a non-CEO seat makes you "Founder & CTO" (or whichever) and opens the quarterly meeting even with no hires.',
            { v0: Math.round(me.lead ?? 0) },
          )}
        </span>
      </div>

      {e && e.hist.length > 0 && (
        <div className="card pad0">
          <div style={{ padding: "10px 12px" }}>
            <h3>{tr("Past quarters")}</h3>
          </div>
          <SortableTable className="table">
            <thead>
              <tr>
                <th>{tr("Quarter")}</th>
                <th>{tr("Goals")}</th>
                <th className="r">{tr("Score")}</th>
              </tr>
            </thead>
            <tbody>
              {e.hist.map((h) => (
                <tr key={h.q}>
                  <td className="num">{h.q}</td>
                  <td className="small">
                    {h.okrs.map((o) => (
                      <div key={o.id}>
                        {o.seat}: {tx(o.title)} ·{" "}
                        <span className={(o.score ?? 0) >= 0.7 ? "good" : (o.score ?? 0) < 0.3 ? "bad" : "warn"}>
                          {Math.round((o.score ?? 0) * 100)}%
                        </span>{" "}
                        <span className="dim">({fmtOkr(o, o.end ?? 0)})</span>
                      </div>
                    ))}
                  </td>
                  <td className={"r num " + (h.avg >= 0.7 ? "good" : h.avg < 0.4 ? "bad" : "")}>
                    <b>{Math.round(h.avg * 100)}%</b>
                    {h.misread && (
                      <div className="tiny warn" style={{ fontWeight: 400 }}>
                        {tr("focus off: {{misread}}", { misread: h.misread })}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </SortableTable>
        </div>
      )}
    </div>
  );
}
