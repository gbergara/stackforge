// [#335] [#350] An outsourcing company of the group, shown as the company it is: its office, clients, people and money.
import { say } from "../../i18n/messages";
import { useState, type ReactNode } from "react";
import { fmt$, shortDate, type GameState, type Offer, type Team } from "../../engine";
import { MONTHS } from "../../engine/core";
import { armOf, spinOuts, type ArmState } from "../../engine/group";
import { isOutsourcingSub, type OutsourceSub } from "../../engine/outsourcing";
import { agreementsOf, type Agreement, type StaffRequest, type Stance } from "../../engine/placements";
import { STANCES } from "../../engine/staffing";
import { fitOf, jobQuote, jobView, offerView } from "../../engine/clientWork";
import { roleOf } from "../../engine/data/people";
import { cityById } from "../../engine/data/offices";
import { tr, tx } from "../../i18n";
import { ARM_COLORS, ArmLogo, armColor } from "../ArmLogo";
import { Av, Bar, CardModal, Chart, Pill, Seg, Tabs, openDeep, useDeepTab } from "../kit";
import { Flag, openPerson } from "../face";
import { Office } from "../office";
import { TeamCard } from "./Team";
import { TeamPicker } from "../TeamPicker";
import { dispatch } from "../store";

type ArmTab = "hq" | "clients" | "people" | "money";
const money = (v: number) => fmt$(Math.round(v));
const personOf = (s: GameState, id: string | null) => s.people.find((p) => p.id === id);
const people = (n: number) => (n === 1 ? tr("1 person") : tr("{{n}} people", { n }));
const daysLeft = (n: number) => (n === 1 ? tr("1 day left") : tr("{{n}} days left", { n: Math.max(0, n) }));
const tone = (v: number, good: number, ok: number) => (v >= good ? "good" : v >= ok ? "warn" : "bad");
const STATE: Record<ArmState, { l: string; k: string }> = {
  client: { l: "At a client", k: "good" },
  project: { l: "On a project", k: "info" },
  bench: { l: "On the bench", k: "warn" },
  lead: { l: "Runs the company", k: "" },
  other: { l: "Support staff", k: "" },
};
export const armLabels = () => [tr("At a client"), tr("On a project"), tr("On the bench"), tr("Runs the company"), tr("Support staff")];

/** Share of time billed, with the mark a healthy firm reaches. */
function UtilBar({ v, healthy }: { v: number | null; healthy: number }) {
  const p = Math.round((v ?? 0) * 100);
  return (
    <div className="utilbar">
      <Bar v={p} c={v == null ? undefined : `var(--${tone(v, healthy - 0.05, 0.5)})`} />
      <i className="utilmark" style={{ left: `${healthy * 100}%` }} aria-hidden="true" />
    </div>
  );
}

function Settings({ s, x, close }: { s: GameState; x: OutsourceSub; close: () => void }) {
  const [name, setName] = useState(x.name);
  const { managers, director } = armOf(s, x.id);
  const clash = name.trim() !== x.name && dupName(s, x, name);
  return (
    <CardModal title={tr("Company settings")} close={close}>
      <div className="stack" style={{ gap: 14 }}>
        <form
          className="row"
          style={{ gap: 8, alignItems: "flex-end", flexWrap: "wrap" }}
          onSubmit={(e) => {
            e.preventDefault();
            dispatch({ t: "armSet", id: x.id, name });
          }}
        >
          <label className="stack" style={{ gap: 4, flex: 1, minWidth: 180 }}>
            <span className="lbl">{tr("Company name")}</span>
            <input type="text" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
          </label>
          <button type="submit" className="btn" disabled={!name.trim() || name.trim() === x.name || clash}>
            {tr("Rename")}
          </button>
        </form>
        {clash && <span className="small warn">{tr("There's already a company with that name.")}</span>}
        <div className="stack" style={{ gap: 4 }}>
          <span className="lbl">{tr("Colour")}</span>
          <div className="row" style={{ gap: 6 }} role="group" aria-label={tr("Colour")}>
            {ARM_COLORS.map((c, i) => (
              <button
                key={c}
                type="button"
                className="armswatch"
                style={{ background: c }}
                aria-pressed={armColor(x) === c}
                aria-label={tr("Colour {{n}}", { n: i + 1 })}
                onClick={() => dispatch({ t: "armSet", id: x.id, color: c })}
              />
            ))}
          </div>
        </div>
        <div className="stack" style={{ gap: 4 }}>
          <span className="lbl">{tr("Managing director")}</span>
          <span className="small mute">
            {tr("Spends half their time finding clients and isn't rented out. Leadership and business skills count the same.")}
          </span>
          <div className="armpick">
            <button type="button" aria-pressed={!director} onClick={() => dispatch({ t: "armSet", id: x.id, md: "" })}>
              {tr("Nobody")}
            </button>
            {managers.slice(0, 8).map((m) => {
              const p = personOf(s, m.id)!;
              return (
                <button key={p.id} type="button" aria-pressed={x.md === p.id} onClick={() => dispatch({ t: "armSet", id: x.id, md: p.id })}>
                  <Av p={p} plain /> <span>{p.name}</span> <b className="num">{Math.round(m.skill)}</b>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </CardModal>
  );
}
const dupName = (s: GameState, x: OutsourceSub, name: string) => {
  const n = name.trim().toLowerCase();
  return (s.subs ?? []).some((y) => y !== x && y.name.toLowerCase() === n) || s.company?.name.toLowerCase() === n;
};

/** A client asking for people: who you'd send, and yes or no. */
function RequestCard({ s, x, q }: { s: GameState; x: OutsourceSub; q: StaffRequest }) {
  const can = armOf(s, x.id).asks.find((r) => r.id === q.id)?.free ?? [],
    best = can.filter((c) => !c.busy).slice(0, q.seats);
  const [own, setOwn] = useState<string[] | null>(null);
  const pick = (own ?? best.map((c) => c.id)).filter((id) => can.some((c) => c.id === id)),
    total = q.rate * q.seats * q.term * 21;
  return (
    <article className="armcard" data-request={q.id}>
      <div className="row between" style={{ gap: 8, alignItems: "flex-start" }}>
        <div>
          <b>{q.client}</b> {q.big && <Pill k="info">{tr("Big client")}</Pill>}
          <div className="small">
            {tr("{{seats}} × {{role}} for {{term}} months", { seats: q.seats, role: tx(roleOf(q.role).l), term: q.term })}
          </div>
        </div>
        <div className="r">
          <b className="num">{tr("{{v0}}/day", { v0: fmt$(q.rate) })}</b>
          <div className="tiny mute">{tr("up to {{v0}} in all", { v0: money(total) })}</div>
        </div>
      </div>
      <div className="tiny mute">
        {tr("Level asked: {{need}}. Answer within {{n}} days.", { need: q.need, n: Math.max(0, q.exp - s.day) })}
      </div>
      {can.length ? (
        <div className="armpick" role="group" aria-label={tr("Who goes to {{client}}", { client: q.client })}>
          {can.slice(0, 8).map((c) => {
            const on = pick.includes(c.id),
              p = personOf(s, c.id)!;
            return (
              <button
                key={c.id}
                type="button"
                aria-pressed={on}
                disabled={!on && pick.length >= q.seats}
                onClick={() => setOwn(on ? pick.filter((id) => id !== c.id) : [...pick, c.id])}
              >
                <Av p={p} plain /> <span>{p.name}</span> <b className="num">{Math.round(c.fit)}</b>
                {c.busy && <small>{tr("needed on a project")}</small>}
              </button>
            );
          })}
        </div>
      ) : (
        <p className="small warn" style={{ margin: 0 }}>
          {tr("Nobody free fits: hire a {{role}} at level {{need}}, or let it go.", { role: tx(roleOf(q.role).l), need: q.need })}
        </p>
      )}
      <div className="row" style={{ gap: 6 }}>
        <button
          type="button"
          className="btn sm primary"
          disabled={!pick.length}
          onClick={() => dispatch({ t: "armSign", id: x.id, req: q.id, people: pick })}
        >
          {pick.length
            ? tr("Sign and send {{n}} of {{seats}}", { n: pick.length, seats: q.seats })
            : can.length
              ? tr("Choose who goes")
              : tr("Sign")}
        </button>
        <button type="button" className="btn sm ghost" onClick={() => dispatch({ t: "armDecline", id: x.id, req: q.id })}>
          {tr("Decline")}
        </button>
      </div>
    </article>
  );
}

function AgreementCard({ s, x, a }: { s: GameState; x: OutsourceSub; a: Agreement }) {
  const [armed, setArmed] = useState(false),
    [filling, setFilling] = useState(false);
  const open = a.seats - a.people.length,
    arm = armOf(s, x.id),
    at = arm.deals.findIndex((d) => d.id === a.id),
    can = open > 0 ? (arm.deals[at]?.free ?? []) : [],
    left = a.end - s.day,
    renew = Math.round((arm.renews[at] ?? 0) * 100);
  return (
    <article className="armcard" data-agreement={a.id}>
      <div className="row between" style={{ gap: 8, alignItems: "flex-start" }}>
        <div>
          <b>{a.client}</b>
          <div className="small">{tr("{{n}} × {{role}}", { n: a.seats, role: tx(roleOf(a.role).l) })}</div>
        </div>
        <div className="r">
          <b className="num">{tr("{{v0}}/day", { v0: fmt$(a.rate) })}</b>
          <div className={"tiny " + (left <= 30 ? "warn" : "mute")}>{daysLeft(left)}</div>
        </div>
      </div>
      <div className="armseats">
        {a.people.map((id) => {
          const p = s.people.find((q) => q.id === id);
          return p ? (
            <span key={id} className="armseat">
              <Av p={p} /> <span>{p.name}</span>
              <button
                type="button"
                className="btn sm ghost"
                aria-label={tr("Bring back {{name}}", { name: p.name })}
                onClick={() => dispatch({ t: "armSeat", id: x.id, deal: a.id, person: id, on: false })}
              >
                {tr("Bring back")}
              </button>
            </span>
          ) : null;
        })}
        {open > 0 && (
          <span className="armseat empty">
            <span>{open === 1 ? tr("1 empty seat") : tr("{{n}} empty seats", { n: open })}</span>
            {a.empty != null && <small className="warn">{daysLeft(30 - (s.day - a.empty))}</small>}
            {can.length > 0 && (
              <button type="button" className="btn sm" aria-expanded={filling} onClick={() => setFilling(!filling)}>
                {tr("Send someone")}
              </button>
            )}
          </span>
        )}
      </div>
      {filling && can.length > 0 && (
        <div className="armpick" role="group" aria-label={tr("Who goes to {{client}}", { client: a.client })}>
          {can.slice(0, 8).map((c) => {
            const p = personOf(s, c.id)!;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => {
                  dispatch({ t: "armSeat", id: x.id, deal: a.id, person: c.id, on: true });
                  setFilling(false);
                }}
              >
                <Av p={p} plain /> <span>{p.name}</span> <b className="num">{Math.round(c.fit)}</b>
                {c.busy && <small>{tr("needed on a project")}</small>}
              </button>
            );
          })}
        </div>
      )}
      <div className="armmeters small">
        <span>
          {tr("Satisfaction")} <Bar v={a.sat} c={`var(--${tone(a.sat, 65, 45)})`} /> <b className="num">{Math.round(a.sat)}</b>
        </span>
        <span title={tr("Chance they renew when the term ends, if nothing changes.")}>
          {tr("Renews")} <Bar v={renew} c={`var(--${tone(renew, 65, 40)})`} /> <b className="num">{renew}%</b>
        </span>
      </div>
      <div className="row between tiny mute" style={{ gap: 8 }}>
        <span>{tr("Invoiced {{v0}}", { v0: money(a.billed) })}</span>
        <button
          type="button"
          className={"btn sm " + (armed ? "danger" : "ghost")}
          title={tr("Leaving early makes the client unhappy and hurts the company's name.")}
          onBlur={() => setArmed(false)}
          onClick={() => (armed ? dispatch({ t: "armEnd", id: x.id, deal: a.id }) : setArmed(true))}
        >
          {armed ? tr("Sure? End it early") : tr("End agreement")}
        </button>
      </div>
    </article>
  );
}

function OfferRow({ s, o, teams }: { s: GameState; o: Offer; teams: Team[] }) {
  const [team, setTeam] = useState(teams[0]?.id ?? "");
  const chosen = teams.find((t) => t.id === team) ?? teams[0],
    ok = !!chosen && fitOf(s, o.id, chosen.id).ok,
    eta = chosen ? (jobQuote(s, o.id, chosen.id, 1)?.days ?? 0) : 0,
    late = ok && eta > o.dl;
  return (
    <div className="suboffer row between" data-offer={o.id} style={{ gap: 8, flexWrap: "wrap" }}>
      <div>
        <b>{say(o.title)}</b>
        <div className="tiny mute">{tr("{{client}} · {{d}} person-days · due in {{dl}} days", { client: o.client, d: o.d, dl: o.dl })}</div>
        {late && <div className="tiny warn">{tr("This team would need about {{n}} days: it would be late.", { n: eta })}</div>}
      </div>
      <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
        <b className="num">{fmt$(offerView(s, o.id).pay)}</b>
        {teams.length > 1 && (
          <TeamPicker
            s={s}
            teams={teams}
            value={chosen?.id ?? ""}
            onChange={setTeam}
            label={tr("Team")}
            allowNone={false}
            style={{ width: 170 }}
          />
        )}
        <button
          type="button"
          className="btn sm"
          disabled={!ok}
          title={ok ? "" : tr("This team's skills are not enough for this one yet.")}
          onClick={() => dispatch({ t: "takeOffer", id: o.id, team: chosen.id, share: 1 })}
        >
          {tr("Take")}
        </button>
      </div>
    </div>
  );
}

function Projects({ s, x, teams }: { s: GameState; x: OutsourceSub; teams: Team[] }) {
  const jobs = s.contracts.filter((c) => c.sub === x.id);
  if (!jobs.length) return <p className="small mute">{tr("No projects running.")}</p>;
  return (
    <>
      {jobs.map((c) => {
        const t = teams.find((v) => v.id === jobView(s, c.id).team),
          left = c.dl - (s.day - c.start);
        return (
          <div key={c.id} className="subcontract">
            <div className="row between" style={{ gap: 8 }}>
              <b>{tx(c.title)}</b>
              <b className="num">{fmt$(c.pay)}</b>
            </div>
            <Bar v={jobView(s, c.id).pct} />
            <div className="row between tiny mute">
              <span>{t ? tr("{{client}} · {{team}}", { client: c.client, team: tx(t.name) }) : c.client}</span>
              <span className={left < 0 ? "bad" : left <= 7 ? "warn" : ""}>
                {left < 0 ? tr("{{n}} days late", { n: -left }) : daysLeft(left)}
              </span>
            </div>
          </div>
        );
      })}
    </>
  );
}

interface Todo {
  id: string;
  k: "bad" | "warn" | "info";
  text: string;
  btn: string;
  go: () => void;
}

export function Subsidiary({ s, subId }: { s: GameState; subId: string; go: (screen: string) => void }) {
  const x = (s.subs ?? []).find((v) => v.id === subId && isOutsourcingSub(v)) as OutsourceSub | undefined;
  const [tab, setTab] = useDeepTab<ArmTab>("arm", "hq");
  const [editing, setEditing] = useState("");
  const [settings, setSettings] = useState(false);
  const [moveTeam, setMoveTeam] = useState("");
  const [selling, setSelling] = useState(false);
  const [armed, setArmed] = useState(false);
  const back = () => openDeep("company", { company: "subs" });
  if (!x)
    return (
      <div className="stack" style={{ gap: 12 }}>
        <h1>{tr("Company not found")}</h1>
        <p className="small mute">{tr("This company was closed or does not exist in this save.")}</p>
        <button type="button" className="btn" onClick={back}>
          {tr("Back to Subsidiaries")}
        </button>
      </div>
    );
  const st = armOf(s, x.id),
    teams = s.teams.filter((t) => t.sub === x.id),
    deals = agreementsOf(x),
    reqs = x.requests ?? [],
    md = personOf(s, st.director),
    fits = st.asks.filter((q) => q.free.length > 0),
    seats = deals.reduce((a, d) => a + d.seats - d.people.length, 0),
    ending = deals.filter((d) => d.end - s.day <= 30),
    city = cityById(x.city ?? ""),
    editingTeam = teams.find((t) => t.id === editing);
  // the office where most of its people sit
  const desks = new Map<string, number>();
  for (const v of st.people) {
    const p = personOf(s, v.id)!;
    if (p.mode !== "remote" && v.state !== "client") {
      const o = p.office ?? s.hq;
      if (o) desks.set(o, (desks.get(o) ?? 0) + 1);
    }
  }
  const office = [...desks].sort((a, b) => b[1] - a[1])[0]?.[0];
  const todos: Todo[] = [];
  if (x.ready != null && x.ready > s.day)
    todos.push({
      id: "reg",
      k: "info",
      text: tr("Registering in its country: {{left}}. New hires there wait for it.", { left: daysLeft(x.ready - s.day) }),
      btn: "",
      go: () => {},
    });
  if (!st.heads) todos.push({ id: "empty", k: "bad", text: tr("Nobody works here."), btn: tr("People"), go: () => setTab("people") });
  if (fits.length)
    todos.push({
      id: "req",
      k: x.auto === false ? "warn" : "info",
      text:
        x.auto === false
          ? tr("Clients waiting for people you have: {{n}}.", { n: fits.length })
          : tr("Requests that would need people from a running project: {{n}}. You decide those.", { n: fits.length }),
      btn: tr("Answer"),
      go: () => setTab("clients"),
    });
  if (seats > 0)
    todos.push({
      id: "seats",
      k: "warn",
      text: tr("Empty seats at clients: {{n}}. They cancel a seat after 30 days.", { n: seats }),
      btn: tr("Fill them"),
      go: () => setTab("clients"),
    });
  if (st.bench > 0)
    todos.push({
      id: "bench",
      k: "warn",
      text: tr("{{who}} waiting for work, at {{v0}} a month.", { who: people(st.bench), v0: money(st.benchCost) }),
      btn: tr("See who"),
      go: () => setTab("people"),
    });
  if (ending.length)
    todos.push({
      id: "end",
      k: "info",
      text: tr("Agreements that end within 30 days: {{n}}. Happy clients renew by themselves.", { n: ending.length }),
      btn: tr("See them"),
      go: () => setTab("clients"),
    });
  if (!md && st.heads >= 3)
    todos.push({
      id: "md",
      k: "info",
      text: tr("Nobody runs the company. A managing director brings in more clients."),
      btn: tr("Choose one"),
      go: () => setSettings(true),
    });
  const kpi = (l: string, v: ReactNode, sub: ReactNode, c = "") => (
    <div className="ktile">
      <span>{l}</span>
      <b className={c}>{v}</b>
      <small>{sub}</small>
    </div>
  );
  return (
    <div className="subworkspace" data-subsidiary={x.id} style={{ ["--arm" as string]: armColor(x) }}>
      <button type="button" className="btn sm ghost subback" onClick={back}>
        ← {tr("Subsidiaries")}
      </button>
      <header className="armhero card">
        <ArmLogo x={x} size={64} />
        <div className="armid">
          <h1>{x.name}</h1>
          <span className="small mute">
            {x.cc && <Flag cc={x.cc} />}{" "}
            {tr("{{city}} · founded {{when}} · {{people}}", {
              city: city ? tx(city.l) : "",
              when: shortDate(s, x.since),
              people: people(st.heads),
            })}
          </span>
          <span className="row small" style={{ gap: 6 }}>
            {md ? (
              <>
                <Av p={md} /> {tr("{{name}}, managing director", { name: md.name })}
              </>
            ) : (
              <span className="mute">{tr("No managing director")}</span>
            )}
          </span>
        </div>
        <div className="armctl">
          <div className="row small" style={{ gap: 8 }} title={tx(STANCES[x.stance ?? "market"].tip)}>
            <Seg
              label={tr("Prices for new clients")}
              cur={x.stance ?? "market"}
              set={(v) => dispatch({ t: "armSet", id: x.id, stance: v as Stance })}
              opts={(Object.keys(STANCES) as Stance[]).map((k) => [k, tx(STANCES[k].l)])}
            />
          </div>
          <span className="tiny mute">{tx(STANCES[x.stance ?? "market"].tip)}</span>
          <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
            <label
              className="row small"
              style={{ gap: 5 }}
              title={tr(
                "Signs clients, fills seats and takes projects it can deliver on time. It never takes people off a running project.",
              )}
            >
              <input
                type="checkbox"
                checked={x.auto !== false}
                onChange={(e) => dispatch({ t: "outSubAuto", id: x.id, v: e.target.checked })}
              />
              {tr("Runs its own sales")}
            </label>
            <button type="button" className="btn sm" onClick={() => setSettings(true)}>
              {tr("Company settings")}
            </button>
          </div>
        </div>
      </header>
      <Tabs
        tabs={[
          ["hq", tr("Headquarters")],
          ["clients", reqs.length ? tr("Clients ({{n}} asking)", { n: reqs.length }) : tr("Clients")],
          ["people", tr("People ({{n}})", { n: st.heads })],
          ["money", tr("Money")],
        ]}
        cur={tab}
        set={setTab}
      />
      {tab === "hq" && (
        <div className="armhq">
          <section className="armscene" aria-label={tr("The office")}>
            {office ? (
              <Office
                officeId={office}
                sub={x.id}
                onPerson={openPerson}
                label={tr("The office of {{name}}: its people at their desks. Those at clients are away.", { name: x.name })}
              />
            ) : (
              <p className="small mute armaway">
                {st.heads ? tr("Everyone is at a client or works from home today.") : tr("The office is empty.")}
              </p>
            )}
          </section>
          <div className="stack" style={{ gap: 10 }}>
            <div className="ktiles armkpis">
              {kpi(
                tr("Time billed"),
                st.billed == null ? "—" : `${Math.round(st.billed * 100)}%`,
                <>
                  <UtilBar v={st.billed} healthy={st.healthy} />
                  {tr("healthy: 75%")}
                </>,
                st.billed == null ? "" : tone(st.billed, st.healthy - 0.05, 0.5),
              )}
              {kpi(
                tr("Profit/mo"),
                money(st.monthlyProfit),
                st.months < 12
                  ? tr("average of its first {{n}} months", { n: Math.max(1, Math.round(st.months)) })
                  : tr("average of 12 months"),
                st.monthlyProfit >= 0 ? "good" : "bad",
              )}
              {kpi(
                tr("Reputation"),
                `${st.rep}/100`,
                <>
                  <Bar v={st.rep} />
                  {tr("more clients ask as it grows")}
                </>,
              )}
              {kpi(tr("Its account"), money(x.acct ?? 0), tr("in the group's bank"), (x.acct ?? 0) >= 0 ? "good" : "bad")}
            </div>
            <section className="card stack" style={{ gap: 6 }}>
              <h2>{tr("Needs you")}</h2>
              {todos.length ? (
                todos.map((t) => (
                  <div key={t.id} className={"armtodo todo-" + t.k} data-todo={t.id}>
                    <span className="small">{t.text}</span>
                    {t.btn && (
                      <button type="button" className="btn sm" onClick={t.go}>
                        {t.btn} ›
                      </button>
                    )}
                  </div>
                ))
              ) : (
                <p className="small good" style={{ margin: 0 }}>
                  {tr("Nothing: everyone has work and every client is served.")}
                </p>
              )}
            </section>
          </div>
        </div>
      )}
      {tab === "clients" && <Clients s={s} x={x} teams={teams} />}
      {tab === "people" && (
        <div className="stack" style={{ gap: 12, marginTop: 12 }}>
          <div className="armstates">
            {(["client", "project", "bench", "lead", "other"] as ArmState[]).map((k) => {
              const list = st.people.filter((v) => v.state === k);
              if (!list.length && k !== "bench") return null;
              return (
                <section key={k} className="card stack" style={{ gap: 6 }} data-arm-state={k}>
                  <div className="row between">
                    <h2>{tx(STATE[k].l)}</h2>
                    <Pill k={STATE[k].k}>{list.length}</Pill>
                  </div>
                  {list.map((v) => {
                    const p = personOf(s, v.id)!;
                    return (
                      <div key={v.id} className="row small armperson">
                        <Av p={p} />
                        <span>
                          <b>{p.name}</b>
                          <small className="mute">{v.on.join(", ") || tx(roleOf(p.role).l)}</small>
                        </span>
                        <span className="num mute">{tr("{{v0}}/mo", { v0: money(v.cost) })}</span>
                      </div>
                    );
                  })}
                  {!list.length && <span className="small good">{tr("Nobody: everyone has work.")}</span>}
                </section>
              );
            })}
          </div>
          <TeamsSection s={s} x={x} teams={teams} edit={setEditing} moveTeam={moveTeam} setMoveTeam={setMoveTeam} />
          <section className="card row between" style={{ gap: 10, flexWrap: "wrap" }}>
            <span className="small">
              {st.price > 0 ? (
                <>
                  <b>{tr("A buyer would pay {{v0}}", { v0: money(st.price) })}</b>
                  <br />
                  <span className="mute">
                    {tr(
                      "Its {{n}} people, teams, agreements and unfinished work go with it, and everyone keeps their contract. Invoices already sent ({{v0}}) are still paid to you.",
                      { n: st.heads - (teams.some((t) => t.members.some((id) => personOf(s, id)?.founder)) ? 1 : 0), v0: money(st.owed) },
                    )}
                  </span>
                </>
              ) : (
                <span className="mute">{tr("Nobody would pay for it yet: it needs a record of paid work.")}</span>
              )}
            </span>
            {st.price > 0 && (
              <button
                type="button"
                className={"btn sm " + (selling ? "danger" : "ghost")}
                onBlur={() => setSelling(false)}
                onClick={() => {
                  if (!selling) return setSelling(true);
                  dispatch({ t: "sellSub", id: x.id });
                  back();
                }}
              >
                {selling ? tr("Sure? Sell it") : tr("Sell the company")}
              </button>
            )}
          </section>
          <section className="card row between" style={{ gap: 10, flexWrap: "wrap" }}>
            <span className="small mute">
              {tr("Closing it ends its agreements early and brings its people back to the parent. Nobody loses their job.")}
            </span>
            <button
              type="button"
              className={"btn sm " + (armed ? "danger" : "ghost")}
              onBlur={() => setArmed(false)}
              onClick={() => {
                if (!armed) return setArmed(true);
                dispatch({ t: "dissolveSub", id: x.id });
                back();
              }}
            >
              {armed ? tr("Sure? Close it") : tr("Close the company")}
            </button>
          </section>
        </div>
      )}
      {tab === "money" && <Money s={s} x={x} />}
      {settings && <Settings s={s} x={x} close={() => setSettings(false)} />}
      {editingTeam && (
        <CardModal title={tx(editingTeam.name)} close={() => setEditing("")} wide>
          <TeamCard s={s} t={editingTeam} />
        </CardModal>
      )}
    </div>
  );
}

function Clients({ s, x, teams }: { s: GameState; x: OutsourceSub; teams: Team[] }) {
  const deals = agreementsOf(x),
    reqs = x.requests ?? [],
    { clients, rents } = armOf(s, x.id),
    top = clients[0],
    doable = s.offers.filter((o) => teams.some((t) => fitOf(s, o.id, t.id).ok));
  return (
    <div className="stack" style={{ gap: 12, marginTop: 12 }}>
      {top && top.share > 0.5 && clients.length > 1 && (
        <div className="callout warn small">
          {tr("{{name}} pays {{p}}% of the income. If they leave, most of it goes too.", {
            name: top.name,
            p: Math.round(top.share * 100),
          })}
        </div>
      )}
      <section className="stack" style={{ gap: 8 }}>
        <h2>{tr("Clients asking for people")}</h2>
        {reqs.length ? (
          <div className="armcards">
            {reqs.map((q) => (
              <RequestCard key={q.id} s={s} x={x} q={q} />
            ))}
          </div>
        ) : (
          <p className="small mute">
            {rents
              ? tr("Nobody right now. Reputation, a director, salespeople and a lower price bring more.")
              : tr("Clients rent developers, designers, testers and ops people. Hire some first.")}
          </p>
        )}
      </section>
      <section className="stack" style={{ gap: 8 }}>
        <h2>{tr("People at clients")}</h2>
        {deals.length ? (
          <div className="armcards">
            {deals.map((a) => (
              <AgreementCard key={a.id} s={s} x={x} a={a} />
            ))}
          </div>
        ) : (
          <p className="small mute">{tr("No agreements yet. A client pays for each day your people work there, for months.")}</p>
        )}
      </section>
      <div className="grid g2" style={{ alignItems: "start" }}>
        <section className="card stack" style={{ gap: 4 }}>
          <h2>{tr("Projects")}</h2>
          <Projects s={s} x={x} teams={teams} />
        </section>
        <section className="card stack" style={{ gap: 4 }}>
          <h2>{tr("Projects it could take")}</h2>
          {doable.length ? (
            doable.slice(0, 6).map((o) => <OfferRow key={o.id} s={s} o={o} teams={teams} />)
          ) : (
            <p className="small mute">{tr("No open project fits its people today.")}</p>
          )}
        </section>
      </div>
      {clients.length > 0 && (
        <section className="card stack" style={{ gap: 8 }}>
          <h2>{tr("Client list")}</h2>
          <div className="scroll" style={{ overflowX: "auto" }}>
            <table className="table" data-customer-detail>
              <thead>
                <tr>
                  <th>{tr("Client")}</th>
                  <th className="r">{tr("Revenue (12m)")}</th>
                  <th>{tr("Share")}</th>
                  <th className="r">{tr("People there")}</th>
                  <th className="r">{tr("Projects")}</th>
                  <th className="r">{tr("Owed")}</th>
                  <th className="r">{tr("Satisfaction")}</th>
                  <th className="r">{tr("Last paid")}</th>
                </tr>
              </thead>
              <tbody>
                {clients.slice(0, 20).map((c) => (
                  <tr key={c.name} data-customer={c.name}>
                    <td>
                      <b>
                        {c.cc && <Flag cc={c.cc} />} {c.name}
                      </b>
                    </td>
                    <td className="r num">{money(c.revenue)}</td>
                    <td style={{ minWidth: 110 }}>
                      <Bar v={Math.round(c.share * 100)} />
                      <span className="tiny mute">{Math.round(c.share * 100)}%</span>
                    </td>
                    <td className="r num">{c.seats || "—"}</td>
                    <td className="r num">{c.contracts || "—"}</td>
                    <td className={"r num " + (c.overdue > 0 ? "bad" : "")}>
                      {c.owed > 0 ? money(c.owed) : "—"}
                      {c.overdue > 0 && <div className="tiny">{tr("{{n}} overdue", { n: c.overdue })}</div>}
                    </td>
                    <td className="r num">{c.satisfaction != null ? `${c.satisfaction}%` : "—"}</td>
                    <td className="r num">{c.lastPaid != null ? shortDate(s, c.lastPaid) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

function TeamsSection({
  s,
  x,
  teams,
  edit,
  moveTeam,
  setMoveTeam,
}: {
  s: GameState;
  x: OutsourceSub;
  teams: Team[];
  edit: (id: string) => void;
  moveTeam: string;
  setMoveTeam: (id: string) => void;
}) {
  const free = spinOuts(s).filter((v) => !v.error),
    options = s.teams.filter((t) => free.some((v) => v.team === t.id)),
    chosen = options.find((t) => t.id === moveTeam) ?? options[0],
    ids = new Set(teams.map((t) => t.id)),
    jobs = s.jobs.filter((j) => ids.has(j.team));
  return (
    <section className="card stack" style={{ gap: 8 }}>
      <div className="cardh">
        <h2>{tr("Teams")}</h2>
        <button type="button" className="btn sm" onClick={() => openDeep("team", { team: "hiring" })}>
          {jobs.length ? tr("Hiring ({{n}} open posts)", { n: jobs.length }) : tr("Hiring")} ›
        </button>
      </div>
      {teams.map((t) => (
        <div key={t.id} className="row between small subteamrow" data-sub-team={t.id} style={{ gap: 8, flexWrap: "wrap" }}>
          <span>
            <b style={{ borderLeft: `4px solid ${t.color ?? "var(--line)"}`, paddingLeft: 8 }}>{tx(t.name)}</b>{" "}
            <span className="mute">{people(t.members.length)}</span>
          </span>
          <span className="row" style={{ gap: 4 }}>
            <button type="button" className="btn sm" onClick={() => edit(t.id)}>
              {tr("Edit team")}
            </button>
            <button
              type="button"
              className="btn sm ghost"
              disabled={teams.length < 2}
              title={teams.length < 2 ? tr("A company needs at least one team; close it instead.") : ""}
              onClick={() => dispatch({ t: "returnTeam", team: t.id })}
            >
              {tr("Return to parent")}
            </button>
          </span>
        </div>
      ))}
      {options.length > 0 && (
        <div className="row small" style={{ gap: 6, flexWrap: "wrap" }}>
          <span className="mute">{tr("Bring in another client team")}</span>
          <TeamPicker s={s} teams={options} value={chosen?.id ?? ""} onChange={setMoveTeam} label={tr("Team")} style={{ width: 190 }} />
          <button
            type="button"
            className="btn sm"
            disabled={!chosen}
            onClick={() => chosen && dispatch({ t: "moveTeamToSub", team: chosen.id, sub: x.id })}
          >
            {tr("Add team")}
          </button>
        </div>
      )}
      <span className="tiny mute">{tr("Whoever you hire into these teams works for this company.")}</span>
    </section>
  );
}

function Money({ s, x }: { s: GameState; x: OutsourceSub }) {
  const st = armOf(s, x.id),
    hist = st.history,
    lab = (h: { y: number; m: number }) => `${tr(MONTHS[h.m])} ${String(h.y).slice(2)}`,
    inv = s.receivables.filter((r) => r.sub === x.id).sort((a, b) => a.due - b.due),
    line = (l: string, v: number, strong = false, c = "") => (
      <div className={"row between small armline" + (strong ? " total" : "")}>
        {strong ? <b>{l}</b> : <span>{l}</span>}
        {strong ? <b className={"num " + c}>{money(v)}</b> : <span className="num">{money(v)}</span>}
      </div>
    );
  return (
    <div className="stack" style={{ gap: 12, marginTop: 12 }}>
      <div className="grid g2" style={{ alignItems: "start" }}>
        <section className="card stack" style={{ gap: 4 }}>
          <div className="cardh">
            <h2>{tr("Its own accounts")}</h2>
            <span className="tiny mute">{tr("a month")}</span>
          </div>
          {line(tr("Paid by clients, on average"), st.monthlyRevenue)}
          {line(tr("Salaries and social security"), -st.payroll)}
          {line(tr("Its share of the office"), -st.office)}
          {line(tr("Accountant and company filings"), -st.entity)}
          {line(tr("Profit/mo at today's cost"), st.monthlyRevenue - st.cost, true, st.monthlyRevenue >= st.cost ? "good" : "bad")}
          <span className="tiny mute">
            {st.months < 12
              ? tr("Income counts the {{n}} months since it was founded. Clients pay about a month after the work.", {
                  n: Math.max(1, Math.round(st.months)),
                })
              : tr("Income is the average of the last 12 months.")}
          </span>
        </section>
        <section className="card stack" style={{ gap: 4 }}>
          <h2>{tr("Coming in")}</h2>
          {line(tr("Signed work not invoiced yet"), st.pipeline)}
          {line(tr("Invoiced, not paid yet"), st.owed)}
          {inv.slice(0, 6).map((r) => (
            <div key={r.id} className="row between tiny armline">
              <span className={r.bad || r.due < s.day ? "bad" : "mute"}>
                {r.bad
                  ? tr("{{client}} · won't pay", { client: r.client })
                  : r.due < s.day
                    ? tr("{{client}} · {{n}} days late", { client: r.client, n: s.day - r.due })
                    : tr("{{client}} · due {{when}}", { client: r.client, when: shortDate(s, r.due) })}
              </span>
              <span className="num">{fmt$(r.amt)}</span>
            </div>
          ))}
        </section>
      </div>
      <section className="card stack" style={{ gap: 8 }}>
        <h2>{tr("Income and costs by month")}</h2>
        <Chart
          label={tr("Income and costs by month, last 12 months")}
          series={[
            { name: tr("Income"), v: hist.map((h) => h.revenue), c: "var(--acc)", area: true },
            { name: tr("Costs"), v: hist.map((h) => h.cost), c: "var(--warn)", dash: true },
          ]}
          fmt={money}
          labels={[lab(hist[0]), lab(hist[hist.length - 1])]}
          xl={(i) => lab(hist[i])}
        />
      </section>
    </div>
  );
}
