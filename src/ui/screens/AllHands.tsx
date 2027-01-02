import { say } from "../../i18n/messages";
import { teamLabel } from "../../engine/teamNames";
import { groupSubHeads } from "../../engine/outsourcing";
import { numLoc } from "../../engine/core";
import { tr, tx } from "../../i18n";
// [M120] Company → All hands: the quarter in one page, plus company events.
import { useState, type ReactNode } from "react";
import { fmt$, fmtK, fmtN, year, type GameState } from "../../engine";
import { dispatch } from "../store";
import { promises } from "../../engine/meeting";
import { MeetingLive } from "../MeetingLive";
import { allHands, quarters, MEDAL, medalLabel, topPct, type QReport } from "../../engine/allhands";
import { fmtOkr, SEAT_INFO } from "../../engine/exec";
import { person as personOf } from "../../engine/core";
import { EVENTS, events, type EventKind } from "../../engine/events";
import { companyPulse, pulseSections, type PulseKind } from "../../engine/pulse";
import { shortDate } from "../../engine/core";
import { CNAME } from "../../engine/data/people";
import { cityById } from "../../engine/data/offices";
import { Av, Pill, openDeep, type Props } from "../kit";
import { Flag, openPerson } from "../face";
import { TeamPicker } from "../TeamPicker";
import { STAGES } from "../../engine/ranking";

const eventTeam = (s: GameState, id: string) => {
  const t = s.teams.find((x) => x.id === id);
  return t ? teamLabel(t) : tr("a team");
};
const delta = (a: number, b: number, money = false) => {
  if (!Number.isFinite(a) || !Number.isFinite(b) || (a === 0 && b === 0)) return null;
  const d = a - b,
    up = d >= 0;
  const t = b
    ? `${up ? "+" : "−"}${Math.abs(Math.round((d / Math.abs(b)) * 100))}%`
    : `${up ? "+" : "−"}${money ? fmtK(Math.abs(d)) : fmtN(Math.abs(d))}`;
  return <span className={"ahd " + (d === 0 ? "" : up ? "up" : "down")}>{d === 0 ? "±0" : t}</span>;
};
function Big({ l, v, d, sub, c }: { l: string; v: ReactNode; d?: ReactNode; sub?: ReactNode; c?: string }) {
  return (
    <div className="ahk">
      <span>{l}</span>
      <b style={{ color: c }}>{v}</b>
      <small>
        {d}
        {d && sub ? " " : ""}
        {sub}
      </small>
    </div>
  );
}
/** Revenue vs costs, month by month (paired bars). */
function MonthBars({ r }: { r: QReport }) {
  const m = r.monthly.length ? r.monthly : [{ l: "—", rev: 0, cost: 0 }];
  const hi = Math.max(1, ...m.flatMap((x) => [x.rev, x.cost]));
  return (
    <div className="ahbars">
      {m.map((x) => (
        <div key={x.l} className="ahbar">
          <div className="ahbarcol">
            <i style={{ height: `${(x.rev / hi) * 100}%`, background: "var(--good)" }} title={tr("Revenue {{v0}}", { v0: fmt$(x.rev) })} />
            <i style={{ height: `${(x.cost / hi) * 100}%`, background: "var(--bad)" }} title={tr("Costs {{v0}}", { v0: fmt$(x.cost) })} />
          </div>
          <small>{tx(x.l)}</small>
          <small className={x.rev - x.cost >= 0 ? "good" : "bad"}>
            {x.rev - x.cost >= 0 ? "+" : "−"}
            {fmtK(Math.abs(x.rev - x.cost))}
          </small>
        </div>
      ))}
      {r.live && r.monthly.length < 3 && (
        <div className="ahbar mute">
          <div className="ahbarcol" />
          <small>{tr("to come")}</small>
        </div>
      )}
    </div>
  );
}

/** [#248] Year-round pulse: rolling celebration hub of moments between quarterly all-hands.
 * Sliding sections keep one category in view at a time (new hires, anniversaries, promotions…) with
 * previous/next controls and section tabs. */
const PULSE_LABEL: Record<PulseKind, string> = {
  join: "New hires",
  tenure: "Anniversaries",
  promotion: "Promotions",
  medal: "Awards",
  launch: "Launches",
  client: "Client wins",
  funding: "Funding rounds",
  acquisition: "Acquisitions",
  stage: "Company milestones",
  event: "Celebrations",
};
function PulseHub({ s }: { s: GameState }) {
  const [days, setDays] = useState<30 | 90>(30);
  const [active, setActive] = useState<PulseKind | null>(null);
  const news = companyPulse(s, days);
  const sections = pulseSections(news.items);
  const current = sections.find((x) => x.kind === active) ?? sections[0];
  const idx = current ? sections.findIndex((x) => x.kind === current.kind) : 0;
  const go = (delta: number) => {
    const next = sections[idx + delta];
    if (next) setActive(next.kind);
  };
  return (
    <section className="card stack ahpulse" data-pulse="" aria-label={tr("Company pulse")}>
      <div className="row between" style={{ gap: 10, flexWrap: "wrap" }}>
        <div>
          <div className="eyebrow">{tr("Between all-hands")}</div>
          <h3 style={{ margin: "2px 0 0" }}>{tr("Company pulse")}</h3>
          <span className="small mute">{say(news.headline)}</span>
        </div>
        <div className="seg" role="group" aria-label={tr("Pulse period")}>
          {([30, 90] as const).map((d) => (
            <button key={d} aria-pressed={days === d} onClick={() => setDays(d)}>
              {d === 30 ? tr("Last 30 days") : tr("Last 90 days")}
            </button>
          ))}
        </div>
      </div>
      {current ? (
        <>
          <div className="ahpulsenav">
            <div className="row" style={{ gap: 6, flex: "none" }}>
              <button type="button" className="btn sm" disabled={idx <= 0} onClick={() => go(-1)} aria-label={tr("Previous section")}>
                ‹ {tr("Previous")}
              </button>
              <button
                type="button"
                className="btn sm"
                disabled={idx >= sections.length - 1}
                onClick={() => go(1)}
                aria-label={tr("Next section")}
              >
                {tr("Next")} ›
              </button>
            </div>
            <div className="ahpulsesections" role="group" aria-label={tr("Pulse sections")}>
              {sections.map((sec) => (
                <button
                  key={sec.kind}
                  type="button"
                  className="ahpulsesection"
                  aria-pressed={sec.kind === current.kind}
                  onClick={() => setActive(sec.kind)}
                >
                  <span aria-hidden="true">{sec.items[0]?.icon}</span>
                  {tr(PULSE_LABEL[sec.kind])}
                  <span className="ahpulsecount">{sec.items.length}</span>
                </button>
              ))}
            </div>
            <span className="small mute" aria-live="polite">
              {tr("Section {{current}} of {{total}}", { current: idx + 1, total: sections.length })}
            </span>
          </div>
          <section className="ahpulseslide" aria-label={tr(PULSE_LABEL[current.kind])} data-pulse-slide={current.kind}>
            <div className="row" style={{ gap: 8, alignItems: "center" }}>
              <h4 style={{ margin: 0 }}>
                <span aria-hidden="true">{current.items[0]?.icon}</span> {tr(PULSE_LABEL[current.kind])}
              </h4>
              <span className="small mute">{tr("{{n}} total", { n: current.items.length })}</span>
            </div>
            <div className="ahpulsegrid">
              {current.items.map((x) => {
                const p = x.personId ? s.people.find((q) => q.id === x.personId) : undefined;
                return (
                  <div key={x.id} className={"ahpulsecard " + x.kind}>
                    <span className="ahpulseic" aria-hidden="true">
                      {x.icon}
                    </span>
                    <div className="stack" style={{ gap: 2, minWidth: 0, flex: 1 }}>
                      <b>{say(x.title)}</b>
                      <span className="small muted">{say(x.detail)}</span>
                      <span className="tiny muted">{shortDate(s, x.day)}</span>
                    </div>
                    {p && (
                      <button type="button" className="btn sm ghost" onClick={() => openPerson(p.id)}>
                        {tr("Open")}
                      </button>
                    )}
                    {!p && x.productId && (
                      <button type="button" className="btn sm ghost" onClick={() => openDeep("products", {}, x.productId!)}>
                        {tr("Open")}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </>
      ) : (
        <p className="small mute" style={{ margin: 0 }}>
          {tr("No milestones in this window yet. The next launch, hire or win will show up here.")}
        </p>
      )}
    </section>
  );
}

/** [#415] What you promised in front of everybody. */
function Promises({ s }: { s: GameState }) {
  const all = promises(s);
  if (!all.length) return null;
  return (
    <section className="card">
      <h3>{tr("What you promised")}</h3>
      <ul className="plain stack" style={{ gap: 6 }}>
        {all.map((x) => (
          <li key={x.id} className="row between" style={{ gap: 12 }}>
            <span>{say(x.said)}</span>
            {x.kept == null ? (
              <Pill k="warn">{tr("Keep it by {{v0}}", { v0: shortDate(s, x.due) })}</Pill>
            ) : x.kept ? (
              <Pill k="good">{tr("Kept")}</Pill>
            ) : (
              <Pill k="bad">{tr("Broken")}</Pill>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function AllHands({ s }: Props) {
  const [live, setLive] = useState(false);
  const qs = quarters(s);
  const { quarter, glow, kinds } = events(s),
    hold = kinds.allhands,
    why = say(hold.why);
  const [q, setQ] = useState(qs.includes(quarter) ? quarter : qs[0]);
  const [team, setTeam] = useState(s.teams[0]?.id ?? "");
  const { report: r, prev, headlines, goals: G, notes, stars } = allHands(s, q),
    pi = qs.indexOf(q);
  const subHeads = groupSubHeads(s);
  const groups = [...new Set(stars.map((x) => x.group))];
  const person = (id: string) => s.people.find((p) => p.id === id);
  const held = (s.events ?? []).find((e) => e.k === "allhands" && e.q === q);
  const quits = r.leavers.filter((l) => l.kind === "resigned" || l.kind === "poached").length;
  const me = s.people.find((p) => p.founder)?.id;
  const recent = (s.events ?? []).slice(-6).reverse();
  return (
    <div className="stack ah">
      <section className="ahhero">
        <div>
          <div className="eyebrow">{tr("{{v0}} · all-hands", { v0: s.company?.name ?? tr("Your company") })}</div>
          <h2>
            {q}
            {r.live && <Pill k="acc">{tr("so far · day {{v0}}", { v0: r.to - r.from + 1 })}</Pill>}
          </h2>
          <span className="mute">
            {shortDate(s, r.from)} – {shortDate(s, r.to)}
            {prev ? tr(" · compared with {{q}}", { q: prev.q }) : ""}
          </span>
        </div>
        <div className="row" style={{ gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }}>
          <button className="btn sm" disabled={pi >= qs.length - 1} onClick={() => setQ(qs[pi + 1])}>
            ‹ {qs[pi + 1] ?? ""}
          </button>
          <select value={q} onChange={(e) => setQ(e.target.value)} aria-label={tr("Quarter")} style={{ width: 120 }}>
            {qs.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
          <button className="btn sm" disabled={pi <= 0} onClick={() => setQ(qs[pi - 1])}>
            {qs[pi - 1] ?? ""} ›
          </button>
          {q === quarter &&
            (held ? (
              <Pill k="good">{tr("Held on {{v0}}", { v0: shortDate(s, held.day) })}</Pill>
            ) : (
              <>
                <button
                  className="btn sm"
                  disabled={!!why}
                  title={why || tr("Share this with everyone: {{v0}}, morale up to +2", { v0: fmt$(hold.cost) })}
                  onClick={() => dispatch({ t: "holdEvent", k: "allhands" } as never)}
                >
                  {tr("Hold it quickly")}
                </button>
                <button
                  className="btn sm pri"
                  disabled={!!why}
                  title={why || tr("On stage, with questions: morale from −4 to +3, and promises to keep")}
                  onClick={() => setLive(true)}
                >
                  {tr("Hold the all-hands")}
                </button>
              </>
            ))}
          {!live && s.meeting && s.meeting.at !== "done" && (
            <button className="btn sm pri" onClick={() => setLive(true)}>
              {tr("Back on stage")}
            </button>
          )}
          {live && <MeetingLive s={s} close={() => setLive(false)} />}
        </div>
      </section>

      <Promises s={s} />

      {r.stageTransitions.map((t) => {
        const from = STAGES[t.from],
          to = STAGES[t.to],
          teams = s.teams.filter((x) => x.members.length),
          note =
            s.exec?.strategy?.why ??
            tr(
              "We set out to build something lasting. This milestone belongs to everyone who shipped, sold, supported and kept the lights on.",
            );
        return (
          <section
            key={`${t.day}-${t.to}`}
            className="ahhero ahstage"
            aria-label={tr("Company milestone: {{from}} to {{to}}", { from: tx(from?.l ?? "Start"), to: tx(to?.l ?? "New stage") })}
          >
            <div className="row between" style={{ gap: 12, flexWrap: "wrap", alignItems: "flex-start" }}>
              <div className="row" style={{ gap: 12, alignItems: "center" }}>
                <span className="ahstageic" aria-hidden="true">
                  🌟
                </span>
                <div>
                  <div className="eyebrow">{tr("Company milestone · {{date}}", { date: shortDate(s, t.day) })}</div>
                  <h2>{tr("{{from}} → {{to}}", { from: tx(from?.l ?? "Start"), to: tx(to?.l ?? "New stage") })}</h2>
                  <span className="small mute">
                    {tr("{{company}} crossed a size-stage milestone. Next: {{next}}.", {
                      company: s.company?.name ?? tr("Your company"),
                      next: tx(STAGES[t.to + 1]?.l ?? "stay on top"),
                    })}
                  </span>
                </div>
              </div>
              <button type="button" className="btn sm" onClick={() => openDeep("world", { world: "league" })}>
                {tr("See ranking path")}
              </button>
            </div>
            <ol className="ahmilestones" aria-label={tr("Milestone timeline")}>
              {STAGES.slice(0, t.to + 1).map((st) => (
                <li key={st.k} className={"ahms" + (st.k <= t.to ? " reached" : "")}>
                  {st.k > 0 && st.k < t.to ? "✓ " : st.k === t.to ? "★ " : ""}
                  {say(st.l)}
                </li>
              ))}
            </ol>
            <div className="ahacqgrid">
              <div>
                <span>{tr("People")}</span>
                <b>
                  {r.headsStart} → {r.headsEnd}
                </b>
              </div>
              <div>
                <span>{tr("MRR")}</span>
                <b>
                  {fmtK(r.mrrStart)} → {fmtK(r.mrrEnd)}
                </b>
              </div>
              <div>
                <span>{tr("Users")}</span>
                <b>
                  {fmtN(r.usersStart)} → {fmtN(r.users)}
                </b>
              </div>
              <div>
                <span>{tr("Milestone snapshot")}</span>
                <b>
                  {t.heads} {tr("people")} · {fmtK(t.rev)} {tr("revenue")}
                  {t.rank ? ` · #${t.rank.toLocaleString(numLoc())}` : ""}
                </b>
              </div>
            </div>
            <div className="small">
              <b>{tr("Leadership note:")}</b> {say(note)}
            </div>
            <div className="stack" style={{ gap: 4 }}>
              <span className="tiny muted">{tr("Teams and people who got us here")}</span>
              <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                {teams.slice(0, 8).map((tm) => (
                  <Pill key={tm.id} k="acc">
                    {tm.name} · {tm.members.length}
                  </Pill>
                ))}
                {teams.length > 8 && <Pill>{tr("+{{n}} more teams", { n: teams.length - 8 })}</Pill>}
                {!teams.length && <span className="small muted">{tr("The whole team: {{n}} people", { n: s.people.length })}</span>}
              </div>
            </div>
          </section>
        );
      })}

      <PulseHub s={s} />

      {r.rounds.map((x) => (
        <section key={x.l} className="ahround">
          <span className="ahroundic" aria-hidden="true">
            🎉
          </span>
          <div className="stack" style={{ gap: 2 }}>
            <b>{tr("{{l}} closed: {{v1}} from {{by}}", { l: x.l, v1: fmt$(x.inv), by: x.by })}</b>
            <span className="small mute">
              {tr("{{v0}} · {{v1}} pre-money, {{v2}} post-money · investors took {{v3}}%", {
                v0: shortDate(s, x.day),
                v1: fmt$(x.pre),
                v2: fmt$(x.pre + x.inv),
                v3: Math.round((x.inv / (x.pre + x.inv)) * 100),
              })}
            </span>
          </div>
        </section>
      ))}
      {r.acquisitions
        .filter((a) => a.kind === "bought" || a.kind === "merged")
        .map((a) => {
          const rationale =
            a.rationale === "growth"
              ? tr("Growth: its market is expanding fast.")
              : a.rationale === "market"
                ? tr("New market: a category you didn't cover.")
                : a.rationale === "turnaround"
                  ? tr("Turnaround: fix margins and costs.")
                  : a.rationale === "products"
                    ? tr("More products for your customers.")
                    : tr("Expansion: more scale in your existing markets.");
          const note =
            s.exec?.strategy?.why ?? tr("A warm welcome to the new team: keep their products and customers first while they settle in.");
          return (
            <section key={a.key} className="ahhero ahacq" aria-label={tr("Acquisition celebration: {{name}}", { name: tx(a.name) })}>
              <div className="row between" style={{ gap: 12, flexWrap: "wrap", alignItems: "flex-start" }}>
                <div className="row" style={{ gap: 12, alignItems: "center" }}>
                  <span className="ahacqic" aria-hidden="true">
                    🤝
                  </span>
                  <div>
                    <div className="eyebrow">
                      {a.kind === "merged"
                        ? tr("Merged in · {{date}}", { date: shortDate(s, a.day) })
                        : tr("Acquired · {{date}}", { date: shortDate(s, a.day) })}
                    </div>
                    <h2>
                      {a.kind === "merged"
                        ? tr("{{name}} is now part of {{company}}", { name: tx(a.name), company: s.company?.name ?? tr("the company") })
                        : tr("Welcome, {{name}}!", { name: tx(a.name) })}
                    </h2>
                    <div className="small">
                      {a.cc && (
                        <>
                          <Flag cc={a.cc} />{" "}
                        </>
                      )}
                      {a.what && <b>{tx(a.what)}</b>}
                      {a.city ? ` · ${tx(cityById(a.city)?.l ?? a.city)}` : ""}
                      {a.cc ? ` · ${tx(CNAME[a.cc] ?? a.cc)}` : ""}
                      {a.founded != null ? ` · ${tr("founded {{yr}}", { yr: year(s, a.founded) })}` : ""}
                    </div>
                  </div>
                </div>
                <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                  <Pill k="good">{tr("New team")}</Pill>
                  <button type="button" className="btn sm" onClick={() => openDeep("company", { company: "ma" })}>
                    {tr("See M&A record")}
                  </button>
                </div>
              </div>
              <div className="ahacqgrid">
                <div>
                  <span>{tr("Price")}</span>
                  <b>{a.price != null ? fmt$(a.price) : "—"}</b>
                </div>
                <div>
                  <span>{tr("Team")}</span>
                  <b>
                    {a.heads ?? 0} {tr("people")}
                    {a.teamName ? ` · ${tx(a.teamName)}` : ""}
                  </b>
                </div>
                <div>
                  <span>{tr("Products joined")}</span>
                  <b>{a.products.length ? a.products.map((x) => tx(x)).join(", ") : "—"}</b>
                </div>
                <div>
                  <span>{tr("Strategic rationale")}</span>
                  <b>{rationale}</b>
                </div>
              </div>
              <div className="small">
                <b>{tr("Leadership note:")}</b> {say(note)}
              </div>
              <div className="tiny mute">
                {tr(
                  "Before → after this quarter: {{peopleBefore}} → {{people}} people · {{mrrBefore}} → {{mrr}} MRR/mo · {{usersBefore}} → {{users}} users",
                  {
                    peopleBefore: r.headsStart,
                    people: r.headsEnd,
                    mrrBefore: fmtK(r.mrrStart),
                    mrr: fmtK(r.mrrEnd),
                    usersBefore: fmtN(r.usersStart),
                    users: fmtN(r.users),
                  },
                )}
              </div>
            </section>
          );
        })}
      <div className="ahkpis">
        <Big
          l={tr("Revenue")}
          v={fmtK(r.rev)}
          d={prev && delta(r.rev, prev.rev, true)}
          sub={prev ? `vs ${fmtK(prev.rev)}${r.live ? tr(" (full {{q}})", { q: prev.q }) : ""}` : ""}
        />
        <Big
          l={tr("Profit before tax")}
          v={`${r.profit < 0 ? "−" : ""}${fmtK(Math.abs(r.profit))}`}
          c={r.profit < 0 ? "var(--bad)" : "var(--good)"}
          d={
            prev &&
            (r.profit === prev.profit ? null : (
              <span className={"ahd " + (r.profit > prev.profit ? "up" : "down")}>
                {r.profit > prev.profit ? "+" : "−"}
                {fmtK(Math.abs(r.profit - prev.profit))}
              </span>
            ))
          }
          sub={prev ? `vs ${prev.profit < 0 ? "−" : ""}${fmtK(Math.abs(prev.profit))}` : ""}
        />
        <Big
          l={tr("Recurring revenue")}
          v={`${fmtK(r.mrrEnd)}/mo`}
          d={delta(r.mrrEnd, r.mrrStart, true)}
          sub={tr("from {{v0}}", { v0: fmtK(r.mrrStart) })}
        />
        <Big l={tr("Users")} v={fmtN(r.users)} d={delta(r.users, r.usersStart)} sub={tr("from {{v0}}", { v0: fmtN(r.usersStart) })} />
        <Big
          l={tr("Employees")}
          v={r.headsEnd}
          d={delta(r.headsEnd, r.headsStart)}
          sub={tr("{{length}} joined · {{v1}} left{{v2}}", {
            length: r.hires.length,
            v1: r.leavers.length,
            v2: r.live && subHeads ? tr(" · group {{v0}} with you and acquired companies", { v0: r.headsEnd + 1 + subHeads }) : "",
          })}
        />
        <Big
          l={tr("World ranking")}
          v={r.rankEnd ? `#${r.rankEnd.toLocaleString(numLoc())}` : "—"}
          d={
            r.rankStart && r.rankEnd ? (
              r.rankEnd === r.rankStart ? (
                <span className="ahd">±0</span>
              ) : (
                <span className={"ahd " + (r.rankEnd < r.rankStart ? "up" : "down")}>
                  {r.rankEnd < r.rankStart ? "▲" : "▼"} {Math.abs(r.rankStart - r.rankEnd).toLocaleString(numLoc())}
                </span>
              )
            ) : null
          }
        />
      </div>

      <div className="grid g2">
        <section className="card stack" style={{ alignContent: "start" }}>
          <h3>{tr("Headlines")}</h3>
          {headlines.length ? (
            <ol className="ahheads">
              {headlines.slice(0, 7).map((h, i) => (
                <li key={i}>{say(h)}</li>
              ))}
            </ol>
          ) : (
            <span className="mute">{tr("A quiet quarter{{v0}}.", { v0: r.live ? tr(" so far") : "" })}</span>
          )}
        </section>
        <section className="card stack">
          <div className="row between">
            <h3>{tr("Money")}</h3>
            <span className="small mute">
              <i className="ahsw" style={{ background: "var(--good)" }} /> {tr("revenue")}{" "}
              <i className="ahsw" style={{ background: "var(--bad)" }} /> {tr("costs")}
            </span>
          </div>
          <MonthBars r={r} />
          <div className="row between small">
            <span className="mute">{tr("Client work")}</span>
            <span>
              {tr("{{n}} jobs · {{v1}}{{v2}}", {
                n: r.gigs.n,
                v1: fmt$(r.gigs.pay),
                v2: r.gigs.late ? tr(" · {{late}} late", { late: r.gigs.late }) : "",
              })}
            </span>
          </div>
          {r.rounds.map((x) => (
            <div key={x.l} className="row between small">
              <span className="mute">{tx(x.l)}</span>
              <span>{tr("{{v0}} from {{by}} at {{v2}} pre-money", { v0: fmt$(x.inv), by: x.by, v2: fmtK(x.pre) })}</span>
            </div>
          ))}
          <div className="row between small">
            <span className="mute">{tr("Cash today")}</span>
            <span>{fmt$(s.cash)}</span>
          </div>
        </section>
      </div>

      <div className="grid g2">
        <section className="card stack">
          <h3>{tr("Products")}</h3>
          {r.launches.length || r.shipped.length ? (
            <ul className="ahtl">
              {[
                ...r.launches.map((l) => ({
                  d: l.day,
                  t: (
                    <>
                      <b>{tx(l.name)}</b>{" "}
                      {l.what === "launched"
                        ? tr("launched")
                        : l.what === "beta"
                          ? tr("opened its beta")
                          : l.what === "acquired"
                            ? tr("came with an acquisition")
                            : tr("started")}
                    </>
                  ),
                  k: l.what === "launched" ? "good" : "acc",
                })),
                ...r.shipped.map((f) => ({
                  d: f.day,
                  t: (
                    <>
                      <b>{tx(f.feature)}</b> {tr("shipped in {{product}}", { product: tx(f.product) })}
                    </>
                  ),
                  k: "",
                })),
              ]
                .sort((a, b) => b.d - a.d)
                .slice(0, 14)
                .map((x, i) => (
                  <li key={i} className={x.k}>
                    <small>{shortDate(s, x.d)}</small>
                    <span>{x.t}</span>
                  </li>
                ))}
              {r.launches.length + r.shipped.length > 14 && (
                <li>
                  <small />
                  <span className="mute">{tr("and {{v0}} more", { v0: r.launches.length + r.shipped.length - 14 })}</span>
                </li>
              )}
            </ul>
          ) : (
            <span className="mute">{tr("No launches or shipped features.")}</span>
          )}
          {/* [#222] where we work: offices and subsidiaries this quarter */}
          {r.places.length > 0 && (
            <>
              <h3>{tr("Where we work")}</h3>
              <ul className="ahtl">
                {r.places
                  .slice()
                  .reverse()
                  .map((x, i) => {
                    const city = x.city ? tx(cityById(x.city).l) : "";
                    return (
                      <li key={i} className={x.what === "closed" || x.what === "sold" ? "" : "good"}>
                        <small>{shortDate(s, x.day)}</small>
                        <span>
                          {x.what === "entity"
                            ? tr("Subsidiary registered in {{country}}", { country: tx(CNAME[x.cc!] ?? x.cc!) })
                            : x.what === "bought"
                              ? tr("Bought {{name}}, {{city}}", { name: x.name, city })
                              : x.what === "leased"
                                ? tr("Leased {{name}}, {{city}}", { name: x.name, city })
                                : x.what === "cowork"
                                  ? tr("Coworking desks at {{name}}, {{city}}", { name: x.name, city })
                                  : x.what === "sold"
                                    ? tr("Sold {{name}}, {{city}}", { name: x.name, city })
                                    : tr("Gave up {{name}}, {{city}}", { name: x.name, city })}
                        </span>
                      </li>
                    );
                  })}
              </ul>
            </>
          )}
        </section>
        <section className="card stack">
          <div className="row between">
            <h3>{tr("Leadership goals")}</h3>
            {G.avg != null && (
              <Pill k={G.avg >= 0.7 ? "good" : G.avg >= 0.4 ? "warn" : "bad"}>
                {Math.round(G.avg * 100)}% {r.live ? tr("so far") : tr("delivered")}
              </Pill>
            )}
          </div>
          {G.strategy && (
            <span className="small">
              <b>{tr("Focus: {{strategy}}.", { strategy: say(G.strategy) })}</b> <span className="mute">{say(G.why)}</span>
            </span>
          )}
          {G.goals.length ? (
            G.goals.map((g, i) => (
              <div key={i} className="ahgoal">
                <div className="row between small">
                  <span>
                    <b>{say(g.title)}</b>{" "}
                    <span className="mute">
                      · {g.seat} · {g.whoId === me ? tr("You") : (g.who ?? tr("Former colleague"))}
                    </span>
                  </span>
                  <b style={{ color: g.pct >= 0.7 ? "var(--good)" : g.pct >= 0.4 ? "var(--warn)" : "var(--bad)" }}>
                    {Math.round(g.pct * 100)}%
                  </b>
                </div>
                <div className="bar">
                  <i
                    style={{
                      width: `${g.pct * 100}%`,
                      background: g.pct >= 0.7 ? "var(--good)" : g.pct >= 0.4 ? "var(--warn)" : "var(--bad)",
                    }}
                  />
                </div>
                <div className="row between small mute">
                  <span>
                    {tr("from {{base}} → {{v1}} {{now}} · target {{target}}", {
                      base: fmtOkr(g, g.base),
                      v1: g.done ? tr("ended at") : "now",
                      now: fmtOkr(g, g.now),
                      target: fmtOkr(g, g.target),
                    })}
                  </span>
                  {g.steps[1] > 0 && <span>{tr("{{v0}}/{{v1}} steps", { v0: g.steps[0], v1: g.steps[1] })}</span>}
                </div>
                {g.note && <span className="small mute">{say(g.note)}</span>}
              </div>
            ))
          ) : (
            <span className="mute">{tr("No leadership goals for this quarter. They come with C-level seats (Company → Leadership).")}</span>
          )}
          {G.misread && <span className="small warn">{tr("The CEO misread the numbers: {{misread}}", { misread: say(G.misread) })}</span>}
          {G.goals.length > 0 && <span className="small mute">{tr("0.7 is a good score: goals are meant to stretch.")}</span>}
        </section>
      </div>

      {notes.length > 0 && (
        <section className="card stack">
          <div className="row between">
            <h3>{tr("From the leadership")}</h3>
            <span className="small mute">{tr("each seat on its own scope")}</span>
          </div>
          <div className="ahnotes">
            {notes.map((n) => {
              const who = n.who ? personOf(s, n.who) : null;
              return (
                <div key={n.d} className={"ahnote" + (who ? "" : " empty")}>
                  <div className="row" style={{ gap: 8 }}>
                    {who ? <Av p={who} /> : <span className="ahvac">?</span>}
                    <div className="stack" style={{ gap: 0 }}>
                      <b>{who ? (n.you ? tr("You") : who.name) : tr("Seat empty")}</b>
                      <small className="mute">
                        {n.seat}
                        {n.you ? tr(" (you hold it)") : ""}
                      </small>
                    </div>
                  </div>
                  <small className="mute">{tx(SEAT_INFO[n.d].is)}</small>
                  {who ? (
                    <div className="ahquote">
                      {n.lines.map((l, i) => (
                        <p key={i}>{say(l)}</p>
                      ))}
                    </div>
                  ) : (
                    <small className="warn">{tx(SEAT_INFO[n.d].lack)}</small>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      <section className="card stack">
        <div className="row between">
          <h3>{tr("Top performers")}</h3>
          <span className="small mute">
            {tr("{{v0}} · top 3 of each organization, by output against their own department", {
              v0: r.live
                ? tr("standings so far: the medals go into their history when the quarter closes")
                : tr("at the end of {{q}}", { q }),
            })}
          </span>
        </div>
        {groups.length ? (
          <div className="ahstars">
            {groups.map((g) => (
              <div key={g} className="ahgroup">
                <div className="eyebrow">{tx(g)}</div>
                {stars
                  .filter((x) => x.group === g)
                  .map((x, i) => {
                    const p = person(x.id);
                    return (
                      <button key={x.id} type="button" className="ahstar" onClick={() => p && openPerson(x.id)} disabled={!p}>
                        <span className="ahmedal">{MEDAL[i]}</span>
                        {p ? <Av p={p} plain /> : <Av p={{ name: x.name, founder: false }} plain />}
                        <span className="stack" style={{ gap: 0, textAlign: "left" }}>
                          <b>{tx(x.name)}</b>
                          <small
                            className="mute"
                            title={tr("Top {{v0}}% of the {{peers}} in their department by output per day", {
                              v0: topPct(x),
                              peers: x.peers,
                            })}
                          >
                            {tx(medalLabel(i, g))} · {x.role}
                            {p ? "" : tr(" · has left")}
                          </small>
                        </span>
                      </button>
                    );
                  })}
              </div>
            ))}
          </div>
        ) : (
          <span className="mute">
            {r.live
              ? tr("Nobody stands out yet: top performers need a few months of work and peers to compare with.")
              : tr("Not recorded for this quarter (they're kept from now on, at each quarter's close).")}
          </span>
        )}
      </section>

      <section className="card stack">
        <div className="row between">
          <h3>{tr("People")}</h3>
          <span className="small mute">
            {tr("{{headsStart}} → {{headsEnd}} people{{v2}}", {
              headsStart: r.headsStart,
              headsEnd: r.headsEnd,
              v2: quits ? tr(" · {{quits}} quit", { quits }) : "",
            })}
          </span>
        </div>
        <div className="grid g3">
          <div className="stack" style={{ gap: 6 }}>
            <div className="eyebrow">{tr("Welcome ({{length}})", { length: r.hires.length })}</div>
            <div className="ahfaces">
              {r.hires.slice(-40).map((h) => {
                const p = person(h.id);
                return p ? <Av key={h.id} p={p} /> : null;
              })}
            </div>
            {r.hires.length > 40 && <small className="mute">{tr("+{{v0}} more", { v0: r.hires.length - 40 })}</small>}
            {!r.hires.length && <span className="small mute">{tr("Nobody joined.")}</span>}
          </div>
          <div className="stack" style={{ gap: 4 }}>
            <div className="eyebrow">{tr("Promoted ({{length}})", { length: r.promos.length })}</div>
            {r.promos
              .slice(-8)
              .reverse()
              .map((x, i) => (
                <button key={i} type="button" className="ahrow" onClick={() => openPerson(x.id)}>
                  <b>{tx(x.name)}</b>
                  <span className="mute">{x.to}</span>
                </button>
              ))}
            {r.promos.length > 8 && <small className="mute">{tr("and {{v0}} more", { v0: r.promos.length - 8 })}</small>}
            {!r.promos.length && <span className="small mute">{tr("No promotions.")}</span>}
          </div>
          <div className="stack" style={{ gap: 4 }}>
            <div className="eyebrow">{tr("Moved on ({{length}})", { length: r.leavers.length })}</div>
            {(["resigned", "poached", "let go", "probation"] as const).map((k) => {
              const n = r.leavers.filter((l) => l.kind === k).length;
              return n ? (
                <div key={k} className="row between small">
                  <span className="mute">
                    {k === "resigned"
                      ? tr("Quit")
                      : k === "poached"
                        ? tr("Hired away")
                        : k === "let go"
                          ? tr("Let go")
                          : tr("Didn't pass probation")}
                  </span>
                  <b>{n}</b>
                </div>
              ) : null;
            })}
            {!r.leavers.length && <span className="small mute">{tr("Nobody left.")}</span>}
          </div>
        </div>
      </section>

      <section className="card stack">
        <div className="row between">
          <h3>{tr("Events")}</h3>
          <span className="small mute">{tr("average lift right now: +{{v0}} morale", { v0: glow.toFixed(1) })}</span>
        </div>
        <span className="small mute">
          {tr(
            "Team building has a real, moderate effect on how people feel about their team (Klein et al. 2009). It fades over weeks, and the same treat again within 90 days lifts half as much.",
          )}
        </span>
        <div className="grid g3">
          {EVENTS.filter((e) => e.k !== "allhands").map((e) => {
            const tm = e.team ? team : undefined,
              c = events(s, tm).kinds[e.k as EventKind],
              why = say(c.why);
            return (
              <div key={e.k} className="ahev stack">
                <div className="row between">
                  <b>{tx(e.l)}</b>
                  <Pill k="acc">+{e.lift}</Pill>
                </div>
                <span className="small mute">{tx(e.what)}</span>
                {e.team && <TeamPicker s={s} label={tr("Team")} value={team} onChange={setTeam} allowNone={false} />}
                <div className="row between">
                  <span className="small">{tr("{{n}} people · {{v1}}", { n: c.n, v1: fmt$(c.cost) })}</span>
                  <button
                    className="btn sm"
                    disabled={!!why}
                    title={why}
                    onClick={() => dispatch({ t: "holdEvent", k: e.k, team: tm } as never)}
                  >
                    {tr("Hold")}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
        {recent.length > 0 && (
          <div className="stack" style={{ gap: 3 }}>
            <div className="eyebrow">{tr("Recent")}</div>
            {recent.map((e) => (
              <div key={e.id} className="row between small">
                <span>
                  {tx(EVENTS.find((x) => x.k === e.k)?.l ?? "")}
                  {e.team ? ` · ${eventTeam(s, e.team)}` : ""}
                </span>
                <span className="mute">{tr("{{v0}} · {{n}} people · {{v2}}", { v0: shortDate(s, e.day), n: e.n, v2: fmt$(e.cost) })}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
