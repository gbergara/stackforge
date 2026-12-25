import { techRank } from "../../engine/data/roleTools";
import { ageOf, birthDate } from "../../engine/age";
import { TRACK_SKILLS } from "../../engine/data/people";
import { teamLabel } from "../../engine/teamNames";
import { SortableTable } from "../SortableTable";
import { dateLoc } from "../../engine/core";
import { tr, tx } from "../../i18n";
import { calDaysFor } from "../../engine/holidays";
import { hqCountry } from "../../engine/ledger";
import { ClientStats } from "./ClientStats";
import { Invoices } from "./Finance";
import { CollectionTimeline } from "../CollectionHistory";
import { useDeepTab } from "../kit";
import { adbudg } from "../../engine/models";
import { owedBy } from "../../engine/collections";
import { useEffect, useState } from "react";
import { fmt$, isSolo, shortDate, year, type GameState, type Offer } from "../../engine";
import { jobHolidays } from "../../engine/vacation";
import { netPay, salaryStr } from "../../engine/life";
import { Flag } from "../face";
import { CNAME } from "../../engine/data/people";
import {
  TRAIT_GOOD,
  TRAIT_LABEL,
  contractPct,
  gigLambda,
  gigPayFor,
  knowsClient,
  owedTotal,
  profile,
  projectLambda,
  teamMeetsBar,
  clientTeams,
  jobLimit,
} from "../../engine/contracts";
import { dayRate } from "../../engine/data/gigs";
import { nextJobShare, techLevel } from "../../engine/work";
import { offerEta, autoPick, clientTeam, salesLead, clientPolicy, clientPolicyCheck } from "../../engine/contracts";
import { priceLevel, cityById, homeCityOf } from "../../engine/data/offices";
import { openDeep } from "../kit";
import { Av, Bar, Pill, Tabs, type Props } from "../kit";
import { passP } from "../../engine/career";
import { slowdown, etaAt, contractShare, penRate, PEN_CAP, teamFreeIn, jobNeeds } from "../../engine/contracts";
import { LV, flag } from "../../engine/data/people";
import { SKILL_DEF, SKILL_IDS, skillsOf } from "../../engine/data/skills";
import { knowsYou, nextStep } from "../../engine/career";
export const roleLabel = (x: { role?: string; lvl?: number; track?: number }) =>
  x.track != null ? (x.role ?? "") : `${LV[x.lvl ?? 1]} ${x.role ?? "developer"}`;
import { core } from "../../engine/people";
import { demand } from "../../engine/macro";
import { extensionP, flexKnown, flexLabel, typeFlex } from "../../engine/extensions";
import { dispatch } from "../store";
import { ClientPolicyCard } from "../ClientPolicy";

function Traits({ s, name }: { s: GameState; name: string }) {
  if (!knowsClient(s, name))
    return <span className="dim tiny">{tr("New client: you'll learn how they negotiate and pay by working with them.")}</span>;
  const pr = profile(s, name);
  const t = Object.entries(pr).filter(([k, v]) => TRAIT_LABEL[k][v]);
  return (
    <div className="reqs">
      {t.length ? (
        t.map(([k, v]) => (
          <Pill key={k} k={TRAIT_GOOD.has(v) ? "good" : "bad"}>
            {TRAIT_LABEL[k][v]}
          </Pill>
        ))
      ) : (
        <Pill>{tr("Easy-going")}</Pill>
      )}
    </div>
  );
}

const eta = offerEta;

function FlexLine({ s, client, type, big }: { s: GameState; client: string; type: string; big: boolean }) {
  const c = s.clients[client];
  const k = c ? flexKnown(c) : { f: typeFlex(type, big), known: false };
  return (
    <span className="small mute" title={tr("How readily they move a deadline if you ask")}>
      {tr("Deadlines:")} <b className={k.f >= 0.45 ? "good" : k.f < 0.28 ? "bad" : "warn"}>{flexLabel(k.f)}</b>
      {k.known ? "" : tr(" (typical for a {{type}}; you'll know after working with them)", { type: tx(type) })}
    </span>
  );
}
function ExtBox({ s, c }: { s: GameState; c: import("../../engine").Contract }) {
  const [days, setDays] = useState(7);
  const p = extensionP(s, c, days),
    asks = c.asks ?? 0;
  return (
    <div className="row small" style={{ gap: 8, marginBottom: 8 }}>
      <FlexLine s={s} client={c.client} type={c.ctype} big={!!c.big} />
      {c.ext ? <Pill k="info">{tr("+{{ext}} days granted", { ext: c.ext })}</Pill> : null}
      <span style={{ marginLeft: "auto" }} className="row">
        <div className="seg" role="group" aria-label={tr("Extra days")}>
          {[3, 7, 14].map((d) => (
            <button key={d} aria-pressed={days === d} onClick={() => setDays(d)}>
              +{d}d
            </button>
          ))}
        </div>
        <button
          className="btn sm"
          disabled={asks >= 2}
          title={asks >= 2 ? tr("You've asked twice already") : tr("Every request costs a little goodwill; a no costs more")}
          onClick={() => dispatch({ t: "askExtension", id: c.id, days })}
        >
          {tr("Ask for more time · {{v0}}%", { v0: Math.round(p * 100) })}
        </button>
      </span>
    </div>
  );
}

function AssignBox({ s, c }: { s: GameState; c: import("../../engine").Contract }) {
  const me = s.people.find((p) => p.founder)!;
  const mine = s.teams.find((t) => t.members.includes(me.id));
  const [team, setTeam] = useState(mine?.id ?? s.teams[0]?.id ?? "");
  const [share, setShare] = useState(1);
  const busy = (s.teams.find((t) => t.id === team)?.alloc.length ?? 0) > 0;
  return (
    <div className="row" style={{ marginTop: 10, borderTop: "1px solid var(--line)", paddingTop: 10 }}>
      <span className="warn small">{tr("Nobody is working on this.")}</span>
      <select aria-label={tr("Team")} value={team} onChange={(e) => setTeam(e.target.value)} style={{ width: "auto" }}>
        {s.teams.map((t) => (
          <option key={t.id} value={t.id}>
            {teamLabel(t)}
            {t.members.includes(me.id) ? tr(" (you)") : ""}
          </option>
        ))}
      </select>
      {busy && !!s.teams.find((t) => t.id === team)?.manual && (
        <label className="row small" style={{ gap: 6 }}>
          <span className="mute">{tr("Time")}</span>
          <input
            type="range"
            min={10}
            max={100}
            step={5}
            value={share * 100}
            onChange={(e) => setShare(+e.target.value / 100)}
            style={{ width: 110 }}
          />
          <span className="num">{Math.round(share * 100)}%</span>
        </label>
      )}
      <button className="btn sm primary" onClick={() => dispatch({ t: "assignContract", id: c.id, team, share: busy ? share : 1 })}>
        {tr("Assign")}
      </button>
    </div>
  );
}

/** [#100] where a CV job was: flag, city and country, and remote or on site */
function CvPlace({ city, remote }: { city?: string; remote?: boolean }) {
  if (!city) return null;
  const c = cityById(city);
  return (
    <div className="tiny mute">
      <Flag cc={c.cc} /> {tx(c.l)}, {tr(CNAME[c.cc] ?? c.cc)}
      {remote != null && ` · ${remote ? tr("remote") : tr("on site")}`}
    </div>
  );
}
export function CV({ s }: { s: GameState }) {
  const me = s.people.find((p) => p.founder)!;
  const my = (d: number) =>
    new Date(new Date(s.start).getTime() + d * 864e5).toLocaleDateString(dateLoc(), { month: "short", year: "numeric" });
  const span = (a: number, b?: number) => {
    const m = Math.max(1, Math.round(((b ?? s.day) - a) / 30.4));
    return `${m >= 12 ? `${Math.floor(m / 12)} yr${m >= 24 ? "s" : ""} ` : ""}${m % 12 ? `${m % 12} mo` : ""}`.trim();
  };
  const clients = Object.values(s.clients)
    .filter((c) => c.gigs > 0)
    .sort((a, b) => b.gigs - a.gigs);
  const techs = Object.entries(me.tp)
    .filter(([, v]) => v >= 5)
    .sort((a, b) => b[1] - a[1]);
  return (
    <div className="cvpage card">
      <div className="row" style={{ gap: 14, alignItems: "center" }}>
        <Av p={me} xl />
        <div>
          <h2 style={{ margin: 0 }}>{tr("Curriculum vitae")}</h2>
          <div className="mute small">
            {me.name === "You" ? tr("You") : me.name} · <Flag cc={me.cc} />{" "}
            {tr("Spain · {{v0}}", {
              v0: s.company
                ? `${s.myRoles?.[s.myRoles.length - 1]?.title ?? "Founder"} of ${tx(s.company.name)}`
                : s.employment
                  ? `${roleLabel(s.employment)} at ${s.employment.client}`
                  : tr("Available"),
            })}
          </div>
        </div>
        <div style={{ marginLeft: "auto", textAlign: "right" }} className="small">
          <div className="mute">{tr("Date of birth")}</div>
          <b className="num">{birthDate(s).toLocaleDateString(dateLoc(), { day: "numeric", month: "long", year: "numeric" })}</b>
          <div className="mute">{tr("{{age}} years old", { age: Math.floor(ageOf(s)) })}</div>
        </div>
        <div style={{ textAlign: "right" }} className="small">
          <div className="mute">{tr("Reputation")}</div>
          <b className="num">{Math.round(s.rep)}</b>
        </div>
      </div>
      <div className="cvgrid">
        <section>
          <h4>{tr("Experience")}</h4>
          {s.company && (
            <div className="cvjob">
              <div className="row between">
                <b>{tx(s.company.name)}</b>
                <span className="mute small num">{tr("{{v0}}–now", { v0: s.company.founded ?? "" })}</span>
              </div>
              {(s.myRoles?.length ? s.myRoles : [{ day: s.regDay ?? 0, title: tr("Founder") }])
                .slice()
                .reverse()
                .map((r, k) => (
                  <div key={k} className="small">
                    {tx(r.title)} <span className="dim">{tr("· from {{v0}}", { v0: my(r.day) })}</span>
                  </div>
                ))}
              <CvPlace city={s.offices.find((o) => o.id === s.hq)?.city ?? homeCityOf(s)} />
              <div className="dim tiny">{tr("Your company · {{length}} people", { length: s.people.length })}</div>
            </div>
          )}
          {s.cv
            .slice()
            .reverse()
            .map((j, i) => (
              <div key={i} className="cvjob">
                <div className="row between">
                  <b>{j.company}</b>
                  <span className="mute small num">
                    {my(j.from)} – {j.to != null ? my(j.to) : "now"} · {span(j.from, j.to)}
                  </span>
                </div>
                {j.roles
                  .slice()
                  .reverse()
                  .map((r, k) => (
                    <div key={k} className="small">
                      {tx(r.title)} <span className="dim">{tr("· from {{v0}}", { v0: my(r.day) })}</span>
                    </div>
                  ))}
                <CvPlace city={j.city} remote={j.remote} />
                <div className="dim tiny">
                  {tx(j.ctype)}
                  {j.why ? ` · ${tx(j.why)}` : ""}
                </div>
              </div>
            ))}
          {clients.length > 0 && (
            <div className="cvjob">
              <div className="row between">
                <b>{tr("Freelance")}</b>
                <span className="mute small num">{s.gigsDone === 1 ? tr("1 job") : tr("{{count}} jobs", { count: s.gigsDone })}</span>
              </div>
              <div className="small">
                {clients
                  .slice(0, 8)
                  .map((c) => `${tx(c.name)} (${c.gigs})`)
                  .join(" · ")}
                {clients.length > 8 ? tr(" and {{v0}} more", { v0: clients.length - 8 }) : ""}
              </div>
              <div className="dim tiny">
                {tr("{{length}} happy clients · {{v1}} on time, {{v2}} late", {
                  length: clients.filter((c) => c.sat >= 70).length,
                  v1: clients.reduce((a, c) => a + c.onTime, 0),
                  v2: clients.reduce((a, c) => a + c.late, 0),
                })}
              </div>
            </div>
          )}
          {!s.cv.length && !clients.length && !s.company && (
            <div className="empty">
              <b>{tr("Nothing yet")}</b>
              {tr("Everyone starts somewhere: an internship, or a first small gig.")}
            </div>
          )}
        </section>
        <section>
          <h4>{tr("Skills")}</h4>
          {/* [#183] ten skills, rated from O*NET by your role (Engine → Skills) */}
          {(() => {
            const sx = skillsOf(me);
            return SKILL_IDS.map((k) => [k, sx[k]] as const)
              .sort((a, b) => b[1] - a[1])
              .map(([k, v]) => (
                <div key={k} className="skrow">
                  <span>{tr(SKILL_DEF[k].l)}</span>
                  <Bar v={v} />
                  <span className="num small">{Math.round(v)}</span>
                </div>
              ));
          })()}
          <h4 style={{ marginTop: 14 }}>{tr("Languages and tools")}</h4>
          {techs.length ? (
            <div className="chips">
              {techs.map(([t, v]) => (
                <span key={t} className="tchip" title={`${Math.round(v)}/100`}>
                  {tr("{{tool}}: {{stage}}", { tool: t, stage: techRank(v) })}
                </span>
              ))}
            </div>
          ) : (
            <p className="mute small">{tr("None yet.")}</p>
          )}
          <h4 style={{ marginTop: 14 }}>{tr("Languages")}</h4>
          <p className="small">{tr("Spanish (native){{v0}}", { v0: year(s) >= 1998 ? tr(" · English (school)") : "" })}</p>
        </section>
      </div>
    </div>
  );
}

const lvlWord = (v: number) => (v >= 5 ? techRank(v) : tr("new to you"));
function Needs({ s, o }: { s: GameState; o: Offer }) {
  const rows = jobNeeds(s, o);
  return (
    <div className="needs" role="group" aria-label={tr("What the job is made of")}>
      {rows.map((r) => (
        <div key={r.kind} className="need">
          <span className="nk">{tx(r.kind)}</span>
          <span className="num dim">{Math.round(r.share * 100)}%</span>
          {r.tech ? <span className="tchip">{r.tech}</span> : <span className="dim small">{tr("no special tools")}</span>}
          {r.tech && (
            <span className={"small " + (r.level! >= 35 ? "good" : r.level! >= 5 ? "warn" : "mute")}>
              {lvlWord(r.level!)}
              {r.level! >= 5 ? ` · ${Math.round(r.level!)}` : ""}
            </span>
          )}
          {r.gain > 0 && (
            <span className="small info" title={tr("What you'd learn by doing this part (power law of practice)")}>
              {tr("you’d gain +{{gain}}", { gain: r.gain })}
            </span>
          )}
        </div>
      ))}
    </div>
  );
}

/** Sales autopilot: a salesperson takes suitable client work for the client team, by your rules. */
function AutoPilot({ s }: { s: GameState }) {
  const pol = clientPolicy(s),
    a = {
      on: s.autoClients?.on ?? false,
      minDay: pol.minDay,
      maxJobs: pol.maxJobs,
      neg: pol.neg,
    };
  const sp = salesLead(s),
    t = clientTeam(s),
    pick = autoPick(s);
  const set = (v: Partial<typeof a>) => dispatch({ t: "clientPolicy", v });
  const toggle = () => dispatch({ t: "autoClients", v: { on: !a.on } });
  return (
    <div className="card stack" style={{ gap: 6, marginBottom: 12 }}>
      <div className="row between">
        <b>
          {tr("Sales autopilot")} {a.on ? <Pill k="good">{tr("On")}</Pill> : <Pill>{tr("Off")}</Pill>}
        </b>
        {sp && t ? (
          <button className={"btn sm" + (a.on ? "" : " primary")} onClick={toggle}>
            {a.on ? tr("Turn off") : tr("Turn on")}
          </button>
        ) : (
          // [#219] only without a salesperson (the hidden attribute lost to .btn's display)
          !sp && (
            <button
              className="btn sm"
              onClick={() => {
                sessionStorage.setItem("sf.jobpos", "sales");
                openDeep("team", { team: "hiring" });
              }}
            >
              {tr("Hire a salesperson")}
            </button>
          )
        )}
      </div>
      <span className="mute small">
        {sp ? (
          <>
            {tr("{{v0}} (your {{v1}}salesperson) can take client work for", {
              v0: sp.name.split(" ")[0],
              v1: sp.level >= 4 ? "senior " : "",
            })}{" "}
            {t ? <b>{teamLabel(t)}</b> : tr("your client team")}{" "}
            {tr(
              "without asking you: only jobs the team qualifies for, paying at least your minimum, that it can finish on time without delaying the work it already has. The best paid per day first, at most one a day. Before signing, {{v0}} negotiates what you tick below: deadlines up to 50% too short are worth a try if they may ask for more time.",
              { v0: sp.name.split(" ")[0] },
            )}
          </>
        ) : (
          tr(
            "A salesperson can take client work for you automatically, by rules you set: minimum day rate, how many jobs at once, never late. Hire one to turn it on.",
          )
        )}
      </span>
      {sp && !t && (
        <span className="small warn">
          {tr("No team is responsible for client work. Set one on Team → Teams (Responsible for: Client work).")}
        </span>
      )}
      {sp && t && (
        <div className="row small" style={{ gap: 14, flexWrap: "wrap" }}>
          <label className="row" style={{ gap: 6 }}>
            <span className="mute">{tr("At least")}</span>
            <input
              type="number"
              min={0}
              step={10}
              value={a.minDay}
              style={{ width: 80 }}
              onChange={(e) => set({ minDay: Math.max(0, +e.target.value || 0) })}
            />
            <span className="mute">{tr("a person-day")}</span>
          </label>
          <label className="row" style={{ gap: 6 }}>
            <span className="mute">{tr("Up to")}</span>
            <select value={a.maxJobs} onChange={(e) => set({ maxJobs: +e.target.value })} style={{ width: "auto" }}>
              <option value={0}>{tr("Auto: 1 per 3 people")}</option>
              {[1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
            <span className="mute">
              {tr("jobs at once per client team{{v0}}", {
                v0:
                  a.maxJobs === 0
                    ? tr(" (now {{v0}})", {
                        v0: clientTeams(s)
                          .map((x) => `${tx(x.name)} ${jobLimit(s, x)}`)
                          .join(", "),
                      })
                    : clientTeams(s).length > 1
                      ? tr(" ({{length}} teams)", { length: clientTeams(s).length })
                      : "",
              })}
            </span>
          </label>
          <span className="dim">{tr("Market day rate ≈ {{v0}}", { v0: fmt$(Math.round(dayRate(year(s)) * priceLevel(s))) })}</span>
        </div>
      )}
      {sp && t && (
        <div className="row small" style={{ gap: 12, flexWrap: "wrap" }}>
          <span className="mute">{tr("{{v0}} may negotiate:", { v0: sp.name.split(" ")[0] })}</span>
          {(
            [
              ["price", tr("a higher price"), tr("Only where they think there's room; a small risk the client walks away")],
              ["time", tr("more time"), tr("When your team's estimate is tight against the deadline")],
              ["pay", tr("a deposit and faster payment"), tr("When the client is the kind who agrees")],
            ] as const
          ).map(([k, l, tip]) => (
            <label key={k} className="row" style={{ gap: 4 }} title={tip}>
              <input type="checkbox" checked={a.neg?.[k] !== false} onChange={(e) => set({ neg: { ...a.neg, [k]: e.target.checked } })} />
              {l}
            </label>
          ))}
        </div>
      )}
      {sp && t && a.on && (
        <span className="dim tiny">
          {pick.o
            ? tr("Next pick: {{client}}, {{title}} ({{v2}} a day).", {
                client: pick.o.client,
                title: pick.o.title,
                v2: fmt$(Math.round(gigPayFor(s, pick.o) / pick.o.d)),
              })
            : pick.why}
        </span>
      )}
    </div>
  );
}

function OfferList({ s, def }: { s: GameState; def: number }) {
  const list = s.offers.slice().sort((a, b) => b.arr - a.arr);
  const [sel, setSel] = useState(list[0]?.id);
  const o = list.find((x) => x.id === sel) ?? list[0];
  const tid = s.teams.find((t) => t.members.length)?.id ?? "t0";
  return (
    <div className="md">
      <div className="mdlist" role="listbox" aria-label={tr("Offers")}>
        {list.map((x) => {
          const bar = teamMeetsBar(s, tid, x);
          return (
            <button key={x.id} role="option" aria-selected={x.id === o?.id} className="mditem" onClick={() => setSel(x.id)}>
              <div className="row between" style={{ flexWrap: "nowrap" }}>
                <b className="ell">{tx(x.title)}</b>
                <span className="num">{fmt$(gigPayFor(s, x))}</span>
              </div>
              <div className="row between small mute" style={{ flexWrap: "nowrap" }}>
                <span className="ell">
                  {x.client}
                  {(() => {
                    const t = [
                      ...new Set(
                        jobNeeds(s, x)
                          .map((n) => n.tech)
                          .filter(Boolean),
                      ),
                    ];
                    return t.length ? ` · ${t.join(", ")}` : "";
                  })()}
                </span>
                <span className={bar.ok ? "" : "warn"}>{bar.ok ? tr("{{dl}} working days", { dl: x.dl }) : `needs ${x.need}`}</span>
              </div>
            </button>
          );
        })}
      </div>
      <div className="mddetail">{o && <OfferCard key={o.id + def} s={s} o={o} def={def} />}</div>
    </div>
  );
}

function OfferCard({ s, o, def }: { s: GameState; o: Offer; def: number }) {
  const eligible = s.teams.filter((t) => t.members.length);
  const ct = eligible.find((t) => t.focus === "clients");
  const [team, setTeam] = useState((ct && teamMeetsBar(s, ct.id, o) ? ct : eligible[0])?.id ?? "t0");
  const busy = (s.teams.find((t) => t.id === team)?.alloc.length ?? 0) > 0;
  // [#220] a team with fixed percentages starts from the share it gives client jobs; you can still move it for this one
  const tm = s.teams.find((t) => t.id === team),
    fixed = tm ? nextJobShare(tm as never) : null;
  const [share, setShare] = useState(fixed ?? def);
  const bar = teamMeetsBar(s, team, o);
  const pay = gigPayFor(s, o);
  const days = eta(s, o, team, busy ? share : 1);
  const late = days > o.dl;
  const blocked = s.employment
    ? tr("You have a full-time job.")
    : o.kind === "project" && !s.company
      ? tr("Projects need a company.")
      : o.big && !s.company
        ? tr("They only hire registered businesses (they need a proper invoice).")
        : !bar.ok
          ? tr("Needs skill {{need}} on the main task (best on this team: {{v1}}).", { need: o.need, v1: Math.round(bar.best) })
          : "";
  return (
    <article className="card offer">
      <div className="top2">
        <div>
          <div className="mute small">
            {tx(o.ctype)} · {o.client}
            {o.kind === "project" && (
              <>
                {" "}
                · <Pill k="info">{tr("Project")}</Pill>
              </>
            )}
            {s.clients[o.client] && (
              <>
                {" "}
                · <span className="good">{tr("returning, satisfaction {{v0}}", { v0: Math.round(s.clients[o.client].sat) })}</span>
              </>
            )}
          </div>
          <h3 style={{ marginTop: 4 }}>{tx(o.title)}</h3>
        </div>
        <div className="price">
          <b>{fmt$(pay)}</b>
          <span className="mute small num">{fmt$(pay / o.d)}/person-day</span>
        </div>
      </div>
      <p className="mute small">{tx(o.desc)}</p>
      <Traits s={s} name={o.client} />
      <div className="reqs">
        <Pill k={bar.ok ? "good" : "bad"}>{tr("Skill {{need}}+", { need: o.need })}</Pill>
        <Pill>{tr("~{{d}} person-days", { d: o.d })}</Pill>
      </div>
      <Needs s={s} o={o} />
      <div className="row small">
        <span className="mute">{tr("Negotiate:")}</span>
        <button className="btn sm" disabled={o.neg.p} onClick={() => dispatch({ t: "negotiate", id: o.id, kind: "p10" })}>
          +10%
        </button>
        <button className="btn sm" disabled={o.neg.p} onClick={() => dispatch({ t: "negotiate", id: o.id, kind: "p25" })}>
          +25%
        </button>
        <button className="btn sm" disabled={o.neg.t} onClick={() => dispatch({ t: "negotiate", id: o.id, kind: "t" })}>
          {tr("More time")}
        </button>
        <button className="btn sm" disabled={o.neg.d || o.dep >= 0.5} onClick={() => dispatch({ t: "negotiate", id: o.id, kind: "dep" })}>
          50% upfront
        </button>
        <button className="btn sm" disabled={o.neg.n || !o.net} onClick={() => dispatch({ t: "negotiate", id: o.id, kind: "net" })}>
          {tr("Pay on delivery")}
        </button>
        {salesLead(s) && !(o.neg.p && o.neg.t && o.neg.d && o.neg.n) && (
          <button
            className="btn sm primary"
            title={tr(
              "{{v0}} reads the client (sales skill {{v1}}): pushes the price only where there's room, asks for time if the deadline is tight, and for a deposit and faster payment when the client is open to it",
              { v0: salesLead(s)!.name.split(" ")[0], v1: Math.round(salesLead(s)!.sk[3]) },
            )}
            onClick={() => dispatch({ t: "salesNegotiate", id: o.id, team })}
          >
            {tr("Let {{v0}} negotiate", { v0: salesLead(s)!.name.split(" ")[0] })}
          </button>
        )}
      </div>
      {(() => {
        const owes = owedBy(s, o.client),
          cl0 = s.clients[o.client],
          tot = owes.reduce((x, i) => x + i.amt, 0),
          nc = o.neg.c ?? {};
        return (
          <>
            {(owes.length > 0 || (cl0?.unpaid ?? 0) > 0 || (cl0?.latePay ?? 0) > 1) && (
              <p className="small warn">
                {tr("{{v0}} Protect yourself with a clause.", {
                  v0: owes.length
                    ? tr("{{client}} still owes you {{v1}} ({{v2}} days late).", {
                        client: o.client,
                        v1: fmt$(tot),
                        v2: Math.max(...owes.map((i) => s.day - i.due)),
                      })
                    : cl0?.unpaid
                      ? tr("{{client}} never paid you {{v1}}.", { client: o.client, v1: cl0.unpaid === 1 ? "once" : `${cl0.unpaid} times` })
                      : tr("{{client}} has paid you late {{latePay}} times.", { client: o.client, latePay: cl0!.latePay }),
                })}
              </p>
            )}
            <div className="row small">
              <span className="mute">{tr("Clauses:")}</span>
              <button
                className="btn sm"
                disabled={!!nc.late || !!o.cl?.late}
                title={tr("Late-payment interest written into the contract: they pay sooner and a burofax works better")}
                onClick={() => dispatch({ t: "clause", id: o.id, kind: "late" })}
              >
                {o.cl?.late ? tr("✓ Late fees") : tr("Late fees")}
              </button>
              <button
                className="btn sm"
                disabled={!!nc.keep || !!o.cl?.keep}
                title={tr("You hand over the code only once they've paid: they rarely default")}
                onClick={() => dispatch({ t: "clause", id: o.id, kind: "keep" })}
              >
                {o.cl?.keep ? tr("✓ Code held until paid") : tr("Code held until paid")}
              </button>
              {owes.length > 0 && (
                <button className="btn sm" disabled={!!nc.settle} onClick={() => dispatch({ t: "clause", id: o.id, kind: "settle" })}>
                  {tr("Pay the {{v0}} first", { v0: fmt$(tot) })}
                </button>
              )}
            </div>
          </>
        );
      })()}
      {o.replies.length > 0 && (
        <div className="stack" style={{ gap: 4 }}>
          {o.replies.map((r, i) => (
            <div key={i} className="quote">
              {r}
            </div>
          ))}
        </div>
      )}
      <p className="small">
        <b>{tr("Payment:")}</b> {o.dep ? tr("{{v0}}% upfront, the rest ", { v0: Math.round(o.dep * 100) }) : "all "}
        {o.net ? tr("{{net}} days after delivery", { net: o.net }) : tr("on delivery")} · <b>{tr("Deadline")}</b>{" "}
        {tr("{{dl}} working days", { dl: o.dl })}{" "}
        <span className="dim">
          {tr("(due {{v0}} if you sign today; weekends and holidays don't count)", {
            v0: shortDate(s, s.day + calDaysFor(s, s.day, o.dl, hqCountry(s))),
          })}
        </span>{" "}
        · <FlexLine s={s} client={o.client} type={o.ctype} big={o.big} />{" "}
        {tr("· late: −{{v0}}% a day, up to −{{v1}}%; very late and they cancel · open {{v2}} more days", {
          v0: Math.round(penRate(o) * 100),
          v1: Math.round(PEN_CAP * 100),
          v2: o.exp - s.day,
        })}
      </p>
      {(() => {
        const f = teamFreeIn(s, team);
        return f.days > 0 ? (
          <p className="small mute">
            {tr("{{name}} is {{v1}}% committed to client work and free again in ≈{{days}} days.", {
              name: s.teams.find((t) => t.id === team)?.name,
              v1: Math.round(f.committed * 100),
              days: f.days,
            })}
          </p>
        ) : null;
      })()}
      {(() => {
        const chk = clientPolicyCheck(s, o, team);
        return chk.ok ? null : (
          <p className="tiny warn" style={{ margin: 0 }}>
            {tr("Policy check:")} {chk.reasons.slice(0, 2).join(" ")} {tr("You can still take it manually.")}
          </p>
        );
      })()}
      <div className="row" style={{ borderTop: "1px solid var(--line)", paddingTop: 10 }}>
        {eligible.length > 1 && (
          <select aria-label={tr("Team")} value={team} onChange={(e) => setTeam(e.target.value)} style={{ width: "auto" }}>
            {eligible.map((t) => (
              <option key={t.id} value={t.id}>
                {teamLabel(t)}
              </option>
            ))}
          </select>
        )}
        {busy && (
          <label className="row small" style={{ gap: 6 }}>
            <span className="mute">{tr("Time")}</span>
            <input
              type="range"
              min={10}
              max={100}
              step={5}
              value={share * 100}
              onChange={(e) => setShare(+e.target.value / 100)}
              style={{ width: 110 }}
              aria-label={tr("Share of the team's time")}
            />
            <span className="num">{Math.round(share * 100)}%</span>
          </label>
        )}
        <span className={"small " + (late ? "warn" : "mute")}>
          {tr("≈ {{v0}} working days{{v1}}", { v0: Number.isFinite(days) ? days : "—", v1: late ? tr(" · late (−10%)") : "" })}
        </span>
        <span className="spacer" />
        <button
          className="btn primary"
          disabled={!!blocked}
          title={blocked}
          onClick={() => dispatch({ t: "takeOffer", id: o.id, team, share: busy ? share : 1 })}
        >
          {blocked ? tr("Can't take") : tr("Take it")}
        </button>
      </div>
      {blocked && <span className="warn tiny">{blocked}</span>}
      {busy &&
        !blocked &&
        slowdown(s, team, share).map(({ c, left, now, after }) => (
          <span key={c.id} className={"tiny " + (after != null && after > left ? "warn" : "mute")}>
            {now != null && after != null
              ? after > left
                ? tr("Slows {{title}}: ≈{{now}}d → ≈{{after}}d, {{d}} days past its deadline", {
                    title: c.title,
                    now,
                    after,
                    d: after - left,
                  })
                : tr("Slows {{title}}: ≈{{now}}d → ≈{{after}}d, {{d}} days to spare", { title: c.title, now, after, d: left - after })
              : tr("Slows {{title}}: {{left}} days to its deadline (not enough progress yet to estimate)", { title: c.title, left })}
          </span>
        ))}
    </article>
  );
}

/** Your current job and any job offer (Client work and Personal → Jobs for you). */
/** [#94] remote, or on site in the employer's city (older saves and local openings: where you live) */
function WorkPlace({ s, remote, city }: { s: GameState; remote?: boolean; city?: string }) {
  return remote ? (
    <Pill k="info">{tr("Remote")}</Pill>
  ) : (
    <Pill>{tr("On site · {{city}}", { city: cityById(city ?? homeCityOf(s)).l })}</Pill>
  );
}
/** [#95] your holidays and your evenings on your own products (the job card and the job page) */
export function JobTime({ s }: { s: GameState }) {
  const e = s.employment;
  if (!e) return null;
  return (
    <>
      {(() => {
        const h = jobHolidays(s),
          me = s.people.find((p) => p.founder)!;
        return (
          <div className="row small" style={{ marginTop: 10, gap: 8 }}>
            <span className="mute">{tr("Holidays")}</span>
            <b className="num">{tr("{{left}} of {{total}} days left", { left: h.left, total: h.total })}</b>
            <span className="dim">{tr("· fatigue {{v0}}%", { v0: Math.round(me.fatigue) })}</span>
            {me.vac ? (
              <Pill k="info">
                {tr("{{v0}}: {{days}} day{{v2}}, back {{v3}}", {
                  v0: s.day >= me.vac.from ? tr("On holiday") : tr("Booked"),
                  days: me.vac.days,
                  v2: me.vac.days === 1 ? "" : "s",
                  v3: shortDate(s, me.vac.to + 1),
                })}
              </Pill>
            ) : (
              <span className="row" style={{ gap: 4, marginLeft: "auto" }}>
                {[
                  [1, tr("A day off")],
                  [5, tr("A week")],
                  [10, tr("Two weeks")],
                ].map(([d, l]) => (
                  <button
                    key={d}
                    className="btn sm"
                    disabled={h.left < (d as number)}
                    onClick={() => dispatch({ t: "myVacation", days: d as number })}
                  >
                    {l}
                  </button>
                ))}
              </span>
            )}
          </div>
        );
      })()}
      <label className="row small" style={{ marginTop: 10 }}>
        <span className="mute">{tr("Evenings on your own products")}</span>
        <input
          type="range"
          min={0}
          max={50}
          step={5}
          value={e.sideShare * 100}
          onChange={(x) => dispatch({ t: "sideShare", v: +x.target.value / 100 })}
          style={{ width: 160 }}
        />
        <span className="num">{(e.sideShare * 10).toFixed(1)} h/day</span>
        <span className="dim">{tr("more hours, more fatigue")}</span>
      </label>
    </>
  );
}
export function MyJob({ s }: { s: GameState }) {
  const e = s.employment,
    jo = s.jobOffer;
  return (
    <>
      {e && (
        <div className="card" style={{ borderColor: "var(--info)", marginBottom: 14 }}>
          <div className="row between">
            <div>
              <h3>
                {roleLabel(e)} at {e.client} <WorkPlace s={s} remote={e.remote} city={e.city} />
              </h3>
              <p className="mute small">
                {(() => {
                  // whole sentences, so each language can word them its own way
                  const months = Math.round((s.day - e.since) / 30),
                    n = nextStep(s),
                    days = e.raiseAt - s.day,
                    when =
                      days > 0
                        ? e.intern
                          ? tr("Internship review in {{days}} days", { days })
                          : tr("Next review in {{days}} days", { days })
                        : e.intern
                          ? tr("Internship review soon")
                          : tr("Next review soon"),
                    step = n.top
                      ? tr("You're at the top of the ladder.")
                      : Math.round(n.have) >= n.need
                        ? tr("Your {{skill}} {{have}} already meets the {{title}} bar.", {
                            skill: tx(n.skill),
                            have: Math.round(n.have),
                            title: tx(n.title),
                          })
                        : tr("{{title}} needs {{skill}} {{need}} (you: {{have}}).", {
                            title: tx(n.title),
                            skill: tx(n.skill),
                            need: n.need,
                            have: Math.round(n.have),
                          });
                  return tr("{{pay}}, {{time}} in. {{when}}: {{step}} No freelancing while employed.", {
                    pay: salaryStr(e.salary, s),
                    time: months === 1 ? tr("1 month") : tr("{{count}} months", { count: months }),
                    when,
                    step,
                  });
                })()}
              </p>
            </div>
            <div className="row">
              <button className="btn" onClick={() => dispatch({ t: "askPromotion" })}>
                {tr("Ask for a promotion")}
              </button>
              <button className="btn" onClick={() => openDeep("life", { life: "job" })}>
                {tr("Your contract")}
              </button>
              {e.leaving != null ? (
                <Pill k="warn">{tr("Last day {{date}}", { date: shortDate(s, e.leaving) })}</Pill>
              ) : (
                <button className="btn danger" onClick={() => dispatch({ t: "resign" })}>
                  {tr("Hand in your notice")}
                </button>
              )}
            </div>
          </div>
          <JobTime s={s} />
        </div>
      )}
      {jo && (
        <div className="card" style={{ borderColor: "var(--acc)", marginBottom: 14 }}>
          <h3>{tr("{{client}} offers you a full-time job", { client: jo.client })}</h3>
          <p className="mute small" style={{ margin: "6px 0 10px" }}>
            {tr("{{v0}}, steady. You'd stop freelancing; your products get your evenings. Expires in {{v1}} days.{{v2}}", {
              v0: salaryStr(jo.salary, s),
              v1: jo.expires - s.day,
              v2: !isSolo(s) && tr(" You have employees, so you can't accept."),
            })}
          </p>
          <div className="row">
            <button className="btn primary" onClick={() => dispatch({ t: "acceptJob" })}>
              {tr("Accept")}
            </button>
            <button className="btn" onClick={() => dispatch({ t: "counterJob" })}>
              {tr("Ask for 15% more")}
            </button>
            <button className="btn ghost" onClick={() => dispatch({ t: "declineJob" })}>
              {tr("Decline")}
            </button>
          </div>
        </div>
      )}
    </>
  );
}

/** Companies hiring someone like you (Personal → Jobs for you). */
export function JobsForYou({ s }: { s: GameState }) {
  const me = core(s.people.find((p) => p.founder)!);
  return (
    <div className="stack">
      <MyJob s={s} />
      <p className="mute small">
        {tr(
          "Companies hiring someone like you. The economy matters: demand is ×{{v0}} this year. Your skill {{v1}}, reputation {{v2}}.{{v3}}",
          {
            v0: demand(s).toFixed(2),
            v1: Math.round(me),
            v2: Math.round(s.rep),
            v3: s.employment
              ? tr(" You can apply while employed: accepting an offer means resigning.")
              : !isSolo(s)
                ? tr(" You have employees, so you can't take a job.")
                : "",
          },
        )}
      </p>
      {s.applications.map((a) => (
        <div key={a.id} className="alert tip">
          <div>
            <b>{tr("Applied to {{company}}", { company: a.opening.company })}</b>
            <p>
              {tr("{{v0}}. They'll answer by day {{v1}}.", {
                v0: roleLabel(a.opening),
                v1: a.decide - s.day > 0 ? tr("{{v0}} from now", { v0: a.decide - s.day }) : "today",
              })}
            </p>
          </div>
        </div>
      ))}
      {s.jobBoard.length ? (
        <div className="card pad0 scroll">
          <SortableTable className="table">
            <thead>
              <tr>
                <th>{tr("Company")}</th>
                <th>{tr("Role")}</th>
                <th className="r">{tr("Gross a year")}</th>
                <th className="r">{tr("Your chance")}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {s.jobBoard.map((o) => (
                <tr key={o.id}>
                  <td>
                    <b>{o.company}</b> <WorkPlace s={s} remote={o.remote} city={o.city} />
                    <div className="dim tiny">
                      {tr("{{v0}}{{ctype}} · closes in {{v3}}d", {
                        v0: o.city && o.city !== homeCityOf(s) ? `${flag(cityById(o.city).cc)} ${tx(cityById(o.city).l)} · ` : "",
                        ctype: tx(o.ctype),
                        v3: o.expires - s.day,
                      })}
                    </div>
                  </td>
                  <td>
                    {roleLabel(o)}
                    {knowsYou(s, o.company) > 0 && (
                      <>
                        {" "}
                        <Pill k="good">{tr("knows your work")}</Pill>
                      </>
                    )}
                    {o.techs?.length ? (
                      <div className="chips" style={{ marginTop: 3 }}>
                        {o.techs.map((t) => {
                          const v = techLevel(s.people.find((p) => p.founder)!, t);
                          return (
                            <span
                              key={t}
                              className={"tchip " + (v >= 35 ? "good" : v >= 5 ? "warn" : "mute")}
                              title={tr("You: {{v0}}/100", { v0: Math.round(v) })}
                            >
                              {t}
                              {v >= 5 ? ` · ${Math.round(v)}` : ""}
                            </span>
                          );
                        })}
                      </div>
                    ) : null}
                    <div className="dim tiny">
                      {o.intern
                        ? tr("bar: none, they train you")
                        : tr("bar: {{skill}} {{need}}", { skill: tx(TRACK_SKILLS[o.track ?? 0]), need: o.need })}
                    </div>
                  </td>
                  <td className="r num">
                    {fmt$(o.salary * 12)}
                    <div className="dim tiny">{tr("≈ {{v0}} net/mo", { v0: fmt$(netPay(o.salary, s)) })}</div>
                  </td>
                  <td className="r num">{Math.round(passP(s, o) * 100)}%</td>
                  <td className="r">
                    <button
                      className="btn sm primary"
                      disabled={!isSolo(s) || s.applications.some((a) => a.opening.company === o.company)}
                      onClick={() => dispatch({ t: "applyJob", id: o.id })}
                    >
                      {tr("Apply")}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </SortableTable>
        </div>
      ) : (
        <div className="empty">
          <b>{tr("No openings right now")}</b>
          {tr("New ones appear every week, more in good years.")}
        </div>
      )}
    </div>
  );
}

function WorkBriefing({ s, go }: { s: GameState; go: (tab: string) => void }) {
  const overdue = s.receivables.filter((i) => s.day > i.due),
    overdueTotal = overdue.reduce((a, i) => a + i.amt, 0),
    risky = s.contracts.filter((c) => {
      const left = c.dl - (s.day - c.start),
        sh = contractShare(s, c),
        eta = sh ? etaAt(s, c, sh.share) : null;
      return left < 0 || !sh || (eta != null && eta > left);
    }),
    expiring = s.offers.filter((o) => o.exp - s.day <= 3);
  if (!overdue.length && !risky.length && !expiring.length) return null;
  return (
    <section className="card stack" style={{ gap: 8, marginBottom: 14 }} data-work-briefing="">
      <h3>{tr("Needs attention")}</h3>
      {overdue.length > 0 && (
        <div className="alert bad">
          <div>
            <b>{overdue.length === 1 ? tr("1 overdue invoice") : tr("{{n}} overdue invoices", { n: overdue.length })}</b>
            <p>{fmt$(overdueTotal)}</p>
          </div>
          <button type="button" className="btn sm" onClick={() => go("clients")}>
            {tr("Open invoices")}
          </button>
        </div>
      )}
      {risky.length > 0 && (
        <div className="alert warn">
          <div>
            <b>{risky.length === 1 ? tr("1 contract needs attention") : tr("{{n}} contracts need attention", { n: risky.length })}</b>
          </div>
          <button type="button" className="btn sm" onClick={() => go("active")}>
            {tr("Open in progress")}
          </button>
        </div>
      )}
      {expiring.length > 0 && (
        <div className="alert tip">
          <div>
            <b>{expiring.length === 1 ? tr("1 offer expires soon") : tr("{{n}} offers expire soon", { n: expiring.length })}</b>
          </div>
          <button type="button" className="btn sm" onClick={() => go("offers")}>
            {tr("Open offers")}
          </button>
        </div>
      )}
    </section>
  );
}

export function Work({ s }: Props) {
  type WorkTab = "offers" | "active" | "clients" | "stats" | "jobs" | "cv";
  const initial: WorkTab = s.contracts.length ? "active" : s.receivables.length ? "clients" : "offers";
  const [tab, setTab] = useDeepTab<WorkTab>("work", initial);
  const e = s.employment;
  // [M120] your CV and the job board moved to Personal: old links follow them there
  useEffect(() => {
    if (tab === "jobs" || tab === "cv") {
      setTab("offers");
      openDeep("life", { life: tab });
    }
  }, [tab, setTab]);
  const [defShare, setDefShare] = useState(() => +(localStorage.getItem("sf.gigShare") ?? 1) || 1);
  const setDef = (v: number) => {
    setDefShare(v);
    try {
      localStorage.setItem("sf.gigShare", String(v));
    } catch {
      /* private mode */
    }
  };

  const owed = owedTotal(s);
  return (
    <>
      <div className="head slim">
        <div>
          <div className="eyebrow">{tr("Day rate ≈ {{v0}} in {{v1}}", { v0: fmt$(dayRate(year(s))), v1: year(s) })}</div>
          <h1>{tr("Client work")}</h1>
        </div>
        <div className="row" style={{ gap: 18 }}>
          {(() => {
            const m = 1 + adbudg(s.today.bizdev, 0, 1.5, 1.2, 0.6);
            return (
              <div
                className="tstat"
                title={tr(
                  'Client offers a month. Time spent on "New business: finding clients" multiplies them (up to ×2.5): today ×{{v0}}. Reputation and the economy also count.',
                  { v0: m.toFixed(2) },
                )}
              >
                <span>{tr("New gigs{{v0}}", { v0: m > 1.05 ? tr(" · ×{{v0}} from new business", { v0: m.toFixed(1) }) : "" })}</span>
                <b>{tr("~{{v0}}/mo{{v1}}", { v0: (gigLambda(s) * 22).toFixed(0), v1: s.prospectUntil > s.day ? " ×3" : "" })}</b>
              </div>
            );
          })()}
          <div
            className="tstat"
            title={s.company && s.people.length >= 3 ? tr("Sales on new business finds more") : tr("Needs a company of 3+")}
          >
            <span>{tr("Projects")}</span>
            <b>{s.company && s.people.length >= 3 ? tr("~{{v0}}/mo", { v0: (projectLambda(s) * 22).toFixed(1) }) : "—"}</b>
          </div>
          <div className="tstat">
            <span>{tr("Delivered")}</span>
            <b>{s.gigsDone}</b>
          </div>
          <div className="tstat">
            <span>{tr("Owed to you")}</span>
            <b>{fmt$(owed)}</b>
          </div>
          <button className="btn" disabled={!!e || s.prospectUntil > s.day} onClick={() => dispatch({ t: "prospect" })}>
            {s.prospectUntil > s.day ? tr("Networking · {{v0}}d", { v0: s.prospectUntil - s.day }) : tr("Look for clients")}
          </button>
        </div>
      </div>
      <MyJob s={s} />
      <WorkBriefing s={s} go={(v) => setTab(v as WorkTab)} />
      <Tabs
        tabs={[
          ["active", tr("In progress ({{length}})", { length: s.contracts.length })],
          ["offers", tr("Open offers ({{length}})", { length: s.offers.length })],
          ["clients", tr("Clients and invoices")],
          ["stats", tr("Stats")],
        ]}
        cur={tab}
        set={setTab}
      />
      {tab === "offers" && s.company && <ClientPolicyCard s={s} />}
      {tab === "offers" && s.company && <AutoPilot s={s} />}
      {tab === "offers" && (
        <div className="row small" style={{ gap: 8, margin: "0 0 10px" }}>
          <span className="mute">{tr("New client work gets")}</span>
          <div className="seg" role="group" aria-label={tr("Default share of the team's time for new client work")}>
            {[1, 0.75, 0.5, 0.25].map((v) => (
              <button key={v} aria-pressed={defShare === v} onClick={() => setDef(v)}>
                {v * 100}%
              </button>
            ))}
          </div>
          <span className="dim tiny">{tr("of the team's time, unless you change it on the offer. Other work keeps the rest.")}</span>
        </div>
      )}
      {tab === "offers" &&
        (s.offers.length ? (
          <OfferList s={s} def={defShare} />
        ) : (
          <div className="empty">
            <b>{tr("No offers right now")}</b>
            {e
              ? tr("You have a job.")
              : tr(
                  "Clients post on weekdays. Looking for clients triples the rate for a few days; a salesperson on New business does it all the time.",
                )}
          </div>
        ))}
      {tab === "active" &&
        (s.contracts.length ? (
          <div className="stack">
            {s.contracts.map((c) => {
              const team = s.teams.find((t) => t.alloc.some((a) => a.target.kind === "contract" && a.target.id === c.id));
              const left = c.dl - (s.day - c.start);
              return (
                <div key={c.id} className="card">
                  <div className="row between">
                    <div>
                      <h3>{tx(c.title)}</h3>
                      <p className="mute small">
                        {c.client} · {fmt$(c.pay)} · {team ? teamLabel(team) : <span className="warn">{tr("no team on it")}</span>}
                      </p>
                    </div>
                    <div className="stack" style={{ gap: 4, alignItems: "flex-end" }}>
                      <Pill k={left < 0 ? "bad" : left < 5 ? "warn" : ""}>
                        {left < 0 ? tr("{{v0}} days late", { v0: -left }) : tr("{{left}} days left", { left })}
                      </Pill>
                      {(() => {
                        const sh = contractShare(s, c),
                          e = sh ? etaAt(s, c, sh.share) : null;
                        return e != null ? (
                          <span className={"tiny " + (e > left ? "bad" : "good")}>
                            {e > left ? tr("At this pace: {{v0}} days late", { v0: e - left }) : tr("At this pace: done in ≈{{e}}d", { e })}
                            {sh
                              ? tr(" · {{v0}}% of {{name}}", {
                                  v0: Math.round(sh.share * 100),
                                  name: s.teams.find((t) => t.id === sh.team)?.name,
                                })
                              : ""}
                          </span>
                        ) : null;
                      })()}
                    </div>
                  </div>
                  <div style={{ margin: "10px 0" }}>
                    <Bar v={contractPct(c)} />
                  </div>
                  {(() => {
                    const sh = contractShare(s, c),
                      e = sh ? etaAt(s, c, sh.share) : null,
                      el = s.day - c.start,
                      end = Math.max(c.dl, el + (e ?? c.dl - el)),
                      pctOf = (x: number) => `${Math.min(100, (100 * x) / end)}%`;
                    return (
                      <div
                        title={tr("Timeline: elapsed, projected finish, deadline")}
                        style={{
                          position: "relative",
                          height: 14,
                          background: "var(--panel2)",
                          borderRadius: 4,
                          margin: "0 0 10px",
                          overflow: "hidden",
                        }}
                      >
                        <i style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: pctOf(el), background: "var(--line2)" }} />
                        {e != null && (
                          <i
                            style={{
                              position: "absolute",
                              left: pctOf(el),
                              top: 4,
                              height: 6,
                              width: `calc(${pctOf(el + e)} - ${pctOf(el)})`,
                              background: el + e > c.dl ? "var(--bad)" : "var(--good)",
                              borderRadius: 3,
                            }}
                          />
                        )}
                        <i style={{ position: "absolute", left: pctOf(c.dl), top: 0, bottom: 0, width: 2, background: "var(--acc)" }} />
                      </div>
                    );
                  })()}
                  <ExtBox s={s} c={c} />
                  <div className="stack" style={{ gap: 6 }}>
                    {c.tasks.map((t) => (
                      <div key={t.id} className="task">
                        <span>
                          {t.kind}
                          {t.tech && <span className="dim"> · {t.tech}</span>}
                        </span>
                        <Bar v={(100 * t.done) / t.total} c={t.done >= t.total ? "var(--good)" : undefined} />
                        <span className="who2">
                          {t.done >= t.total ? (
                            <span className="dim tiny">{tr("Done")}</span>
                          ) : t.who.length ? (
                            t.who.map((id) => {
                              const p = s.people.find((x) => x.id === id);
                              return p ? <Av key={id} p={p} /> : null;
                            })
                          ) : (
                            <Pill k="warn">{tr("Unstaffed")}</Pill>
                          )}
                        </span>
                      </div>
                    ))}
                  </div>
                  {!team && <AssignBox s={s} c={c} />}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="empty">
            <b>{tr("Nothing in progress")}</b>
            {tr("Take an offer to start.")}
          </div>
        ))}
      {tab === "stats" && <ClientStats s={s} />}
      {tab === "clients" && (
        <div className="stack" style={{ gap: 14 }}>
          {/* the same invoices and chase steps as Finance → Invoices (remind, formal demand, court, agency): first and
              full width, since they're what you act on */}
          {s.receivables.length ? <Invoices s={s} /> : <div className="card mute">{tr("Nobody owes you money.")}</div>}
          <div className="card pad0 scroll">
            <SortableTable className="table">
              <thead>
                <tr>
                  <th>{tr("Client")}</th>
                  <th className="r">{tr("Jobs")}</th>
                  <th className="r">{tr("Paid")}</th>
                  <th>{tr("Satisfaction")}</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {Object.values(s.clients)
                  .sort((a, b) => b.paid - a.paid)
                  .map((c) => (
                    <tr key={c.name}>
                      <td>
                        <b>{tx(c.name)}</b>
                        <div className="dim tiny">
                          {tx(c.type)}
                          {c.latePay ? tr(" · paid late {{latePay}}×", { latePay: c.latePay }) : ""}
                        </div>
                        {!!c.dunning?.length && (
                          <details className="tiny" style={{ marginTop: 3 }}>
                            <summary>{tr("Collections ({{n}})", { n: c.dunning.length })}</summary>
                            <CollectionTimeline s={s} events={c.dunning} limit={12} />
                          </details>
                        )}
                      </td>
                      <td className="r num">{c.gigs}</td>
                      <td data-sort={c.paid} className="r num">
                        {fmt$(c.paid)}
                      </td>
                      <td data-sort={c.sat} style={{ width: 110 }}>
                        <Bar v={c.sat} c={c.sat < 50 ? "var(--bad)" : c.sat < 70 ? "var(--warn)" : "var(--good)"} />
                      </td>
                      <td>
                        <button
                          className="btn sm"
                          disabled={s.day - c.asked < 60 || c.sat < 50 || !!e}
                          onClick={() => dispatch({ t: "court", name: c.name })}
                        >
                          {s.day - c.asked < 60 ? tr("Asked") : tr("Ask for work")}
                        </button>
                      </td>
                    </tr>
                  ))}
                {!Object.keys(s.clients).length && (
                  <tr>
                    <td colSpan={5} className="mute">
                      {tr("No clients yet.")}
                    </td>
                  </tr>
                )}
              </tbody>
            </SortableTable>
          </div>
        </div>
      )}
    </>
  );
}
