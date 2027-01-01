import { say } from "../../i18n/messages";
import { SortableTable } from "../SortableTable";
import type { AdvisorFinding } from "../../engine/advisor";
import { cantAfford, goalPace, planCoverage, planSize, problems, seatWorries, solvedBy } from "../../engine/planning";
import { runway } from "../../engine/forecast";
import { tr, tx } from "../../i18n";
import { fmtK, person } from "../../engine/core";
import { books } from "../../engine/ledger";
// [M113] Leadership: your C-levels, the quarterly executive meeting, the quarter's OKRs and past reviews.
import { useState } from "react";
import { dispatch } from "../store";
import type { GameState } from "../../engine";
import {
  progress,
  okrWhere,
  seatOf,
  agenda,
  goalNow,
  stepsNow,
  fmtOkr,
  ceoOf,
  chiefs,
  SEATS,
  SEAT_INFO,
  seatHolder,
  judgement,
  EXEC_PICK_MAX,
  type Okr,
} from "../../engine/exec";
import { fmt$ } from "../../engine";
import { directorStatus, seatStatus, type SeatFact } from "../../engine/seatStatus";
import { Cuts, CutsCard } from "../Layoffs";
import { openDeep } from "../kit";
import { Av, Pill } from "../kit";
import { openPerson } from "../face";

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

/** The post for each seat, as the hiring form names it. */
export const JOB: Record<string, string> = {
  exec: "ceo:7",
  eng: "backend:7",
  marketing: "marketer:7",
  sales: "sales:7",
  finance: "accountant:7",
  people: "recruiter:7",
  legal: "lawyer:7",
  product: "pm:7",
  coo: "coo:7",
  cso: "cso:7",
  security: "security:7",
};
/** Opens the hiring screen on the post for a seat. */
export const hire = (d: string) => {
  sessionStorage.setItem("sf.jobpos", JOB[d]);
  openDeep("team", { team: "hiring" });
};
const seatName = (d: string) => SEATS.find((x) => x[0] === d)?.[1] ?? "CEO";
const goFinding = (f: AdvisorFinding) => {
  const [screen, tab] = (f.go ?? "company:advisor").split(":");
  openDeep(screen, tab ? { [screen.startsWith("sub?") ? "arm" : screen]: tab } : {});
};

/** A goal's steps: who does each one, what is done and what waits for you. */
function Steps({ s, o, live }: { s: GameState; o: Okr; live?: boolean }) {
  const [cuts, setCuts] = useState(false);
  if (!o.steps?.length) return null;
  const steps = stepsNow(s, o),
    saves = steps.reduce((a, x) => a + (x.done ? 0 : (x.st.save ?? 0)), 0);
  return (
    <div className="stack" style={{ gap: 6 }}>
      {saves > 0 && <span className="tiny good">{tr("Saves up to {{v0}}/month", { v0: fmt$(saves) })}</span>}
      {steps.map(({ st, done: ok, who: [ex, back], chance, hires }) => {
        const gap = st.key.startsWith("nav:costgap");
        return (
          <div key={st.id} className="planstep small">
            {live && (
              <input
                type="checkbox"
                checked={ok}
                aria-label={say(st.l)}
                title={ok ? tr("Untick") : tr("Mark as done")}
                onChange={(x) => dispatch({ t: "okrMark", okr: o.id, step: st.id, v: x.target.checked })}
              />
            )}
            <div>
              <span className={ok ? "faded" : undefined} style={{ textDecoration: ok ? "line-through" : undefined }}>
                {say(st.l)}
              </span>
              {hires && (
                <span className="tiny dim">
                  {" "}
                  {tr("· {{hired}} hired, {{open}} posted of {{n}}", { hired: hires[0], open: hires[1], n: st.key.split(":")[2] })}
                </span>
              )}
              {st.save ? <span className="good tiny"> {tr("−{{v0}}/mo", { v0: fmt$(st.save) })}</span> : null}
              {!ok && (
                <span
                  className={"planwho tiny " + (ex ? "good" : "warn")}
                  title={
                    ex
                      ? tr("About {{v0}}% likely to get it done at each weekly try", { v0: Math.round(chance * 100) })
                      : tr("Needs your decision")
                  }
                >
                  {ex ? `${ex.name.split(" ")[0]} · ${seatOf(ex, s) ?? tr("director")}` : tr("You")}
                </span>
              )}
              {!ok && back && <span className="tiny dim"> {tr("· backed up by {{who}}", { who: back.name.split(" ")[0] })}</span>}
              {ok && st.by && <span className="tiny dim"> {tr("· done by {{by}}", { by: tx(st.by) })}</span>}
              <div className="tiny mute">{say(st.why)}</div>
              {st.hold && !ok && <div className="tiny warn">{tr("On hold: {{why}}.", { why: say(st.hold) })}</div>}
              {st.fail && !ok && <div className="tiny warn">{tr("Tried: {{fail}}.", { fail: say(st.fail) })}</div>}
            </div>
            {live && !ok && (st.act || st.go) && (
              <div className="row" style={{ gap: 6 }}>
                {st.go && (
                  <button
                    type="button"
                    className="btn sm ghost"
                    onClick={() => (gap ? setCuts(true) : openDeep(st.go![0], st.go![1] ?? {}))}
                  >
                    {gap ? tr("Staff cuts…") : tr("Open")}
                  </button>
                )}
                {st.act && (
                  <button type="button" className="btn sm" onClick={() => dispatch({ t: "okrStep", okr: o.id, step: st.id })}>
                    {tr("Do it")}
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })}
      {cuts && <Cuts s={s} close={() => setCuts(false)} />}
    </div>
  );
}

/** [#357] The directors: who stands behind each chief, and what they do in this quarter's plan. */
function Directors({ s }: { s: GameState }) {
  const list = directorStatus(s);
  if (!list.length) return null;
  return (
    <div className="card stack" style={{ gap: 10 }}>
      <div className="row between wrap">
        <h3>{tr("Directors")}</h3>
        <span className="small mute">{tr("They do the plan's steps when there is no chief, and try again when a chief fails.")}</span>
      </div>
      <div className="seats">
        {list.map((d) => {
          const who = person(s, d.who ?? "");
          return (
            <div key={d.org} className={"gitem stack seatcard" + (who ? "" : " free")} style={{ gap: 6 }}>
              <div className="row" style={{ gap: 8 }}>
                {who ? <Av p={who} /> : <span className="seatfree" aria-hidden="true" />}
                <div>
                  <b>{tx(d.name)}</b>
                  <div className="tiny mute">{who ? who.name : tr("No director")}</div>
                </div>
              </div>
              <span className="tiny mute">{tr("Teams: {{n}} · people: {{m}}", { n: d.teams, m: d.people })}</span>
              {who ? (
                <>
                  <span className="small">
                    {d.chief
                      ? tr("Backs up the {{seat}}", { seat: d.seat })
                      : tr("Does the {{seat}}'s steps: that seat is empty", { seat: d.seat })}
                  </span>
                  <span className="tiny mute">{tr("Plan steps: {{open}} open, {{done}} done", { open: d.open, done: d.done })}</span>
                </>
              ) : (
                <>
                  <span className="tiny warn">
                    {tr(
                      "Work is shared out monthly instead of weekly, nobody moves people between its teams, and no one backs up the {{seat}}.",
                      {
                        seat: d.seat,
                      },
                    )}
                  </span>
                  <button type="button" className="btn sm ghost" onClick={() => openDeep("team", { team: "orgs" })}>
                    {tr("Choose a director")}
                  </button>
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** The problems a goal answers, as tags. */
const Solves = ({ s, o }: { s: GameState; o: Okr }) => (
  <>
    {solvedBy(s, o)
      .slice(0, 3)
      .map((f) => (
        <Pill key={f.id} k={f.severity === "critical" ? "bad" : "warn"}>
          {tr("Solves: {{v0}}", { v0: say(f.title) })}
        </Pill>
      ))}
  </>
);

/** A proposal in the meeting: one line to choose from, the plan behind it a click away. */
function Proposal({ s, o, on, toggle, fits }: { s: GameState; o: Okr; on: boolean; toggle: () => void; fits: boolean }) {
  return (
    <div className={"goalrow" + (on ? " on" : "")}>
      <label>
        <input type="checkbox" checked={on} onChange={toggle} />
        <span>
          <b>{say(o.title)}</b>
          <span className="small mute num">
            {tr("Now {{v0}} → target {{v1}}", { v0: fmtOkr(o, goalNow(s, o).now), v1: fmtOkr(o, o.target) })}
          </span>
        </span>
      </label>
      <div className="row wrap" style={{ gap: 6 }}>
        <Solves s={s} o={o} />
        {fits && <Pill k="info">{tr("Fits the focus")}</Pill>}
        {cantAfford(s, o) && <Pill k="bad">{tr("Costs money you don't have")}</Pill>}
      </div>
      <details>
        <summary className="small">{tr("Why, and how. Steps: {{n}}", { n: o.steps?.length ?? 0 })}</summary>
        <div className="stack" style={{ gap: 8, paddingTop: 6 }}>
          <span className="small mute">{say(o.why)}</span>
          <Steps s={s} o={o} />
        </div>
      </details>
    </div>
  );
}

/** What the plan deals with and what it leaves alone. */
function Coverage({ s, goals }: { s: GameState; goals: Okr[] }) {
  const list = planCoverage(s, goals);
  if (!list.length) return <span className="small good">{tr("The advisor sees no urgent problem.")}</span>;
  return (
    <ul className="covers">
      {list.slice(0, 8).map(({ f, by }) => (
        <li key={f.id} className={by ? "good" : f.severity === "critical" ? "bad" : "mute"}>
          <span aria-hidden="true">{by ? "✓" : f.severity === "critical" ? "!" : "–"}</span>
          <span>
            <button type="button" className="alink small" onClick={() => goFinding(f)}>
              {say(f.title)}
            </button>
            <span className="tiny mute">
              {by
                ? tr("covered by {{who}}", {
                    who: by.seat === "CEO" && s.people.find((p) => p.founder)?.id === by.who ? tr("you") : by.seat,
                  })
                : f.severity === "critical"
                  ? tr("critical, and not in the plan")
                  : tr("not in the plan")}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}

/** [#374] Goals that pull in opposite directions, and which one the strategist would keep. You decide. */
function Clashes({ s }: { s: GameState }) {
  const list = progress(s).clashes,
    who = seatHolder(s, "cso").who,
    goal = (id: string) => s.exec?.props.find((o) => o.id === id);
  if (!list.length || !who) return null;
  return (
    <section className="stack" style={{ gap: 8 }} aria-label={tr("Goals that pull in opposite directions")} data-clashes>
      <b>{tr("Goals that pull in opposite directions")}</b>
      {list.map((c) => {
        const [a, b, pick] = [goal(c.a), goal(c.b), goal(c.pick)];
        if (!a || !b || !pick) return null;
        return (
          <div key={c.a + c.b} className="row" style={{ gap: 8, alignItems: "flex-start", flexWrap: "nowrap" }}>
            <Av p={who} />
            <div className="stack small" style={{ gap: 2 }}>
              <span>{tr("{{a}} ({{x}}) against {{b}} ({{y}})", { a: say(a.title), x: a.seat, b: say(b.title), y: b.seat })}</span>
              <span>
                <b>{tr("{{name}} would keep: {{goal}}", { name: who.name, goal: say(pick.title) })}</b>
              </span>
              <span className="mute">{say(c.why)}</span>
            </div>
          </div>
        );
      })}
    </section>
  );
}

function Meeting({ s }: { s: GameState }) {
  const e = s.exec!,
    round = `${e.q} ${e.strategy?.focus} ${e.props.length}`,
    [own, setOwn] = useState<{ round: string; ids: string[] } | null>(null),
    changed = own?.round === round, // a new focus brings new goals: start again from its recommendation
    pick = changed ? own.ids.filter((id) => e.props.some((o) => o.id === id)) : agenda(s).recommended,
    setPick = (ids: string[]) => setOwn({ round, ids }),
    worries = seatWorries(s),
    chosen = e.props.filter((o) => pick.includes(o.id)),
    size = planSize(s),
    who = [...new Set(e.props.map((o) => o.who))].map((id) => s.people.find((p) => p.id === id)).filter((p) => !!p),
    left = who.filter((p) => !p.founder && !chosen.some((o) => o.who === p.id)),
    toggle = (id: string) =>
      setPick(pick.includes(id) ? pick.filter((x) => x !== id) : pick.length >= EXEC_PICK_MAX ? pick : [...pick, id]);
  return (
    <div className="card stack" style={{ gap: 12 }}>
      <div className="row between wrap">
        <h3>{tr("{{q}} executive meeting", { q: e.q })}</h3>
        <span className="small mute">{tr("Each chief brings their goals. Choose what the quarter is about.")}</span>
      </div>
      <Clashes s={s} />
      <div className="board">
        <div className="stack" style={{ gap: 14 }}>
          {who.map((p) => {
            const mine = e.props.filter((o) => o.who === p.id),
              seat = SEATS.find(([d]) => seatHolder(s, d).who?.id === p.id)?.[0],
              w = seat ? worries.get(seat) : undefined;
            return (
              <section key={p.id} className="stack" style={{ gap: 6 }}>
                <div className="row" style={{ gap: 8 }}>
                  <Av p={p} />
                  <div>
                    <b>{p.founder ? tr("You") : p.name}</b> <span className="small mute">{seatOf(p, s)}</span>
                    {w && <div className="small mute">{tr("Biggest worry: {{v0}}", { v0: say(w.title) })}</div>}
                  </div>
                </div>
                <div className="goalrows">
                  {mine.map((o) => (
                    <Proposal
                      key={o.id}
                      s={s}
                      o={o}
                      on={pick.includes(o.id)}
                      toggle={() => toggle(o.id)}
                      fits={!!e.strategy?.kinds.includes(o.kind)}
                    />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
        <aside className="planside stack" aria-label={tr("The plan so far")}>
          <div className="row between">
            <b>{tr("The plan")}</b>
            <span className="small num">{tr("{{n}} of {{max}} goals", { n: pick.length, max: EXEC_PICK_MAX })}</span>
          </div>
          {chosen.length ? (
            <ol className="planlist small">
              {chosen.map((o) => (
                <li key={o.id}>{say(o.title)}</li>
              ))}
            </ol>
          ) : (
            <span className="small mute">{tr("Tick the goals you want.")}</span>
          )}
          {pick.length > size && (
            <span className="small warn">
              {runway(s) < 6
                ? tr("Money is short: three goals at most get done.")
                : tr("The last two plans fell short: three goals get done more often than five.")}
            </span>
          )}
          {left.length > 0 && chosen.length > 0 && (
            <span className="tiny mute">
              {tr("Nothing from {{who}}. Left out two quarters running, a chief loses morale.", {
                who: left.map((p) => p.name.split(" ")[0]).join(", "),
              })}
            </span>
          )}
          <b className="small">{tr("Problems it solves")}</b>
          <Coverage s={s} goals={chosen} />
          <button type="button" className="btn primary" disabled={!pick.length} onClick={() => dispatch({ t: "execPick", ids: pick })}>
            {tr("Approve the plan ({{length}})", { length: pick.length })}
          </button>
          {changed && (
            <button type="button" className="btn sm ghost" onClick={() => setOwn(null)}>
              {tr("Back to the recommended plan")}
            </button>
          )}
        </aside>
      </div>
    </div>
  );
}

const PACE: Record<ReturnType<typeof goalPace>["k"], [string, string, string]> = {
  done: ["good", "Done well", "var(--good)"],
  early: ["", "Just started", "var(--cyan)"],
  ok: ["good", "On pace", "var(--good)"],
  behind: ["warn", "Behind", "var(--warn)"],
};
export const leadershipLabels = () => [
  tr("Done well"),
  tr("Just started"),
  tr("On pace"),
  tr("Behind"),
  tr("sharp"),
  tr("solid"),
  tr("patchy"),
  tr("shaky"),
];

/** A goal under way: how far, how far it should be by now, and the next thing to do. */
function LiveGoal({ s, o }: { s: GameState; o: Okr }) {
  const v = goalNow(s, o).now,
    p = goalPace(s, o),
    [k, l, c] = PACE[p.k],
    w = okrWhere(o),
    who = s.people.find((x) => x.id === o.who),
    done = stepsNow(s, o).filter((x) => x.done).length;
  return (
    <div className="gitem stack livegoal" style={{ gap: 8 }}>
      <div className="row between" style={{ alignItems: "flex-start", flexWrap: "nowrap" }}>
        <b>{say(o.title)}</b>
        <Pill k={k}>{tr(l)}</Pill>
      </div>
      <div
        className="pacebar"
        role="img"
        aria-label={tr("{{v0}}% done; on pace would be {{v1}}%", { v0: Math.round(p.score * 100), v1: Math.round(p.due * 100) })}
      >
        <i style={{ width: `${Math.round(p.score * 100)}%`, background: c }} />
        <em style={{ left: `${Math.round(p.due * 100)}%` }} />
      </div>
      <div className="row between small">
        <span className="num">
          {fmtOkr(o, v)} / {fmtOkr(o, o.target)}
        </span>
        <b className="num">{Math.round(p.score * 100)}%</b>
      </div>
      <div className="tiny mute">{tr("Plan start {{v0}} → target {{v1}}", { v0: fmtOkr(o, o.base), v1: fmtOkr(o, o.target) })}</div>
      {(v - o.base) * o.dir < 0 && (
        <div className="tiny bad">
          {tr("Behind the starting point ({{v0}}): progress stays at 0% until it recovers.", { v0: fmtOkr(o, o.base) })}
        </div>
      )}
      <div className="row between small mute">
        <span>{who ? (who.founder ? tr("You") : `${who.name.split(" ")[0]} · ${o.seat}`) : o.seat}</span>
        <button
          type="button"
          className="alink small"
          title={tr("Where this number is tracked: {{l}}", { l: w.l })}
          onClick={() => openDeep(w.go, w.tabs, w.prod)}
        >
          {tr("See it in {{l}} →", { l: w.l })}
        </button>
      </div>
      {o.kind === "profit" && (
        <div className="tiny stack" style={{ gap: 2 }}>
          {books(s).months.map((x) => {
            return (
              <div key={x.label}>
                <span className={x.profit > 0 ? "good" : "bad"}>
                  {x.profit > 0 ? "✓" : "✗"} {tx(x.label)}: {x.profit >= 0 ? "+" : "−"}
                  {fmtK(Math.abs(x.profit))}
                </span>
                {x.profit <= 0 && x.oneOff > 0 && (
                  <span className="mute">
                    {" "}
                    {tr("· one-offs {{v0}} (", { v0: fmtK(x.oneOff) })}
                    {x.top.map(([l, v]) => `${tx(l)} ${fmtK(v)}`).join(", ")}){x.without > 0 ? tr(": without them it was profitable") : ""}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}
      <details open={p.k === "behind"}>
        <summary className="small">{tr("Steps: {{n}} of {{total}} done", { n: done, total: o.steps?.length ?? 0 })}</summary>
        <div className="stack" style={{ gap: 6, paddingTop: 6 }}>
          <span className="tiny mute">{say(o.why)}</span>
          <Steps s={s} o={o} live />
          {(o.extra ?? 0) > 0 && (
            <span className="tiny info">{tr("New ideas since the plan was set: {{n}}. Press Re-plan to add them.", { n: o.extra })}</span>
          )}
        </div>
      </details>
    </div>
  );
}

/** One chair at the table: who sits there, what worries them, what the seat changes. */
function Seat({ s, d, w }: { s: GameState; d: string; w?: AdvisorFinding }) {
  const seat = seatName(d),
    from = chiefs(s).from[d],
    h = seatHolder(s, d),
    info = SEAT_INFO[d],
    ceo = ceoOf(s),
    mine = chiefs(s).mine === d,
    need = chiefs(s).missing.includes(d),
    st = seatStatus(s, d),
    n = st.facts.find((f) => f.k === "staff")?.v ?? 0,
    facts = st.facts
      .filter((f) => f.k !== "staff")
      .map(seatFactLabel)
      .filter(Boolean),
    free = !h.who || h.you;
  return (
    <div className={"gitem stack seatcard" + (h.who ? "" : need ? " wanted" : " free")}>
      <div className="row" style={{ gap: 8, alignItems: "flex-start" }}>
        {h.who ? <Av p={h.who} /> : <span className="seatfree" aria-hidden="true" />}
        <div style={{ flex: 1 }}>
          <b>{seat}</b>
          <div className={"tiny " + (h.who ? "mute" : need ? "warn" : "mute")}>
            {h.who && !h.you ? (
              <button type="button" className="alink tiny" onClick={() => openPerson(h.who!.id)}>
                {tr("{{name}} · morale {{v0}}", { name: h.who.name, v0: Math.round(h.who.morale) })}
              </button>
            ) : h.you ? (
              mine ? (
                tr("you hold it")
              ) : (
                tr("you (acting)")
              )
            ) : need ? (
              tr("vacant")
            ) : (
              tr("vacant · usual from {{from}} staff", { from })
            )}
          </div>
        </div>
      </div>
      {w ? (
        <button type="button" className={"seatworry small " + (w.severity === "critical" ? "bad" : "warn")} onClick={() => goFinding(w)}>
          {say(w.title)}
        </button>
      ) : h.who ? (
        <span className="small good">{tr("Nothing urgent in this area.")}</span>
      ) : null}
      {h.who ? (
        <>
          {st.boostPct > 0 && (
            <span className="tiny good">
              {d === "exec"
                ? tr("Active now: +{{pct}}% output for {{n}} people.", { pct: st.boostPct, n })
                : d === "coo"
                  ? tr("Active now: +{{pct}}% output for {{n}} people in departments without a chief.", { pct: st.boostPct, n })
                  : n > 0
                    ? tr("Active now: +{{pct}}% output for {{n}} people in the department.", { pct: st.boostPct, n })
                    : tr("Active now: +{{pct}}% output boost; no department staff to boost yet.", { pct: st.boostPct })}
            </span>
          )}
          {facts.length > 0 && <span className="tiny mute">{facts.join(" · ")}</span>}
          {d === "security" && n === 0 && (
            <span className="tiny warn">
              {tr("No security engineers yet: the seat proposes the hire, but no security work happens until one joins.")}
            </span>
          )}
        </>
      ) : (
        <span className={"tiny " + (need ? "warn" : "mute")}>
          <b>{tr("Without one:")}</b> {tr(info.lack)}
        </span>
      )}
      <details>
        <summary className="tiny">{tr("What a {{seat}} does", { seat })}</summary>
        <p className="tiny mute" style={{ margin: "4px 0 0" }}>
          {tr(info.name)}. {tr(info.is)} <b>{tr("In the game:")}</b> {tr(info.does)}
        </p>
      </details>
      {free && !(d === "exec" && ceo) && (
        <div className="row" style={{ gap: 6 }}>
          {mine ? (
            d !== "exec" && (
              <button type="button" className="btn sm ghost" onClick={() => dispatch({ t: "mySeat", d: ceo ? null : "exec" })}>
                {tr("Step down")}
              </button>
            )
          ) : (
            <button
              type="button"
              className="btn sm ghost"
              onClick={() => (d === "cso" ? openDeep("company", { company: "advisor" }) : dispatch({ t: "mySeat", d }))}
            >
              {d === "cso" ? tr("See your options") : tr("Take this seat")}
            </button>
          )}
          <button type="button" className="btn sm" onClick={() => hire(d)}>
            {tr("Hire a {{seat}}", { seat: seatName(d) })}
          </button>
        </div>
      )}
    </div>
  );
}

export function Leadership({ s }: { s: GameState }) {
  const [cuts, setCuts] = useState(false);
  const e = s.exec,
    ceo = ceoOf(s),
    judges = chiefs(s).ceo?.[1] ?? 0,
    me = s.people.find((p) => p.founder)!,
    worries = seatWorries(s),
    critical = problems(s).filter((f) => f.severity === "critical").length,
    live = e?.held ? e.props.filter((o) => e.picked.includes(o.id)) : [],
    pace = live.map((o) => goalPace(s, o)),
    behind = pace.filter((p) => p.k === "behind").length,
    left = runway(s),
    choosing = !!e && !e.held && e.props.length > 0,
    options = choosing && !ceo ? agenda(s).focus : [],
    seats = SEATS.map(([d]) => d),
    needed = chiefs(s).missing,
    // filled seats first, then the ones a company this size needs
    order = [...seats].sort((a, b) => rank(a) - rank(b));
  function rank(d: string) {
    return seatHolder(s, d).who ? 0 : needed.includes(d) ? 1 : 2;
  }
  return (
    <div className="stack" style={{ gap: 14 }}>
      {chiefs(s).team ? (
        <div className="card boardhero">
          <div className="stack" style={{ gap: 6 }}>
            <span className="eyebrow">{tr("Focus of {{q}}", { q: e?.q || tr("the quarter") })}</span>
            <h2>{e?.strategy ? say(e.strategy.title) : tr("No focus yet")}</h2>
            <p className="small mute">
              {e?.strategy ? say(e.strategy.why) : tr("Call the meeting: the chiefs bring their goals and you set the focus.")}
            </p>
            {ceo && e?.strategy && (
              <div className="row small wrap" style={{ gap: 14 }}>
                <span title={tr("A weaker CEO misreads the numbers more often and drops more of the work")}>
                  {tr("Set by {{name}}, CEO. Judgement: {{v0}} ({{v1}}/100)", {
                    name: ceo.name,
                    v0: tr(judgement(judges)),
                    v1: Math.round(judges),
                  })}
                </span>
                <span>
                  {tr("Effect on everyone's output:")} <b className="good">+{seatStatus(s, "exec").boostPct.toFixed(1)}%</b>{" "}
                  {!e.held && <span className="mute">{tr("(half until a plan is approved)")}</span>}
                </span>
                <label className="row" style={{ gap: 6 }}>
                  <input type="checkbox" checked={!!e.delegate} onChange={(x) => dispatch({ t: "execDelegate", v: x.target.checked })} />{" "}
                  {tr("Let {{v0}} approve and run each quarter's plan", { v0: ceo.name.split(" ")[0] })}
                </label>
              </div>
            )}
            {options.length > 1 && (
              <div className="stack" style={{ gap: 6 }}>
                <span className="small">{tr("You're the CEO: choose the focus. The first one is what the numbers call for.")}</span>
                <div className="row wrap" style={{ gap: 6 }}>
                  {options.map((x) => (
                    <button
                      key={x.focus}
                      type="button"
                      className="chip"
                      aria-pressed={x.focus === e?.strategy?.focus}
                      title={say(x.why)}
                      onClick={() => dispatch({ t: "execFocus", focus: x.focus })}
                    >
                      {say(x.title)}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
          <dl className="boardfacts">
            <div>
              <dt>{tr("Runway")}</dt>
              <dd className={left < 6 ? "bad" : left < 12 ? "warn" : "good"}>
                {left === Infinity ? "∞" : left > 120 ? tr("10+ yrs") : tr("{{n}} mo", { n: left.toFixed(1) })}
              </dd>
            </div>
            {live.length > 0 ? (
              <>
                <div>
                  <dt>{tr("Plan score")}</dt>
                  <dd>{Math.round((pace.reduce((a, p) => a + p.score, 0) / pace.length) * 100)}%</dd>
                </div>
                <div>
                  <dt>{tr("Goals behind")}</dt>
                  <dd className={behind ? "warn" : "good"}>
                    {behind} / {live.length}
                  </dd>
                </div>
                <div>
                  <dt>{tr("Review in")}</dt>
                  <dd>{tr("{{n}} days", { n: pace[0].daysLeft })}</dd>
                </div>
              </>
            ) : (
              <div>
                <dt>{tr("Urgent problems")}</dt>
                <dd className={critical ? "bad" : "good"}>{critical}</dd>
              </div>
            )}
          </dl>
        </div>
      ) : (
        <div className="alert tip">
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

      {chiefs(s).team && !e?.props.length && (
        <div className="card row between">
          <span className="small">{tr("No meeting yet this quarter.")}</span>
          <button type="button" className="btn primary" onClick={() => dispatch({ t: "execMeet" })}>
            {tr("Call the executive meeting")}
          </button>
        </div>
      )}
      {choosing && <Meeting s={s} />}

      {live.length > 0 && (
        <div className="card stack" style={{ gap: 12 }}>
          <div className="row between wrap">
            <h3>{tr("{{q}} plan", { q: e!.q })}</h3>
            <div className="row" style={{ gap: 10 }}>
              <span className="small mute">{tr("70% is a good score. The mark on each bar is where it should be by now.")}</span>
              <button
                type="button"
                className="btn sm"
                title={tr("Rebuild each goal's steps from today's numbers (finished steps stay ticked)")}
                onClick={() => dispatch({ t: "execReplan" })}
              >
                {tr("Re-plan")}
              </button>
            </div>
          </div>
          <div className="plangrid">
            {live.map((o) => (
              <LiveGoal key={o.id} s={s} o={o} />
            ))}
          </div>
          <details>
            <summary className="small">
              {tr("Problems today: {{n}} covered by the plan, {{m}} not", {
                n: planCoverage(s, live).filter((x) => x.by).length,
                m: planCoverage(s, live).filter((x) => !x.by).length,
              })}
            </summary>
            <Coverage s={s} goals={live} />
          </details>
        </div>
      )}

      <CutsCard s={s} open={() => setCuts(true)} />
      {cuts && <Cuts s={s} close={() => setCuts(false)} />}

      <div className="card stack" style={{ gap: 10 }}>
        <div className="row between wrap">
          <h3>{tr("The executive team")}</h3>
          <span className="small mute">{tr("You can hold one seat yourself; a hire in that seat takes it over")}</span>
        </div>
        <div className="seats">
          {order.map((d) => (
            <Seat key={d} s={s} d={d} w={worries.get(d)} />
          ))}
        </div>
        <span className="tiny mute">
          {tr(
            "In a seat other than CEO you propose that area's goals, and your leadership ({{v0}}/100) lifts the department like a hired chief would. A hired CEO sets the focus, covers empty seats and can run the plan; you become Founder & Chair.",
            { v0: Math.round(me.lead ?? 0) },
          )}
        </span>
      </div>

      <Directors s={s} />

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
                        {o.seat}: {say(o.title)} ·{" "}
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
                        {tr("focus off: {{misread}}", { misread: say(h.misread) })}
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
